import { BadRequestException, Body, Controller, Delete, Get, Injectable, Logger, Module, NotFoundException, OnApplicationShutdown, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Queue, Worker, type Job } from 'bullmq';
import { CronExpressionParser } from 'cron-parser';
import { automationRuleSchema, paginationSchema } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, paged } from '../../common/common';
import { DbService } from '../../database/database.module';
import { config } from '../../config';
import { AnalyticsModule, AnalyticsService } from '../analytics/analytics';
import { JobSourcesModule, JobSourcesService } from '../job-sources/job-sources';
import { JobsModule, JobsService } from '../jobs/jobs';
import { MatchingModule, MatchingService } from '../matching/matching';
import { NotificationsModule, NotificationsService } from '../notifications/notifications';

export const QUEUE = 'careeros-automation';
export const DLQ = 'careeros-automation-dlq';
const MAX_ATTEMPTS = 3;
/** Missed runs older than this are recorded as "missed" instead of being caught up. */
const CATCH_UP_WINDOW_MS = 20 * 3600_000;

type RuleInput = z.infer<typeof automationRuleSchema>;
interface RunData {
  ruleId: string;
  userId: string;
  trigger: 'schedule' | 'manual' | 'catch_up';
  scheduledFor?: string;
}

export function validateCron(cron: string, tz: string) {
  try {
    const it = CronExpressionParser.parse(cron, { tz });
    const a = it.next().toDate();
    const b = it.next().toDate();
    if (+b - +a < 3600_000) return 'Schedules must be at least one hour apart.';
    return null;
  } catch (e) {
    return `Invalid cron expression: ${(e as Error).message}`;
  }
}

export function previousOccurrence(cron: string, tz: string, now = new Date()): Date | null {
  try {
    return CronExpressionParser.parse(cron, { tz, currentDate: now }).prev().toDate();
  } catch {
    return null;
  }
}

export function nextOccurrence(cron: string, tz: string, now = new Date()): Date | null {
  try {
    return CronExpressionParser.parse(cron, { tz, currentDate: now }).next().toDate();
  } catch {
    return null;
  }
}

/** Runs automation tasks. Shared by the BullMQ worker and the manual "run now" endpoint. */
@Injectable()
export class AutomationRunner {
  private readonly log = new Logger('AutomationRunner');
  constructor(
    private readonly db: DbService,
    private readonly sources: JobSourcesService,
    private readonly jobs: JobsService,
    private readonly matching: MatchingService,
    private readonly analytics: AnalyticsService,
    private readonly notifications: NotificationsService,
  ) {}

  async execute(data: RunData, attempt = 1): Promise<{ runId: string; result: unknown }> {
    const rule: any = await this.db.rules.findOne({ _id: data.ruleId, userId: data.userId }).lean();
    if (!rule) throw new Error('Rule not found');
    const scheduledFor = data.scheduledFor ? new Date(data.scheduledFor) : new Date();
    // One run document per (rule, scheduled time): retries update the same record.
    const run: any = await this.db.runs.findOneAndUpdate(
      { ruleId: rule._id, scheduledFor, trigger: data.trigger },
      { $setOnInsert: { userId: data.userId, task: rule.task }, $set: { status: 'running', startedAt: new Date(), attempts: attempt } },
      { upsert: true, new: true },
    );
    try {
      const result = await this.perform(data.userId, rule);
      await this.db.runs.updateOne({ _id: run._id }, { status: 'succeeded', finishedAt: new Date(), result, error: null });
      await this.db.rules.updateOne({ _id: rule._id }, { lastRunAt: new Date(), lastScheduledFor: scheduledFor });
      return { runId: String(run._id), result };
    } catch (e) {
      const msg = (e as Error).message.slice(0, 500);
      const final = attempt >= MAX_ATTEMPTS || data.trigger === 'manual';
      await this.db.runs.updateOne({ _id: run._id }, { status: final ? (data.trigger === 'manual' ? 'failed' : 'dead_letter') : 'failed', finishedAt: new Date(), error: msg });
      if (final) {
        await this.db.rules.updateOne({ _id: rule._id }, { lastScheduledFor: scheduledFor });
        await this.notifications.notify(data.userId, { type: 'integration_failure', title: `Automation "${rule.name}" failed`, body: msg, link: '/automation', dedupeKey: `auto_fail:${rule._id}:${scheduledFor.toISOString().slice(0, 13)}` });
      }
      this.log.warn(`rule ${rule.name} attempt ${attempt} failed: ${msg}`);
      throw e;
    }
  }

  private async perform(userId: string, rule: any): Promise<unknown> {
    const p = rule.params ?? {};
    switch (rule.task) {
      case 'daily_research': {
        const r = await this.sources.run(userId, { sources: p.sources, titles: p.titles, tiers: p.tiers, includeFreelance: p.includeFreelance }, 'automation');
        const report = await this.analytics.report(userId, 'daily');
        await this.db.reports.create({ userId, type: 'daily', periodStart: report.periodStart, periodEnd: report.periodEnd, data: { ...report, search: r } });
        const top = (report.topNew as any[]).filter((m) => m.score >= (p.minMatchScore ?? 60));
        await this.notifications.notify(userId, {
          type: 'daily_report',
          title: `Daily research: ${r.totals.created} new listings`,
          body: r.noSourcesEnabled ? 'No job sources are enabled. Enable sources in Integrations.' : `${top.length} new jobs at or above ${p.minMatchScore ?? 60}% match. ${r.perSource.filter((s: any) => s.error).length} source(s) failed.`,
          link: '/reports',
          dedupeKey: `daily:${new Date().toISOString().slice(0, 10)}`,
        });
        return { search: r.totals, status: r.status, failedSources: r.perSource.filter((s: any) => s.error).map((s: any) => s.source) };
      }
      case 'match_refresh':
        return this.matching.matchJobs(userId, undefined, { force: false });
      case 'expiry_check':
        return this.jobs.expiryCheck(userId);
      case 'follow_up_reminders':
        return this.followUps(userId);
      case 'weekly_report': {
        const report = await this.analytics.report(userId, 'weekly');
        const overview = await this.analytics.overview(userId, 7);
        await this.db.reports.create({ userId, type: 'weekly', periodStart: report.periodStart, periodEnd: report.periodEnd, data: { ...report, funnel: overview.funnel, rates: overview.rates } });
        await this.notifications.notify(userId, { type: 'daily_report', title: 'Weekly career report is ready', body: `${report.newJobs} new jobs, ${report.applied} applications this week.`, link: '/reports', dedupeKey: `weekly:${report.periodEnd.toISOString().slice(0, 10)}` });
        return { newJobs: report.newJobs, applied: report.applied };
      }
      default:
        throw new Error(`Unknown task ${rule.task}`);
    }
  }

  async followUps(userId: string) {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const soon = new Date(now.getTime() + 86400_000);
    const [apps, recs, interviews] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, followUpAt: { $lte: soon }, status: { $in: ['applied', 'assessment', 'interview'] } }).select('title company').lean(),
      this.db.recruiters.find({ userId, deletedAt: null, nextFollowUpAt: { $lte: soon }, status: { $nin: ['do_not_contact', 'cold'] } }).select('name company').lean(),
      this.db.interviews.find({ userId, scheduledAt: { $gte: now, $lte: new Date(now.getTime() + 2 * 86400_000) }, outcome: 'pending' }).lean(),
    ]);
    for (const a of apps as any[]) await this.notifications.notify(userId, { type: 'follow_up', title: `Follow up: ${a.title} @ ${a.company}`, link: `/applications/${a._id}`, dedupeKey: `fu_app:${a._id}:${day}` });
    for (const r of recs as any[]) await this.notifications.notify(userId, { type: 'recruiter', title: `Follow up with ${r.name}${r.company ? ` (${r.company})` : ''}`, link: `/recruiters/${r._id}`, dedupeKey: `fu_rec:${r._id}:${day}` });
    for (const i of interviews as any[]) await this.notifications.notify(userId, { type: 'interview', title: `Upcoming ${i.type} interview${i.company ? ` with ${i.company}` : ''}`, body: new Date(i.scheduledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }), link: '/interviews', dedupeKey: `iv:${i._id}:${day}` });
    return { applications: apps.length, recruiters: recs.length, interviews: interviews.length };
  }
}

/** Owns the BullMQ queue + job schedulers, catch-up of missed runs, and (optionally) the worker. */
@Injectable()
export class AutomationScheduler implements OnApplicationShutdown {
  private readonly log = new Logger('AutomationScheduler');
  private queue: Queue | null = null;
  private dlq: Queue | null = null;
  private worker: Worker | null = null;
  private resync: NodeJS.Timeout | null = null;
  private readyState: 'disabled' | 'starting' | 'ready' | 'error' = 'disabled';
  private lastError: string | null = null;

  constructor(
    private readonly db: DbService,
    private readonly runner: AutomationRunner,
  ) {}

  get enabled() {
    return config().ENABLE_QUEUES;
  }

  private connection() {
    return { url: config().REDIS_URL, maxRetriesPerRequest: null };
  }

  async start(opts: { worker: boolean }) {
    if (!this.enabled) {
      this.log.warn('ENABLE_QUEUES=false: scheduled automation is disabled (manual runs still work).');
      return;
    }
    this.readyState = 'starting';
    try {
      this.queue = new Queue(QUEUE, { connection: this.connection() });
      this.dlq = new Queue(DLQ, { connection: this.connection() });
      await this.queue.waitUntilReady();
      if (opts.worker) this.startWorker();
      await this.syncAll();
      await this.catchUp();
      this.resync = setInterval(() => this.syncAll().catch((e) => this.log.warn(`resync failed: ${e.message}`)), 10 * 60_000);
      this.resync.unref();
      this.readyState = 'ready';
      this.log.log(`Automation ready (worker ${opts.worker ? 'in this process' : 'external'})`);
    } catch (e) {
      this.readyState = 'error';
      this.lastError = (e as Error).message;
      this.log.error(`Automation failed to start: ${this.lastError}`);
    }
  }

  startWorker() {
    this.worker = new Worker<RunData>(
      QUEUE,
      async (job: Job<RunData>) => {
        const data = { ...job.data, scheduledFor: job.data.scheduledFor ?? new Date(job.opts.timestamp ?? job.timestamp).toISOString() };
        // Scheduled jobs: use the scheduler's slot time so retries map to the same run record.
        if (job.data.trigger === 'schedule' && (job as any).opts?.prevMillis) data.scheduledFor = new Date((job as any).opts.prevMillis).toISOString();
        return this.runner.execute(data, job.attemptsMade + 1);
      },
      { connection: this.connection(), concurrency: 1 },
    );
    this.worker.on('failed', async (job, err) => {
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        await this.dlq?.add('dead', { ...job.data, error: err.message, failedAt: new Date().toISOString() }, { removeOnComplete: 1000 });
      }
    });
    this.worker.on('error', (e) => this.log.warn(`worker error: ${e.message}`));
  }

  private schedulerId(ruleId: string) {
    return `rule:${ruleId}`;
  }

  async syncRule(rule: any) {
    if (!this.queue) return;
    const id = this.schedulerId(String(rule._id));
    if (!rule.enabled) {
      await this.queue.removeJobScheduler(id);
      return;
    }
    await this.queue.upsertJobScheduler(
      id,
      { pattern: rule.cron, tz: rule.timezone || config().TZ_DEFAULT },
      { name: rule.task, data: { ruleId: String(rule._id), userId: String(rule.userId), trigger: 'schedule' }, opts: { attempts: MAX_ATTEMPTS, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 200, removeOnFail: 500 } },
    );
  }

  async removeRule(ruleId: string) {
    await this.queue?.removeJobScheduler(this.schedulerId(ruleId));
  }

  async syncAll() {
    if (!this.queue) return;
    const rules: any[] = await this.db.rules.find({}).lean();
    const wanted = new Set(rules.filter((r) => r.enabled).map((r) => this.schedulerId(String(r._id))));
    for (const r of rules) await this.syncRule(r);
    const existing = await this.queue.getJobSchedulers(0, -1);
    for (const s of existing as any[]) if (s.key && !wanted.has(s.key) && String(s.key).startsWith('rule:')) await this.queue.removeJobScheduler(s.key);
  }

  /**
   * Missed-run detection (machine was off / asleep): if the most recent scheduled slot is after the
   * rule's last run, run it once now (if recent) or record it as missed.
   */
  async catchUp(now = new Date()) {
    const rules: any[] = await this.db.rules.find({ enabled: true }).lean();
    const out: Array<{ rule: string; action: 'queued' | 'missed' }> = [];
    for (const r of rules) {
      const prev = previousOccurrence(r.cron, r.timezone || config().TZ_DEFAULT, now);
      if (!prev) continue;
      const last = r.lastScheduledFor ?? r.lastRunAt ?? r.createdAt;
      if (last && +new Date(last) >= +prev) continue;
      const already = await this.db.runs.exists({ ruleId: r._id, scheduledFor: prev });
      if (already) continue;
      if (+now - +prev <= CATCH_UP_WINDOW_MS) {
        await this.enqueue({ ruleId: String(r._id), userId: String(r.userId), trigger: 'catch_up', scheduledFor: prev.toISOString() });
        out.push({ rule: r.name, action: 'queued' });
      } else {
        await this.db.runs.create({ userId: r.userId, ruleId: r._id, task: r.task, trigger: 'catch_up', scheduledFor: prev, status: 'missed', error: 'Scheduled time passed while CareerOS was not running (older than the catch-up window).' });
        await this.db.rules.updateOne({ _id: r._id }, { lastScheduledFor: prev });
        out.push({ rule: r.name, action: 'missed' });
      }
    }
    if (out.length) this.log.log(`catch-up: ${JSON.stringify(out)}`);
    return out;
  }

  async enqueue(data: RunData) {
    if (!this.queue) throw new BadRequestException('Queues are disabled');
    await this.queue.add(`${data.trigger}`, data, { attempts: data.trigger === 'manual' ? 1 : MAX_ATTEMPTS, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 200, removeOnFail: 500 });
  }

  async status() {
    let counts: Record<string, number> | null = null;
    let dlqCount: number | null = null;
    try {
      counts = this.queue ? await this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed') : null;
      dlqCount = this.dlq ? await this.dlq.count() : null;
    } catch (e) {
      this.lastError = (e as Error).message;
    }
    return { enabled: this.enabled, state: this.readyState, workerInProcess: !!this.worker, counts, deadLetter: dlqCount, lastError: this.lastError };
  }

  async onApplicationShutdown() {
    if (this.resync) clearInterval(this.resync);
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    await this.dlq?.close().catch(() => undefined);
  }
}

@Injectable()
export class AutomationService {
  constructor(
    private readonly db: DbService,
    private readonly scheduler: AutomationScheduler,
    private readonly runner: AutomationRunner,
  ) {}

  async list(userId: string) {
    const rules: any[] = await this.db.rules.find({ userId }).sort({ createdAt: 1 }).lean();
    return rules.map((r) => ({ ...r, nextRunAt: r.enabled ? nextOccurrence(r.cron, r.timezone) : null }));
  }

  async create(userId: string, input: RuleInput) {
    const err = validateCron(input.cron, input.timezone);
    if (err) throw new BadRequestException(err);
    const r = (await this.db.rules.create({ userId, ...input })).toObject();
    await this.scheduler.syncRule(r);
    return r;
  }

  async update(userId: string, id: string, input: Partial<RuleInput>) {
    const cur: any = await this.db.rules.findOne({ _id: id, userId }).lean();
    if (!cur) throw new NotFoundException('Rule not found');
    const cron = input.cron ?? cur.cron;
    const tz = input.timezone ?? cur.timezone;
    const err = validateCron(cron, tz);
    if (err) throw new BadRequestException(err);
    const r = await this.db.rules.findOneAndUpdate({ _id: id, userId }, { $set: input }, { new: true }).lean();
    await this.scheduler.syncRule(r);
    return r;
  }

  async remove(userId: string, id: string) {
    const r = await this.db.rules.findOneAndDelete({ _id: id, userId });
    if (r) await this.scheduler.removeRule(id);
    return { ok: true };
  }

  /** Run now. Uses the queue when available, otherwise runs inline and returns the result. */
  async runNow(userId: string, id: string) {
    const r: any = await this.db.rules.findOne({ _id: id, userId }).lean();
    if (!r) throw new NotFoundException('Rule not found');
    const data: RunData = { ruleId: id, userId, trigger: 'manual', scheduledFor: new Date().toISOString() };
    if ((await this.scheduler.status()).state === 'ready') {
      await this.scheduler.enqueue(data);
      return { queued: true };
    }
    const res = await this.runner.execute(data);
    return { queued: false, ...res };
  }

  async runs(userId: string, q: { page: number; limit: number; ruleId?: string }) {
    const f: Record<string, unknown> = { userId };
    if (q.ruleId) f.ruleId = q.ruleId;
    const [items, total] = await Promise.all([this.db.runs.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.db.runs.countDocuments(f)]);
    return paged(items, total, q.page, q.limit);
  }
}

const runsQuery = paginationSchema.extend({ ruleId: z.string().regex(/^[a-f0-9]{24}$/).optional() });
const ruleUpdate = automationRuleSchema.partial();

@ApiTags('automation')
@Controller('automation')
export class AutomationController {
  constructor(
    private readonly svc: AutomationService,
    private readonly scheduler: AutomationScheduler,
  ) {}
  @Get('rules')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Post('rules')
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(automationRuleSchema)) b: RuleInput) {
    return this.svc.create(u.id, b);
  }
  @Patch('rules/:id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(ruleUpdate)) b: Partial<RuleInput>) {
    return this.svc.update(u.id, id, b);
  }
  @Delete('rules/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
  @Post('rules/:id/run')
  run(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.runNow(u.id, id);
  }
  @Get('runs')
  runs(@CurrentUser() u: AuthUser, @Query(new ZodPipe(runsQuery)) q: z.infer<typeof runsQuery>) {
    return this.svc.runs(u.id, q);
  }
  @Get('status')
  status() {
    return this.scheduler.status();
  }
}

@Module({
  imports: [JobSourcesModule, JobsModule, MatchingModule, AnalyticsModule, NotificationsModule],
  providers: [AutomationRunner, AutomationScheduler, AutomationService],
  controllers: [AutomationController],
  exports: [AutomationRunner, AutomationScheduler],
})
export class AutomationModule {}
