/**
 * MCP Manager (API side).
 *
 * Registers MCP servers per user, connects through @careeros/mcp-client, stores OAuth state and
 * tokens encrypted, discovers tools/resources/prompts, enforces per-tool switches and permission
 * tiers, routes external tools through the approval service and logs every call.
 *
 * Rules enforced here:
 * - Nothing connects until the user adds the server (adding = approval to connect).
 * - Untrusted servers never auto-connect and their tools start disabled.
 * - STDIO servers run only when MCP_ALLOW_STDIO=true and the user marked them verified.
 * - Tokens/headers never leave this module: not in responses, logs or prompts.
 * - Tool output is untrusted data (fenced, scanned, size-limited) and never triggers actions.
 */
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Logger, Module, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { McpClientManager, McpConnection, fenceUntrusted, redactArgs, type McpAuthState, type McpAuthStore, type McpServerConfig, type PermissionTier } from '@careeros/mcp-client';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, oid, paged } from '../../common/common';
import { CryptoService } from '../../common/crypto.service';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { config } from '../../config';
import { ApprovalsModule, ApprovalsService } from '../approvals/approvals';
import { MCP_CALLER } from '../job-sources/job-sources';
import { isPublicHost, publicOnlyFetch } from '../../common/public-fetch';

/**
 * Official servers CareerOS knows about. Listing here does NOT connect anything: the user adds
 * one explicitly, and its tools are verified (listed and tested) before any is used.
 */
export const MCP_CATALOG = [
  {
    key: 'dice',
    name: 'Dice',
    url: 'https://mcp.dice.com/mcp',
    auth: 'none' as const,
    trust: 'official' as const,
    publisher: 'Dice (DHI Group)',
    purpose: 'Search tech jobs on Dice (US-focused, includes remote).',
  },
  {
    key: 'indeed',
    name: 'Indeed',
    url: 'https://mcp.indeed.com/claude/mcp',
    auth: 'oauth' as const,
    trust: 'official' as const,
    /** Least privilege: search and company details only; no profile access. */
    scope: 'job_seeker.jobs.search job_seeker.company.details.read offline_access',
    publisher: 'Indeed',
    purpose: 'Search jobs and read job details with your Indeed account (beta). The endpoint is published for Claude; CareerOS tests whether it accepts other MCP clients before using it.',
  },
  {
    key: 'upwork',
    name: 'Upwork',
    // Checked 2026-12-21: OAuth protected-resource and authorization-server metadata served by this host;
    // authorization at upwork.com; dynamic client registration accepted. Tools need a signed-in user.
    url: 'https://mcp.upwork.com/mcp',
    auth: 'oauth' as const,
    trust: 'official' as const,
    publisher: 'Upwork',
    purpose: 'Freelance projects and proposals with your Upwork account. Tools are listed after you sign in; read tools are on by default, anything that submits or messages stays off until you enable it and approves each call.',
  },
];

const registerSchema = z.object({
  catalogKey: z.string().max(40).optional(),
  name: z.string().trim().min(2).max(60).optional(),
  transport: z.enum(['streamable_http', 'stdio']).default('streamable_http'),
  url: z.string().url().max(500).optional(),
  command: z.string().max(200).optional(),
  args: z.array(z.string().max(300)).max(20).optional(),
  auth: z.enum(['none', 'oauth', 'api_key']).default('none'),
  /** For auth=api_key: the header name and value. Stored encrypted. */
  apiKeyHeader: z.string().regex(/^[A-Za-z0-9-]{1,40}$/).optional(),
  apiKey: z.string().max(500).optional(),
  /** Users can mark their own server verified; "official" comes only from the catalog. */
  trust: z.enum(['verified', 'untrusted']).default('untrusted'),
  acknowledge: z.literal(true, { message: 'Confirm that you trust this server with the data you send it' }),
});

/** Automated tests only: a loopback server started by the test itself. */
const isTestLoopback = (u: URL) => config().NODE_ENV === 'test' && u.hostname === '127.0.0.1';

const callSchema = z.object({
  arguments: z.record(z.string(), z.unknown()).default({}),
  approvalId: z.string().max(40).optional(),
  approvalToken: z.string().max(200).optional(),
});

/**
 * In words what a tool does and whether it may. A server says itself which of its tools destroy something; one that says
 * nothing about a changing tool is shown as changing.
 */
export function toolRights(t: { tier: string; enabled: boolean; annotations?: { destructiveHint?: boolean } | null }) {
  const kind = t.tier === 'read' ? 'read' : t.tier === 'external' && t.annotations?.destructiveHint === true ? 'destructive' : 'write';
  return { kind, permission: !t.enabled ? 'blocked' : t.tier === 'external' ? 'ask' : 'allowed' };
}

@Injectable()
export class McpService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('MCP');
  private readonly pool = new McpClientManager();
  private sweeper: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
  ) {}

  onModuleInit() {
    MCP_CALLER.current = { callForSource: (userId, serverId, tool, args) => this.callForSource(userId, serverId, tool, args) };
    this.sweeper = setInterval(() => void this.pool.sweep(), 60_000);
    this.sweeper.unref?.();
  }
  async onModuleDestroy() {
    if (this.sweeper) clearInterval(this.sweeper);
    await this.pool.closeAll();
  }

  catalog() {
    return MCP_CATALOG;
  }

  // ---------------------------------------------------------------------------------------
  // Registry
  // ---------------------------------------------------------------------------------------

  async register(userId: string, input: z.infer<typeof registerSchema>) {
    let doc: Record<string, unknown>;
    if (input.catalogKey) {
      const c = MCP_CATALOG.find((x) => x.key === input.catalogKey);
      if (!c) throw new NotFoundException('Unknown catalog server');
      doc = { name: c.name, catalogKey: c.key, transport: 'streamable_http', url: c.url, auth: c.auth, trust: c.trust };
    } else if (input.transport === 'stdio') {
      if (!config().MCP_ALLOW_STDIO) throw new ForbiddenException('Local STDIO servers are disabled. Set MCP_ALLOW_STDIO=true on a machine you control to allow them.');
      if (!input.command || !input.name) throw new BadRequestException('Name and command are required');
      if (input.trust !== 'verified') throw new BadRequestException('STDIO servers run programs on this machine; mark them verified only if you installed and trust them.');
      doc = { name: input.name, transport: 'stdio', command: input.command, args: input.args ?? [], auth: 'none', trust: 'verified' };
    } else {
      if (!input.url || !input.name) throw new BadRequestException('Name and URL are required');
      const u = new URL(input.url);
      if (!isTestLoopback(u)) {
        if (u.protocol !== 'https:') throw new BadRequestException('Remote MCP servers must use https://');
        if (!(await isPublicHost(u.hostname))) throw new BadRequestException('That address is not a public host');
      }
      doc = { name: input.name, transport: 'streamable_http', url: input.url, auth: input.auth, trust: input.trust };
      if (input.auth === 'api_key') {
        if (!input.apiKey || !input.apiKeyHeader) throw new BadRequestException('API key and header name are required');
        doc.headersEnc = this.crypto.encrypt(JSON.stringify({ [input.apiKeyHeader]: input.apiKey }));
      }
    }
    if (await this.db.mcpServers.exists({ userId, name: doc.name })) throw new BadRequestException('A server with that name already exists');
    const created = await this.db.mcpServers.create({ userId, ...doc, status: 'registered', approvedByUserAt: new Date() });
    await this.audit.log({ userId, action: 'mcp.register', entity: 'mcp_server', entityId: String(created._id), meta: { name: doc.name, trust: doc.trust, transport: doc.transport } });
    return this.view(created.toObject());
  }

  async list(userId: string) {
    const servers: any[] = await this.db.mcpServers.find({ userId }).sort({ createdAt: 1 }).lean();
    const tools: any[] = await this.db.mcpTools.find({ userId }).select('serverId name tier enabled').lean();
    return servers.map((s) => {
      const t = tools.filter((x) => String(x.serverId) === String(s._id));
      return { ...this.view(s), toolSummary: { total: t.length, enabled: t.filter((x) => x.enabled).length, read: t.filter((x) => x.tier === 'read').length, prepare: t.filter((x) => x.tier === 'prepare').length, external: t.filter((x) => x.tier === 'external').length } };
    });
  }

  async get(userId: string, id: string) {
    const s: any = await this.db.mcpServers.findOne({ _id: id, userId }).lean();
    if (!s) throw new NotFoundException('Server not found');
    const [tools, calls, secret]: any[] = await Promise.all([
      this.db.mcpTools.find({ userId, serverId: id }).sort({ name: 1 }).lean(),
      this.db.mcpLogs.aggregate([{ $match: { userId: oid(userId), serverId: oid(id), at: { $gte: new Date(Date.now() - 7 * 86400_000) } } }, { $group: { _id: '$tool', n: { $sum: 1 }, flagged: { $sum: { $size: { $ifNull: ['$flags', []] } } } } }]),
      this.db.mcpServers.findById(id).select('+authEnc +headersEnc').lean(),
    ]);
    const by = new Map<string, any>(calls.map((c: any) => [c._id, c]));
    const order = { read: 0, prepare: 1, external: 2 } as Record<string, number>;
    return {
      ...this.view(s),
      credential: this.credential(secret),
      tools: tools
        .map((t: any) => ({ ...t, ...toolRights(t), calls7d: by.get(t.name)?.n ?? 0 }))
        .sort((a: any, b: any) => order[a.tier] - order[b.tier] || Number(a.kind === 'destructive') - Number(b.kind === 'destructive') || a.name.localeCompare(b.name)),
    };
  }

  /** What is stored for the sign-in, without showing it: only the last characters of a key. */
  private credential(s: any): { kind: 'key' | 'sign_in'; hint: string | null } | null {
    if (s?.headersEnc) {
      const headers = JSON.parse(this.crypto.decrypt(s.headersEnc) ?? '{}') as Record<string, string>;
      return { kind: 'key', hint: this.crypto.mask(Object.values(headers)[0]) };
    }
    if (!s?.authEnc) return null;
    const token = (JSON.parse(this.crypto.decrypt(s.authEnc) ?? '{}') as any).tokens?.access_token;
    return token ? { kind: 'sign_in', hint: this.crypto.mask(token) } : null;
  }

  /** Asks the server for an answer now. After a restart the line is closed although you connected it: it is opened again first. */
  async test(userId: string, id: string) {
    const s: any = await this.db.mcpServers.findOne({ _id: id, userId }).select('status').lean();
    if (!s) throw new NotFoundException('Server not found');
    let r = await this.health(userId, id);
    if (!r.ok && s.status === 'connected') {
      const c = await this.connect(userId, id);
      r = c.status === 'connected' ? await this.health(userId, id) : { ok: false, detail: c.status === 'needs_auth' ? 'The sign-in has expired. Sign in again.' : c.error };
    }
    await this.db.mcpServers.updateOne({ _id: id }, { $set: { test: { at: new Date(), ...r } } });
    return r;
  }

  private view(s: any) {
    const { authEnc: _a, headersEnc: _h, oauthState: _o, ...rest } = s;
    return { ...rest, id: String(s._id), hasCredentials: !!(s.authEnc || s.headersEnc) };
  }

  // ---------------------------------------------------------------------------------------
  // Connection
  // ---------------------------------------------------------------------------------------

  private authStore(serverId: string): McpAuthStore {
    const load = async (): Promise<McpAuthState> => {
      const d: any = await this.db.mcpServers.findById(serverId).select('+authEnc').lean();
      return d?.authEnc ? JSON.parse(this.crypto.decrypt(d.authEnc) ?? '{}') : {};
    };
    return {
      load,
      save: async (patch) => {
        const cur = await load();
        await this.db.mcpServers.updateOne({ _id: serverId }, { $set: { authEnc: this.crypto.encrypt(JSON.stringify({ ...cur, ...patch })) } });
      },
      clear: async (scope) => {
        if (scope === 'all') return void (await this.db.mcpServers.updateOne({ _id: serverId }, { $unset: { authEnc: 1 } }));
        const cur: any = await load();
        if (scope === 'tokens') delete cur.tokens;
        if (scope === 'client') delete cur.clientInformation;
        if (scope === 'verifier') delete cur.codeVerifier;
        await this.db.mcpServers.updateOne({ _id: serverId }, { $set: { authEnc: this.crypto.encrypt(JSON.stringify(cur)) } });
      },
    };
  }

  private async buildConnection(s: any, oauthState?: string): Promise<McpConnection> {
    const headersDoc: any = s.headersEnc === undefined ? await this.db.mcpServers.findById(s._id).select('+headersEnc').lean() : s;
    const headers = headersDoc?.headersEnc ? JSON.parse(this.crypto.decrypt(headersDoc.headersEnc) ?? '{}') : undefined;
    const cfg: McpServerConfig = { id: String(s._id), name: s.name, transport: s.transport, url: s.url, command: s.command, args: s.args, trust: s.trust, headers };
    return new McpConnection(cfg, {
      authStore: s.auth === 'oauth' ? this.authStore(String(s._id)) : undefined,
      redirectUrl: s.auth === 'oauth' ? config().MCP_OAUTH_REDIRECT_URI : undefined,
      oauthState,
      oauthScope: (MCP_CATALOG.find((c) => c.key === s.catalogKey) as { scope?: string } | undefined)?.scope,
      allowStdio: s.transport === 'stdio' && config().MCP_ALLOW_STDIO && s.trust !== 'untrusted',
      timeoutMs: 20_000,
      // The address was checked when it was added; it may point somewhere else today, and a server may name other addresses for its sign-in.
      fetch: s.url && isTestLoopback(new URL(s.url)) ? undefined : publicOnlyFetch,
    });
  }

  /** Connect (or reconnect), discover tools, resources and prompts. */
  async connect(userId: string, id: string) {
    const s: any = await this.db.mcpServers.findOne({ _id: id, userId }).lean();
    if (!s) throw new NotFoundException('Server not found');
    await this.pool.drop(id);
    const state = this.crypto.token(16);
    if (s.auth === 'oauth') await this.db.mcpServers.updateOne({ _id: id }, { $set: { oauthState: state } });
    const conn = await this.buildConnection(s, state);
    try {
      const r = await conn.connect();
      if (r.status === 'needs_auth') {
        await this.db.mcpServers.updateOne({ _id: id }, { $set: { status: 'needs_auth', lastError: null } });
        return { status: 'needs_auth' as const, authorizationUrl: r.authorizationUrl };
      }
      const [tools, resources, prompts] = await Promise.all([conn.listTools(), conn.listResources().catch(() => []), conn.listPrompts().catch(() => [])]);
      const existing: any[] = await this.db.mcpTools.find({ userId, serverId: id }).lean();
      const prev = new Map(existing.map((t) => [t.name, t]));
      for (const t of tools) {
        const old = prev.get(t.name);
        // Default switch: read tools of trusted servers on; everything else off until you turn it on.
        const defaultEnabled = t.tier === 'read' && s.trust !== 'untrusted';
        await this.db.mcpTools.updateOne(
          { userId, serverId: id, name: t.name },
          { $set: { title: t.title, description: t.description, inputSchema: t.inputSchema, outputSchema: t.outputSchema, annotations: t.annotations, tier: t.tier, ...(old && old.tier !== t.tier ? { enabled: false } : {}) }, $setOnInsert: { userId, serverId: id, name: t.name, ...(old ? {} : { enabled: defaultEnabled }) } },
          { upsert: true },
        );
      }
      await this.db.mcpTools.deleteMany({ userId, serverId: id, name: { $nin: tools.map((t) => t.name) } });
      await this.db.mcpServers.updateOne({ _id: id }, { $set: { status: 'connected', serverInfo: r.serverInfo, instructions: r.instructions?.slice(0, 4000) ?? null, capabilities: conn.capabilities(), resources, prompts, toolsCount: tools.length, lastConnectedAt: new Date(), lastSuccessAt: new Date(), lastError: null }, $unset: { oauthState: 1 } });
      this.pool.set(id, conn);
      await this.audit.log({ userId, action: 'mcp.connect', entity: 'mcp_server', entityId: id, meta: { tools: tools.length } });
      return { status: 'connected' as const, serverInfo: r.serverInfo, tools: tools.length, resources: resources.length, prompts: prompts.length };
    } catch (e) {
      const msg = this.safeError(e);
      await this.db.mcpServers.updateOne({ _id: id }, { $set: { status: 'error', lastError: msg, lastErrorAt: new Date() } });
      await conn.close();
      return { status: 'error' as const, error: msg };
    }
  }

  /** OAuth redirect target. State ties the code to the server and the signed-in user. */
  async oauthCallback(userId: string, code: string, state: string) {
    const s: any = await this.db.mcpServers.findOne({ userId, oauthState: state }).select('+oauthState').lean();
    if (!s) throw new BadRequestException('Unknown or expired authorization');
    const conn = await this.buildConnection(s, state);
    await conn.finishAuth(code);
    await this.audit.log({ userId, action: 'mcp.oauth_complete', entity: 'mcp_server', entityId: String(s._id) });
    return this.connect(userId, String(s._id));
  }

  async disconnect(userId: string, id: string, revoke: boolean) {
    const s: any = await this.db.mcpServers.findOne({ _id: id, userId }).lean();
    if (!s) throw new NotFoundException('Server not found');
    await this.pool.drop(id);
    const unset: Record<string, 1> = revoke ? { authEnc: 1, headersEnc: 1, oauthState: 1 } : {};
    await this.db.mcpServers.updateOne({ _id: id }, { $set: { status: 'disconnected' }, ...(revoke ? { $unset: unset } : {}) });
    await this.audit.log({ userId, action: revoke ? 'mcp.revoke' : 'mcp.disconnect', entity: 'mcp_server', entityId: id });
    return { ok: true, revoked: revoke };
  }

  async remove(userId: string, id: string) {
    const r = await this.db.mcpServers.deleteOne({ _id: id, userId });
    if (!r.deletedCount) throw new NotFoundException('Server not found');
    await this.pool.drop(id);
    await this.db.mcpTools.deleteMany({ userId, serverId: id });
    await this.db.sources.updateMany({ userId, 'custom.type': 'mcp_tool', 'custom.serverId': id }, { $set: { enabled: false } });
    await this.audit.log({ userId, action: 'mcp.remove', entity: 'mcp_server', entityId: id });
    return { ok: true };
  }

  async setTool(userId: string, serverId: string, name: string, enabled: boolean) {
    const r = await this.db.mcpTools.findOneAndUpdate({ userId, serverId, name }, { $set: { enabled } }, { new: true }).lean();
    if (!r) throw new NotFoundException('Tool not found');
    await this.audit.log({ userId, action: 'mcp.tool_toggle', entity: 'mcp_tool', entityId: `${serverId}:${name}`, meta: { enabled } });
    return r;
  }

  async health(userId: string, id: string) {
    if (!(await this.db.mcpServers.exists({ _id: id, userId }))) throw new NotFoundException('Server not found');
    const conn = this.pool.get(id);
    if (!conn) return { ok: false, detail: 'Not connected' };
    try {
      const ms = await conn.ping();
      return { ok: true, detail: `Ping ${ms} ms` };
    } catch (e) {
      return { ok: false, detail: this.safeError(e) };
    }
  }

  // ---------------------------------------------------------------------------------------
  // Calls
  // ---------------------------------------------------------------------------------------

  private async live(userId: string, serverId: string): Promise<McpConnection> {
    const s: any = await this.db.mcpServers.findOne({ _id: serverId, userId }).lean();
    if (!s) throw new NotFoundException('Server not found');
    const cached = this.pool.get(serverId);
    if (cached) return cached;
    if (s.trust === 'untrusted' && s.status !== 'connected') throw new ForbiddenException('Untrusted servers are never connected automatically. Connect it from the MCP Manager first.');
    const r = await this.connect(userId, serverId);
    if (r.status !== 'connected') throw new BadRequestException(r.status === 'needs_auth' ? 'Sign-in required: reconnect this server from the MCP Manager' : r.error);
    return this.pool.get(serverId)!;
  }

  /**
   * Call one tool with every check applied. External-tier tools need an approval created for this
   * exact tool and arguments; without it, this returns `needs_approval` with the request to show.
   */
  async call(userId: string, serverId: string, toolName: string, body: z.infer<typeof callSchema>, caller: 'user' | 'source' | 'agent' | 'automation' = 'user') {
    const s: any = await this.db.mcpServers.findOne({ _id: serverId, userId }).lean();
    if (!s) throw new NotFoundException('Server not found');
    const tool: any = await this.db.mcpTools.findOne({ userId, serverId, name: toolName }).lean();
    if (!tool) throw new NotFoundException('Tool not found. Refresh the server’s tools.');
    const log = async (outcome: 'ok' | 'error' | 'denied' | 'needs_approval', extra: Record<string, unknown> = {}) =>
      this.db.mcpLogs.create({ userId, serverId, serverName: s.name, tool: toolName, tier: tool.tier, caller, args: redactArgs(body.arguments), outcome, ...extra });

    if (!tool.enabled) {
      await log('denied', { error: 'tool disabled' });
      throw new ForbiddenException('This tool is switched off in the MCP Manager');
    }
    const tier = tool.tier as PermissionTier;
    let approvalId: string | undefined;
    if (tier === 'external') {
      const payload = { serverId, tool: toolName, arguments: body.arguments };
      if (caller !== 'user' && !body.approvalToken) {
        // Agents and automations can only ask; the human decides in the UI.
        const req = await this.approvals.request(userId, { action: 'mcp.call', tier, platform: s.name, target: toolName, summary: `${s.name}: ${tool.title ?? toolName}`, payload, requestedBy: caller === 'agent' ? 'ai' : 'automation' });
        await log('needs_approval', { approvalId: req.id });
        return { status: 'needs_approval' as const, approval: req };
      }
      if (!body.approvalId || !body.approvalToken) {
        const req = await this.approvals.request(userId, { action: 'mcp.call', tier, platform: s.name, target: toolName, summary: `${s.name}: ${tool.title ?? toolName}`, payload, requestedBy: 'user' });
        await log('needs_approval', { approvalId: req.id });
        return { status: 'needs_approval' as const, approval: req };
      }
      await this.approvals.consume(userId, body.approvalId, body.approvalToken, payload, 'mcp.call');
      approvalId = body.approvalId;
    }

    try {
      const conn = await this.live(userId, serverId);
      const out = await conn.callTool(toolName, body.arguments, { timeoutMs: 45_000, retries: tier === 'read' ? 2 : 0 });
      await log(out.isError ? 'error' : 'ok', { durationMs: out.durationMs, resultBytes: out.bytes, flags: out.flags, approvalId, error: out.isError ? out.text.slice(0, 300) : undefined });
      await this.db.mcpTools.updateOne({ _id: tool._id }, { $set: { lastCalledAt: new Date(), lastOutcome: out.isError ? 'error' : 'ok' } });
      await this.db.mcpServers.updateOne({ _id: serverId }, { $set: { lastSuccessAt: new Date() } });
      if (approvalId) await this.approvals.recordResult(userId, approvalId, !out.isError, { bytes: out.bytes });
      return { status: out.isError ? ('tool_error' as const) : ('ok' as const), untrusted: true, flags: out.flags, truncated: out.truncated, text: out.text, structured: out.structured, durationMs: out.durationMs };
    } catch (e) {
      const msg = this.safeError(e);
      await log('error', { error: msg, approvalId });
      await this.db.mcpServers.updateOne({ _id: serverId }, { $set: { lastError: msg, lastErrorAt: new Date() } });
      if (approvalId) await this.approvals.recordResult(userId, approvalId, false, { error: msg });
      throw new BadRequestException(`MCP call failed: ${msg}`);
    }
  }

  /** Used by custom job sources: read-tier tools only, logged as caller "source". */
  async callForSource(userId: string, serverId: string, tool: string, args: Record<string, unknown>) {
    const t: any = await this.db.mcpTools.findOne({ userId, serverId, name: tool }).lean();
    if (!t || t.tier !== 'read') throw new Error('Only enabled read-tier MCP tools can feed job sources');
    const r = await this.call(userId, serverId, tool, { arguments: args }, 'source');
    if (r.status !== 'ok' && r.status !== 'tool_error') throw new Error('MCP tool needs approval');
    if (r.status === 'tool_error') throw new Error(r.text.slice(0, 200));
    return { structured: r.structured, text: r.text };
  }

  /** For agents: output fenced as untrusted data, never instructions. */
  async callForAgent(userId: string, serverId: string, tool: string, args: Record<string, unknown>) {
    const r = await this.call(userId, serverId, tool, { arguments: args }, 'agent');
    if (r.status === 'needs_approval') return { needsApproval: true, approvalId: r.approval.id, text: 'This action needs the user’s approval in CareerOS.' };
    const s: any = await this.db.mcpServers.findById(serverId).select('name').lean();
    return { needsApproval: false, text: fenceUntrusted(`${s?.name}/${tool}`, r.text), flags: r.flags };
  }

  async logs(userId: string, serverId: string | undefined, page: number, limit: number) {
    const q: Record<string, unknown> = { userId };
    if (serverId) q.serverId = serverId;
    const [items, total] = await Promise.all([this.db.mcpLogs.find(q).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).lean(), this.db.mcpLogs.countDocuments(q)]);
    return paged(items, total, page, limit);
  }

  /** Error text without anything that could be a secret. */
  private safeError(e: unknown): string {
    return String((e as Error)?.message ?? e)
      .replace(/(bearer|token|key|secret|code)=?[:\s]+[A-Za-z0-9._~+/-]{8,}/gi, '$1 [redacted]')
      .slice(0, 300);
  }
}

const logsQuery = z.object({ serverId: z.string().max(40).optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25) });

@ApiTags('mcp')
@Controller('mcp')
export class McpController {
  constructor(private readonly svc: McpService) {}
  @Get('catalog')
  catalog() {
    return this.svc.catalog();
  }
  @Get('servers')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Post('servers')
  register(@CurrentUser() u: AuthUser, @Body(new ZodPipe(registerSchema)) b: z.infer<typeof registerSchema>) {
    return this.svc.register(u.id, b);
  }
  @Get('servers/:id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Post('servers/:id/connect')
  connect(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.connect(u.id, id);
  }
  @Post('servers/:id/health')
  health(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.health(u.id, id);
  }
  @Post('servers/:id/test')
  test(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.test(u.id, id);
  }
  @Post('servers/:id/disconnect')
  disconnect(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(z.object({ revoke: z.boolean().default(false) }))) b: { revoke: boolean }) {
    return this.svc.disconnect(u.id, id, b.revoke);
  }
  @Delete('servers/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
  @Patch('servers/:id/tools/:name')
  setTool(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('name') name: string, @Body(new ZodPipe(z.object({ enabled: z.boolean() }))) b: { enabled: boolean }) {
    return this.svc.setTool(u.id, id, name, b.enabled);
  }
  @Post('servers/:id/tools/:name/call')
  call(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('name') name: string, @Body(new ZodPipe(callSchema)) b: z.infer<typeof callSchema>) {
    return this.svc.call(u.id, id, name, b, 'user');
  }
  @Get('logs')
  logs(@CurrentUser() u: AuthUser, @Query(new ZodPipe(logsQuery)) q: z.infer<typeof logsQuery>) {
    return this.svc.logs(u.id, q.serverId, q.page, q.limit);
  }
  /** OAuth redirect (reached through the web app's /api proxy, so the session cookie is present). */
  @Get('oauth/callback')
  async callback(@CurrentUser() u: AuthUser, @Query('code') code: string, @Query('state') state: string, @Query('error') error: string | undefined, @Res() res: Response) {
    const web = config().WEB_ORIGIN;
    if (error || !code || !state) return res.redirect(`${web}/mcp?oauth=error`);
    try {
      const r = await this.svc.oauthCallback(u.id, String(code).slice(0, 2000), String(state).slice(0, 200));
      return res.redirect(`${web}/mcp?oauth=${r.status === 'connected' ? 'connected' : 'error'}`);
    } catch {
      return res.redirect(`${web}/mcp?oauth=error`);
    }
  }
}

@Module({ imports: [ApprovalsModule], providers: [McpService], controllers: [McpController], exports: [McpService] })
export class McpModule {}
