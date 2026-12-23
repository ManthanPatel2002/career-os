import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ADAPTERS, abilitiesOf, type RawJob, type WebLink } from '@careeros/integrations';
import { DEFAULT_LOCATION_TIERS, chosenTitles, orderResults, planFit, planLines, readInstruction, titlesFromProfile, startOfDayIn, zonedTime, shiftDay, type PlanFit, type ResearchPlan } from '@careeros/shared';
import { createHash } from 'node:crypto';
import { AgentRuns } from '../../common/agent-run';
import { keepAlive, markInterrupted } from '../../common/alive';
import { oid } from '../../common/common';
import { NO_FETCH_HOSTS, publicReader } from '../../common/public-fetch';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { JobSourcesService, SOURCES_AT_ONCE, inGroups, type SourceResult } from '../job-sources/job-sources';
import { JobsService } from '../jobs/jobs';
import { MatchingService } from '../matching/matching';
import { NotificationsService } from '../notifications/notifications';
import { ProfileService } from '../profile/profile';
import { placesToAsk, searchKey, window, type ResearchInput } from './plan';
import { countsOf, reportOf } from './report';

export const STEPS = ['profile', 'plan', 'words', 'sources', 'posts', 'web', 'read', 'duplicates', 'match', 'risk', 'order', 'report'] as const;
export type StepKey = (typeof STEPS)[number];
export interface ResearchResult { jobId: string; source: string; isNew: boolean; updated: boolean; fit: number; score: number | null; order: number; group: PlanFit['group']; why: string[] }

/** Pages read of one source in a research. A normal scan reads one to three. */
const PAGES = 3;
const MAX_RESULTS = 3000;
const JOB_FIELDS = 'title company location city description workMode locationTier indiaEligible kind employmentType origin authorType requirements salary postedAt status riskLevel hidden firstSeenAt mergedInto contactEmail contactPhone authorName';

class Stopped extends Error {}

@Injectable()
export class ResearchService {
  private readonly log = new Logger('Research');
  /** Researches of this process, so that "Cancel" stops their requests at once. */
  private readonly open = new Map<string, AbortController>();
  /** Addresses of web search. Its terms do not allow storing them, so they live here for an hour and nowhere else. */
  private readonly webLinks = new Map<string, { until: number; links: WebLink[] }>();

  constructor(
    private readonly db: DbService,
    private readonly sources: JobSourcesService,
    private readonly jobs: JobsService,
    private readonly matching: MatchingService,
    private readonly profile: ProfileService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly runs: AgentRuns,
  ) {}

  // ---------- the plan ----------

  /** What the rules understood of a sentence, with your profile where it is silent. Nothing is searched and no model is asked. */
  async preview(userId: string, input: ResearchInput): Promise<{ plan: ResearchPlan; from: string[] }> {
    const [p, prefs]: [any, any] = await Promise.all([this.profile.get(userId), this.profile.locationPrefs(userId)]);
    let mine = chosenTitles(p.preferences?.jobTitles);
    // Nobody chose a role yet: your latest one and your headline, as your resume says.
    if (!mine.length) mine = titlesFromProfile(p.headline, ((await this.profile.listItems(userId)) as any[]).filter((i) => i.type === 'experience'));
    const plan: ResearchPlan = { ...readInstruction(input.sentence, { prefs, titles: mine }), ...input.edits };
    if (input.mode === 'new') plan.onlyNew = true;
    const from: string[] = [];
    if (!plan.titles.length && !plan.companies.length && mine.length) {
      plan.titles = mine.slice(0, 8);
      from.push('titles');
    }
    return { plan, from };
  }

  // ---------- start, stop, go on ----------

  async start(userId: string, input: ResearchInput, by: { trigger?: 'manual' | 'automation'; automationRunId?: string } = {}): Promise<{ id: string; done: Promise<void> }> {
    let saved: any = null;
    if (input.savedSearchId) {
      saved = await this.db.savedSearches.findOne({ _id: input.savedSearchId, userId, research: { $ne: null } }).lean();
      if (!saved) throw new NotFoundException('This saved research no longer exists');
    }
    // A saved research keeps its rules, also those you set by hand.
    if (saved) input = { ...saved.research.input, sentence: saved.research.sentence, mode: input.mode, from: input.from, to: input.to, sources: input.sources ?? saved.research.input?.sources, edits: saved.research.input?.edits, savedSearchId: input.savedSearchId };
    const { plan } = await this.preview(userId, input);
    if (!plan.titles.length && !plan.companies.length) throw new BadRequestException('Say which work you look for, for example "nurse jobs in Pune", or add target roles to your profile.');
    const keys = await this.sourceKeys(userId, input.sources, plan);
    if (!keys.length) throw new BadRequestException({ message: input.sources?.length ? 'None of the chosen sources can be read. Choose others.' : 'No job source is switched on. Switch on at least one under Job sources.', code: 'NO_SOURCES' });
    const tz = await this.db.timeZone(userId);
    const run: any = await oneAtATime(`research:${userId}`, async () => {
      await markInterrupted(this.db.researchRuns, { userId });
      const busy: any = await this.db.researchRuns.findOne({ userId, status: 'running' }).select('_id').lean();
      if (busy) throw new ConflictException({ message: 'A research is running already. Wait for it, or cancel it.', code: 'RESEARCH_RUNNING', runId: String(busy._id) });
      return this.db.researchRuns.create({
        userId, savedSearchId: saved?._id, trigger: by.trigger ?? 'manual', automationRunId: by.automationRunId, sentence: input.sentence, input: { sources: input.sources, edits: input.edits }, plan, search: searchKey(plan), mode: plan.onlyNew ? 'new' : input.mode,
        from: input.from ? zonedTime(input.from, '00:00', tz) : undefined, to: input.to ? zonedTime(shiftDay(input.to, 1), '00:00', tz) : undefined, minScore: plan.minScore ?? undefined,
        status: 'running', startedAt: new Date(), aliveAt: new Date(), steps: STEPS.map((key) => ({ key, state: 'open' })), sources: keys.map((k) => ({ ...k, state: 'open' })), results: [],
      });
    });
    if (saved) await this.db.savedSearches.updateOne({ _id: saved._id, userId }, { $set: { 'research.lastRunId': run._id, 'research.lastRunAt': run.startedAt } });
    await this.audit.log({ userId, action: 'research.start', entity: 'research_run', entityId: String(run._id), meta: { trigger: run.trigger, mode: run.mode, sources: keys.length } });
    return { id: String(run._id), done: this.work(userId, String(run._id)) };
  }

  /** The sources a research may ask: switched on, readable, with their key. */
  private async sourceKeys(userId: string, wanted: string[] | undefined, plan: ResearchPlan): Promise<Array<{ key: string; label: string }>> {
    const all = await this.sources.list(userId);
    const usable = all.filter((s) => s.enabled && s.state !== 'manual_only' && s.state !== 'needs_credentials' && (!wanted?.length || wanted.includes(s.key)));
    // "Hiring posts by founders" needs no company boards, and "formal listings" no posts.
    const fitting = plan.origin === 'post' && usable.some((s) => s.abilities.group === 'Posts by people') && !wanted?.length ? usable.filter((s) => s.abilities.group === 'Posts by people' || s.key === 'rss') : plan.origin === 'listing' ? usable.filter((s) => s.abilities.group !== 'Posts by people') : usable;
    return fitting.map((s) => ({ key: s.key, label: s.label }));
  }

  /** Pages that web search found and CareerOS did not read. Gone after an hour or a restart. */
  linksOf(id: string): WebLink[] {
    for (const [k, v] of this.webLinks) if (v.until < Date.now()) this.webLinks.delete(k);
    return this.webLinks.get(id)?.links ?? [];
  }

  async cancel(userId: string, id: string) {
    const r = await this.db.researchRuns.updateOne({ _id: id, userId, status: 'running' }, { $set: { cancelAt: new Date() } });
    if (!r.matchedCount) throw new ConflictException('This research is not running any more');
    this.open.get(id)?.abort();
    return { ok: true };
  }

  /** Goes on with a stopped research, or asks only the sources that failed. What is there already stays. */
  async goOn(userId: string, id: string, what: 'rest' | 'failed'): Promise<{ id: string; done: Promise<void> }> {
    await oneAtATime(`research:${userId}`, async () => {
      await markInterrupted(this.db.researchRuns, { userId });
      const run: any = await this.one(userId, id);
      if (run.status === 'running') throw new ConflictException('This research is running');
      const again = run.sources.filter((s: any) => (what === 'failed' ? s.state === 'failed' : ['open', 'running'].includes(s.state) || (s.state === 'skipped' && s.note === STOPPED)));
      if (what === 'failed' && !again.length) throw new BadRequestException('No source of this research failed');
      if (what === 'rest' && run.status === 'completed') throw new BadRequestException('This research is complete');
      if (await this.db.researchRuns.exists({ userId, status: 'running' })) throw new ConflictException({ message: 'Another research is running. Wait for it, or cancel it.', code: 'RESEARCH_RUNNING' });
      const keys = new Set(again.map((s: any) => s.key));
      await this.db.researchRuns.updateOne(
        { _id: id, userId },
        { $set: { status: 'running', aliveAt: new Date(), sources: run.sources.map((s: any) => (keys.has(s.key) ? { key: s.key, label: s.label, state: 'open' } : s)), steps: run.steps.map((s: any) => (['profile', 'plan'].includes(s.key) && s.state === 'done' ? s : { key: s.key, state: 'open' })) }, $unset: { cancelAt: 1, finishedAt: 1, error: 1 } },
      );
    });
    await this.event(id, userId, 'resumed', what === 'failed' ? 'The failed sources are asked again.' : 'The research goes on with the open sources.');
    return { id, done: this.work(userId, id) };
  }

  // ---------- the work ----------

  private async work(userId: string, id: string): Promise<void> {
    const stop = new AbortController();
    this.open.set(id, stop);
    const alive = keepAlive(this.db.researchRuns, id);
    // "Cancel" may come through another process than the one that works.
    const watch = setInterval(() => void this.db.researchRuns.exists({ _id: id, cancelAt: { $ne: null } }).then((x) => { if (x) stop.abort(); }).catch(() => undefined), 2000);
    watch.unref();
    let status = 'failed';
    try {
      status = await this.runs.track({ userId, trigger: 'page', task: 'research', agents: ['orchestrator', 'discovery'], entityId: id }, () => this.steps(userId, id, stop.signal));
    } catch (e) {
      status = e instanceof Stopped || stop.signal.aborted ? 'cancelled' : 'failed';
      if (status === 'failed') {
        this.log.error(`research ${id}: ${(e as Error).stack}`);
        await this.db.researchRuns.updateOne({ _id: id }, { $set: { error: 'Something went wrong in CareerOS. What was found is kept. You can go on with this research.' } });
      } else await this.finishResults(userId, id).catch((err: Error) => this.log.warn(`research ${id}: ${err.message}`));
    } finally {
      clearInterval(watch);
      alive.stop();
      this.open.delete(id);
      const text = { completed: 'Finished.', partial: 'Finished, but not every source answered.', failed: 'Stopped by a fault.', cancelled: 'Cancelled by you. What was found stays.' }[status]!;
      await this.event(id, userId, 'finished', text, { status }).catch(() => undefined);
      await this.db.researchRuns.updateOne({ _id: id }, { $set: { status, finishedAt: new Date() } });
    }
  }

  private async steps(userId: string, id: string, signal: AbortSignal): Promise<string> {
    const check = () => { if (signal.aborted) throw new Stopped(); };
    let run: any = await this.one(userId, id);
    const plan: ResearchPlan = run.plan;
    const [p, prefs]: [any, any] = await Promise.all([this.profile.get(userId), this.profile.locationPrefs(userId)]);

    await this.step(id, userId, 'profile', async () => `Your profile: ${chosenTitles(p.preferences?.jobTitles).length} target roles, ${(await this.profile.matchInput(userId)).skills.filter((s) => s.verified).length} confirmed skills.`);
    check();
    await this.step(id, userId, 'plan', async () => planLines(plan).map((l) => `${l.label}: ${l.value}`).join('. ') + (plan.unread.length ? `. Not understood: ${plan.unread.join(', ')}` : ''));
    check();
    const now = new Date(run.startedAt);
    const time = window(run.mode, plan, run, now);
    const tiers: number[] = p.preferences?.locationTiers ?? DEFAULT_LOCATION_TIERS;
    const query = { titles: plan.titles.length ? plan.titles : plan.companies, locations: placesToAsk(plan, prefs, tiers), homeCountry: { name: prefs.homeCountry.name, code: prefs.homeCountry.code }, remote: plan.work === 'remote' || tiers.some((t) => [4, 6, 7].includes(t)), limit: 100, includeFreelance: !plan.kinds.length || plan.kinds.some((k) => k === 'freelance' || k === 'contract'), pages: PAGES, since: time.from, signal };
    const read = publicReader();
    const todo: any[] = run.sources.filter((s: any) => s.state === 'open');
    const isPost = (key: string) => { const a = ADAPTERS.find((x) => x.info.key === key); return !!a && abilitiesOf(a.info).group === 'Posts by people'; };
    await this.step(id, userId, 'words', async () => `${todo.length} sources are asked for: ${query.titles.join(', ')}${query.locations.length ? `. Places: ${query.locations.slice(0, 6).join(', ')}` : ''}${time.from ? `. Published since ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: await this.db.timeZone(userId) }).format(time.from)}` : ''}.`);
    check();

    // What earlier researches with the same question have shown.
    const shown = new Set((await this.db.researchRuns.distinct('results.jobId', { userId, search: run.search, _id: { $ne: run._id } })).map(String));
    const part = (key: string): 'sources' | 'posts' | 'web' => (key === WEB ? 'web' : isPost(key) ? 'posts' : 'sources');
    const left = { sources: 0, posts: 0, web: 0 };
    for (const s of todo) left[part(s.key)]++;
    for (const k of ['sources', 'posts', 'web'] as const) if (!left[k]) await this.mark(id, k, 'skipped', run.sources.some((s: any) => part(s.key) === k) ? 'Done before' : k === 'web' ? 'Web search is not set up or not chosen' : 'None of these is chosen');
    // Posts first: they are few, slow to be read and most often missed.
    const mark = async (key: string) => { const k = part(key); if (--left[k]) return; const r = (await this.one(userId, id)).sources.filter((s: any) => part(s.key) === k); await this.mark(id, k, 'done', `${r.filter((s: any) => s.state === 'done').length} of ${r.length} answered.`); };
    await inGroups([...todo].sort((a, b) => Number(isPost(b.key)) - Number(isPost(a.key))), SOURCES_AT_ONCE, async (s) => {
      if (signal.aborted) return;
      await this.mark(id, part(s.key), 'running');
      await this.source(id, s.key, { state: 'running', startedAt: new Date() });
      await this.event(id, userId, 'source', `${s.label}: asked.`, { key: s.key, state: 'running' });
      const r = await this.sources.scanSource(userId, s.key, {
        query, onlyNew: false, paced: run.trigger === 'automation', between: time.from || time.to ? time : undefined,
        memory: { model: this.db.researchSync, where: (key) => ({ userId: oid(userId), search: run.search, source: key }) },
        web: s.key === WEB ? { readPage: (url) => read(url, 'html'), closedSite: (h) => NO_FETCH_HOSTS.test(h), onLinks: (links) => void this.webLinks.set(id, { until: Date.now() + 3600_000, links: (links as WebLink[]).slice(0, 100) }) } : undefined,
        keep: (key, raws) => this.keepRaw(userId, id, key, raws),
      });
      await this.take(userId, id, s, r, { plan, prefs, now, time, shown });
      await mark(s.key);
    });
    check();
    run = await this.one(userId, id);

    await this.step(id, userId, 'read', async () => {
      const [posts, open] = await Promise.all([this.db.records.countDocuments({ userId, createdAt: { $gte: now } }), this.db.records.countDocuments({ userId, state: 'check', createdAt: { $gte: now } })]);
      return posts ? `${posts} new posts were read by rules. ${open} are unclear and wait for you in the hiring feed.` : 'Rules read every listing when it came in.';
    });
    check();
    await this.step(id, userId, 'duplicates', async () => {
      const n = run.sources.reduce((t: number, s: any) => t + (s.duplicates ?? 0), 0);
      const list = await this.fromList(userId, id, { plan, prefs, now, time, shown });
      return `${n} were in your list already or came twice. ${list} more in your list fit this question.`;
    });
    check();
    await this.step(id, userId, 'match', async () => {
      const r: any = await this.one(userId, id);
      const n = r.results.filter((x: any) => x.score != null).length;
      return `${n} of ${r.results.length} have a match score. The others say too little for one.`;
    });
    await this.step(id, userId, 'risk', async () => {
      const ids = (await this.one(userId, id)).results.map((x: any) => x.jobId);
      const n = await this.db.jobs.countDocuments({ userId, _id: { $in: ids }, riskLevel: { $in: ['suspicious', 'high'] } });
      return n ? `${n} have signs to check before you answer.` : 'No warning signs of a higher level.';
    });
    check();
    await this.finishResults(userId, id);
    const after: any = await this.one(userId, id);
    const created = after.results.filter((x: any) => x.isNew).map((x: any) => String(x.jobId));
    await this.sources.alertHighMatches(userId, created.slice(0, 500));
    const asked = after.sources.filter((s: any) => s.state !== 'skipped');
    const failed = asked.filter((s: any) => s.state === 'failed').length;
    return asked.length && failed === asked.length ? 'failed' : failed || after.sources.some((s: any) => s.state === 'skipped') ? 'partial' : 'completed';
  }

  /** Stores what a source brought, scores it, and adds it to the results that the page shows. */
  private async take(userId: string, id: string, s: { key: string; label: string }, r: SourceResult, ctx: FitContext) {
    const e = r.entry;
    const ids = [...new Set([...r.createdIds, ...r.changedIds, ...r.sameIds])];
    if (r.createdIds.length || r.changedIds.length) await this.score(userId, [...new Set([...r.createdIds, ...r.changedIds])], true);
    await this.score(userId, r.sameIds, false);
    const n = await this.add(userId, id, ids, { source: s.key, created: new Set(r.createdIds), changed: new Set(r.changedIds) }, ctx);
    await this.linkRaw(userId, s.key, ids);
    const state = e.error ? 'failed' : e.skippedReason ? 'skipped' : 'done';
    const dates = (r.raws ?? []).map((x) => x.postedAt?.getTime()).filter((x): x is number => !!x);
    await this.source(id, s.key, { state, found: e.fetched, created: e.created, updated: e.updated, duplicates: e.duplicates, older: e.olderThanCursor ?? 0, filtered: e.filtered ?? 0, error: e.error, note: e.skippedReason === 'stopped by you' ? STOPPED : e.skippedReason, ms: e.durationMs, finishedAt: new Date(), reachedBack: dates.length ? new Date(Math.min(...dates)) : undefined });
    await this.event(id, userId, 'source', e.error ? `${s.label}: failed. ${e.error}` : e.skippedReason ? `${s.label}: not asked. ${e.skippedReason}` : `${s.label}: ${e.fetched} read, ${e.created} new in your list, ${n} fit or need a look.`, { key: s.key, state });
  }

  private async score(userId: string, ids: string[], force: boolean) {
    for (let i = 0; i < ids.length; i += 400) await this.matching.matchJobs(userId, ids.slice(i, i + 400), { force });
  }

  /** Compares openings with the question and adds them. An opening that two sources bring is one result. Returns how many fit or need a look. */
  private async add(userId: string, id: string, ids: string[], from: { source: string; created: Set<string>; changed: Set<string> }, ctx: FitContext, only?: PlanFit['group']): Promise<number> {
    let n = 0;
    for (let i = 0; i < ids.length; i += 400) {
      const part = ids.slice(i, i + 400);
      const [jobs, matches]: [any[], any[]] = await Promise.all([this.db.jobs.find({ userId, _id: { $in: part }, hidden: { $ne: true }, mergedInto: null }).select(JOB_FIELDS).lean(), this.db.matches.find({ userId, jobId: { $in: part } }).select('jobId score').lean()]);
      const scoreOf = new Map(matches.map((m) => [String(m.jobId), m.score ?? null]));
      const add: Omit<ResearchResult, 'order'>[] = [];
      for (const j of jobs) {
        const key = String(j._id);
        const isNew = !ctx.shown.has(key);
        const updated = from.changed.has(key);
        if (ctx.plan.onlyNew && !isNew && !updated) continue;
        const score = scoreOf.get(key) ?? null;
        const fit = judge(j, score, ctx);
        if (only && fit.group !== only) continue;
        if (fit.group !== 'other') n++;
        add.push({ jobId: key, source: from.source, isNew, updated, score, ...fit });
      }
      // Two sources at the same time may bring the same opening: only the first one is written.
      await oneAtATime(`research-results:${id}`, async () => {
        const have = new Set(((await this.db.researchRuns.findById(id).select('results.jobId').lean()) as any).results.map((x: any) => String(x.jobId)));
        const fresh = add.filter((x) => !have.has(x.jobId)).slice(0, Math.max(0, MAX_RESULTS - have.size));
        if (fresh.length) await this.db.researchRuns.updateOne({ _id: id }, { $push: { results: { $each: fresh.map((x) => ({ ...x, order: 0 })) } } });
      });
    }
    return n;
  }

  /** Openings you had before the research, from any way in: they fit the question as well. */
  private async fromList(userId: string, id: string, ctx: FitContext): Promise<number> {
    const have = ((await this.one(userId, id)).results as any[]).map((r) => r.jobId);
    const since = new Date(ctx.now.getTime() - 30 * 86400_000);
    const rows: any[] = await this.db.jobs.find({ userId, _id: { $nin: have }, hidden: { $ne: true }, mergedInto: null, status: { $nin: ['closed', 'expired'] }, firstSeenAt: { $gte: since } }).select('_id').sort({ firstSeenAt: -1 }).limit(5000).lean();
    return this.add(userId, id, rows.map((r) => String(r._id)), { source: 'list', created: new Set(), changed: new Set() }, ctx, 'fits');
  }

  /** The order of the page, the counts and the report. Also after a cancel, for what is there. */
  private async finishResults(userId: string, id: string) {
    await this.step(id, userId, 'order', async () => {
      const run: any = await this.one(userId, id);
      const dates = new Map(((await this.db.jobs.find({ userId, _id: { $in: run.results.map((r: any) => r.jobId) } }).select('postedAt').lean()) as any[]).map((j) => [String(j._id), j.postedAt]));
      const sorted = orderResults(run.results.map((r: any) => ({ ...r, jobId: String(r.jobId), score: r.score ?? null, postedAt: dates.get(String(r.jobId)) ?? null })));
      await this.db.researchRuns.updateOne({ _id: id }, { $set: { results: sorted.map(({ postedAt: _, ...r }: any, i) => ({ ...r, order: i + 1 })) } });
      return 'What fits comes first, then the higher match, then the newer date.';
    });
    await this.step(id, userId, 'report', async () => {
      const run: any = await this.one(userId, id);
      const jobs: any[] = await this.db.jobs.find({ userId, _id: { $in: run.results.map((r: any) => r.jobId) } }).select(JOB_FIELDS).lean();
      const counts = countsOf(run, jobs);
      await this.db.researchRuns.updateOne({ _id: id }, { $set: { counts, report: reportOf(run, jobs, counts) } });
      return 'All numbers are counted by CareerOS.';
    });
  }

  // ---------- the words as they came ----------

  private async keepRaw(userId: string, runId: string, source: string, raws: RawJob[]) {
    const now = new Date();
    const rows = raws.map((r) => ({ r, key: String(r.externalId ?? r.url ?? '').slice(0, 500), text: (r.post?.text ?? r.description ?? '').slice(0, 20_000) })).filter((x) => x.key && x.text);
    if (rows.length) await this.db.rawItems.bulkWrite(rows.map(({ r, key, text }) => ({ updateOne: { filter: { userId: oid(userId), source, key, textHash: createHash('sha1').update(text).digest('hex') }, update: { $setOnInsert: { url: r.url, title: r.title?.slice(0, 300), text, postedAt: r.postedAt ?? undefined, foundAt: now, runId: oid(runId) } }, upsert: true } })), { ordered: false });
  }
  private async linkRaw(userId: string, source: string, ids: string[]) {
    const jobs: any[] = await this.db.jobs.find({ userId, _id: { $in: ids } }).select('sources url').lean();
    const ops = jobs.flatMap((j) => (j.sources ?? []).filter((s: any) => s.source === source).map((s: any) => ({ updateMany: { filter: { userId: oid(userId), source, key: String(s.externalId ?? s.url ?? ''), jobId: null }, update: { $set: { jobId: j._id } } } })));
    if (ops.length) await this.db.rawItems.bulkWrite(ops, { ordered: false });
  }

  // ---------- writing down what happens ----------

  async one(userId: string, id: string): Promise<any> {
    const r = await this.db.researchRuns.findOne({ _id: id, userId }).lean();
    if (!r) throw new NotFoundException('Research not found');
    return r;
  }
  async event(runId: string, userId: string, kind: string, text: string, data?: Record<string, unknown>) {
    const r: any = await this.db.researchRuns.findOneAndUpdate({ _id: runId, userId }, { $inc: { seq: 1 } }, { new: true }).select('seq').lean();
    if (r) await this.db.researchEvents.create({ userId, runId, seq: r.seq, at: new Date(), kind, text: text.slice(0, 500), data });
  }
  private async mark(id: string, key: StepKey, state: string, note?: string) {
    const at = new Date();
    await this.db.researchRuns.updateOne({ _id: id, 'steps.key': key }, { $set: { 'steps.$.state': state, ...(note ? { 'steps.$.note': note } : {}), ...(state === 'running' ? { 'steps.$.startedAt': at } : { 'steps.$.finishedAt': at }) } });
  }
  private async source(id: string, key: string, set: Record<string, unknown>) {
    await this.db.researchRuns.updateOne({ _id: id, 'sources.key': key }, { $set: Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined).map(([k, v]) => [`sources.$.${k}`, v])) });
  }
  /** One step with its times and one line about what it really did. */
  private async step(id: string, userId: string, key: StepKey, work: () => Promise<string>) {
    await this.mark(id, key, 'running');
    try {
      const note = await work();
      await this.mark(id, key, 'done', note);
      await this.event(id, userId, 'step', note, { key });
    } catch (e) {
      await this.mark(id, key, 'failed');
      throw e;
    }
  }

  /** The start of today in your time zone, for lists that say "today". */
  async today(userId: string) {
    return startOfDayIn(await this.db.timeZone(userId));
  }
}

const WEB = 'brave_search';
const STOPPED = 'Stopped before it answered';
interface FitContext { plan: ResearchPlan; prefs: any; now: Date; time: { from: Date | null; to: Date | null }; shown: Set<string> }

/** The question, and the lowest match you want. */
export function judge(j: any, score: number | null, ctx: Pick<FitContext, 'plan' | 'prefs' | 'now' | 'time'>): PlanFit {
  const f = planFit(j, { ...ctx.plan, hours: null }, { prefs: ctx.prefs, now: ctx.now, from: ctx.time.from, to: ctx.time.to });
  const min = ctx.plan.minScore;
  if (min == null) return f;
  if (score == null) return { ...f, group: f.group === 'fits' ? 'check' : f.group, why: [...f.why, 'It says too little for a match score'] };
  return score >= min ? f : { ...f, group: 'other', why: [`Its match is ${score}%, below ${min}%`, ...f.why] };
}
