import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ADAPTER_MAP } from '@careeros/integrations';
import { ApiTags } from '@nestjs/swagger';
import { APPLICATION_STATUSES, MIN_SAMPLE, compareGroups, median, outcomeOf, rateOf, type ApplicationOutcome } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, oid, TokenScope } from '../../common/common';
import { config } from '../../config';
import { DbService } from '../../database/database.module';
import { MatchingModule, MatchingService } from '../matching/matching';
import { ProfileModule, ProfileService } from '../profile/profile';

/** Match-score bands, the same as the recommendation bands. */
const BANDS: Array<[number, string]> = [[80, '80–100'], [65, '65–79'], [50, '50–64'], [0, 'Below 50']];

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly db: DbService,
    private readonly matching: MatchingService,
    private readonly profile: ProfileService,
  ) {}

  /** Dashboard summary: every number is a direct count from the database. */
  async dashboard(userId: string) {
    const uid = oid(userId);
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 86400_000);
    const weekAhead = new Date(now.getTime() + 7 * 86400_000);
    const [jobsTotal, jobsNew24h, highMatches, apps, followUps, interviews, recruitersDue, lastSearch, completeness, unread, topMatches, freelance] = await Promise.all([
      this.db.jobs.countDocuments({ userId, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } }),
      this.db.jobs.countDocuments({ userId, createdAt: { $gte: dayAgo } }),
      this.db.matches.countDocuments({ userId, score: { $gte: 75 } }),
      this.db.applications.aggregate([{ $match: { userId: uid, deletedAt: null } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      this.db.applications.find({ userId, deletedAt: null, followUpAt: { $lte: new Date(now.getTime() + 86400_000) }, status: { $in: ['applied', 'assessment', 'interview'] } }).select('title company followUpAt').sort({ followUpAt: 1 }).limit(10).lean(),
      this.db.interviews.find({ userId, scheduledAt: { $gte: now, $lte: weekAhead } }).sort({ scheduledAt: 1 }).limit(10).lean(),
      this.db.recruiters.countDocuments({ userId, deletedAt: null, nextFollowUpAt: { $lte: now }, status: { $nin: ['do_not_contact', 'cold'] } }),
      this.db.searches.findOne({ userId }).sort({ createdAt: -1 }).lean(),
      this.profile.completeness(userId),
      this.db.notifications.countDocuments({ userId, readAt: null }),
      this.matching.list(userId, { page: 1, limit: 8, minScore: 0 }),
      this.db.jobs.countDocuments({ userId, kind: 'freelance', hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } }),
    ]);
    const byStatus = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0]));
    for (const r of apps as any[]) byStatus[r._id] = r.n;
    return { jobsTotal, jobsNew24h, highMatches, freelance, applicationsByStatus: byStatus, followUps, interviews, recruitersDue, lastSearch, profileCompleteness: completeness.percent, unverifiedItems: completeness.unverifiedCount, unreadNotifications: unread, topMatches: topMatches.items };
  }

  async overview(userId: string, days: number) {
    const uid = oid(userId);
    const since = new Date(Date.now() - days * 86400_000);
    const tz = config().TZ_DEFAULT;
    const [apps, perWeek, jobsPerDay, scoreDist, gaps, outreach, ai] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, appliedAt: { $gte: since } }).select('status source jobId appliedAt activity outcome resumeVersionId').lean() as Promise<any[]>,
      this.db.applications.aggregate([
        { $match: { userId: uid, deletedAt: null, appliedAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%G-W%V', date: '$appliedAt', timezone: tz } }, n: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      this.db.jobs.aggregate([
        { $match: { userId: uid, createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tz } }, n: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      this.matching.distribution(userId),
      this.matching.skillGaps(userId),
      this.db.outreach.aggregate([{ $match: { userId: uid, createdAt: { $gte: since } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      this.db.aiUsage.aggregate([{ $match: { userId: uid, createdAt: { $gte: since } } }, { $group: { _id: '$providerId', calls: { $sum: 1 }, cost: { $sum: '$costUsd' }, failures: { $sum: { $cond: ['$ok', 0, 1] } } } }]),
    ]);
    const [snapshots, matches, resumes]: any[][] = await Promise.all([
      this.db.appVersions.find({ userId, applicationId: { $in: apps.map((a) => a._id) } }).select('applicationId version match.score').sort({ version: 1 }).lean(),
      this.db.matches.find({ userId, jobId: { $in: apps.map((a) => a.jobId).filter(Boolean) } }).select('jobId score').lean(),
      this.db.resumes.find({ userId, _id: { $in: apps.map((a) => a.resumeVersionId).filter(Boolean) } }).select('name').lean(),
    ]);
    // The score as it was when you applied, or today's when no snapshot was kept.
    const now = new Map(matches.map((m) => [String(m.jobId), m.score as number]));
    const then = new Map<string, number>();
    for (const v of snapshots) if (v.match?.score != null && !then.has(String(v.applicationId))) then.set(String(v.applicationId), v.match.score);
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
    return {
      periodDays: days,
      minSample: MIN_SAMPLE,
      funnel: { applied, responded: count(rows, 'responded'), interviewed: count(rows, 'interviewed'), offers: count(rows, 'offer'), rejected: count(rows, 'rejected'), waiting: count(rows, 'waiting') },
      rates: { responseRate: rateOf(count(rows, 'responded'), applied), interviewRate: rateOf(count(rows, 'interviewed'), applied), offerRate: rateOf(count(rows, 'offer'), applied) },
      daysToResponse: { median: median(waits), n: waits.length },
      applicationsPerWeek: (perWeek as any[]).map((r) => ({ week: r._id, count: r.n })),
      bySource: withVerdict(group((x) => ADAPTER_MAP.get(x.a.source)?.info.label ?? x.a.source ?? 'Added by you')),
      byScore: withVerdict(scoreGroups),
      byResume: withVerdict(group((x) => (x.a.resumeVersionId ? (names.get(String(x.a.resumeVersionId)) ?? 'Deleted resume') : null))),
      jobsDiscoveredPerDay: (jobsPerDay as any[]).map((r) => ({ date: r._id, count: r.n })),
      matchScoreDistribution: scoreDist,
      topSkillGaps: gaps,
      outreach: Object.fromEntries((outreach as any[]).map((r) => [r._id, r.n])),
      aiUsage: ai,
      note: applied < MIN_SAMPLE ? `Fewer than ${MIN_SAMPLE} applications in this period: too few for percentages to mean anything, so only counts are shown.` : null,
    };
  }

  /** Data for daily / weekly reports (stored by the automation worker). */
  async report(userId: string, type: 'daily' | 'weekly') {
    const end = new Date();
    const start = new Date(end.getTime() - (type === 'daily' ? 1 : 7) * 86400_000);
    const uid = oid(userId);
    const [newJobs, topNew, applied, interviews, followUps, gaps, failures] = await Promise.all([
      this.db.jobs.countDocuments({ userId, createdAt: { $gte: start } }),
      this.db.matches.aggregate([
        { $match: { userId: uid, createdAt: { $gte: start } } },
        { $sort: { score: -1 } },
        { $limit: 10 },
        { $lookup: { from: 'jobs', localField: 'jobId', foreignField: '_id', as: 'job' } },
        { $unwind: '$job' },
        { $project: { score: 1, 'job._id': 1, 'job.title': 1, 'job.company': 1, 'job.location': 1, 'job.locationTier': 1, 'job.kind': 1 } },
      ]),
      this.db.applications.countDocuments({ userId, appliedAt: { $gte: start } }),
      this.db.interviews.countDocuments({ userId, scheduledAt: { $gte: end, $lte: new Date(end.getTime() + 7 * 86400_000) } }),
      this.db.applications.countDocuments({ userId, deletedAt: null, followUpAt: { $lte: end }, status: { $in: ['applied', 'assessment', 'interview'] } }),
      this.matching.skillGaps(userId),
      this.db.searches.aggregate([{ $match: { userId: uid, createdAt: { $gte: start } } }, { $unwind: '$perSource' }, { $match: { 'perSource.error': { $type: 'string' } } }, { $group: { _id: '$perSource.source', n: { $sum: 1 } } }]),
    ]);
    return { type, periodStart: start, periodEnd: end, newJobs, topNew, applied, upcomingInterviews: interviews, followUpsDue: followUps, topSkillGaps: gaps.slice(0, 8), sourceFailures: (failures as any[]).map((f) => ({ ...f, label: ADAPTER_MAP.get(f._id)?.info.label ?? (String(f._id).startsWith('custom:') ? `Custom source (${String(f._id).slice(7)})` : f._id) })) };
  }

  reports(userId: string) {
    return this.db.reports.find({ userId }).sort({ periodStart: -1 }).limit(30).lean();
  }
}

const previewQ = z.object({ type: z.enum(['daily', 'weekly']).default('daily') });
const q = z.object({ days: z.coerce.number().int().min(7).max(365).default(30) });

@ApiTags('analytics')
@Controller()
export class AnalyticsController {
  constructor(private readonly svc: AnalyticsService) {}
  @Get('dashboard')
  dashboard(@CurrentUser() u: AuthUser) {
    return this.svc.dashboard(u.id);
  }
  @Get('analytics')
  overview(@CurrentUser() u: AuthUser, @Query(new ZodPipe(q)) query: z.infer<typeof q>) {
    return this.svc.overview(u.id, query.days);
  }
  @TokenScope('read')
  @Get('reports/preview')
  preview(@CurrentUser() u: AuthUser, @Query(new ZodPipe(previewQ)) query: z.infer<typeof previewQ>) {
    return this.svc.report(u.id, query.type);
  }
  @TokenScope('read')
  @Get('reports')
  reports(@CurrentUser() u: AuthUser) {
    return this.svc.reports(u.id);
  }
}

@Module({ imports: [MatchingModule, ProfileModule], providers: [AnalyticsService], controllers: [AnalyticsController], exports: [AnalyticsService] })
export class AnalyticsModule {}
