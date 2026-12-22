import { describe, expect, it } from 'vitest';
import { PRESENCE_TYPES } from './constants';
import { portfolioHealth, projectHealth, projectsForJob, type ProjectForHealth } from './portfolio-health';
import { brandChecks, checkPresence, draftCaseStudy, draftPresence, draftReadme, yearsText, type PresenceFacts, type RepoChecks } from './presence';

const F: PresenceFacts = {
  name: 'Dana Fixture',
  role: 'Emergency Nurse',
  years: 4.3,
  experience: [
    { id: 'e2', title: 'Nurse', organization: 'FIXTURE Old Hospital', bullets: ['Trained two new colleagues'], skills: [], current: false },
    { id: 'e1', title: 'Emergency Nurse', organization: 'FIXTURE Hospital', bullets: ['Led the night shift', 'Responsible for triage'], skills: [], current: true },
  ],
  projects: [{ id: 'p1', title: 'Handover checklist', description: 'A one-page checklist for shift changes', bullets: ['Wrote the first version'], skills: ['Patient Care'], url: 'https://example.com/checklist' }],
  achievements: [{ id: 'a1', title: 'Faster triage', situation: 'Patients waited too long', action: 'Introduced a second triage desk.', result: 'Waiting time fell by 20%', skills: [], about: ['p1'] }],
  skills: ['Triage', 'Patient Care', 'Leadership'],
  education: [{ id: 'd1', text: 'BSc Nursing, FIXTURE University' }],
  certifications: [{ id: 'c1', text: 'Advanced Life Support' }],
};
const evidence = (d: { sources: Array<{ text: string }> }) => ({ text: d.sources.map((s) => s.text).join('\n'), skills: F.skills });
const checks = (x: Partial<RepoChecks> = {}): RepoChecks => ({ readmeChars: 900, readmeHeadings: ['Overview', 'Getting started'], readmeImages: 1, licence: 'MIT', hasTests: true, hasCi: true, hasEnvExample: false, scripts: ['dev', 'test'], packageManager: 'pnpm', ...x });

describe('texts about you', () => {
  it('rounds experience down', () => {
    expect([yearsText(0.8), yearsText(1), yearsText(4.05), yearsText(4.3)]).toEqual([null, '1 year', '4 years', 'over 4 years']);
  });
  it('writes every kind from confirmed records, inside the limit and with sources', () => {
    for (const type of ['linkedin_headline', 'linkedin_about', 'biography_short', 'biography', 'freelance_profile', 'portfolio_profile', 'github_profile'] as const) {
      const d = draftPresence(type, F);
      expect(d.text.length, type).toBeLessThanOrEqual(PRESENCE_TYPES[type].max);
      expect(d.text.length, type).toBeGreaterThan(40);
      expect(checkPresence(type, d.text, evidence(d)), type).toEqual([]);
      for (const t of d.trace) {
        expect(t.refs.length, t.text).toBeGreaterThan(0);
        for (const r of t.refs) expect(d.sources.some((s) => s.n === r)).toBe(true);
      }
    }
  });
  it('puts the current job and proven results first', () => {
    const about = draftPresence('linkedin_about', F).text;
    expect(about).toMatch(/^I am an Emergency Nurse with over 4 years of professional experience, currently at FIXTURE Hospital\./);
    expect(about.indexOf('second triage desk')).toBeLessThan(about.indexOf('Led the night shift'));
    expect(about.indexOf('Led the night shift')).toBeLessThan(about.indexOf('Trained two'));
  });
  it('a biography in the third person uses the name and no pronoun', () => {
    const bio = draftPresence('biography', F).text;
    expect(bio).toContain('Dana introduced a second triage desk.');
    expect(bio).toContain('Dana led the night shift.');
    expect(bio).toContain('Responsible for triage.');
    expect(bio).not.toMatch(/\b(he|she|his|her|him)\b/i);
    expect(draftPresence('biography_short', F, { voice: 'first' }).text).toMatch(/^I am an .* I introduced a second triage desk\./);
  });
  it('says so when a third-person text has no name to use', () => {
    const d = draftPresence('biography', { ...F, name: null });
    expect(d.text).toMatch(/^I am an Emergency Nurse/);
    expect(d.missing[0]).toMatch(/Add your name/);
  });
  it('asks for what is missing and never fills it in', () => {
    const d = draftPresence('linkedin_about', { ...F, role: null, skills: [], achievements: [], experience: [], projects: [] });
    expect(d.text).toBe('');
    expect(d.missing.join('\n')).toMatch(/headline or a current role[\s\S]*Confirm a few skills[\s\S]*Evidence Vault/);
  });
});

describe('case study', () => {
  it('uses only achievements linked to the project', () => {
    const d = draftCaseStudy(F.projects[0], [...F.achievements, { ...F.achievements[0], id: 'a2', result: 'Something else', about: [] }]);
    expect(d.text).toMatch(/^# Handover checklist\n\nA one-page checklist for shift changes\./);
    for (const h of ['## The problem', '## What I did', '## Built with', '## Result', '## Links']) expect(d.text).toContain(h);
    expect(d.text).toContain('- Waiting time fell by 20%.');
    expect(d.text).not.toContain('Something else');
    expect(d.missing).toEqual([]);
  });
  it('names the parts nobody recorded', () => {
    const d = draftCaseStudy({ id: 'x', title: 'X', organization: 'FIXTURE Ltd', bullets: [], skills: [] }, []);
    expect(d.text).toBe('# X\n\n*For FIXTURE Ltd*');
    expect(d.missing.join('\n')).toMatch(/one or two sentences[\s\S]*What was the problem[\s\S]*own part[\s\S]*What changed[\s\S]*FIXTURE Ltd allows/);
  });
});

describe('README', () => {
  const repo = { id: 'r', name: 'demo', fullName: 'someone/demo', description: 'A demo', homepage: 'https://demo.example', skills: ['React'] };
  it('writes only the sections that are missing', () => {
    const d = draftReadme({ ...repo, checks: checks({ hasEnvExample: true }) });
    expect(d.text).not.toContain('## Run it locally');
    expect(d.text).toContain('## Built with\n\n- React');
    expect(d.text).toContain('## Settings');
    expect(d.text).toContain('```bash\npnpm test\n```');
    expect(d.text).toContain('MIT');
    expect(d.text).not.toMatch(/^# /);
  });
  it('starts one from nothing, and invents no command', () => {
    const d = draftReadme({ ...repo, checks: checks({ readmeChars: 0, readmeHeadings: [], readmeImages: 0, licence: null, hasTests: false, scripts: [], packageManager: null }) });
    expect(d.text).toMatch(/^# demo\n\nA demo\./);
    expect(d.text).not.toContain('```');
    expect(d.missing.join('\n')).toMatch(/What it does[\s\S]*how to start[\s\S]*no tests[\s\S]*licence[\s\S]*screenshot/);
    expect(draftReadme({ ...repo, checks: checks({ readmeHeadings: [], packageManager: 'npm', scripts: ['dev'] }) }).text).toContain('npm install\nnpm run dev');
    expect(draftReadme({ ...repo }).missing.join()).toMatch(/Sync GitHub again/);
  });
});

describe('checks before approval', () => {
  const ev = { text: 'Waiting time fell by 20%. Emergency Nurse', skills: ['Triage'] };
  const codes = (t: string, type: Parameters<typeof checkPresence>[0] = 'linkedin_about') => checkPresence(type, t, ev).map((i) => `${i.level}:${i.code}`);
  it('blocks invented figures, placeholders and texts that do not fit', () => {
    expect(codes('I cut waiting time by 20%.')).toEqual([]);
    expect(codes('I cut waiting time by 45%.')).toEqual(['error:figure']);
    expect(codes('I work at [Company] today.')).toEqual(['error:placeholder']);
    expect(codes('See [my site](https://example.com).')).toEqual([]);
    expect(codes('x'.repeat(221), 'linkedin_headline')).toEqual(['error:length']);
    expect(codes('  ')).toEqual(['error:empty']);
  });
  it('warns about unconfirmed skills, empty words and contact details', () => {
    expect(codes('I use Kubernetes.')).toEqual(['warning:skill']);
    expect(codes('A results-driven nurse.')).toEqual(['warning:empty_words']);
    expect(codes('Write to dana@example.com')).toEqual(['warning:contact']);
  });
});

describe('portfolio health', () => {
  const p = (x: Partial<ProjectForHealth> = {}): ProjectForHealth => ({ id: '1', title: 'Demo', description: 'A booking page for clinics, so that patients can plan a visit without calling.', bullets: ['Built the booking flow end to end', 'Added reminders for patients'], skills: ['React', 'Node.js', 'MongoDB'], liveUrl: 'https://demo.example', results: 1, repo: { fullName: 'a/b', topics: ['a', 'b', 'c'], checks: checks() }, ...x });
  const demand = { skills: ['React', 'Node.js', 'MongoDB', 'AWS'], posts: 40 };
  it('gives full marks only when every check is met', () => {
    const h = projectHealth(p(), demand);
    expect(h).toMatchObject({ score: 100, checked: 7 });
    expect(h.checks.every((c) => c.state === 'ok' && !c.todo)).toBe(true);
  });
  it('leaves out what could not be checked, and says so', () => {
    const h = projectHealth(p({ repo: { fullName: 'a/b', topics: [], checks: null }, liveUrl: null }), null);
    expect(h.checks.filter((c) => c.state === 'unknown').map((c) => c.key)).toEqual(['documentation', 'organisation', 'relevance', 'functionality']);
    expect(h).toMatchObject({ checked: 3, score: 67 });
    const noRepo = projectHealth(p({ repo: null }), demand);
    expect(noRepo.checks.filter((c) => c.state === 'na').map((c) => c.key)).toEqual(['documentation', 'organisation']);
  });
  it('every shortfall comes with something to do, and the same advice is grouped', () => {
    const bare = p({ id: '2', title: 'Bare', description: null, bullets: [], skills: ['COBOL'], liveUrl: null, results: 0, repo: { fullName: 'a/c', fork: true, private: true, topics: [], checks: checks({ readmeChars: 0, licence: null, hasTests: false, hasCi: false, readmeImages: 0, readmeHeadings: [] }) } });
    const h = portfolioHealth([bare, p(), { ...bare, id: '3', title: 'Bare 2' }], demand);
    expect(h.projects.map((x) => x.score)).toEqual([100, 0, 0]);
    expect(h.score).toBe(33);
    expect(h.projects[1].checks.every((c) => c.state === 'missing' && c.todo)).toBe(true);
    expect(h.projects[1].notes.join()).toMatch(/private.*fork/);
    expect(h.todo[0].projects).toEqual(['Bare', 'Bare 2']);
    expect(portfolioHealth([], demand)).toEqual({ score: null, projects: [], todo: [] });
  });
  it('picks projects by the skills a post asks for', () => {
    const xs = [{ id: 'a', title: 'A', skills: ['React'], results: 0 }, { id: 'b', title: 'B', skills: ['node.js', 'MongoDB', 'AWS'], results: 0 }, { id: 'c', title: 'C', skills: ['PHP'], results: 3 }];
    const r = projectsForJob(xs, { required: ['Node.js', 'React', 'MongoDB'], preferred: ['AWS', 'React'] });
    expect(r.map((x) => [x.id, x.required, x.preferred])).toEqual([['b', ['Node.js', 'MongoDB'], ['AWS']], ['a', ['React'], []]]);
  });
});

describe('brand page', () => {
  const L: PresenceFacts = { ...F, learning: [{ id: 'l1', title: 'AWS course', skills: ['AWS'] }], github: 'dana' };
  const known = { text: 'Emergency Nurse. Waiting time fell by 20%', skills: F.skills, learning: ['AWS'] };
  it('a GitHub profile README links only what can be opened and says what is being learned', () => {
    const d = draftPresence('github_profile', { ...L, projects: [...F.projects, { id: 'p2', title: 'No link', bullets: ['Internal work'], skills: [], url: null }] as PresenceFacts['projects'] });
    expect(d.text).toMatch(/^# Hi, I am Dana Fixture/);
    expect(d.text).toContain('- [Handover checklist](https://example.com/checklist): A one-page checklist for shift changes.');
    expect(d.text).not.toContain('No link');
    expect(d.text).toContain('I am currently learning AWS.');
    expect(d.sources.some((s) => s.kind === 'learning')).toBe(true);
    expect(d.missing.join(' ')).toContain('“dana”');
  });
  it('a skill that is only being learned may be named as learning, never as known', () => {
    expect(checkPresence('linkedin_about', 'I am currently learning AWS.', known).filter((i) => ['learning', 'skill'].includes(i.code))).toEqual([]);
    const claimed = checkPresence('linkedin_about', 'I build with AWS. I am also learning AWS.', known);
    expect(claimed.find((i) => i.code === 'learning')).toMatchObject({ level: 'warning', items: ['AWS'] });
  });
  it('compares both versions and counts the words of the target role', () => {
    const checksOf = (text: string, current: string | null, skills = ['Triage', 'Patient Care', 'Leadership']) =>
      brandChecks({ type: 'linkedin_about', text, current, issues: checkPresence('linkedin_about', text, known), currentIssues: current ? checkPresence('linkedin_about', current, known) : [], keywords: { role: 'Emergency Nurse', posts: 12, employers: 9, skills } });
    const good = checksOf('Emergency nurse for triage and patient care.', 'Passionate expert in AWS.');
    expect(good.find((c) => c.key === 'evidence')).toMatchObject({ state: 'ok' });
    expect(good.find((c) => c.key === 'current')).toMatchObject({ state: 'warn', text: expect.stringContaining('“AWS”') });
    expect(good.find((c) => c.key === 'current')!.text).toContain('so the suggestion leaves them out');
    expect(good.find((c) => c.key === 'keywords')).toMatchObject({ state: 'ok', text: 'It names 2 of 3 skills that Emergency Nurse posts name and you can show. Not in it: Leadership' });
    // What the suggestion still says is not called "left out".
    expect(checksOf('I know AWS.', 'I know AWS.').find((c) => c.key === 'current')).toBeUndefined();
    expect(checksOf('I raised results by 90%.', null).find((c) => c.key === 'evidence')).toMatchObject({ state: 'fail' });
    expect(checksOf('Nurse.', null, []).find((c) => c.key === 'keywords')).toMatchObject({ state: 'none' });
  });
  it('checks only what is there', () => {
    expect(brandChecks({ type: 'linkedin_headline', text: '', current: null, issues: [], currentIssues: [], keywords: { role: null, posts: 0, employers: 0, skills: [] } })).toEqual([]);
  });
});
