import { describe, expect, it } from 'vitest';
import { applicationQuality, type QualityInput } from './application-quality';
import { companyIntro, companyKey, postingTrend, suggestStage, techFromPosts, type CompanyEvidence } from './company';
import { LEGACY_MATCH_WEIGHTS } from './constants';
import { normalizeWeights } from './matching';
import * as schemas from './schemas';

describe('target companies', () => {
  const none: CompanyEvidence = { researchCount: 0, boardFollowed: false, contactsReached: 0, fittingRoles: 0, applicationStatuses: [] };
  it('suggests only forward moves, from recorded evidence', () => {
    expect(suggestStage('interested', none)).toBeNull();
    expect(suggestStage('interested', { ...none, boardFollowed: true })?.stage).toBe('following');
    expect(suggestStage('networking', { ...none, boardFollowed: true })).toBeNull();
    expect(suggestStage('following', { ...none, fittingRoles: 2, applicationStatuses: ['rejected'] })?.stage).toBe('job_found');
    expect(suggestStage('applied', { ...none, applicationStatuses: ['applied', 'interview'] })?.stage).toBe('interviewing');
    expect(suggestStage('not_interested', { ...none, applicationStatuses: ['offer'] })).toBeNull();
  });
  it('gives every company a key, even one made only of generic words', () => {
    expect(companyKey('Acme Technologies Pvt. Ltd.')).toBe(companyKey('ACME'));
    expect(companyKey('Tech Labs')).toBe('tech labs');
  });
  it('counts each skill once per post and posts per month', () => {
    expect(techFromPosts([{ skills: ['React', 'React.js', 'SQL'] }, { skills: ['React'] }])).toEqual([{ skill: expect.stringMatching(/^React/), posts: 2 }, { skill: 'SQL', posts: 1 }]);
    const t = postingTrend(['2026-01-31T23:00:00Z', '2026-02-01', null, 'bad', '2020-01-01'], new Date('2026-02-15'), 3);
    expect(t).toEqual([{ month: '2025-12', posts: 0 }, { month: '2026-01', posts: 1 }, { month: '2026-02', posts: 1 }]);
  });
});

describe('match weights', () => {
  it('adds pay to weights saved before it existed, and still totals 100', () => {
    const w = normalizeWeights({ ...LEGACY_MATCH_WEIGHTS });
    expect(w.compensation).toBeGreaterThan(0);
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(100);
  });
});

describe('application quality', () => {
  const base: QualityInput = {
    job: { title: 'Ward Lead', company: 'FIXTURE Clinic', requiredSkills: ['Negotiation', 'Tableau'], status: 'active', lastVerifiedAt: '2026-02-14', urls: ['https://jobs.example.com/1'] },
    company: 'FIXTURE Clinic',
    destinationUrl: 'https://jobs.example.com/1/apply',
    resume: { name: 'R1', approved: true, issues: [], text: 'Negotiation with suppliers' },
    coverLetter: { approved: true, issues: [], text: 'Dear FIXTURE Clinic team' },
    answers: null,
    unanswered: null,
    files: null,
    profile: { email: 'a@example.com', phone: '1', verifiedSkills: [] },
    duplicate: null,
    confirmations: [],
    now: new Date('2026-02-15'),
  };
  const state = (i: QualityInput) => Object.fromEntries(applicationQuality(i).items.map((x) => [x.key, x.state]));
  it('covers the ten points of the checklist', () => {
    expect(state(base)).toEqual({ resume_relevance: 'pass', resume_correct: 'pass', cover_letter: 'pass', answers: 'na', contact: 'pass', attachments: 'check', availability: 'pass', duplicate: 'pass', destination: 'pass', consent: 'check' });
  });
  it('finds the wrong letter, a closed job, a duplicate and an unknown destination', () => {
    const s = state({ ...base, coverLetter: { approved: true, issues: [], text: 'Dear Other Corp' }, job: { ...base.job!, status: 'closed' }, duplicate: { title: 'Ward Lead', company: 'FIXTURE Clinic', status: 'applied' }, destinationUrl: 'https://evil.example.net/x' });
    expect(s).toMatchObject({ cover_letter: 'check', availability: 'fail', duplicate: 'fail', destination: 'check' });
  });
  it('points out a verified skill the resume leaves out', () => {
    const r = applicationQuality({ ...base, profile: { ...base.profile, verifiedSkills: ['Tableau'] } }).items[0];
    expect(r).toMatchObject({ state: 'check' });
    expect(r.detail).toMatch(/You have Tableau/);
  });
  it('a tick counts only for what the user saw, and never clears a failure', () => {
    const first = applicationQuality(base);
    expect(first.ready).toBe(false);
    const ticks = first.items.map(({ key, detail }) => ({ key, detail }));
    expect(applicationQuality({ ...base, confirmations: ticks }).ready).toBe(true);
    const moved = applicationQuality({ ...base, confirmations: ticks, destinationUrl: 'https://other.example.org/x' });
    expect(moved.items.find((x) => x.key === 'consent')!.confirmed).toBe(false);
    expect(applicationQuality({ ...base, resume: null, confirmations: [{ key: 'resume_correct', detail: 'No resume version is chosen.' }] }).ready).toBe(false);
  });
});

describe('partial updates', () => {
  it('never fill in defaults, so editing one field cannot reset another', () => {
    const updates = Object.entries(schemas).filter(([k]) => /UpdateSchema$/.test(k));
    expect(updates.length).toBeGreaterThanOrEqual(6);
    for (const [name, s] of updates) expect([name, (s as { parse(v: unknown): unknown }).parse({})]).toEqual([name, {}]);
    expect(schemas.updateOf(schemas.llmProviderSchema.omit({ id: true })).parse({})).toEqual({});
    expect(schemas.updateOf(schemas.automationRuleSchema).parse({})).toEqual({});
    expect(schemas.profileSchema.parse({ preferences: { noticePeriodDays: 30 } })).toEqual({ preferences: { noticePeriodDays: 30 } });
    expect(() => schemas.recruiterUpdateSchema.parse({ status: 'nope' })).toThrow();
  });
});

describe('companyIntro', () => {
  const p = (text: string, url = 'https://jobs.example/1') => ({ text, url });
  it('quotes the sentence most posts share, not hiring or legal wording', () => {
    const intro = 'Acme runs forty community clinics across the north of England.';
    const r = companyIntro('Acme', [p(`${intro} You will report to the ward manager.`), p(`About us\n${intro}`), p('Acme is an equal opportunity employer and values every person who works here.'), p('Acme is looking for a nurse who enjoys working with children and families.'), p('Acme provides something else entirely to its many customers.')]);
    expect(r).toEqual({ quote: intro, url: 'https://jobs.example/1', posts: 2 });
  });
  it('gives nothing when no post describes the company', () => {
    expect(companyIntro('Acme', [p('We need a nurse. Acme pays well.')])).toBeNull();
    expect(companyIntro('', [p('is a')])).toBeNull();
  });
  it('a name with special characters is taken literally', () => {
    expect(companyIntro('C++ Co. (UK)', [p('C++ Co. (UK) is a small workshop that repairs old radios.')])?.posts).toBe(1);
  });
});
