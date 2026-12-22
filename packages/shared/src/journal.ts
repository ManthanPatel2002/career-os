/**
 * Work journal rules (v3 M7): reading pasted meeting notes, a week in numbers, review drafts and promotion areas.
 * Everything is worked out from recorded entries, in the user's own words. Nothing is rated and nothing is filled in.
 */
import { COMPETENCIES } from './competencies';
import { PROMOTION_AREAS, REVIEW_TYPES, withoutMarks, type JournalKind, type PromotionArea, type ReviewType } from './constants';
import { claimsIn, unsupportedClaims } from './evidence';
import { extractSkills } from './skills';

// ---------- Meeting notes ----------

export interface ParsedMeeting {
  title: string;
  date: string | null;
  participants: string[];
  notes: string;
  decisions: string[];
  actions: Array<{ text: string; owner: string | null; dueAt: string | null }>;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const pad = (n: number | string) => String(n).padStart(2, '0');
const real = (y: string, m: number | string, d: string): string | null => {
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(+t) && t.toISOString().startsWith(iso) ? iso : null;
};

/** A full date in a line, with where it stands. 03/04/2026 is left alone: it can mean two different days. */
export function dateIn(line: string): { iso: string; raw: string } | null {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(line);
  if (iso) return wrap(real(iso[1], iso[2], iso[3]), iso[0]);
  const dmy = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH},?\\s+(\\d{4})\\b`, 'i').exec(line);
  if (dmy) return wrap(real(dmy[3], MONTHS.indexOf(dmy[2].toLowerCase()) + 1, dmy[1]), dmy[0]);
  const mdy = new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i').exec(line);
  return mdy ? wrap(real(mdy[3], MONTHS.indexOf(mdy[1].toLowerCase()) + 1, mdy[2]), mdy[0]) : null;
}
const wrap = (iso: string | null, raw: string) => (iso ? { iso, raw } : null);

type Part = 'notes' | 'participants' | 'decisions' | 'actions';
const HEADS: Array<[Part, RegExp]> = [
  ['participants', /^(?:participants?|attendees?|present|people)$/i],
  ['decisions', /^(?:(?:key )?decisions?(?: made)?|decided|agreed)$/i],
  ['actions', /^(?:actions?(?: items?)?|to[- ]?dos?|next steps|follow[- ]?ups?)$/i],
  ['notes', /^(?:notes?|discussion|agenda|summary|minutes)$/i],
];
const headOf = (s: string): Part | null => HEADS.find(([, re]) => re.test(s.trim()))?.[0] ?? null;
const unbullet = (s: string) => s.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').replace(/^\[[ xX]?\]\s*/, '').trim();
const people = (s: string) => s.split(/[,;]|\band\b/).map((x) => x.trim().replace(/[.:]$/, '')).filter((x) => x.length > 1 && x.length <= 80);

const VERB = /^(?:tell|ask|remind|get|let|help|want|need|have|invite|allow|teach|train|convince|try|remember|plan|continue|agree|decide)\b/i;

/**
 * `me` are the names that mean the user, so that "Asha: send the file" is Asha's action and "Me: …" is the user's. When the
 * notes list who was there, only those people can own an action: "Budget: ask finance" has no owner called Budget.
 */
function action(raw: string, me: string[], present: string[]): ParsedMeeting['actions'][number] {
  let text = unbullet(raw);
  const due = dateIn(text);
  if (due) text = text.replace(new RegExp(`\\s*[,(–-]*\\s*(?:(?:due|by|until|before|on)\\s*:?\\s*)*${due.raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)?`, 'i'), '').trim();
  const self = [...me, 'me', 'i', 'myself'].map((n) => n.toLowerCase());
  const known = present.flatMap((p) => [p.toLowerCase(), p.toLowerCase().split(' ')[0]]);
  let owner: string | null = null;
  const m = /^@?([A-Z][\p{L}'’.-]*(?: [A-Z][\p{L}'’.-]*){0,2})(?:\s*:|\s+[-–]|(?=\s+to [a-z]))\s*(.+)$/u.exec(text);
  if (m && !VERB.test(m[1]) && (self.includes(m[1].toLowerCase()) || !known.length || known.includes(m[1].toLowerCase()))) {
    owner = self.includes(m[1].toLowerCase()) ? null : m[1];
    text = m[2].replace(/^to /, '');
  }
  return { text: text.charAt(0).toUpperCase() + text.slice(1), owner, dueAt: due?.iso ?? null };
}

/**
 * Sort pasted meeting notes by their own headings ("Attendees", "Decisions", "Action items"). A line that fits nowhere stays
 * in the notes, so nothing is lost. The user looks at the result before it is saved.
 */
export function parseMeetingNotes(input: string, me: string[] = []): ParsedMeeting {
  const out: ParsedMeeting = { title: '', date: null, participants: [], notes: '', decisions: [], actions: [] };
  const notes: string[] = [];
  let part: Part = 'notes';
  for (const line of input.replace(/\r/g, '').split('\n')) {
    const bare = line.replace(/^#+\s*/, '').replace(/\*\*|__/g, '').trim();
    if (!bare) {
      if (part === 'notes') notes.push('');
      if (part === 'participants' && out.participants.length) part = 'notes';
      continue;
    }
    const colon = /^([\p{L} -]{2,24}):\s*(.*)$/u.exec(unbullet(bare));
    const head = headOf(bare.replace(/:$/, '')) ?? (colon ? headOf(colon[1]) : null);
    if (head) {
      const rest = colon && headOf(colon[1]) ? colon[2] : '';
      // "Decision: …" and "Action: …" on one line do not open a section.
      const single = rest && /^(?:decision|action|to[- ]?do)$/i.test(colon![1]);
      // "Attendees: Asha, Ben" is complete on its line; what follows is something else.
      if (!single) part = head === 'participants' && rest ? 'notes' : head;
      if (rest) add(head, rest);
      continue;
    }
    if (colon && /^(?:date|when)$/i.test(colon[1]) && dateIn(colon[2])) {
      out.date ??= dateIn(colon[2])!.iso;
      continue;
    }
    if (colon && /^(?:title|subject|meeting|topic)$/i.test(colon[1]) && !out.title) {
      out.title = colon[2].slice(0, 200);
      continue;
    }
    if (!out.title && !notes.some(Boolean) && part === 'notes' && !/^\s*[-*•]/.test(line)) {
      const d = dateIn(bare);
      out.date ??= d?.iso ?? null;
      out.title = (d ? bare.replace(d.raw, '').replace(/^[\s,–(-]+|[\s,–()-]+$/g, '') : bare).slice(0, 200);
      continue;
    }
    // A new Markdown heading that is none of ours ends the section before it.
    if (/^#+\s/.test(line)) part = 'notes';
    add(part, /^\s*[-*•\d[]/.test(line) && part === 'notes' ? line.trimEnd() : bare);
  }
  function add(to: Part, text: string) {
    if (to === 'participants') out.participants.push(...people(unbullet(text)));
    else if (to === 'decisions') out.decisions.push(unbullet(text));
    else if (to === 'actions') out.actions.push(action(text, me, out.participants));
    else notes.push(text);
  }
  out.participants = [...new Set(out.participants)].slice(0, 40);
  out.decisions = out.decisions.filter((d) => d.length > 1).slice(0, 50);
  out.actions = out.actions.filter((a) => a.text.length > 1).slice(0, 50);
  out.notes = notes.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return out;
}

// ---------- Records ----------

export type WorkKind = 'journal' | 'meeting' | 'achievement' | 'goal' | 'learning' | 'certification' | 'experience' | 'project';

/** One recorded piece of work, whatever collection it comes from. */
export interface WorkRecord {
  kind: WorkKind;
  id: string;
  /** Journal kind, `decision` for a meeting decision, otherwise the same as `kind`. */
  type: JournalKind | WorkKind;
  date: string | null;
  text: string;
  result?: string | null;
  skills?: string[];
  /** Something outside the user's own words is linked. */
  proof?: boolean;
}

const full = (r: WorkRecord) => [r.text, r.result].filter(Boolean).join(' ');
const stop = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
export const recordLine = (r: WorkRecord) => [stop(r.text), r.result && stop(r.result)].filter(Boolean).join(' ').replace(/\s+/g, ' ');

const DELIVERED: WorkRecord['type'][] = ['accomplishment', 'outcome', 'project', 'achievement'];

// ---------- A week ----------

export interface WeekSummary {
  entries: number;
  byKind: Partial<Record<JournalKind, number>>;
  /** Work without a recorded result. */
  withoutResult: string[];
  /** Figures without a linked proof. */
  unproven: string[];
  skills: string[];
}

export function weekSummary(entries: Array<{ id: string; kind: JournalKind; text: string; result?: string | null; skills?: string[]; proof?: boolean }>): WeekSummary {
  const byKind: WeekSummary['byKind'] = {};
  for (const e of entries) byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
  const count = new Map<string, number>();
  for (const s of entries.flatMap((e) => e.skills ?? [])) count.set(s, (count.get(s) ?? 0) + 1);
  return {
    entries: entries.length,
    byKind,
    withoutResult: entries.filter((e) => DELIVERED.includes(e.kind) && !e.result?.trim()).map((e) => e.id),
    unproven: [...new Set(entries.filter((e) => !e.proof).flatMap((e) => claimsIn(`${e.text} ${e.result ?? ''}`)))],
    skills: [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s),
  };
}

// ---------- Promotion areas ----------

const shows = (key: string) => COMPETENCIES.find((c) => c.key === key)!.shows;
const SCOPE = /\b(responsib(?:le|ility) for|in charge of|accountable for|own(?:ed|er of)?\b|took over|head of|on[- ]call|budget of)\b/i;

const AREA: Record<Exclude<PromotionArea, 'next_level'>, (r: WorkRecord) => boolean> = {
  scope: (r) => ['experience', 'project'].includes(r.type) || SCOPE.test(full(r)),
  impact: (r) => DELIVERED.includes(r.type) && !!r.result?.trim(),
  leadership: (r) => shows('leadership').test(full(r)),
  depth: (r) => ['decision', 'problem'].includes(r.type) || shows('design').test(full(r)),
  cross_team: (r) => r.type === 'collaboration' || shows('stakeholders').test(full(r)),
};

export interface Expectation {
  text: string;
  refs: Array<{ kind: string; id: string }>;
}
export interface PromotionRow {
  key: PromotionArea;
  label: string;
  ask: string;
  records: WorkRecord[];
}

/**
 * Records that fit each area, newest first. It sorts what is recorded; it does not judge whether it is enough.
 * A decision of a meeting is not taken for the user's own work; it can still be linked by hand.
 */
export function promotionAreas(records: WorkRecord[], expectations: Expectation[] = []): PromotionRow[] {
  const chosen = new Set(expectations.flatMap((e) => e.refs.map((r) => `${r.kind}:${r.id}`)));
  const newest = [...records].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return (Object.keys(PROMOTION_AREAS) as PromotionArea[]).map((key) => ({ key, ...PROMOTION_AREAS[key], records: newest.filter((r) => (key === 'next_level' ? chosen.has(`${r.kind}:${r.id}`) : r.kind !== 'meeting' && AREA[key](r))) }));
}

const COMMON = new Set('able about across after also and any are been being both can could does done each ensure for from good have help high how into level make more most must need other our over own should some such that the their them then these they this those through under used using very well what when where which while who will with within work working would you your team teams'.split(' '));
const stem = (w: string) => w.replace(/(?:ations?|ings?|ments?|ed|es|s|e)$/, '');
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !COMMON.has(w)).map(stem));

/** Records that share a skill or at least two telling words with an expectation. Suggestions only: the user picks. */
export function suggestFor(expectation: string, records: WorkRecord[], max = 3): WorkRecord[] {
  const want = words(expectation);
  const skills = new Set(extractSkills(expectation));
  return records
    .map((r) => {
      const have = words(full(r));
      const same = [...want].filter((w) => have.has(w)).length;
      const skill = (r.skills ?? []).filter((s) => skills.has(s)).length;
      return { r, same, skill, score: same + skill * 2 };
    })
    .filter((x) => x.skill > 0 || x.same >= Math.min(2, want.size))
    .sort((a, b) => b.score - a.score || (b.r.date ?? '').localeCompare(a.r.date ?? ''))
    .slice(0, max)
    .map((x) => x.r);
}

// ---------- Review drafts ----------

export interface ReviewSource {
  n: number;
  kind: WorkKind;
  id: string;
  date: string | null;
  text: string;
}
export interface ReviewSection {
  key: string;
  title: string;
  points: Array<{ text: string; refs: number[] }>;
  /** Records that fit but were left out for length. */
  left: number;
}
export interface ReviewDraft {
  title: string;
  sections: ReviewSection[];
  sources: ReviewSource[];
  /** What the records do not show, so the user can add it before the review does. */
  missing: string[];
}

/** An objective or an open step, as a sentence that is true today. */
export interface PlanLine {
  id: string;
  text: string;
  open: string[];
}

const SECTION: Record<string, { title: string; types: WorkRecord['type'][]; empty: string }> = {
  delivered: { title: 'What I delivered', types: DELIVERED, empty: 'No accomplishments or outcomes are recorded.' },
  problems: { title: 'Problems I solved', types: ['problem'], empty: 'No solved problems are recorded.' },
  decisions: { title: 'Decisions', types: ['decision'], empty: 'No decisions are recorded.' },
  people: { title: 'Working with others', types: ['collaboration'], empty: 'Nothing about working with others is recorded.' },
  goals: { title: 'Objectives', types: ['goal'], empty: 'No objectives belong to this period.' },
  learning: { title: 'What I learned', types: ['learning', 'certification'], empty: 'Nothing learned is recorded.' },
  hard: { title: 'What was hard', types: ['challenge'], empty: 'No challenges are recorded. Reviews often ask for one.' },
};
const LAYOUT: Record<Exclude<ReviewType, 'promotion'>, string[]> = {
  self_assessment: ['delivered', 'problems', 'people', 'goals', 'learning', 'hard', 'next'],
  quarterly: ['delivered', 'goals', 'decisions', 'hard', 'next'],
  annual: ['delivered', 'problems', 'decisions', 'people', 'goals', 'learning', 'hard', 'next'],
  achievements: ['delivered', 'problems'],
  growth_plan: ['goals', 'learning', 'hard', 'next'],
};
const MAX_POINTS = 12;

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Whole months inside the period in which nothing was written. */
function silentMonths(dates: string[], from: string, to: string): string[] {
  const have = new Set(dates.map((d) => d.slice(0, 7)));
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)) + (from.slice(8, 10) === '01' ? 0 : 1); ; m++) {
    if (m > 12) {
      y++;
      m = 1;
    }
    const key = `${y}-${pad(m)}`;
    if (key >= to.slice(0, 7)) return out;
    if (!have.has(key)) out.push(`${MONTH_NAMES[m - 1]} ${y}`);
  }
}

export function buildReview(input: { type: ReviewType; from: string; to: string; records: WorkRecord[]; goals?: PlanLine[]; next?: string[]; expectations?: Expectation[] }): ReviewDraft {
  const { type, from, to, goals = [], expectations = [] } = input;
  // The same step can stand in a goal and in a meeting.
  const next = [...new Map((input.next ?? []).map((x) => [x.trim().toLowerCase().replace(/[.\s]+$/, ''), x])).values()];
  const records: WorkRecord[] = [...input.records.filter((r) => !r.date || (r.date.slice(0, 10) >= from && r.date.slice(0, 10) <= to) || ['experience', 'project'].includes(r.type)), ...goals.map((g): WorkRecord => ({ kind: 'goal', id: g.id, type: 'goal', date: null, text: g.text }))];
  const sources: ReviewSource[] = [];
  const cite = (r: WorkRecord) => {
    const known = sources.find((s) => s.kind === r.kind && s.id === r.id && s.text === recordLine(r));
    if (known) return known.n;
    sources.push({ n: sources.length + 1, kind: r.kind, id: r.id, date: r.date?.slice(0, 10) ?? null, text: recordLine(r) });
    return sources.length;
  };
  // A stated result says more than a list of tasks, and a proof more than a claim.
  const weight = (r: WorkRecord) => (r.result?.trim() ? 2 : 0) + (r.kind === 'achievement' ? 1 : 0) + (r.proof ? 1 : 0);
  const section = (key: string, title: string, rs: WorkRecord[]): ReviewSection => {
    const sorted = [...rs].sort((a, b) => weight(b) - weight(a) || (b.date ?? '').localeCompare(a.date ?? ''));
    return { key, title, points: sorted.slice(0, MAX_POINTS).map((r) => ({ text: recordLine(r), refs: [cite(r)] })), left: Math.max(0, sorted.length - MAX_POINTS) };
  };
  const missing: string[] = [];
  const sections: ReviewSection[] = [];
  if (type === 'promotion') {
    for (const a of promotionAreas(records, expectations)) {
      if (a.key === 'next_level') {
        const by = new Map(records.map((r) => [`${r.kind}:${r.id}`, r]));
        const points = expectations.flatMap((e) => {
          const rs = e.refs.map((r) => by.get(`${r.kind}:${r.id}`)).filter((r): r is WorkRecord => !!r);
          if (!rs.length) missing.push(`Nothing is linked to “${e.text}”.`);
          return rs.length ? [{ text: `${stop(e.text).replace(/\.$/, ':')} ${rs.map(recordLine).join(' ')}`, refs: rs.map(cite) }] : [];
        });
        if (!expectations.length) missing.push('Add what your employer expects at the next level, so that your examples can answer it.');
        sections.push({ key: a.key, title: a.label, points, left: 0 });
      } else {
        sections.push(section(a.key, a.label, a.records));
        if (!a.records.length) missing.push(`${a.label}: no example yet. ${a.ask}`);
      }
    }
  } else {
    for (const key of LAYOUT[type]) {
      if (key === 'next') {
        sections.push({ key, title: 'What comes next', points: next.slice(0, MAX_POINTS).map((text) => ({ text: stop(text), refs: [] })), left: Math.max(0, next.length - MAX_POINTS) });
        if (!next.length) missing.push('No open steps for the next period. Add some to a goal.');
        continue;
      }
      const s = SECTION[key];
      const rs = records.filter((r) => s.types.includes(r.type));
      sections.push(section(key, s.title, rs));
      if (!rs.length) missing.push(s.empty);
    }
  }
  const mine = records.filter((r) => r.kind === 'journal');
  const bare = mine.filter((r) => DELIVERED.includes(r.type) && !r.result?.trim()).length;
  if (bare) missing.push(`${bare} ${bare === 1 ? 'entry says' : 'entries say'} what you did but not what changed.`);
  const figures = [...new Set(records.filter((r) => ['journal', 'meeting'].includes(r.kind) && !r.proof).flatMap((r) => claimsIn(full(r))))];
  if (figures.length) missing.push(`Be ready to show where ${figures.length === 1 ? 'this figure comes' : 'these figures come'} from: ${figures.slice(0, 5).join(', ')}.`);
  const silent = silentMonths(mine.map((r) => r.date ?? ''), from, to);
  if (mine.length && silent.length) missing.push(`The journal has nothing for ${silent.slice(0, 6).join(', ')}${silent.length > 6 ? ` and ${silent.length - 6} more months` : ''}.`);
  return { title: `${REVIEW_TYPES[type].label}, ${longDate(from)} to ${longDate(to)}`, sections, sources, missing };
}

const longDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${iso.slice(0, 4)}`;

/** The draft as Markdown. Marks like [3] point at the sources, which are listed apart from the text. */
export function reviewText(d: Pick<ReviewDraft, 'sections'>): string {
  return d.sections
    .filter((s) => s.points.length)
    .map((s) => `## ${s.title}\n\n${s.points.map((p) => `- ${p.text}${p.refs.map((r) => ` [${r}]`).join('')}`).join('\n')}${s.left ? `\n\n(${s.left} more in the records)` : ''}`)
    .join('\n\n');
}

/** Figures in an edited draft that no source contains, and marks that point at nothing. */
export function checkReviewText(text: string, sources: ReviewSource[]): string[] {
  const out: string[] = [];
  const figures = unsupportedClaims(withoutMarks(text), sources.map((s) => s.text).join('\n'));
  if (figures.length) out.push(`Not in your records: ${figures.slice(0, 6).join(', ')}.`);
  const lost = [...new Set((text.match(/\[\d+\]/g) ?? []).filter((m) => !sources.some((s) => `[${s.n}]` === m)))];
  if (lost.length) out.push(`${lost.join(', ')} ${lost.length === 1 ? 'points' : 'point'} at no source.`);
  return out;
}
