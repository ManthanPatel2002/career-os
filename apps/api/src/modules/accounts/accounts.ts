/**
 * Accounts & Integrations (v2 M6).
 *
 * One read model over everything CareerOS is connected to: Gmail, GitHub, MCP servers, job-source
 * API keys, and the platforms that have no official access (LinkedIn, Naukri, Wellfound), which are
 * shown honestly as "assisted mode". Every card is computed from live state each time (no stored
 * "connected" flag that could go stale), and a snapshot is written to `connected_accounts` for
 * export and history.
 *
 * Revoke is a human action from the browser (session cookie + CSRF + explicit confirm). It deletes
 * the stored credential and, where the provider has a revocation endpoint (Google, MCP OAuth),
 * calls it. Where a provider has none (a GitHub personal access token), the card says so.
 */
import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { createProvider } from '@careeros/ai';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSION_TIERS } from '@careeros/config';
import { CAPABILITY_MAP, PLATFORM_CAPABILITIES, type PlatformCapability } from '@careeros/integrations';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, oid } from '../../common/common';
import { config } from '../../config';
import { fetchPublic, isPublicHost, NO_FETCH_HOSTS } from '../../common/public-fetch';
import { safetyOf } from '../../common/safety';
import { AuditService } from '../../database/audit.service';
import { AiModule, AiService } from '../ai/ai';
import { GithubModule, GithubService } from '../github/github';
import { DbService } from '../../database/database.module';
import { EmailModule, EmailService } from '../email/email';
import { JobSourcesModule, JobSourcesService } from '../job-sources/job-sources';
import { MCP_CATALOG, McpModule, McpService } from '../mcp/mcp';

export type AccountState = 'connected' | 'needs_auth' | 'not_connected' | 'not_configured' | 'error' | 'revoked' | 'assisted';

export interface AccountCard {
  /** Stable id used by the revoke route: gmail, github, mcp:<id>, source:<key>, or a platform key. */
  id: string;
  platform: string;
  label: string;
  group: 'communication' | 'code' | 'job_platforms' | 'ai' | 'data' | 'mcp' | 'job_apis' | 'calendar';
  mode: 'oauth' | 'api_key' | 'mcp' | 'assisted' | 'link' | 'local' | 'none';
  state: AccountState;
  /** Safe to show: an email address or username the user connected; never a token. */
  identifier: string | null;
  scopes: string[];
  /** What CareerOS can actually do with this connection, from the capability matrix. */
  can: { discover: string; apply: string; message: string; email: string } | null;
  /** Set when `can` describes what would be possible, not what works now. */
  canCondition: string | null;
  note: string;
  health: { ok: boolean; detail: string; checkedAt: Date | null } | null;
  lastSyncAt: Date | null;
  tokenExpiry: string | null;
  stats: Record<string, number>;
  actions: { connectHref?: string; revoke?: boolean; revokeNote?: string };
  /** What it reads and what it does, in a few words each. */
  reads: string;
  acts: string;
  /** Can the connection be checked with a real call? The result of the last one the user asked for. */
  testable: boolean;
  test: { at: Date; ok: boolean; detail: string } | null;
}

/** What each connection does with your data. MCP servers and job APIs say it from their own tools. */
const READS_ACTS: Record<string, [string, string]> = {
  gmail: ['Your email address only', 'Sends the emails you approve'],
  github: ['Repositories, languages, activity', 'Opens a pull request to your portfolio, after your OK'],
  portfolio: ['Nothing', 'Links your site in resumes and messages'],
  linkedin: ['Posts you save or paste', 'Prepares text; you send it on LinkedIn'],
  naukri: ['Jobs you paste, or read from the page with you', 'Prepares the application; you send it on Naukri'],
  wellfound: ['Jobs you paste', 'Prepares the application; you send it on Wellfound'],
  indeed: ['Job search through Indeed’s own server', 'You apply on the job page'],
  dice: ['Job search through Dice’s own server', 'You apply on the job page'],
  upwork: ['Project search through Upwork’s own server', 'You send the proposal on Upwork'],
  google_calendar: ['Nothing', 'Nothing. Each interview can be downloaded as a calendar file'],
};

const capOf = (c: PlatformCapability | undefined) => (c ? { discover: c.discover, apply: c.apply, message: c.message, email: c.email } : null);

@Injectable()
export class AccountsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly mcp: McpService,
    private readonly sources: JobSourcesService,
    private readonly github: GithubService,
    private readonly ai: AiService,
  ) {}

  async list(userId: string) {
    const [gmail, settings, profile, servers, sourceList, repoCount, lastRepo, jobsBySite, appsBySite, hiringPosts] = await Promise.all([
      this.email.status(userId),
      this.db.settings.findOne({ userId }).select('+githubTokenEnc githubUsername').lean() as Promise<any>,
      this.db.profiles.findOne({ userId }).select('links').lean() as Promise<any>,
      this.mcp.list(userId),
      this.sources.list(userId),
      this.db.repos.countDocuments({ userId }),
      this.db.repos.findOne({ userId }).sort({ updatedAt: -1 }).select('updatedAt').lean() as Promise<any>,
      this.countBySite(this.db.jobs, userId, 'url'),
      this.countAppsBySite(userId),
      this.db.jobs.countDocuments({ userId, origin: 'post', mergedInto: null }),
    ]);
    const cards: Omit<AccountCard, 'reads' | 'acts' | 'testable' | 'test'>[] = [];

    // Gmail (send-only OAuth).
    const g = gmail.account;
    cards.push({
      id: 'gmail',
      platform: 'gmail',
      label: 'Gmail',
      group: 'communication',
      mode: 'oauth',
      state: !gmail.oauthConfigured ? 'not_configured' : gmail.connected ? 'connected' : g?.status === 'revoked' ? 'revoked' : g?.status === 'error' ? 'needs_auth' : 'not_connected',
      identifier: g?.email ?? null,
      scopes: g?.scopes?.length ? g.scopes : gmail.scopes,
      can: capOf(CAPABILITY_MAP.get('email')),
      canCondition: null,
      note: gmail.note ?? (gmail.reading?.enabled ? 'Reading answers is on: Google’s permission covers the whole mailbox, and CareerOS opens only messages from your contacts and applications.' : 'Send-only permission: CareerOS cannot read your inbox. Every email is shown to you and needs your approval before it is sent.'),
      health: g ? { ok: gmail.connected, detail: g.lastError ?? (gmail.connected ? 'Token stored encrypted' : `Status: ${g.status}`), checkedAt: null } : null,
      lastSyncAt: g?.connectedAt ?? null,
      tokenExpiry: gmail.connected ? 'Access token refreshes automatically; valid until you revoke it' : null,
      stats: { sent: await this.db.emails.countDocuments({ userId, status: 'sent' }) },
      actions: { connectHref: '/accounts?open=gmail', revoke: gmail.connected },
    });

    // GitHub (public profile; optional personal access token).
    const tokenSet = !!settings?.githubTokenEnc;
    cards.push({
      id: 'github',
      platform: 'github',
      label: 'GitHub',
      group: 'code',
      mode: tokenSet ? 'api_key' : 'link',
      state: settings?.githubUsername ? 'connected' : 'not_connected',
      identifier: settings?.githubUsername ?? null,
      scopes: tokenSet ? ['personal access token (scopes are set on GitHub)'] : ['public data only'],
      can: capOf(CAPABILITY_MAP.get('github')),
      canCondition: null,
      note: CAPABILITY_MAP.get('github')!.note,
      health: null,
      lastSyncAt: lastRepo?.updatedAt ?? null,
      tokenExpiry: tokenSet ? 'Set on GitHub when the token was created' : null,
      stats: { repositories: repoCount },
      actions: { connectHref: '/portfolio?settings=github', revoke: tokenSet, revokeNote: 'Removes the token from CareerOS. GitHub has no API to revoke a personal access token for you: delete it at github.com/settings/tokens too.' },
    });

    // Portfolio website (a link; publishing happens only through an approved pull request, M11).
    const site = profile?.links?.portfolio || profile?.links?.website || null;
    cards.push({
      id: 'portfolio',
      platform: 'portfolio',
      label: 'Portfolio website',
      group: 'code',
      mode: 'link',
      state: site ? 'connected' : 'not_connected',
      identifier: site,
      scopes: [],
      can: null,
      canCondition: null,
      note: 'Linked from your profile. Changes are proposed as a pull request to your portfolio repository and published only after you approve it.',
      health: null,
      lastSyncAt: null,
      tokenExpiry: null,
      stats: { portfolioItems: await this.db.portfolio.countDocuments({ userId }) },
      actions: { connectHref: site ? '/portfolio' : '/profile?tab=edit' },
    });

    // Platforms with no official job-seeker access: assisted mode, with what CareerOS tracks.
    for (const key of ['linkedin', 'naukri', 'wellfound'] as const) {
      const c = CAPABILITY_MAP.get(key)!;
      cards.push({
        id: key,
        platform: key,
        label: c.label,
        group: 'job_platforms',
        mode: 'assisted',
        state: 'assisted',
        identifier: key === 'linkedin' ? (profile?.links?.linkedin ?? null) : null,
        scopes: [],
        can: capOf(c),
        canCondition: null,
        note: `No official access: assisted mode. ${c.note}`,
        health: null,
        lastSyncAt: null,
        tokenExpiry: null,
        stats: { jobsTracked: jobsBySite[key] ?? 0, applications: appsBySite[key] ?? 0, ...(key === 'linkedin' ? { hiringPosts } : {}) },
        actions: { connectHref: key === 'linkedin' ? '/hiring-posts' : '/integrations?tab=manual' },
      });
    }

    // Platforms with an official MCP server: Indeed, Dice, Upwork. Connected only if a server from
    // the catalog is registered and connected.
    for (const key of ['indeed', 'dice', 'upwork'] as const) {
      const c = CAPABILITY_MAP.get(key)!;
      const s: any = servers.find((x: any) => x.catalogKey === key);
      cards.push({
        id: s ? `mcp:${s.id}` : key,
        platform: key,
        label: c.label,
        group: 'job_platforms',
        mode: 'mcp',
        state: !s ? 'not_connected' : s.status === 'connected' ? 'connected' : s.status === 'needs_auth' ? 'needs_auth' : s.status === 'error' ? 'error' : 'not_connected',
        identifier: null,
        scopes: s ? (((MCP_CATALOG.find((x) => x.key === key) as { scope?: string } | undefined)?.scope ?? '').split(' ').filter(Boolean)) : [],
        can: capOf(c),
        canCondition: !c.officialMcp?.url ? 'Not available yet: the official server address is not confirmed, so nothing here works today.' : s?.status === 'connected' ? null : 'Possible once you connect and CareerOS verifies its tools. Nothing works through it yet.',
        note: c.officialMcp?.url ? c.note : `${c.note} The server address is not confirmed yet, so it is not in the catalog.`,
        health: s ? { ok: s.status === 'connected', detail: s.status === 'needs_auth' ? `Waiting for you to sign in to ${c.label}` : (s.lastError ?? s.status), checkedAt: s.lastConnectedAt ?? null } : null,
        lastSyncAt: s?.lastSuccessAt ?? null,
        tokenExpiry: s?.auth === 'oauth' ? 'Managed by the MCP OAuth flow (refresh token stored encrypted)' : null,
        stats: s ? { tools: s.toolSummary.total, enabledTools: s.toolSummary.enabled, jobsTracked: jobsBySite[key] ?? 0 } : { jobsTracked: jobsBySite[key] ?? 0 },
        actions: { connectHref: c.officialMcp?.url || s ? '/mcp' : undefined, revoke: !!s && s.status !== 'disconnected' },
      });
    }

    // Any other MCP servers the user added.
    for (const s of servers as any[]) {
      if (['indeed', 'dice', 'upwork'].includes(s.catalogKey)) continue;
      cards.push({
        id: `mcp:${s.id}`,
        platform: 'mcp',
        label: s.name,
        group: 'mcp',
        mode: 'mcp',
        state: s.status === 'connected' ? 'connected' : s.status === 'needs_auth' ? 'needs_auth' : s.status === 'error' ? 'error' : 'not_connected',
        identifier: s.url ?? s.command ?? null,
        scopes: [],
        can: null,
        canCondition: null,
        note: `Trust: ${s.trust}. Tools: ${s.toolSummary.read} read, ${s.toolSummary.prepare} prepare, ${s.toolSummary.external} external (external tools always need your approval).`,
        health: { ok: s.status === 'connected', detail: s.lastError ?? s.status, checkedAt: s.lastConnectedAt ?? null },
        lastSyncAt: s.lastSuccessAt ?? null,
        tokenExpiry: null,
        stats: { tools: s.toolSummary.total, enabledTools: s.toolSummary.enabled },
        actions: { connectHref: '/mcp', revoke: s.status !== 'disconnected' },
      });
    }

    // Job APIs that need a key (configured or not).
    for (const s of sourceList as any[]) {
      if (s.custom || s.access !== 'api_key') continue;
      const keySet = !s.missingCredentials.length;
      cards.push({
        id: `source:${s.key}`,
        platform: s.key,
        label: s.label,
        group: 'job_apis',
        mode: 'api_key',
        state: !keySet ? 'not_configured' : s.state === 'error' ? 'error' : s.state === 'connected' ? 'connected' : 'not_connected',
        identifier: null,
        scopes: [],
        can: { discover: 'official_api', apply: 'manual', message: 'none', email: 'manual' },
        canCondition: null,
        note: s.freeTier ? `${s.description} ${s.freeTier}` : s.description,
        health: s.health ? { ok: !!s.health.ok, detail: s.health.detail, checkedAt: s.health.checkedAt ?? null } : null,
        lastSyncAt: s.lastRunAt ?? null,
        tokenExpiry: keySet ? 'API keys do not expire unless the provider revokes them' : null,
        stats: { lastCount: s.lastCount ?? 0 },
        actions: { connectHref: '/integrations', revoke: keySet },
      });
    }

    cards.push({
      id: 'google_calendar',
      platform: 'google_calendar',
      label: 'Google Calendar',
      group: 'calendar',
      mode: 'none',
      state: 'not_configured',
      identifier: null,
      scopes: [],
      can: null,
      canCondition: null,
      note: 'Left out on purpose. Interviews are kept in CareerOS, and each one can be downloaded as a calendar file.',
      health: null,
      lastSyncAt: null,
      tokenExpiry: null,
      stats: {},
      actions: {},
    });

    // AI services, as you set them up, and where everything is kept.
    const [providers, safety, usage]: [Awaited<ReturnType<AiService['providerConfigs']>>, Awaited<ReturnType<typeof safetyOf>>, any[]] = await Promise.all([
      this.ai.providerConfigs(userId, true),
      safetyOf(this.db, userId),
      this.db.aiUsage.aggregate([{ $match: { userId: oid(userId), createdAt: { $gte: new Date(Date.now() - 30 * 86400_000) } } }, { $group: { _id: '$providerId', calls: { $sum: 1 } } }]),
    ]);
    const calls = new Map(usage.map((u) => [String(u._id), u.calls as number]));
    for (const p of providers) {
      const local = createProvider(p).isLocal;
      const blocked = safety.localOnly && !local;
      if (!p.enabled && !p.apiKey && !local) continue;
      cards.push({
        id: `ai:${p.id}`, platform: 'ai', label: p.label, group: 'ai', mode: local ? 'local' : 'api_key',
        state: !p.enabled || blocked ? 'not_connected' : 'connected',
        identifier: p.model, scopes: [], can: null, canCondition: null,
        note: blocked ? 'Not used: you chose to keep your data on this computer.' : local ? 'Runs on your own computer. Nothing leaves it.' : p.allowPersonalData ? 'An online service. You allowed it to see your profile when it writes for you.' : 'An online service. It may not see your profile, because you have not allowed that.',
        health: null, lastSyncAt: null, tokenExpiry: null,
        stats: { 'requests in 30 days': calls.get(p.id) ?? 0 },
        actions: { connectHref: '/settings?tab=ai' },
      });
    }
    cards.push({
      id: 'database', platform: 'database', label: 'Database', group: 'data', mode: 'local', state: 'connected',
      identifier: this.localData() ? 'On this computer' : 'On another server',
      scopes: [], can: null, canCondition: null,
      note: 'Everything CareerOS knows is stored here. You can save it to one file in Settings, Data & backup.',
      health: null, lastSyncAt: null, tokenExpiry: null, stats: {}, actions: { connectHref: '/settings?tab=data' },
    });

    await this.snapshot(userId, cards);
    const tests = new Map(((await this.db.accounts.find({ userId, 'test.at': { $exists: true } }).select('platform test').lean()) as any[]).map((a) => [a.platform as string, a.test]));
    const accounts = cards.map((c): AccountCard => {
      const s: any = c.id.startsWith('mcp:') ? servers.find((x: any) => `mcp:${x.id}` === c.id) : null;
      const [reads, acts] = c.platform === 'gmail' && gmail.reading?.enabled ? ['Answers from your contacts and applications', READS_ACTS.gmail![1]]
        : READS_ACTS[c.platform] ?? (c.group === 'ai' ? [c.state !== 'connected' ? 'Nothing now' : c.mode === 'local' || providers.find((p) => `ai:${p.id}` === c.id)?.allowPersonalData ? 'Job texts and your profile' : 'Job texts only', 'Writes drafts for you to check']
        : c.group === 'data' ? ['Everything', 'Stores everything']
        : s ? [`${s.toolSummary.read} reading ${s.toolSummary.read === 1 ? 'tool' : 'tools'}`, s.toolSummary.external ? `${s.toolSummary.external} that act outside, each after your approval` : 'Nothing outside CareerOS']
        : ['Its job listings', 'Nothing: you apply on the job page']);
      const testable = ['gmail', 'github', 'portfolio', 'database'].includes(c.id) ? ['connected', 'error'].includes(c.state) : c.id.startsWith('ai:') ? c.state === 'connected' : c.id.startsWith('mcp:') ? c.state !== 'needs_auth' : c.id.startsWith('source:') && c.state !== 'not_configured';
      return { ...c, reads: reads!, acts: acts!, testable, test: tests.get(c.id) ?? null };
    });
    return { accounts, capabilities: PLATFORM_CAPABILITIES, tiers: PERMISSION_TIERS };
  }

  private localData(): boolean {
    return /@?(localhost|127\.0\.0\.1|\[::1\]|mongo|mongodb|careeros-mongo)(:\d+)?\//.test(config().MONGODB_URI.replace(/^mongodb(\+srv)?:\/\//, ''));
  }

  /** One real call to the service, now. The result is kept with its time, so the page can say when it last worked. */
  async test(userId: string, id: string) {
    let r: { ok: boolean; detail: string };
    try {
      r = await this.check(userId, id);
    } catch (e) {
      if (e instanceof NotFoundException || (e instanceof BadRequestException && (e.getResponse() as any)?.code === 'NOTHING_TO_TEST')) throw e;
      r = { ok: false, detail: (e as Error).message.slice(0, 300) };
    }
    const test = { at: new Date(), ok: r.ok, detail: r.detail.slice(0, 300) };
    await this.db.accounts.updateOne({ userId, platform: id }, { $set: { test }, $setOnInsert: { mode: 'assisted', status: r.ok ? 'connected' : 'error' } }, { upsert: true });
    await this.audit.log({ userId, action: 'account.tested', entity: 'connected_account', meta: { id, ok: r.ok } });
    return { id, ...test };
  }

  private async check(userId: string, id: string): Promise<{ ok: boolean; detail: string }> {
    const [kind, key] = [id.split(':')[0]!, id.slice(id.indexOf(':') + 1)];
    if (id === 'gmail') return this.email.test(userId);
    if (id === 'github') return this.github.test(userId);
    if (id === 'database') {
      const t0 = Date.now();
      await this.db.users.db.db!.admin().ping();
      return { ok: true, detail: `Answered in ${Date.now() - t0} ms.` };
    }
    if (id === 'portfolio') {
      const p: any = await this.db.profiles.findOne({ userId }).select('links').lean();
      const url = p?.links?.portfolio || p?.links?.website;
      if (!url) throw new BadRequestException({ message: 'Add your website under Profile, Links first.', code: 'NOTHING_TO_TEST' });
      const u = new URL(url);
      if (NO_FETCH_HOSTS.test(u.hostname) || !(await isPublicHost(u.hostname))) return { ok: false, detail: 'This address is not a public website CareerOS can open.' };
      const res = await fetchPublic(url, { 'user-agent': config().HTTP_USER_AGENT });
      return { ok: res.ok, detail: res.ok ? 'Your website opens.' : `Your website answered with error ${res.status}.` };
    }
    if (kind === 'ai') {
      const r = await this.ai.test(userId, key);
      return { ok: r.ok, detail: r.ok ? 'It answered a test question.' : r.detail };
    }
    if (kind === 'mcp') {
      if (!/^[a-f0-9]{24}$/.test(key)) throw new BadRequestException({ message: 'Invalid server id', code: 'NOTHING_TO_TEST' });
      const s: any = (await this.mcp.list(userId)).find((x: any) => x.id === key);
      if (!s) throw new NotFoundException('Server not found');
      const h = await this.mcp.health(userId, key);
      // After a restart the line is closed although the server is one you connected: open it again, then ask.
      if (h.ok || s.status !== 'connected') return h;
      await this.mcp.connect(userId, key);
      return this.mcp.health(userId, key);
    }
    if (kind === 'source') return this.sources.health(userId, key);
    throw new BadRequestException({ message: 'There is no connection to test here. You use this site yourself, and CareerOS prepares the text.', code: 'NOTHING_TO_TEST' });
  }

  /** Revoke one connection. Requires `confirm: true` from the browser. */
  async revoke(userId: string, id: string) {
    let result: Record<string, unknown>;
    if (id === 'gmail') result = await this.email.disconnect(userId);
    else if (id === 'github') {
      await this.db.settings.updateOne({ userId }, { $set: { githubTokenEnc: null } });
      result = { ok: true, revokedAtProvider: false, note: 'Token removed from CareerOS. Delete it on GitHub as well (github.com/settings/tokens).' };
    } else if (id.startsWith('mcp:')) {
      const sid = id.slice(4);
      if (!/^[a-f0-9]{24}$/.test(sid)) throw new BadRequestException('Invalid server id');
      result = await this.mcp.disconnect(userId, sid, true);
    } else if (id.startsWith('source:')) {
      const key = id.slice(7);
      const r = await this.db.sources.updateOne({ userId, key }, { $set: { credentialsEnc: null, enabled: false, health: { ok: false, detail: 'Credentials revoked by you', checkedAt: new Date() } } });
      if (!r.matchedCount) throw new NotFoundException('No credentials stored for this source');
      result = { ok: true, revokedAtProvider: false, note: 'Key deleted from CareerOS and the source disabled. You can also rotate the key on the provider’s site.' };
    } else throw new BadRequestException('This account has nothing to revoke');
    await this.db.accounts.updateOne({ userId, platform: id }, { $set: { status: 'revoked', lastSyncAt: new Date() } });
    await this.audit.log({ userId, action: 'account.revoked', entity: 'connected_account', meta: { id } });
    return { id, ...result };
  }

  /** Persist what was shown (no secrets) so export and history include it. */
  private async snapshot(userId: string, cards: Array<Pick<AccountCard, 'id' | 'mode' | 'state' | 'identifier' | 'scopes' | 'lastSyncAt' | 'label' | 'group'>>) {
    const ops = cards
      .filter((c) => c.state !== 'not_configured' || c.mode === 'api_key')
      .map((c) => ({
        updateOne: {
          filter: { userId, platform: c.id },
          update: {
            $set: {
              mode: ['link', 'local', 'none'].includes(c.mode) ? 'assisted' : c.mode,
              identifier: c.identifier,
              scopes: c.scopes,
              status: c.state === 'connected' ? 'connected' : c.state === 'assisted' ? 'assisted' : c.state === 'revoked' ? 'revoked' : c.state === 'error' ? 'error' : 'expired',
              lastSyncAt: c.lastSyncAt,
              meta: { label: c.label, group: c.group, state: c.state },
            },
          },
          upsert: true,
        },
      }));
    if (ops.length) await this.db.accounts.bulkWrite(ops as any, { ordered: false });
  }

  private async countBySite(model: any, userId: string, field: string): Promise<Record<string, number>> {
    const sites: Record<string, RegExp> = { linkedin: /linkedin\.com/i, naukri: /naukri\.com/i, wellfound: /wellfound\.com|angel\.co/i, indeed: /indeed\./i, dice: /dice\.com/i, upwork: /upwork\.com/i };
    const out: Record<string, number> = {};
    await Promise.all(Object.entries(sites).map(async ([k, re]) => (out[k] = await model.countDocuments({ userId, [field]: re }))));
    return out;
  }

  private async countAppsBySite(userId: string): Promise<Record<string, number>> {
    const jobIds = async (re: RegExp) => (await this.db.jobs.find({ userId, url: re }).select('_id').lean()).map((j: any) => j._id);
    const sites: Record<string, RegExp> = { linkedin: /linkedin\.com/i, naukri: /naukri\.com/i, wellfound: /wellfound\.com|angel\.co/i };
    const out: Record<string, number> = {};
    for (const [k, re] of Object.entries(sites)) out[k] = await this.db.applications.countDocuments({ userId, $or: [{ source: new RegExp(k, 'i') }, { jobId: { $in: await jobIds(re) } }] });
    return out;
  }
}

const ID = /^[a-z0-9_:.-]{2,80}$/i;
const revokeSchema = z.object({ confirm: z.literal(true) });

@ApiTags('accounts')
@Controller('accounts')
export class AccountsController {
  constructor(private readonly svc: AccountsService) {}
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  /** Human-only: browser session + CSRF + explicit confirm. */
  @Post(':id/revoke')
  revoke(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(revokeSchema)) _b: z.infer<typeof revokeSchema>) {
    if (!ID.test(id)) throw new BadRequestException('Invalid account id');
    return this.svc.revoke(u.id, id);
  }
  @Post(':id/test')
  test(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    if (!ID.test(id)) throw new BadRequestException('Invalid account id');
    return this.svc.test(u.id, id);
  }
}

@Module({ imports: [EmailModule, McpModule, JobSourcesModule, GithubModule, AiModule], providers: [AccountsService], controllers: [AccountsController] })
export class AccountsModule {}
