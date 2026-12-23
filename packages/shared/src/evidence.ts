/**
 * Evidence rules: what backs a skill, what an achievement may claim, and how a career reads over time.
 * Everything here is deterministic; nothing is guessed or filled in on the user's behalf.
 */
import { extractSkills, mentionsSkill, normalizeSkill } from './skills';
import { figuresIn } from './text';

export const EVIDENCE_KINDS = ['experience', 'project', 'certification', 'achievement', 'document', 'github', 'link', 'email'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

// ---------- dates ----------

/** Months since year 0 for "YYYY", "YYYY-MM" or "YYYY-MM-DD"; a bare year is January (start) or December (end). */
export function monthIndex(d: string | null | undefined, edge: 'start' | 'end' = 'start'): number | null {
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(d ?? '');
  if (!m) return null;
  const month = m[2] ? Number(m[2]) : edge === 'start' ? 1 : 12;
  return month >= 1 && month <= 12 ? Number(m[1]) * 12 + month - 1 : null;
}
const nowIndex = (now: Date) => now.getUTCFullYear() * 12 + now.getUTCMonth();
const fromIndex = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

export interface DatedSpan {
  startDate?: string | null;
  endDate?: string | null;
  current?: boolean | null;
}

/** [start, end] in months, or null when it cannot be known (no start, or ended at an unknown date). */
function interval(s: DatedSpan, now: Date): [number, number] | null {
  const a = monthIndex(s.startDate, 'start');
  const b = s.current ? nowIndex(now) : monthIndex(s.endDate, 'end');
  return a === null || b === null || b < a ? null : [a, Math.min(b, nowIndex(now))];
}

function merge(xs: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [a, b] of xs.filter(([a, b]) => b >= a).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Months covered by the spans. Overlapping spans count once; spans without a known start and end count zero. */
export function coveredMonths(spans: DatedSpan[], now = new Date()): number {
  const xs = spans.map((s) => interval(s, now)).filter((x): x is [number, number] => !!x);
  return merge(xs).reduce((n, [a, b]) => n + (b - a), 0);
}

// ---------- skills ----------

export interface EvidenceSource extends DatedSpan {
  kind: EvidenceKind;
  id: string;
  label: string;
  /** Free text that may mention the skill. */
  text: string;
  /** Skills declared on the record. */
  skills: string[];
}

export type SkillStrength = 'demonstrated' | 'supported' | 'self_reported';

export interface SkillEvidence {
  strength: SkillStrength;
  refs: Array<{ kind: EvidenceKind; id: string; label: string }>;
  /** Length of the roles and projects that mention the skill: an upper bound, not time spent on it. */
  spanMonths: number;
  /** "present", "YYYY-MM", or null when no dated work mentions it. */
  lastUsed: string | null;
}

const WORK: EvidenceKind[] = ['experience', 'project', 'achievement', 'github'];

/** What backs one skill. Pass only sources the user has confirmed. */
export function skillEvidence(skill: string, sources: EvidenceSource[], now = new Date()): SkillEvidence {
  const key = normalizeSkill(skill).toLowerCase();
  const hits = sources.filter((s) => s.skills.some((x) => normalizeSkill(x).toLowerCase() === key) || mentionsSkill(s.text, skill));
  const work = hits.filter((h) => WORK.includes(h.kind));
  const ends = work.map((h) => interval(h, now)?.[1]).filter((x): x is number => x !== undefined);
  return {
    strength: work.length ? 'demonstrated' : hits.length ? 'supported' : 'self_reported',
    refs: hits.map(({ kind, id, label }) => ({ kind, id, label })),
    spanMonths: coveredMonths(work, now),
    lastUsed: work.some((h) => h.current) ? 'present' : ends.length ? fromIndex(Math.max(...ends)) : null,
  };
}

// ---------- achievements ----------

/** Numbers and multipliers that claim something. Years, versions and names like "HL7" are not claims. */
const UNIT = '(?:ms|s|secs?|seconds?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|times|users?|customers?|clients?|requests?|orders?|tickets?|records?|people|members?|engineers?|developers?|designers?|students?|patients?|teams?|projects?|products?|apps?|companies|countries|stores?|sites?|downloads|installs|lakh|crore|million|billion|thousand|hundred)\\b';
const NUM = '\\d(?:[\\d,.]*\\d)?';
const MONEY = `[$₹€£]\\s?${NUM}\\s?(?:(?:k|m|bn|cr|lpa|lakh|crore|million|billion)\\b)?`;
const AMOUNT = `(?:${MONEY}|\\b${NUM}(?:\\s?(?:%|\\+|x\\b|k\\b|m\\b|percent\\b|percentage points\\b|${UNIT})))`;
/** One side of "from 4 s to 1 s". A bare year is a date, not a claim. */
const SIDE = `(?:${AMOUNT}|(?!(?:19|20)\\d\\d\\b)${NUM})`;
const CLAIM_RE = new RegExp(`\\bfrom ${SIDE} to ${SIDE}|${AMOUNT}|\\b(?:doubled|tripled|quadrupled|halved)\\b`, 'gi');

export function claimsIn(text: string): string[] {
  return [...new Set((text.match(CLAIM_RE) ?? []).map((c) => c.replace(/\s+/g, ' ').trim()))];
}

const claimKeys = (s: string) => [...figuresIn(s), ...(s.toLowerCase().match(/\b(?:doubled|tripled|quadrupled|halved)\b/g) ?? [])];

/** Claims in `text` whose numbers do not all appear in `allowed`. */
export function unsupportedClaims(text: string, allowed: string): string[] {
  return claimChecker(allowed)(text);
}
/** The same for many texts: `allowed` is read once, and only when a text has a figure at all. */
export function claimChecker(allowed: string): (text: string) => string[] {
  let ok: Set<string> | undefined;
  return (text) => claimsIn(text).filter((c) => { ok ??= new Set(claimKeys(allowed)); return !claimKeys(c).every((k) => ok!.has(k)); });
}

export interface EvidenceRef {
  kind: EvidenceKind;
  id?: string | null;
  url?: string | null;
  label?: string | null;
}
/** A ref after lookup: `found` is false when the record was deleted. */
export type ResolvedRef = EvidenceRef & { found: boolean };

export interface AchievementMetric {
  claim: string;
  /** Position in evidenceRefs of the proof. */
  evidenceIndex?: number | null;
  /** How the user knows the number, when there is no proof to link. */
  basis?: string | null;
}

export interface AchievementContent {
  title: string;
  situation?: string | null;
  task?: string | null;
  action?: string | null;
  result?: string | null;
  metrics?: AchievementMetric[];
}

export interface EvidenceIssue {
  level: 'error' | 'warning';
  code: string;
  message: string;
}

export type AchievementStrength = 'proven' | 'linked' | 'self_reported';
/** Kinds that show something outside the user's own profile text. */
export const PROOF: EvidenceKind[] = ['document', 'github', 'link', 'email', 'certification'];

/** Check an achievement. An error keeps it a draft, so it is never used in applications. */
export function checkAchievement(a: AchievementContent, refs: ResolvedRef[]): { issues: EvidenceIssue[]; strength: AchievementStrength } {
  const issues: EvidenceIssue[] = [];
  const add = (level: EvidenceIssue['level'], code: string, message: string) => issues.push({ level, code, message });
  if (!a.action?.trim()) add('error', 'missing_action', 'Say what you did.');
  if (!a.result?.trim()) add('error', 'missing_result', 'Say what changed because of it.');
  if (!a.situation?.trim()) add('warning', 'missing_situation', 'Add the situation, so a reader sees why it mattered.');
  if (!a.task?.trim()) add('warning', 'missing_task', 'Add what you were responsible for.');
  const metrics = a.metrics ?? [];
  const text = [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n');
  for (const c of unsupportedClaims(text, metrics.map((m) => m.claim).join('\n'))) {
    add('error', 'number_without_evidence', `“${c}” needs evidence: add it under Numbers with a proof or how you know it, or remove it.`);
  }
  for (const m of metrics) {
    const ref = m.evidenceIndex == null ? null : refs[m.evidenceIndex];
    if (ref?.found) continue;
    if (m.evidenceIndex != null) add('error', 'evidence_missing', `The evidence for “${m.claim}” no longer exists. Link another one.`);
    else if (m.basis?.trim()) add('warning', 'self_reported_metric', `“${m.claim}” rests on your own statement. Be ready to explain it.`);
    else add('error', 'metric_needs_evidence', `Link evidence for “${m.claim}”, or say how you know it.`);
  }
  const found = refs.filter((r) => r.found);
  if (refs.length > found.length) add('warning', 'broken_reference', 'Some linked evidence was deleted.');
  if (!found.length) add('warning', 'no_evidence', 'Nothing is linked as evidence yet.');
  return { issues, strength: found.some((r) => PROOF.includes(r.kind)) ? 'proven' : found.length ? 'linked' : 'self_reported' };
}

export interface AchievementDraft extends AchievementContent {
  situation: string;
  task: string;
  action: string;
  result: string;
  skills: string[];
}

const RESULT = /\b(result(ed|s)?|reduc\w+|increas\w+|improv\w+|cut|sav(ed|ing)|grew|grown|gained|dropped|fell|rose|doubled|tripled|halved|faster|led to|achieved|won|awarded|adopted)\b/i;
const TASK = /\b(needed to|had to|was asked|were asked|goal was|my (job|role|task|goal)|responsible for|tasked|wanted to|aim(ed)? (was|to))\b/i;
const ACTION = /^(?:then |so |after that,? )?(?:i|we)?\s*(?:also |then |first )?(?:built|designed|created|led|wrote|rewrote|developed|introduced|automated|implemented|migrated|launched|organi[sz]ed|trained|negotiated|managed|planned|added|set up|replaced|refactored|coached|mentored|ran|analy[sz]ed|researched|proposed|delivered|worked|fixed|integrated|configured|tested|coordinated|presented)\b/i;

/** Sort a rough note into STAR using its own sentences. Adds no words, numbers or skills of its own. */
export function draftAchievement(note: string): { draft: AchievementDraft; questions: string[] } {
  const sentences = note.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=\S)/).filter(Boolean);
  const p: Record<'situation' | 'task' | 'action' | 'result', string[]> = { situation: [], task: [], action: [], result: [] };
  sentences.forEach((s, i) => {
    if (TASK.test(s)) p.task.push(s);
    else if (ACTION.test(s)) p.action.push(s);
    else if (RESULT.test(s) && i > 0) p.result.push(s);
    else if (p.action.length) p.result.push(s);
    else p.situation.push(s);
  });
  const first = (p.action[0] ?? sentences[0] ?? '').replace(/^(?:i|we)\s+/i, '').replace(/[.!?]+$/, '');
  const title = first.length > 100 ? `${first.slice(0, 100).replace(/\s+\S*$/, '')}…` : first;
  const draft: AchievementDraft = {
    title: title ? title[0].toUpperCase() + title.slice(1) : '',
    situation: p.situation.join(' '),
    task: p.task.join(' '),
    action: p.action.join(' '),
    result: p.result.join(' '),
    metrics: claimsIn(note).map((claim) => ({ claim })),
    skills: extractSkills(note),
  };
  return { draft, questions: achievementQuestions(draft) };
}

/** What to ask next. Questions only; the answers must come from the user. */
export function achievementQuestions(d: AchievementContent): string[] {
  const q: string[] = [];
  if (!d.situation?.trim()) q.push('What was the situation before you started?');
  if (!d.task?.trim()) q.push('What were you asked to do, or responsible for?');
  if (!d.action?.trim()) q.push('What did you do yourself, as opposed to the team?');
  if (!d.result?.trim()) q.push('What changed because of your work? If you do not know, say who would.');
  for (const m of d.metrics ?? []) if (m.evidenceIndex == null && !m.basis?.trim()) q.push(`Where does “${m.claim}” come from? Link a document, repository or page, or say how it was measured.`);
  if (d.result?.trim() && !(d.metrics ?? []).length) q.push('Is there a number you can prove? Leave it out if not.');
  return q;
}

// ---------- timeline ----------

export interface TimelineInput extends DatedSpan {
  id: string;
  type: string;
  title: string;
  organization?: string | null;
  verification?: string | null;
}
export type TimelineEntry<T extends TimelineInput = TimelineInput> = T & { sort: number };

/** Dated entries newest first, undated ones apart, and months between jobs or studies that no entry covers. */
export function buildTimeline<T extends TimelineInput>(xs: T[], now = new Date(), minGapMonths = 4) {
  const entries: Array<TimelineEntry<T>> = [];
  const undated: T[] = [];
  for (const x of xs) {
    const at = x.current ? nowIndex(now) : (monthIndex(x.endDate, 'end') ?? monthIndex(x.startDate, 'start'));
    if (at === null) undated.push(x);
    else entries.push({ ...x, sort: at });
  }
  entries.sort((a, b) => b.sort - a.sort || (monthIndex(b.startDate) ?? 0) - (monthIndex(a.startDate) ?? 0));
  const covered = merge(xs.filter((x) => x.type === 'experience' || x.type === 'education').map((x) => interval(x, now)).filter((x): x is [number, number] => !!x));
  const gaps: Array<{ from: string; to: string; months: number }> = [];
  for (let i = 1; i < covered.length; i++) {
    const months = covered[i][0] - covered[i - 1][1] - 1;
    if (months >= minGapMonths) gaps.push({ from: fromIndex(covered[i - 1][1] + 1), to: fromIndex(covered[i][0] - 1), months });
  }
  return { entries, undated, gaps };
}

/** True when a credential's expiry month has passed. */
export function isExpired(expiresAt: string | null | undefined, now = new Date()): boolean {
  const m = monthIndex(expiresAt, 'end');
  return m !== null && m < nowIndex(now);
}
