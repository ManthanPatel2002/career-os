import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ADAPTERS } from '@careeros/integrations';
import { freshness, planLines, type ResearchPlan } from '@careeros/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { markInterrupted } from '../../common/alive';
import { AgentRuns } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, paged } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule } from '../ai/ai';
import { JobSourcesModule } from '../job-sources/job-sources';
import { JobsModule, JobsService } from '../jobs/jobs';
import { MatchingModule } from '../matching/matching';
import { NotificationsModule } from '../notifications/notifications';
import { ProfileModule, ProfileService } from '../profile/profile';
import { researchInput, type ResearchInput } from './plan';
import { ResearchAi } from './ai-work';
import { MAX_DAILY, ResearchService } from './research.service';

const MAX_SAVED = 20;
const pageQuery = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) });
const resultsQuery = pageQuery.extend({
  group: z.enum(['main', 'fits', 'check', 'other']).default('main'),
  view: z.enum(['all', 'new', 'remote', 'freelance', 'posts', 'listings', 'high', 'recruiters', 'contact', 'risk']).default('all'),
});
const eventsQuery = z.object({ after: z.coerce.number().int().min(0).default(0) });
const saveSchema = z.object({ name: z.string().trim().min(1).max(60) }).strict();
const savedPatch = z.object({ name: z.string().trim().min(1).max(60).optional(), scheduled: z.boolean().optional() }).strict();
const goOnSchema = z.object({ what: z.enum(['rest', 'failed']).default('rest') }).strict();

/** Reading researches: list, one, its results and what happens. */
@Injectable()
export class ResearchReader {
  constructor(
    private readonly db: DbService,
    private readonly svc: ResearchService,
    private readonly jobs: JobsService,
    private readonly profile: ProfileService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string, page: number, limit: number) {
    await markInterrupted(this.db.researchRuns, { userId });
    const [rows, total]: [any[], number] = await Promise.all([this.db.researchRuns.find({ userId }).select('-results -steps').sort({ startedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), this.db.researchRuns.countDocuments({ userId })]);
    return paged(rows.map((r) => ({ id: String(r._id), sentence: r.sentence, lines: planLines(r.plan), status: r.status, mode: r.mode, trigger: r.trigger, savedSearchId: r.savedSearchId ? String(r.savedSearchId) : null, startedAt: r.startedAt, finishedAt: r.finishedAt ?? null, counts: r.counts ?? null, sources: { all: r.sources.length, done: r.sources.filter((s: any) => s.state === 'done').length, failed: r.sources.filter((s: any) => s.state === 'failed').length }, ai: r.ai })), total, page, limit);
  }

  async get(userId: string, id: string) {
    await markInterrupted(this.db.researchRuns, { userId, _id: id });
    const r = await this.svc.one(userId, id);
    const { results, _id, userId: _u, search: _s, ...rest } = r;
    const groups = { fits: 0, check: 0, other: 0 } as Record<string, number>;
    for (const x of results) groups[x.group]!++;
    return { id: String(_id), ...rest, savedSearchId: r.savedSearchId ? String(r.savedSearchId) : null, lines: planLines(r.plan), found: results.length, groups, links: await this.links(userId, r.plan), webLinks: this.svc.linksOf(id) };
  }

  /** Sites that must not be read automatically: their own search, opened by you. */
  private async links(userId: string, plan: ResearchPlan) {
    const prefs = await this.profile.locationPrefs(userId);
    const [title, place] = [plan.titles[0] ?? plan.companies[0], plan.work === 'remote' ? 'Remote' : plan.places[0] ?? prefs.areas[0]?.label ?? prefs.homeCountry.name];
    return title ? ADAPTERS.filter((a) => a.info.searchUrl).map((a) => ({ key: a.info.key, label: a.info.label, url: a.info.searchUrl!(title, place) })) : [];
  }

  async results(userId: string, id: string, q: z.infer<typeof resultsQuery>) {
    const run = await this.svc.one(userId, id);
    const running = run.status === 'running';
    const inGroup = run.results.filter((r: any) => (q.group === 'main' ? r.group !== 'other' : r.group === q.group));
    const jobs: any[] = await this.db.jobs.find({ userId, _id: { $in: inGroup.map((r: any) => r.jobId) }, hidden: { $ne: true } }).select('workMode kind origin authorType riskLevel contactEmail contactPhone postedAt').lean();
    const of = new Map(jobs.map((j) => [String(j._id), j]));
    const views: Record<string, (r: any, j: any) => boolean> = {
      all: () => true, new: (r) => r.isNew || r.updated, remote: (_r, j) => j.workMode === 'remote', freelance: (_r, j) => ['freelance', 'contract'].includes(j.kind), posts: (_r, j) => j.origin === 'post', listings: (_r, j) => j.origin !== 'post',
      recruiters: (_r, j) => j.origin === 'post' && ['recruiter', 'hr', 'agency'].includes(j.authorType),
      high: (r) => (r.score ?? 0) >= 70, contact: (_r, j) => !!(j.contactEmail || j.contactPhone), risk: (_r, j) => ['suspicious', 'high'].includes(j.riskLevel),
    };
    const there = inGroup.filter((r: any) => of.has(String(r.jobId)));
    const counts = Object.fromEntries(Object.entries(views).map(([k, f]) => [k, there.filter((r: any) => f(r, of.get(String(r.jobId)))).length]));
    const rows = there.filter((r: any) => views[q.view]!(r, of.get(String(r.jobId))));
    // While it runs there is no final order yet: what fits and matches best is shown first, too.
    if (running) rows.sort((a: any, b: any) => Number(b.group === 'fits') - Number(a.group === 'fits') || (b.score ?? -1) - (a.score ?? -1));
    const part = rows.slice((q.page - 1) * q.limit, q.page * q.limit);
    const cards = new Map((await this.jobs.byIds(userId, part.map((r: any) => String(r.jobId)))).map((j: any) => [String(j._id), j]));
    const items = part.map((r: any) => ({ job: cards.get(String(r.jobId)), isNew: r.isNew, updated: r.updated, fit: r.fit, group: r.group, why: r.why, foundBy: r.source, byAi: r.byAi ?? [], words: r.words ?? null, freshness: freshness(cards.get(String(r.jobId))?.postedAt) })).filter((x: any) => x.job);
    return { ...paged(items, rows.length, q.page, q.limit), counts, dismissed: inGroup.length - there.length };
  }

  async events(userId: string, id: string, after: number) {
    await this.svc.one(userId, id);
    return ((await this.db.researchEvents.find({ userId, runId: id, seq: { $gt: after } }).sort({ seq: 1 }).limit(500).lean()) as any[]).map((e) => ({ seq: e.seq, at: e.at, kind: e.kind, text: e.text, data: e.data ?? null }));
  }

  /** Live steps. The page falls back to asking every 3 seconds where this does not get through. */
  async stream(userId: string, id: string, after: number, req: Request, res: Response) {
    await this.svc.one(userId, id);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders();
    let open = true;
    req.on('close', () => (open = false));
    const until = Date.now() + 10 * 60_000;
    let last = after;
    let quiet = 0;
    while (open && Date.now() < until) {
      const events = await this.events(userId, id, last);
      for (const e of events) { last = e.seq; res.write(`id: ${e.seq}\nevent: step\ndata: ${JSON.stringify(e)}\n\n`); }
      const run: any = await this.db.researchRuns.findOne({ _id: id, userId }).select('status').lean();
      if (!events.length && run?.status !== 'running') { res.write(`event: end\ndata: ${JSON.stringify({ status: run?.status ?? 'gone' })}\n\n`); break; }
      if (!events.length && ++quiet % 15 === 0) res.write(': alive\n\n');
      await new Promise((r) => setTimeout(r, 1000));
    }
    res.end();
  }

  // ---------- saved ----------

  async saved(userId: string) {
    const rows: any[] = await this.db.savedSearches.find({ userId, research: { $ne: null } }).sort({ createdAt: 1 }).lean();
    const last: any[] = await this.db.researchRuns.find({ userId, _id: { $in: rows.map((r) => r.research.lastRunId).filter(Boolean) } }).select('status counts').lean();
    const of = new Map(last.map((r) => [String(r._id), r]));
    return rows.map((r) => { const l = of.get(String(r.research.lastRunId)); return { id: String(r._id), name: r.name, sentence: r.research.sentence, lines: planLines(r.research.plan), mode: r.research.mode, sources: r.research.sources ?? [], scheduled: !!r.research.scheduled, lastRunId: l ? String(l._id) : null, lastRunAt: r.research.lastRunAt ?? null, lastStatus: l?.status ?? null, lastNew: l?.counts?.isNew ?? null }; });
  }

  async save(userId: string, id: string, name: string) {
    const run = await this.svc.one(userId, id);
    if (await this.db.savedSearches.exists({ userId, name })) throw new BadRequestException('You have a saved search with this name. Choose another one.');
    if ((await this.db.savedSearches.countDocuments({ userId, research: { $ne: null } })) >= MAX_SAVED) throw new BadRequestException(`You can keep ${MAX_SAVED} researches. Delete one first.`);
    const r: any = await this.db.savedSearches.create({ userId, name, params: {}, research: { sentence: run.sentence, input: run.input, plan: { ...run.plan, onlyNew: false }, sources: [], mode: ['new', 'dates'].includes(run.mode) ? 'all' : run.mode, minScore: run.minScore, scheduled: false, lastRunId: run._id, lastRunAt: run.startedAt } });
    await this.db.researchRuns.updateOne({ _id: id, userId }, { $set: { savedSearchId: r._id } });
    await this.audit.log({ userId, action: 'research.save', entity: 'saved_search', entityId: String(r._id) });
    return { id: String(r._id) };
  }

  async change(userId: string, id: string, b: z.infer<typeof savedPatch>) {
    if (b.name && (await this.db.savedSearches.exists({ userId, name: b.name, _id: { $ne: id } }))) throw new BadRequestException('You have a saved search with this name. Choose another one.');
    if (b.scheduled && (await this.db.savedSearches.countDocuments({ userId, 'research.scheduled': true, _id: { $ne: id } })) >= MAX_DAILY) throw new BadRequestException(`At most ${MAX_DAILY} researches can run every day. Switch one off first.`);
    const r = await this.db.savedSearches.updateOne({ _id: id, userId, research: { $ne: null } }, { $set: { ...(b.name ? { name: b.name } : {}), ...(b.scheduled !== undefined ? { 'research.scheduled': b.scheduled } : {}) } });
    if (!r.matchedCount) throw new NotFoundException('This saved research no longer exists');
    return { ok: true };
  }

  async forget(userId: string, id: string) {
    const r = await this.db.savedSearches.deleteOne({ _id: id, userId, research: { $ne: null } });
    if (!r.deletedCount) throw new NotFoundException('This saved research no longer exists');
    return { ok: true };
  }

  /** Takes a research out of the history. The openings it found stay in your list. */
  async remove(userId: string, id: string) {
    const run = await this.svc.one(userId, id);
    if (run.status === 'running') throw new BadRequestException('Cancel the research first');
    await this.db.researchEvents.deleteMany({ userId, runId: id });
    await this.db.researchRuns.deleteOne({ _id: id, userId });
    await this.audit.log({ userId, action: 'research.delete', entity: 'research_run', entityId: id });
    return { ok: true };
  }
}

@ApiTags('research')
@Controller('research')
export class ResearchController {
  constructor(
    private readonly svc: ResearchService,
    private readonly reader: ResearchReader,
  ) {}
  /** What the rules understand of a sentence. Nothing is searched. */
  @Post('plan')
  @HttpCode(200)
  async plan(@CurrentUser() u: AuthUser, @Body(new ZodPipe(researchInput)) b: ResearchInput) {
    const { plan, from } = await this.svc.preview(u.id, b);
    return { plan, lines: planLines(plan), unread: plan.unread, fromProfile: from };
  }
  /** Starts a research and answers at once. The work goes on without the page. */
  @Post()
  @HttpCode(202)
  async start(@CurrentUser() u: AuthUser, @Body(new ZodPipe(researchInput)) b: ResearchInput) {
    return { id: (await this.svc.start(u.id, b)).id };
  }
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(pageQuery)) q: z.infer<typeof pageQuery>) {
    return this.reader.list(u.id, q.page, q.limit);
  }
  @Get('saved')
  saved(@CurrentUser() u: AuthUser) {
    return this.reader.saved(u.id);
  }
  @Patch('saved/:id')
  change(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(savedPatch)) b: z.infer<typeof savedPatch>) {
    return this.reader.change(u.id, id, b);
  }
  @Delete('saved/:id')
  forget(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.reader.forget(u.id, id);
  }
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.reader.get(u.id, id);
  }
  @Get(':id/results')
  results(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(resultsQuery)) q: z.infer<typeof resultsQuery>) {
    return this.reader.results(u.id, id, q);
  }
  @Get(':id/events')
  events(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(eventsQuery)) q: z.infer<typeof eventsQuery>) {
    return this.reader.events(u.id, id, q.after);
  }
  @Get(':id/stream')
  stream(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(eventsQuery)) q: z.infer<typeof eventsQuery>, @Req() req: Request, @Res() res: Response) {
    // After a lost connection the browser names the last event it got.
    const last = Number(req.headers['last-event-id']);
    return this.reader.stream(u.id, id, Number.isInteger(last) && last > 0 ? last : q.after, req, res);
  }
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.cancel(u.id, id);
  }
  /** `rest`: go on after a stop. `failed`: ask the failed sources again. */
  @Post(':id/continue')
  @HttpCode(202)
  async goOn(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(goOnSchema)) b: z.infer<typeof goOnSchema>) {
    return { id: (await this.svc.goOn(u.id, id, b.what)).id };
  }
  @Post(':id/save')
  save(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(saveSchema)) b: z.infer<typeof saveSchema>) {
    return this.reader.save(u.id, id, b.name);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.reader.remove(u.id, id);
  }
}

@Module({
  imports: [AiModule, JobSourcesModule, JobsModule, MatchingModule, NotificationsModule, ProfileModule],
  providers: [AgentRuns, ResearchAi, ResearchService, ResearchReader],
  controllers: [ResearchController],
  exports: [ResearchService],
})
export class ResearchModule {}
