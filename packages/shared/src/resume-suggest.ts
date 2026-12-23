/**
 * Suggestions for the wording of a resume. The rules only cut, reorder and swap words that mean the same; they never add a fact.
 * `wordingProblems` is the gate for every text of a model: a figure, skill, name, result or level that the person's own records do
 * not hold means the suggestion is not offered. Nothing here changes a resume; a person accepts each suggestion or refuses it.
 */
import { dropFigure } from './achievement-text';
import { claimsIn, unsupportedClaims } from './evidence';
import { shorten, STEP_OF, VAGUE, WEAK_OPENING, type CheckPlace } from './resume-check';
import { resumeYears } from './resume-fit';
import { detectSeniority } from './requirements';
import { RESUME_TYPES, resumeHeadings, sectionOrder, type ResumeContent, type ResumeDocument, type ResumeFacts } from './resume';
import { namedSkills, skillKey } from './skills';
import { figuresIn } from './text';

export const SUMMARY_ACTIONS = { generate: 'Write from my facts', improve: 'Improve', shorten: 'Shorten', technical: 'More technical', tailor: 'Fit to the job', clearer: 'Clearer', facts: 'Check claims' } as const;
export const LINE_ACTIONS = { improve: 'Improve', professional: 'More professional', shorter: 'Shorter', technical: 'Technical part', achievement: 'Task into achievement', tailor: 'Fit to the job', facts: 'Check facts' } as const;
export type SummaryAction = keyof typeof SUMMARY_ACTIONS;
export type LineAction = keyof typeof LINE_ACTIONS;

export type SuggestList = 'skills' | 'order' | 'experienceIds' | 'projectIds' | 'educationIds' | 'certificationIds' | 'extraIds';
/** What a suggestion would change. `line` without a number is a new line. */
export type SuggestTarget =
  | { kind: 'summary' }
  | { kind: 'headline' }
  | { kind: 'intro'; entry: string }
  | { kind: 'line'; entry: string; line?: number }
  /** Another order. What was added or taken out meanwhile stays that way. */
  | { kind: 'lines'; entry: string }
  | { kind: 'list'; list: SuggestList }
  /** One skill to show, one entry to show or to leave out. */
  | { kind: 'skill'; skill: string }
  | { kind: 'entry'; list: SuggestList; entry: string; show: boolean };
export interface Suggested { target: SuggestTarget; old: string | string[]; now: string | string[]; reason: string }
export interface Wording { text: string; reason: string }

export function placeOfTarget(t: SuggestTarget, facts?: ResumeFacts | null): CheckPlace {
  if (t.kind === 'summary') return { step: STEP_OF.summary!, section: 'summary' };
  if (t.kind === 'headline') return { step: STEP_OF.person!, section: 'contact' };
  if (t.kind === 'skill') return { step: 5, section: 'skills' };
  if (t.kind === 'list' || t.kind === 'entry') return { step: { skills: 5, order: 1, experienceIds: 4, projectIds: 6, educationIds: 7, certificationIds: 8, extraIds: 9 }[t.list] };
  return { step: facts?.items[t.entry]?.type === 'project' ? 6 : 4, entry: t.entry, ...(t.kind === 'line' && t.line !== undefined ? { line: t.line } : {}) };
}

/** Names of the sections, for showing an order. */
export const RESUME_SECTIONS_EN = resumeHeadings('en');

// ---------- The gate ----------

const NUMBER_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozens?|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|twice|doubled?|tripled?|triple|quadrupled?|halved?|half|quarter|third)\b/gi;
const NUM: Record<string, string> = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90' };
/** Words that raise the role or claim a result. They may only be used when the person's own words for this say the same. */
const RAISES: Array<[RegExp, RegExp, string]> = [
  [/\b(led|leads?|leading|leader|leadership|managed|manages?|managing|manager|headed|heading|directed|supervis\w+|oversaw|oversee\w*|spearhead\w*|in charge)\b/i, /\b(led|leads?|leading|leader|leadership|manag\w+|head(ed|ing)?|direct(ed|or)|supervis\w+|oversaw|oversee\w*|spearhead\w*|in charge|responsible for (a |the |my )?(\w+ )?(team|staff|people))\b/i, 'a leading role'],
  [/\b(architected|founded|invented|pioneered|solely|single-handed\w*|owned|owner)\b/i, /\b(architect\w*|found(ed|er)|invent\w*|pioneer\w*|sole(ly)?|alone|own(ed|er)?|single-handed\w*)\b/i, 'sole or first responsibility'],
  [/\b(expert\w*|specialist|mastery|senior|principal|award-winning|certified|accredited|licensed|renowned|world-class|proven track record|extensive|deep (knowledge|experience|expertise))\b/i, /\b(expert\w*|specialist|master\w*|senior|principal|award\w*|certif\w+|accredited|licen[sc]ed|renowned|extensive|deep)\b/i, 'a level or distinction'],
  [/\b(reduc\w+|cut(ting)?|lower(ed|ing)|decreas\w+)\b/i, /\b(reduc\w+|cut(ting)?|lower\w*|decreas\w+|fewer|less|sav(ed|ing)s?|shorten\w*|minimi[sz]\w+|halved)\b/i, 'a result'],
  [/\b(increas\w+|boost\w*|rais(ed|ing)|grew|grow(n|th)|maximi[sz]\w+)\b/i, /\b(increas\w+|boost\w*|rais(ed|ing)|gr[eo]w\w*|more|higher|maximi[sz]\w+|doubled|tripled|improv\w+)\b/i, 'a result'],
  [/\b(improv\w+|enhanc\w+|optimi[sz]\w+|streamlin\w+|accelerat\w+|faster)\b/i, /\b(improv\w+|enhanc\w+|optimi[sz]\w+|streamlin\w+|accelerat\w+|faster|better|speed\w*|quick\w*|short\w*|fewer|reduc\w+|cut|simplif\w+|clean\w*)\b/i, 'a result'],
  [/\b(sav(ed|ing|ings)|revenue|profit\w*|sales)\b/i, /\b(sav(ed|ing|ings)|cut|reduc\w+|revenue|profit\w*|sales|sold)\b/i, 'a result in money or time'],
];
const DEGREE = /\b(ph\.?d|doctorate|doctor|master'?s|bachelor'?s|mba|b\.?sc|m\.?sc|b\.?tech|m\.?tech|diploma|degree|graduate|certificate|certification)\b/gi;
const plainWords = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’+#.-]*/gu)?.map((w) => w.replace(/[.'’-]+$/, '').replace(/['’]s$/, '')) ?? []);

/** What the new text says that neither the old text nor the records behind it say. Empty: it can be offered. */
export function wordingProblems(now: string, own: { /** The old text and the records of exactly this entry. */ near: string; /** Everything confirmed in the profile. */ all: string; /** Confirmed skills. */ skills: string[] }): string[] {
  const known = `${own.near}\n${own.all}\n${own.skills.join('\n')}`;
  const out: string[] = [];
  out.push(...unsupportedClaims(now, known));
  const given = new Set(figuresIn(known, { days: true }));
  const words = plainWords(known);
  for (const n of figuresIn(now, { days: true })) if (!given.has(n) && ![...words].some((w) => NUM[w] === n)) out.push(n);
  for (const m of now.match(NUMBER_WORDS) ?? []) { const w = m.toLowerCase(); if (!words.has(w) && !(NUM[w] && given.has(NUM[w]!))) out.push(m); }
  const mine = new Set([...own.skills, ...namedSkills(known)].map(skillKey));
  out.push(...namedSkills(now).filter((s) => !mine.has(skillKey(s))));
  for (const [says, base, what] of RAISES) { const m = now.match(says); if (m && !base.test(own.near)) out.push(`${m[0]} (${what})`); }
  for (const m of now.match(DEGREE) ?? []) if (!words.has(m.toLowerCase()) && !known.toLowerCase().includes(m.toLowerCase())) out.push(m);
  // A name in the middle of a sentence that stands nowhere in the records: a company, product, place or person.
  for (const m of now.matchAll(/(?<=[\p{Ll}\p{N},;:)] )(\p{Lu}[\p{L}\p{N}&.-]+)/gu)) { const w = m[1]!.replace(/[.-]+$/, ''); if (!words.has(w.toLowerCase()) && !/^(I|A|The)$/.test(w)) out.push(w); }
  if (/https?:\/\/|www\.|@\w|\[[^\]]+\]/.test(now) && !/https?:\/\/|www\.|@\w|\[[^\]]+\]/.test(own.near)) out.push('an address or a placeholder');
  return [...new Set(out)];
}

// ---------- Rules ----------

const SAME: Array<[RegExp, string, string]> = [
  [/\bin order to\b/gi, 'to', '“in order to” says the same as “to”'],
  [/\bdue to the fact that\b/gi, 'because', 'shorter words'],
  [/\b(utili[sz])(ed|es|ing|e)\b/gi, 'us$2', '“use” is plainer than “utilise”'],
  [/\bon a daily basis\b/gi, 'daily', 'shorter words'],
  [/\bon a weekly basis\b/gi, 'weekly', 'shorter words'],
  [/\bon a (regular|monthly) basis\b/gi, '$1ly', 'shorter words'],
  [/\ba (large|great|high) number of\b/gi, 'many', 'shorter words'],
  [/\bwith the aim of (\w+ing)\b/gi, 'for $1', 'shorter words'],
  [/\bas well as\b/gi, 'and', 'shorter words'],
  [/\b(successfully|effectively|efficiently|actively|proactively|basically|actually|really)\s+/gi, '', 'a word that adds nothing was taken out'],
  [/\bvarious (different )?/gi, '', '“various” says nothing'],
  [/,?\s*\b(?:etc\.(?=\s+\p{Ll}|[,;])|etc\b|and so on\b|and stuff\b)/giu, '', '“etc.” leaves the reader guessing'],
];
const IRREGULAR: Record<string, string> = { building: 'built', leading: 'led', running: 'ran', writing: 'wrote', making: 'made', teaching: 'taught', keeping: 'kept', giving: 'gave', taking: 'took', holding: 'held', selling: 'sold', buying: 'bought', finding: 'found', setting: 'set', driving: 'drove', overseeing: 'oversaw', drawing: 'drew', bringing: 'brought', cutting: 'cut', growing: 'grew', speaking: 'spoke', dealing: 'dealt', sending: 'sent', doing: 'did' };
const REGULAR = 'planning managing developing designing maintaining testing training preparing organising organizing coordinating supporting creating delivering monitoring reviewing supervising implementing improving handling processing checking analysing analyzing answering assisting cleaning cooking caring collecting documenting editing evaluating installing measuring negotiating operating ordering packing producing recruiting repairing reporting scheduling serving translating updating deploying integrating migrating automating debugging configuring launching releasing mentoring coaching researching presenting publishing onboarding controlling treating assessing diagnosing programming auditing invoicing recording'.split(' ');
/** "planning" becomes "planned". Null when the word is not known for sure. */
export function pastOf(ing: string): string | null {
  const w = ing.toLowerCase();
  if (IRREGULAR[w]) return IRREGULAR[w]!;
  if (!REGULAR.includes(w)) return null;
  return `${w.slice(0, -3)}ed`;
}
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tidy = (s: string) => s.replace(/\s{2,}/g, ' ').replace(/\s+([.,;:])/g, '$1').replace(/([,;])\./g, '.').trim();

const swapWords = (text: string): Wording => {
  let t = text;
  const why: string[] = [];
  for (const [re, to, reason] of SAME) { const n = t.replace(re, to); if (n !== t) { t = n; why.push(reason); } }
  return { text: tidy(/^\p{Lu}/u.test(text) ? upper(tidy(t)) : t), reason: [...new Set(why)].join('; ') };
};
/** "Responsible for planning the rota" becomes "Planned the rota". Only where the verb is known; "helped" stays, because it says how much of it was yours. */
function strongOpening(text: string): Wording | null {
  const m = text.match(/^(?:I (?:was|am) |Was |Being )?(?:responsible for|in charge of|worked on|working on)\s+(?:the )?(\p{L}+ing)\s+(.+)$/iu);
  const verb = m && pastOf(m[1]!);
  if (!m || !verb) return null;
  // "… planning the rota and training colleagues": the second verb has to change too, or the sentence breaks.
  let rest = m[2]!;
  let sure = true;
  rest = rest.replace(/\b(and|,)\s+(\p{L}+ing)\b(?=\s+\p{L})/giu, (all, and: string, ing: string) => { const p = pastOf(ing); if (!p) { sure = false; return all; } return `${and} ${p}`; });
  return sure ? { text: `${upper(verb)} ${rest}`, reason: `it begins with what you did, not with “${text.split(/\s+/).slice(0, 2).join(' ')}”` } : null;
}
const withoutI = (text: string): Wording | null => (/^I\s+(?!am\b|was\b|have\b|had\b)\p{Ll}/u.test(text) ? { text: upper(text.replace(/^I\s+(?:also\s+)?/, '')), reason: 'lines leave out “I”' } : null);

/** The better wording that needs no new fact, or null. */
export function improveByRules(text: string): Wording | null {
  let t = text.trim();
  const why: string[] = [];
  for (const f of [withoutI, strongOpening]) { const r = f(t); if (r) { t = r.text; why.push(r.reason); } }
  const s = swapWords(t);
  if (s.text !== t) { t = s.text; why.push(s.reason); }
  return t !== text.trim() && t.length > 3 ? { text: t, reason: `${upper(why.join('; '))}.` } : null;
}
/** Keeps the first thought of a long line and says what falls away. */
export function shortenByRules(text: string, max = 110): Wording | null {
  const base = improveByRules(text)?.text ?? text.trim();
  if (base.length > max) {
    const cuts = [...base.matchAll(/;\s|,\s(?=\p{L}+(?:ing|ed)\b|which|who|where|while|so that|and\s\p{L}+ed\b)|\s(?=so that |which |because |while |in addition |including )/gu)].map((m) => m.index).filter((i) => i >= 25);
    const at = cuts.filter((i) => i <= max).at(-1) ?? cuts[0];
    if (at) { const kept = base.slice(0, at).replace(/[,;]$/, ''); return { text: `${kept}.`, reason: `Shorter. This falls away: “${shorten(base.slice(at).replace(/^[\s,;]+/, '').replace(/\.$/, ''), 100)}”.` }; }
  }
  return base !== text.trim() && base.length < text.trim().length ? { text: base, reason: 'Shorter words that say the same.' } : null;
}
/** Takes figures out that nothing in the profile shows. */
export function withoutClaims(text: string, open: string[]): Wording | null {
  const t = open.reduce((x, c) => dropFigure(x, c), text);
  return t !== text && t.replace(/[^\p{L}]/gu, '').length > 8 ? { text: t, reason: `Nothing in your profile shows ${open.map((o) => `“${o}”`).join(', ')}, so it is left out. If it is true, add how you know it to your achievements.` } : null;
}

const listOf = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
export interface SummaryFacts { headline?: string | null; years?: number | null; role?: { title: string; organization?: string | null; current?: boolean | null } | null; skills: string[]; /** What the job asks for and you have. */ matched?: string[]; achievement?: string | null; target?: string | null; objective?: boolean | null }
/** Two to four fixed sentences, each made of facts of the profile. */
export function summaryFromFacts(f: SummaryFacts, technical = false): string {
  const years = f.years && f.years >= 1 ? Math.floor(f.years) : 0;
  const name = f.headline?.trim().replace(/[.]$/, '') || f.role?.title;
  const first = f.matched?.length ? [...f.matched, ...f.skills.filter((s) => !f.matched!.some((m) => skillKey(m) === skillKey(s)))] : f.skills;
  const skills = first.slice(0, technical ? 9 : 5);
  return [
    name ? `${upper(name)}${years ? ` with ${years} ${years === 1 ? 'year' : 'years'} of experience` : ''}.` : years ? `${years} years of experience.` : '',
    f.role && f.role.title !== name ? `${f.role.current ? 'Currently' : 'Most recently'} ${f.role.title}${f.role.organization ? ` at ${f.role.organization}` : ''}.` : f.role?.organization ? `${f.role.current ? 'Currently' : 'Most recently'} at ${f.role.organization}.` : '',
    skills.length ? `${technical ? 'Works with' : 'Main strengths:'} ${listOf(skills)}.` : '',
    f.achievement ? `${f.achievement.replace(/\.$/, '')}.` : '',
    f.objective && f.target ? `Looking for a role as ${f.target}.` : '',
  ].filter(Boolean).join(' ');
}
export function shorterSummary(text: string): Wording | null {
  const xs = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
  const count = (s: string) => s.split(/\s+/).length;
  if (count(text) <= 45 || xs.length < 2) return shortenByRules(text, 260);
  const keep: string[] = [];
  for (const s of xs) { if (keep.length && count([...keep, s].join(' ')) > 60) break; keep.push(s); }
  if (keep.length === xs.length) keep.pop();
  return { text: keep.map((s) => swapWords(s).text).join(' '), reason: `Shorter. This falls away: “${shorten(xs.slice(keep.length).join(' '), 140)}”.` };
}

/** Why a line could be better, when the rules cannot write it without knowing more. These are questions, never invented answers. */
export function lineQuestions(text: string, entrySkills: string[] = []): string[] {
  const out: string[] = [];
  if (WEAK_OPENING.test(text)) out.push('What did you do yourself? Begin with that verb.');
  if (VAGUE.test(text)) out.push(`What exactly do you mean by “${text.match(VAGUE)![0]}”?`);
  const named = new Set(namedSkills(text).map(skillKey));
  const free = entrySkills.filter((s) => !named.has(skillKey(s)));
  if (free.length && !named.size) out.push(`Which tools or methods did you use for it? This entry names ${listOf(free.slice(0, 5))}.`);
  if (!claimsIn(text).length) out.push('What changed because of it? A figure helps, but only if you know it.');
  return out;
}

/** The parts of an achievement, as the person fills them in, put into one line. */
export interface AchievementParts { action: string; work: string; tech?: string | null; result?: string | null }
export function achievementFromParts(p: AchievementParts): string {
  const bare = (s?: string | null) => (s ?? '').trim().replace(/[.;,]+$/, '');
  const verb = bare(p.action).replace(/^I\s+/i, '');
  const result = bare(p.result);
  const base = `${upper(verb)} ${bare(p.work)}${bare(p.tech) ? ` with ${bare(p.tech).replace(/^(with|using)\s+/i, '')}` : ''}`;
  if (!result) return `${tidy(base)}.`;
  return `${tidy(/^(which|and|so|to|for|cutting|reducing|saving|raising)\b/i.test(result) ? `${base}${/^(which|cutting|reducing|saving|raising)\b/i.test(result) ? ',' : ''} ${result}` : /^\p{L}+(ed|t)\b/iu.test(result) || /^(cut|grew|won|led|made|rose|fell)\b/i.test(result) ? `${base} and ${result.charAt(0).toLowerCase()}${result.slice(1)}` : `${base}: ${result}`)}.`;
}

/** Lines, skills and entries with what a job asks for first. The rest keeps its order. */
export function jobFirst<T>(xs: T[], textOf: (x: T) => string, wanted: string[]): T[] {
  const keys = new Set(wanted.map(skillKey));
  const n = (x: T) => namedSkills(textOf(x)).filter((s) => keys.has(skillKey(s))).length;
  return xs.map((x, i) => ({ x, i, n: n(x) })).sort((a, b) => b.n - a.n || a.i - b.i).map((r) => r.x);
}

/** The new order for what is there now. */
const reorder = (has: string[], now: string[]) => [...now.filter((x) => has.includes(x)), ...has.filter((x) => !now.includes(x))];
/** Applies one accepted suggestion. Null when the text it was made for is no longer there. */
export function applySuggestion(c: ResumeContent, facts: Pick<ResumeFacts, 'items'>, t: SuggestTarget, old: string | string[], now: string | string[]): Partial<ResumeContent> | null {
  const same = (a?: string | null) => (a ?? '').trim() === String(old ?? '').trim();
  if (t.kind === 'summary' || t.kind === 'headline') return same(c[t.kind]) ? { [t.kind]: now as string } : null;
  if (t.kind === 'intro') return same(c.intros?.[t.entry]) ? { intros: { ...(c.intros ?? {}), [t.entry]: now as string } } : null;
  if (t.kind === 'skill') return c.skills.some((s) => skillKey(s) === skillKey(t.skill)) ? {} : { skills: [...c.skills, t.skill] };
  if (t.kind === 'list') return t.list === 'order' ? { order: now as ResumeContent['order'] } : { [t.list]: reorder((c[t.list] as string[] | undefined) ?? [], now as string[]) };
  if (t.kind === 'entry') { const ids = ((c as any)[t.list] ?? []) as string[]; return ids.includes(t.entry) === t.show ? {} : { [t.list]: t.show ? [...ids, t.entry] : ids.filter((x) => x !== t.entry) }; }
  const has = c.bulletOverrides?.[t.entry] ?? facts.items[t.entry]?.bullets ?? [];
  const put = (lines: string[]) => ({ bulletOverrides: { ...(c.bulletOverrides ?? {}), [t.entry]: lines } });
  if (t.kind === 'lines') return put(reorder(has, now as string[]));
  if (t.line === undefined) return has.includes(now as string) ? {} : put([...has, now as string]);
  // Lines may have moved meanwhile; the text decides.
  const i = same(has[t.line]) ? t.line : has.findIndex((l) => same(l));
  return i < 0 ? null : put(has.map((l, k) => (k === i ? (now as string) : l)));
}

// ---------- The whole resume ----------

export interface PlanInput { content: ResumeContent; facts: ResumeFacts; document: ResumeDocument; /** Confirmed skills of the profile. */ skills: string[] }
export const linesOfEntry = (c: ResumeContent, facts: Pick<ResumeFacts, 'items'>, id: string) => c.bulletOverrides?.[id] ?? facts.items[id]?.bullets ?? [];
const STUDY_FIRST = ['entry', 'internship', 'academic'];

/** Improvements of a whole resume that need no new fact: wording, skills you have but do not show, the order of sections. */
export function planResume({ content: c, facts, document: d, skills }: PlanInput): { changes: Suggested[]; notes: string[] } {
  const changes: Suggested[] = [];
  const notes: string[] = [];
  const summary = c.summary ? improveByRules(c.summary) : null;
  if (summary) changes.push({ target: { kind: 'summary' }, old: c.summary!, now: summary.text, reason: summary.reason });
  for (const id of [...c.experienceIds, ...c.projectIds]) linesOfEntry(c, facts, id).forEach((text, line) => { const w = improveByRules(text); if (w) changes.push({ target: { kind: 'line', entry: id, line }, old: text, now: w.text, reason: w.reason }); });

  const listed = new Set(c.skills.map(skillKey));
  const mine = new Map(skills.map((s) => [skillKey(s), s]));
  const used = new Map<string, string>();
  for (const id of [...c.experienceIds, ...c.projectIds]) { const f = facts.items[id]; for (const s of [...(f?.skills ?? []), ...namedSkills(linesOfEntry(c, facts, id).join('\n'))]) if (!used.has(skillKey(s))) used.set(skillKey(s), f?.title ?? ''); }
  for (const [k, title] of used) if (mine.has(k) && !listed.has(k)) changes.push({ target: { kind: 'skill', skill: mine.get(k)! }, old: '', now: mine.get(k)!, reason: `You have it, and “${shorten(title, 60)}” shows it, but it is not in your list of skills.` });

  const order = sectionOrder(d);
  const [work, study] = [order.indexOf('experience'), order.indexOf('education')];
  const early = STUDY_FIRST.includes(c.type ?? '');
  if (work >= 0 && study >= 0 && d.experience.length && d.education.length && (early ? work < study : study < work)) {
    const rest: string[] = order.filter((s) => s !== 'education');
    rest.splice(rest.indexOf('experience') + (early ? 0 : 1), 0, 'education');
    changes.push({ target: { kind: 'list', list: 'order' }, old: [...order], now: rest, reason: early ? 'For this kind of resume, education usually stands before work experience.' : 'With work experience, that usually stands before education.' });
  }
  const years = resumeYears(d, facts);
  if (years !== null && ['entry', 'internship'].includes(c.type ?? '') && years >= 4) notes.push(`This resume is set to “${RESUME_TYPES[c.type!]}”, but its roles cover ${years} years. Look at the type in step 1.`);
  if (years !== null && c.type === 'senior' && years < 5) notes.push(`This resume is set to “${RESUME_TYPES.senior}”, but its roles cover ${years} years. Show what you were responsible for, or choose another type in step 1.`);
  const level = detectSeniority(c.headline ?? '');
  const now = d.experience[0] && detectSeniority(d.experience[0].title);
  if (level && now && level !== now && ['senior', 'lead', 'principal'].includes(level)) notes.push(`Your headline says “${c.headline}”, your newest role is “${d.experience[0]!.title}”. A reader may ask about the difference.`);
  return { changes, notes };
}
export const evidenceText = (d: ResumeDocument): string => [d.headline, d.summary, ...[...d.experience, ...d.projects, ...d.education, ...d.certifications].flatMap((e) => [e.title, e.organization, e.location, e.dates, e.intro, ...((e as { bullets?: string[] }).bullets ?? [])])].filter(Boolean).join('\n');
