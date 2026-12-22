/**
 * Work on a review draft (redesign R4): shorter, more specific, and talking points for a conversation with a manager.
 * A draft is Markdown whose points end in source marks such as [3]. Every mark is kept, and nothing is added that its source
 * does not say.
 */
import { PROMOTION_AREAS, type PromotionArea } from './constants';
import { claimsIn } from './evidence';
import { recordLine, type ReviewSource, type WorkRecord } from './journal';

const MARKS = /(?:\s*\[\d+\])+\s*$/;
const POINT = /^(\s*[-*•]\s+)(.*)$/;
const MORE = /^\(\d+ more in the records\)$/;
const split = (s: string) => s.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=\S)/).filter(Boolean);
const CHANGED = /\b(result|reduc\w+|increas\w+|improv\w+|cut|sav(?:ed|es|ing)|grew|gained|dropped|fell|rose|doubled|tripled|halved|faster|led to|achieved|won|adopted|now|no longer|instead)\b/i;
const KEEP = 4;

/** One point with at most two sentences: what was done, and the sentence that says what changed. */
function short(text: string): string {
  const mark = MARKS.exec(text)?.[0].trim() ?? '';
  const xs = split(text.replace(MARKS, ''));
  if (xs.length < 2) return text;
  const change = xs.slice(1).find((s) => claimsIn(s).length || CHANGED.test(s));
  return [xs[0], change, mark].filter(Boolean).join(' ');
}

/** The same draft with fewer words: the first four points of a section, and two sentences a point. */
export function shortenReview(text: string): { text: string; changed: boolean; left: number } {
  let inSection = 0;
  let left = 0;
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (/^#/.test(line)) inSection = 0;
    if (MORE.test(line.trim())) continue;
    const p = POINT.exec(line);
    if (p) {
      if (++inSection > KEEP) {
        left++;
        continue;
      }
      out.push(`${p[1]}${short(p[2])}`);
    } else out.push(line.trim() && !/^#/.test(line) ? short(line) : line);
  }
  const next = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: next, changed: next !== text.trim(), left };
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Add back what the cited records say and the point leaves out, and the month it happened in. */
export function specifyReview(text: string, sources: ReviewSource[]): { text: string; changed: boolean } {
  const by = new Map(sources.map((s) => [s.n, s]));
  const next = text
    .split('\n')
    .map((line) => {
      const mark = MARKS.exec(line);
      if (!mark || /^#/.test(line)) return line;
      const refs = [...mark[0].matchAll(/\d+/g)].map((m) => by.get(Number(m[0]))).filter((s): s is ReviewSource => !!s);
      let body = line.slice(0, mark.index).trimEnd();
      for (const s of refs) for (const x of split(s.text)) if (!key(body).includes(key(x))) body = `${/[.!?]$/.test(body) ? body : `${body}.`} ${x}`;
      const dates = [...new Set(refs.map((s) => s.date).filter((d): d is string => !!d).map((d) => `${MONTH[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`))];
      const missing = dates.filter((d) => !body.includes(d));
      if (missing.length) body = `${body.replace(/[.]$/, '')} (${missing.slice(0, 2).join(', ')}).`;
      return `${body} ${mark[0].trim()}`;
    })
    .join('\n');
  return { text: next, changed: next !== text };
}

/** The draft as a list of sections, for showing it with its sources beside each point. */
export interface ReviewPart {
  title: string | null;
  points: Array<{ text: string; refs: number[]; bullet: boolean }>;
}
export function reviewParts(text: string): ReviewPart[] {
  const out: ReviewPart[] = [];
  let cur: ReviewPart = { title: null, points: [] };
  const push = () => (cur.title !== null || cur.points.length) && out.push(cur);
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const h = /^#{1,3}\s+(.*)$/.exec(line);
    if (h) {
      push();
      cur = { title: h[1], points: [] };
      continue;
    }
    const p = POINT.exec(line);
    const body = p ? p[2] : line;
    cur.points.push({ text: body.replace(/ ?\[\d+\]/g, '').trim(), refs: [...new Set([...body.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))], bullet: !!p });
  }
  push();
  return out;
}

/** Put new wording into the numbered points of a draft (counted from 0, headings and blank lines left out). Marks stay where they were. */
export function rewordPoints(text: string, words: Map<number, string>): string {
  let i = -1;
  return text
    .split('\n')
    .map((line) => {
      if (!line.trim() || /^\s*#{1,3}\s/.test(line)) return line;
      const next = words.get(++i);
      if (next === undefined) return line;
      const marks = [...line.matchAll(/\[\d+\]/g)].map((m) => m[0]).join(' ');
      return `${POINT.exec(line)?.[1] ?? ''}${next.replace(/\s*\[\d+\]/g, '').replace(/\s+/g, ' ').trim()}${marks ? ` ${marks}` : ''}`;
    })
    .join('\n');
}

/** The draft without source marks and leftovers, for a file that goes to someone else. */
export const withoutSources = (text: string) => text.split('\n').filter((l) => !MORE.test(l.trim())).map((l) => l.replace(/\s*\[\d+\]/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();

/** 0 to 3 bars for how many records fit an area. It counts; it does not judge whether that is enough. */
export const recordBars = (count: number): 0 | 1 | 2 | 3 => (count === 0 ? 0 : count < 3 ? 1 : count < 5 ? 2 : 3);

export interface TalkingPoint {
  kind: 'show' | 'help' | 'ask' | 'plan';
  text: string;
  refs: Array<{ kind: string; id: string; date: string | null }>;
}

const quote = (s: string) => s.replace(/[.\s]+$/, '');

/** What to bring to a one-to-one, from the last weeks of records, open goals and what the next level expects. */
export function talkingPoints(i: { recent: WorkRecord[]; behind: Array<{ id: string; title: string }>; expectations: Array<{ text: string; linked: number }>; target?: string | null; emptyAreas: PromotionArea[] }): TalkingPoint[] {
  const ref = (r: WorkRecord) => [{ kind: r.kind, id: r.id, date: r.date }];
  const newest = [...i.recent].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const weight = (r: WorkRecord) => (r.kind === 'achievement' ? 2 : 0) + (r.proof ? 1 : 0);
  const done = newest.filter((r) => ['accomplishment', 'outcome', 'project', 'problem', 'achievement'].includes(r.type) && r.result?.trim()).sort((a, b) => weight(b) - weight(a));
  const open = i.expectations.filter((e) => !e.linked);
  return [
    ...done.slice(0, 2).map((r): TalkingPoint => ({ kind: 'show', text: `Bring up what changed: ${recordLine(r)}`, refs: ref(r) })),
    ...newest.filter((r) => r.type === 'challenge').slice(0, 2).map((r): TalkingPoint => ({ kind: 'help', text: `Say what is in the way, and what would help: ${recordLine(r)}`, refs: ref(r) })),
    ...i.behind.slice(0, 1).map((g): TalkingPoint => ({ kind: 'plan', text: `“${quote(g.title)}” is behind its date. Agree on a new date or on what to drop.`, refs: [{ kind: 'goal', id: g.id, date: null }] })),
    ...open.slice(0, 2).map((e): TalkingPoint => ({ kind: 'ask', text: `Ask which work would show “${quote(e.text)}”. No example is linked yet.`, refs: [] })),
    ...(i.expectations.length ? [] : [{ kind: 'ask' as const, text: i.target ? `Ask what is expected of a ${i.target}, so that you can collect examples.` : 'Ask what the next level expects, so that you can collect examples.', refs: [] }]),
    ...i.emptyAreas.filter((a) => a !== 'next_level').slice(0, 1).map((a): TalkingPoint => ({ kind: 'ask', text: `Ask for work that shows ${PROMOTION_AREAS[a].label.toLowerCase()}. Your records of the last two years have no example.`, refs: [] })),
  ];
}
