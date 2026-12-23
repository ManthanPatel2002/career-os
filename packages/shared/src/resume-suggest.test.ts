import { describe, expect, it } from 'vitest';
import { achievementFromParts, applySuggestion, buildResume, improveByRules, jobFirst, lineQuestions, pastOf, planResume, shortenByRules, shorterSummary, summaryFromFacts, withoutClaims, withoutPerson, wordingProblems, type ResumeContent } from './index';

describe('better wording by rules', () => {
  const to = (s: string) => improveByRules(s)?.text ?? null;
  it('begins with what was done, and only where the verb is known', () => {
    expect(to('Responsible for planning the rota for 24 people.')).toBe('Planned the rota for 24 people.');
    expect(to('Was responsible for building APIs and testing releases')).toBe('Built APIs and tested releases');
    expect(to('Worked on migrating the shop to a new host')).toBe('Migrated the shop to a new host');
    expect(to('Responsible for new colleagues.')).toBeNull();
    expect(to('Responsible for flibbering the rota')).toBeNull();
    expect(to('Responsible for planning the rota and flibbering shifts')).toBeNull();
  });
  it('keeps words that say how much of it was yours', () => {
    for (const s of ['Helped build the ward plan.', 'We built the ward plan.', 'Assisted two surgeons.', 'Contributed to the release.']) expect(to(s)).toBeNull();
  });
  it('swaps long words for short ones and leaves out empty ones; figures stay', () => {
    expect(to('Successfully utilised Excel in order to plan 12 beds on a daily basis, etc.')).toBe('Used Excel to plan 12 beds daily.');
    expect(to('I planned the rota.')).toBe('Planned the rota.');
    expect(to('Planned the rota for 24 people.')).toBeNull();
    expect(improveByRules('Utilizing Excel in order to plan.')!.reason).toMatch(/plainer/);
  });
  it('past forms', () => expect(['planning', 'teaching', 'organising', 'debugging', 'king'].map(pastOf)).toEqual(['planned', 'taught', 'organised', 'debugged', null]));
  it('shorter: says what falls away', () => {
    const s = shortenByRules('Planned the rota for 24 people on two wards of the hospital, trained nine new colleagues over the summer, which let the ward open again in time.')!;
    expect(s.text).toBe('Planned the rota for 24 people on two wards of the hospital, trained nine new colleagues over the summer.');
    expect(s.reason).toContain('which let the ward open again');
    expect(shortenByRules('Planned the rota.')).toBeNull();
    const long = `${'Nurse who plans and teaches on a busy ward of the hospital every day. '.repeat(5)}Likes to teach.`;
    expect(shorterSummary(long)!.text.split(' ').length).toBeLessThan(62);
  });
  it('a claim without proof is taken out, not changed', () => {
    expect(withoutClaims('Cut waiting time by 40% on the ward.', ['40%'])!.text).toBe('Cut waiting time on the ward.');
    expect(withoutClaims('Doubled sales.', ['Doubled'])).toBeNull();
  });
  it('a summary is made of facts only', () => {
    const f = { headline: 'Nurse', years: 8.4, role: { title: 'Head nurse', organization: 'Example Clinic', current: true }, skills: ['Triage', 'Wound care', 'Excel'] };
    expect(summaryFromFacts(f)).toBe('Nurse with 8 years of experience. Currently Head nurse at Example Clinic. Main strengths: Triage, Wound care and Excel.');
    expect(summaryFromFacts({ ...f, matched: ['Excel'], target: 'Ward manager', objective: true })).toContain('Excel, Triage and Wound care. Looking for a role as Ward manager.');
    expect(summaryFromFacts({ skills: [] })).toBe('');
  });
  it('questions instead of invented answers', () => {
    expect(lineQuestions('Responsible for various tasks', ['Triage']).join(' ')).toMatch(/yourself.*various.*Triage.*changed/);
    expect(lineQuestions('Cut waiting time by 40% with Excel', ['Excel'])).toEqual([]);
  });
  it('achievement builder: action, work, method, result', () => {
    expect(achievementFromParts({ action: 'built', work: 'a payment API', tech: 'Node.js', result: 'cut checkout time by half' })).toBe('Built a payment API with Node.js and cut checkout time by half.');
    expect(achievementFromParts({ action: 'I planned', work: 'the rota.', result: '' })).toBe('Planned the rota.');
    expect(achievementFromParts({ action: 'Trained', work: 'nine nurses', result: 'which let the ward reopen' })).toBe('Trained nine nurses, which let the ward reopen.');
    expect(achievementFromParts({ action: 'Taught', work: 'maths', result: '30 of 32 passed' })).toBe('Taught maths: 30 of 32 passed.');
  });
});

describe('the gate for texts of a model', () => {
  const own = { near: 'Responsible for new colleagues on the ward. Planned the rota for 24 people.', all: 'Head nurse, Example Lake Clinic, Leeds. BSc Nursing. Trained nine colleagues.', skills: ['Triage', 'Excel'] };
  const bad = (s: string) => wordingProblems(s, own);
  it('lets the same facts in other words through', () => {
    for (const s of ['Guided new colleagues on the ward and planned the rota for 24 people.', 'Planned a rota for 24 people in Excel.', 'Welcomed 9 new colleagues at Example Lake Clinic.']) expect([s, bad(s)]).toEqual([s, []]);
  });
  it('stops figures, also as words', () => {
    expect(bad('Trained 15 colleagues.')).toContain('15');
    expect(bad('Trained dozens of colleagues.')).toContain('dozens');
    expect(bad('Cut overtime by 30%.')).toEqual(expect.arrayContaining(['30%']));
  });
  it('stops skills, names, degrees, a higher role, a level and a result', () => {
    expect(bad('Planned the rota with Kubernetes.')).toContain('Kubernetes');
    expect(bad('Planned the rota for Northwind Hospital.')).toEqual(expect.arrayContaining(['Northwind']));
    expect(bad('Head nurse with a Master’s degree.').join()).toMatch(/degree|Master/i);
    expect(bad('Led new colleagues on the ward.')).toEqual(['Led (a leading role)']);
    expect(bad('Expert in ward planning.')).toEqual(['Expert (a level or distinction)']);
    expect(bad('Improved the rota for 24 people.')).toEqual(['Improved (a result)']);
    expect(bad('Planned the rota for [Company].')).toEqual(['an address or a placeholder']);
  });
});

describe('a whole resume', () => {
  const open = { confirmed: () => true, skills: [] } as any;
  const facts: any = { person: {}, items: { e: { type: 'experience', title: 'Senior nurse', startDate: '2012-01', endDate: '2020-01', bullets: ['Responsible for planning the rota.', 'Wrote plans in Excel.'], skills: ['Triage'] }, s: { type: 'education', title: 'BSc' } } };
  const content: any = { name: 'x', type: 'entry', headline: 'Lead nurse', skills: [], experienceIds: ['e'], projectIds: [], educationIds: ['s'] };
  const { document } = buildResume(content, facts, open);
  it('better lines, skills you have but do not show, order of sections, level; nothing unconfirmed', () => {
    const r = planResume({ content, facts, document, skills: ['Triage'] });
    expect(r.changes.map((x) => [x.target.kind, x.now])).toEqual([['line', 'Planned the rota.'], ['skill', 'Triage'], ['list', expect.arrayContaining(['education', 'experience'])]]);
    const order = r.changes.at(-1)!.now as string[];
    expect(order.indexOf('education')).toBeLessThan(order.indexOf('experience'));
    expect(r.notes.join(' ')).toMatch(/cover 8(\.\d)? years.*Lead nurse/);
    expect(planResume({ content: { ...content, order, type: 'entry' }, facts, document: buildResume({ ...content, order }, facts, open).document, skills: [] }).changes.map((x) => x.target.kind)).toEqual(['line']);
  });
});

describe('taking a suggestion over', () => {
  const c = { name: 'x', summary: 'Old.', skills: ['A', 'B'], experienceIds: ['e'], projectIds: [], educationIds: [], bulletOverrides: {} } as unknown as ResumeContent;
  const facts = { items: { e: { bullets: ['One', 'Two'] } } } as any;
  it('changes only its place, finds a moved line, and refuses when the text is no longer there', () => {
    expect(applySuggestion(c, facts, { kind: 'summary' }, 'Old.', 'New.')).toEqual({ summary: 'New.' });
    expect(applySuggestion(c, facts, { kind: 'summary' }, 'Older.', 'New.')).toBeNull();
    expect(applySuggestion(c, facts, { kind: 'line', entry: 'e', line: 0 }, 'Two', 'Zwei')).toEqual({ bulletOverrides: { e: ['One', 'Zwei'] } });
    expect(applySuggestion(c, facts, { kind: 'line', entry: 'e', line: 0 }, 'Three', 'Drei')).toBeNull();
    expect(applySuggestion(c, facts, { kind: 'line', entry: 'e' }, '', 'Three')).toEqual({ bulletOverrides: { e: ['One', 'Two', 'Three'] } });
    expect(applySuggestion(c, facts, { kind: 'list', list: 'skills' }, ['A', 'B'], ['B', 'A'])).toEqual({ skills: ['B', 'A'] });
    // What was added meanwhile stays, what was taken out does not come back.
    expect(applySuggestion({ ...c, skills: ['A', 'C'] }, facts, { kind: 'list', list: 'skills' }, ['A', 'B'], ['B', 'A'])).toEqual({ skills: ['A', 'C'] });
    expect(applySuggestion(c, facts, { kind: 'skill', skill: 'C' }, '', 'C')).toEqual({ skills: ['A', 'B', 'C'] });
    expect(applySuggestion(c, facts, { kind: 'entry', list: 'experienceIds', entry: 'e', show: false }, 'x', '')).toEqual({ experienceIds: [] });
  });
  it('what the job asks for comes first', () => expect(jobFirst(['Cleaned', 'Used Docker', 'Wrote', 'Docker and Redis'], (x) => x, ['Docker', 'Redis'])).toEqual(['Docker and Redis', 'Used Docker', 'Cleaned', 'Wrote']));
});

describe('what a model gets to see', () => {
  it('no name, email, phone or address; the answer gets them back', () => {
    const v = withoutPerson({ fullName: 'Asha Example', email: 'asha@example.com', phone: '+44 20 7946 0958', location: 'Leeds, United Kingdom' });
    const h = v.hide('Asha Example, a nurse from Leeds, United Kingdom. Write to asha@example.com or other@example.com, +44 20 7946 0958. Asha planned 24 shifts since 2019.');
    expect(h).not.toMatch(/Asha|example\.com|7946|Leeds/);
    expect(h).toContain('24 shifts since 2019');
    expect(v.show({ a: [h] }).a[0]).toContain('Asha Example, a nurse from Leeds, United Kingdom. Write to asha@example.com or other@example.com');
  });
});
