/**
 * One view over every part of a career (v3 M9): what needs attention today, the numbers of each area, growth over time,
 * and what happened in a period.
 *
 * Every figure is a count or a sum of the person's own records, with the size of the sample beside it. Private parts (work
 * journal, meeting actions, client money) are left out when an access token asks.
 */
import { Injectable } from '@nestjs/common';
import {
  RESTING_STATUSES,
  byWeek, calendarDay, dailyBriefing, dayIn, interviewName, invoiceTotals, rateOf, resumeFreshness, roundMoney, shiftDay, skillGrowth, zonedTime,
  type BriefingCandidate, type InvoiceInput,
} from '@careeros/shared';
import { DbService } from '../../database/database.module';
import { EvidenceService } from '../evidence/evidence';
import { ClientWorkService } from '../freelance/business';
import { GrowthService } from '../growth/growth';
import { JournalService } from '../journal/journal';
import { PortfolioService } from '../portfolio/portfolio';
import { TRUSTED } from '../profile/profile';
import { CommunicationsService } from '../communications/communications';

const DAY = 86400_000;
const TRACKED = ['applied', 'assessment', 'interview'];
const OPEN_LEADS = ['discovered', 'interested', 'contacted', 'proposal_preparing', 'proposal_ready', 'proposal_sent', 'discussion', 'negotiation'];
const STAGES: Array<[string, string[]]> = [
  ['New', ['discovered', 'interested', 'contacted']],
  ['Writing proposal', ['proposal_preparing', 'proposal_ready']],
  ['Proposal sent', ['proposal_sent']],
  ['Talking', ['discussion', 'negotiation']],
  ['Won', ['won', 'in_progress', 'completed']],
  ['Lost', ['lost']],
];

/** Did the client write back after the proposal went out? A lost lead may have been discussed before it was lost. */
export const proposalAnswered = (l: any): boolean => ['discussion', 'negotiation', 'won', 'in_progress', 'completed'].includes(l.status) || (l.history ?? []).some((h: any) => h.at >= l.sentAt && ['discussion', 'negotiation', 'won'].includes(h.status));

@Injectable()
export class CareerInsightsService {
  constructor(
    private readonly db: DbService,
    private readonly evidence: EvidenceService,
    private readonly growthRecords: GrowthService,
    private readonly journal: JournalService,
    private readonly clientWork: ClientWorkService,
    private readonly portfolio: PortfolioService,
    private readonly comms: CommunicationsService,
  ) {}

  /** What needs attention now, most pressing first. Each item links to the place where it can be dealt with. */
  async briefing(userId: string, opts: { private: boolean } = { private: true }, now = new Date()) {
    const tz = await this.db.timeZone(userId);
    const today = dayIn(tz, now);
    const start = zonedTime(today, '00:00', tz);
    const week = new Date(+now + 7 * DAY);
    const [interviews, approvals, apps, contacts, goals, learning, certificates, failed, fresh, replies]: any[] = await Promise.all([
      this.db.interviews.find({ userId, outcome: 'pending', scheduledAt: { $gte: new Date(+now - 45 * DAY), $lte: week } }).select('company title type scheduledAt').lean(),
      this.db.approvals.find({ userId, status: 'pending', expiresAt: { $gt: now } }).select('summary').limit(20).lean(),
      this.db.applications.find({ userId, deletedAt: null, followUpAt: { $ne: null, $lte: week }, status: { $in: TRACKED } }).select('title company followUpAt').limit(100).lean(),
      this.db.recruiters.find({ userId, deletedAt: null, nextFollowUpAt: { $ne: null, $lte: week }, status: { $nin: RESTING_STATUSES } }).select('name company nextFollowUpAt').limit(100).lean(),
      this.growthRecords.goals(userId),
      this.growthRecords.learning(userId),
      this.growthRecords.certificates(userId),
      this.db.runs.countDocuments({ userId, status: { $in: ['failed', 'dead_letter', 'missed'] }, createdAt: { $gte: new Date(+now - DAY) } }),
      this.db.notifications.countDocuments({ userId, type: 'high_match', readAt: null, createdAt: { $gte: new Date(+now - DAY) } }),
      this.comms.waiting(userId, now),
    ]);
    const xs: BriefingCandidate[] = [];
    const add = (kind: BriefingCandidate['kind'], id: unknown, title: string, link: string, day: Date | string | null, detail: string | null = null, tick = false) => xs.push({ ...(tick ? { tick } : {}), id: `${kind}:${id}`, kind, title, link, detail, day: day ? calendarDay(day, tz) : null });
    for (const i of interviews) {
      const who = i.company ? ` with ${i.company}` : '';
      if (i.scheduledAt >= start) add('interview', i._id, `${interviewName(i.type)}${who}`, `/interviews/${i._id}`, i.scheduledAt, new Date(i.scheduledAt).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }));
      else add('outcome', i._id, `How did your interview${who} go?`, `/interviews/${i._id}`, null, 'Record the outcome, or what comes next.');
    }
    for (const r of replies.slice(0, 10)) add('reply', r.key, `Reply to ${r.name}`, `/inbox?open=${encodeURIComponent(r.key)}`, null, [r.company, r.summary].filter(Boolean).join(' · ') || null);
    for (const a of approvals) add('approval', a._id, `Waiting for your approval: ${a.summary}`, '/approvals', null);
    for (const a of apps) add('application', a._id, `Follow up: ${a.title}`, `/applications/${a._id}`, a.followUpAt, a.company);
    for (const c of contacts) add('contact', c._id, `Contact ${c.name}`, `/contacts/${c._id}`, c.nextFollowUpAt, c.company ?? null);
    for (const g of goals.filter((x: any) => x.status === 'active')) {
      if (g.pace.state === 'overdue') add('goal', g._id, `Past its date: ${g.title}`, `/goals?open=${g._id}`, g.targetDate);
      else if (g.reviewDue) add('goal', g._id, `Look at your goal: ${g.title}`, `/goals?open=${g._id}`, g.nextReviewAt);
      for (const t of g.tasks ?? []) if (!t.done && t.dueAt) add('goal', t._id, t.text, `/goals?open=${g._id}`, t.dueAt, g.title, true);
    }
    for (const l of learning.items.filter((x: any) => x.revisionDue)) add('learning', l._id, `Do you still remember: ${l.title}?`, '/learning', l.revision.dueAt);
    for (const c of certificates) if (c.notice !== null && c.daysLeft >= -30 && c.daysLeft <= 30) add('certificate', c.id, `${c.state === 'expired' ? 'Expired' : 'Expires soon'}: ${c.title}`, '/learning?tab=certificates', c.expiresAt);
    if (failed) add('automation', 'failed', `${failed} automatic ${failed === 1 ? 'task' : 'tasks'} failed or did not start since yesterday`, '/automation', null);
    if (fresh) add('matches', 'new', `${fresh} new strong ${fresh === 1 ? 'match' : 'matches'}`, '/matches', null);
    if (opts.private) {
      const soon = shiftDay(today, 7);
      const [actions, invoices, projects]: any[] = await Promise.all([
        this.journal.openActions(userId),
        this.db.invoices.find({ userId, status: 'sent', dueDate: { $ne: null, $lt: today } }).lean(),
        this.db.clientProjects.find({ userId, status: { $in: ['planned', 'active'] }, milestones: { $elemMatch: { dueDate: { $ne: null, $lte: soon }, doneAt: null } } }).select('title milestones').lean(),
      ]);
      for (const a of actions.filter((x: any) => x.dueAt)) add('action', a.id, a.text, `/journal?tab=meetings&open=${a.meetingId}`, a.dueAt, a.meeting);
      for (const i of invoices) if (invoiceTotals(i as InvoiceInput, today).state === 'overdue') add('client', i._id, `Invoice ${i.number} is overdue`, `/freelance?project=${i.projectId}`, i.dueDate);
      for (const p of projects) for (const m of p.milestones) if (!m.doneAt && m.dueDate) add('client', m._id, `Milestone: ${m.title}`, `/freelance?project=${p._id}`, m.dueDate, p.title);
    }
    for (const x of xs) if (['application', 'contact', 'action'].includes(x.kind)) x.tick = true;
    const items = dailyBriefing(xs, today);
    return { date: today, timeZone: tz, items: items.slice(0, 40), total: items.length };
  }

  /** The areas beside applications and jobs: contacts, freelance work, growth and presence. */
  async areas(userId: string) {
    const [contacts, recruiters, leads, work, goals, learning, skills, health, resume]: any[] = await Promise.all([
      this.db.recruiters.countDocuments({ userId, deletedAt: null }),
      this.db.recruiters.countDocuments({ userId, deletedAt: null, category: 'recruiter' }),
      this.db.freelance.find({ userId, status: { $in: OPEN_LEADS } }).select('status').lean(),
      this.clientWork.overview(userId),
      this.growthRecords.goals(userId),
      this.growthRecords.learning(userId),
      this.evidence.skills(userId),
      this.portfolio.health(userId),
      this.resume(userId),
    ]);
    const active = goals.filter((g: any) => g.status === 'active');
    const pace = (s: string) => active.filter((g: any) => g.pace.state === s).length;
    return {
      contacts: { total: contacts, recruiters },
      freelance: {
        leads: leads.length,
        proposalsWaiting: leads.filter((l: any) => l.status === 'proposal_sent').length,
        projects: work.projects.filter((p: any) => ['planned', 'active', 'on_hold'].includes(p.status)).length,
        overdueInvoices: work.invoices.filter((i: any) => i.totals.state === 'overdue').length,
      },
      goals: { active: active.length, onTrack: pace('on_track'), behind: pace('behind') + pace('overdue'), notMeasured: pace('not_measured'), achieved: goals.filter((g: any) => g.status === 'achieved').length },
      learning: { minutes7d: learning.minutes7d, plannedMinutes: learning.plannedMinutes, inProgress: learning.items.filter((l: any) => l.status === 'in_progress').length },
      skills: { total: skills.skills.length, shown: skills.counts.demonstrated + skills.counts.supported, selfReported: skills.counts.self_reported },
      portfolio: { score: health.score, projects: health.projects.length },
      resume,
    };
  }

  /** Skills, learning time, goals and interview practice over a period. */
  async growth(userId: string, days: number) {
    const tz = await this.db.timeZone(userId);
    const today = dayIn(tz);
    const from = shiftDay(today, -(days - 1));
    const since = zonedTime(from, '00:00', tz);
    const [skillItems, goals, learning, interviews, rounds]: any[] = await Promise.all([
      this.db.items.find({ userId, type: 'skill', deletedAt: null, verification: { $in: TRUSTED } }).select('verification verifiedAt createdAt').lean(),
      this.growthRecords.goals(userId),
      this.db.learning.find({ userId, deletedAt: null }).select('title sessions').lean(),
      this.db.interviews.find({ userId, scheduledAt: { $gte: since } }).select('outcome scheduledAt').lean(),
      this.db.preps.find({ userId, mode: 'mock', finishedAt: { $gte: since } }).select('title finishedAt answers').sort({ finishedAt: 1 }).lean(),
    ]);
    // A skill you typed in yourself counts from the day you added it. One that was confirmed later counts from that day.
    const skills = skillGrowth(skillItems.map((s: any) => ({ day: s.verifiedAt ? dayIn(tz, s.verifiedAt) : s.verification === 'user' && s.createdAt ? dayIn(tz, s.createdAt) : null })), from, today);
    const sessions = learning.flatMap((l: any) => (l.sessions ?? []).filter((s: any) => s.at >= since).map((s: any) => ({ day: calendarDay(s.at, tz), value: s.minutes ?? 0 })));
    const now = Date.now();
    const outcome = (f: (i: any) => boolean) => interviews.filter(f).length;
    return {
      periodDays: days,
      from,
      to: today,
      skills,
      learning: { weeks: byWeek(sessions, from, today), minutes: sessions.reduce((n: number, s: any) => n + s.value, 0), sessions: sessions.length },
      goals: goals.filter((g: any) => g.status === 'active' || (g.status === 'achieved' && g.closedAt && g.closedAt >= since)).map((g: any) => ({ id: String(g._id), title: g.title, status: g.status, pct: g.status === 'achieved' ? 100 : g.progress.pct, met: g.progress.met, total: g.progress.total, elapsedPct: g.pace.elapsedPct, state: g.pace.state, daysLeft: g.pace.daysLeft, targetDate: g.targetDate })),
      interviews: {
        total: interviews.length,
        upcoming: outcome((i) => i.outcome === 'pending' && +i.scheduledAt > now),
        waiting: outcome((i) => i.outcome === 'pending' && +i.scheduledAt <= now),
        passed: outcome((i) => i.outcome === 'passed'),
        failed: outcome((i) => i.outcome === 'failed'),
        cancelled: outcome((i) => i.outcome === 'cancelled'),
      },
      practice: rounds.map((r: any) => {
        const last = new Map<number, number>();
        for (const a of r.answers ?? []) last.set(a.questionIndex, a.score ?? 0);
        return { id: String(r._id), title: r.title, day: dayIn(tz, r.finishedAt), answered: last.size, score: last.size ? Math.round(([...last.values()].reduce((n, x) => n + x, 0) / last.size) * 10) / 10 : null };
      }),
    };
  }

  /** The freelance pipeline as it is now, answers to proposals, and hours per week. */
  async business(userId: string, days: number) {
    const tz = await this.db.timeZone(userId);
    const today = dayIn(tz);
    const from = shiftDay(today, -(days - 1));
    const [leads, work, projects]: any[] = await Promise.all([
      this.db.freelance.find({ userId, status: { $ne: 'archived' } }).select('status sentAt history').lean(),
      this.clientWork.overview(userId),
      this.db.clientProjects.find({ userId }).select('time').lean(),
    ]);
    const sent = leads.filter((l: any) => l.sentAt && calendarDay(l.sentAt, tz) >= from);
    const answered = sent.filter(proposalAnswered);
    const hours = projects.flatMap((p: any) => (p.time ?? []).map((t: any) => ({ day: t.date, value: t.hours })));
    return {
      periodDays: days,
      stages: STAGES.map(([label, of]) => ({ label, value: leads.filter((l: any) => of.includes(l.status)).length })),
      leads: leads.length,
      proposals: { sent: sent.length, answered: rateOf(answered.length, sent.length) },
      hours: { weeks: byWeek(hours, from, today).map((w) => ({ ...w, value: roundMoney(w.value, 'USD') })), total: roundMoney(hours.filter((h: any) => h.day >= from && h.day <= today).reduce((n: number, h: any) => n + h.value, 0), 'USD') },
      totals: work.totals,
    };
  }

  /** What was recorded between two days (the second one not included). Used by the weekly and monthly reports. */
  async activity(userId: string, from: string, until: string) {
    const tz = await this.db.timeZone(userId);
    const at = { $gte: zonedTime(from, '00:00', tz), $lt: zonedTime(until, '00:00', tz) };
    const days = { $gte: from, $lt: until };
    const [jobs, applied, held, contacts, skills, achievements, learning, goals, proposals, journal, meetings, invoices, paid, projects]: any[] = await Promise.all([
      this.db.jobs.countDocuments({ userId, createdAt: at }),
      this.db.applications.countDocuments({ userId, deletedAt: null, appliedAt: at }),
      this.db.interviews.countDocuments({ userId, scheduledAt: at, outcome: { $ne: 'cancelled' } }),
      this.db.recruiters.countDocuments({ userId, deletedAt: null, createdAt: at }),
      this.db.items.countDocuments({ userId, type: 'skill', deletedAt: null, verification: { $in: TRUSTED }, $or: [{ verifiedAt: at }, { verifiedAt: null, verification: 'user', createdAt: at }] }),
      this.db.achievements.countDocuments({ userId, deletedAt: null, createdAt: at }),
      this.db.learning.find({ userId, deletedAt: null, $or: [{ completedAt: at }, { sessions: { $elemMatch: { at } } }] }).select('completedAt sessions').lean(),
      this.db.goals.countDocuments({ userId, deletedAt: null, status: 'achieved', closedAt: at }),
      this.db.freelance.countDocuments({ userId, sentAt: at }),
      this.db.journal.countDocuments({ userId, date: days }),
      this.db.meetings.countDocuments({ userId, date: days }),
      this.db.invoices.find({ userId, status: 'sent', issueDate: days }).lean(),
      this.db.invoices.find({ userId, payments: { $elemMatch: { date: days } } }).select('currency payments').lean(),
      this.db.clientProjects.find({ userId, time: { $elemMatch: { date: days } } }).select('time').lean(),
    ]);
    const inside = (d: string) => d >= from && d < until;
    const minutes = learning.flatMap((l: any) => l.sessions ?? []).filter((s: any) => s.at >= at.$gte && s.at < at.$lt).reduce((n: number, s: any) => n + (s.minutes ?? 0), 0);
    const money = new Map<string, { currency: string; invoiced: number; received: number }>();
    const row = (c: string) => money.get(c) ?? money.set(c, { currency: c, invoiced: 0, received: 0 }).get(c)!;
    for (const i of invoices) row(i.currency).invoiced += invoiceTotals(i as InvoiceInput, until).total;
    for (const i of paid) for (const p of i.payments) if (inside(p.date)) row(i.currency).received += p.amount;
    return {
      jobs,
      applied,
      interviews: held,
      contacts,
      skillsConfirmed: skills,
      achievements,
      learningMinutes: minutes,
      learningFinished: learning.filter((l: any) => l.completedAt && l.completedAt >= at.$gte && l.completedAt < at.$lt).length,
      goalsAchieved: goals,
      proposals,
      /** Not given to access tokens. */
      private: {
        journalEntries: journal,
        meetings,
        clientHours: roundMoney(projects.flatMap((p: any) => p.time).filter((t: any) => inside(t.date)).reduce((n: number, t: any) => n + t.hours, 0), 'USD'),
        money: [...money.values()].map((m) => ({ ...m, invoiced: roundMoney(m.invoiced, m.currency), received: roundMoney(m.received, m.currency) })),
      },
    };
  }

  /** How old the newest resume is, and which confirmed facts came after it. */
  private async resume(userId: string) {
    const [newest, facts]: any[] = await Promise.all([
      this.db.resumes.findOne({ userId, deletedAt: null, status: { $ne: 'failed' } }).select('name updatedAt').sort({ updatedAt: -1 }).lean(),
      this.db.items.find({ userId, deletedAt: null, type: { $in: ['experience', 'project', 'education', 'certification', 'skill'] }, verification: { $in: TRUSTED } }).select('verifiedAt createdAt').lean(),
    ]);
    return resumeFreshness(newest ? { name: newest.name, at: newest.updatedAt } : null, facts.map((i: any) => i.verifiedAt ?? i.createdAt));
  }

  /** What would improve how you look to an employer or client: the resume first, then the portfolio. */
  async presenceReview(userId: string) {
    const [resume, health] = await Promise.all([this.resume(userId), this.portfolio.health(userId)]);
    const points: string[] = [];
    if (resume.state === 'none') points.push('There is no resume yet.');
    if (resume.state === 'facts_missing') points.push(`${resume.newerFacts} confirmed ${resume.newerFacts === 1 ? 'fact is' : 'facts are'} newer than your latest resume.`);
    if (resume.state === 'old') points.push(`Your latest resume is ${resume.days} days old.`);
    for (const t of health.todo.slice(0, 2)) points.push(`${t.todo} (${t.projects.slice(0, 3).join(', ')})`);
    return { points, resume, score: health.score };
  }
}
