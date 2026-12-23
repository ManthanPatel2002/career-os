/**
 * How a resume fits one job, by rules. Every keyword counts once. What is missing is either "you have it, but it is not in this
 * resume" or a gap; only the first can be added. Nothing here is a chance of being hired.
 */
import { coveredMonths } from './evidence';
import { keywordMatch } from './keywords';
import { checkItem, findingKey, shorten, STEP_OF, type CheckFinding, type CheckItem } from './resume-check';
import { resumeWords, type ResumeDocument, type ResumeFacts } from './resume';
import { detectSeniority, type ExtractedRequirements } from './requirements';
import { skillKey } from './skills';
import { normalizeTitle, tokenize } from './text';

export interface FitJob { title: string; company?: string | null; requirements: Partial<ExtractedRequirements> }
export interface FitInput {
  document: ResumeDocument;
  facts?: ResumeFacts | null;
  job: FitJob;
  /** Confirmed skills of the profile, and those that are not confirmed yet. */
  skills: string[];
  unconfirmed?: string[];
  now?: Date;
}
export type SkillPlace = 'shown' | 'have' | 'unconfirmed' | 'gap';
export interface SkillRow { skill: string; required: boolean; place: SkillPlace }

/** Each skill the job names, once, and where you stand with it. */
export function skillRows({ document, job, skills, unconfirmed = [] }: Pick<FitInput, 'document' | 'job' | 'skills' | 'unconfirmed'>): SkillRow[] {
  const have = new Set(skills.map(skillKey));
  const open = new Set(unconfirmed.map(skillKey));
  const need = job.requirements.requiredSkills ?? [];
  const seen = new Set<string>();
  const wanted = [...need.map((skill) => ({ skill, required: true })), ...(job.requirements.preferredSkills ?? []).map((skill) => ({ skill, required: false }))].filter(({ skill }) => !seen.has(skillKey(skill)) && seen.add(skillKey(skill)));
  const shown = new Set(keywordMatch(resumeWords(document), wanted.map((w) => w.skill)).found.map(skillKey));
  return wanted.map((w) => ({ ...w, place: shown.has(skillKey(w.skill)) ? 'shown' : have.has(skillKey(w.skill)) ? 'have' : open.has(skillKey(w.skill)) ? 'unconfirmed' : 'gap' }));
}

const OPTIONAL = /\b(nice[- ]to[- ]have|preferred|preferably|desirable|optional|bonus|a plus|good to have|ideally)\b/i;
/**
 * Skills of the person that a job names in its own words. The list of known names holds mostly technical skills, so "Wound care"
 * or "Payroll" would go unseen without this.
 */
export function withOwnSkills(r: Partial<ExtractedRequirements>, text: string, own: string[]): Partial<ExtractedRequirements> {
  const there = new Set([...(r.requiredSkills ?? []), ...(r.preferredSkills ?? [])].map(skillKey));
  const required = [...(r.requiredSkills ?? [])];
  const preferred = [...(r.preferredSkills ?? [])];
  let optional = false;
  const lines = text.split(/\n+/).map((line) => { const heading = line.trim().length < 60 && !/^\s*[-•*]/.test(line); if (heading && line.trim()) optional = OPTIONAL.test(line); return { line, optional: optional || OPTIONAL.test(line) }; });
  for (const s of own) {
    if (s.trim().length < 3 || there.has(skillKey(s))) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${s.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu');
    const at = lines.filter((l) => re.test(l.line));
    if (!at.length) continue;
    there.add(skillKey(s));
    (at.every((l) => l.optional) ? preferred : required).push(s);
  }
  return { ...r, requiredSkills: required, preferredSkills: preferred };
}

const COMMON = new Set('with from that this will your have been work works working team teams using used able other them they their into more than such including etc and the for our you are who all new good strong high ensure help role company business experience'.split(' '));
const stem = (w: string) => w.replace(/(ies)$/, 'y').replace(/(ments?|ations?|ings?|ed|es|s|e|ion|ions)$/, '').replace(/([b-df-hj-np-tv-z])\1$/, '$1');
const content = (s: string) => new Set(tokenize(s).filter((w) => w.length > 3 && !COMMON.has(w)).map(stem).filter((w) => w.length > 2));

export interface TaskRow { task: string; line: string | null }
/** For each task of the job the line of the resume that comes closest, or none. It compares words, so it can miss a line that says it differently. */
export function taskRows(document: ResumeDocument, tasks: string[]): TaskRow[] {
  const lines = [...document.experience, ...document.projects].flatMap((e) => [e.intro, ...e.bullets]).filter((x): x is string => !!x).map((text) => ({ text, words: content(text) }));
  return tasks.slice(0, 12).map((task) => {
    const want = content(task);
    const best = lines.map((l) => ({ l, n: [...want].filter((w) => l.words.has(w)).length })).sort((a, b) => b.n - a.n)[0];
    return { task, line: best && best.n >= Math.min(2, want.size) && best.n > 0 ? best.l.text : null };
  });
}

/** Years covered by the roles on the resume. Roles at the same time count once. */
export const resumeYears = (document: ResumeDocument, facts?: ResumeFacts | null, now = new Date()): number | null => {
  const spans = document.experience.map((e) => (e.id ? facts?.items[e.id] : undefined)).filter((f) => f?.startDate);
  return spans.length ? Math.round((coveredMonths(spans as any[], now) / 12) * 10) / 10 : null;
};
const LEVELS = ['intern', 'junior', 'mid', 'senior', 'lead', 'principal'];

export function checkFit(input: FitInput): CheckItem[] {
  const { document: d, facts, job, now = new Date() } = input;
  const r = job.requirements;
  const rows = skillRows(input);
  const at = { step: STEP_OF.skills!, section: 'skills' };
  // Shown in the words of your profile.
  const named = (s: string) => input.skills.find((x) => skillKey(x) === skillKey(s)) ?? s;
  const say = (x: SkillRow): CheckFinding =>
    x.place === 'have' ? { key: findingKey('skill', x.skill), text: `You have “${x.skill}”, but it is not in this resume.`, fix: 'Show it, best in a line that says where you used it.', place: at, apply: { kind: 'skill', skill: named(x.skill) } }
    : x.place === 'unconfirmed' ? { key: findingKey('skill', x.skill), text: `“${x.skill}” is in your profile, but not confirmed.`, fix: 'Confirm it in your profile if it is true. Then you can show it.', place: at }
    : { key: findingKey('skill', x.skill), text: `“${x.skill}” is a gap: nothing in your profile shows it.`, fix: 'Leave it out of the resume. If you do have it, add it to your profile first.', gap: true };
  const missing = (required: boolean) => rows.filter((x) => x.required === required && x.place !== 'shown');
  const out: CheckItem[] = [];
  const need = rows.filter((x) => x.required);
  const nice = rows.filter((x) => !x.required);
  if (need.length) out.push(checkItem('fit', 'required', `Required skills: ${need.length - missing(true).length} of ${need.length} are shown`, 4, missing(true).length > need.length / 2 ? 'bad' : 'warn', missing(true).map(say)));
  if (nice.length) out.push(checkItem('fit', 'preferred', `Preferred skills: ${nice.length - missing(false).length} of ${nice.length} are shown`, 1, 'warn', missing(false).map(say)));

  const tasks = taskRows(d, r.responsibilities ?? []);
  const open = tasks.filter((t) => !t.line);
  if (tasks.length) out.push(checkItem('fit', 'tasks', `Tasks: ${tasks.length - open.length} of ${tasks.length} have a line close to them`, 2, 'warn', open.map((t) => ({ key: findingKey('task', t.task), text: `No line comes close to “${shorten(t.task, 110)}”.`, fix: 'If you did this, say it in your own words. This compares words, so it can miss a line that says it differently.', place: { step: STEP_OF.experience!, section: 'experience' } }))));

  const years = resumeYears(d, facts, now);
  const min = r.minYears ?? null;
  if (min) out.push(checkItem('fit', 'years', `Experience: ${min}${r.maxYears ? ` to ${r.maxYears}` : ' or more'} years asked`, 1, 'warn', years === null ? [{ key: 'years:unknown', text: 'The resume has no role with dates, so the years cannot be counted.', place: { step: 4, section: 'experience' } }] : years + 0.5 < min ? [{ key: 'years:less', text: `The roles on this resume cover ${years} years. The job asks for ${min}.`, fix: 'If you left out an earlier role, you can put it back.', gap: true, place: { step: 4, section: 'experience' } }] : []));

  const asked = r.seniority ? LEVELS.indexOf(r.seniority) : -1;
  const first = d.experience[0]?.title;
  const mine = first ? detectSeniority(first) : null;
  if (asked >= 0 && mine) {
    const by = asked - LEVELS.indexOf(mine);
    out.push(checkItem('fit', 'level', 'Level of the role', 0, 'info', Math.abs(by) >= 2 ? [{ key: 'level', text: `The job reads as ${r.seniority}, your latest title as ${mine}.`, fix: by < 0 ? 'Say why you want this role, for example in the letter.' : 'Show where you already took on such work, if you did.' }] : []));
  }
  if (r.degreeRequired) out.push(checkItem('fit', 'degree', 'A degree is asked for', 1, 'warn', d.education.length ? [] : [{ key: 'degree', text: 'The job asks for a degree, and this resume shows no education.', place: { step: STEP_OF.education!, section: 'education' } }]));

  const title = content(normalizeTitle(job.title));
  const top = content([d.headline, d.summary, ...d.experience.map((e) => e.title)].filter(Boolean).join(' '));
  const own = [...title].filter((w) => top.has(w)).length;
  if (title.size) out.push(checkItem('fit', 'wording', 'The words of the job title', 1, 'warn', own ? [] : [{ key: 'title', text: `Neither your headline, your summary nor a job title uses a word of “${shorten(job.title, 80)}”.`, fix: 'If your work has this name too, use it in the headline. Never change the title you really had.', place: { step: STEP_OF.person!, section: 'contact' } }]));
  return out;
}
