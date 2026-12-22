import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, oid } from '../../common/common';
import { DbService } from '../../database/database.module';
import { nextOccurrence } from '../automation/automation';

const DAY = 86400_000;

/** What the menu shows on every page: small counts and the next scan. */
@Injectable()
export class HomeService {
  constructor(private readonly db: DbService) {}

  /** The score from which a listing counts as a match worth telling you about. Your own alert threshold. */
  async threshold(userId: string): Promise<number> {
    const s: any = await this.db.settings.findOne({ userId }).select('notifications').lean();
    return s?.notifications?.highMatchThreshold ?? 75;
  }

  /** Open listings first saved in the last 24 hours that reach the threshold, by type of listing and location tier. */
  async newMatches(userId: string, min: number, now = new Date()): Promise<Array<{ kind: string; tier: number; n: number }>> {
    const rows = await this.db.jobs.aggregate([
      { $match: { userId: oid(userId), createdAt: { $gte: new Date(+now - DAY) }, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } } },
      { $lookup: { from: 'job_matches', localField: '_id', foreignField: 'jobId', as: 'match', pipeline: [{ $match: { userId: oid(userId) } }, { $project: { score: 1 } }] } },
      { $match: { 'match.score': { $gte: min } } },
      { $group: { _id: { kind: '$kind', tier: '$locationTier' }, n: { $sum: 1 } } },
    ]);
    return rows.map((r: any) => ({ kind: r._id.kind ?? 'job', tier: r._id.tier ?? 0, n: r.n }));
  }

  /** The next full scan that is switched on. */
  async nextScan(userId: string): Promise<Date | null> {
    const rules: any[] = await this.db.rules.find({ userId, task: { $in: ['full_scan', 'daily_research'] }, enabled: true }).select('cron timezone').lean();
    const tz = await this.db.timeZone(userId);
    const next = rules.map((r) => nextOccurrence(r.cron, r.timezone || tz)).filter((d): d is Date => !!d);
    return next.sort((a, b) => +a - +b)[0] ?? null;
  }

  async nav(userId: string) {
    const min = await this.threshold(userId);
    const [unread, approvals, fresh, nextScan] = await Promise.all([
      this.db.notifications.countDocuments({ userId, readAt: null }),
      this.db.approvals.countDocuments({ userId, status: 'pending', expiresAt: { $gt: new Date() } }),
      this.newMatches(userId, min),
      this.nextScan(userId),
    ]);
    const n = (f: (r: { kind: string }) => boolean) => fresh.filter(f).reduce((s, r) => s + r.n, 0);
    return { unread, approvals, newJobs: n((r) => r.kind !== 'freelance'), newLeads: n((r) => r.kind === 'freelance'), nextScan };
  }
}

@ApiTags('home')
@Controller('home')
export class HomeController {
  constructor(private readonly svc: HomeService) {}
  @Get('nav')
  nav(@CurrentUser() u: AuthUser) {
    return this.svc.nav(u.id);
  }
}

@Module({ providers: [HomeService], controllers: [HomeController], exports: [HomeService] })
export class HomeModule {}
