import { nextOccurrence, previousOccurrence, startOfDayIn, validateCron } from './automation';

describe('automation schedule helpers', () => {
  it('rejects schedules more frequent than hourly and invalid crons', () => {
    expect(validateCron('*/5 * * * *', 'Asia/Kolkata')).toMatch(/hour/);
    expect(validateCron('not a cron', 'Asia/Kolkata')).toMatch(/Invalid/);
    expect(validateCron('15 8 * * *', 'Asia/Kolkata')).toBeNull();
  });
  it('computes previous / next slots in Asia/Kolkata', () => {
    const now = new Date('2026-12-21T06:00:00Z'); // 11:30 IST
    expect(previousOccurrence('15 8 * * *', 'Asia/Kolkata', now)!.toISOString()).toBe('2026-12-21T02:45:00.000Z');
    expect(nextOccurrence('15 8 * * *', 'Asia/Kolkata', now)!.toISOString()).toBe('2026-12-22T02:45:00.000Z');
  });
  it('startOfDayIn uses the zone, not a fixed offset', () => {
    const now = new Date('2026-12-21T20:00:00Z'); // 01:30 on 22 Dec in Kolkata, 15:00 on 21 Dec in New York
    expect(startOfDayIn('Asia/Kolkata', now).toISOString()).toBe('2026-12-21T18:30:00.000Z');
    expect(startOfDayIn('America/New_York', now).toISOString()).toBe('2026-12-21T05:00:00.000Z');
    expect(startOfDayIn('UTC', now).toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });
});
