import { describe, expect, it } from 'vitest';
import { byWeek, dailyBriefing, resumeFreshness, skillGrowth, versus } from './insights';

const TODAY = '2026-12-22';

describe('numbers over time', () => {
  it('keeps empty weeks, so a pause is visible', () => {
    const w = byWeek([{ day: '2026-12-01' }, { day: '2026-12-02' }, { day: '2026-12-22', value: 45 }, { day: '2026-10-01' }], '2026-12-01', TODAY);
    expect(w.map((x) => x.value)).toEqual([2, 0, 0, 45]);
    expect(w[0]).toMatchObject({ key: '2026-11-30', label: '30 Nov' });
  });

  it('counts skills by month and does not guess a date', () => {
    const g = skillGrowth([{ day: null }, { day: '2026-09-10' }, { day: '2026-11-03' }, { day: '2026-12-05' }, { day: '2026-12-06' }], '2026-10-01', TODAY);
    expect(g.points.map((p) => p.value)).toEqual([2, 3, 5]);
    expect(g).toMatchObject({ total: 5, undated: 1, added: 3 });
    expect(skillGrowth([], '2026-12-01', TODAY).points).toEqual([{ key: '2026-12', label: 'Dec 26', value: 0 }]);
  });
});

describe('the daily list', () => {
  const at = (kind: any, day: string | null, title = `${kind} ${day}`) => ({ id: title, kind, title, link: '/', day });
  it('puts an interview today first, then what is late, and leaves out what is far away', () => {
    const b = dailyBriefing([at('learning', TODAY), at('approval', null), at('contact', '2026-12-24'), at('application', '2026-12-01'), at('interview', '2026-12-23'), at('interview', TODAY), at('goal', '2027-02-01'), at('client', '2026-12-20')], TODAY);
    expect(b.map((x) => `${x.kind}:${x.when}`)).toEqual(['interview:now', 'client:overdue', 'application:overdue', 'learning:today', 'interview:tomorrow', 'approval:open', 'contact:soon']);
  });
});

describe('resume freshness', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  it('names the facts a resume is missing before its age', () => {
    expect(resumeFreshness(null, [], now).state).toBe('none');
    expect(resumeFreshness({ name: 'CV', at: '2026-12-01T00:00:00Z' }, ['2026-11-01T00:00:00Z', null], now)).toEqual({ name: 'CV', days: 21, newerFacts: 0, state: 'fresh' });
    expect(resumeFreshness({ name: 'CV', at: '2026-12-01T00:00:00Z' }, ['2026-12-10T00:00:00Z'], now)).toMatchObject({ newerFacts: 1, state: 'facts_missing' });
    expect(resumeFreshness({ name: 'CV', at: '2026-01-01T00:00:00Z' }, [], now).state).toBe('old');
  });
  it('compares counts in words', () => {
    expect(versus(5, 3, 'November')).toBe('2 more than in November');
    expect(versus(1, 3, 'November')).toBe('2 fewer than in November');
    expect(versus(3, 3, 'November')).toBe('the same as in November');
  });
});
