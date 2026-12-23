/**
 * What can be said about the text of a resume by rules alone: what is missing, what does not add up, what is vague or repeated.
 * Every finding names its place, so that the editor can open it. Nothing here rewards repeating keywords, and nothing says
 * anything about the chance of being hired.
 */
import { figuresIn } from './text';
import { monthIndex } from './evidence';
import { skillKey } from './skills';
import { EXTRA_KEYS, RESUME_ENTRY_KEYS, type ItemFacts, type LeftOut, type ResumeContent, type ResumeDocument, type ResumeFacts, type ResumeSection } from './resume';

export const CHECK_PARTS = {
  reading: { label: 'Reading the file', about: 'The PDF and the Word file are made, read back by a program, and compared with your resume.' },
  layout: { label: 'Layout', about: 'Headings, columns, fonts, dates and pages.' },
  content: { label: 'Content', about: 'What the resume says, and what is missing.' },
  fit: { label: 'Fit for the job', about: 'What this job asks for, and whether the resume shows it.' },
} as const;
export type CheckPart = keyof typeof CHECK_PARTS;

/** The step of the editor that holds a section. */
export const STEP_OF: Record<string, number> = { setup: 1, person: 2, summary: 3, experience: 4, skills: 5, projects: 6, education: 7, certifications: 8, ...Object.fromEntries(EXTRA_KEYS.map((k) => [k, 9])), more: 9, review: 10 };
export const RESUME_STEPS = ['Setup', 'Personal details', 'Summary', 'Experience', 'Skills', 'Projects', 'Education', 'Certificates', 'More sections', 'Review'] as const;

export interface CheckPlace { step: number; section?: string; /** Id of the entry. */ entry?: string; /** Which line of it, from 0. */ line?: number; quote?: string }
export interface CheckFinding { key: string; text: string; fix?: string; place?: CheckPlace }
export interface CheckItem {
  key: string;
  part: CheckPart;
  label: string;
  /** `bad`: should be repaired before sending. `warn`: look at it. `info`: only a hint, does not count. */
  state: 'ok' | 'warn' | 'bad' | 'info';
  weight: number;
  findings: CheckFinding[];
}

const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60);
const key = (...xs: Array<string | number | undefined>) => xs.filter((x) => x !== undefined && x !== '').map((x) => slug(String(x))).join(':');
const item = (part: CheckPart, k: string, label: string, weight: number, level: 'warn' | 'bad' | 'info', findings: CheckFinding[]): CheckItem => ({ key: k, part, label, weight, state: findings.length ? level : 'ok', findings });
const short = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’+#.-]*/gu) ?? [];

/** Openings that say that you were there, not what you did. */
export const WEAK_OPENING = /^(responsible for|was responsible for|worked (on|with|in|as)|working (on|with)|helped( to| with)?|assisted( in| with)?|involved in|participated in|duties (included|were)|tasked with|in charge of|handled|did)\b/i;
export const VAGUE = /\b(various|several things|many things|etc\.?|and so on|some|stuff|a lot of|numerous|different tasks|team player|hard[- ]working|go-getter|think outside the box|results[- ]driven|detail[- ]oriented|self[- ]starter|synergy)\b/i;
/** Verbs that name a result without a figure. */
const RESULT = /\b(reduced|cut|increased|raised|improved|saved|doubled|tripled|halved|grew|shortened|won|earned|launched|released|delivered|published|replaced|removed|prevented|enabled|solved|fixed|lowered|gained|achieved|so that|which let|resulting in|leading to)\b/i;
export const namesResult = (line: string) => figuresIn(line).length > 0 || RESULT.test(line);
const FIRST_PERSON = /(^|[\s("“])(I|my|me|mine|we|our)(?=[\s,.;:!?)'’]|$)/;
const MAX_LINE_WORDS = 34;

export interface ContentInput { document: ResumeDocument; content: ResumeContent; facts?: ResumeFacts | null; leftOut?: LeftOut; /** Lines whose figure or skill nothing in the profile shows. */ claims?: Array<{ line: string; what: string }>; now?: Date }

/** The content part of the check. */
export function checkContent({ document: d, content: c, facts, leftOut, claims = [], now = new Date() }: ContentInput): CheckItem[] {
  const out: CheckItem[] = [];
  const f = (id?: string): ItemFacts | undefined => (id ? facts?.items[id] : undefined);
  const has = (kind: string) => d.contacts?.some((x) => x.kind === kind) ?? false;
  const english = (c.language ?? 'en').startsWith('en');

  const contact: CheckFinding[] = [];
  const person = { step: STEP_OF.person!, section: 'contact' };
  if (!d.name || d.name === 'Your Name') contact.push({ key: 'contact:name', text: 'Your name is missing.', place: person });
  if (!has('email')) contact.push({ key: 'contact:email', text: 'There is no email address on the resume.', place: person });
  if (!has('phone')) contact.push({ key: 'contact:phone', text: 'There is no phone number on the resume.', place: person });
  if (!has('location')) contact.push({ key: 'contact:location', text: 'There is no place. A city and country are enough.', place: person });
  out.push(item('content', 'contact', 'Contact details are complete', 3, contact.some((x) => /name|email/.test(x.key)) ? 'bad' : 'warn', contact));

  const open: CheckFinding[] = [
    ...(leftOut?.entries ?? []).map((e) => ({ key: key('left-out', e.id), text: e.why === 'missing' ? 'An entry is no longer in your profile and is left out.' : `“${short(e.title)}” is not confirmed and is left out of the file.`, fix: 'Say that it is true, or take it out of this resume.', place: { step: STEP_OF[{ project: 'projects', certification: 'certifications', extra: 'more' }[e.type] ?? e.type] ?? 4, entry: e.id } })),
    ...(leftOut?.skills ?? []).map((s) => ({ key: key('left-out-skill', s), text: `The skill “${s}” is not confirmed in your profile and is left out of the file.`, fix: 'Confirm it in your profile, or take it out.', place: { step: 5, section: 'skills', quote: s } })),
  ];
  out.push(item('content', 'confirmed', 'Everything is confirmed', 3, 'bad', open));

  const summary: CheckFinding[] = [];
  const at = { step: STEP_OF.summary!, section: 'summary' };
  const n = wordsOf(d.summary ?? '').length;
  if (!d.summary) summary.push({ key: 'summary:missing', text: 'There is no summary. Two or three sentences at the top help a reader.', place: at });
  else if (n < 15) summary.push({ key: 'summary:short', text: `The summary has only ${n} words.`, fix: 'Say what you do, for how long, and what you are best at.', place: at });
  else if (n > 110) summary.push({ key: 'summary:long', text: `The summary has ${n} words. Most readers stop after about 80.`, place: at });
  if (!d.headline) summary.push({ key: 'headline:missing', text: 'There is no headline under your name.', fix: 'Write the title of the work you look for.', place: person });
  out.push(item('content', 'summary', 'Summary and headline', 2, 'warn', summary));

  const type = c.type ?? 'general';
  const want: Array<[boolean, string, string, number]> = [
    [!d.experience.length && !['entry', 'internship', 'academic', 'freelance'].includes(type), 'experience', 'There is no work experience on this resume.', 4],
    [!d.experience.length && ['entry', 'internship', 'freelance'].includes(type) && !d.projects.length, 'projects', 'There is neither work experience nor a project. Show at least one piece of work.', 6],
    [!d.skills.length, 'skills', 'There are no skills on this resume.', 5],
    [!d.education.length, 'education', 'There is no education. Leave it out only if you want to.', 7],
    [type === 'academic' && !d.extras?.some((x) => x.kind === 'publication' || x.kind === 'research'), 'publication', 'An academic CV usually lists publications or research.', 9],
  ];
  out.push(item('content', 'sections', 'Important sections are there', 3, 'warn', want.filter(([x]) => x).map(([, s, text, step]) => ({ key: key('section', s), text, place: { step, section: s } }))));

  const whole: CheckFinding[] = [];
  const dates: CheckFinding[] = [];
  const today = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const month = (x?: string | null, edge: 'start' | 'end' = 'start') => monthIndex(x, edge);
  for (const e of d.experience) {
    const x = f(e.id);
    const place = { step: 4, section: 'experience', entry: e.id };
    const name = `“${short(e.title, 50)}”`;
    if (!e.organization) whole.push({ key: key('role', e.id, 'company'), text: `${name} has no company.`, place });
    if (!e.bullets.length && !e.intro) whole.push({ key: key('role', e.id, 'lines'), text: `${name} says nothing about what you did.`, place });
    if (x && !x.startDate) dates.push({ key: key('date', e.id, 'start'), text: `${name} has no start month.`, place });
    if (x && !x.endDate && !x.current) dates.push({ key: key('date', e.id, 'end'), text: `${name} has no end month and is not marked as current.`, place });
  }
  const all = [...d.experience.map((e) => ({ ...e, step: 4, s: 'experience' })), ...d.projects.map((e) => ({ ...e, step: 6, s: 'projects' })), ...d.education.map((e) => ({ ...e, step: 7, s: 'education' }))];
  for (const e of all) {
    const x = f(e.id);
    const [a, b] = [month(x?.startDate), month(x?.endDate, 'end')];
    const place = { step: e.step, section: e.s, entry: e.id };
    if (a != null && b != null && b < a) dates.push({ key: key('date', e.id, 'order'), text: `“${short(e.title, 50)}” ends before it starts.`, place });
    if (a != null && a > today && e.s !== 'education') dates.push({ key: key('date', e.id, 'future'), text: `“${short(e.title, 50)}” starts in the future.`, place });
  }
  out.push(item('content', 'roles', 'Each role is complete', 3, 'bad', whole));
  out.push(item('content', 'dates', 'Dates are complete and possible', 3, 'bad', dates));

  // Gaps and overlaps between roles, in months.
  const roles = d.experience.map((e) => ({ e, x: f(e.id) })).filter(({ x }) => x?.startDate).map(({ e, x }) => ({ e, part: ['part_time', 'freelance', 'contract', 'internship'].includes(x!.employmentType ?? ''), a: month(x!.startDate)!, b: x!.current ? today : (month(x!.endDate, 'end') ?? month(x!.startDate)!) })).sort((p, q) => p.a - q.a);
  const time: CheckFinding[] = [];
  let end: (typeof roles)[number] | null = null;
  for (const r of roles) {
    const place = { step: 4, section: 'experience', entry: r.e.id };
    if (end && r.a - end.b - 1 > 6) time.push({ key: key('gap', r.e.id), text: `There are ${r.a - end.b - 1} months between “${short(end.e.title, 40)}” and “${short(r.e.title, 40)}”.`, fix: 'If you studied, were a carer or worked freelance then, you can say so. You do not have to.', place });
    if (end && end.b - r.a >= 2 && !r.part && !end.part) time.push({ key: key('overlap', r.e.id), text: `“${short(end.e.title, 40)}” and “${short(r.e.title, 40)}” overlap by ${end.b - r.a} months.`, fix: 'If both are right, set the employment type (part-time, freelance), so a reader understands it.', place });
    if (!end || r.b > end.b) end = r;
  }
  out.push(item('content', 'timeline', 'No gaps or overlaps in the work history', 1, 'warn', time));

  // Lines: what each one says, and whether they repeat.
  const lines = [...d.experience.map((e) => ({ e, step: 4, s: 'experience' })), ...d.projects.map((e) => ({ e, step: 6, s: 'projects' }))].flatMap(({ e, step, s }) => e.bullets.map((text, line) => ({ text, title: e.title, place: { step, section: s, entry: e.id, line, quote: text } })));
  const results: CheckFinding[] = [];
  for (const e of d.experience.slice(0, 4)) if (e.bullets.length >= 2 && !e.bullets.some(namesResult)) results.push({ key: key('result', e.id), text: `No line of “${short(e.title, 50)}” names a result.`, fix: 'If you know what your work changed, say it. A figure only if it is true.', place: { step: 4, section: 'experience', entry: e.id } });
  out.push(item('content', 'results', 'Lines name a result', 2, 'warn', results));

  const vague: CheckFinding[] = [];
  const long: CheckFinding[] = [];
  const own: CheckFinding[] = [];
  for (const l of lines) {
    const k = key(l.place.entry, l.text.slice(0, 40));
    if (english && WEAK_OPENING.test(l.text)) vague.push({ key: `weak:${k}`, text: `“${short(l.text)}” begins with “${l.text.match(WEAK_OPENING)![0]}”.`, fix: 'Begin with what you did: built, repaired, led, taught.', place: l.place });
    else if (english && VAGUE.test(l.text)) vague.push({ key: `vague:${k}`, text: `“${l.text.match(VAGUE)![0]}” says little in “${short(l.text)}”.`, fix: 'Name the thing itself.', place: l.place });
    if (wordsOf(l.text).length > MAX_LINE_WORDS) long.push({ key: `long:${k}`, text: `A line of “${short(l.title, 40)}” has ${wordsOf(l.text).length} words.`, fix: 'Make two lines of it, or leave out what matters least.', place: l.place });
    if (english && FIRST_PERSON.test(l.text)) own.push({ key: `person:${k}`, text: `“${short(l.text)}” uses “I” or “we”. Lines usually leave that out.`, place: l.place });
  }
  out.push(item('content', 'clear', 'Lines are clear and direct', 2, 'warn', vague));
  out.push(item('content', 'length', 'Lines are short enough', 1, 'warn', long));
  out.push(item('content', 'person', 'No “I” or “we” in lines', 1, 'warn', own));

  const again: CheckFinding[] = [];
  const seen = new Map<string, (typeof lines)[number]>();
  const verbs = new Map<string, Array<(typeof lines)[number]>>();
  for (const l of lines) {
    const same = wordsOf(l.text).join(' ');
    if (same && seen.has(same)) again.push({ key: key('twice', same), text: `This line stands twice: “${short(l.text)}”.`, place: l.place });
    seen.set(same, l);
    const v = wordsOf(l.text)[0];
    if (v && v.length > 2) verbs.set(v, [...(verbs.get(v) ?? []), l]);
  }
  for (const [v, xs] of verbs) if (xs.length >= 4) again.push({ key: key('verb', v), text: `${xs.length} lines begin with “${v}”.`, fix: 'Use another word where it says the same thing.', place: xs[2]!.place });
  const twice = [...d.experience, ...d.projects, ...d.education, ...d.certifications];
  twice.forEach((e, i) => { const j = twice.findIndex((o) => o.title.toLowerCase() === e.title.toLowerCase() && (o.organization ?? '').toLowerCase() === (e.organization ?? '').toLowerCase() && o.dates === e.dates); if (j < i) again.push({ key: key('entry-twice', e.id), text: `“${short(e.title, 50)}” stands twice.`, place: { step: all.find((x) => x.id === e.id)?.step ?? 8, entry: e.id } }); });
  out.push(item('content', 'repeats', 'Nothing is repeated', 1, 'warn', again));

  // Repeating a keyword brings nothing here, and too much of it looks bad to people.
  const text = wordsOf(JSON.stringify([d.headline, d.summary, d.skills.map((g) => g.items), lines.map((l) => l.text), d.experience.map((e) => [e.title, e.intro]), d.projects.map((e) => [e.title, e.intro])]));
  const count = new Map<string, number>();
  for (const w of text) count.set(w, (count.get(w) ?? 0) + 1);
  const skills = [...new Map(d.skills.flatMap((g) => g.items).map((s) => [skillKey(s), s])).values()];
  const stuffed = skills.map((s) => ({ s, n: wordsOf(s).length === 1 ? (count.get(wordsOf(s)[0]!) ?? 0) : 0 })).filter((x) => x.n >= 10 && x.n / Math.max(1, text.length) > 0.025);
  out.push(item('content', 'stuffing', 'No keyword is repeated too often', 2, 'warn', stuffed.map(({ s, n: k }) => ({ key: key('stuffed', s), text: `“${s}” stands there ${k} times. Repeating a word brings nothing, and people notice it.`, place: { step: 5, section: 'skills', quote: s } }))));

  out.push(item('content', 'claims', 'Claims are backed by your profile', 3, 'warn', claims.map((x) => {
    const l = lines.find((y) => y.text === x.line);
    return { key: key('claim', x.what, x.line.slice(0, 40)), text: `Nothing in your profile shows “${x.what}” in “${short(x.line)}”.`, fix: 'Add where it is known from as an achievement or proof, or take it out.', place: l?.place ?? { ...at, quote: x.line } };
  })));
  return out;
}

/** How far a resume is: which of the ten steps hold something. Used for the progress mark, not as a judgement. */
export function stepsDone(d: ResumeDocument, c: Partial<ResumeContent>): boolean[] {
  const off = new Set(c.hidden ?? []);
  const has = (s: ResumeSection, n: number) => n > 0 || off.has(s);
  const main = [!!c.name && !!c.template, !!d.name && d.name !== 'Your Name' && !!d.contacts?.some((x) => x.kind === 'email'), has('summary', d.summary ? 1 : 0), has('experience', d.experience.length), has('skills', d.skills.length), has('projects', d.projects.length), has('education', d.education.length), has('certifications', d.certifications.length), !!d.extras?.length || (c.hidden ?? []).some((x) => (EXTRA_KEYS as string[]).includes(x))];
  return [...main, main.slice(0, 5).every(Boolean) && main[6]!];
}
/** The entries of a resume, whatever kind they are. */
export const hasEntries = (c: Partial<ResumeContent>) => RESUME_ENTRY_KEYS.some((k) => c[k]?.length);

/** Part and total from the single checks. Weighted share of what is in order; a warning counts half. */
export function checkScores(items: CheckItem[]): { parts: Partial<Record<CheckPart, number>>; total: number | null } {
  const parts: Partial<Record<CheckPart, number>> = {};
  for (const p of Object.keys(CHECK_PARTS) as CheckPart[]) {
    const xs = items.filter((i) => i.part === p && i.state !== 'info' && i.weight > 0);
    if (!xs.length) continue;
    const sum = xs.reduce((n, i) => n + i.weight, 0);
    parts[p] = Math.round((100 * xs.reduce((n, i) => n + i.weight * (i.state === 'ok' ? 1 : i.state === 'warn' ? 0.5 : 0), 0)) / sum);
  }
  const WEIGHT: Record<CheckPart, number> = { reading: 35, layout: 15, content: 30, fit: 20 };
  const used = Object.keys(parts) as CheckPart[];
  return { parts, total: used.length ? Math.round(used.reduce((n, p) => n + WEIGHT[p] * parts[p]!, 0) / used.reduce((n, p) => n + WEIGHT[p], 0)) : null };
}
