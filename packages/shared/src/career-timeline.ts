/**
 * Career timeline (redesign R4): what backs each entry, role changes that follow from the dates, and the checks beside it.
 * The checks say what is missing or does not fit. They fill nothing in and rate nothing.
 */
import { MILESTONE_LABELS, type MilestoneKind } from './constants';
import { PROOF, isExpired, monthIndex, type AchievementStrength, type ResolvedRef, type TimelineInput } from './evidence';

export type Backing = 'verified' | 'demonstrated' | 'self_reported';

/** What an entry rests on. An imported entry the user has not confirmed is their word at most. */
export function entryBacking(e: { type: string; url?: string | null; source?: string | null; refs: ResolvedRef[]; achievements: AchievementStrength[]; shownProjects: number }): Backing {
  const found = e.refs.filter((r) => r.found);
  if (found.some((r) => r.kind !== 'github' && PROOF.includes(r.kind)) || (e.type === 'certification' && !!e.url)) return 'verified';
  if (found.length || e.shownProjects > 0 || e.achievements.some((s) => s === 'proven') || (e.type === 'project' && (!!e.url || e.source === 'github'))) return 'demonstrated';
  return 'self_reported';
}

export interface CareerItem extends TimelineInput {
  skills?: string[];
  expiresAt?: string | null;
  milestone?: MilestoneKind | null;
  backing?: Backing | null;
}

const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Roles that follow another role at the same employer, with the earlier title. Whether it was a promotion is for the user to say. */
export function roleChanges(items: CareerItem[]): Map<string, string> {
  const roles = items.filter((i) => i.type === 'experience' && monthIndex(i.startDate) !== null).sort((a, b) => monthIndex(a.startDate)! - monthIndex(b.startDate)!);
  const out = new Map<string, string>();
  roles.forEach((r, n) => {
    const before = roles.slice(0, n).reverse().find((x) => same(x.organization, r.organization));
    if (before && !same(before.title, r.title)) out.set(r.id, before.title);
  });
  return out;
}

export interface ProfileCheck {
  ok: boolean;
  key: string;
  text: string;
  /** The entry it is about, when there is one. */
  itemId?: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
/** "2025-01" as "Jan 2025"; a bare year stays a year. */
export function monthName(d: string): string {
  const [y, m] = d.split('-');
  return m ? `${MONTHS[Number(m) - 1] ?? m} ${y}` : y;
}
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function profileChecks(items: CareerItem[], gaps: Array<{ from: string; to: string; months: number }>, now = new Date()): ProfileCheck[] {
  const bad: ProfileCheck[] = [];
  const good: ProfileCheck[] = [];
  const add = (key: string, text: string, itemId?: string) => bad.push({ ok: false, key, text, ...(itemId ? { itemId } : {}) });
  const roles = items.filter((i) => i.type === 'experience');
  const waiting = items.filter((i) => i.verification === 'extracted');
  if (waiting.length) add('unconfirmed', `${n(waiting.length, 'entry was', 'entries were')} imported and not confirmed yet. Until then nothing uses ${waiting.length === 1 ? 'it' : 'them'}.`, waiting.length === 1 ? waiting[0].id : undefined);
  for (const i of items) {
    const a = monthIndex(i.startDate, 'start');
    const b = monthIndex(i.endDate, 'end');
    if (a !== null && b !== null && !i.current && b < a) add('order', `“${i.title}” ends before it starts.`, i.id);
  }
  for (const m of items.filter((i) => i.type === 'milestone' && i.milestone === 'promotion' && i.backing !== 'verified')) add('promotion_proof', `Your promotion${m.startDate ? ` in ${monthName(m.startDate)}` : ''} has no document attached.`, m.id);
  for (const g of gaps.slice(0, 3)) add('gap', `${monthName(g.from)}${g.to === g.from ? '' : ` to ${monthName(g.to)}`} is not covered. Add a course, freelance work or a break if you want.`);
  if (roles.length) {
    const noDates = roles.filter((r) => !r.startDate || (!r.current && !r.endDate));
    const noSkills = roles.filter((r) => !r.skills?.length);
    if (noDates.length) add('role_dates', `${n(noDates.length, 'role has', 'roles have')} no start or end date.`, noDates.length === 1 ? noDates[0].id : undefined);
    if (noSkills.length) add('role_skills', `${n(noSkills.length, 'role names', 'roles name')} no skills used.`, noSkills.length === 1 ? noSkills[0].id : undefined);
    if (!noDates.length && !noSkills.length) good.push({ ok: true, key: 'roles', text: 'All roles have dates and skills.' });
    if (!gaps.length && !noDates.length) good.push({ ok: true, key: 'gap', text: 'No period of four months or more without a role or course.' });
  }
  const certs = items.filter((i) => i.type === 'certification');
  const soon = nowMonths(now) + 2;
  let quiet = certs.some((c) => c.expiresAt);
  for (const c of certs) {
    if (!c.expiresAt) continue;
    if (isExpired(c.expiresAt, now)) add('expired', `“${c.title}” expired in ${monthName(c.expiresAt.slice(0, 7))}.`, c.id);
    else if ((monthIndex(c.expiresAt, 'end') ?? Infinity) <= soon) add('expiring', `“${c.title}” expires in ${monthName(c.expiresAt.slice(0, 7))}.`, c.id);
    else continue;
    quiet = false;
  }
  if (quiet) good.push({ ok: true, key: 'expiry', text: 'Certificate expiry dates are tracked, and none is close.' });
  return [...bad, ...good];
}
const nowMonths = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();

/** The heading of a milestone kind, for lists that also hold older values. */
export const milestoneLabel = (k?: string | null): string => MILESTONE_LABELS[(k ?? 'other') as MilestoneKind] ?? MILESTONE_LABELS.other;
