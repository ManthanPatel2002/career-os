import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ADAPTER_MAP } from '@careeros/integrations';
import { ApiTags } from '@nestjs/swagger';
import { APPLICATION_STATUSES } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, oid, TokenScope } from '../../common/common';
import { DbService } from '../../database/database.module';
import { MatchingModule, MatchingService } from '../matching/matching';
import { ProfileModule, ProfileService } from '../profile/profile';

const RESPONDED = ['assessment', 'interview', 'offer', 'rejected'];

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
    const [applied, statusRows, perWeek, bySource, jobsPerDay, scoreDist, gaps, outreach, ai] = await Promise.all([
      this.db.applications.countDocuments({ userId, deletedAt: null, appliedAt: { $gte: since } }),
      this.db.applications.aggregate([{ $match: { userId: uid, deletedAt: null, appliedAt: { $gte: since } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      this.db.applications.aggregate([
        { $match: { userId: uid, deletedAt: null, appliedAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%G-W%V', date: '$appliedAt', timezone: 'Asia/Kolkata' } }, n: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      this.db.applications.aggregate([
        { $match: { userId: uid, deletedAt: null, appliedAt: { $gte: since } } },
        { $group: { _id: { $ifNull: ['$source', 'unknown'] }, applied: { $sum: 1 }, responded: { $sum: { $cond: [{ $in: ['$status', RESPONDED] }, 1, 0] } }, interviews: { $sum: { $cond: [{ $in: ['$status', ['interview', 'offer']] }, 1, 0] } } } },
        { $sort: { applied: -1 } },
      ]),
      this.db.jobs.aggregate([
        { $match: { userId: uid, createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } }, n: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      this.matching.distribution(userId),
      this.matching.skillGaps(userId),
      this.db.outreach.aggregate([{ $match: { userId: uid, createdAt: { $gte: since } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      this.db.aiUsage.aggregate([{ $match: { userId: uid, createdAt: { $gte: since } } }, { $group: { _id: '$providerId', calls: { $sum: 1 }, cost: { $sum: '$costUsd' }, failures: { $sum: { $cond: ['$ok', 0, 1] } } } }]),
    ]);
    const st = Object.fromEntries((statusRows as any[]).map((r) => [r._id, r.n]));
    const responded = RESPONDED.reduce((s, k) => s + (st[k] ?? 0), 0);
    const interviewed = (st.interview ?? 0) + (st.offer ?? 0);
    const rate = (n: number) => (applied ? Math.round((n / applied) * 1000) / 10 : null);
    const scoreVsOutcome = await this.db.applications.aggregate([
      { $match: { userId: uid, deletedAt: null, appliedAt: { $gte: since }, jobId: { $ne: null } } },
      { $lookup: { from: 'job_matches', let: { j: '$jobId' }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$jobId', '$$j'] }, { $eq: ['$userId', uid] }] } } }, { $project: { score: 1 } }], as: 'm' } },
      { $unwind: '$m' },
      { $project: { bucket: { $multiply: [{ $floor: { $divide: ['$m.score', 10] } }, 10] }, responded: { $in: ['$status', RESPONDED] } } },
      { $group: { _id: '$bucket', applied: { $sum: 1 }, responded: { $sum: { $cond: ['$responded', 1, 0] } } } },
      { $sort: { _id: 1 } },
    ]);
    return {
      periodDays: days,
      funnel: { applied, responded, interviewed, offers: st.offer ?? 0, rejected: st.rejected ?? 0 },
      rates: { responseRate: rate(responded), interviewRate: rate(interviewed), offerRate: rate(st.offer ?? 0) },
      applicationsPerWeek: (perWeek as any[]).map((r) => ({ week: r._id, count: r.n })),
      sourcePerformance: (bySource as any[]).map((r) => ({ source: r._id, applied: r.applied, responded: r.responded, interviews: r.interviews })),
      jobsDiscoveredPerDay: (jobsPerDay as any[]).map((r) => ({ date: r._id, count: r.n })),
      matchScoreDistribution: scoreDist,
      matchScoreVsResponse: (scoreVsOutcome as any[]).map((r) => ({ bucket: `${r._id}-${r._id + 9}`, applied: r.applied, responded: r.responded })),
      topSkillGaps: gaps,
      outreach: Object.fromEntries((outreach as any[]).map((r) => [r._id, r.n])),
      aiUsage: ai,
      note: applied < 10 ? 'Fewer than 10 applications in this period: rates are not statistically meaningful yet.' : null,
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
