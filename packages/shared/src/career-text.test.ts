import { describe, expect, it } from 'vitest';
import { achievementLine, addedToRecord, dropFigure, openClaims, openFigures, suggestAchievementCategory } from './achievement-text';
import { entryBacking, profileChecks, roleChanges, type CareerItem } from './career-timeline';
import { reviewParts, recordBars, rewordPoints, shortenReview, specifyReview, talkingPoints, withoutSources } from './review-text';
import type { WorkRecord } from './journal';

const now = new Date('2026-12-22T00:00:00Z');

describe('figures without proof', () => {
  it('takes a figure out together with the words that lead to it', () => {
    expect(dropFigure('Cut waiting time by 40%.', '40%')).toBe('Cut waiting time.');
    expect(dropFigure('Cut waiting time by about 40% in the first ward.', '40%')).toBe('Cut waiting time in the first ward.');
    expect(dropFigure('30% fewer falls', '30%')).toBe('fewer falls');
    expect(dropFigure('Built it in 2 days.', '2 days')).toBe('Built it.');
    expect(dropFigure('Reports went from 4 s to 1 s.', 'from 4 s to 1 s')).toBe('Reports went.');
    expect(dropFigure('Saved $5,000 a year on licences', '$5,000')).toBe('Saved on licences');
  });
  it('keeps what was counted', () => {
    expect(dropFigure('Trained 12 people', '12 people')).toBe('Trained people');
    expect(dropFigure('Built a portal for more than 200 customers.', '200 customers')).toBe('Built a portal for customers.');
  });
  it('leaves a text alone when the figure is a word or is not there', () => {
    expect(dropFigure('Doubled the output', 'Doubled')).toBe('Doubled the output');
    expect(dropFigure('Cut the queue', '40%')).toBe('Cut the queue');
  });
  it('a figure is open until a proof that exists or a basis stands behind it', () => {
    const a = { title: 'Faster lab results', action: 'Changed the rota.', result: 'Results came 30% sooner, for 40 patients.', metrics: [{ claim: '30%', evidenceIndex: 0 }, { claim: '40 patients' }] };
    expect(openFigures(a, [true])).toEqual(['40 patients']);
    expect(openFigures(a, [false])).toEqual(['30%', '40 patients']);
    expect(openFigures({ ...a, metrics: [{ claim: '30%', basis: 'ward report' }, { claim: '40 patients', basis: 'ward list' }] }, [])).toEqual([]);
  });
});

describe('the resume line', () => {
  const a = { title: 'Shared report template', situation: 'Reports took two days.', action: 'I built a shared template, which every team fills in the same way. I trained the team leads.', result: 'The reports now go out the same day. Nobody works late on Fridays.', skills: ['Excel', 'Training'] };
  it('joins the action and the result in the words of the record', () => {
    expect(achievementLine(a)).toBe('Built a shared template, which every team fills in the same way. Trained the team leads; the reports now go out the same day. Nobody works late on Fridays.');
  });
  it('is shorter, names skills, or starts with the result', () => {
    expect(achievementLine(a, 'shorter')).toBe('Built a shared template, which every team fills in the same way; the reports now go out the same day.');
    expect(achievementLine(a, 'technical')).toMatch(/Fridays \(Microsoft Excel(, Training)?\)\.$/);
    expect(achievementLine(a, 'manager')).toMatch(/^The reports now go out the same day\. Nobody works late on Fridays\. Built/);
  });
  it('leaves out open figures and invents nothing', () => {
    const b = { title: 'x', action: 'Added an index to the orders table.', result: 'Response time fell by 60%.' };
    expect(achievementLine(b, 'standard', ['60%'])).toBe('Added an index to the orders table. Response time fell.');
    expect(achievementLine({ title: 'x' })).toBe('');
    expect(addedToRecord('Cut costs by 20% with Docker', b)).toEqual(expect.arrayContaining(['20%', 'Docker']));
    expect(addedToRecord('Added an index; response time fell by 60%', b)).toEqual([]);
  });
});

describe('kind of achievement', () => {
  it.each([
    ['Mentored two junior nurses', 'leadership'],
    ['Cut software costs by ending unused licences', 'cost'],
    ['Page load time is faster', 'improvement'],
    ['Sales grew after the new window display', 'impact'],
    ['Opened a second branch', 'delivery'],
    ['Gave a talk at the city library', 'award'],
    ['Contributed to an open-source editor', 'open_source'],
  ])('%s', (text, kind) => expect(suggestAchievementCategory(text)).toBe(kind));
  it('says nothing when it cannot tell', () => expect(suggestAchievementCategory('Tuesday meeting')).toBeNull());
});

describe('claims in documents', () => {
  it('finds figures, team sizes and expertise that no record backs', () => {
    const text = 'Summary\nCut page load time by 60%\nLed a team of 4\nExpert in Docker\nServed 200 customers';
    const got = openClaims(text, 'Served 200 customers in the first year', new Set(['react.js']));
    expect(got.map((c) => [c.lineNumber, c.claim, c.reason])).toEqual([[2, '60%', 'figure'], [3, 'Led a team of 4', 'figure'], [4, 'Docker', 'expertise']]);
  });
  it('is quiet about lines that records back', () => {
    expect(openClaims('Led a team of 4\nExpert in Docker', 'I managed a team of 4 during the move', new Set(['docker']))).toEqual([]);
  });
});

describe('career timeline', () => {
  const role = (o: Partial<CareerItem>): CareerItem => ({ id: 'r', type: 'experience', title: 'Nurse', organization: 'City Hospital', startDate: '2022-01', endDate: '2023-12', verification: 'user', skills: ['Care'], ...o });
  it('says what an entry rests on', () => {
    const e = { type: 'experience', refs: [], achievements: [], shownProjects: 0 };
    expect(entryBacking(e)).toBe('self_reported');
    expect(entryBacking({ ...e, shownProjects: 1 })).toBe('demonstrated');
    expect(entryBacking({ ...e, refs: [{ kind: 'github', id: '1', found: true }] })).toBe('demonstrated');
    expect(entryBacking({ ...e, refs: [{ kind: 'document', id: '1', found: true }] })).toBe('verified');
    expect(entryBacking({ ...e, refs: [{ kind: 'document', id: '1', found: false }] })).toBe('self_reported');
    expect(entryBacking({ ...e, type: 'certification', url: 'https://example.com/c' })).toBe('verified');
  });
  it('sees a new title at the same employer, and calls it nothing more', () => {
    const xs = [role({ id: 'b', title: 'Ward manager', startDate: '2024-01', current: true }), role({ id: 'a' }), role({ id: 'c', organization: 'Other', startDate: '2020-01', endDate: '2021-01' })];
    expect([...roleChanges(xs)]).toEqual([['b', 'Nurse']]);
  });
  it('checks what is missing and what is fine', () => {
    const xs: CareerItem[] = [
      role({ id: 'a' }), role({ id: 'b', startDate: '2024-06', endDate: null, current: false, skills: [] }),
      { id: 'p', type: 'milestone', title: 'Ward manager', milestone: 'promotion', startDate: '2025-01', backing: 'self_reported' },
      { id: 'c', type: 'certification', title: 'First aid', expiresAt: '2027-01', verification: 'extracted' },
    ];
    const got = profileChecks(xs, [{ from: '2022-06', to: '2022-09', months: 4 }], now);
    expect(got.filter((c) => !c.ok).map((c) => c.key)).toEqual(['unconfirmed', 'promotion_proof', 'gap', 'role_dates', 'role_skills', 'expiring']);
    expect(got.find((c) => c.key === 'promotion_proof')?.text).toBe('Your promotion in Jan 2025 has no document attached.');
    expect(profileChecks([role({ current: true, endDate: null }), { id: 'c', type: 'certification', title: 'First aid', expiresAt: '2028-01' }], [], now).map((c) => [c.ok, c.key])).toEqual([[true, 'roles'], [true, 'gap'], [true, 'expiry']]);
    expect(profileChecks([], [], now)).toEqual([]);
  });
});

describe('review drafts', () => {
  const text = '## What I delivered\n\n- Rewrote the guide with the support team. It took a while. New colleagues start in week 2. [1]\n- B did it. [2]\n- C\n- D\n- E\n\n(3 more in the records)\n\n## What comes next\n\n- Plan the move.';
  it('shortens to four points and two sentences, and keeps every source mark', () => {
    const r = shortenReview(text.replace('New colleagues start in week 2.', 'Questions fell by half.'));
    expect(r).toMatchObject({ changed: true, left: 1 });
    expect(r.text).toContain('- Rewrote the guide with the support team. Questions fell by half. [1]');
    expect(r.text).not.toContain('more in the records');
    expect(r.text).toContain('- Plan the move.');
    expect(shortenReview('- One thing. [1]').changed).toBe(false);
  });
  it('adds back only what the cited record says', () => {
    const src = [{ n: 1, kind: 'journal' as const, id: 'x', date: '2026-10-05', text: 'Rewrote the guide. New colleagues start in week 2.' }];
    expect(specifyReview('- Rewrote the guide. [1]', src).text).toBe('- Rewrote the guide. New colleagues start in week 2 (Oct 2026). [1]');
    expect(specifyReview('- Rewrote the guide. New colleagues start in week 2 (Oct 2026). [1]', src).changed).toBe(false);
    expect(specifyReview('My own sentence.\n- Nothing cited', src).changed).toBe(false);
  });
  it('new wording keeps its place and its marks', () => {
    const src = '## A\n\n- One. [1] [2]\n- Two. [3]\n\n(2 more in the records)';
    expect(rewordPoints(src, new Map([[0, 'First [9]']]))).toBe('## A\n\n- First [1] [2]\n- Two. [3]\n\n(2 more in the records)');
    expect(withoutSources(src)).toBe('## A\n\n- One.\n- Two.');
  });
  it('splits a draft into sections with their sources', () => {
    expect(reviewParts('Intro\n## A\n\n- One [1] [2]\nTwo [1]')).toEqual([{ title: null, points: [{ text: 'Intro', refs: [], bullet: false }] }, { title: 'A', points: [{ text: 'One', refs: [1, 2], bullet: true }, { text: 'Two', refs: [1], bullet: false }] }]);
  });
  it('talking points come from records, and ask when nothing is recorded', () => {
    const rec = (o: Partial<WorkRecord>): WorkRecord => ({ kind: 'journal', id: 'j', type: 'accomplishment', date: '2026-12-01', text: 'Moved the clinic', ...o });
    const got = talkingPoints({ recent: [rec({ result: 'Patients wait less' }), rec({ id: 'k', type: 'challenge', text: 'Two rooms are still closed' }), rec({ id: 'l' })], behind: [{ id: 'g', title: 'Open the second room' }], expectations: [{ text: 'Leads work across teams', linked: 0 }, { text: 'Plans the budget', linked: 1 }], target: 'Ward manager', emptyAreas: ['cross_team', 'next_level'] });
    expect(got.map((p) => p.kind)).toEqual(['show', 'help', 'plan', 'ask', 'ask']);
    expect(got[0].text).toBe('Bring up what changed: Moved the clinic. Patients wait less.');
    expect(got[3].text).toContain('Leads work across teams');
    expect(talkingPoints({ recent: [], behind: [], expectations: [], emptyAreas: [] }).map((p) => p.text)).toEqual(['Ask what the next level expects, so that you can collect examples.']);
  });
  it('bars count records', () => expect([0, 1, 2, 3, 4, 5, 40].map(recordBars)).toEqual([0, 1, 1, 2, 2, 3, 3]));
});
