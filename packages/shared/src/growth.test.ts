import { describe, expect, it } from 'vitest';
import {
  certificateState, checkRoadmap, competencyGaps, developmentPlan, goalPace, goalProgress, learningPace, learningProgress, learningSteps, learningWeek, minutesOf, nextReview, nextRevision, pickQuestions, practiceSummary, quarterOf, roleGap, scoreAnswer, skillKey, targetFor, weekOf,
  type Criterion, type GoalLike, type MySkill, type RolePost,
} from './index';

const now = new Date('2026-06-15T10:00:00Z');
const day = (n: number) => new Date(+now + n * 86400_000);
const goal = (o: Partial<GoalLike> = {}): GoalLike => ({ status: 'active', horizon: '90d', startDate: day(-45), targetDate: day(45), criteria: [], tasks: [], ...o });

describe('goals', () => {
  const crit: Criterion[] = [
    { kind: 'check', text: 'Portfolio is online', done: true },
    { kind: 'number', text: 'Applications', start: 10, target: 30, current: 15 },
    { kind: 'skill', text: 'Docker shown', skill: 'docker' },
  ];
  it('progress is the average of the criteria, never a typed percentage', () => {
    expect(goalProgress(goal({ criteria: crit }))).toMatchObject({ pct: 41, met: 1, total: 3, basis: 'criteria' });
    expect(goalProgress(goal({ criteria: crit }), new Set([skillKey('Docker')]))).toMatchObject({ pct: 75, met: 2 });
    expect(goalProgress(goal({ tasks: [{ done: true }, {}, {}] }))).toMatchObject({ pct: 33, basis: 'tasks' });
    expect(goalProgress(goal())).toMatchObject({ pct: null, basis: null });
  });
  it('a number can go down, and does not count twice past its target', () => {
    const c = (current: number): Criterion => ({ kind: 'number', text: 'Days to reply', start: 10, target: 2, current });
    expect(goalProgress(goal({ criteria: [c(6)] })).pct).toBe(50);
    expect(goalProgress(goal({ criteria: [c(0)] })).pct).toBe(100);
    expect(goalProgress(goal({ criteria: [c(12)] })).pct).toBe(0);
  });
  it('says behind only when there is something to follow', () => {
    const one = goal({ criteria: [{ kind: 'check', text: 'New role signed' }] });
    expect(goalPace(one, goalProgress(one), now).state).toBe('on_track');
    const num = goal({ criteria: [{ kind: 'number', text: 'x', target: 10, current: 1 }] });
    expect(goalPace(num, goalProgress(num), now)).toMatchObject({ state: 'behind', elapsedPct: 50, daysLeft: 45 });
    const late = goal({ targetDate: day(-1), criteria: [{ kind: 'check', text: 'x' }] });
    expect(goalPace(late, goalProgress(late), now).state).toBe('overdue');
    expect(goalPace(goal({ status: 'paused' }), goalProgress(goal()), now).state).toBe('closed');
    expect(goalPace(goal(), goalProgress(goal()), now).state).toBe('not_measured');
    // Finished tasks count, so work that has not moved a criterion yet is not called behind.
    const busy = goal({ criteria: [{ kind: 'check', text: 'x' }], tasks: [{ done: true }, { done: true }, {}] });
    expect(goalPace(busy, goalProgress(busy), now).state).toBe('on_track');
  });
  it('review dates and target dates follow the period', () => {
    expect(nextReview(goal())).toEqual(day(-31));
    expect(nextReview(goal({ reviews: [{ at: day(-2) }, { at: day(-20) }] }))).toEqual(day(12));
    expect(targetFor('30d', now)).toEqual(day(30));
    expect(targetFor('custom', now)).toBeNull();
  });
});

describe('learning', () => {
  it('counts units and minutes, and what it takes to finish on time', () => {
    const l = { status: 'in_progress' as const, total: 12, done: 5, targetDate: day(21), sessions: [{ at: day(-1), minutes: 40 }, { at: day(-6), minutes: 20 }, { at: day(-9), minutes: 90 }] };
    expect(learningProgress(l)).toBe(41);
    expect(learningPace(l, now)).toEqual({ minutes7d: 60, left: 7, perWeek: 2.4, overdue: false, idleDays: 1 });
    expect(learningPace({ ...l, targetDate: day(-1) }, now)).toMatchObject({ overdue: true, perWeek: null });
    expect(learningProgress({ status: 'in_progress' })).toBeNull();
    expect(learningPace({ status: 'done', total: 5, done: 5, targetDate: day(-3) }, now)).toMatchObject({ overdue: false, left: null });
  });
  it('revision dates spread out and end', () => {
    expect(nextRevision(0, now)).toEqual(day(7));
    expect(nextRevision(3, now)).toEqual(day(120));
    expect(nextRevision(4, now)).toBeNull();
  });
});

describe('certificates', () => {
  it('a month lasts until its last day, and notices come at 60, 30 and 7 days', () => {
    expect(certificateState('2026-06', now)).toEqual({ state: 'expiring', daysLeft: 15, notice: 30 });
    expect(certificateState('2026-06-14', now)).toEqual({ state: 'expired', daysLeft: -1, notice: 0 });
    expect(certificateState('2026-06-20', now).notice).toBe(7);
    expect(certificateState('2026-08-10', now).notice).toBe(60);
    expect(certificateState('2027', now)).toEqual({ state: 'valid', daysLeft: 564, notice: null });
    expect(certificateState(null, now).state).toBe('no_expiry');
    // Half past midnight in India is still the day before in UTC.
    const night = new Date('2026-06-14T19:00:00Z');
    expect(certificateState('2026-06-14', night, 'Asia/Kolkata')).toEqual({ state: 'expired', daysLeft: -1, notice: 0 });
    const due = goal({ targetDate: '2026-06-15' });
    expect(goalPace(due, goalProgress(due), night, 'Asia/Kolkata').daysLeft).toBe(0);
    expect(goalPace(due, goalProgress(due), new Date('2026-06-15T19:00:00Z'), 'Asia/Kolkata').daysLeft).toBe(-1);
  });
});

describe('competencies', () => {
  const post = (company: string, text: string) => ({ company, text });
  it('counts employers and quotes your own record, for any profession', () => {
    const posts = [post('A', 'You will mentor junior nurses. Patient safety first.'), post('A', 'You will mentor.'), post('B', 'Lead a team of 6 and coach staff.'), post('C', 'Night shifts.')];
    const rows = competencyGaps(posts, [{ kind: 'experience', id: '1', label: 'Staff nurse', text: 'Ran the ward at night. Mentored 3 new nurses in their first year.' }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: 'leadership', employers: 2, of: 3, pct: 67, shown: [{ quote: 'Mentored 3 new nurses in their first year.' }] });
  });
  it('does not read a tool name or an ordinary sentence as leadership', () => {
    expect(competencyGaps([post('A', 'mentor'), post('B', 'mentor')], [{ kind: 'project', id: '1', label: 'x', text: 'Built lead generation pages for a team of doctors.' }])[0].shown).toEqual([]);
  });
});

describe('development plan', () => {
  const p = (company: string, requiredSkills: string[]): RolePost => ({ title: 'Backend Developer', company, requiredSkills, preferredSkills: [] });
  const me = (name: string, strength: MySkill['strength'], lastUsed: string | null = 'present'): MySkill => ({ name, confirmed: true, strength, proficiency: null, lastUsed });
  const gap = roleGap([p('A', ['Node.js', 'Docker', 'Kubernetes', 'Redis']), p('B', ['Node.js', 'Docker', 'Kubernetes', 'Redis']), p('C', ['Node.js', 'Docker'])], [me('Node.js', 'demonstrated'), me('Redis', 'self_reported')], now);
  const plan = (horizon: '30d' | '90d' = '90d') => developmentPlan({ role: 'Backend Developer', gap, competencies: competencyGaps([{ company: 'A', text: 'mentor others' }, { company: 'B', text: 'mentoring' }], []), projects: [{ title: 'Shop API', skills: ['Node.js', 'Linux'] }], horizon });
  it('names strengths, gaps, evidence gaps and working skills, each with its reason', () => {
    const x = plan();
    expect(x.strengths.map((s) => s.skill)).toEqual(['Node.js']);
    expect(x.learn.map((s) => s.skill)).toEqual(['Docker', 'Kubernetes']);
    expect(x.learn[1].why).toMatch(/2 of 3 employers name it\. Usually after Docker/);
    expect(x.prove.map((s) => s.skill)).toEqual(['Redis']);
    expect(x.notShown.map((c) => c.key)).toEqual(['leadership']);
    expect(x.goal.criteria).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'skill', skill: 'Docker' }), expect.objectContaining({ kind: 'check' })]));
  });
  it('fits the time: one new skill in 30 days', () => {
    expect(plan('30d').goal.skills).toEqual(['Docker']);
    expect(plan('30d').phases.at(-1)!.to).toBe(30);
  });
  it('official documentation only, and no course is ever named', () => {
    const x = plan();
    expect(x.learn[0].docs).toBe('https://docs.docker.com');
    expect(JSON.stringify(x)).not.toMatch(/udemy|coursera|course “/i);
  });
  it('a model may reword the plan, not add to it', () => {
    const facts = JSON.stringify(plan());
    expect(checkRoadmap('Spend the first weeks on Docker, then use it in Shop API. Node.js is your base.', facts)).toEqual([]);
    expect(checkRoadmap('Take the Docker course on Udemy at www.udemy.com', facts)).toEqual(['a link', 'a course provider']);
    expect(checkRoadmap('Learn GraphQL and raise your pay by 40%', facts)).toEqual(['“40%”', 'GraphQL']);
  });
});

describe('practice', () => {
  const story = 'At my last job the ward had long handovers. I was asked to shorten them. I wrote a one-page form and trained the night team, because people repeated the same questions. Handover time fell from 40 minutes to 15 minutes.';
  it('scores what an answer contains and says why', () => {
    const good = scoreAnswer({ category: 'behavioral', keyPoints: ['situation'], answer: story });
    expect(good.rubric.find((r) => r.key === 'story')).toMatchObject({ score: 4 });
    expect(good.rubric.find((r) => r.key === 'own')!.score).toBe(4);
    const bad = scoreAnswer({ category: 'behavioral', keyPoints: ['situation'], answer: 'We always do our best and we are a good team.' });
    expect(bad.score).toBeLessThan(3);
    expect(good.score).toBeGreaterThan(8);
    const tech = scoreAnswer({ category: 'technical', keyPoints: ['call stack', 'task queue', 'microtasks drain first'], answer: 'The call stack runs first.' });
    expect(tech).toMatchObject({ covered: ['call stack'], missed: ['task queue', 'microtasks drain first'] });
    expect(tech.rubric.map((r) => r.key)).toEqual(['points', 'reasoning', 'concrete', 'length']);
  });
  it('a round summary puts the weakest first and gives advice for it', () => {
    const s = practiceSummary([{ topic: 'HR', score: 4, rubric: [{ key: 'own', score: 1, why: '' }, { key: 'length', score: 4, why: '' }] }, { topic: 'SQL', score: 9, rubric: [{ key: 'own', score: 2, why: '' }] }], 5);
    expect(s).toMatchObject({ answered: 2, of: 5, score: 6.5, rubric: [{ key: 'own', average: 1.5 }, { key: 'length', average: 4 }] });
    expect(s.topics[0].topic).toBe('HR');
    expect(s.advice).toHaveLength(1);
  });
  it('questions fit the profession: a nurse is not asked about the event loop', () => {
    const nurse = pickQuestions({ topics: [], jobSkills: ['Triage', 'Wound Care'], mySkills: ['Triage', 'Kafka'], difficulty: 'medium', count: 8 });
    expect(nurse).toHaveLength(8);
    expect(nurse.some((q) => q.software)).toBe(false);
    expect(nurse[0].question).toContain('Triage');
    expect(pickQuestions({ topics: [], jobSkills: [], mySkills: ['Triage'], difficulty: 'mixed', count: 8 }).some((q) => q.software)).toBe(false);
    const dev = pickQuestions({ topics: [], jobSkills: ['NestJS', 'MongoDB', 'Docker'], mySkills: [], difficulty: 'mixed', count: 9 });
    expect(dev.slice(0, 3).map((q) => q.topic)).toEqual(['NestJS', 'Docker', 'MongoDB']);
    expect(dev.filter((q) => ['hr', 'behavioral'].includes(q.category) && q.topic !== 'Docker').length).toBe(3);
  });
  it('keeps to the level and topics asked for, and puts questions answered before last', () => {
    const hard = pickQuestions({ topics: ['Behavioral'], jobSkills: [], mySkills: [], difficulty: 'hard', count: 2 });
    expect(hard.every((q) => q.difficulty === 'hard' && q.topic === 'Behavioral')).toBe(true);
    const again = pickQuestions({ topics: ['Behavioral'], jobSkills: [], mySkills: [], difficulty: 'hard', count: 1, seen: [hard[0].question] });
    expect(again[0].question).toBe(hard[1].question);
  });
});

describe('learning week', () => {
  const dayOf = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
  const item = (o: object) => ({ id: '1', title: 'Docker basics', status: 'in_progress' as const, type: 'course' as const, sessions: [], ...o }) as never;
  it('starts on Monday, also when today is Sunday', () => {
    expect(weekOf('2026-06-21')).toEqual(['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20', '2026-06-21']);
    expect(weekOf('2026-06-15')[0]).toBe('2026-06-15');
  });
  it('counts logged time of this week only, and shows planned days with what was done', () => {
    const w = learningWeek([
      item({ weeklyMinutes: 90, days: [{ weekday: 1, minutes: 60 }, { weekday: 3, minutes: 30 }], sessions: [{ at: '2026-06-15T08:00:00Z', minutes: 50 }, { at: '2026-06-14T08:00:00Z', minutes: 500 }] }),
      item({ id: '2', title: 'Finished book', status: 'done', weeklyMinutes: 200, sessions: [{ at: '2026-06-16T08:00:00Z', minutes: 20 }], revision: { dueAt: '2026-06-10T00:00:00Z' } }),
      item({ id: '3', title: 'Old notes', status: 'done', revision: { dueAt: '2026-06-19T00:00:00Z' } }),
      item({ id: '4', title: 'Far away', status: 'done', revision: { dueAt: '2026-07-19T00:00:00Z' } }),
      item({ id: '5', title: 'Only planned', status: 'planned', weeklyMinutes: 300 }),
    ], '2026-06-17', dayOf);
    expect(w).toMatchObject({ from: '2026-06-15', to: '2026-06-21', minutes: 70, planned: 90 });
    expect(w.rows).toEqual([
      { date: '2026-06-15', kind: 'study', id: '1', title: 'Docker basics', minutes: 60, logged: 50 },
      { date: '2026-06-17', kind: 'study', id: '1', title: 'Docker basics', minutes: 30, logged: 0 },
      { date: '2026-06-17', kind: 'revision', id: '2', title: 'Revise Finished book', minutes: null, logged: 0, count: 1 },
      { date: '2026-06-19', kind: 'revision', id: '3', title: 'Revise Old notes', minutes: null, logged: 0, count: 1 },
    ]);
  });
  it('the study days decide the minutes a week', () => {
    expect(minutesOf([{ weekday: 1, minutes: 60 }, { weekday: 5, minutes: 45 }])).toBe(105);
    expect(minutesOf([])).toBeNull();
  });
  it('knows the quarter', () => {
    expect(quarterOf('2026-06-30')).toEqual({ from: '2026-04-01', label: 'Q2 2026' });
    expect(quarterOf('2026-12-22')).toEqual({ from: '2026-10-01', label: 'Q4 2026' });
  });
});

describe('steps from skill gaps', () => {
  const learn = [
    { skill: 'Docker', employers: 4, why: '4 employers name it.', docs: 'https://docs.docker.com/' },
    { skill: 'Wound care', employers: 3, why: '3 employers name it.', docs: null },
  ] as never;
  it('links official pages only, and leaves the source open where none is known', () => {
    const steps = learningSteps({ learn, refresh: [{ skill: 'Excel', why: 'Last used in 2021.' }] as never, projects: [{ title: 'Put Shop into a container', why: 'You built it.', skills: ['Docker'], projectId: 'p1' }] });
    expect(steps.map((s) => [s.type, s.title, s.url, s.projectId])).toEqual([
      ['documentation', 'Docker: read the official documentation', 'https://docs.docker.com/', null],
      ['experiment', 'Put Shop into a container', null, 'p1'],
      ['other', 'Wound care: choose a source you trust', null, null],
      ['experiment', 'Use Excel again in something small', null, null],
    ]);
  });
  it('has nothing to suggest without gaps', () => {
    expect(learningSteps({ learn: [], refresh: [], projects: [] })).toEqual([]);
  });
});
