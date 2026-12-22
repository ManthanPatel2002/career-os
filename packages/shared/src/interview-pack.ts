/**
 * What to look at before one interview, put together from the user's own records: the job post, the company facts they
 * kept, their achievements and the question bank. Nothing is made up, and a part without records says so.
 */
import { INTERVIEW_BANK, isSoftwareWork, pickQuestions, type BankQuestion } from './interview-bank';
import { tokenize } from './text';

/** Questions about the skills a job names, one per skill first. General questions belong to the mock interview. */
export function skillQuestions(p: { jobSkills: string[]; mySkills: string[]; count: number }): BankQuestion[] {
  return pickQuestions({ topics: [], jobSkills: p.jobSkills, mySkills: p.mySkills, difficulty: 'mixed', count: p.count * 3 + 6 })
    .filter((q) => !['HR', 'Behavioral'].includes(q.topic) && q.category !== 'system_design')
    .slice(0, p.count);
}

const tasksOf = (responsibilities: string[]) => responsibilities.map((r) => r.trim().replace(/[.;,]+$/, '')).filter((r) => r.split(/\s+/).length >= 4 && r.length <= 220);

/** Questions about the tasks a post names, for posts that name no skill CareerOS knows. The first task is left for the exercise. */
export const taskQuestions = (responsibilities: string[], count: number): BankQuestion[] =>
  tasksOf(responsibilities)
    .slice(1, count + 1)
    .map((t) => ({ topic: 'From the job post', category: 'behavioral', difficulty: 'medium', question: `The post says: “${t}”. Tell me about a time you did this or something close to it.`, keyPoints: ['where and when', 'what you did yourself', 'what changed because of it'] }));

/**
 * One larger exercise. For software work a design task from the bank, the one closest to the post. For other work a task the
 * post itself names. Null when the post names none.
 */
export function exerciseFor(i: { skills: string[]; text: string; responsibilities: string[] }): { question: BankQuestion; from: 'bank' | 'post' } | null {
  if (isSoftwareWork(i.skills)) {
    const words = new Set(tokenize(i.text));
    const near = (q: BankQuestion) => new Set(tokenize([q.question, ...q.keyPoints].join(' ')).filter((w) => w.length > 4 && words.has(w))).size;
    const best = INTERVIEW_BANK.filter((q) => q.category === 'system_design')
      .map((q) => ({ q, n: near(q) }))
      .sort((a, b) => b.n - a.n)[0];
    return best ? { question: best.q, from: 'bank' } : null;
  }
  const [task] = tasksOf(i.responsibilities);
  return task
    ? { question: { topic: 'Work example', category: 'case', difficulty: 'medium', question: `How would you handle this part of the job: “${task}”? Say your steps, what could go wrong, and how you would check the result.`, keyPoints: ['your first step', 'what could go wrong', 'how you check the result', 'who you involve'] }, from: 'post' }
    : null;
}

const LEVEL = /\b((?<!\b(?:your|our|their|my|its) )own(?:ing)? (?:the|our|end|services?|features?|projects?|products?|systems?|delivery)|ownership|end[- ]to[- ]end|independently|autonomously|(?:minimal|little|without) supervision|mentor(?:ing)?|lead(?:ing)? (?:a|an|the|our|projects?|teams?|technical|design)|take (?:charge|responsibility))/i;
/** Sentences of a post that say how much ownership it wants, quoted as they stand. Years are read on their own. */
export function levelQuotes(text: string, limit = 2): string[] {
  const parts = text.split(/(?<=[.!?])\s+|\n+/).map((p) => p.replace(/^[\s•*·–-]+/, '').trim());
  return [...new Set(parts.filter((p) => p.length > 12 && LEVEL.test(p)))].slice(0, limit).map((p) => (p.length > 170 ? `${p.slice(0, 169).replace(/\s+\S*$/, '')}…` : p));
}

/** Questions that fit most first talks. Shown as suggestions and marked as such. */
export const GENERAL_ASKS = ['What would a good first three months look like?', 'What is the team working on next?', 'How do you give feedback, and how often?'] as const;

export interface RoundLike {
  id: string;
  applicationId?: string | null;
  company?: string | null;
  title?: string | null;
  scheduledAt?: Date | string | null;
  outcome?: string | null;
  rounds?: number | null;
  feedback?: string | null;
}
export interface RoundInfo {
  /** Which logged interview with this employer about this role it is. */
  n: number;
  /** How many there are: what they said, or null when nobody said. */
  of: number | null;
  /** The round before it with written feedback. */
  feedbackFrom: { id: string; n: number } | null;
}
/** Interviews about the same application, or the same role at the same company, counted in order. Cancelled ones do not count. */
export function roundsOf(list: RoundLike[]): Map<string, RoundInfo> {
  const key = (r: RoundLike) => (r.applicationId ? `a:${r.applicationId}` : r.company ? `c:${r.company.toLowerCase().trim()}|${(r.title ?? '').toLowerCase().trim()}` : `i:${r.id}`);
  const groups = new Map<string, RoundLike[]>();
  for (const r of list) if (r.outcome !== 'cancelled') groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  const out = new Map<string, RoundInfo>();
  for (const g of groups.values()) {
    const sorted = [...g].sort((a, b) => (a.scheduledAt ? +new Date(a.scheduledAt) : Infinity) - (b.scheduledAt ? +new Date(b.scheduledAt) : Infinity));
    const said = Math.max(0, ...sorted.map((r) => r.rounds ?? 0));
    sorted.forEach((r, i) => {
      const before = sorted.slice(0, i).map((x, k) => ({ x, n: k + 1 })).reverse().find((p) => p.x.feedback?.trim());
      out.set(r.id, { n: i + 1, of: said >= sorted.length ? said : null, feedbackFrom: before ? { id: before.x.id, n: before.n } : null });
    });
  }
  return out;
}

// ---------- calendar file ----------

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
/** Lines of a calendar file are at most 75 bytes long; the rest goes on the next line after a space. */
function fold(line: string): string {
  const bytes = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (bytes.encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
    }
    cur += ch;
  }
  return [...out, cur].join('\r\n ');
}
export interface CalendarEvent {
  id: string;
  title: string;
  start: Date;
  minutes: number;
  place?: string | null;
  url?: string | null;
  notes?: string | null;
  updatedAt?: Date | null;
}
/** One event as an iCalendar file. The same interview keeps its number, so a second download replaces the first in the calendar. */
export function calendarFile(e: CalendarEvent, now = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CareerOS//Interviews//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:interview-${e.id}@careeros.local`,
    `DTSTAMP:${stamp(now)}`,
    `SEQUENCE:${Math.floor(+(e.updatedAt ?? now) / 1000)}`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(new Date(+e.start + e.minutes * 60_000))}`,
    `SUMMARY:${esc(e.title)}`,
    e.place && `LOCATION:${esc(e.place)}`,
    e.url && `URL:${e.url}`,
    e.notes && `DESCRIPTION:${esc(e.notes)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR',
  ].filter((l): l is string => !!l);
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
