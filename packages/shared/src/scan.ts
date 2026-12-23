import { z } from 'zod';

/**
 * The daily scan: which lane a listing belongs to, when scans run, and which listings to leave out.
 * The four lanes group the eight location priorities, so a day can be read in four short lists.
 */

// ---------- lanes ----------

export const LANES = ['local', 'remote', 'freelance', 'other'] as const;
export type Lane = (typeof LANES)[number];

/** Kinds that are leads rather than vacancies. A permanent job announced in a post is a vacancy like any other. */
export const LEAD_KINDS = ['freelance'] as const;
const LOCAL = [1, 2, 3];
const REMOTE = [4, 6];

export function laneOf(j: { kind?: string | null; locationTier?: number | null }): Lane {
  if ((LEAD_KINDS as readonly string[]).includes(j.kind ?? '')) return 'freelance';
  const t = j.locationTier ?? 0;
  return t === 7 ? 'freelance' : LOCAL.includes(t) ? 'local' : REMOTE.includes(t) ? 'remote' : 'other';
}

/** The same rule as a database filter. */
export function laneFilter(lane: Lane): Record<string, unknown> {
  if (lane === 'freelance') return { $or: [{ kind: { $in: [...LEAD_KINDS] } }, { locationTier: 7 }] };
  const tier = lane === 'local' ? { $in: LOCAL } : lane === 'remote' ? { $in: REMOTE } : { $nin: [...LOCAL, ...REMOTE, 7] };
  return { kind: { $nin: [...LEAD_KINDS] }, locationTier: tier };
}

// ---------- when scans run ----------

export const RECHECK_HOURS = [1, 2, 3, 4, 6] as const;

export const scanScheduleSchema = z.object({
  /** The full scan, on the person's own clock. */
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 08:00'),
  /** Days without scans: 0 is Sunday. */
  daysOff: z.array(z.number().int().min(0).max(6)).max(6),
  /** Look for new posts again every so many hours. 0: once a day. */
  recheckEvery: z.union([z.literal(0), ...RECHECK_HOURS.map((n) => z.literal(n))]),
  recheckUntil: z.number().int().min(1).max(23),
});
export type ScanSchedule = z.infer<typeof scanScheduleSchema>;

const weekdays = (off: number[]) => {
  const on = [0, 1, 2, 3, 4, 5, 6].filter((d) => !off.includes(d));
  return on.length === 7 ? '*' : on.join(',');
};

/** The hours of the shorter scans after the full one, e.g. 11, 14, 17 and 20. */
export function recheckHours(s: Pick<ScanSchedule, 'time' | 'recheckEvery' | 'recheckUntil'>): number[] {
  if (!s.recheckEvery) return [];
  const out: number[] = [];
  for (let h = Number(s.time.slice(0, 2)) + s.recheckEvery; h <= s.recheckUntil; h += s.recheckEvery) out.push(h);
  return out;
}

export function scanCrons(s: ScanSchedule): { full: string; recheck: string | null } {
  const [h, m] = s.time.split(':').map(Number);
  const dow = weekdays(s.daysOff);
  const hours = recheckHours(s);
  return { full: `${m} ${h} * * ${dow}`, recheck: hours.length ? `0 ${hours.join(',')} * * ${dow}` : null };
}

function numbers(field: string, max: number): number[] | null {
  if (field === '*') return Array.from({ length: max + 1 }, (_, i) => i);
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const m = part.match(/^(\d+)(?:-(\d+))?(?:\/(\d+))?$/);
    if (!m) return null;
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    for (let i = from; i <= to; i += Number(m[3] ?? 1)) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

/** Reads the two rules back into the simple form. Null: the rules were written by hand and say more than the form can. */
export function readScanCrons(full: string, recheck: string | null): ScanSchedule | null {
  const f = full.trim().split(/\s+/);
  if (f.length !== 5 || !/^\d+$/.test(f[0]!) || !/^\d+$/.test(f[1]!) || f[2] !== '*' || f[3] !== '*') return null;
  const on = numbers(f[4]!, 6);
  if (!on?.length || on.some((d) => d > 6)) return null;
  const base = { time: `${f[1]!.padStart(2, '0')}:${f[0]!.padStart(2, '0')}`, daysOff: [0, 1, 2, 3, 4, 5, 6].filter((d) => !on.includes(d)) };
  if (!recheck) return { ...base, recheckEvery: 0, recheckUntil: 21 };
  const r = recheck.trim().split(/\s+/);
  if (r.length !== 5 || r[2] !== '*' || r[3] !== '*') return null;
  const hours = numbers(r[1]!, 23);
  if (!hours?.length) return null;
  const every = hours.length > 1 ? hours[1]! - hours[0]! : hours[0]! - Number(f[1]);
  if (!(RECHECK_HOURS as readonly number[]).includes(every) || hours.some((h, i) => i > 0 && h - hours[i - 1]! !== every)) return null;
  return { ...base, recheckEvery: every as ScanSchedule['recheckEvery'], recheckUntil: hours[hours.length - 1]! };
}

// ---------- what to leave out ----------

export const scanRulesSchema = z.object({
  /** Leave out a new listing that mentions one of these. */
  skipWords: z.array(z.string().trim().min(2).max(60)).max(30),
  /** Leave out a new listing that asks for more years than this. */
  maxYears: z.number().int().min(0).max(40).nullable(),
  /** Leave out a new listing posted longer ago than this. */
  postedWithinDays: z.number().int().min(1).max(90).nullable(),
});
export type ScanRules = z.infer<typeof scanRulesSchema>;
export const NO_SCAN_RULES: ScanRules = { skipWords: [], maxYears: null, postedWithinDays: null };

/** Does the text hold this word or phrase on its own? “Java” is not found in “JavaScript”. */
export function mentions(text: string, phrase: string): boolean {
  const p = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return !!p && new RegExp(`(?<![\\p{L}\\p{N}])${p}(?![\\p{L}\\p{N}])`, 'iu').test(text);
}

/** Why a new listing is left out, or null to keep it. What the listing does not say is never held against it. */
export function leaveOut(j: { title: string; description?: string | null; minYears?: number | null; postedAt?: Date | null }, r: ScanRules, now = new Date()): 'word' | 'years' | 'age' | null {
  if (r.maxYears != null && j.minYears != null && j.minYears > r.maxYears) return 'years';
  if (r.postedWithinDays != null && j.postedAt && +now - +j.postedAt > r.postedWithinDays * 86400_000) return 'age';
  const text = `${j.title}\n${j.description ?? ''}`;
  return r.skipWords.some((w) => mentions(text, w)) ? 'word' : null;
}

// ---------- the daily email ----------

export interface DigestInput {
  lanes: Array<{ title: string; total: number; items: Array<{ id: string; title: string; company: string | null; place: string | null; score: number }> }>;
  due: Array<{ title: string; detail: string | null; link: string; late: boolean }>;
  replies: number;
  /** Alerts the user wants in this email and that are not listed above it already. */
  alerts?: Array<{ title: string; body: string | null; link: string | null }>;
  threshold: number;
  day: string;
  origin: string;
}

/** Plain text, for the person's own inbox. Null when there is nothing to say. */
export function digestText(d: DigestInput): { subject: string; body: string } | null {
  const total = d.lanes.reduce((n, l) => n + l.total, 0);
  const alerts = d.alerts ?? [];
  if (!total && !d.due.length && !d.replies && !alerts.length) return null;
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const subject = [total ? count(total, 'new match', 'new matches') : null, d.due.length ? `${d.due.length} due` : null, d.replies ? count(d.replies, 'reply waiting', 'replies waiting') : null, !total && !d.due.length && !d.replies ? count(alerts.length, 'alert') : null].filter(Boolean).join(', ');
  const out: string[] = [];
  for (const l of d.lanes.filter((x) => x.total)) {
    out.push(`${l.title}: ${l.total} new`);
    for (const j of l.items) out.push(`- ${j.score}%  ${j.title}${j.company ? `, ${j.company}` : ''}${j.place ? ` (${j.place.slice(0, 60)})` : ''}\n  ${d.origin}/job/${j.id}`);
    out.push('');
  }
  if (d.due.length) {
    out.push('Due today');
    for (const i of d.due.slice(0, 12)) out.push(`- ${i.title}${i.detail ? `, ${i.detail}` : ''}${i.late ? ' (late)' : ''}\n  ${d.origin}${i.link}`);
    out.push('');
  }
  if (alerts.length) {
    out.push('Alerts you asked for by email');
    for (const a of alerts.slice(0, 20)) out.push(`- ${a.title}${a.body ? `: ${a.body.slice(0, 160)}` : ''}${a.link ? `\n  ${d.origin}${a.link}` : ''}`);
    out.push('');
  }
  if (d.replies) out.push(`${count(d.replies, 'person is', 'people are')} waiting for your answer: ${d.origin}/inbox`, '');
  out.push(`A match is counted from ${d.threshold}%. The number says how well a listing fits your profile, not your chance of being hired.`, `You switched this email on yourself. Switch it off here: ${d.origin}/automation`);
  return { subject: `CareerOS: ${subject}`, body: out.join('\n') };
}
