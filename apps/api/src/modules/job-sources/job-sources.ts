import { BadRequestException, Body, Controller, Delete, Get, Injectable, Logger, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DEFAULT_JOB_TITLES, DEFAULT_LOCATION_TIERS, NO_SCAN_RULES, jobSourceConfigSchema, searchRunSchema, tierLabels, tierSearchLocations, type ScanRules } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, paged } from '../../common/common';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import type { Model } from 'mongoose';
import { oneAtATime } from '../../common/one-at-a-time';
import { keepAlive, markInterrupted } from '../../common/alive';
import { guardedFetch } from '../../common/public-fetch';
import { safetyOf } from '../../common/safety';
import { JobsModule, JobsService } from '../jobs/jobs';
import { MatchingModule, MatchingService } from '../matching/matching';
import { NotificationsModule, NotificationsService } from '../notifications/notifications';
import { PostsModule, PostsService } from '../posts/posts';
import { ProfileModule, ProfileService } from '../profile/profile';
import { ADAPTERS, ADAPTER_MAP, BOARD_PROVIDERS, MIN_INTERVAL_MINUTES, type RawJob, HttpError, buildCustomAdapter, discoverBoards, customSourceDefSchema, type AdapterContext, type CustomSourceDef, type JobSourceAdapter, type SearchQuery, abilitiesOf } from '@careeros/integrations';
import { createHash, randomBytes } from 'node:crypto';
import { CIRCUIT_BREAKER_DEFAULTS, DEFAULT_MIN_INTERVAL_MINUTES, restMinutes as restFor } from '@careeros/config';
import { config } from '../../config';

/** Implemented by the MCP module; registered at runtime so job sources can use MCP tools without a module cycle. */
export interface McpToolCaller {
  callForSource(userId: string, serverId: string, tool: string, args: Record<string, unknown>): Promise<{ structured: unknown; text: string }>;
}
export const MCP_CALLER: { current: McpToolCaller | null } = { current: null };

/** A scan that looks only for new listings reaches back this much further than the last good scan. */
export const LOOK_BACK_MS = 48 * 3600_000;

/** So many sources are asked at the same time. */
export const SOURCES_AT_ONCE = 4;

export interface SourceEntry {
  source: string; label: string; fetched: number; created: number; updated: number; duplicates: number; skipped: number; durationMs: number; attempts: number;
  filtered?: number; toCheck?: number; olderThanCursor?: number; unchanged?: number; rematched?: number; error?: string; skippedReason?: string;
}
export interface SourceResult {
  entry: SourceEntry;
  createdIds: string[];
  changedIds: string[];
  /** Openings you had before and that this source showed again. */
  sameIds: string[];
  raws?: RawJob[];
}
/** What to ask a source for, and which memory says what is new. */
export interface SourceScan {
  query: SearchQuery;
  onlyNew: boolean;
  /** Keep the pause a source asks for between two calls. */
  paced: boolean;
  memory: { model: Model<any>; where: (key: string) => Record<string, unknown> };
  /** Published in this time. A listing without a date stays in: its date is not known. */
  between?: { from: Date | null; to: Date | null };
  /** Called with what the source answered, before anything is made of it. */
  keep?: (key: string, raws: RawJob[]) => Promise<void>;
  /** What only web search needs. */
  web?: Pick<AdapterContext, 'readPage' | 'closedSite' | 'onLinks'>;
}

/** Works through a list, `n` at a time, and keeps the order of the list. */
export async function inGroups<T, R>(items: T[], n: number, work: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await work(items[i]!, i);
  }));
  return out;
}

// Search phrases per tier come from the user's location preferences (tierSearchLocations).

/** Keys from the settings file of the server. What was entered in the app comes first. */
function serverCredentials(key: string): Record<string, string> {
  const c = config();
  const all: Record<string, Record<string, string | undefined>> = {
    adzuna: { appId: c.ADZUNA_APP_ID, appKey: c.ADZUNA_APP_KEY },
    jooble: { apiKey: c.JOOBLE_API_KEY },
    brave_search: { apiKey: c.BRAVE_SEARCH_API_KEY },
    findwork: { apiKey: c.FINDWORK_API_KEY },
    reed: { apiKey: c.REED_API_KEY },
    usajobs: { apiKey: c.USAJOBS_API_KEY, email: c.USAJOBS_EMAIL },
    themuse: { apiKey: c.THEMUSE_API_KEY },
    freelancer: { token: c.FREELANCER_TOKEN },
  };
  // Of a pair that is only half there, the page names the missing half.
  return Object.fromEntries(Object.entries(all[key] ?? {}).filter((e): e is [string, string] => !!e[1]));
}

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
    private readonly posts: PostsService,
  ) {}

  private async ctx(userId: string, key: string): Promise<AdapterContext & { doc: any }> {
    const doc: any = await this.db.sources.findOne({ userId, key }).select('+credentialsEnc').lean();
    const creds = doc?.credentialsEnc ? JSON.parse(this.crypto.decrypt(doc.credentialsEnc) ?? '{}') : serverCredentials(key);
    return { credentials: creds, options: doc?.options ?? {}, fetch: doc?.custom || (ADAPTER_MAP.get(key)?.info.guarded && this.typed(doc)) ? guardedFetch : fetch, userAgent: config().HTTP_USER_AGENT, doc };
  }

  /** Has the user typed an address of their own? The addresses CareerOS brings along are known. */
  private typed(doc: any) {
    return ['server', 'feeds', 'postFeeds'].some((k) => !!String(doc?.options?.[k] ?? '').trim());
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
      const creds = d?.credentialsEnc ? JSON.parse(this.crypto.decrypt(d.credentialsEnc) ?? '{}') : serverCredentials(a.info.key);
      const missing = a.info.credentials.filter((c) => !c.optional && !creds[c.key]).map((c) => c.label);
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
        abilities: abilitiesOf(a.info),
        enabled: !!d?.enabled,
        state,
        missingCredentials: missing,
        credentialsSet: Object.fromEntries(a.info.credentials.map((c) => [c.key, c.secret ? this.crypto.mask(creds[c.key]) : (creds[c.key] ?? null)])),
        options: d?.options ?? {},
        health: d?.health ?? null,
        lastRunAt: d?.lastRunAt ?? null,
        lastOkAt: d?.lastOkAt ?? (d?.lastStatus === 'ok' ? d.lastRunAt : null) ?? null,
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

  /** Company job boards seen in your listings that you do not follow yet. */
  async boardSuggestions(userId: string) {
    const jobs: any[] = await this.db.jobs.find({ userId }).sort({ firstSeenAt: -1 }).limit(3000).select('url applyUrl description company').lean();
    const docs: any[] = await this.db.sources.find({ userId, key: { $in: BOARD_PROVIDERS } }).lean();
    const followed = new Set<string>();
    for (const d of docs) {
      for (const s of String(d.options?.companies ?? '').split(/[\s,]+/).filter(Boolean)) followed.add(`${d.key}:${s.toLowerCase()}`);
      for (const s of d.options?.dismissed ?? []) followed.add(`${d.key}:${s}`);
    }
    return discoverBoards(jobs.map((j) => ({ url: j.url, applyUrl: j.applyUrl, description: (j.description ?? '').slice(0, 20000), company: j.company })))
      .filter((b) => !followed.has(`${b.provider}:${b.slug}`))
      .slice(0, 100);
  }

  async followBoard(userId: string, provider: string, slug: string, follow: boolean) {
    if (!BOARD_PROVIDERS.includes(provider as never)) throw new BadRequestException('Unknown board provider');
    const s = slug.toLowerCase();
    if (!/^[a-z0-9._-]{1,80}$/.test(s)) throw new BadRequestException('Invalid company identifier');
    const doc: any = await this.db.sources.findOne({ userId, key: provider }).lean();
    const options = { ...(doc?.options ?? {}) };
    if (follow) {
      const list = String(options.companies ?? '').split(/[\s,]+/).filter(Boolean);
      if (!list.includes(s)) list.push(s);
      options.companies = list.slice(0, 50).join(', ');
    } else {
      options.dismissed = [...new Set([...(options.dismissed ?? []), s])].slice(-500);
    }
    await this.db.sources.updateOne({ userId, key: provider }, { $set: { options, ...(follow ? { enabled: true } : {}) }, $setOnInsert: { userId, key: provider } }, { upsert: true });
    await this.audit.log({ userId, action: follow ? 'job_source.follow_board' : 'job_source.dismiss_board', entity: 'job_source', entityId: provider, meta: { slug: s } });
    return { ok: true, provider, slug: s, followed: follow };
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
    if (input.enabled) Object.assign(set, { consecutiveFailures: 0, circuitOpenUntil: null });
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

  /** Switches on the open job sites that need no account or key. One you switched off yourself stays off. */
  async enableFree(userId: string, keys?: string[]) {
    const known = new Set((await this.db.sources.find({ userId }).select('key').lean() as any[]).map((d) => d.key));
    const free = ADAPTERS.filter((a) => ['public_api', 'feed'].includes(a.info.access) && !a.info.credentials.length && !a.info.optIn && !known.has(a.info.key) && (!keys || keys.includes(a.info.key)));
    for (const a of free) await this.db.sources.updateOne({ userId, key: a.info.key }, { $set: { enabled: true }, $setOnInsert: { userId, key: a.info.key } }, { upsert: true });
    if (free.length) await this.audit.log({ userId, action: 'job_source.enable_free', meta: { keys: free.map((a) => a.info.key) } });
    return { enabled: free.map((a) => ({ key: a.info.key, label: a.info.label })) };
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
    // A passed test ends the pause.
    await this.db.sources.updateOne({ userId, key }, { $set: { health: { ...result, checkedAt: new Date() }, ...(result.ok ? { circuitOpenUntil: null, consecutiveFailures: 0 } : {}) }, $setOnInsert: { userId, key } }, { upsert: true });
    return result;
  }

  /** Deep links for manual platforms with the user's titles and priority locations. */
  async searchLinks(userId: string) {
    const p: any = await this.profile.get(userId);
    const titles: string[] = (p.preferences?.jobTitles?.length ? p.preferences.jobTitles : DEFAULT_JOB_TITLES).slice(0, 6);
    const prefs = await this.profile.locationPrefs(userId);
    const locations = [...prefs.areas.map((a) => a.label), prefs.homeCountry.name, 'Remote'];
    return ADAPTERS.filter((a) => a.info.searchUrl).map((a) => ({
      key: a.info.key,
      label: a.info.label,
      links: titles.slice(0, 4).flatMap((t) => locations.map((l) => ({ title: t, location: l, url: a.info.searchUrl!(t, l) }))),
    }));
  }

  /**
   * Run discovery across enabled sources and record results honestly per source.
   *
   * full: every enabled source, cursors ignored (but updated).
   * incremental: sources whose per-source interval has passed; listings older than the source's
   *   cursor or already seen unchanged are skipped; only new or changed jobs are re-matched.
   * Both: open circuit breakers are skipped, transient errors are retried once, and a run in which
   * every attempted source failed is recorded as failed.
   */
  async run(userId: string, params: z.infer<typeof searchRunSchema>, trigger: 'manual' | 'automation' = 'manual', automationRunId?: string, mode: 'full' | 'incremental' = 'full') {
    const p: any = await this.profile.get(userId);
    const titles = params.titles?.length ? params.titles : (p.preferences?.jobTitles?.length ? p.preferences.jobTitles : DEFAULT_JOB_TITLES);
    const tiers: number[] = params.tiers?.length ? params.tiers : (p.preferences?.locationTiers ?? DEFAULT_LOCATION_TIERS);
    const prefs = await this.profile.locationPrefs(userId);
    const tierLocs = tierSearchLocations(prefs);
    const locations = [...new Set(tiers.flatMap((t) => tierLocs[t] ?? []))];
    const enabled: any[] = await this.db.sources.find({ userId, enabled: true }).lean();
    const enabledDocs = new Map(enabled.map((d) => [d.key, d]));
    const keys = [...new Set(params.sources?.length ? params.sources : enabled.map((s) => s.key))].filter((k) => {
      const ad = ADAPTER_MAP.get(k) ?? (enabledDocs.get(k)?.custom ? this.adapterFromDoc(userId, k, enabledDocs.get(k)) : null);
      return !!ad && ad.info.access !== 'manual' && !ad.info.researchOnly;
    });
    const search = await this.db.searches.create({ userId, trigger, mode, params: { titles, tiers, sources: keys, includeFreelance: params.includeFreelance ?? true }, status: 'running', startedAt: new Date(), aliveAt: new Date(), automationRunId });
    const alive = keepAlive(this.db.searches, search._id);
    let status = 'failed';
    try {
      const plan: SourceScan = {
        query: { titles, locations, homeCountry: { name: prefs.homeCountry.name, code: prefs.homeCountry.code }, remote: tiers.includes(4) || tiers.includes(6) || tiers.includes(7), limit: 50, includeFreelance: params.includeFreelance ?? true },
        onlyNew: mode === 'incremental', paced: mode === 'incremental', memory: { model: this.db.cursors, where: (key) => ({ userId, key }) },
      };
      const done = await inGroups(keys, SOURCES_AT_ONCE, async (key) => {
        const r = await this.scanSource(userId, key, plan);
        await this.db.searches.updateOne({ _id: search._id }, { $push: { perSource: r.entry } });
        return r;
      });
      const perSource = done.map((d) => d.entry);
      const totals = perSource.reduce((acc, s) => ({ fetched: acc.fetched + s.fetched, created: acc.created + s.created, updated: acc.updated + s.updated, duplicates: acc.duplicates + s.duplicates, filtered: acc.filtered + (s.filtered ?? 0) }), { filtered: 0, fetched: 0, created: 0, updated: 0, duplicates: 0 });
      const createdIds = done.flatMap((d) => d.createdIds);
      const toMatch = [...new Set(done.flatMap((d) => [...d.createdIds, ...d.changedIds]))];
      const attempted = perSource.filter((s) => !s.skippedReason);
      const errors = attempted.filter((s) => s.error).length;
      await this.db.searches.updateOne({ _id: search._id }, { $set: { perSource, totals } });
      // Score new and changed jobs; alert on high matches (once per job). Only then is the scan over: Home shows its matches.
      if (toMatch.length) await this.matching.matchJobs(userId, toMatch, { force: true });
      const highMatchAlerts = await this.alertHighMatches(userId, createdIds);
      await this.alertTargetCompanies(userId, createdIds, String(search._id));
      // 'skipped': nothing was due (pacing / open circuit). Never reported as a successful search.
      status = !keys.length ? 'completed' : !attempted.length ? 'skipped' : errors === attempted.length ? 'failed' : errors ? 'partial' : 'completed';
      return { searchId: String(search._id), mode, status, totals, perSource, highMatchAlerts, noSourcesEnabled: !keys.length, attemptedSources: attempted.length, skippedSources: perSource.length - attempted.length };
    } finally {
      alive.stop();
      await this.db.searches.updateOne({ _id: search._id }, { $set: { status, finishedAt: new Date() } });
    }
  }

  /**
   * Asks one source and stores what it answers. Never throws: a failure is written into `entry`, on the source and as a notice,
   * and the other sources go on. Sources are asked at the same time; storing happens one after the other, so two sources that
   * bring the same opening do not both create it.
   */
  async scanSource(userId: string, key: string, plan: SourceScan): Promise<SourceResult> {
    const doc: any = await this.db.sources.findOne({ userId, key }).lean();
    const a = ADAPTER_MAP.get(key) ?? this.adapterFromDoc(userId, key, doc);
    const base: SourceEntry = { source: key, label: a?.info.label ?? key, fetched: 0, created: 0, updated: 0, duplicates: 0, skipped: 0, durationMs: 0, attempts: 0 };
    const result = (extra: Partial<SourceEntry>): SourceResult => ({ entry: { ...base, ...extra }, createdIds: [], changedIds: [], sameIds: [] });
    if (!a) return result({ skippedReason: 'this source no longer exists' });
    const now = Date.now();
    // Circuit breaker.
    if (doc?.circuitOpenUntil && new Date(doc.circuitOpenUntil).getTime() > now)
      return result({ skippedReason: doc.lastStatus === 'blocked' && doc.consecutiveFailures < CIRCUIT_BREAKER_DEFAULTS.failureThreshold ? 'left alone for a day: the site asked for a sign-in or refused CareerOS. Press Test in Job sources to try sooner.' : `circuit open until ${new Date(doc.circuitOpenUntil).toISOString()} after ${doc.consecutiveFailures} failures` });
    // Per-source pacing (planned scans only; a run you start yourself always goes through).
    const minInterval = doc?.minIntervalMinutes ?? MIN_INTERVAL_MINUTES[key] ?? DEFAULT_MIN_INTERVAL_MINUTES;
    if (plan.paced && doc?.lastFetchAt && now - new Date(doc.lastFetchAt).getTime() < minInterval * 60_000) return result({ skippedReason: `rate limit: next call allowed after ${minInterval} min` });

    const t0 = Date.now();
    const ctx = await this.ctx(userId, key);
    // Where a copy may be kept for some hours only, every listing in the list is looked at again.
    const known: string[] | null = a.info.keepHours ? ((await this.db.jobs.find({ userId, source: key, externalId: { $type: 'string' }, status: { $nin: ['expired', 'closed'] } }).sort({ saved: -1, lastSeenAt: 1 }).select('externalId').limit(100).lean()) as any[]).map((j) => j.externalId) : null;
    let attempts = 0;
    try {
      let raws: RawJob[] = await oneAtATime(`source:${userId}:${key}`, async () => {
        for (;;) {
          attempts++;
          try {
            return await a.search(known ? { ...plan.query, known } : plan.query, { ...ctx, ...plan.web, signal: plan.query.signal });
          } catch (e) {
            const transient = !(e instanceof HttpError) || e.status === 429 || e.status >= 500;
            if (!transient || attempts >= 2 || plan.query.signal?.aborted) throw e;
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      });
      // Several search words can find the same post. It is one post: counted and stored once.
      raws = [...new Map(raws.map((r) => [r.externalId ?? r.url, r])).values()];
      if (known) {
        const there = new Set(raws.map((r) => r.externalId));
        await this.db.jobs.updateMany({ userId, source: key, externalId: { $in: known.filter((id) => !there.has(id)) } }, { $set: { status: 'closed' } });
      }
      // What this search has seen before.
      const where = plan.memory.where(key);
      const memory: any = await plan.memory.model.findOne(where).lean();
      const seen = new Set<string>(memory?.seen ?? []);
      const sig = (r: RawJob) => createHash('sha1').update(`${r.externalId ?? r.url}|${r.title}|${(r.description ?? '').length}`).digest('hex').slice(0, 16);
      // Reaches back from the last good scan, and always to the newest date seen: a source can show a listing late.
      const lastGood = Math.max(+new Date(memory?.lastFullScanAt ?? 0), +new Date(memory?.lastIncrementalAt ?? 0));
      const since = lastGood ? Math.min(lastGood - LOOK_BACK_MS, memory?.lastPostedAt ? +new Date(memory.lastPostedAt) : Infinity) : 0;
      let olderThanCursor = 0;
      let unchanged = 0;
      const fresh = raws.filter((r) => {
        if (plan.between && r.postedAt && ((plan.between.from && r.postedAt < plan.between.from) || (plan.between.to && r.postedAt > plan.between.to))) return void olderThanCursor++, false;
        // Every look counts where a copy ages by the hour.
        if (!plan.onlyNew || known) return true;
        if (seen.has(sig(r))) return void unchanged++, false;
        if (since && r.postedAt && r.postedAt.getTime() < since) return void olderThanCursor++, false;
        return true;
      });
      await plan.keep?.(key, fresh);
      const out = await oneAtATime(`ingest:${userId}`, async () => {
        const saved: any = await this.db.settings.findOne({ userId }).select('scan').lean();
        const rules: ScanRules = { ...NO_SCAN_RULES, ...saved?.scan };
        const r = await this.jobs.ingest(userId, fresh.filter((x) => !x.post), key, a.info.label, rules);
        const p = await this.takePosts(userId, fresh, key, a.info.label, rules);
        const newest = raws.reduce<number>((m, x) => Math.max(m, x.postedAt?.getTime() ?? 0), memory?.lastPostedAt ? new Date(memory.lastPostedAt).getTime() : 0);
        await plan.memory.model.updateOne(
          where,
          { $set: { seen: [...new Set([...raws.map(sig), ...(memory?.seen ?? [])])].slice(0, 3000), ...(newest ? { lastPostedAt: new Date(newest) } : {}), [plan.onlyNew ? 'lastIncrementalAt' : 'lastFullScanAt']: new Date(t0) }, $setOnInsert: where },
          { upsert: true },
        );
        return { r, p };
      });
      const { r, p } = out;
      await this.db.sources.updateOne({ userId, key }, { $set: { lastRunAt: new Date(), lastFetchAt: new Date(), lastOkAt: new Date(), lastStatus: 'ok', lastError: null, lastCount: raws.length, consecutiveFailures: 0, circuitOpenUntil: null, health: { ok: true, detail: `Last run fetched ${raws.length} listings`, checkedAt: new Date() } }, $setOnInsert: { userId, key } }, { upsert: true });
      return {
        entry: { ...base, fetched: r.fetched + p.fetched + olderThanCursor + unchanged, created: r.created + p.listed, updated: r.updated + p.updated, duplicates: r.duplicates + p.known, skipped: r.skipped + p.filed, filtered: r.filtered + p.leftOut, toCheck: p.check, olderThanCursor, unchanged, rematched: r.changedIds?.length ?? 0, durationMs: Date.now() - t0, attempts },
        createdIds: [...r.createdIds, ...p.createdIds], changedIds: r.changedIds ?? [], sameIds: [...(r.sameIds ?? []), ...p.sameIds],
        raws: fresh,
      };
    } catch (e) {
      if (plan.query.signal?.aborted) return result({ skippedReason: 'stopped by you', durationMs: Date.now() - t0, attempts });
      const msg = (e as Error).message.slice(0, 300);
      const blocked = (e instanceof HttpError && (e.status === 401 || e.status === 403)) || /bot protection|captcha/i.test(msg);
      const failures = (doc?.consecutiveFailures ?? 0) + 1;
      const stop = blocked && (await safetyOf(this.db, userId)).stopOnBlock;
      const open = stop || failures >= CIRCUIT_BREAKER_DEFAULTS.failureThreshold;
      const restMinutes = stop ? 24 * 60 : restFor(failures);
      await this.db.sources.updateOne(
        { userId, key },
        { $set: { lastRunAt: new Date(), lastFetchAt: new Date(), lastStatus: blocked ? 'blocked' : 'error', lastError: msg, consecutiveFailures: failures, ...(open ? { circuitOpenUntil: new Date(Date.now() + restMinutes * 60_000) } : {}), health: { ok: false, detail: msg, checkedAt: new Date() } }, $setOnInsert: { userId, key } },
        { upsert: true },
      );
      await this.notifications.notify(userId, { type: 'integration_failure', title: stop ? `${a.info.label} ${/bot protection|captcha/i.test(msg) ? 'showed a CAPTCHA' : 'asked for a sign-in or refused CareerOS'}` : open ? `${a.info.label} paused after ${failures} failures` : `${a.info.label} failed`, body: stop ? `${msg} CareerOS leaves it alone for a day. Nothing else was affected.` : open ? `${msg} CareerOS will retry after ${CIRCUIT_BREAKER_DEFAULTS.coolDownMinutes} minutes.` : msg, link: '/integrations', dedupeKey: `source_fail:${key}:${new Date().toISOString().slice(0, 10)}` });
      this.logger.warn(`source ${key} failed (${failures}x): ${msg}`);
      return result({ error: msg, durationMs: Date.now() - t0, attempts });
    }
  }

  /** Posts by people are read one by one, oldest first, so an update meets the post it updates. Rules read them; a model reads only posts you add yourself. */
  private async takePosts(userId: string, raws: RawJob[], key: string, label: string, rules: ScanRules) {
    const out = { fetched: 0, listed: 0, known: 0, updated: 0, check: 0, filed: 0, leftOut: 0, createdIds: [] as string[], sameIds: [] as string[] };
    for (const x of raws.filter((r) => r.post).sort((a, b) => (a.postedAt?.getTime() ?? 0) - (b.postedAt?.getTime() ?? 0))) {
      out.fetched++;
      const r = await this.posts.take(userId, { ...x.post!, url: x.url, postedAt: x.postedAt, channel: 'source', source: key, sourceLabel: label, externalId: x.externalId }, rules, { ai: false });
      out.createdIds.push(...r.jobIds);
      out.sameIds.push(...r.changed, ...(r.known ?? []));
      out.listed += r.jobIds.length;
      out.updated += r.changed.length;
      if (r.result === 'known') out.known++;
      if (r.result === 'check') out.check++;
      if (r.result === 'filed') out.filed++;
      if (r.result === 'left_out') out.leftOut++;
    }
    return out;
  }

  async alertHighMatches(userId: string, jobIds: string[]) {
    if (!jobIds.length) return 0;
    const s: any = await this.db.settings.findOne({ userId }).select('notifications').lean();
    const threshold = s?.notifications?.highMatchThreshold ?? 75;
    const matches: any[] = await this.db.matches.find({ userId, jobId: { $in: jobIds }, score: { $gte: threshold } }).lean();
    let n = 0;
    const labels = tierLabels(await this.profile.locationPrefs(userId));
    for (const m of matches) {
      const job: any = await this.db.jobs.findOne({ _id: m.jobId }).select('title company kind locationTier notifiedScore').lean();
      if (!job || (job.notifiedScore != null && Math.abs(job.notifiedScore - m.score) < 5)) continue;
      const created = await this.notifications.notify(userId, {
        type: job.kind === 'freelance' ? 'freelance' : 'high_match',
        title: `${m.score}% match: ${job.title}`,
        body: `${job.company ?? 'Unknown company'} · ${labels[job.locationTier as 0] ?? ''}`,
        link: `/job/${job._id}`,
        dedupeKey: `match:${job._id}`,
      });
      if (created) {
        n++;
        await this.db.jobs.updateOne({ _id: job._id }, { notifiedAt: new Date(), notifiedScore: m.score });
      }
    }
    return n;
  }

  /** One alert per target company and scan, listing its new roles. Companies marked "not interested" stay silent. */
  async alertTargetCompanies(userId: string, jobIds: string[], scanId: string) {
    if (!jobIds.length) return 0;
    const companies: any[] = await this.db.companies.find({ userId, stage: { $ne: 'not_interested' } }).select('name companyNorm aliasNorms').lean();
    if (!companies.length) return 0;
    const jobs: any[] = await this.db.jobs.find({ userId, _id: { $in: jobIds }, companyNorm: { $in: companies.flatMap((c) => [c.companyNorm, ...(c.aliasNorms ?? [])]) } }).select('title companyNorm').lean();
    let n = 0;
    for (const c of companies) {
      const mine = jobs.filter((j) => j.companyNorm === c.companyNorm || c.aliasNorms?.includes(j.companyNorm));
      if (!mine.length) continue;
      const sent = await this.notifications.notify(userId, { type: 'target_company', title: `${mine.length} new role${mine.length > 1 ? 's' : ''} at ${c.name}`, body: mine.slice(0, 4).map((j) => j.title).join(' · ') + (mine.length > 4 ? ` and ${mine.length - 4} more` : ''), link: `/companies/${c._id}`, dedupeKey: `company:${c._id}:${scanId}` });
      if (sent) n++;
    }
    return n;
  }

  async history(userId: string, page: number, limit: number) {
    await markInterrupted(this.db.searches, { userId });
    const [items, total] = await Promise.all([this.db.searches.find({ userId }).sort({ startedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), this.db.searches.countDocuments({ userId })]);
    return paged(items, total, page, limit);
  }
}

const historyQuery = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) });

const enableFreeSchema = z.object({ keys: z.array(z.string().max(60)).max(50).optional() });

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
  @Get('board-suggestions')
  boardSuggestions(@CurrentUser() u: AuthUser) {
    return this.svc.boardSuggestions(u.id);
  }
  @Post('follow-board')
  followBoard(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ provider: z.string().max(30), slug: z.string().max(80), follow: z.boolean().default(true) }))) b: { provider: string; slug: string; follow: boolean }) {
    return this.svc.followBoard(u.id, b.provider, b.slug, b.follow);
  }
  @Get('search-links')
  links(@CurrentUser() u: AuthUser) {
    return this.svc.searchLinks(u.id);
  }
  @Post('enable-free')
  enableFree(@CurrentUser() u: AuthUser, @Body(new ZodPipe(enableFreeSchema)) b: z.infer<typeof enableFreeSchema>) {
    return this.svc.enableFree(u.id, b.keys);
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
  @Post('run-incremental')
  runIncremental(@CurrentUser() u: AuthUser, @Body(new ZodPipe(searchRunSchema)) body: z.infer<typeof searchRunSchema>) {
    return this.svc.run(u.id, body, 'manual', undefined, 'incremental');
  }
  @Get('history')
  history(@CurrentUser() u: AuthUser, @Query(new ZodPipe(historyQuery)) q: z.infer<typeof historyQuery>) {
    return this.svc.history(u.id, q.page, q.limit);
  }
}

@Module({
  imports: [JobsModule, MatchingModule, NotificationsModule, PostsModule, ProfileModule],
  providers: [JobSourcesService],
  controllers: [JobSourcesController, JobSearchController],
  exports: [JobSourcesService],
})
export class JobSourcesModule {}
