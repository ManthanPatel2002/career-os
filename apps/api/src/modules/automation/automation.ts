import { BadRequestException, Body, Controller, Delete, Get, HttpException, Injectable, Logger, Module, NotFoundException, OnApplicationShutdown, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Queue, Worker, type Job } from 'bullmq';
import { createHash } from 'node:crypto';
import { RESTING_STATUSES, DEFAULT_LOCATION_TIERS, NO_SCAN_RULES, alertChannel, alertOn, digestText, laneOf, readScanCrons, recheckHours, scanCrons, scanRulesSchema, scanScheduleSchema, tierLabels, type ScanRules, automationRuleSchema, captureSchema, dayIn, interviewName, paginationSchema, startOfDayIn, timeZones, timeZoneSchema, updateOf } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, paged } from '../../common/common';
import { nextOccurrence, previousOccurrence, validateCron } from '../../common/cron';
import { AuditService } from '../../database/audit.service';
import { markInterrupted } from '../../common/alive';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { EmailModule, EmailService, GmailRepliesService } from '../email/email';
import { AlertsModule, GmailAlertsService } from '../posts/alerts';
import { HomeModule, HomeService } from '../home/home';
import { ProfileModule, ProfileService } from '../profile/profile';
import { config } from '../../config';
import { AnalyticsModule, AnalyticsService } from '../analytics/analytics';
import { BackupService } from '../backup/backup';
import { DataCareModule, DataCareService } from '../backup/data-care';
import { CareerInsightsService } from '../analytics/career';
import { JobSourcesModule, JobSourcesService } from '../job-sources/job-sources';
import { JobsModule, JobsService } from '../jobs/jobs';
import { LifecycleService } from '../jobs/lifecycle';
import { MatchingModule, MatchingService } from '../matching/matching';
import { NotificationsModule, NotificationsService } from '../notifications/notifications';
import { ClientWorkService } from '../freelance/business';
import { FreelanceModule } from '../freelance/freelance';
import { GrowthModule, GrowthService } from '../growth/growth';
import { JournalModule, JournalService } from '../journal/journal';
import { GROWTH_RULE, JOURNAL_RULE, MONTHLY_RULES, RESEARCH_RULES, V2_SCHEDULE_RULES } from '../auth/bootstrap.service';
import { ResearchModule } from '../research/research';
import { ResearchService } from '../research/research.service';
import { SCHEDULE_DEFAULTS } from '@careeros/config';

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

export { nextOccurrence, previousOccurrence, validateCron };

/** A scan in which no source gave an answer. */
const noneAnswered = (r: { perSource: any[] }) => {
  const names = r.perSource.filter((s) => s.error).map((s) => s.label ?? s.source);
  return `No job source answered${names.length ? ` (${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''})` : ''}. Nothing new was read, and your jobs are unchanged.`;
};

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
    private readonly growth: GrowthService,
    private readonly journal: JournalService,
    private readonly clientWork: ClientWorkService,
    private readonly career: CareerInsightsService,
    private readonly home: HomeService,
    private readonly email: EmailService,
    private readonly backup: BackupService,
    private readonly life: LifecycleService,
    private readonly research: ResearchService,
  ) {}

  async execute(data: RunData, attempt = 1): Promise<{ runId: string; result: unknown }> {
    await this.backup.settled(data.userId);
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
      const result = await this.perform(data.userId, rule, data.trigger === 'manual' ? 'manual' : 'automation', String(run._id));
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

  private async perform(userId: string, rule: any, by: 'manual' | 'automation', runId: string): Promise<unknown> {
    const p = rule.params ?? {};
    const tz = rule.timezone || (await this.db.timeZone(userId));
    switch (rule.task) {
      case 'incremental_scan': {
        // Only inside the daily window (08:00-21:00 local, or the hours the rule names), whatever the cron says.
        const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
        const from = p.from ?? SCHEDULE_DEFAULTS.incrementalFrom;
        const until = p.until ?? SCHEDULE_DEFAULTS.incrementalUntil;
        if (hm < from || hm > until) return { skipped: `outside the ${from}-${until} window` };
        const r = await this.sources.run(userId, { sources: p.sources, titles: p.titles, tiers: p.tiers, includeFreelance: p.includeFreelance }, by, undefined, 'incremental');
        if (r.status === 'failed') throw new Error(noneAnswered(r));
        return { mode: 'incremental', status: r.status, search: r.totals, attempted: r.attemptedSources, skipped: r.skippedSources, failedSources: r.perSource.filter((s: any) => s.error).map((s: any) => s.source) };
      }
      case 'daily_report':
        return this.dailyReport(userId, rule);
      case 'email_digest':
        return this.digest(userId);
      case 'full_scan':
      case 'daily_research': {
        const r = await this.sources.run(userId, { sources: p.sources, titles: p.titles, tiers: p.tiers, includeFreelance: p.includeFreelance }, by, undefined, 'full');
        if (r.status === 'failed') throw new Error(noneAnswered(r));
        const report = await this.analytics.report(userId, 'daily');
        await this.db.reports.create({ userId, type: 'daily', periodStart: report.periodStart, periodEnd: report.periodEnd, data: { ...report, search: r } });
        const failed = r.perSource.filter((s: any) => s.error).length;
        const top = (report.topNew as any[]).filter((m) => m.score >= (p.minMatchScore ?? 60));
        await this.notifications.notify(userId, {
          type: 'daily_report',
          title: `Daily research: ${r.totals.created} new listings`,
          body: r.noSourcesEnabled ? 'No job source is switched on. Choose your sources in Automation.' : `${top.length} new jobs at or above ${p.minMatchScore ?? 60}% match. ${failed ? `${failed} ${failed === 1 ? 'source' : 'sources'} failed.` : 'Every source answered.'}`,
          link: '/reports',
          dedupeKey: `daily:${dayIn(tz)}`,
        });
        return { search: r.totals, status: r.status, failedSources: r.perSource.filter((s: any) => s.error).map((s: any) => s.source) };
      }
      case 'research_full':
      case 'research_new':
        return this.research.scheduled(userId, rule.task === 'research_new' ? 'new' : 'all', runId);
      case 'match_refresh':
        return this.matching.matchJobs(userId, undefined, { force: false }).then(({ computed, total }) => ({ computed, total }));
      case 'expiry_check':
        return this.jobs.expiryCheck(userId);
      case 'follow_up_reminders':
        return this.followUps(userId);
      case 'growth_reminders':
        return this.growth.remind(userId);
      case 'journal_weekly':
        return this.journal.weekly(userId, !!p.ask);
      case 'weekly_report': {
        const report = await this.analytics.report(userId, 'weekly');
        const overview = await this.analytics.overview(userId, 7);
        await this.db.reports.create({ userId, type: 'weekly', periodStart: report.periodStart, periodEnd: report.periodEnd, data: { ...report, funnel: overview.funnel, rates: overview.rates } });
        await this.notifications.notify(userId, { type: 'daily_report', title: 'Weekly career report is ready', body: `${report.newJobs} new jobs, ${report.applied} applications this week.`, link: '/reports', dedupeKey: `weekly:${report.periodEnd.toISOString().slice(0, 10)}` });
        return { newJobs: report.newJobs, applied: report.applied };
      }
      case 'monthly_report': {
        const r: any = await this.analytics.report(userId, 'monthly');
        // One per month: running it again brings the saved one up to date.
        await this.db.reports.updateOne({ userId, type: 'monthly', periodStart: r.periodStart }, { $set: { periodEnd: r.periodEnd, data: r } }, { upsert: true });
        await this.notifications.notify(userId, { type: 'daily_report', title: `Your report for ${r.label} is ready`, body: `${r.applied} ${r.applied === 1 ? 'application' : 'applications'} (${r.compare.applied}), ${r.activity.interviews} ${r.activity.interviews === 1 ? 'interview' : 'interviews'}, ${r.activity.learningMinutes} minutes of learning.`, link: '/reports?tab=monthly', dedupeKey: `monthly:${r.label}` });
        return { month: r.label, applied: r.applied, interviews: r.activity.interviews, learningMinutes: r.activity.learningMinutes };
      }
      case 'portfolio_review': {
        const r = await this.career.presenceReview(userId);
        if (!r.points.length) return { nothingToImprove: true, portfolioScore: r.score };
        // The same points are repeated once a quarter at most.
        const quarter = `${dayIn(tz).slice(0, 4)}-Q${Math.ceil(Number(dayIn(tz).slice(5, 7)) / 3)}`;
        const told = await this.notifications.notify(userId, { type: 'growth', title: r.resume.state === 'fresh' ? 'Your portfolio could show more' : 'Your resume could use an update', body: r.points.join(' ').slice(0, 900), link: r.resume.state === 'fresh' ? '/portfolio' : '/resume-studio', dedupeKey: `presence:${quarter}:${createHash('sha256').update(r.points.join('|')).digest('hex').slice(0, 16)}` });
        return { points: r.points.length, told: !!told, portfolioScore: r.score, resume: r.resume.state };
      }
      default:
        throw new Error(`Unknown task ${rule.task}`);
    }
  }

  /** The morning email to your own address: new matches by lane and what is due. Nothing new and nothing due: no email. */
  async digest(userId: string) {
    // New matches and what is due have their own part in this email.
    const wanted = { userId, channel: { $in: ['app_digest', 'digest'] }, digestedAt: null, type: { $nin: ['high_match', 'follow_up'] }, dedupeKey: { $not: /^match:/ }, createdAt: { $gte: new Date(Date.now() - 7 * 86400_000) } };
    const [t, due, alerts]: [Awaited<ReturnType<HomeService['today']>>, Awaited<ReturnType<CareerInsightsService['briefing']>>, any[]] = await Promise.all([this.home.today(userId), this.career.briefing(userId), this.db.notifications.find(wanted).sort({ createdAt: -1 }).limit(20).lean()]);
    const mail = digestText({
      lanes: t.lanes.map((l) => ({ title: l.title, total: l.new, items: l.fresh ? l.items.map((j: any) => ({ title: j.title, company: j.company ?? null, place: j.location ?? null, score: j.score, id: j._id })) : [] })),
      due: due.items.filter((i) => ['now', 'overdue', 'today'].includes(i.when)).map((i) => ({ title: i.title, detail: i.detail ?? null, link: i.link, late: i.when === 'overdue' })),
      replies: t.replies.total, threshold: t.threshold, day: t.day, origin: config().WEB_ORIGIN,
      alerts: alerts.map((n) => ({ title: n.title, body: n.body ?? null, link: n.link ?? null })),
    });
    if (!mail) return { skipped: 'nothing new and nothing due' };
    const r = await this.email.sendToSelf(userId, mail);
    if (alerts.length) await this.db.notifications.updateMany({ _id: { $in: alerts.map((n) => n._id) } }, { $set: { digestedAt: new Date() } });
    return { emailed: r.to, newMatches: t.newMatches.total, due: due.items.length, alerts: alerts.length };
  }

  /**
   * End-of-day report: every scan today with its execution id, scheduled/actual times, per-source
   * successes, failures, retries and skips, new jobs and top matches, and the next scheduled scan.
   */
  async dailyReport(userId: string, rule: any) {
    const labels = new Map<string, string>(((await this.sources.list(userId)) as any[]).map((s) => [s.key, s.label]));
    const tz = rule.timezone || (await this.db.timeZone(userId));
    const today = dayIn(tz);
    const start = startOfDayIn(tz);
    // First the evening round, so the report counts what is really there.
    const round = await this.life.round(userId).catch((e: Error) => ({ error: e.message.slice(0, 300) }));
    const posts = await this.postsToday(userId, start);
    const searches: any[] = await this.db.searches.find({ userId, startedAt: { $gte: start } }).sort({ startedAt: 1 }).lean();
    const runs: any[] = await this.db.runs.find({ userId, scheduledFor: { $gte: start }, task: { $in: ['full_scan', 'incremental_scan', 'daily_research'] } }).sort({ scheduledFor: 1 }).lean();
    const sources: Record<string, { label: string; ok: number; failed: number; skipped: number; retries: number; created: number; lastError: string | null }> = {};
    for (const s of searches) {
      for (const ps of s.perSource ?? []) {
        const e = (sources[ps.source] ??= { label: labels.get(ps.source) ?? ps.source, ok: 0, failed: 0, skipped: 0, retries: 0, created: 0, lastError: null });
        if (ps.skippedReason) e.skipped++;
        else if (ps.error) {
          e.failed++;
          e.lastError = ps.error;
        } else e.ok++;
        e.retries += Math.max(0, (ps.attempts ?? 1) - 1);
        e.created += ps.created ?? 0;
      }
    }
    const scans = searches.map((s) => ({ executionId: String(s._id), mode: s.mode ?? 'full', trigger: s.trigger, startedAt: s.startedAt, finishedAt: s.finishedAt, status: s.status, created: s.totals?.created ?? 0 }));
    const attempted = scans.filter((s) => s.status !== 'running');
    const overall = !attempted.length ? 'no_scans' : attempted.every((s) => s.status === 'failed') ? 'failed' : attempted.some((s) => ['failed', 'partial', 'interrupted'].includes(s.status)) ? 'partial' : 'completed';
    const report = await this.analytics.report(userId, 'daily');
    const fullRule: any = await this.db.rules.findOne({ userId, task: { $in: ['full_scan', 'daily_research'] }, enabled: true }).lean();
    const nextFullScan = fullRule ? nextOccurrence(fullRule.cron, fullRule.timezone || tz) : null;
    const data = {
      ...report,
      scanSummary: { date: today, overall, scans, schedule: runs.map((r) => ({ runId: String(r._id), task: r.task, scheduledFor: r.scheduledFor, startedAt: r.startedAt ?? null, status: r.status, attempts: r.attempts ?? 0, error: r.error ?? null })), sources, nextFullScan, round, posts },
    };
    await this.db.reports.create({ userId, type: 'daily', periodStart: report.periodStart, periodEnd: report.periodEnd, data });
    const failedSources = Object.entries(sources).filter(([, v]) => v.failed && !v.ok).map(([k, v]) => (v as any).label ?? k);
    await this.notifications.notify(userId, {
      type: 'daily_report',
      title: overall === 'failed' ? 'Daily report: every scan failed today' : overall === 'no_scans' ? 'Daily report: no scans ran today' : `Daily report: ${scans.reduce((n, s) => n + s.created, 0)} new listings in ${scans.length} scans`,
      body: `${(report.topNew as any[]).length} top new matches. ${failedSources.length ? `Failing all day: ${failedSources.join(', ')}.` : 'No source failed all day.'}${posts.waiting ? ` ${posts.waiting} ${posts.waiting === 1 ? 'post waits' : 'posts wait'} for you in the Hiring feed.` : ''} Next full scan: ${nextFullScan ? nextFullScan.toLocaleString('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not scheduled'}.`,
      link: '/reports',
      dedupeKey: `daily_v2:${today}`,
    });
    if ('error' in round) this.log.warn(`evening round: ${round.error}`);
    return { overall, round, posts, scans: scans.length, newListings: scans.reduce((n, s) => n + s.created, 0), failedSources };
  }

  private async postsToday(userId: string, start: Date) {
    const today = { userId, capturedAt: { $gte: start } };
    const [came, listed, waiting, reposts] = await Promise.all([
      this.db.records.countDocuments(today), this.db.records.countDocuments({ ...today, state: 'listed' }), this.db.records.countDocuments({ userId, state: 'check' }), this.db.jobs.countDocuments({ userId, repostedAt: { $gte: start } }),
    ]);
    return { came, listed, waiting, reposts };
  }

  async followUps(userId: string) {
    const now = new Date();
    const tz = await this.db.timeZone(userId);
    const day = dayIn(tz, now);
    const soon = new Date(now.getTime() + 86400_000);
    const [apps, recs, interviews] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, followUpAt: { $lte: soon }, status: { $in: ['applied', 'assessment', 'interview'] } }).select('title company').lean(),
      this.db.recruiters.find({ userId, deletedAt: null, nextFollowUpAt: { $lte: soon }, status: { $nin: RESTING_STATUSES } }).select('name company').lean(),
      this.db.interviews.find({ userId, scheduledAt: { $gte: now, $lte: new Date(now.getTime() + 2 * 86400_000) }, outcome: 'pending' }).lean(),
    ]);
    for (const a of apps as any[]) await this.notifications.notify(userId, { type: 'follow_up', title: `Follow up: ${a.title} @ ${a.company}`, link: `/applications/${a._id}`, dedupeKey: `fu_app:${a._id}:${day}` });
    for (const r of recs as any[]) await this.notifications.notify(userId, { type: 'follow_up', title: `Follow up with ${r.name}${r.company ? ` (${r.company})` : ''}`, link: `/contacts/${r._id}`, dedupeKey: `fu_rec:${r._id}:${day}` });
    await this.interviewReminders(now, userId);
    const after = await this.afterInterviews(userId, now);
    const chosen: any[] = await this.db.interviews.find({ userId, outcome: { $in: ['pending', 'passed'] }, followUpAt: { $ne: null, $lte: soon } }).select('company title followUpAt').lean();
    for (const i of chosen) await this.notifications.notify(userId, { type: 'follow_up', title: `Follow up on your interview${i.company ? ` with ${i.company}` : ''}`, body: 'You chose this date.', link: `/interviews/${i._id}`, dedupeKey: `iv_fu:${i._id}:${i.followUpAt.toISOString().slice(0, 10)}` });
    const journal = await this.journal.remind(userId);
    const client = await this.clientWork.remind(userId);
    return { applications: apps.length, recruiters: recs.length, interviews: interviews.length, interviewFollowUps: chosen.length, ...after, meetingActions: journal.actions, meetingFollowUps: journal.meetings, leadNextSteps: client.nextSteps, overdueInvoices: client.invoices, clientMilestones: client.milestones, unansweredProposals: client.proposals };
  }

  /** A day and an hour before an interview. Each once: moving the interview to another time starts again. */
  async interviewReminders(now = new Date(), userId?: string) {
    const HOUR = 3600_000;
    const soon: any[] = await this.db.interviews.find({ ...(userId ? { userId } : {}), scheduledAt: { $gt: now, $lte: new Date(+now + 24 * HOUR) }, outcome: 'pending' }).select('userId type company scheduledAt createdAt').limit(200).lean();
    let told = 0;
    for (const i of soon) {
      const left = +i.scheduledAt - +now;
      const near = left <= HOUR;
      // Written down less than a day before: the day-before reminder would only repeat what you just typed.
      if (!near && +i.createdAt > +i.scheduledAt - 24 * HOUR) continue;
      const tz = await this.db.timeZone(String(i.userId));
      const at = new Date(i.scheduledAt);
      const time = at.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
      const day = dayIn(tz, at) === dayIn(tz, now) ? 'today' : 'tomorrow';
      const who = `${interviewName(i.type)}${i.company ? ` with ${i.company}` : ''}`;
      const n = await this.notifications.notify(String(i.userId), { type: 'interview', title: near ? `${who} starts in ${Math.max(1, Math.round(left / 60_000))} minutes` : `${who} ${day} at ${time}`, body: 'Open it for the company notes, likely questions and your stories.', link: `/interviews/${i._id}`, dedupeKey: `iv${near ? '1' : '24'}:${i._id}:${at.toISOString()}` });
      if (n) told++;
    }
    return told;
  }

  /** One reminder for a thank-you within three days of an interview, and one to ask for news after a week without an outcome. */
  private async afterInterviews(userId: string, now: Date) {
    const ago = (days: number) => new Date(now.getTime() - days * 86400_000);
    const held: any[] = await this.db.interviews.find({ userId, scheduledAt: { $gte: ago(21), $lt: now }, outcome: { $in: ['pending', 'passed'] } }).select('company title type scheduledAt outcome').lean();
    const sent: any[] = await this.db.outreach.find({ userId, interviewId: { $in: held.map((i) => i._id) }, status: { $in: ['sent', 'replied'] } }).select('interviewId messageType').lean();
    const did = (i: any, type: string) => sent.some((m) => String(m.interviewId) === String(i._id) && m.messageType === type);
    let thankYou = 0;
    let news = 0;
    for (const i of held) {
      const who = i.company ? ` with ${i.company}` : '';
      if (i.scheduledAt >= ago(3) && !did(i, 'thank_you')) {
        thankYou++;
        await this.notifications.notify(userId, { type: 'interview', title: `Send a thank-you for your interview${who}`, body: 'A short note works best within a day or two.', link: `/messages?type=thank_you&interviewId=${i._id}`, dedupeKey: `iv_thanks:${i._id}` });
      } else if (i.outcome === 'pending' && i.scheduledAt < ago(7) && !did(i, 'interview_follow_up')) {
        news++;
        await this.notifications.notify(userId, { type: 'interview', title: `No outcome yet for your interview${who}`, body: 'Ask about the next step, or record the outcome if you have heard back.', link: `/messages?type=interview_follow_up&interviewId=${i._id}`, dedupeKey: `iv_news:${i._id}` });
      }
    }
    return { thankYou, interviewNews: news };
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
  private mail: NodeJS.Timeout | null = null;
  private readyState: 'disabled' | 'starting' | 'ready' | 'error' = 'disabled';
  private lastError: string | null = null;

  constructor(
    private readonly db: DbService,
    private readonly runner: AutomationRunner,
    private readonly email: EmailService,
    private readonly replies: GmailRepliesService,
    private readonly care: DataCareService,
    private readonly backup: BackupService,
    private readonly alerts: GmailAlertsService,
    private readonly ai: AiService,
    private readonly research: ResearchService,
  ) {
    // Schedules follow the rules a restore brought back.
    backup.onRestored = async () => {
      await this.migrateV2Rules();
      await this.syncAll();
    };
  }

  /**
   * Scheduled emails, answers and job alerts from Gmail, interview reminders, the nightly backup and the clean-up. They need no Redis, so they work with queues switched off too. Only the
   * process that does the work runs this; each scheduled email is claimed before it is sent.
   */
  private startMail() {
    let busy = false;
    let aiDay = '';
    const tick = async () => {
      if (busy) return;
      busy = true;
      await this.care.tick().catch((e: Error) => this.log.warn(`backup and clean-up: ${e.message}`));
      await markInterrupted(this.db.searches).catch(() => 0);
      await this.backup.settled().catch(() => undefined);
      await this.email.runDue().catch((e: Error) => this.log.warn(`scheduled email: ${e.message}`));
      await this.replies.checkAll().catch((e: Error) => this.log.warn(`reading answers: ${e.message}`));
      await this.alerts.checkAll().catch((e: Error) => this.log.warn(`reading job alerts: ${e.message}`));
      await this.runner.interviewReminders().catch((e: Error) => this.log.warn(`interview reminders: ${e.message}`));
      await this.research.resumeAi().catch((e: Error) => this.log.warn(`AI work that waited: ${e.message}`));
      const day = new Date().toISOString().slice(0, 10);
      if (aiDay !== day) await this.ai.daily().then(() => (aiDay = day), (e: Error) => this.log.warn(`AI models: ${e.message}`));
      busy = false;
    };
    void tick();
    this.mail = setInterval(tick, 30_000);
    this.mail.unref();
  }

  get enabled() {
    return config().ENABLE_QUEUES;
  }

  private connection() {
    return { url: config().REDIS_URL, maxRetriesPerRequest: null };
  }

  async start(opts: { worker: boolean }) {
    if (opts.worker) this.startMail();
    if (!this.enabled) {
      this.log.warn('ENABLE_QUEUES=false: scheduled automation is disabled (manual runs still work).');
      return;
    }
    this.readyState = 'starting';
    try {
      this.queue = new Queue(QUEUE, { connection: this.connection() });
      this.dlq = new Queue(DLQ, { connection: this.connection() });
      await this.queue.waitUntilReady();
      await this.migrateV2Rules();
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

  /** Move users from the v1 "daily research at 08:15" rule to the v2 schedule (once; edits are kept). */
  async migrateV2Rules() {
    const users: any[] = await this.db.rules.distinct('userId');
    for (const userId of users) {
      // Once per user: a rule the user deletes later must not come back on restart.
      if (await this.db.settings.exists({ userId, scheduleVersion: { $gte: 2 } })) continue;
      await this.db.rules.updateOne({ userId, task: 'daily_research', cron: '15 8 * * *' }, { $set: { task: 'full_scan', cron: '0 8 * * *', name: 'Full scan (08:00)' } });
      for (const r of V2_SCHEDULE_RULES) {
        if (r.task === 'full_scan' && (await this.db.rules.exists({ userId, task: { $in: ['full_scan', 'daily_research'] } }))) continue;
        await this.db.rules.updateOne({ userId, task: r.task }, { $setOnInsert: { userId, enabled: true, timezone: await this.db.timeZone(String(userId)), ...r } }, { upsert: true });
      }
      await this.db.settings.updateOne({ userId }, { $set: { scheduleVersion: 2 } }, { upsert: true });
    }
    // v3: goals, learning and certificates (3), the work week summary (4), the monthly pair (5), the saved researches (6). Also once per user.
    for (const [version, rules] of [[3, [GROWTH_RULE]], [4, [JOURNAL_RULE]], [5, MONTHLY_RULES], [6, RESEARCH_RULES]] as const) {
      for (const userId of users) {
        if (await this.db.settings.exists({ userId, scheduleVersion: { $gte: version } })) continue;
        for (const r of rules) await this.db.rules.updateOne({ userId, task: r.task }, { $setOnInsert: { userId, enabled: true, timezone: await this.db.timeZone(String(userId)), ...r } }, { upsert: true });
        await this.db.settings.updateOne({ userId }, { $set: { scheduleVersion: version } });
      }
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
    if (this.mail) clearInterval(this.mail);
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
    private readonly profile: ProfileService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
    private readonly journal: JournalService,
  ) {}

  private async scanRules(userId: string) {
    const rules: any[] = await this.db.rules.find({ userId, task: { $in: ['full_scan', 'daily_research', 'incremental_scan', 'email_digest'] } }).sort({ createdAt: 1 }).lean();
    const pick = (...t: string[]) => rules.find((r) => t.includes(r.task) && r.enabled) ?? rules.find((r) => t.includes(r.task)) ?? null;
    return { full: pick('full_scan', 'daily_research'), recheck: pick('incremental_scan'), digest: pick('email_digest') };
  }

  /** When your saved researches run by themselves, and what happened the last time: done, failed or missed. */
  async researchTimes(userId: string) {
    const [zone, rules, n]: [string, any[], number] = await Promise.all([this.db.timeZone(userId), this.db.rules.find({ userId, task: { $in: ['research_full', 'research_new'] } }).sort({ createdAt: 1 }).lean() as Promise<any[]>, this.db.savedSearches.countDocuments({ userId, 'research.scheduled': true })]);
    const one = async (task: string) => {
      const r = rules.find((x) => x.task === task);
      if (!r) return null;
      const last: any = await this.db.runs.findOne({ ruleId: r._id }).sort({ scheduledFor: -1 }).select('status scheduledFor finishedAt trigger error result').lean();
      const at = r.cron.match(/^(\d+) (\d+) \* \* \*$/);
      return {
        on: r.enabled, time: at ? `${at[2]!.padStart(2, '0')}:${at[1]!.padStart(2, '0')}` : null, nextRunAt: r.enabled && this.scheduler.enabled ? nextOccurrence(r.cron, r.timezone || zone) : null,
        last: last ? { status: last.status, scheduledFor: last.scheduledFor, finishedAt: last.finishedAt ?? null, trigger: last.trigger, error: last.error ?? null, skipped: last.result?.skipped ?? null } : null,
      };
    };
    return { timeZone: zone, automatic: this.scheduler.enabled, scheduled: n, full: await one('research_full'), fresh: await one('research_new') };
  }

  async saveResearchTimes(userId: string, b: z.infer<typeof researchTimes>) {
    const zone = await this.db.timeZone(userId);
    for (const [task, v, name] of [['research_full', b.full, 'Your researches'], ['research_new', b.fresh, 'Your researches, only new']] as const) {
      if (!v) continue;
      const [h, m] = v.time.split(':').map(Number);
      const rule = await this.db.rules.findOneAndUpdate({ userId, task }, { $set: { name: `${name} (${v.time})`, cron: `${m} ${h} * * *`, enabled: v.on }, $setOnInsert: { timezone: zone, params: {} } }, { new: true, upsert: true }).lean();
      await this.scheduler.syncRule(rule);
    }
    await this.audit.log({ userId, action: 'research.times', entity: 'automation_rule' });
    return this.researchTimes(userId);
  }

  /** Everything about the daily scan on one page: when it runs, what it looks for, what it leaves out and who is told. */
  async scan(userId: string) {
    const [{ full, recheck, digest }, p, s, mail, zone, prefs]: any[] = await Promise.all([this.scanRules(userId), this.profile.get(userId), this.db.settings.findOne({ userId }).select('scan digest notifications').lean(), this.email.status(userId), this.db.timeZone(userId), this.profile.locationPrefs(userId)]);
    const labels = tierLabels(prefs);
    const tiers: number[] = p.preferences?.locationTiers ?? DEFAULT_LOCATION_TIERS;
    const time = digest?.cron?.match(/^(\d+) (\d+) /);
    return {
      timeZone: zone,
      paused: !full?.enabled,
      nextRunAt: full?.enabled ? nextOccurrence(full.cron, full.timezone || zone) : null,
      /** Null: the rules were edited by hand and are shown under “All automations”. */
      schedule: full ? readScanCrons(full.cron, recheck && !recheck.params?.off && (recheck.enabled || !full.enabled) ? recheck.cron : null) : null,
      titles: p.preferences?.jobTitles ?? [],
      lanes: tiers.map((t) => ({ tier: t, label: labels[t as 1] ?? `Priority ${t}`, lane: laneOf({ locationTier: t }) })),
      minMatchScore: p.preferences?.minMatchScore ?? 60,
      rules: { ...NO_SCAN_RULES, ...s?.scan } as ScanRules,
      digest: { on: !!(digest?.enabled && s?.digest?.enabled), time: time ? `${time[2].padStart(2, '0')}:${time[1].padStart(2, '0')}` : '09:00', to: mail.connected ? mail.account?.email ?? null : null, gmailConnected: mail.connected, gmailConfigured: mail.oauthConfigured },
      alerts: { browser: alertOn(s?.notifications, 'high_match') && alertChannel(s?.notifications, 'high_match') === 'app_desktop', threshold: s?.notifications?.highMatchThreshold ?? 75 },
    };
  }

  async saveScan(userId: string, b: z.infer<typeof scanBody>) {
    const zone = await this.db.timeZone(userId);
    const { full, recheck, digest } = await this.scanRules(userId);
    const put = async (rule: any, task: string, name: string, set: Record<string, unknown>) => {
      const r = rule
        ? await this.db.rules.findOneAndUpdate({ _id: rule._id, userId }, { $set: set }, { new: true }).lean()
        : (await this.db.rules.create({ userId, task, name, enabled: true, cron: '0 8 * * *', timezone: zone, params: {}, ...set })).toObject();
      await this.scheduler.syncRule(r);
    };
    if (b.schedule) {
      const c = scanCrons(b.schedule);
      const on = b.paused === undefined ? full?.enabled !== false : !b.paused;
      const every = b.schedule.recheckEvery;
      await put(full, 'full_scan', 'Full scan', { cron: c.full, enabled: on, name: `Full scan (${b.schedule.time})` });
      if (c.recheck) await put(recheck, 'incremental_scan', 'Short scans', { cron: c.recheck, enabled: on, name: `Short scans (every ${every === 1 ? 'hour' : `${every} hours`} until ${String(recheckHours(b.schedule).at(-1)).padStart(2, '0')}:00)`, params: { ...recheck?.params, includeFreelance: true, from: b.schedule.time, until: '23:59', off: false } });
      else if (recheck) await put(recheck, 'incremental_scan', 'Short scans', { enabled: false, params: { ...recheck.params, off: true } });
    } else if (b.paused !== undefined) {
      if (full) await put(full, 'full_scan', 'Full scan', { enabled: !b.paused });
      if (recheck) await put(recheck, 'incremental_scan', 'Short scans', { enabled: !b.paused && !recheck.params?.off });
    }
    const prefs = { ...(b.titles ? { jobTitles: b.titles } : {}), ...(b.tiers ? { locationTiers: b.tiers } : {}), ...(b.minMatchScore !== undefined ? { minMatchScore: b.minMatchScore } : {}) };
    if (Object.keys(prefs).length) await this.profile.update(userId, { preferences: prefs } as never);
    if (b.rules) await this.db.settings.updateOne({ userId }, { $set: { scan: b.rules } }, { upsert: true });
    if (b.digest) {
      const mail = await this.email.status(userId);
      if (b.digest.on && !(mail.connected && mail.account?.email)) throw new BadRequestException({ message: 'Connect Gmail first. The daily email goes from your own account to your own address.', code: 'GMAIL_NOT_CONNECTED' });
      const [h, m] = b.digest.time.split(':').map(Number);
      if (b.digest.on || digest) await put(digest, 'email_digest', 'Daily email to yourself', { cron: `${m} ${h} * * *`, enabled: b.digest.on });
      await this.db.settings.updateOne({ userId }, { $set: { digest: b.digest.on ? { enabled: true, approvedAt: new Date(), to: mail.account!.email } : { enabled: false, approvedAt: null, to: null } } }, { upsert: true });
      await this.audit.log({ userId, action: b.digest.on ? 'digest.enabled' : 'digest.disabled', entity: 'settings' });
    }
    return this.scan(userId);
  }

  /** Start the full scan now, whatever its schedule says. */
  async runScan(userId: string) {
    const { full } = await this.scanRules(userId);
    const id = full?._id ?? (await this.db.rules.create({ userId, task: 'full_scan', name: 'Full scan (08:00)', cron: '0 8 * * *', timezone: await this.db.timeZone(userId), enabled: false, params: { includeFreelance: true } }))._id;
    return this.runNow(userId, String(id));
  }

  async list(userId: string) {
    const rules: any[] = await this.db.rules.find({ userId }).sort({ createdAt: 1 }).lean();
    const zone = await this.db.timeZone(userId);
    return rules.map((r) => ({ ...r, nextRunAt: r.enabled ? nextOccurrence(r.cron, r.timezone || zone) : null }));
  }

  /** The zone for days, clock times and schedules. Rules that ran on the old zone's clock follow, so 08:00 stays 08:00. */
  async setTimeZone(userId: string, timeZone: string) {
    const before = await this.db.timeZone(userId);
    await this.db.settings.updateOne({ userId }, { $set: { timeZone } }, { upsert: true });
    if (before === timeZone) return { timeZone, rulesMoved: 0 };
    const rules: any[] = await this.db.rules.find({ userId, timezone: { $in: [before, null] } }).lean();
    for (const r of rules) {
      const next: any = await this.db.rules.findOneAndUpdate({ _id: r._id }, { $set: { timezone: timeZone } }, { new: true }).lean();
      await this.scheduler.syncRule(next);
    }
    return { timeZone, rulesMoved: rules.length };
  }

  async timeZone(userId: string) {
    return { timeZone: await this.db.timeZone(userId), choices: timeZones() };
  }

  async create(userId: string, input: RuleInput) {
    const timezone = input.timezone ?? (await this.db.timeZone(userId));
    const err = validateCron(input.cron, timezone);
    if (err) throw new BadRequestException(err);
    const r = (await this.db.rules.create({ userId, ...input, timezone })).toObject();
    await this.scheduler.syncRule(r);
    return r;
  }

  async update(userId: string, id: string, input: Partial<RuleInput>) {
    const cur: any = await this.db.rules.findOne({ _id: id, userId }).lean();
    if (!cur) throw new NotFoundException('Rule not found');
    const cron = input.cron ?? cur.cron;
    const tz = input.timezone ?? cur.timezone ?? (await this.db.timeZone(userId));
    const err = validateCron(cron, tz);
    if (err) throw new BadRequestException(err);
    const r = await this.db.rules.findOneAndUpdate({ _id: id, userId }, { $set: input }, { new: true }).lean();
    await this.scheduler.syncRule(r);
    return r;
  }

  /** The weekly question about new achievements: when it comes, and what this week's journal already offers. */
  async capture(userId: string) {
    const [r, candidates, zone]: [any, Awaited<ReturnType<JournalService['candidates']>>, string] = await Promise.all([this.db.rules.findOne({ userId, task: 'journal_weekly' }).sort({ createdAt: 1 }).lean(), this.journal.candidates(userId), this.db.timeZone(userId)]);
    const m = r && /^(\d{1,2}) (\d{1,2}) \* \* (\d)$/.exec(r.cron);
    return {
      // On only when it also asks: the plain summary stays silent without a journal.
      enabled: !!r?.enabled && !!r.params?.ask,
      weekday: m ? Number(m[3]) % 7 : 5,
      time: m ? `${m[2].padStart(2, '0')}:${m[1].padStart(2, '0')}` : '17:05',
      nextAt: r?.enabled && r.params?.ask ? nextOccurrence(r.cron, r.timezone || zone) : null,
      candidates,
    };
  }

  async setCapture(userId: string, input: z.infer<typeof captureSchema>) {
    const [h, min] = input.time.split(':').map(Number);
    const cron = `${min} ${h} * * ${input.weekday}`;
    const cur: any = await this.db.rules.findOne({ userId, task: 'journal_weekly' }).sort({ createdAt: 1 }).lean();
    // Turning the question off leaves the summary for people who keep a journal as it was.
    if (cur) await this.update(userId, String(cur._id), input.enabled ? { enabled: true, cron, params: { ...(cur.params ?? {}), ask: true } } : { cron, params: { ...(cur.params ?? {}), ask: false } });
    else if (input.enabled) await this.create(userId, { name: 'Work week summary', enabled: true, cron, task: 'journal_weekly', params: { ask: true } } as RuleInput);
    return this.capture(userId);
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
    // Run here, so the person waits for it: say what went wrong instead of "server error".
    const res = await this.runner.execute(data).catch((e: Error) => { throw e instanceof HttpException ? e : new BadRequestException(e.message.slice(0, 500)); });
    return { queued: false, ...res };
  }

  async runs(userId: string, q: { page: number; limit: number; ruleId?: string }) {
    const f: Record<string, unknown> = { userId };
    if (q.ruleId) f.ruleId = q.ruleId;
    const [items, total] = await Promise.all([this.db.runs.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.db.runs.countDocuments(f)]);
    const rules: any[] = await this.db.rules.find({ userId }).select('name cron timezone enabled').lean();
    const by = new Map(rules.map((r) => [String(r._id), r]));
    const zone = await this.db.timeZone(userId);
    return paged((items as any[]).map((r) => {
      const rule = by.get(String(r.ruleId));
      return { ...r, ruleName: rule?.name ?? null, nextRunAt: rule?.enabled ? nextOccurrence(rule.cron, rule.timezone || zone) : null };
    }), total, q.page, q.limit);
  }
}

const runsQuery = paginationSchema.extend({ ruleId: z.string().regex(/^[a-f0-9]{24}$/).optional() });
const ruleUpdate = updateOf(automationRuleSchema);
const zoneBody = z.object({ timeZone: timeZoneSchema });
const atTime = z.object({ on: z.boolean(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }).strict();
const researchTimes = z.object({ full: atTime.optional(), fresh: atTime.optional() }).strict();
const scanBody = z.object({
  schedule: scanScheduleSchema.optional(),
  paused: z.boolean().optional(),
  titles: z.array(z.string().trim().min(2).max(120)).min(1, 'Keep at least one search phrase').max(30).optional(),
  /** The person's own order of places (location priorities 1 to 8). */
  tiers: z.array(z.number().int().min(1).max(8)).min(1, 'Keep at least one place').max(8).refine((t) => new Set(t).size === t.length, 'Each place once').optional(),
  minMatchScore: z.number().int().min(0).max(100).optional(),
  rules: scanRulesSchema.optional(),
  digest: z.object({ on: z.boolean(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('09:00') }).optional(),
});

@ApiTags('automation')
@Controller('automation')
export class AutomationController {
  constructor(
    private readonly svc: AutomationService,
    private readonly scheduler: AutomationScheduler,
  ) {}
  /** When your saved researches run by themselves. */
  @Get('research')
  researchTimes(@CurrentUser() u: AuthUser) {
    return this.svc.researchTimes(u.id);
  }
  @Put('research')
  saveResearchTimes(@CurrentUser() u: AuthUser, @Body(new ZodPipe(researchTimes)) b: z.infer<typeof researchTimes>) {
    return this.svc.saveResearchTimes(u.id, b);
  }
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
  @Get('capture')
  capture(@CurrentUser() u: AuthUser) {
    return this.svc.capture(u.id);
  }
  @Put('capture')
  setCapture(@CurrentUser() u: AuthUser, @Body(new ZodPipe(captureSchema)) b: z.infer<typeof captureSchema>) {
    return this.svc.setCapture(u.id, b);
  }
  @Get('runs')
  runs(@CurrentUser() u: AuthUser, @Query(new ZodPipe(runsQuery)) q: z.infer<typeof runsQuery>) {
    return this.svc.runs(u.id, q);
  }
  @Get('scan')
  scan(@CurrentUser() u: AuthUser) {
    return this.svc.scan(u.id);
  }
  @Put('scan')
  saveScan(@CurrentUser() u: AuthUser, @Body(new ZodPipe(scanBody)) b: z.infer<typeof scanBody>) {
    return this.svc.saveScan(u.id, b);
  }
  @Post('scan/run')
  runScan(@CurrentUser() u: AuthUser) {
    return this.svc.runScan(u.id);
  }
  @Get('status')
  status() {
    return this.scheduler.status();
  }
  @Get('time-zone')
  async timeZone(@CurrentUser() u: AuthUser) {
    return this.svc.timeZone(u.id);
  }
  @Put('time-zone')
  setTimeZone(@CurrentUser() u: AuthUser, @Body(new ZodPipe(zoneBody)) b: { timeZone: string }) {
    return this.svc.setTimeZone(u.id, b.timeZone);
  }
}

@Module({
  imports: [AiModule, ResearchModule, JobSourcesModule, JobsModule, MatchingModule, AnalyticsModule, NotificationsModule, GrowthModule, JournalModule, FreelanceModule, HomeModule, EmailModule, AlertsModule, ProfileModule, DataCareModule],
  providers: [AutomationRunner, AutomationScheduler, AutomationService],
  controllers: [AutomationController],
  exports: [AutomationRunner, AutomationScheduler],
})
export class AutomationModule {}
