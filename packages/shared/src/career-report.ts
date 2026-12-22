/** Periods and next steps of the career report. Everything comes from the person's own records; nothing here estimates. */
import { mondayOf, shiftDay } from './time';

export type PeriodType = 'weekly' | 'monthly';

export interface ReportPeriod {
  type: PeriodType;
  /** `2026-12` for a month, the Monday `2026-12-14` for a week. */
  key: string;
  from: string;
  /** The first day after the period. */
  until: string;
  /** "December 2026" or "14–20 Dec 2026". */
  label: string;
  /** "December", or "14–20 Dec". */
  short: string;
  /** The period is not over yet. */
  current: boolean;
}

const named = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const nextMonth = (first: string) => {
  const [y, m] = first.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
};

function month(first: string, today: string): ReportPeriod {
  const until = nextMonth(first);
  return { type: 'monthly', key: first.slice(0, 7), from: first, until, label: named(first, { month: 'long', year: 'numeric' }), short: named(first, { month: 'long' }), current: today < until };
}

function week(monday: string, today: string): ReportPeriod {
  const until = shiftDay(monday, 7);
  const last = shiftDay(monday, 6);
  const same = monday.slice(0, 7) === last.slice(0, 7);
  const short = `${named(monday, same ? { day: 'numeric' } : { day: 'numeric', month: 'short' })}–${named(last, { day: 'numeric', month: 'short' })}`;
  return { type: 'weekly', key: monday, from: monday, until, label: `${short} ${last.slice(0, 4)}`, short, current: today < until };
}

/** The period with this key, or the current one without a key. Null: not a period, or one that has not begun. */
export function reportPeriod(type: PeriodType, key: string | undefined, today: string): ReportPeriod | null {
  if (type === 'monthly') {
    if (key && !/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return null;
    const p = month(`${key ?? today.slice(0, 7)}-01`, today);
    return p.from > today ? null : p;
  }
  if (key && (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number.isNaN(Date.parse(`${key}T00:00:00Z`)))) return null;
  const p = week(mondayOf(key ?? today), today);
  return p.from > today ? null : p;
}

/** The same kind of period just before this one. */
export const periodBefore = (p: ReportPeriod, today: string): ReportPeriod => (p.type === 'monthly' ? month(`${shiftDay(p.from, -1).slice(0, 7)}-01`, today) : week(shiftDay(p.from, -7), today));

/** Newest first, back to the day of the first record. */
export function recentPeriods(type: PeriodType, today: string, since: string, max = 12): ReportPeriod[] {
  const out: ReportPeriod[] = [];
  for (let p = reportPeriod(type, undefined, today)!; out.length < max && (out.length === 0 || p.until > since); p = periodBefore(p, today)) out.push(p);
  return out;
}

export interface FocusFacts {
  goals: Array<{ id: string; title: string; state: 'overdue' | 'behind' }>;
  followUpsDue: number;
  repliesWaiting: number;
  achievementsWithoutProof: number;
  /** Lines of the resume and portfolio check, most useful first. */
  presence: string[];
  overdueInvoices: number;
  skillsWithoutProof: number;
  applied: number;
  strongOpen: number;
}
export interface FocusItem {
  text: string;
  href: string;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** At most five things worth doing next, each one a fact from the records. */
export function careerFocus(f: FocusFacts): FocusItem[] {
  const out: FocusItem[] = [];
  if (f.repliesWaiting) out.push({ text: `Answer ${count(f.repliesWaiting, 'person who is', 'people who are')} waiting for your reply`, href: '/inbox' });
  for (const g of f.goals.slice(0, 2)) out.push({ text: `${g.title}: ${g.state === 'overdue' ? 'the date has passed' : 'behind its plan'}`, href: `/goals?open=${g.id}` });
  if (f.followUpsDue) out.push({ text: `Follow up on ${count(f.followUpsDue, 'application')} without an answer`, href: '/applications' });
  if (f.overdueInvoices) out.push({ text: `Ask about ${count(f.overdueInvoices, 'overdue invoice')}`, href: '/freelance' });
  if (f.achievementsWithoutProof) out.push({ text: `Add evidence to ${count(f.achievementsWithoutProof, 'achievement')}`, href: '/evidence' });
  for (const p of f.presence.slice(0, 1)) out.push({ text: p.replace(/\.$/, ''), href: '/portfolio' });
  if (!f.applied && f.strongOpen) out.push({ text: `Look at ${count(f.strongOpen, 'open job')} that fit you well: nothing was sent in this period`, href: '/jobs' });
  if (f.skillsWithoutProof) out.push({ text: `Record where you used ${count(f.skillsWithoutProof, 'skill')} that nothing backs yet`, href: '/skills' });
  return out.slice(0, 5);
}
