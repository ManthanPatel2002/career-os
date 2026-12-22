/** Numbers over time, the daily list and report text, worked out from the person's own records. Nothing here estimates. */
import { mondayOf, shiftDay } from './time';

export interface Bucket {
  /** First day of the week, or the month as YYYY-MM. */
  key: string;
  label: string;
  value: number;
}

const short = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });

/** Sums per week from Monday to Sunday. Weeks without anything are there with 0, so a pause is visible. */
export function byWeek(xs: Array<{ day: string; value?: number }>, from: string, to: string): Bucket[] {
  const sums = new Map<string, number>();
  for (const x of xs) if (x.day >= from && x.day <= to) sums.set(mondayOf(x.day), (sums.get(mondayOf(x.day)) ?? 0) + (x.value ?? 1));
  const out: Bucket[] = [];
  for (let d = mondayOf(from); d <= to; d = shiftDay(d, 7)) out.push({ key: d, label: short(d, { day: 'numeric', month: 'short' }), value: sums.get(d) ?? 0 });
  return out;
}

export interface SkillFact {
  /** The day the skill was confirmed. Null when CareerOS did not record it. */
  day: string | null;
}

/**
 * How many confirmed skills the profile held at the end of each month. Skills without a date are counted from the start and
 * reported, because placing them in a month would be a guess.
 */
export function skillGrowth(skills: SkillFact[], from: string, to: string): { points: Bucket[]; total: number; undated: number; added: number } {
  const undated = skills.filter((s) => !s.day).length;
  const before = skills.filter((s) => s.day && s.day < from).length;
  let running = undated + before;
  const points: Bucket[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); ) {
    running += skills.filter((s) => s.day && s.day >= from && s.day <= to && s.day.slice(0, 7) === m).length;
    points.push({ key: m, label: short(`${m}-01`, { month: 'short', year: '2-digit' }), value: running });
    const [y, n] = m.split('-').map(Number);
    m = new Date(Date.UTC(y, n, 1)).toISOString().slice(0, 7);
  }
  return { points, total: skills.filter((s) => !s.day || s.day <= to).length, undated, added: running - undated - before };
}

// ---------- the daily list ----------

export type BriefingKind = 'interview' | 'approval' | 'application' | 'reply' | 'contact' | 'client' | 'action' | 'goal' | 'learning' | 'certificate' | 'outcome' | 'automation' | 'matches';
export type BriefingWhen = 'now' | 'overdue' | 'today' | 'tomorrow' | 'soon' | 'open';

export interface BriefingCandidate {
  id: string;
  kind: BriefingKind;
  title: string;
  detail?: string | null;
  link: string;
  /** The day it is due. Null: it waits without a date. */
  day?: string | null;
  /** It can be ticked off from the list. Everything else has to be opened. */
  tick?: boolean;
}
export interface BriefingItem extends BriefingCandidate {
  when: BriefingWhen;
}

const WHEN: BriefingWhen[] = ['now', 'overdue', 'today', 'tomorrow', 'open', 'soon'];
/** What cannot be moved comes first within the same day. */
const KIND: BriefingKind[] = ['interview', 'approval', 'reply', 'client', 'application', 'contact', 'action', 'outcome', 'goal', 'certificate', 'learning', 'automation', 'matches'];

/** Most pressing first. An interview today is always at the top. Things more than `ahead` days away are left out. */
export function dailyBriefing(xs: BriefingCandidate[], today: string, ahead = 7): BriefingItem[] {
  const limit = shiftDay(today, ahead);
  const when = (x: BriefingCandidate): BriefingWhen => {
    if (!x.day) return 'open';
    if (x.kind === 'interview' && x.day === today) return 'now';
    return x.day < today ? 'overdue' : x.day === today ? 'today' : x.day === shiftDay(today, 1) ? 'tomorrow' : 'soon';
  };
  return xs
    .filter((x) => !x.day || x.day <= limit)
    .map((x) => ({ ...x, when: when(x) }))
    .sort((a, b) => WHEN.indexOf(a.when) - WHEN.indexOf(b.when) || (a.when === 'soon' ? (a.day ?? '').localeCompare(b.day ?? '') : 0) || KIND.indexOf(a.kind) - KIND.indexOf(b.kind) || (a.day ?? '').localeCompare(b.day ?? '') || a.title.localeCompare(b.title));
}

// ---------- resume freshness ----------

export interface ResumeFreshness {
  /** Days since the newest resume was saved. Null: no resume yet. */
  days: number | null;
  name: string | null;
  /** Confirmed facts that were added or confirmed after it. */
  newerFacts: number;
  state: 'none' | 'fresh' | 'facts_missing' | 'old';
}

export const RESUME_OLD_DAYS = 180;

export function resumeFreshness(newest: { name: string; at: Date | string } | null, factDates: Array<Date | string | null | undefined>, now = new Date()): ResumeFreshness {
  if (!newest) return { days: null, name: null, newerFacts: 0, state: 'none' };
  const at = +new Date(newest.at);
  const newerFacts = factDates.filter((d) => d && +new Date(d) > at).length;
  const days = Math.max(0, Math.floor((+now - at) / 86_400_000));
  return { days, name: newest.name, newerFacts, state: newerFacts ? 'facts_missing' : days > RESUME_OLD_DAYS ? 'old' : 'fresh' };
}

/** "3 (2 more than in November)". Says nothing about direction being good or bad. */
export function versus(now: number, before: number, label: string): string {
  const d = now - before;
  return d === 0 ? `the same as in ${label}` : `${Math.abs(d)} ${d > 0 ? 'more' : 'fewer'} than in ${label}`;
}
