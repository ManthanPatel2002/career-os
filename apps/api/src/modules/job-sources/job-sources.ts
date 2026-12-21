import { BadRequestException, Body, Controller, Get, Injectable, Logger, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DEFAULT_JOB_TITLES, LOCATION_TIER_LABELS, jobSourceConfigSchema, searchRunSchema } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, paged } from '../../common/common';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { JobsModule, JobsService } from '../jobs/jobs';
import { MatchingModule, MatchingService } from '../matching/matching';
import { NotificationsModule, NotificationsService } from '../notifications/notifications';
import { ProfileModule, ProfileService } from '../profile/profile';
import { ADAPTERS, ADAPTER_MAP, HttpError, type AdapterContext } from './adapters';

const TIER_LOCATIONS: Record<number, string[]> = { 1: ['Ahmedabad'], 2: ['Gandhinagar'], 3: ['Gujarat', 'Vadodara', 'Surat', 'Rajkot'], 4: ['India', 'Bengaluru', 'Pune', 'Hyderabad', 'Mumbai'], 5: ['Remote India'], 6: [] };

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
    return { credentials: creds, options: doc?.options ?? {}, fetch, doc };
  }

  async list(userId: string) {
    const docs: any[] = await this.db.sources.find({ userId }).select('+credentialsEnc').lean();
    const byKey = new Map(docs.map((d) => [d.key, d]));
    return ADAPTERS.map((a) => {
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
      };
    });
  }

  async configure(userId: string, key: string, input: z.infer<typeof jobSourceConfigSchema>) {
    const a = ADAPTER_MAP.get(key);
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
    const a = ADAPTER_MAP.get(key);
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
    const tiers: number[] = params.tiers?.length ? params.tiers : (p.preferences?.locationTiers ?? [1, 2, 3, 4, 5, 6]);
    const locations = [...new Set(tiers.flatMap((t) => TIER_LOCATIONS[t] ?? []))];
    const enabled: any[] = await this.db.sources.find({ userId, enabled: true }).lean();
    const keys = (params.sources?.length ? params.sources : enabled.map((s) => s.key)).filter((k) => ADAPTER_MAP.get(k)?.info.access !== 'manual');
    const search = await this.db.searches.create({ userId, trigger, params: { titles, tiers, sources: keys, includeFreelance: params.includeFreelance ?? true }, status: 'running', startedAt: new Date(), automationRunId });
    const perSource: any[] = [];
    const createdIds: string[] = [];
    for (const key of keys) {
      const a = ADAPTER_MAP.get(key)!;
      const t0 = Date.now();
      const ctx = await this.ctx(userId, key);
      try {
        const raws = await a.search({ titles, locations, remote: tiers.includes(5) || tiers.includes(6), limit: 50, includeFreelance: params.includeFreelance ?? true }, ctx);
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
