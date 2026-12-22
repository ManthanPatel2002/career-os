import { describe, expect, it } from 'vitest';
import { fieldOf } from './fields';
import { applicationStrategy, jobQuality, postFacts, questionsToClarify, wordingFlags, type JobQualityInput } from './job-quality';
import { roleFit } from './matching';
import { median, outcomeOf } from './outcomes';
import { extractRequirements } from './requirements';
import { isRole, needsRefresh, risingSkills, roleDemand, roleGap, type RolePost } from './role-profile';
import { BUILDS_ON, prerequisites, relatedSkills, unknownGraphSkills } from './skill-graph';
import { canonicalSkill, extractSkills, mentionsSkill } from './skills';
import { clearlyHigher, compareGroups, rateOf } from './stats';

const now = new Date('2026-12-22T00:00:00Z');
const daysAgo = (n: number) => new Date(+now - n * 86400_000);

describe('rates', () => {
  it('gives no percentage for a small sample', () => {
    expect(rateOf(3, 9)).toEqual({ k: 3, n: 9, pct: null, low: null, high: null });
    expect(rateOf(0, 0).pct).toBeNull();
  });
  it('matches the published Wilson interval', () => {
    // 10 of 100: 5.5% to 17.4%.
    expect(rateOf(10, 100)).toEqual({ k: 10, n: 100, pct: 10, low: 5.5, high: 17.4 });
    const none = rateOf(0, 20);
    expect(none.low).toBe(0);
    expect(none.high).toBeGreaterThan(10);
  });
  it('calls a difference only when the ranges do not overlap', () => {
    expect(clearlyHigher(rateOf(8, 20), rateOf(3, 20))).toBe(false);
    expect(clearlyHigher(rateOf(80, 200), rateOf(30, 200))).toBe(true);
    expect(compareGroups([{ name: 'A', rate: rateOf(5, 6) }, { name: 'B', rate: rateOf(1, 50) }])).toMatch(/Too few/);
    expect(compareGroups([{ name: 'A', rate: rateOf(8, 20) }, { name: 'B', rate: rateOf(3, 20) }])).toMatch(/No clear difference/);
    expect(compareGroups([{ name: 'A', rate: rateOf(80, 200) }, { name: 'B', rate: rateOf(30, 200) }])).toMatch(/^A gets more responses than B.*does not show why/);
    expect(compareGroups([{ name: 'A', rate: rateOf(8, 20) }])).toBeNull();
  });
});

describe('application outcomes', () => {
  const step = (to: string, d: number) => ({ type: 'status', to, at: daysAgo(d) });
  it('a rejection after an interview still counts as an interview', () => {
    expect(outcomeOf({ status: 'rejected', appliedAt: daysAgo(30), activity: [step('applied', 30), step('interview', 20), step('rejected', 5)] })).toEqual({ responded: true, interviewed: true, offer: false, rejected: true, waiting: false, daysToResponse: 10 });
    expect(outcomeOf({ status: 'archived', outcome: { result: 'rejected', stage: 'interview' } })).toMatchObject({ interviewed: true, rejected: true, waiting: false });
  });
  it('a status set by mistake and moved back does not count', () => {
    expect(outcomeOf({ status: 'applied', appliedAt: daysAgo(9), activity: [step('interview', 8), step('applied', 8)] })).toMatchObject({ responded: false, waiting: true, daysToResponse: null });
  });
  it('withdrawn is not waiting', () => expect(outcomeOf({ status: 'withdrawn' }).waiting).toBe(false));
  it('median', () => expect([median([]), median([3, 1, 2]), median([1, 2, 3, 10])]).toEqual([null, 2, 2.5]));
});

describe('job wording', () => {
  it('ignores anti-scam notices, product names and compliance text', () => {
    for (const s of [
      'Some of these scams request personal information and even payment for training or job application fees.',
      'EVERSANA would never require personal information nor payment of any application fee.',
      'We do not use other channels such as WhatsApp or Telegram for recruitment.',
      'Build integrations across channels (SMS, WhatsApp, Chat, Voice).',
      'We were the first to go live with the Consent Based Social Security Number Verification service.',
      'Our platform processes application fees for universities.',
      'Send customer messages through the WhatsApp Business API at scale.',
    ]) expect([s, wordingFlags(s)]).toEqual([s, []]);
  });
  it('quotes the sentence that asks', () => {
    const keys = (s: string) => wordingFlags(s).map((f) => f.key);
    expect(keys('Selected candidates pay a refundable security deposit of 2000 INR.')).toEqual(['fee']);
    expect(keys('Share your resume on WhatsApp +91 90000 00000.')).toEqual(['chat_only']);
    expect(keys('Send your CV to hiring.team@gmail.com today.')).toEqual(['personal_email']);
    expect(keys('Please provide your bank account details and Aadhaar before the interview.')).toEqual(['sensitive_data']);
    expect(keys('Work from home and earn $500 per day.')).toEqual(['guaranteed_income']);
    expect(wordingFlags('Great team.\nShare your resume on Telegram: t.me/jobs')[0].quote).toBe('Share your resume on Telegram: t.me/jobs');
  });
});

describe('job quality', () => {
  const base: JobQualityInput = { title: 'Nurse Manager', company: 'City Hospital', location: 'Pune', description: 'We run a large hospital. '.repeat(40), requirements: { requiredSkills: ['Healthcare'], responsibilities: ['Lead the ward'] }, salary: { min: 1, max: 2, currency: 'INR', period: 'year' } as never, postedAt: daysAgo(3), status: 'active', lastConfirmedAt: now, url: 'https://boards.greenhouse.io/city/jobs/1', applyUrl: null, sources: ['greenhouse'], now };
  const state = (i: Partial<JobQualityInput>, key: string) => jobQuality({ ...base, ...i }).signals.find((s) => s.key === key)!;
  it('a complete, fresh listing on the employer’s board has seven good signals', () => {
    expect(jobQuality(base)).toMatchObject({ good: 7, warnings: 0 });
  });
  it('says what is missing and never says fraud', () => {
    const r = jobQuality({ ...base, company: null, location: null, description: 'Pay a joining fee.', requirements: null, salary: null, postedAt: null, url: null, sources: ['manual'], importedManually: true });
    expect(r.warnings).toBe(3);
    expect(r.signals.find((s) => s.key === 'completeness')!.detail).toMatch(/company name, the location, a full description/);
    expect(JSON.stringify(r)).not.toMatch(/fraud|scam/i);
    expect(r.signals.find((s) => s.key === 'wording')!.quotes).toEqual(['Pay a joining fee.']);
  });
  it('recognises the employer by its own site, and nothing else', () => {
    expect(state({ sources: ['remotive'], url: 'https://careers.city.example/1', companyWebsite: 'https://www.city.example' }, 'employer').state).toBe('good');
    expect(state({ sources: ['remotive'], url: 'https://notcity.example/1', companyWebsite: 'https://city.example' }, 'employer').state).toBe('unknown');
    expect(state({ sources: ['remotive'], url: 'https://lever.co.evil.example/1' }, 'employer').state).toBe('unknown');
  });
  it('old, closed and repeated listings', () => {
    expect(state({ postedAt: daysAgo(90) }, 'freshness').state).toBe('warn');
    expect(state({ status: 'closed' }, 'freshness').detail).toMatch(/closed/);
    expect(state({ similar: 2 }, 'duplicates').detail).toMatch(/2 other open listings/);
  });
});

describe('what the post says', () => {
  it('quotes the post and skips equal-opportunity text', () => {
    const f = postFacts('You will join a team of 8 nurses.\nWe hire and give promotion opportunities for growth regardless of race or gender.\nYou get a learning budget each year.\nThis is a 6-month contract.\nPlease include a cover letter.');
    expect(f.map((x) => x.topic)).toEqual(['team', 'growth', 'stability', 'apply']);
    expect(f[1].quote).toBe('You get a learning budget each year.');
  });
  it('asks only about what is open', () => {
    const all = { salary: null, workMode: 'remote', eligible: false, homeCountry: 'India', employmentType: 'unknown', minYears: null, responsibilities: [], missingSkills: ['Vue.js'], facts: [], employerKnown: true };
    expect(questionsToClarify(all).join(' ')).toMatch(/pay range.*from India.*permanent.*Vue\.js/);
    expect(questionsToClarify({ ...all, salary: { min: 1, max: 2, currency: 'USD', period: 'year' } as never, eligible: true, employmentType: 'full_time', responsibilities: ['x'], missingSkills: [], facts: [{ topic: 'team' }, { topic: 'apply' }] })).toEqual([]);
  });
});

describe('application strategy', () => {
  const base = { score: 70, closed: false, company: 'City Hospital', employerDirect: true, wordingWarning: false, age: 5, lead: [{ name: 'Ward rota', skills: ['People Management'] }], missing: [{ skill: 'Vue.js', similarOwned: ['React.js'] }, { skill: 'Kafka', similarOwned: [] }], contacts: [{ id: 'c1', name: 'Sam' }], applied: false };
  it('uses only the facts given', () => {
    const s = applicationStrategy(base);
    expect(s.headline).toMatch(/tailored/);
    expect(s.steps.map((x) => x.text)).toEqual(['Lead with “Ward rota”. It shows People Management.', 'Say how your React.js experience carries over to Vue.js.', 'Kafka is not in your profile. Add it if you have it. If not, be ready to say how you would learn it.', 'You know Sam at City Hospital. Ask about the role before you apply.', 'Apply on the employer’s own page.']);
    expect(s.steps[3].href).toBe('/contacts/c1');
  });
  it('closed, already applied and low fit', () => {
    expect(applicationStrategy({ ...base, closed: true }).headline).toMatch(/closed/);
    expect(applicationStrategy({ ...base, applied: true }).steps).toEqual([]);
    expect(applicationStrategy({ ...base, score: 30 }).headline).toMatch(/Low fit/);
    expect(applicationStrategy({ ...base, wordingWarning: true, age: 90 }).steps.slice(0, 2).map((x) => x.text).join(' ')).toMatch(/Check the employer first.*still open/);
  });
});

describe('skill relations', () => {
  it('uses only known skills and has no circles', () => {
    expect(unknownGraphSkills()).toEqual([]);
    const walk = (s: string, seen: string[]): void => {
      expect(seen).not.toContain(s);
      for (const p of BUILDS_ON[s] ?? []) walk(p, [...seen, s]);
    };
    for (const s of Object.keys(BUILDS_ON)) walk(s, []);
  });
  it('follows aliases', () => {
    expect(prerequisites('nextjs')).toEqual(['React.js']);
    expect(relatedSkills('react')).toEqual(expect.arrayContaining(['Vue.js', 'JavaScript', 'Next.js']));
  });
});

describe('roles', () => {
  it('recognises spelling variants, and needs every defining word', () => {
    for (const t of ['Senior Fullstack Developer (React + Node)', 'Full-Stack Engineer', 'Full stack .Net Developer - Remote']) expect([t, isRole(t, 'Full Stack Developer')]).toEqual([t, true]);
    expect(isRole('React JS Developer', 'React.js Developer')).toBe(true);
    expect(isRole('React Native Developer', 'React Developer')).toBe(false);
    expect(isRole('Full Stack Marketer', 'Full Stack Developer')).toBe(false);
    expect(isRole('Ward Nurse Manager', 'Nurse Manager')).toBe(true);
    expect(isRole('Backend Engineer', 'Software Engineer')).toBe(false);
  });
  const post = (requiredSkills: string[], preferredSkills: string[] = [], extra: Partial<RolePost> = {}): RolePost => ({ title: 'x', company: null, requiredSkills, preferredSkills, ...extra });
  it('counts each employer once, however many posts repeat the text', () => {
    const big = Array.from({ length: 50 }, () => post(['AWS'], [], { company: 'Big Co' }));
    const d = roleDemand([...big, post(['React.js'], [], { company: 'A' }), post(['React.js'], [], { company: 'B' })]);
    expect(d).toMatchObject({ posts: 52, employers: 3, skills: [{ skill: 'React.js', employers: 2, required: 2, pct: 67 }] });
  });
  it('recruiting and benefits text is not a skill, but the skill itself is still found', () => {
    const of = (s: string) => extractRequirements('Engineering Manager', s).requiredSkills;
    expect(of('We are hiring! Our recruitment process is fair. You get healthcare and dental.')).toEqual([]);
    expect(of('Own the hiring plan for your team. Experience with healthcare data.')).toEqual(['Healthcare', 'Hiring']);
    expect(canonicalSkill('hiring')).toBe('Hiring');
    // The program, not the verb.
    for (const x of ['Good Excel skills', 'SQL, Excel, Tableau', 'I built a sheet in Excel.', 'Excel and Word']) expect([x, extractSkills(x).includes('Microsoft Excel'), mentionsSkill(x, 'Excel')]).toEqual([x, true, true]);
    for (const x of ['You excel at sales', 'Excel in a busy team', 'We move fast. Excel at what you do.']) expect([x, extractSkills(x).includes('Microsoft Excel')]).toEqual([x, false]);
    expect(canonicalSkill('Excel')).toBe('Microsoft Excel');
  });
  it('an employer named like a skill does not ask for it', () => {
    const text = 'GitLab is an open core company. At GitLab you build in Ruby and PostgreSQL.';
    expect(extractRequirements('Backend Engineer', text, 'GitLab').requiredSkills).toEqual(['PostgreSQL']);
    expect(extractRequirements('Backend Engineer', `${text} You know git well.`, 'gitlab').requiredSkills).toEqual(['Git', 'PostgreSQL']);
    expect(extractRequirements('Backend Engineer', text, 'Acme').requiredSkills).toContain('Git');
    expect(extractRequirements('Engineer', 'Twilio Segment uses TypeScript.', 'Twilio Inc.').requiredSkills).toEqual(['TypeScript']);
  });
  it('counts posts, not mentions, and drops one-off skills', () => {
    const d = roleDemand([post(['React.js', 'react'], [], { minYears: 2 }), post(['React.js'], ['AWS'], { minYears: 5 }), post([], ['AWS']), post(['Citus'])]);
    expect(d.skills).toEqual([{ skill: 'React.js', employers: 2, required: 2, pct: 50 }, { skill: 'AWS', employers: 2, required: 0, pct: 50 }]);
    expect(d.years).toEqual({ median: 3.5, posts: 2 });
  });
  it('separates backed, stale, claimed, unconfirmed and missing skills', () => {
    const posts = [1, 2, 3].map(() => post(['React.js', 'Next.js', 'Docker', 'Redis', 'Kubernetes', 'MongoDB']));
    const mk = (name: string, x: object = {}) => ({ name, confirmed: true, strength: 'demonstrated' as const, proficiency: null, lastUsed: 'present', ...x });
    const g = roleGap(posts, [mk('React.js', { proficiency: 4 }), mk('MongoDB', { lastUsed: '2023-01' }), mk('Docker', { strength: 'self_reported', lastUsed: null }), mk('Redis', { confirmed: false })], now);
    expect(Object.fromEntries(g.rows.map((r) => [r.skill, r.state]))).toEqual({ 'React.js': 'backed', MongoDB: 'refresh', Docker: 'claimed', Redis: 'unconfirmed', 'Next.js': 'missing', Kubernetes: 'missing' });
    expect(g.rows.find((r) => r.skill === 'Next.js')).toMatchObject({ helpedBy: ['React.js'], learnFirst: [] });
    expect(g.rows.find((r) => r.skill === 'Kubernetes')).toMatchObject({ helpedBy: ['Docker'], learnFirst: ['Linux'] });
    expect([g.covered, g.backed]).toEqual([3, 1]);
  });
  it('refresh starts after a year', () => {
    expect([needsRefresh('present', now), needsRefresh(null, now), needsRefresh('2026-01', now), needsRefresh('2025-11', now)]).toEqual([false, false, false, true]);
  });
  it('reports rising skills only with enough posts in both periods', () => {
    const many = (n: number, age: number, withAi: number) => Array.from({ length: n }, (_, i) => post(i < withAi ? ['AI Agents', 'SQL'] : ['SQL'], [], { postedAt: daysAgo(age) }));
    expect(risingSkills([...many(100, 5, 50), ...many(20, 60, 1)], now)).toMatchObject({ enough: false, rising: [] });
    expect(risingSkills([...many(100, 5, 50), ...many(100, 60, 10)], now).rising).toEqual([{ skill: 'AI Agents', recentPct: 50, earlierPct: 10, recentN: 50, earlierN: 10 }]);
  });
});

describe('fields', () => {
  it('“development” is not always software', () => {
    const of = (t: string) => fieldOf(t)?.key ?? null;
    expect(['Business Development Manager', 'Landscape Architect', 'Curriculum Developer', 'Developer Advocate', 'Civil Engineer', 'Mechanical Design Engineer', 'Sales Engineer'].map(of)).toEqual(['sales', null, 'education', 'marketing', 'engineering', 'engineering', 'sales']);
    expect(['Software Development Manager', 'Web Developer', 'Backend Engineer', 'Solutions Architect', 'Android Developer'].map(of)).toEqual(['software', 'software', 'software', 'software', 'software']);
  });
  it('developer relations fits a developer less than development, and an advocate fully', () => {
    const dev = ['Full Stack Developer', 'Software Engineer'];
    for (const t of ['Developer Relations Engineer', 'Senior Developer Advocate', 'Developer Evangelist']) expect([t, roleFit(t, dev, 0).fit]).toEqual([t, 0.45]);
    expect(roleFit('Business Development Manager', dev, 0).fit).toBe(0.3);
    expect(roleFit('Internal Developer Experience Engineer', dev, 0).fit).toBeGreaterThanOrEqual(0.9);
    expect(roleFit('Senior Developer Advocate', ['Developer Advocate'], 0).fit).toBe(1);
    expect(roleFit('Software Engineer', ['Civil Engineer'], 0).fit).toBeLessThan(0.8);
  });
});
