import { describe, expect, it } from 'vitest';
import { careerFocus, periodBefore, recentPeriods, reportPeriod, type FocusFacts } from './career-report';
import { backupSettingsSchema, fileSize, lockSchema, retentionSchema } from './data-care';
import { PrivateText } from './private-text';

describe('report periods', () => {
  const today = '2026-12-22'; // a Tuesday
  it('names the current month and week, and says they are not over', () => {
    expect(reportPeriod('monthly', undefined, today)).toEqual({ type: 'monthly', key: '2026-12', from: '2026-12-01', until: '2027-01-01', label: 'December 2026', short: 'December', current: true });
    expect(reportPeriod('weekly', undefined, today)).toMatchObject({ key: '2026-12-21', from: '2026-12-21', until: '2026-12-28', label: '21–27 Dec 2026', current: true });
  });
  it('takes any day of a week, and names both months when it spans two', () => {
    expect(reportPeriod('weekly', '2026-12-02', today)).toMatchObject({ key: '2026-11-30', label: '30 Nov–6 Dec 2026', current: false });
  });
  it('refuses what is not a period or has not begun', () => {
    for (const k of ['2026-13', '2026-1', 'x', '2027-01']) expect(reportPeriod('monthly', k, today)).toBeNull();
    for (const k of ['2026-12-28', '2026-99-99', 'x']) expect(reportPeriod('weekly', k, today)).toBeNull();
  });
  it('steps back over a year end and stops at the first record', () => {
    expect(periodBefore(reportPeriod('monthly', '2026-01', today)!, today).key).toBe('2025-12');
    expect(recentPeriods('monthly', today, '2026-10-15').map((p) => p.key)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(recentPeriods('weekly', today, '2026-12-22').map((p) => p.key)).toEqual(['2026-12-21']);
    expect(recentPeriods('weekly', today, '2020-01-01')).toHaveLength(12);
  });
});

describe('what to do next', () => {
  const none: FocusFacts = { goals: [], followUpsDue: 0, repliesWaiting: 0, achievementsWithoutProof: 0, presence: [], overdueInvoices: 0, skillsWithoutProof: 0, applied: 0, strongOpen: 0 };
  it('says nothing when the records say nothing', () => expect(careerFocus(none)).toEqual([]));
  it('puts waiting people first and never lists more than five things', () => {
    const xs = careerFocus({ goals: [{ id: 'a', title: 'Learn Docker', state: 'behind' }, { id: 'b', title: 'Certificate', state: 'overdue' }, { id: 'c', title: 'Third', state: 'behind' }], followUpsDue: 1, repliesWaiting: 2, achievementsWithoutProof: 2, presence: ['There is no resume yet.'], overdueInvoices: 1, skillsWithoutProof: 4, applied: 0, strongOpen: 3 });
    expect(xs.map((x) => x.text)).toEqual(['Answer 2 people who are waiting for your reply', 'Learn Docker: behind its plan', 'Certificate: the date has passed', 'Follow up on 1 application without an answer', 'Ask about 1 overdue invoice']);
  });
  it('mentions good open jobs only when nothing was sent', () => {
    expect(careerFocus({ ...none, strongOpen: 1 })[0].text).toBe('Look at 1 open job that fit you well: nothing was sent in this period');
    expect(careerFocus({ ...none, strongOpen: 3, applied: 1 })).toEqual([]);
  });
});

describe('private figures', () => {
  const hide = (t: string, f = {}) => new PrivateText(f).hide(t);
  it('hides the own phone number however it is written', () => {
    for (const t of ['+91 98765 43210', '9876543210', '(98765) 43210', '+91-98765-43210', '98.76.54.32.10']) expect(hide(`Call ${t} please`, { phone: '+91 98765 43210' })).toBe('Call [phone-1] please');
  });
  it('hides other phone numbers, but not dates, years, ids, prices or versions', () => {
    expect(hide('Tel: +44 20 7946 0958, FIXTURE')).toBe('Tel: [phone-1], FIXTURE');
    for (const t of ['2019 - 2021', '2019-01 – 2021-05', '2019 2020 2021', 'from 2024-05-01 to 2025-06-30', '[exp:650000000000000000000001]', 'https://x.example/1234567890', 'saved 1,250,000 rows', 'v10.11.12', '40% of 12000 orders', 'port 27017']) expect(hide(t)).toBe(t);
  });
  it('hides own pay in the profile and pay a text names, and leaves a job’s pay', () => {
    expect(hide('Expected CTC: INR 1200000-1500000; notice 30 days', { amounts: [1200000, 1500000, null] })).toBe('Expected CTC: INR [pay-1]; notice 30 days');
    expect(hide('I earn 12,00,000 now', { amounts: [1200000] })).toBe('I earn [pay-1] now');
    expect(hide('Current salary: 8.5 LPA. Team of 12.')).toBe('Current salary: [pay-1]. Team of 12.');
    expect(hide('Salary 10-15 LPA for this role')).toBe('Salary 10-15 LPA for this role');
    expect(hide('Served 5000 users', { amounts: [5000] })).toBe('Served 5000 users');
  });
  it('puts the real text back in the answer, also inside a structured one, and keeps one marker per value', () => {
    const p = new PrivateText({ phone: '+91 98765 43210', amounts: [1200000] });
    expect(p.hide('Phone +91 98765 43210. Expected CTC: INR 1200000. Again +91 98765 43210')).toBe('Phone [phone-1]. Expected CTC: INR [pay-1]. Again [phone-1]');
    expect(p.show({ a: ['Call [phone-1]'], b: { c: 'I expect INR [pay-1]' }, n: 3, x: null, other: '[phone-9]' })).toEqual({ a: ['Call +91 98765 43210'], b: { c: 'I expect INR 1200000' }, n: 3, x: null, other: '[phone-9]' });
  });
});

describe('choices', () => {
  it('accepts only the listed values', () => {
    expect(lockSchema.safeParse({ minutes: 30 }).success && lockSchema.safeParse({ minutes: null }).success).toBe(true);
    expect(lockSchema.safeParse({ minutes: 1 }).success).toBe(false);
    expect(backupSettingsSchema.safeParse({ enabled: true, time: '02:00', keep: 7 }).success).toBe(true);
    for (const b of [{ time: '25:00' }, { keep: 0 }, { keep: 1000 }]) expect(backupSettingsSchema.safeParse(b).success).toBe(false);
    expect(retentionSchema.safeParse({ closedJobDays: 1 }).success).toBe(false);
  });
  it('writes sizes the way people read them', () => expect([12, 2048, 5 * 1024 ** 2, 3 * 1024 ** 3].map(fileSize)).toEqual(['12 B', '2 KB', '5.0 MB', '3.0 GB']));
});
