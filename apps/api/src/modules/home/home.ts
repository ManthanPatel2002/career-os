import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ADAPTER_MAP } from '@careeros/integrations';
import { APPLY_METHOD_LABELS, LANES, dayIn, laneFilter, laneOf, shiftDay, tierLabels, zonedTime, type Lane } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, oid } from '../../common/common';
import { nextOccurrence } from '../../common/cron';
import { DbService } from '../../database/database.module';
import { GrowthModule, GrowthService } from '../growth/growth';
import { JournalModule, JournalService } from '../journal/journal';
import { ProfileModule, ProfileService } from '../profile/profile';
import { CommunicationsModule, CommunicationsService } from '../communications/communications';

const DAY = 86400_000;
const OPEN = { hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } };
const CARD = { title: 1, company: 1, location: 1, locationTier: 1, kind: 1, workMode: 1, source: 1, sourceLabel: 1, salaryText: 1, budget: 1, postedAt: 1, firstSeenAt: 1, authorName: 1, url: 1 };

const byLane = (f: (l: Lane) => number) => Object.fromEntries(LANES.map((l) => [l, f(l)])) as Record<Lane, number>;

/** The first page and the menu: what is new, what is due, and how the last scan went. */
@Injectable()
export class HomeService {
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly growth: GrowthService,
    private readonly journal: JournalService,
    private readonly comms: CommunicationsService,
  ) {}

  /** The score from which a listing counts as a match worth telling you about. Your own alert threshold. */
  async threshold(userId: string): Promise<number> {
    const s: any = await this.db.settings.findOne({ userId }).select('notifications').lean();
    return s?.notifications?.highMatchThreshold ?? 75;
  }

  private scored(userId: string, match: object, min: number) {
    return [
      { $match: { userId: oid(userId), ...OPEN, ...match } },
      { $lookup: { from: 'job_matches', localField: '_id', foreignField: 'jobId', as: 'match', pipeline: [{ $match: { userId: oid(userId) } }, { $project: { score: 1 } }] } },
      { $match: { 'match.score': { $gte: min } } },
    ];
  }

  /** Open listings first saved in the last 24 hours that reach the threshold, by lane. */
  async newMatches(userId: string, min: number, now = new Date()): Promise<Record<Lane, number>> {
    const rows: any[] = await this.db.jobs.aggregate([...this.scored(userId, { createdAt: { $gte: new Date(+now - DAY) } }, min), { $group: { _id: { kind: '$kind', locationTier: '$locationTier' }, n: { $sum: 1 } } }]);
    return byLane((l) => rows.filter((r) => laneOf(r._id) === l).reduce((t, r) => t + r.n, 0));
  }

  /** The best listings of a lane: new ones first, or the best that are still open when nothing is new. */
  async laneItems(userId: string, lane: Lane, min: number, limit: number, now = new Date()) {
    const get = (extra: object, from: number) => this.db.jobs.aggregate([...this.scored(userId, { ...laneFilter(lane), ...extra }, from), { $unwind: '$match' }, { $sort: { 'match.score': -1, postedAt: -1, _id: -1 } }, { $limit: limit }, { $project: { ...CARD, score: '$match.score' } }]);
    const fresh: any[] = await get({ createdAt: { $gte: new Date(+now - DAY) } }, min);
    if (fresh.length) return { fresh: true, items: fresh };
    const sent = await this.db.applications.distinct('jobId', { userId, deletedAt: null, jobId: { $ne: null }, appliedAt: { $ne: null } });
    return { fresh: false, items: (await get({ _id: { $nin: sent } }, min)) as any[] };
  }

  /** The next full scan that is switched on. */
  async nextScan(userId: string): Promise<Date | null> {
    const rules: any[] = await this.db.rules.find({ userId, task: { $in: ['full_scan', 'daily_research'] }, enabled: true }).select('cron timezone').lean();
    const tz = await this.db.timeZone(userId);
    const next = rules.map((r) => nextOccurrence(r.cron, r.timezone || tz)).filter((d): d is Date => !!d);
    return next.sort((a, b) => +a - +b)[0] ?? null;
  }

  /** The last finished scan, by source: how many postings it read, and how many new ones reach your threshold. */
  private async lastScan(userId: string, min: number) {
    const s: any = await this.db.searches.findOne({ userId, status: { $in: ['completed', 'partial', 'failed'] } }).sort({ startedAt: -1 }).lean();
    if (!s) return null;
    const [rows, custom] = await Promise.all([
      this.db.jobs.aggregate([...this.scored(userId, { createdAt: { $gte: s.startedAt, $lte: new Date(+(s.finishedAt ?? s.startedAt) + 1000) } }, min), { $group: { _id: '$source', n: { $sum: 1 } } }]) as Promise<any[]>,
      this.db.sources.find({ userId, custom: { $ne: null } }).select('key label').lean() as Promise<any[]>,
    ]);
    const label = (k: string) => ADAPTER_MAP.get(k)?.info.label ?? custom.find((c) => c.key === k)?.label ?? k;
    const sources = (s.perSource ?? []).map((x: any) => ({ key: x.source, label: label(x.source), checked: x.fetched ?? 0, matched: rows.find((r) => r._id === x.source)?.n ?? 0, state: x.error ? 'failed' : x.skippedReason ? 'skipped' : 'read', note: x.error ?? x.skippedReason ?? null }));
    return { id: String(s._id), startedAt: s.startedAt, finishedAt: s.finishedAt ?? null, status: s.status, mode: s.mode, trigger: s.trigger, checked: s.totals?.fetched ?? 0, created: s.totals?.created ?? 0, duplicates: s.totals?.duplicates ?? 0, filtered: s.totals?.filtered ?? 0, sources };
  }

  async today(userId: string, now = new Date()) {
    const tz = await this.db.timeZone(userId);
    const day = dayIn(tz, now);
    // Weeks start on Monday.
    const monday = shiftDay(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
    const min = await this.threshold(userId);
    const [counts, lanes, applied, replies, scan, nextScan, prefs, sources, saved] = await Promise.all([
      this.newMatches(userId, min, now),
      Promise.all((['local', 'remote', 'freelance'] as const).map(async (l) => ({ lane: l, ...(await this.laneItems(userId, l, min, 4, now)) }))),
      this.db.applications.find({ userId, deletedAt: null, appliedAt: { $gte: zonedTime(monday, '00:00', tz) } }).select('source confirmation').lean() as Promise<any[]>,
      this.comms.waiting(userId, now),
      this.lastScan(userId, min),
      this.nextScan(userId),
      this.profile.locationPrefs(userId),
      this.db.sources.countDocuments({ userId, enabled: true }),
      this.db.jobs.exists({ userId }),
    ]);
    const labels = tierLabels(prefs);
    const channels = new Map<string, number>();
    for (const a of applied) {
      // How it went out, when that is known; otherwise where the job came from.
      const via = APPLY_METHOD_LABELS[a.confirmation?.method as 'email'] ?? (a.source || 'Other');
      channels.set(via, (channels.get(via) ?? 0) + 1);
    }
    return {
      day, timeZone: tz, threshold: min,
      newMatches: { total: LANES.reduce((t, l) => t + counts[l], 0), lanes: counts },
      lanes: lanes.map((l) => ({ lane: l.lane, title: l.lane === 'local' ? [labels[1], labels[2]].filter(Boolean).join(' and ') : l.lane === 'remote' ? 'Remote' : 'Freelance leads', new: counts[l.lane], fresh: l.fresh, items: l.items.map((j: any) => ({ ...j, _id: String(j._id), tier: labels[j.locationTier as 1] ?? null })) })),
      applied: { total: applied.length, by: [...channels].sort((a, b) => b[1] - a[1]).map(([channel, n]) => ({ channel, n })) },
      replies: { total: replies.length, items: replies.slice(0, 5) },
      scan, nextScan,
      setup: { sources, anyJob: !!saved },
    };
  }

  /** Ticks something off the daily list. A follow-up loses its date; an action or a goal task is marked as done. */
  async done(userId: string, id: string) {
    const [kind, key] = id.split(':') as [string, string];
    const _id = key;
    if (kind === 'application') {
      const a: any = await this.db.applications.findOneAndUpdate({ _id, userId, deletedAt: null }, { $set: { followUpAt: null }, $push: { activity: { at: new Date(), type: 'follow_up', note: 'Follow-up done' } } }, { new: true }).lean();
      if (!a) throw new NotFoundException('Application not found');
    } else if (kind === 'contact') {
      const r = await this.db.recruiters.updateOne({ _id, userId, deletedAt: null }, { $set: { nextFollowUpAt: null } });
      if (!r.matchedCount) throw new NotFoundException('Contact not found');
    } else if (kind === 'action') {
      const m: any = await this.db.meetings.findOne({ userId, 'actions._id': _id }).select('_id').lean();
      if (!m) throw new NotFoundException('Action not found');
      await this.journal.tickAction(userId, String(m._id), _id, true);
    } else if (kind === 'goal') {
      const g: any = await this.db.goals.findOne({ userId, 'tasks._id': _id }).select('_id').lean();
      if (!g) throw new BadRequestException('Open the goal to review it.');
      await this.growth.tick(userId, String(g._id), { taskId: _id, done: true });
    } else throw new BadRequestException('This cannot be ticked off here. Open it instead.');
    return { ok: true };
  }

  async nav(userId: string) {
    const min = await this.threshold(userId);
    const [unread, approvals, fresh, nextScan, replies] = await Promise.all([
      this.db.notifications.countDocuments({ userId, readAt: null }),
      this.db.approvals.countDocuments({ userId, status: 'pending', expiresAt: { $gt: new Date() } }),
      this.newMatches(userId, min),
      this.nextScan(userId),
      this.comms.waiting(userId),
    ]);
    return { unread, approvals, replies: replies.length, newJobs: fresh.local + fresh.remote + fresh.other, newLeads: fresh.freelance, nextScan };
  }
}

const doneSchema = z.object({ id: z.string().regex(/^[a-z]+:[a-f0-9]{24}$/) });

@ApiTags('home')
@Controller('home')
export class HomeController {
  constructor(private readonly svc: HomeService) {}
  @Get('nav')
  nav(@CurrentUser() u: AuthUser) {
    return this.svc.nav(u.id);
  }
  @Get('today')
  today(@CurrentUser() u: AuthUser) {
    return this.svc.today(u.id);
  }
  @Post('done')
  done(@CurrentUser() u: AuthUser, @Body(new ZodPipe(doneSchema)) b: { id: string }) {
    return this.svc.done(u.id, b.id);
  }
}

@Module({ imports: [GrowthModule, JournalModule, ProfileModule, CommunicationsModule], providers: [HomeService], controllers: [HomeController], exports: [HomeService] })
export class HomeModule {}
