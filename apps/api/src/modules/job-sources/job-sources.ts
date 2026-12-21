import { BadRequestException, Body, Controller, Delete, Get, Injectable, Logger, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DEFAULT_JOB_TITLES, DEFAULT_LOCATION_TIERS, LOCATION_TIER_LABELS, jobSourceConfigSchema, searchRunSchema } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, paged } from '../../common/common';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { JobsModule, JobsService, guardedFetch } from '../jobs/jobs';
import { MatchingModule, MatchingService } from '../matching/matching';
import { NotificationsModule, NotificationsService } from '../notifications/notifications';
import { ProfileModule, ProfileService } from '../profile/profile';
import { ADAPTERS, ADAPTER_MAP, HttpError, buildCustomAdapter, customSourceDefSchema, type AdapterContext, type CustomSourceDef, type JobSourceAdapter } from '@careeros/integrations';
import { randomBytes } from 'node:crypto';
import { config } from '../../config';

/** Implemented by the MCP module; registered at runtime so job sources can use MCP tools without a module cycle. */
export interface McpToolCaller {
  callForSource(userId: string, serverId: string, tool: string, args: Record<string, unknown>): Promise<{ structured: unknown; text: string }>;
}
export const MCP_CALLER: { current: McpToolCaller | null } = { current: null };

const TIER_LOCATIONS: Record<number, string[]> = { 1: ['Ahmedabad'], 2: ['Gandhinagar'], 3: ['Gujarat', 'Vadodara', 'Surat', 'Rajkot'], 4: ['Remote India'], 5: ['India', 'Bengaluru', 'Pune', 'Hyderabad', 'Mumbai'], 6: [], 7: [], 8: [] };

@Injectable()
export class JobSourcesService {
  private readonly logger = new Logger('JobSources');
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly jobs: JobsService,
    private readonly matching: MatchingService,
    private readonly notifications: NotificationsService,
    private readonly profile: ProfileService,
    private readonly audit: AuditService,
  ) {}

  private async ctx(userId: string, key: string): Promise<AdapterContext & { doc: any }> {
    const doc: any = await this.db.sources.findOne({ userId, key }).select('+credentialsEnc').lean();
    const creds = doc?.credentialsEnc ? JSON.parse(this.crypto.decrypt(doc.credentialsEnc) ?? '{}') : {};
    return { credentials: creds, options: doc?.options ?? {}, fetch: doc?.custom ? guardedFetch : fetch, userAgent: config().HTTP_USER_AGENT, doc };
  }

  /** Build the adapter for a key: built-in from code, custom from its stored definition. */
  adapterFromDoc(userId: string, key: string, doc: any): JobSourceAdapter | null {
    const builtIn = ADAPTER_MAP.get(key);
    if (builtIn) return builtIn;
    if (!doc?.custom) return null;
    const def = customSourceDefSchema.safeParse(doc.custom);
    if (!def.success) return null;
    return buildCustomAdapter(key, def.data, { callMcpTool: MCP_CALLER.current ? (sid, tool, args) => MCP_CALLER.current!.callForSource(userId, sid, tool, args) : undefined });
  }

  async adapterFor(userId: string, key: string): Promise<JobSourceAdapter | null> {
    if (ADAPTER_MAP.has(key)) return ADAPTER_MAP.get(key)!;
    const doc: any = await this.db.sources.findOne({ userId, key }).lean();
    return this.adapterFromDoc(userId, key, doc);
  }

  async list(userId: string) {
    const docs: any[] = await this.db.sources.find({ userId }).select('+credentialsEnc').lean();
    const byKey = new Map(docs.map((d) => [d.key, d]));
    const custom = docs.filter((d) => d.custom).map((d) => this.adapterFromDoc(userId, d.key, d)).filter((a): a is JobSourceAdapter => !!a);
    return [...ADAPTERS, ...custom].map((a) => {
      const d = byKey.get(a.info.key);
      const creds = d?.credentialsEnc ? JSON.parse(this.crypto.decrypt(d.credentialsEnc) ?? '{}') : {};
      const missing = a.info.credentials.filter((c) => !creds[c.key]).map((c) => c.label);
      let state: 'connected' | 'needs_credentials' | 'manual_only' | 'disabled' | 'error' | 'not_verified';
      if (a.info.access === 'manual') state = 'manual_only';
      else if (missing.length) state = 'needs_credentials';
      else if (!d?.enabled) state = 'disabled';
      else if (d?.health?.ok) state = 'connected';
      else if (d?.lastStatus === 'error' || d?.lastStatus === 'blocked' || d?.health?.ok === false) state = 'error';
      else state = 'not_verified';
      const { searchUrl, options: optionDefs, ...info } = a.info;
      return {
        ...info,
        enabled: !!d?.enabled,
        state,
        missingCredentials: missing,
        credentialsSet: Object.fromEntries(a.info.credentials.map((c) => [c.key, c.secret ? this.crypto.mask(creds[c.key]) : (creds[c.key] ?? null)])),
        options: d?.options ?? {},
        health: d?.health ?? null,
        lastRunAt: d?.lastRunAt ?? null,
        lastStatus: d?.lastStatus ?? 'never',
        lastError: d?.lastError ?? null,
        lastCount: d?.lastCount ?? null,
        hasSearchUrl: !!searchUrl,
        optionDefs: optionDefs ?? [],
        custom: d?.custom ?? null,
        discoveredFrom: d?.discoveredFrom ?? null,
        consecutiveFailures: d?.consecutiveFailures ?? 0,
        circuitOpenUntil: d?.circuitOpenUntil ?? null,
        minIntervalMinutes: d?.minIntervalMinutes ?? null,
      };
    });
  }

  /** Add a user-defined source. It starts disabled until a test succeeds or the user enables it. */
  async addCustom(userId: string, def: CustomSourceDef) {
    if (def.type === 'mcp_tool') {
      const tool: any = await this.db.mcpTools.findOne({ userId, serverId: def.serverId, name: def.tool }).lean();
      if (!tool) throw new BadRequestException('That MCP tool is not registered. Connect the server and refresh its tools first.');
      if (tool.tier !== 'read') throw new BadRequestException('Only read-tier MCP tools can be used as job sources.');
    }
    const key = `custom_${randomBytes(5).toString('hex')}`;
    await this.db.sources.create({ userId, key, enabled: false, custom: def, label: def.label });
    await this.audit.log({ userId, action: 'job_source.custom_add', entity: 'job_source', entityId: key, meta: { type: def.type } });
    return (await this.list(userId)).find((s) => s.key === key);
  }

  /** Try a definition without saving it: returns the first listings exactly as they would be stored. */
  async previewCustom(userId: string, def: CustomSourceDef) {
    const a = buildCustomAdapter('preview', def, { callMcpTool: MCP_CALLER.current ? (sid, tool, args) => MCP_CALLER.current!.callForSource(userId, sid, tool, args) : undefined });
    try {
      const jobs = await a.search({ titles: [], locations: [], remote: false, limit: 10, includeFreelance: true }, { credentials: {}, options: {}, fetch: guardedFetch, userAgent: config().HTTP_USER_AGENT });
      return { ok: true, count: jobs.length, sample: jobs.slice(0, 5) };
    } catch (e) {
      return { ok: false, count: 0, sample: [], error: (e as Error).message.slice(0, 300) };
    }
  }

  async removeCustom(userId: string, key: string) {
    const r = await this.db.sources.deleteOne({ userId, key, custom: { $ne: null } });
    if (!r.deletedCount) throw new NotFoundException('Custom source not found');
    await this.db.cursors.deleteOne({ userId, key });
    await this.audit.log({ userId, action: 'job_source.custom_remove', entity: 'job_source', entityId: key });
    return { ok: true };
  }

  async configure(userId: string, key: string, input: z.infer<typeof jobSourceConfigSchema>) {
    const a = await this.adapterFor(userId, key);
    if (!a) throw new NotFoundException('Unknown source');
    if (a.info.access === 'manual' && input.enabled) throw new BadRequestException(`${a.info.label} is manual-only and cannot be enabled for automated search.`);
    const set: Record<string, unknown> = {};
    if (input.enabled !== undefined) set.enabled = input.enabled;
    if (input.options) set.options = input.options;
    if (input.credentials) {
      const current = (await this.ctx(userId, key)).credentials;
      const allowed = new Set(a.info.credentials.map((c) => c.key));
      const merged = { ...current };
      for (const [k, v] of Object.entries(input.credentials)) if (allowed.has(k)) v ? (merged[k] = v) : delete merged[k];
      set.credentialsEnc = this.crypto.encrypt(JSON.stringify(merged));
      set.health = null;
    }
    await this.db.sources.updateOne({ userId, key }, { $set: set, $setOnInsert: { userId, key } }, { upsert: true });
    await this.audit.log({ userId, action: 'job_source.configure', entity: 'job_source', entityId: key, meta: { enabled: input.enabled, credentialsChanged: !!input.credentials } });
    return (await this.list(userId)).find((s) => s.key === key);
  }

  async health(userId: string, key: string) {
    const a = await this.adapterFor(userId, key);
    if (!a) throw new NotFoundException('Unknown source');
    const ctx = await this.ctx(userId, key);
    let result: { ok: boolean; detail: string };
    try {
      result = await a.healthCheck(ctx);
    } catch (e) {
      result = { ok: false, detail: (e as Error).message.slice(0, 300) };
    }
    await this.db.sources.updateOne({ userId, key }, { $set: { health: { ...result, checkedAt: new Date() } }, $setOnInsert: { userId, key } }, { upsert: true });
    return result;
  }

  /** Deep links for manual platforms with the user's titles and priority locations. */
  async searchLinks(userId: string) {
    const p: any = await this.profile.get(userId);
    const titles: string[] = (p.preferences?.jobTitles?.length ? p.preferences.jobTitles : DEFAULT_JOB_TITLES).slice(0, 6);
    const locations = ['Ahmedabad', 'Gandhinagar', 'Gujarat', 'India', 'Remote'];
    return ADAPTERS.filter((a) => a.info.searchUrl).map((a) => ({
      key: a.info.key,
      label: a.info.label,
      links: titles.slice(0, 4).flatMap((t) => locations.map((l) => ({ title: t, location: l, url: a.info.searchUrl!(t, l) }))),
    }));
  }

  /** Run discovery across enabled sources; record results honestly per source. */
  async run(userId: string, params: z.infer<typeof searchRunSchema>, trigger: 'manual' | 'automation' = 'manual', automationRunId?: string) {
    const p: any = await this.profile.get(userId);
    const titles = params.titles?.length ? params.titles : (p.preferences?.jobTitles?.length ? p.preferences.jobTitles : DEFAULT_JOB_TITLES);
    const tiers: number[] = params.tiers?.length ? params.tiers : (p.preferences?.locationTiers ?? DEFAULT_LOCATION_TIERS);
    const locations = [...new Set(tiers.flatMap((t) => TIER_LOCATIONS[t] ?? []))];
    const enabled: any[] = await this.db.sources.find({ userId, enabled: true }).lean();
    const enabledDocs = new Map(enabled.map((d) => [d.key, d]));
    const keys = (params.sources?.length ? params.sources : enabled.map((s) => s.key)).filter((k) => {
      const ad = ADAPTER_MAP.get(k) ?? (enabledDocs.get(k)?.custom ? this.adapterFromDoc(userId, k, enabledDocs.get(k)) : null);
      return !!ad && ad.info.access !== 'manual';
    });
    const search = await this.db.searches.create({ userId, trigger, params: { titles, tiers, sources: keys, includeFreelance: params.includeFreelance ?? true }, status: 'running', startedAt: new Date(), automationRunId });
    const perSource: any[] = [];
    const createdIds: string[] = [];
    for (const key of keys) {
      const a = (await this.adapterFor(userId, key))!;
      const t0 = Date.now();
      const ctx = await this.ctx(userId, key);
      try {
        const raws = await a.search({ titles, locations, remote: tiers.includes(4) || tiers.includes(6) || tiers.includes(7), limit: 50, includeFreelance: params.includeFreelance ?? true }, ctx);
        const r = await this.jobs.ingest(userId, raws, key, a.info.label);
        createdIds.push(...r.createdIds);
        perSource.push({ source: key, fetched: r.fetched, created: r.created, updated: r.updated, duplicates: r.duplicates, skipped: r.skipped, durationMs: Date.now() - t0 });
        await this.db.sources.updateOne({ userId, key }, { $set: { lastRunAt: new Date(), lastStatus: 'ok', lastError: null, lastCount: r.fetched, health: { ok: true, detail: `Last run fetched ${r.fetched} listings`, checkedAt: new Date() } } });
      } catch (e) {
        const msg = (e as Error).message.slice(0, 300);
        const blocked = e instanceof HttpError && (e.status === 401 || e.status === 403);
        perSource.push({ source: key, fetched: 0, created: 0, updated: 0, duplicates: 0, skipped: 0, error: msg, durationMs: Date.now() - t0 });
        await this.db.sources.updateOne({ userId, key }, { $set: { lastRunAt: new Date(), lastStatus: blocked ? 'blocked' : 'error', lastError: msg, health: { ok: false, detail: msg, checkedAt: new Date() } } });
        await this.notifications.notify(userId, { type: 'integration_failure', title: `${a.info.label} failed`, body: msg, link: '/integrations', dedupeKey: `source_fail:${key}:${new Date().toISOString().slice(0, 10)}` });
        this.logger.warn(`source ${key} failed: ${msg}`);
      }
    }
    const totals = perSource.reduce((acc, s) => ({ fetched: acc.fetched + s.fetched, created: acc.created + s.created, updated: acc.updated + s.updated, duplicates: acc.duplicates + s.duplicates }), { fetched: 0, created: 0, updated: 0, duplicates: 0 });
    const errors = perSource.filter((s) => s.error).length;
    const status = !keys.length ? 'completed' : errors === keys.length ? 'failed' : errors ? 'partial' : 'completed';
    await this.db.searches.updateOne({ _id: search._id }, { $set: { perSource, totals, status, finishedAt: new Date() } });

    // Score new jobs and alert on high matches (once per job).
    if (createdIds.length) await this.matching.matchJobs(userId, createdIds, { force: true });
    const highAlerts = await this.alertHighMatches(userId, createdIds);
    return { searchId: String(search._id), status, totals, perSource, highMatchAlerts: highAlerts, noSourcesEnabled: !keys.length };
  }

  async alertHighMatches(userId: string, jobIds: string[]) {
    if (!jobIds.length) return 0;
    const s: any = await this.db.settings.findOne({ userId }).select('notifications').lean();
    const threshold = s?.notifications?.highMatchThreshold ?? 75;
    const matches: any[] = await this.db.matches.find({ userId, jobId: { $in: jobIds }, score: { $gte: threshold } }).lean();
    let n = 0;
    for (const m of matches) {
      const job: any = await this.db.jobs.findOne({ _id: m.jobId }).select('title company kind locationTier notifiedScore').lean();
      if (!job || (job.notifiedScore != null && Math.abs(job.notifiedScore - m.score) < 5)) continue;
      const created = await this.notifications.notify(userId, {
        type: job.kind === 'freelance' || job.kind === 'hiring_post' ? 'freelance' : 'high_match',
        title: `${m.score}% match: ${job.title}`,
        body: `${job.company ?? 'Unknown company'} · ${LOCATION_TIER_LABELS[job.locationTier as 0] ?? ''}`,
        link: `/jobs/${job._id}`,
        dedupeKey: `match:${job._id}`,
      });
      if (created) {
        n++;
        await this.db.jobs.updateOne({ _id: job._id }, { notifiedAt: new Date(), notifiedScore: m.score });
      }
    }
    return n;
  }

  async history(userId: string, page: number, limit: number) {
    const [items, total] = await Promise.all([this.db.searches.find({ userId }).sort({ startedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), this.db.searches.countDocuments({ userId })]);
    return paged(items, total, page, limit);
  }
}

const historyQuery = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) });

@ApiTags('job-sources')
@Controller('job-sources')
export class JobSourcesController {
  constructor(private readonly svc: JobSourcesService) {}
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Post('custom')
  addCustom(@CurrentUser() u: AuthUser, @Body(new ZodPipe(customSourceDefSchema)) body: CustomSourceDef) {
    return this.svc.addCustom(u.id, body);
  }
  @Post('custom/preview')
  previewCustom(@CurrentUser() u: AuthUser, @Body(new ZodPipe(customSourceDefSchema)) body: CustomSourceDef) {
    return this.svc.previewCustom(u.id, body);
  }
  @Delete('custom/:key')
  removeCustom(@CurrentUser() u: AuthUser, @Param('key') key: string) {
    return this.svc.removeCustom(u.id, key);
  }
  @Get('search-links')
  links(@CurrentUser() u: AuthUser) {
    return this.svc.searchLinks(u.id);
  }
  @Put(':key')
  configure(@CurrentUser() u: AuthUser, @Param('key') key: string, @Body(new ZodPipe(jobSourceConfigSchema)) body: z.infer<typeof jobSourceConfigSchema>) {
    return this.svc.configure(u.id, key, body);
  }
  @Post(':key/health')
  health(@CurrentUser() u: AuthUser, @Param('key') key: string) {
    return this.svc.health(u.id, key);
  }
}

@ApiTags('job-search')
@Controller('job-search')
export class JobSearchController {
  constructor(private readonly svc: JobSourcesService) {}
  @Post('run')
  run(@CurrentUser() u: AuthUser, @Body(new ZodPipe(searchRunSchema)) body: z.infer<typeof searchRunSchema>) {
    return this.svc.run(u.id, body, 'manual');
  }
  @Get('history')
  history(@CurrentUser() u: AuthUser, @Query(new ZodPipe(historyQuery)) q: z.infer<typeof historyQuery>) {
    return this.svc.history(u.id, q.page, q.limit);
  }
}

@Module({
  imports: [JobsModule, MatchingModule, NotificationsModule, ProfileModule],
  providers: [JobSourcesService],
  controllers: [JobSourcesController, JobSearchController],
  exports: [JobSourcesService],
})
export class JobSourcesModule {}
