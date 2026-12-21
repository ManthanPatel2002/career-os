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
import { ApiTags } from '@nestjs/swagger';
import { PERMISSION_TIERS } from '@careeros/config';
import { CAPABILITY_MAP, PLATFORM_CAPABILITIES, type PlatformCapability } from '@careeros/integrations';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe } from '../../common/common';
import { AuditService } from '../../database/audit.service';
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
  group: 'communication' | 'code' | 'job_platforms' | 'mcp' | 'job_apis' | 'calendar';
  mode: 'oauth' | 'api_key' | 'mcp' | 'assisted' | 'link' | 'none';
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
}

const capOf = (c: PlatformCapability | undefined) => (c ? { discover: c.discover, apply: c.apply, message: c.message, email: c.email } : null);

@Injectable()
export class AccountsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly mcp: McpService,
    private readonly sources: JobSourcesService,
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
      this.db.jobs.countDocuments({ userId, kind: 'hiring_post' }),
    ]);
    const cards: AccountCard[] = [];

    // Gmail (send-only OAuth).
    const g = gmail.account;
    cards.push({
      id: 'gmail',
      platform: 'gmail',
      label: 'Gmail',
      group: 'communication',
      mode: 'oauth',
      state: !gmail.oauthConfigured ? 'not_configured' : gmail.connected ? 'connected' : g?.status === 'revoked' ? 'revoked' : g?.status === 'error' ? 'error' : 'not_connected',
      identifier: g?.email ?? null,
      scopes: g?.scopes?.length ? g.scopes : gmail.scopes,
      can: capOf(CAPABILITY_MAP.get('email')),
      canCondition: null,
      note: gmail.note ?? 'Send-only permission: CareerOS cannot read your inbox. Every email is shown to you and needs your approval before it is sent.',
      health: g ? { ok: gmail.connected, detail: g.lastError ?? (gmail.connected ? 'Token stored encrypted' : `Status: ${g.status}`), checkedAt: null } : null,
      lastSyncAt: g?.connectedAt ?? null,
      tokenExpiry: gmail.connected ? 'Access token refreshes automatically; valid until you revoke it' : null,
      stats: { sent: await this.db.emails.countDocuments({ userId, status: 'sent' }) },
      actions: { connectHref: '/email', revoke: gmail.connected },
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
      actions: { connectHref: '/portfolio', revoke: tokenSet, revokeNote: 'Removes the token from CareerOS. GitHub has no API to revoke a personal access token for you: delete it at github.com/settings/tokens too.' },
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
      actions: { connectHref: '/profile' },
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
        actions: { connectHref: key === 'linkedin' ? '/hiring-posts' : '/integrations' },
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
      note: 'Optional and not built yet. Interviews are kept in CareerOS and can be exported as .ics from Interview Prep.',
      health: null,
      lastSyncAt: null,
      tokenExpiry: null,
      stats: {},
      actions: {},
    });

    await this.snapshot(userId, cards);
    return { accounts: cards, capabilities: PLATFORM_CAPABILITIES, tiers: PERMISSION_TIERS };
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
  private async snapshot(userId: string, cards: AccountCard[]) {
    const ops = cards
      .filter((c) => c.state !== 'not_configured' || c.mode === 'api_key')
      .map((c) => ({
        updateOne: {
          filter: { userId, platform: c.id },
          update: {
            $set: {
              mode: c.mode === 'link' || c.mode === 'none' ? 'assisted' : c.mode,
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
    if (!/^[a-z0-9_:-]{2,80}$/i.test(id)) throw new BadRequestException('Invalid account id');
    return this.svc.revoke(u.id, id);
  }
}

@Module({ imports: [EmailModule, McpModule, JobSourcesModule], providers: [AccountsService], controllers: [AccountsController] })
export class AccountsModule {}
