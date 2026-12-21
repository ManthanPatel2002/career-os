import { nextOccurrence, previousOccurrence, validateCron } from './automation';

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
});
