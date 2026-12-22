/**
 * The career report: everything that moved in a week or a month, from the person's own records, with the sample sizes
 * beside the numbers. What is only known as of today (portfolio, pipeline, goals) says so.
 */
import { Injectable, NotFoundException } from '@nestjs/common';
import type { DocBlock, PlainDocument } from '@careeros/document-engine';
import {
  MIN_SAMPLE, byWeek, calendarDay, careerFocus, dayIn, needsRefresh, outcomeOf, periodBefore, rateOf, recentPeriods, reportPeriod, shiftDay, versus, zonedTime,
  type ApplicationOutcome, type PeriodType, type ReportPeriod,
} from '@careeros/shared';
import { DbService } from '../../database/database.module';
import { CommunicationsService } from '../communications/communications';
import { EvidenceService } from '../evidence/evidence';
import { GrowthService } from '../growth/growth';
import { CareerInsightsService } from './career';

const STRONG = 75;
const WEEKS = 8;
const CONTACTED = (at: object) => ({ $or: [{ lastContactedAt: at }, { communications: { $elemMatch: { occurredAt: at } } }] });

const hours = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);
const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;

export interface ReportTile {
  key: string;
  label: string;
  value: string;
  note: string | null;
}

@Injectable()
export class CareerReportService {
  constructor(
    private readonly db: DbService,
    private readonly career: CareerInsightsService,
    private readonly evidence: EvidenceService,
    private readonly growth: GrowthService,
    private readonly comms: CommunicationsService,
  ) {}

  /** The first day there is anything to report on: the first record, or an application that was sent before CareerOS knew you. */
  private async since(userId: string, tz: string) {
    const [user, first]: any[] = await Promise.all([this.db.users.findById(userId).select('createdAt').lean(), this.db.applications.findOne({ userId, deletedAt: null, appliedAt: { $ne: null } }).select('appliedAt').sort({ appliedAt: 1 }).lean()]);
    return [user?.createdAt, first?.appliedAt].filter(Boolean).map((d) => dayIn(tz, new Date(d))).sort()[0] ?? dayIn(tz);
  }

  private async moved(userId: string, p: ReportPeriod, tz: string) {
    const at = { $gte: zonedTime(p.from, '00:00', tz), $lt: zonedTime(p.until, '00:00', tz) };
    const [activity, apps, offers, contacts, proven]: any[] = await Promise.all([
      this.career.activity(userId, p.from, p.until),
      this.db.applications.find({ userId, deletedAt: null, appliedAt: at }).select('status appliedAt activity outcome resumeVersionId source jobId').lean(),
      this.db.applications.countDocuments({ userId, deletedAt: null, $or: [{ 'outcome.result': 'offer', 'outcome.at': at }, { activity: { $elemMatch: { to: 'offer', at } } }] }),
      this.db.recruiters.countDocuments({ userId, deletedAt: null, ...CONTACTED(at) }),
      this.db.achievements.countDocuments({ userId, deletedAt: null, createdAt: at, 'evidenceRefs.0': { $exists: true } }),
    ]);
    const o = (apps as any[]).map(outcomeOf);
    const k = (key: keyof ApplicationOutcome) => o.filter((x) => x[key]).length;
    return { activity, apps: apps as any[], outcomes: o, responded: k('responded'), offers, contacts, proven };
  }

  async report(userId: string, type: PeriodType, key?: string, now = new Date()) {
    const tz = await this.db.timeZone(userId);
    const today = dayIn(tz, now);
    const period = reportPeriod(type, key, today);
    if (!period) throw new NotFoundException('There is no report for that period');
    const before = periodBefore(period, today);
    const since = await this.since(userId, tz);
    const chartEnd = shiftDay(period.until, -1);
    const [cur, prev, goals, skills, areas, review, waiting, followUps, bare, strong, recent, practice]: any[] = await Promise.all([
      this.moved(userId, period, tz),
      this.moved(userId, before, tz),
      this.growth.goals(userId),
      this.evidence.skills(userId),
      this.career.areas(userId),
      this.career.presenceReview(userId),
      this.comms.waiting(userId, now),
      this.db.applications.countDocuments({ userId, deletedAt: null, followUpAt: { $ne: null, $lte: now }, status: { $in: ['applied', 'assessment', 'interview'] } }),
      this.db.achievements.countDocuments({ userId, deletedAt: null, 'evidenceRefs.0': { $exists: false } }),
      this.strongOpen(userId),
      this.db.applications.find({ userId, deletedAt: null, appliedAt: { $gte: zonedTime(shiftDay(chartEnd, -7 * WEEKS), '00:00', tz), $lt: zonedTime(period.until, '00:00', tz) } }).select('appliedAt').lean(),
      this.db.preps.countDocuments({ userId, mode: 'mock', finishedAt: { $gte: zonedTime(period.from, '00:00', tz), $lt: zonedTime(period.until, '00:00', tz) } }),
    ]);
    const a = cur.activity;
    const b = prev.activity;
    // Comparing with a time before there were any records would show growth that is only the start of using CareerOS.
    const compare = before.until > since;
    const vs = (x: number, y: number) => (compare ? versus(x, y, before.short) : null);
    const rate = rateOf(cur.responded, a.applied);
    const tiles: ReportTile[] = [
      { key: 'applications', label: 'Applications', value: String(a.applied), note: vs(a.applied, b.applied) },
      { key: 'response', label: rate.pct == null ? 'Answers' : 'Response rate', value: rate.pct == null ? `${cur.responded} of ${a.applied}` : `${Math.round(rate.pct)}%`, note: rate.pct == null ? (a.applied ? `A rate needs at least ${MIN_SAMPLE}` : 'Nothing was sent') : `${cur.responded} of ${a.applied}, range ${Math.round(rate.low!)}–${Math.round(rate.high!)}%` },
      { key: 'interviews', label: 'Interviews', value: String(a.interviews), note: vs(a.interviews, b.interviews) },
      { key: 'offers', label: 'Offers', value: String(cur.offers), note: vs(cur.offers, prev.offers) },
      { key: 'follow_ups', label: 'Follow-ups waiting', value: String(followUps), note: 'As of today' },
      { key: 'contacts', label: 'Contacts active', value: String(cur.contacts), note: `${n(a.contacts, 'new one')}` },
    ];
    const weeks = byWeek(recent.map((x: any) => ({ day: calendarDay(x.appliedAt, tz) })), shiftDay(chartEnd, -7 * WEEKS + 1), chartEnd)
      .slice(-WEEKS)
      .map((w) => ({ ...w, inside: shiftDay(w.key, 7) > period.from && w.key < period.until, future: w.key > today }))
      .filter((w) => !w.future);
    const stale = (skills.skills as any[]).filter((s) => needsRefresh(s.lastUsed, now)).map((s) => s.name as string);
    const active = goals.filter((g: any) => g.status === 'active' || (g.status === 'achieved' && g.closedAt && calendarDay(g.closedAt, tz) >= period.from && calendarDay(g.closedAt, tz) < period.until));
    const money = a.private.money as Array<{ currency: string; invoiced: number; received: number }>;
    const presenceNotes: Record<string, string> = { none: 'No resume yet', fresh: 'Up to date', facts_missing: n(areas.resume.newerFacts, 'newer fact is', 'newer facts are') + ' not in it', old: 'More than half a year old' };
    /** Suggestions are about today, so an old report has none. */
    const showFocus = period.current || shiftDay(period.until, type === 'monthly' ? 31 : 7) > today;
    return {
      period,
      periods: recentPeriods(type, today, since).map(({ key, label, short, current }) => ({ key, label, short, current })),
      before: compare ? before.short : null,
      tiles,
      weeks,
      goals: active.slice(0, 8).map((g: any) => ({ id: String(g._id), title: g.title, status: g.status, pct: g.status === 'achieved' ? 100 : g.progress.pct, pace: g.pace.state })),
      skills: {
        confirmed: a.skillsConfirmed,
        demonstrated: skills.counts.demonstrated,
        total: skills.skills.length,
        learning: a.learningMinutes ? hours(a.learningMinutes) : '0 min',
        finished: a.learningFinished,
        achievements: a.achievements,
        proven: cur.proven,
        practice,
        refresh: { count: stale.length, names: stale.slice(0, 5) },
      },
      presence: {
        portfolio: { score: areas.portfolio.score, projects: areas.portfolio.projects, note: review.points.filter((x: string) => !/resume/i.test(x))[0] ?? null },
        resume: { days: areas.resume.days, note: presenceNotes[areas.resume.state] },
        freelance: areas.freelance,
        proposals: a.proposals,
        money: money.filter((m) => m.invoiced || m.received),
        hours: a.private.clientHours,
      },
      journal: { entries: a.private.journalEntries, meetings: a.private.meetings },
      quality: this.quality(cur, a, skills, period),
      focus: showFocus
        ? careerFocus({
            goals: goals.filter((g: any) => g.status === 'active' && ['overdue', 'behind'].includes(g.pace.state)).map((g: any) => ({ id: String(g._id), title: g.title, state: g.pace.state })),
            followUpsDue: followUps,
            repliesWaiting: waiting.length,
            achievementsWithoutProof: bare,
            presence: review.points,
            overdueInvoices: areas.freelance.overdueInvoices,
            skillsWithoutProof: skills.counts.self_reported,
            applied: a.applied,
            strongOpen: strong,
          })
        : null,
    };
  }

  private async strongOpen(userId: string) {
    const good: any[] = await this.db.matches.find({ userId, score: { $gte: STRONG } }).select('jobId').lean();
    return this.db.jobs.countDocuments({ userId, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] }, _id: { $in: good.map((m) => m.jobId) } });
  }

  /** What the numbers above cannot show, and why. */
  private quality(cur: any, a: any, skills: any, p: ReportPeriod): string[] {
    const out: string[] = [];
    if (p.current) out.push(`This ${p.type === 'monthly' ? 'month' : 'week'} is not over yet, so its numbers will still change.`);
    if (a.applied && a.applied < MIN_SAMPLE) out.push(`${n(a.applied, 'application')} in this period. Percentages need at least ${MIN_SAMPLE}, so only counts are shown.`);
    else if (a.applied >= MIN_SAMPLE) out.push(`${a.applied} applications in this period. A response rate from so few has a wide range, which is shown beside it.`);
    const waiting = cur.outcomes.filter((o: ApplicationOutcome) => o.waiting).length;
    if (waiting) out.push(`${n(waiting, 'application is', 'applications are')} still waiting for an answer. They count as not answered until one arrives.`);
    const plain = cur.apps.filter((x: any) => !x.resumeVersionId).length;
    if (plain) out.push(`${n(plain, 'application has', 'applications have')} no resume version noted, so ${plain === 1 ? 'it is' : 'they are'} missing when versions are compared.`);
    const undated = (skills.skills as any[]).filter((s) => !s.verifiedAt && s.verification !== 'user').length;
    if (undated) out.push(`${n(undated, 'skill was', 'skills were')} confirmed without a date and ${undated === 1 ? 'is' : 'are'} not in this period’s count.`);
    return out;
  }

  /** The same report as a document. */
  document(r: Awaited<ReturnType<CareerReportService['report']>>): PlainDocument {
    const blocks: DocBlock[] = [];
    const section = (text: string) => blocks.push({ kind: 'heading', level: 1, text });
    const table = (head: string[], rows: string[][], right?: number[]) => blocks.push({ kind: 'table', head, rows, right });
    table(['Number', 'Value', 'Note'], r.tiles.map((t) => [t.label, t.value, t.note ?? '']));
    section('Applications by week');
    table(['Week from', 'Applications'], r.weeks.map((w) => [`${w.label}${w.inside ? '' : ' (before this period)'}`, String(w.value)]), [1]);
    section('Goals');
    if (r.goals.length) table(['Goal', 'Progress'], r.goals.map((g: any) => [g.title, g.status === 'achieved' ? 'Achieved' : g.pct == null ? 'Not measured' : `${g.pct}%`]), [1]);
    else blocks.push({ kind: 'paragraph', text: 'No active goals.' });
    section('Skills and learning');
    const s = r.skills;
    table(['Record', 'Value'], [
      ['Skills confirmed in this period', String(s.confirmed)], ['Skills your work shows, as of today', `${s.demonstrated} of ${s.total}`], ['Learning time', s.learning], ['Learning finished', String(s.finished)],
      ['Practice interviews', String(s.practice)], ['New achievements', `${s.achievements} (${s.proven} with evidence)`], ['Skills not used for more than a year', s.refresh.count ? `${s.refresh.count}: ${s.refresh.names.join(', ')}` : 'None'],
    ]);
    section('Presence and freelance');
    const p = r.presence;
    table(['Record', 'Value'], [
      ['Portfolio check, as of today', p.portfolio.score == null ? 'No projects to check' : `${p.portfolio.score} / 100${p.portfolio.note ? `. ${p.portfolio.note}` : ''}`],
      ['Newest resume', p.resume.days == null ? 'None' : `${n(p.resume.days, 'day')} old. ${p.resume.note}`],
      ['Freelance pipeline, as of today', `${n(p.freelance.leads, 'lead')}, ${n(p.freelance.proposalsWaiting, 'proposal')} waiting, ${n(p.freelance.projects, 'project')}`],
      ['Proposals sent in this period', String(p.proposals)],
      ...p.money.map((m) => [`Invoiced / received (${m.currency})`, `${m.invoiced} / ${m.received}`]),
    ]);
    if (r.quality.length) {
      section('Data quality');
      blocks.push({ kind: 'bullets', items: r.quality });
    }
    if (r.focus?.length) {
      section('What to do next');
      blocks.push({ kind: 'bullets', items: r.focus.map((f) => f.text) });
    }
    return { title: `Career report: ${r.period.label}`, subtitle: 'From your own records in CareerOS', blocks, footer: 'Every number is a count or a sum of your own records. Nothing is estimated.' };
  }
}
