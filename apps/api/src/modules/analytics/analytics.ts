import { Controller, Get, Injectable, Module, Query, Res, StreamableFile } from '@nestjs/common';
import { renderDocPdf } from '@careeros/document-engine';
import { ADAPTER_MAP } from '@careeros/integrations';
import { ApiTags } from '@nestjs/swagger';
import { RESTING_STATUSES, APPLICATION_STATUSES, APPLY_METHOD_LABELS, DEFAULT_JOB_TITLES, LANES, MIN_SAMPLE, byWeek, calendarDay, compareGroups, dayIn, laneOf, median, monthBefore, outcomeOf, platformLabel, rateOf, shiftDay, tierLabels, versus, zonedTime, type ApplicationOutcome } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, oid, TokenScope } from '../../common/common';
import { DbService } from '../../database/database.module';
import { EvidenceModule } from '../evidence/evidence';
import { CommunicationsModule } from '../communications/communications';
import { FreelanceModule } from '../freelance/freelance';
import { GrowthModule } from '../growth/growth';
import { JournalModule } from '../journal/journal';
import { MatchingModule, MatchingService } from '../matching/matching';
import { PortfolioModule } from '../portfolio/portfolio';
import { ProfileModule, ProfileService } from '../profile/profile';
import { SkillIntelligenceModule, SkillIntelligenceService } from '../skills/skills';
import { CareerInsightsService, proposalAnswered } from './career';
import { CareerReportService } from './career-report';
import type { Response } from 'express';

/** Match-score bands, the same as the recommendation bands. */
/** From here a listing counts as a strong match. The same as the default for alerts. */
const STRONG = 75;
const OPEN = { hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } };
const BANDS: Array<[number, string]> = [[80, '80–100'], [65, '65–79'], [50, '50–64'], [0, 'Below 50']];

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly db: DbService,
    private readonly matching: MatchingService,
    private readonly profile: ProfileService,
    private readonly skills: SkillIntelligenceService,
    private readonly career: CareerInsightsService,
  ) {}

  /** Strong matches among listings that are still open. */
  private async strongMatches(userId: string) {
    const good: any[] = await this.db.matches.find({ userId, score: { $gte: STRONG } }).select('jobId').lean();
    return this.db.jobs.countDocuments({ userId, ...OPEN, _id: { $in: good.map((m) => m.jobId) } });
  }

  /** Answers, interviews and offers for the applications sent since a date. */
  private async rates(userId: string, since: Date) {
    const apps: any[] = await this.db.applications.find({ userId, deletedAt: null, appliedAt: { $gte: since } }).select('status appliedAt activity outcome').lean();
    const o = apps.map(outcomeOf);
    const k = (key: keyof ApplicationOutcome) => o.filter((x) => x[key]).length;
    return { applied: apps.length, waiting: k('waiting'), response: rateOf(k('responded'), apps.length), interview: rateOf(k('interviewed'), apps.length), offer: rateOf(k('offer'), apps.length) };
  }

  /** Dashboard summary: every number is a direct count from the database. */
  async dashboard(userId: string) {
    const uid = oid(userId);
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 86400_000);
    const weekAhead = new Date(now.getTime() + 7 * 86400_000);
    const [jobsTotal, jobsNew24h, highMatches, apps, followUps, interviews, recruitersDue, lastSearch, completeness, unread, topMatches, freelance, areas, year, me] = await Promise.all([
      this.db.jobs.countDocuments({ userId, ...OPEN }),
      this.db.jobs.countDocuments({ userId, createdAt: { $gte: dayAgo } }),
      this.strongMatches(userId),
      this.db.applications.aggregate([{ $match: { userId: uid, deletedAt: null } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      this.db.applications.find({ userId, deletedAt: null, followUpAt: { $lte: new Date(now.getTime() + 86400_000) }, status: { $in: ['applied', 'assessment', 'interview'] } }).select('title company followUpAt').sort({ followUpAt: 1 }).limit(10).lean(),
      this.db.interviews.find({ userId, scheduledAt: { $gte: now, $lte: weekAhead } }).sort({ scheduledAt: 1 }).limit(10).lean(),
      this.db.recruiters.countDocuments({ userId, deletedAt: null, nextFollowUpAt: { $lte: now }, status: { $nin: RESTING_STATUSES } }),
      this.db.searches.findOne({ userId }).sort({ createdAt: -1 }).lean(),
      this.profile.completeness(userId),
      this.db.notifications.countDocuments({ userId, readAt: null }),
      this.matching.list(userId, { page: 1, limit: 8, minScore: 0 }),
      this.db.jobs.countDocuments({ userId, kind: 'freelance', ...OPEN }),
      this.career.areas(userId),
      this.rates(userId, new Date(+now - 365 * 86400_000)),
      this.profile.get(userId),
    ]);
    const byStatus = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0]));
    for (const r of apps as any[]) byStatus[r._id] = r.n;
    const prefs = (me as any).preferences;
    // Nobody chose these yet: a new account starts with a set of roles and places that may not fit the person at all.
    const startingPreferences = !prefs?.locations && (prefs?.jobTitles ?? []).join('|') === DEFAULT_JOB_TITLES.join('|');
    return { startingPreferences, jobsTotal, jobsNew24h, highMatches, freelance, applicationsByStatus: byStatus, followUps, interviews, recruitersDue, lastSearch, profileCompleteness: completeness.percent, unverifiedItems: completeness.unverifiedCount, unreadNotifications: unread, topMatches: topMatches.items, areas, year };
  }

  async overview(userId: string, days: number) {
    const uid = oid(userId);
    const tz = await this.db.timeZone(userId);
    const today = dayIn(tz);
    const from = shiftDay(today, -(days - 1));
    const since = zonedTime(from, '00:00', tz);
    const [apps, found, scoreDist, gaps, outreach, ai, roles, prefs] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, appliedAt: { $gte: since } }).select('status source jobId appliedAt activity outcome resumeVersionId confirmation.method').lean() as Promise<any[]>,
      this.db.jobs.aggregate([
        { $match: { userId: uid, createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } }, n: { $sum: 1 } } },
      ]),
      this.matching.distribution(userId),
      this.matching.skillGaps(userId),
      this.db.outreach.aggregate([{ $match: { userId: uid, createdAt: { $gte: since } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      this.db.aiUsage.aggregate([{ $match: { userId: uid, createdAt: { $gte: since } } }, { $group: { _id: '$providerId', calls: { $sum: 1 }, cost: { $sum: '$costUsd' }, failures: { $sum: { $cond: ['$ok', 0, 1] } } } }]),
      this.skills.matchesByRole(userId, STRONG),
      this.profile.locationPrefs(userId),
    ]);
    const perDay = new Map((found as any[]).map((r) => [r._id as string, r.n as number]));
    const jobIds = apps.map((a) => a.jobId).filter(Boolean);
    const [snapshots, matches, resumes, places]: any[][] = await Promise.all([
      this.db.appVersions.find({ userId, applicationId: { $in: apps.map((a) => a._id) } }).select('applicationId version match.score').sort({ version: 1 }).lean(),
      this.db.matches.find({ userId, jobId: { $in: jobIds } }).select('jobId score').lean(),
      this.db.resumes.find({ userId, _id: { $in: apps.map((a) => a.resumeVersionId).filter(Boolean) } }).select('name jobId tailoring.job.id').lean(),
      this.db.jobs.find({ userId, _id: { $in: jobIds } }).select('locationTier kind origin').lean(),
    ]);
    // The score as it was when you applied, or today's when no snapshot was kept.
    const now = new Map(matches.map((m) => [String(m.jobId), m.score as number]));
    const then = new Map<string, number>();
    for (const v of snapshots) if (v.match?.score != null && !then.has(String(v.applicationId))) then.set(String(v.applicationId), v.match.score);
    const labels = tierLabels(prefs);
    const place = new Map(places.map((j) => [String(j._id), labels[(j.locationTier ?? 0) as keyof typeof labels]]));
    const laneBy = new Map(places.map((j) => [String(j._id), laneOf(j)]));
    const names = new Map(resumes.map((r) => [String(r._id), r.name as string]));
    const rows = apps.map((a) => ({ a, o: outcomeOf(a), score: then.get(String(a._id)) ?? now.get(String(a.jobId)) ?? null }));
    const count = (xs: typeof rows, k: keyof ApplicationOutcome) => xs.filter((x) => x.o[k]).length;
    const group = (key: (x: (typeof rows)[number]) => string | null) => {
      const by = new Map<string, typeof rows>();
      for (const x of rows) {
        const k = key(x);
        if (k) by.set(k, [...(by.get(k) ?? []), x]);
      }
      return [...by].map(([name, xs]) => ({ name, applied: xs.length, responded: count(xs, 'responded'), interviews: count(xs, 'interviewed'), response: rateOf(count(xs, 'responded'), xs.length) })).sort((x, y) => y.applied - x.applied);
    };
    const withVerdict = (groups: ReturnType<typeof group>) => ({ groups, verdict: compareGroups(groups.map((g) => ({ name: g.name, rate: g.response }))) });
    const applied = rows.length;
    const waits = rows.map((r) => r.o.daysToResponse).filter((d): d is number => d != null);
    const scoreGroups = group((x) => (x.score == null ? null : BANDS.find(([min]) => x.score! >= min)![1]));
    scoreGroups.sort((x, y) => BANDS.findIndex((b) => b[1] === x.name) - BANDS.findIndex((b) => b[1] === y.name));
    const origin = new Map(places.map((j) => [String(j._id), j.origin === 'post' ? 'post' : 'listing']));
    const [before, others, posts] = await Promise.all([this.found(userId, since), this.otherChannels(userId, since), this.posts(userId, since)]);
    const method = (a: any) => APPLY_METHOD_LABELS[a.confirmation?.method as 'email'] ?? 'Way not written down';
    const byChannel = group((x) => method(x.a)).map((g) => ({ name: g.name, what: 'applications', sent: g.applied, replied: g.responded, rate: g.response }));
    const channels = [...byChannel, ...others].filter((c) => c.sent).sort((x, y) => y.sent - x.sent);
    const lanes = new Map<string, number>();
    for (const x of rows) if (x.o.interviewed) lanes.set(laneBy.get(String(x.a.jobId)) ?? 'other', (lanes.get(laneBy.get(String(x.a.jobId)) ?? 'other') ?? 0) + 1);
    return {
      periodDays: days,
      minSample: MIN_SAMPLE,
      /** Found, kept, sent, answered. The first two count listings found in this period, the others applications sent in it. */
      pipeline: { threshold: before.threshold, matched: before.matched, saved: before.saved, applied, replied: count(rows, 'responded'), interview: count(rows, 'interviewed'), offer: count(rows, 'offer') },
      channels: { rows: channels, tip: compareGroups(channels.map((c) => ({ name: c.name, rate: c.rate })), 'answers') },
      matchesBySource: before.sources,
      /** Hiring posts: what came in, and how applications to them did beside formal jobs. */
      posts: {
        ...posts,
        applications: (['post', 'listing'] as const).map((k) => { const xs = rows.filter((x) => origin.get(String(x.a.jobId)) === k); return { origin: k, applied: xs.length, responded: count(xs, 'responded'), interviewed: count(xs, 'interviewed'), response: rateOf(count(xs, 'responded'), xs.length) }; }),
      },
      interviewsByLane: Object.fromEntries([...LANES, 'other'].map((l) => [l, lanes.get(l) ?? 0])),
      funnel: { applied, responded: count(rows, 'responded'), interviewed: count(rows, 'interviewed'), offers: count(rows, 'offer'), rejected: count(rows, 'rejected'), waiting: count(rows, 'waiting') },
      rates: { responseRate: rateOf(count(rows, 'responded'), applied), interviewRate: rateOf(count(rows, 'interviewed'), applied), offerRate: rateOf(count(rows, 'offer'), applied) },
      daysToResponse: { median: median(waits), n: waits.length },
      applicationsPerWeek: byWeek(apps.map((a) => ({ day: calendarDay(a.appliedAt, tz) })), from, today),
      bySource: withVerdict(group((x) => ADAPTER_MAP.get(x.a.source)?.info.label ?? x.a.source ?? 'Added by you')),
      byScore: withVerdict(scoreGroups),
      byResume: withVerdict(group((x) => (x.a.resumeVersionId ? (names.get(String(x.a.resumeVersionId)) ?? 'Deleted resume') : null))),
      byResumeKind: withVerdict(group((x) => { const r = resumes.find((y) => String(y._id) === String(x.a.resumeVersionId)); return r ? (x.a.jobId && [r.jobId, r.tailoring?.job?.id].some((j) => j && String(j) === String(x.a.jobId)) ? 'Made for the job' : 'General resume') : null; })),
      byLocation: withVerdict(group((x) => (x.a.jobId ? (place.get(String(x.a.jobId)) ?? null) : null))),
      byRole: { minScore: STRONG, roles },
      jobsFound: days <= 31 ? { unit: 'day', points: Array.from({ length: days }, (_, i) => shiftDay(from, i)).map((d) => ({ key: d, label: new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), value: perDay.get(d) ?? 0 })) } : { unit: 'week', points: byWeek([...perDay].map(([day, value]) => ({ day, value })), from, today) },
      /** What the numbers above cannot show. */
      quality: [
        [apps.filter((a) => !a.jobId).length, 'not linked to a saved job, so they are missing under location'],
        [apps.filter((a) => !a.resumeVersionId).length, 'without a named resume'],
        [rows.filter((r) => r.o.responded && r.o.daysToResponse == null).length, 'answered without a recorded date'],
        [rows.filter((r) => r.score != null && !then.has(String(r.a._id))).length, 'shown with today’s match score, because the score on the day you applied was not kept'],
      ].filter(([n]) => n).map(([n, text]) => ({ n, text })),
      matchScoreDistribution: scoreDist,
      topSkillGaps: gaps,
      outreach: Object.fromEntries((outreach as any[]).map((r) => [r._id, r.n])),
      aiUsage: ai,
      note: applied < MIN_SAMPLE ? `Fewer than ${MIN_SAMPLE} applications in this period: too few for percentages to mean anything, so only counts are shown.` : null,
    };
  }

  /** Listings found since a date that reached the person's own threshold, by where they came from. */
  private async found(userId: string, since: Date) {
    const threshold = await this.db.matchThreshold(userId);
    const uid = oid(userId);
    const [matches, saved] = await Promise.all([
      this.db.jobs.aggregate([
        { $match: { userId: uid, createdAt: { $gte: since } } },
        { $lookup: { from: 'job_matches', localField: '_id', foreignField: 'jobId', as: 'm', pipeline: [{ $match: { userId: uid, score: { $gte: threshold } } }, { $project: { _id: 1 } }] } },
        { $match: { 'm.0': { $exists: true } } },
        { $group: { _id: '$source', n: { $sum: 1 } } },
        { $sort: { n: -1, _id: 1 } },
      ]) as Promise<any[]>,
      this.db.jobs.countDocuments({ userId, createdAt: { $gte: since }, saved: true }),
    ]);
    const by = new Map<string, number>();
    for (const r of matches) {
      const name = ADAPTER_MAP.get(r._id)?.info.label ?? (r._id && r._id !== 'manual' ? String(r._id) : 'Added by you');
      by.set(name, (by.get(name) ?? 0) + r.n);
    }
    return { threshold, saved, matched: matches.reduce((n, r) => n + r.n, 0), sources: [...by].map(([name, n]) => ({ name, n })) };
  }

  /** Posts that came in since a date, by platform. A post read twice is counted once. */
  private async posts(userId: string, since: Date) {
    const n = (cond: object) => ({ $sum: { $cond: [cond, 1, 0] } });
    const by: any[] = await this.db.records.aggregate([
      // Job boards keep a record per listing too; only what was read as a post counts here.
      { $match: { userId: oid(userId), capturedAt: { $gte: since }, reading: { $ne: null } } },
      { $group: { _id: '$platform', came: { $sum: 1 }, listed: n({ $eq: ['$state', 'listed'] }), waiting: n({ $eq: ['$state', 'check'] }), others: n({ $in: ['$state', ['filed', 'dismissed']] }) } },
      { $sort: { came: -1, _id: 1 } },
    ]);
    const sum = (k: 'came' | 'listed' | 'waiting' | 'others') => by.reduce((t, r) => t + r[k], 0);
    return { came: sum('came'), listed: sum('listed'), waiting: sum('waiting'), others: sum('others'), platforms: by.map(({ _id, ...r }) => ({ name: platformLabel(_id) ?? 'Pasted text', ...r })) };
  }

  /** What went out that was not an application: proposals to clients, and messages to people. */
  private async otherChannels(userId: string, since: Date) {
    const [proposals, messages]: any[][] = await Promise.all([
      this.db.freelance.find({ userId, sentAt: { $gte: since } }).select('jobId status sentAt history').lean(),
      this.db.outreach.find({ userId, sentAt: { $gte: since }, status: { $in: ['sent', 'replied'] }, applicationId: null }).select('channel status jobId').lean(),
    ]);
    const leads = new Set(proposals.map((p) => String(p.jobId)).filter((x) => x !== 'undefined'));
    const plain = messages.filter((m) => !m.jobId || !leads.has(String(m.jobId)));
    const chat = plain.filter((m) => m.channel === 'whatsapp');
    const linkedin = plain.filter((m) => m.channel !== 'whatsapp' && m.channel !== 'email');
    const row = (name: string, what: string, sent: number, replied: number) => ({ name, what, sent, replied, rate: rateOf(replied, sent) });
    const mails = plain.filter((m) => m.channel === 'email');
    const answered = (xs: any[]) => xs.filter((m) => m.status === 'replied').length;
    return [
      row('Freelance proposals', 'proposals', proposals.length, proposals.filter(proposalAnswered).length),
      row('Emails to contacts', 'emails', mails.length, answered(mails)),
      row('LinkedIn messages', 'messages', linkedin.length, answered(linkedin)),
      row('WhatsApp messages', 'messages', chat.length, answered(chat)),
    ];
  }

  /** The numbers of a day, a week, or the last complete month. Stored by the automation worker, or shown live. */
  async report(userId: string, type: ReportType) {
    const uid = oid(userId);
    const now = new Date();
    const tz = await this.db.timeZone(userId);
    const month = type === 'monthly' ? monthBefore(dayIn(tz, now)) : null;
    const end = month ? zonedTime(month.until, '00:00', tz) : now;
    const start = month ? zonedTime(month.from, '00:00', tz) : new Date(+now - (type === 'daily' ? 1 : 7) * 86400_000);
    const at = { $gte: start, $lt: end };
    const [newJobs, topNew, applied, interviews, followUps, gaps, failures] = await Promise.all([
      this.db.jobs.countDocuments({ userId, createdAt: at }),
      this.db.matches.aggregate([
        { $match: { userId: uid, createdAt: at, score: { $ne: null } } },
        { $sort: { score: -1, _id: -1 } },
        { $limit: 10 },
        { $lookup: { from: 'jobs', localField: 'jobId', foreignField: '_id', as: 'job' } },
        { $unwind: '$job' },
        { $project: { score: 1, 'job._id': 1, 'job.title': 1, 'job.company': 1, 'job.location': 1, 'job.locationTier': 1, 'job.kind': 1 } },
      ]),
      this.db.applications.countDocuments({ userId, deletedAt: null, appliedAt: at }),
      this.db.interviews.countDocuments({ userId, outcome: { $ne: 'cancelled' }, scheduledAt: { $gte: now, $lte: new Date(+now + 7 * 86400_000) } }),
      this.db.applications.countDocuments({ userId, deletedAt: null, followUpAt: { $lte: now }, status: { $in: ['applied', 'assessment', 'interview'] } }),
      this.matching.skillGaps(userId),
      this.db.searches.aggregate([{ $match: { userId: uid, createdAt: at } }, { $unwind: '$perSource' }, { $match: { 'perSource.error': { $type: 'string' } } }, { $group: { _id: '$perSource.source', n: { $sum: 1 } } }]),
    ]);
    const base = { type, periodStart: start, periodEnd: end, newJobs, topNew, applied, upcomingInterviews: interviews, followUpsDue: followUps, topSkillGaps: gaps.slice(0, 8), sourceFailures: (failures as any[]).map((f) => ({ ...f, label: ADAPTER_MAP.get(f._id)?.info.label ?? (String(f._id).startsWith('custom:') ? `Custom source (${String(f._id).slice(7)})` : f._id) })) };
    if (type === 'daily') return base;
    if (!month) {
      const until = shiftDay(dayIn(tz, now), 1);
      return { ...base, activity: await this.career.activity(userId, shiftDay(until, -7), until) };
    }
    const prior = monthBefore(month.from);
    const [activity, before, sent] = await Promise.all([this.career.activity(userId, month.from, month.until), this.career.activity(userId, prior.from, prior.until), this.sentIn(userId, at)]);
    const compare = Object.fromEntries((['jobs', 'applied', 'interviews', 'contacts', 'skillsConfirmed', 'achievements', 'learningMinutes', 'learningFinished', 'goalsAchieved', 'proposals'] as const).map((k) => [k, versus(activity[k], before[k], prior.label.split(' ')[0])]));
    return { ...base, label: month.label, activity, compare, funnel: sent };
  }

  /** What has become of the applications sent in a period, as known today. */
  private async sentIn(userId: string, at: { $gte: Date; $lt: Date }) {
    const o = ((await this.db.applications.find({ userId, deletedAt: null, appliedAt: at }).select('status appliedAt activity outcome').lean()) as any[]).map(outcomeOf);
    const k = (key: keyof ApplicationOutcome) => o.filter((x) => x[key]).length;
    return { applied: o.length, responded: k('responded'), interviewed: k('interviewed'), offers: k('offer'), rejected: k('rejected'), waiting: k('waiting') };
  }

  reports(userId: string) {
    return this.db.reports.find({ userId }).sort({ periodStart: -1 }).limit(30).lean();
  }
}

const previewQ = z.object({ type: z.enum(['daily', 'weekly', 'monthly']).default('daily') });
type ReportType = z.infer<typeof previewQ>['type'];

/** The journal and client money stay out of what an access token gets. */
function forToken(r: any) {
  if (!r?.activity) return r;
  const { private: _p, ...activity } = r.activity;
  return { ...r, activity };
}
const careerQ = z.object({ type: z.enum(['weekly', 'monthly']).default('monthly'), period: z.string().max(10).optional() });
const q = z.object({ days: z.coerce.number().int().min(7).max(365).default(30) });

@ApiTags('analytics')
@Controller()
export class AnalyticsController {
  constructor(
    private readonly svc: AnalyticsService,
    private readonly career: CareerInsightsService,
    private readonly careerReport: CareerReportService,
  ) {}
  @Get('dashboard')
  dashboard(@CurrentUser() u: AuthUser) {
    return this.svc.dashboard(u.id);
  }
  /** Today's list. Work journal actions, invoices and client milestones only for the signed-in person. */
  @TokenScope('read')
  @Get('dashboard/briefing')
  briefing(@CurrentUser() u: AuthUser) {
    return this.career.briefing(u.id, { private: u.via !== 'token' });
  }
  @Get('analytics')
  overview(@CurrentUser() u: AuthUser, @Query(new ZodPipe(q)) query: z.infer<typeof q>) {
    return this.svc.overview(u.id, query.days);
  }
  @Get('analytics/growth')
  growth(@CurrentUser() u: AuthUser, @Query(new ZodPipe(q)) query: z.infer<typeof q>) {
    return this.career.growth(u.id, query.days);
  }
  @Get('analytics/freelance')
  business(@CurrentUser() u: AuthUser, @Query(new ZodPipe(q)) query: z.infer<typeof q>) {
    return this.career.business(u.id, query.days);
  }
  /** One week or month in all areas of the career, with the period before it. */
  @Get('reports/career')
  forPeriod(@CurrentUser() u: AuthUser, @Query(new ZodPipe(careerQ)) query: z.infer<typeof careerQ>) {
    return this.careerReport.report(u.id, query.type, query.period);
  }
  @Get('reports/career/export')
  async exportReport(@CurrentUser() u: AuthUser, @Query(new ZodPipe(careerQ)) query: z.infer<typeof careerQ>, @Res({ passthrough: true }) res: Response) {
    const r = await this.careerReport.report(u.id, query.type, query.period);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="career-report-${r.period.key}.pdf"` });
    return new StreamableFile(await renderDocPdf(this.careerReport.document(r)));
  }
  @TokenScope('read')
  @Get('reports/preview')
  async preview(@CurrentUser() u: AuthUser, @Query(new ZodPipe(previewQ)) query: z.infer<typeof previewQ>) {
    const r = await this.svc.report(u.id, query.type);
    return u.via === 'token' ? forToken(r) : r;
  }
  @TokenScope('read')
  @Get('reports')
  async reports(@CurrentUser() u: AuthUser) {
    const xs: any[] = await this.svc.reports(u.id);
    return u.via === 'token' ? xs.map((r) => ({ ...r, data: forToken(r.data) })) : xs;
  }
}

@Module({
  imports: [MatchingModule, ProfileModule, EvidenceModule, SkillIntelligenceModule, GrowthModule, JournalModule, FreelanceModule, PortfolioModule, CommunicationsModule],
  providers: [AnalyticsService, CareerInsightsService, CareerReportService],
  controllers: [AnalyticsController],
  exports: [AnalyticsService, CareerInsightsService],
})
export class AnalyticsModule {}
