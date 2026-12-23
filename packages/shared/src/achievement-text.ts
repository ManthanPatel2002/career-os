/**
 * Wording of achievements (redesign R4): a resume line in four styles, removing a figure that has no proof, sorting by kind,
 * and finding claims in documents that no record supports. Only the user's own words are cut and reordered; none are added.
 */
import type { AchievementCategory } from './constants';
import { claimsIn, claimChecker, unsupportedClaims, type AchievementContent } from './evidence';
import { extractSkills, normalizeSkill, skillKey } from './skills';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tidy = (s: string) => s.replace(/[ \t]{2,}/g, ' ').replace(/ +([.,;:!?)])/g, '$1').replace(/\( /g, '(').replace(/^[ ,;:]+/, '').trim();
const sentences = (s: string) => s.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=\S)/).filter(Boolean);
const bare = (s: string) => s.trim().replace(/[.;,:]+$/, '');
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- Figures ----------

const ABOUT = '(?:about|around|nearly|almost|roughly|approximately|over|at least|up to|more than|less than|fewer than|under|only|some)';
/** Words that name what is counted. "200 customers" keeps the customers; "40%" and "3 hours" go as a whole. */
const COUNTED = /^(\d[\d,.]*\d|\d)\s*\+?\s*(users?|customers?|clients?|requests?|orders?|tickets?|records?|people|members?|engineers?|developers?|designers?|students?|patients?|teams?|projects?|products?|apps?|companies|countries|stores?|sites?|downloads|installs)$/i;

/**
 * Take one figure out of a text, with the small words that lead to it: "cut waiting time by 40%" becomes "cut waiting time".
 * "doubled" and similar words cannot be cut out without leaving nonsense, so such a text comes back unchanged.
 */
export function dropFigure(text: string, claim: string): string {
  const c = claim.trim().replace(/\s+/g, ' ');
  if (!/\d/.test(c)) return text;
  const counted = COUNTED.exec(c);
  const find = esc(c).replace(/ /g, '\\s+');
  const re = counted
    ? new RegExp(`(?:\\b${ABOUT}\\s+)?${find}`, 'gi')
    : new RegExp(`(?:\\b(?:by|to|of|in|for|within|from|at|with|worth)\\s+)?(?:\\b(?:a|an|the)\\s+)?(?:\\b${ABOUT}\\s+)?${find}(?:\\s+(?:a|per|each)\\s+(?:day|week|month|year|hour))?`, 'gi');
  const out = text.replace(re, () => (counted ? counted[2] : ''));
  const t = tidy(out);
  return /^[A-Z]/.test(text.trim()) ? upper(t) : t;
}

/** Figures of a record that nothing backs: no linked proof that still exists, and no word on how the user knows them. */
export function openFigures(a: AchievementContent, found: boolean[]): string[] {
  const text = [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n');
  const metrics = a.metrics ?? [];
  const backed = metrics.filter((m) => (m.evidenceIndex != null && found[m.evidenceIndex]) || m.basis?.trim());
  return unsupportedClaims(text, backed.map((m) => m.claim).join('\n'));
}

// ---------- The resume line ----------

export const LINE_STYLES = ['standard', 'shorter', 'technical', 'manager'] as const;
export type LineStyle = (typeof LINE_STYLES)[number];

/** Openings that can follow a semicolon in lower case. A name or an acronym keeps its capital. */
const PLAIN_START = /^(?:The|A|An|This|These|That|It|They|We|Our|My|Now|As|New|All|Every|Each|People|Customers|Users|Reports|Teams)\b/;
const active = (s: string) => upper(s.replace(/^(?:i|we)(?:\s+(?:also|then|first))?\s+/i, '').trim());
const joinTwo = (a: string, b: string) => (!a ? b : !b ? a : PLAIN_START.test(b) ? `${a}; ${b.charAt(0).toLowerCase()}${b.slice(1)}` : `${a}. ${b}`);
/** The first part of a long sentence, cut where a new thought starts. */
function clause(s: string, max: number): string {
  if (s.length <= max) return s;
  const at = [...s.matchAll(/,\s| so that | which | because | while | and (?=\w+ed\b)/g)].map((m) => m.index).filter((i) => i >= 20 && i <= max);
  return at.length ? bare(s.slice(0, at[at.length - 1])) : s;
}

/**
 * One line for a resume, from the Action and the Result. Figures without proof are left out. `manager` starts with the result,
 * `technical` names the skills of the record, `shorter` keeps one thought of each.
 */
export function achievementLine(a: AchievementContent & { skills?: string[] }, style: LineStyle = 'standard', open: string[] = []): string {
  const clean = (s?: string | null) => open.reduce((t, c) => dropFigure(t, c), s ?? '');
  const action = sentences(clean(a.action)).map((s) => bare(active(s))).filter(Boolean);
  const result = sentences(clean(a.result)).map((s) => bare(upper(s))).filter(Boolean);
  if (!action.length && !result.length) return '';
  const stop = (s: string) => (s ? `${bare(s)}.` : '');
  if (style === 'shorter') {
    const what = clause(action[0] ?? '', 80);
    const then = clause(result[0] ?? '', 80);
    const both = joinTwo(what, then);
    return stop(both.length <= 150 || !what || !then ? both : what);
  }
  if (style === 'manager') return stop(result.length ? [result.join('. '), action.join('. ')].filter(Boolean).join('. ') : action.join('. '));
  const base = joinTwo(action.join('. '), result.join('. '));
  if (style === 'standard') return stop(base);
  const said = new Set(extractSkills(base).map(skillKey));
  const more = [...new Set((a.skills ?? []).map(normalizeSkill))].filter((s) => !said.has(skillKey(s)) && !base.toLowerCase().includes(s.toLowerCase()));
  return stop(more.length ? `${bare(base)} (${more.slice(0, 5).join(', ')})` : base);
}

/** What an AI wording added: figures or skills that the record does not contain. */
export function addedToRecord(text: string, a: AchievementContent & { skills?: string[] }): string[] {
  const own = [a.title, a.situation, a.task, a.action, a.result, ...(a.skills ?? [])].filter(Boolean).join('\n');
  const known = new Set([...extractSkills(own), ...(a.skills ?? [])].map(skillKey));
  return [...unsupportedClaims(text, own), ...extractSkills(text).filter((s) => !known.has(skillKey(s)))];
}

// ---------- Kind ----------

const KINDS: Array<[AchievementCategory, RegExp]> = [
  ['award', /\b(award(?:ed)?|prize|won\b|recogni[sz]ed as|named (?:employee|best)|keynote|(?:gave|held) a (?:talk|speech|lecture)|spoke at|conference talk)/i],
  ['open_source', /\b(open[- ]source|pull request (?:was )?(?:merged|accepted)|maintainer|contributed to)\b/i],
  ['cost', /\b(?:sav(?:ed|ing|ings)|cut|reduc\w+|lower\w*)\b[^.]{0,40}\b(?:costs?|budget|spend(?:ing)?|bill|expenses?|licen[cs]es?)\b/i],
  ['leadership', /\b(led|lead|mentor\w*|coach\w*|train(?:ed|ing)|onboard\w*|supervis\w*|managed (?:a|the|my) (?:\w+ )?team|hired|delegat\w*)\b/i],
  ['improvement', /\b(faster|speed(?:ed)? up|slow(?:er)?|performance|latency|response times?|waiting times?|load(?:ing)? time|fewer (?:errors|complaints|mistakes|falls)|quality|efficien\w*|optimi[sz]\w*)\b/i],
  ['impact', /\b(revenue|sales|customers? (?:satisfaction|retention)|retention|conversion|growth|grew|adoption|sign[- ]?ups|profit|market share)\b/i],
  ['delivery', /\b(built|created|delivered|launched|released|shipped|introduced|implemented|developed|designed|organi[sz]ed|opened|set up)\b/i],
];
/** A first guess from the words used; the user can change it. Null when nothing fits. */
export const suggestAchievementCategory = (text: string): AchievementCategory | null => KINDS.find(([, re]) => re.test(text))?.[0] ?? null;

// ---------- Claims in documents ----------

export interface OpenClaim {
  /** The words that need support. */
  claim: string;
  line: string;
  lineNumber: number;
  reason: 'figure' | 'expertise';
}
const TEAM = /\b(?:led|managed|supervised|headed|ran)\s+(?:a |the )?(?:\w+ ){0,2}(?:team|group|staff|crew|department)\s+of\s+(?:\w+\s+)?\d+\b/i;
const EXPERT = /\b(?:expert(?:ise)?|specialist|mastery|master|highly skilled|highly proficient|deep (?:knowledge|experience|expertise)|extensive (?:knowledge|experience|expertise)|advanced (?:knowledge|skills?))\b[^.;\n]{0,60}/i;

/**
 * Lines of a document that claim something no record backs: a figure that appears in none of `backed`, or a claim of expertise
 * in a skill that no work shows (`shown` holds the skills that some does).
 */
export function openClaims(text: string, backed: string, shown: Set<string>): OpenClaim[] {
  const out: OpenClaim[] = [];
  const unsupported = claimChecker(backed);
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/^\s*[-*•]\s+/, '').trim();
    if (!line) return;
    const team = TEAM.exec(line)?.[0];
    const figures = unsupported(line).filter((c) => !team?.includes(c));
    if (team && !backed.toLowerCase().includes(team.toLowerCase().replace(/^.*?(team|group|staff|crew|department) of/, '$1 of'))) figures.unshift(team);
    if (figures.length) out.push({ claim: figures.join(', '), line, lineNumber: i + 1, reason: 'figure' });
    const e = EXPERT.exec(line);
    const skill = e && extractSkills(e[0]).find((s) => !shown.has(skillKey(s)));
    if (e && skill) out.push({ claim: skill, line, lineNumber: i + 1, reason: 'expertise' });
  });
  return out;
}

/** Every figure in the text, for showing how many a document contains. */
export const figureCount = (text: string) => claimsIn(text).length;
