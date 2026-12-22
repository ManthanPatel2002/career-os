/**
 * Public texts about you: LinkedIn headline and About, biographies, freelance and portfolio profiles, case studies and
 * README sections. A first draft only joins what your confirmed records say, and names what is missing. CareerOS never
 * posts any of it: you copy it and paste it yourself.
 */
import { PRESENCE_TYPES, type PresenceType } from './constants';
import { unsupportedClaims } from './evidence';
import { extractSkills, mentionsSkill, normalizeSkill } from './skills';

export interface PresenceWork {
  id: string;
  title: string;
  organization?: string | null;
  dates?: string | null;
  current?: boolean | null;
  description?: string | null;
  bullets: string[];
  skills: string[];
  url?: string | null;
}
export interface PresenceAchievement {
  id: string;
  title: string;
  situation?: string | null;
  task?: string | null;
  action?: string | null;
  result?: string | null;
  skills: string[];
  /** Profile items this achievement is linked to. */
  about: string[];
}
export interface PresenceFacts {
  name: string | null;
  role: string | null;
  /** Professional years, overlapping jobs counted once. */
  years: number;
  experience: PresenceWork[];
  projects: PresenceWork[];
  achievements: PresenceAchievement[];
  /** Confirmed skills, best backed by work first. */
  skills: string[];
  education: Array<{ id: string; text: string }>;
  certifications: Array<{ id: string; text: string }>;
  /** What the person is learning now. A text may say that they learn it, never that they know it. */
  learning?: Array<{ id: string; title: string; skills: string[] }>;
  /** User name on GitHub, for the profile README. */
  github?: string | null;
}
export interface RepoForReadme {
  id: string;
  name: string;
  fullName: string;
  description?: string | null;
  homepage?: string | null;
  skills: string[];
  checks?: RepoChecks | null;
}
/** What a repository contains, read from its file list and README. Null fields were not looked at. */
export interface RepoChecks {
  readmeChars: number;
  readmeHeadings: string[];
  readmeImages: number;
  licence: string | null;
  hasTests: boolean;
  hasCi: boolean;
  hasEnvExample: boolean;
  /** Commands named in the root package.json. */
  scripts: string[];
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'bun' | null;
}

export interface PresenceSource {
  n: number;
  kind: 'profile' | 'experience' | 'project' | 'achievement' | 'education' | 'certification' | 'github' | 'learning';
  id: string;
  label: string;
  text: string;
}
export interface PresenceDraft {
  text: string;
  sources: PresenceSource[];
  /** Each paragraph or list item with the sources it came from. */
  trace: Array<{ text: string; refs: number[] }>;
  missing: string[];
}

const stop = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const joinAnd = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const PAST = /^(?:[A-Z][a-z]+ed|Built|Rebuilt|Led|Wrote|Rewrote|Ran|Won|Taught|Grew|Cut|Set up|Made|Drove|Oversaw|Took|Brought|Began|Kept|Held|Sold|Spoke|Gave|Found|Chose|Put)\b/;

/** "over 4 years", "4 years", or null below one year. */
export function yearsText(years: number): string | null {
  const n = Math.floor(years);
  if (n < 1) return null;
  return `${years - n >= 0.1 ? 'over ' : ''}${n} ${n === 1 ? 'year' : 'years'}`;
}

/** "Built the API" becomes "I built the API". Any other wording is kept as it is. */
const spoken = (line: string, who: string) => stop(PAST.test(line.trim()) ? `${who} ${line.trim()[0].toLowerCase()}${line.trim().slice(1)}` : line);
const achievementText = (a: PresenceAchievement) => [a.action, a.result].filter((x): x is string => !!x?.trim()).map(stop).join(' ');
const workText = (w: PresenceWork) => [[w.title, w.organization, w.dates].filter(Boolean).join(', '), w.description, ...w.bullets, w.skills.length ? `Skills: ${w.skills.join(', ')}` : null, w.url].filter(Boolean).join('\n');

class Builder {
  sources: PresenceSource[] = [];
  trace: PresenceDraft['trace'] = [];
  missing: string[] = [];
  private out: string[] = [];
  cite(kind: PresenceSource['kind'], id: string, label: string, text: string): number {
    const known = this.sources.find((s) => s.kind === kind && s.id === id);
    if (known) return known.n;
    this.sources.push({ n: this.sources.length + 1, kind, id, label, text });
    return this.sources.length;
  }
  add(text: string, refs: number[], shown = text) {
    this.out.push(shown);
    this.trace.push({ text, refs: [...new Set(refs)] });
  }
  plain(text: string) {
    this.out.push(text);
  }
  done(sep = '\n\n'): PresenceDraft {
    // List items belong together; everything else is its own paragraph.
    const text = this.out.reduce((s, x) => (s ? `${s}${sep === '\n\n' && x.startsWith('- ') && s.split('\n').pop()!.startsWith('- ') ? '\n' : sep}${x}` : x), '');
    return { text, sources: this.sources, trace: this.trace, missing: this.missing };
  }
}

export interface PresenceOptions {
  voice?: 'first' | 'third';
}

/** A first draft from confirmed records only. */
export function draftPresence(type: Exclude<PresenceType, 'case_study' | 'readme'>, f: PresenceFacts, opts: PresenceOptions = {}): PresenceDraft {
  const b = new Builder();
  const years = yearsText(f.years);
  const current = f.experience.find((e) => e.current) ?? null;
  const wantsThird = (opts.voice ?? (type.startsWith('biography') ? 'third' : 'first')) === 'third';
  const third = wantsThird && !!f.name;
  if (wantsThird && !f.name) b.missing.push('Add your name to your Career Profile. Until then this text is in the first person.');
  const first = third ? f.name!.trim().split(/\s+/)[0] : 'I';
  const identity = () =>
    b.cite('profile', 'identity', 'Your profile', [f.name, f.role, years ? `Professional experience: ${years} (${f.years}, overlapping jobs counted once)` : null].filter(Boolean).join('\n'));
  const skillsRef = () => b.cite('profile', 'skills', 'Your confirmed skills', f.skills.join(', '));
  const workRef = (w: PresenceWork, kind: 'experience' | 'project') => b.cite(kind, w.id, [w.title, w.organization].filter(Boolean).join(', '), workText(w));
  const achRef = (a: PresenceAchievement) => b.cite('achievement', a.id, a.title, [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n'));

  /** One sentence about what is being learned, when it names skills that are not in the profile yet. */
  const learningNow = () => {
    const known = new Set(f.skills.map((s) => normalizeSkill(s).toLowerCase()));
    const items = (f.learning ?? []).map((l) => ({ ...l, skills: l.skills.filter((s) => !known.has(normalizeSkill(s).toLowerCase())) })).filter((l) => l.skills.length);
    const skills = [...new Set(items.flatMap((l) => l.skills))].slice(0, 3);
    if (!skills.length) return;
    const used = items.filter((l) => l.skills.some((s) => skills.includes(s)));
    b.add(`${third ? `${first} is` : 'I am'} currently learning ${joinAnd(skills)}.`, used.map((l) => b.cite('learning', l.id, `Learning: ${l.title}`, `Learning now, not finished: ${l.title}. ${l.skills.join(', ')}`)));
  };

  if (!f.role) b.missing.push('Add a headline or a current role to your Career Profile. The text needs to say what you do.');
  if (!f.skills.length) b.missing.push('Confirm a few skills in your Career Profile.');

  if (type === 'linkedin_headline') {
    const max = PRESENCE_TYPES.linkedin_headline.max;
    const parts: Array<[string, number]> = [];
    if (f.role) parts.push([f.role, identity()]);
    const skills: string[] = [];
    for (const s of f.skills.slice(0, 6)) if (`${f.role ?? ''} | ${[...skills, s].join(', ')} | ${years ?? ''} of experience`.length <= max) skills.push(s);
    if (skills.length) parts.push([skills.join(', '), skillsRef()]);
    if (years) parts.push([`${years[0].toUpperCase()}${years.slice(1)} of experience`, identity()]);
    if (parts.length) b.add(parts.map((p) => p[0]).join(' | '), parts.map((p) => p[1]));
    return b.done(' | ');
  }

  if (type === 'github_profile') {
    b.plain(`# ${f.name?.trim() ? `Hi, I am ${f.name.trim()}` : 'Hi'}`);
    if (!f.name) b.missing.push('Add your name to your Career Profile, so that the first line can say who you are.');
  }

  // Opening: who, how long, where.
  if (f.role) {
    const article = /^[aeiou]/i.test(f.role) ? 'an' : 'a';
    const where = current?.organization ? `, currently at ${current.organization}` : '';
    b.add(`${third ? `${f.name} is` : 'I am'} ${article} ${f.role}${years ? ` with ${years} of professional experience` : ''}${where}.`, [identity(), ...(where ? [workRef(current!, 'experience')] : [])]);
  }

  // The strongest things to tell: achievements that say what changed, then lines from the newest work.
  type Item = { text: string; ref: () => number };
  const told: Item[] = f.achievements.filter((a) => a.action?.trim() && a.result?.trim()).map((a) => ({ text: achievementText(a), ref: () => achRef(a) }));
  if (!told.length) b.missing.push('No achievement with a result is ready in your Evidence Vault. One or two would say more than a list of tasks.');
  const lines: Item[] = [...f.experience].sort((a, c) => Number(!!c.current) - Number(!!a.current)).flatMap((e) => e.bullets.slice(0, 3).map((x) => ({ text: stop(x), ref: () => workRef(e, 'experience') })));
  const projects = f.projects.filter((p) => p.description || p.bullets.length);
  const projectLine = (p: PresenceWork) => `${p.title}: ${stop(p.description?.trim() || p.bullets[0])}${p.url ? ` ${p.url}` : ''}`;

  if (type === 'biography_short' || type === 'biography' || type === 'portfolio_profile') {
    const n = type === 'biography' ? 4 : 1;
    const picked = [...told, ...lines].slice(0, n);
    for (const x of picked) b.add(spoken(x.text, first), [x.ref()]);
    if (f.skills.length) b.add(`${third ? `${first} works` : 'I work'} with ${joinAnd(f.skills.slice(0, type === 'biography' ? 8 : 5))}.`, [skillsRef()]);
    if (type === 'biography') {
      const edu = f.education[0];
      if (edu) b.add(`Education: ${stop(edu.text)}`, [b.cite('education', edu.id, edu.text, edu.text)]);
      if (f.certifications.length) b.add(`Certificates: ${stop(f.certifications.slice(0, 3).map((c) => c.text).join('; '))}`, f.certifications.slice(0, 3).map((c) => b.cite('certification', c.id, c.text, c.text)));
    }
    if (type === 'portfolio_profile') b.missing.push('Say how people can reach you. Your contact details are left out, because this text is public.');
    // Short texts read better as one paragraph.
    return type === 'biography' ? b.done() : b.done(' ');
  }

  if (type === 'freelance_profile') {
    if (f.skills.length) b.add(`I can help with ${joinAnd(f.skills.slice(0, 6))}.`, [skillsRef()]);
    if (projects.length) {
      b.plain('Work I can show:');
      for (const p of projects.slice(0, 4)) b.add(projectLine(p), [workRef(p, 'project')], `- ${projectLine(p)}`);
    } else b.missing.push('Confirm a project in your Career Profile, so that clients see something you made.');
    const done = [...told, ...lines].slice(0, 3);
    if (done.length) {
      b.plain('What I have done for employers and clients:');
      for (const x of done) b.add(x.text, [x.ref()], `- ${x.text}`);
    }
    b.missing.push('Add how you work: your hours, your time zone and how often you report. Only you know this.');
    b.missing.push('Decide whether to name a rate. CareerOS does not suggest one here.');
    return b.done();
  }

  if (type === 'github_profile') {
    // Only what a reader of GitHub can open. Work without a link belongs in the LinkedIn text.
    const open = projects.filter((p) => p.url);
    if (open.length) {
      b.plain('## Things I have built');
      for (const p of open.slice(0, 5)) b.add(`${p.title}: ${stop(p.description?.trim() || p.bullets[0])} ${p.url}`, [workRef(p, 'project')], `- [${p.title.replace(/[[\]]/g, '')}](${p.url}): ${stop(p.description?.trim() || p.bullets[0])}`);
    } else b.missing.push('Add a link to a project in your Career Profile. A visitor on GitHub wants to open something.');
    if (f.skills.length) {
      b.plain('## What I work with');
      b.add(`${f.skills.slice(0, 15).join(', ')}.`, [skillsRef()]);
    }
    learningNow();
    b.missing.push(`GitHub shows this text on your profile when it is the README of a public repository named ${f.github ? `“${f.github}”` : 'like your user name'}.`);
    return b.done();
  }

  // LinkedIn About
  const done = [...told, ...lines].slice(0, 5);
  if (done.length) {
    b.plain('Some of what I have done:');
    for (const x of done) b.add(x.text, [x.ref()], `- ${x.text}`);
  }
  if (projects.length) {
    b.plain('Projects:');
    for (const p of projects.slice(0, 3)) b.add(projectLine(p), [workRef(p, 'project')], `- ${projectLine(p)}`);
  }
  if (f.skills.length) b.add(`I work with ${joinAnd(f.skills.slice(0, 12))}.`, [skillsRef()]);
  learningNow();
  b.missing.push('Say what people should contact you about. This is left to you, because your current employer can read it too.');
  return b.done();
}

/** One project from problem to result. Parts nobody recorded are asked for, not filled in. */
export function draftCaseStudy(p: PresenceWork, achievements: PresenceAchievement[], repo?: RepoForReadme | null): PresenceDraft {
  const b = new Builder();
  const pr = () => b.cite('project', p.id, p.title, workText(p));
  const mine = achievements.filter((a) => a.about.includes(p.id));
  const ach = (a: PresenceAchievement) => b.cite('achievement', a.id, a.title, [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n'));
  const repoRef = () => b.cite('github', repo!.id, repo!.fullName, [repo!.fullName, repo!.description, repo!.skills.join(', '), repo!.homepage].filter(Boolean).join('\n'));
  b.plain(`# ${p.title}`);
  const intro = p.description?.trim() || null;
  if (intro) b.add(stop(intro), [pr()]);
  else if (repo?.description) b.add(stop(repo.description), [repoRef()]);
  else b.missing.push('Describe the project in one or two sentences.');
  const facts = [p.organization ? `For ${p.organization}` : null, p.dates].filter(Boolean).join(', ');
  if (facts) b.add(facts, [pr()], `*${facts}*`);

  const problem = mine.filter((a) => a.situation?.trim() || a.task?.trim());
  if (problem.length) {
    b.plain('## The problem');
    for (const a of problem) b.add([a.situation, a.task].filter((x): x is string => !!x?.trim()).map(stop).join(' '), [ach(a)]);
  } else b.missing.push('What was the problem, and for whom? Add an achievement for this project with its situation.');

  const actions = mine.filter((a) => a.action?.trim());
  if (p.bullets.length || actions.length) {
    b.plain('## What I did');
    for (const x of p.bullets) b.add(stop(x), [pr()], `- ${stop(x)}`);
    for (const a of actions) b.add(stop(a.action!), [ach(a)], `- ${stop(a.action!)}`);
  } else b.missing.push('What was your own part? Add it to the project in your Career Profile.');

  const skills = [...new Set([...p.skills, ...(repo?.skills ?? [])].map(normalizeSkill))];
  if (skills.length) {
    b.plain('## Built with');
    b.add(`${skills.slice(0, 15).join(', ')}.`, [...(p.skills.length ? [pr()] : []), ...(repo?.skills.length ? [repoRef()] : [])]);
  }
  const results = mine.filter((a) => a.result?.trim());
  if (results.length) {
    b.plain('## Result');
    for (const a of results) b.add(stop(a.result!), [ach(a)], `- ${stop(a.result!)}`);
  } else b.missing.push('What changed because of it? Without a result this reads like a list of tasks.');
  const links = [p.url, repo?.homepage, repo ? `https://github.com/${repo.fullName}` : null].filter((x, i, xs): x is string => !!x && xs.indexOf(x) === i);
  if (links.length) {
    b.plain('## Links');
    for (const l of links) b.add(l, [l === p.url ? pr() : repoRef()], `- ${l}`);
  }
  if (p.organization) b.missing.push(`Check that ${p.organization} allows you to describe this work in public.`);
  return b.done();
}

export const README_PARTS: Array<{ key: string; title: string; re: RegExp; why: string }> = [
  { key: 'setup', title: 'Run it locally', re: /\b(install\w*|set ?up|getting started|quick ?start|run(?:ning)?|usage|development|how to (?:use|run))\b/i, why: 'A reader needs to know how to start it.' },
  { key: 'stack', title: 'Built with', re: /\b(built with|tech(?:nolog(?:y|ies))?(?: stack)?|stack|tools)\b/i, why: 'Recruiters look for this first.' },
  { key: 'features', title: 'What it does', re: /\b(features?|what it does|overview|about|introduction|description)\b/i, why: 'Say what someone can do with it.' },
  { key: 'config', title: 'Settings', re: /\b(config\w*|environment|settings|\.env)\b/i, why: 'Name the settings it needs.' },
  { key: 'tests', title: 'Tests', re: /\btests?|testing\b/i, why: 'Shows that the project is checked.' },
  { key: 'licence', title: 'Licence', re: /\blicen[cs]e\b/i, why: 'Without one, nobody may reuse the code.' },
];
export const readmeHas = (c: RepoChecks, key: string) => c.readmeHeadings.some((h) => README_PARTS.find((p) => p.key === key)!.re.test(h));

/** README sections that are missing and can be written from the repository itself. The rest is asked for. */
export function draftReadme(r: RepoForReadme): PresenceDraft {
  const b = new Builder();
  const c = r.checks;
  const ref = () =>
    b.cite('github', r.id, r.fullName, [r.fullName, r.name, r.description, r.homepage, r.skills.join(', '), c?.licence, c?.scripts.length ? `Scripts: ${c.scripts.join(', ')}` : null].filter(Boolean).join('\n'));
  if (!c) {
    b.missing.push('Sync GitHub again, so that CareerOS can see which sections and files this repository has.');
    return b.done();
  }
  const pm = c.packageManager ?? 'npm';
  const run = (s: string) => (pm === 'npm' && s !== 'start' && s !== 'test' ? `npm run ${s}` : `${pm} ${s}`);
  if (!c.readmeChars) {
    b.plain(`# ${r.name}`);
    if (r.description) b.add(stop(r.description), [ref()]);
  }
  if (!r.description) b.missing.push('Add a one-line description to the repository on GitHub. It is the first thing people read.');
  if (!readmeHas(c, 'features')) b.missing.push('Write “What it does”: three to five things someone can do with it. Only you know which matter.');
  if (r.homepage && /^https:\/\//.test(r.homepage) && !c.readmeHeadings.some((h) => /\b(demo|live)\b/i.test(h))) {
    b.plain('## Live site');
    b.add(r.homepage, [ref()]);
  }
  if (!readmeHas(c, 'stack') && r.skills.length) {
    b.plain('## Built with');
    for (const s of r.skills.slice(0, 12)) b.add(s, [ref()], `- ${s}`);
  }
  const start = c.scripts.find((s) => s === 'dev') ?? c.scripts.find((s) => s === 'start');
  if (!readmeHas(c, 'setup')) {
    if (start) {
      b.plain('## Run it locally');
      const code = ['```bash', `git clone https://github.com/${r.fullName}.git`, `cd ${r.name}`, `${pm} install`, run(start), '```'].join('\n');
      b.add(code, [ref()]);
    } else b.missing.push('Write how to start the project. No start command was found in the repository.');
  }
  if (c.hasEnvExample && !readmeHas(c, 'config')) {
    b.plain('## Settings');
    b.add('Copy `.env.example` to `.env` and fill in your own values.', [ref()]);
  }
  if (!readmeHas(c, 'tests')) {
    if (c.scripts.includes('test')) {
      b.plain('## Tests');
      b.add(['```bash', run('test'), '```'].join('\n'), [ref()]);
    } else if (!c.hasTests) b.missing.push('There are no tests yet. Even a few show that the project works.');
  }
  if (c.licence && !readmeHas(c, 'licence')) {
    b.plain('## Licence');
    b.add(`${c.licence}. See the licence file.`, [ref()]);
  } else if (!c.licence) b.missing.push('Choose a licence on GitHub. Without one, nobody may reuse the code.');
  if (!c.readmeImages) b.missing.push('Add a screenshot or a short recording. It shows more than any description.');
  return b.done();
}

export interface PresenceIssue {
  level: 'error' | 'warning';
  code: 'length' | 'figure' | 'placeholder' | 'skill' | 'learning' | 'empty_words' | 'contact' | 'empty';
  message: string;
  /** The words it is about. */
  items?: string[];
}
const LEARNING_WORDS = /\b(learn\w*|study\w*|studied|course|training in|getting into|exploring)\b/i;
const EMPTY_WORDS = /\b(guru|ninja|rock ?star|wizard|world[- ]class|best[- ]in[- ]class|results?[- ](?:driven|oriented)|highly motivated|passionate|go[- ]getter|thought leader|synerg\w+|dynamic (?:professional|individual)|proven track record|think(?:s|ing)? outside the box|hard[- ]working)\b/gi;

/**
 * Checks a text before you approve it. Errors: too long, a figure that is not in your records, placeholder text.
 * Warnings: skills you have not confirmed, words that say nothing, contact details in a public text.
 */
export function checkPresence(type: PresenceType, text: string, evidence: { text: string; skills: string[]; learning?: string[] }): PresenceIssue[] {
  const out: PresenceIssue[] = [];
  const add = (level: PresenceIssue['level'], code: PresenceIssue['code'], message: string, items?: string[]) => out.push({ level, code, message, ...(items ? { items } : {}) });
  const t = text.trim();
  if (!t) return [{ level: 'error', code: 'empty', message: 'There is no text yet.' }];
  const max = PRESENCE_TYPES[type].max;
  if (t.length > max) add('error', 'length', `${t.length - max} characters too long (${t.length} of ${max}).`);
  const figures = unsupportedClaims(t, evidence.text);
  if (figures.length) add('error', 'figure', `Not in your records: ${figures.slice(0, 6).join(', ')}. Add proof in the Evidence Vault, or take ${figures.length === 1 ? 'it' : 'them'} out.`, figures);
  if (/\[[A-Z][^\]]{1,40}\](?!\()|\{\{[^}]+\}\}|\bTODO\b|\blorem ipsum\b|\bXX+%?/.test(t)) add('error', 'placeholder', 'Fill in or remove the placeholder text.');
  const known = new Set([...evidence.skills, ...extractSkills(evidence.text)].map((s) => normalizeSkill(s).toLowerCase()));
  const norm = (s: string) => normalizeSkill(s).toLowerCase();
  const studied = new Set((evidence.learning ?? []).map(norm));
  const unknown = extractSkills(t).filter((s) => !known.has(norm(s)));
  // A skill you are learning is fine where the sentence says so.
  const claimed = [...new Set(evidence.learning ?? [])].filter((s) => !known.has(norm(s)) && t.split(/(?<=[.!?])\s+|\n+/).some((x) => !LEARNING_WORDS.test(x) && mentionsSkill(x, s)));
  if (claimed.length) add('warning', 'learning', `You are still learning ${joinAnd(claimed)}. Say that you learn ${claimed.length === 1 ? 'it' : 'them'}, or take ${claimed.length === 1 ? 'it' : 'them'} out.`, claimed);
  const skills = unknown.filter((s) => !studied.has(norm(s)));
  if (skills.length) add('warning', 'skill', `Not confirmed in your profile: ${skills.slice(0, 8).join(', ')}. Be ready to show where you used ${skills.length === 1 ? 'it' : 'them'}.`, skills);
  const empty = [...new Set((t.match(EMPTY_WORDS) ?? []).map((x) => x.toLowerCase()))];
  if (empty.length) add('warning', 'empty_words', `Many profiles say this, and it proves nothing: ${empty.join(', ')}. Say what you did instead.`, empty);
  if (/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(t) || /(?:\+|\b00)\d[\d\s().-]{7,}\d/.test(t)) add('warning', 'contact', 'This text shows an email address or a phone number to everyone.');
  return out;
}

/** What employers name for a role, limited to what your confirmed records show. */
export interface BrandKeywords {
  role: string | null;
  posts: number;
  employers: number;
  /** Skills they name that you can show, most named first. */
  skills: string[];
}
export interface BrandCheck {
  key: 'evidence' | 'learning' | 'empty_words' | 'current' | 'keywords' | 'length' | 'contact';
  state: 'ok' | 'warn' | 'fail' | 'none';
  text: string;
}
const quoted = (xs: string[]) => joinAnd(xs.slice(0, 5).map((x) => `“${x}”`));

/** The checks shown beside a text: its claims, what the public version says without proof, and the words of the target role. */
export function brandChecks(i: { type: PresenceType; text: string; issues: PresenceIssue[]; current: string | null; currentIssues: PresenceIssue[]; keywords: BrandKeywords }): BrandCheck[] {
  const out: BrandCheck[] = [];
  const of = (code: PresenceIssue['code']) => i.issues.find((x) => x.code === code);
  const written = !!i.text.trim();
  if (written) {
    const open = [of('figure'), of('skill'), of('placeholder')].filter((x): x is PresenceIssue => !!x);
    if (!open.length) out.push({ key: 'evidence', state: 'ok', text: 'Every figure and skill in it is in your confirmed records' });
    for (const x of open) out.push({ key: 'evidence', state: x.level === 'error' ? 'fail' : 'warn', text: x.message });
    if (of('learning')) out.push({ key: 'learning', state: 'warn', text: of('learning')!.message });
    if (of('empty_words')) out.push({ key: 'empty_words', state: 'warn', text: of('empty_words')!.message });
    if (of('contact')) out.push({ key: 'contact', state: 'warn', text: of('contact')!.message });
    if (of('length')) out.push({ key: 'length', state: 'fail', text: of('length')!.message });
  }
  if (i.current?.trim()) {
    const bad = i.currentIssues.filter((x) => ['figure', 'skill', 'learning', 'empty_words'].includes(x.code)).flatMap((x) => x.items ?? []);
    const low = i.text.toLowerCase();
    const still = bad.filter((x) => low.includes(x.toLowerCase()));
    const gone = bad.filter((x) => !still.includes(x));
    if (!bad.length) out.push({ key: 'current', state: 'ok', text: 'Nothing in your current version is missing from your records' });
    else if (gone.length) out.push({ key: 'current', state: 'warn', text: `Your current version says ${quoted(gone)}: nothing in your records backs ${gone.length === 1 ? 'it' : 'them'}${written ? `, so the suggestion leaves ${gone.length === 1 ? 'it' : 'them'} out` : ''}` });
  }
  const k = i.keywords;
  if (written) {
    if (!k.role) out.push({ key: 'keywords', state: 'none', text: 'Add a target job title to your Career profile to compare the text with what employers ask for' });
    else if (!k.posts) out.push({ key: 'keywords', state: 'none', text: `No saved job posts for ${k.role} yet, so its keywords cannot be compared` });
    else if (!k.skills.length) out.push({ key: 'keywords', state: 'none', text: `Your confirmed records show none of the skills that ${k.role} posts name most` });
    else {
      const want = k.skills.slice(0, i.type === 'linkedin_headline' ? 3 : 8);
      const missing = want.filter((s) => !mentionsSkill(i.text, s));
      const base = `of ${want.length} skills that ${k.role} posts name and you can show`;
      out.push(missing.length <= want.length / 2 ? { key: 'keywords', state: 'ok', text: `It names ${want.length - missing.length} ${base}${missing.length ? `. Not in it: ${missing.join(', ')}` : ''}` } : { key: 'keywords', state: 'warn', text: `It names only ${want.length - missing.length} ${base}. Not in it: ${missing.slice(0, 5).join(', ')}` });
    }
  }
  return out;
}
