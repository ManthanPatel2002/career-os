import { describe, expect, it } from 'vitest';
import { applyEdit, editKey, kindOfWork, matchPost, placeLine, platformLabel, platformOf, requirementsFrom, withEdits, payText } from './post-opening';
import { emptyOpening, readPost, type OpeningFacts } from './posts';

const fact = <T>(value: T) => ({ value, quote: String(value), sure: 'medium' as const, by: 'rules' as const });
const opening = (x: Partial<OpeningFacts> = {}): OpeningFacts => ({ ...emptyOpening(), title: fact('Nurse'), ...x });
const me = { skills: [{ name: 'Triage', verified: true, evidenceCount: 1 }], totalYears: 3, seniority: 'mid', experienceTexts: [], projects: [], preferredTiers: [1], preferredWorkModes: [], hasDegree: false, certifications: [], targetTitles: ['Nurse'] };
const job = (o: OpeningFacts) => ({ title: o.title!.value, description: '', locationTier: 1 as const, workMode: 'unknown' as const, indiaEligible: false, requirements: requirementsFrom(o) });

describe('corrections', () => {
  it('a corrected value is yours and has no quote; a value you only confirm keeps it; null empties the field', () => {
    const o = applyEdit(opening({ company: fact('Fogwich'), places: fact(['Pune']) }), { company: 'Fogwich', places: null, title: 'Senior Nurse' });
    expect(o.company).toEqual({ value: 'Fogwich', quote: 'Fogwich', sure: 'high', by: 'rules' });
    expect(o.places).toBeNull();
    expect(o.title).toEqual({ value: 'Senior Nurse', quote: '', sure: 'high', by: 'you' });
    expect(o.seniority).toBe('senior');
  });
  it('finds its opening again by the title as it was read, can remove one and add another', () => {
    const r = readPost('We are hiring at Kelpmoor Systems, Pune!\n1. Frontend Developer – React\n2. QA Engineer – Selenium\nSend your CV to jobs@kelpmoor.example.com');
    const e = withEdits(r, { openings: { [editKey('QA  Engineer')]: { removed: true } }, added: [{ title: 'Designer' }], publisher: { email: null } });
    expect(e.openings.map((o) => [o.key, o.title!.value])).toEqual([['frontend developer', 'Frontend Developer'], ['+designer', 'Designer']]);
    expect(e.publisher.email).toBeNull();
    expect(r.openings).toHaveLength(2); // the reading itself does not change
  });
});

describe('the match of a post', () => {
  it('is no number below three known facts, and says what to ask', () => {
    const m = matchPost(me as never, job(opening({ skills: fact(['Triage']) })), opening({ skills: fact(['Triage']) }));
    expect(m.score).toBeNull();
    expect(m.known).toMatchObject({ facts: ['title', 'skills'], of: 8 });
    expect(m.nextSteps[0]).toMatch(/too little to score/);
  });
  it('gives what is not said no weight, instead of middle points', () => {
    const o = opening({ skills: fact(['Triage']), company: fact('Harrowfen') });
    const m = matchPost(me as never, job(o), o);
    expect(m.factors.find((f) => f.key === 'compensation')).toMatchObject({ weight: 0, points: 0, detail: 'The post does not say' });
    expect(m.factors.reduce((n, f) => n + f.weight, 0)).toBeCloseTo(100, 0);
    expect(m.score).toBeGreaterThan(0);
  });
  it('names a type of work you do not look for', () => {
    const o = opening({ skills: fact(['Triage']), employment: fact('internship' as const) });
    expect(matchPost({ ...me, employmentTypes: ['full_time'] } as never, job(o), o).concerns.join(' ')).toContain('internship');
  });
});

describe('small parts', () => {
  it('kind of work comes from the employment, not from where it was posted', () => {
    expect(kindOfWork(opening(), 'opening')).toBe('job');
    expect(kindOfWork(opening(), 'project')).toBe('freelance');
    expect(kindOfWork(opening({ employment: fact('contract' as const) }), 'project')).toBe('contract');
  });
  it('knows a platform by its host only', () => {
    expect(['https://in.linkedin.com/posts/x', 'https://news.ycombinator.com/item?id=1', 'https://linkedin.com.example.com/x', 'nonsense', null].map(platformOf)).toEqual(['linkedin', 'hackernews', 'web', null, null]);
    expect(platformLabel('hackernews')).toBe('Hacker News');
    expect(placeLine(opening())).toBeNull();
  });
});

describe('payText', () => {
  const v = { min: 1, max: 2, currency: 'INR', period: 'month' } as never;
  it.each([
    ['Budget ₹60,000 fixed, 3-4 weeks. Send me a message.', '₹60,000 fixed'],
    ['Experience: 1-2 years, salary 5-7 LPA', '5-7 LPA'],
    ['Pay: Rs 500 per article', 'Rs 500 per article'],
    ['we pay $25-$40/hour for the right person', '$25-$40/hour'],
    ['stipend 15k per month for 6 months', '15k per month'],
    ['Salary up to 18 lakhs', 'up to 18 lakhs'],
  ])('%s', (quote, out) => expect(payText({ value: v, quote })).toBe(out));
  it('gives nothing when there is no pay', () => expect(payText(null)).toBeNull());
});
