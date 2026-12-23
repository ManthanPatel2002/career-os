import { describe, expect, it } from 'vitest';
import { digestText, LANES, laneFilter, laneOf, leaveOut, mentions, NO_SCAN_RULES, readScanCrons, recheckHours, scanCrons, scanScheduleSchema } from './scan';

describe('lanes', () => {
  it('groups the eight priorities and keeps leads apart', () => {
    expect([1, 2, 3].map((t) => laneOf({ kind: 'job', locationTier: t }))).toEqual(['local', 'local', 'local']);
    expect([4, 6].map((t) => laneOf({ kind: 'contract', locationTier: t }))).toEqual(['remote', 'remote']);
    expect([0, 5, 8, null].map((t) => laneOf({ kind: 'job', locationTier: t }))).toEqual(['other', 'other', 'other', 'other']);
    expect(laneOf({ kind: 'freelance', locationTier: 1 })).toBe('freelance');
    // Where a job was announced does not make it freelance work.
    expect(laneOf({ kind: 'hiring_post', locationTier: 4 })).toBe('remote');
    expect(laneOf({ kind: 'job', locationTier: 7 })).toBe('freelance');
  });

  it('has a database filter that puts every listing in exactly one lane', () => {
    const match = (f: any, j: any): boolean =>
      Object.entries(f).every(([k, v]: [string, any]) => {
        if (k === '$or') return v.some((x: any) => match(x, j));
        if (v && typeof v === 'object') return v.$in ? v.$in.includes(j[k]) : !v.$nin.includes(j[k]);
        return j[k] === v;
      });
    for (const kind of ['job', 'contract', 'freelance', 'hiring_post'])
      for (let locationTier = 0; locationTier <= 8; locationTier++) {
        const j = { kind, locationTier };
        expect(LANES.filter((l) => match(laneFilter(l), j)), JSON.stringify(j)).toEqual([laneOf(j)]);
      }
  });
});

describe('scan schedule', () => {
  const s = scanScheduleSchema.parse({ time: '08:00', daysOff: [0], recheckEvery: 3, recheckUntil: 21 });
  it('writes and reads the rules', () => {
    expect(recheckHours(s)).toEqual([11, 14, 17, 20]);
    expect(scanCrons(s)).toEqual({ full: '0 8 * * 1,2,3,4,5,6', recheck: '0 11,14,17,20 * * 1,2,3,4,5,6' });
    expect(readScanCrons('0 8 * * 1,2,3,4,5,6', '0 11,14,17,20 * * 1,2,3,4,5,6')).toEqual({ ...s, recheckUntil: 20 });
  });
  it('reads the schedule every account starts with', () => {
    expect(readScanCrons('0 8 * * *', '0 9-20 * * *')).toEqual({ time: '08:00', daysOff: [], recheckEvery: 1, recheckUntil: 20 });
  });
  it('has no second scan late in the day or when switched off', () => {
    expect(scanCrons({ time: '22:30', daysOff: [], recheckEvery: 3, recheckUntil: 21 })).toEqual({ full: '30 22 * * *', recheck: null });
    expect(scanCrons({ time: '06:15', daysOff: [], recheckEvery: 0, recheckUntil: 21 }).recheck).toBeNull();
  });
  it('leaves rules it cannot show to the person who wrote them', () => {
    for (const c of ['0 8 1 * *', '*/30 8 * * *', '0 8,12 * * *', '0 8 * * MON']) expect(readScanCrons(c, null), c).toBeNull();
    expect(readScanCrons('0 8 * * *', '0 9,10,13 * * *')).toBeNull();
  });
});

describe('what a scan leaves out', () => {
  it('finds whole words only', () => {
    expect(mentions('We use JavaScript', 'Java')).toBe(false);
    expect(mentions('Senior .NET developer', '.NET')).toBe(true);
    expect(mentions('Needs 8+ yrs in PHP', '8+ yrs')).toBe(true);
    expect(mentions('PHP   only please', 'php only')).toBe(true);
    expect(mentions('anything', '  ')).toBe(false);
  });
  it('gives the reason, and keeps what is not stated', () => {
    const now = new Date('2026-12-22T08:00:00Z');
    const r = { skipWords: ['PHP only'], maxYears: 5, postedWithinDays: 7 };
    expect(leaveOut({ title: 'Developer', minYears: 8 }, r, now)).toBe('years');
    expect(leaveOut({ title: 'Developer', postedAt: new Date('2026-12-01') }, r, now)).toBe('age');
    expect(leaveOut({ title: 'Developer', description: 'PHP only.' }, r, now)).toBe('word');
    expect(leaveOut({ title: 'Developer', description: 'React', minYears: null, postedAt: null }, r, now)).toBeNull();
    expect(leaveOut({ title: 'Developer', minYears: 40, description: 'PHP only' }, NO_SCAN_RULES, now)).toBeNull();
  });
});

describe('the daily email', () => {
  const base = { lanes: [], due: [], replies: 0, threshold: 75, day: '2026-12-22', origin: 'http://localhost:3000' };
  it('is not sent when there is nothing to say', () => expect(digestText(base)).toBeNull());
  it('names what is new and what is due, with links into CareerOS only', () => {
    const m = digestText({ ...base, replies: 1, lanes: [{ title: 'Remote', total: 5, items: [{ id: 'a'.repeat(24), title: 'Editor', company: null, place: 'Remote', score: 88 }] }, { title: 'Local', total: 0, items: [] }], due: [{ title: 'Follow up: Editor', detail: 'Acme', link: '/applications/1', late: true }] })!;
    expect(m.subject).toBe('CareerOS: 5 new matches, 1 due, 1 reply waiting');
    expect(m.body).toContain('Remote: 5 new');
    expect(m.body).toContain('- 88%  Editor (Remote)');
    expect(m.body).toContain('Follow up: Editor, Acme (late)');
    expect(m.body).not.toContain('Local');
    for (const u of m.body.match(/https?:\S+/g)!) expect(u.startsWith('http://localhost:3000/')).toBe(true);
  });
});
