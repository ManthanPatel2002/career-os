import { daySchema } from './schemas';
import { describe, expect, it } from 'vitest';
import { dateTimeInput, dayIn, isDayOnly, isRealDay, isTimeZone, mondayOf, monthBefore, shiftDay, startOfDayIn, timeZones, zoneName, zonedTime } from './time';

describe('time zones', () => {
  it('knows which day it is where the person is', () => {
    const at = '2026-12-21T20:00:00Z';
    expect(dayIn('Asia/Kolkata', at)).toBe('2026-12-22');
    expect(dayIn('America/New_York', at)).toBe('2026-12-21');
    expect(dayIn('Pacific/Auckland', at)).toBe('2026-12-22');
  });

  it('turns a clock time into a moment, across clock changes', () => {
    expect(zonedTime('2026-12-22', '09:00', 'Asia/Kolkata').toISOString()).toBe('2026-12-22T03:30:00.000Z');
    expect(zonedTime('2026-01-10', '09:00', 'America/New_York').toISOString()).toBe('2026-01-10T14:00:00.000Z');
    expect(zonedTime('2026-07-10', '09:00', 'America/New_York').toISOString()).toBe('2026-07-10T13:00:00.000Z');
    // The day the clocks go forward (8 March 2026) and back (1 November 2026) in New York.
    expect(zonedTime('2026-03-08', '09:00', 'America/New_York').toISOString()).toBe('2026-03-08T13:00:00.000Z');
    expect(zonedTime('2026-11-01', '09:00', 'America/New_York').toISOString()).toBe('2026-11-01T14:00:00.000Z');
    expect(startOfDayIn('Asia/Kolkata', new Date('2026-12-22T02:00:00Z')).toISOString()).toBe('2026-12-21T18:30:00.000Z');
  });

  it('fills a date-time field and reads it back', () => {
    for (const tz of ['Asia/Kolkata', 'America/New_York', 'Europe/Berlin', 'UTC']) {
      const at = new Date('2026-07-10T13:05:00Z');
      const v = dateTimeInput(tz, at);
      expect(zonedTime(v.slice(0, 10), v.slice(11), tz)).toEqual(at);
    }
    expect(dateTimeInput('UTC', null)).toBe('');
  });

  it('keeps calendar days apart from moments', () => {
    expect(isDayOnly('2026-12-22')).toBe(true);
    expect(isDayOnly('2026-12-22T00:00:00.000Z')).toBe(true);
    expect(isDayOnly('2026-12-22T03:30:00.000Z')).toBe(false);
  });

  it('rejects names that are not time zones', () => {
    expect(isTimeZone('Asia/Kolkata')).toBe(true);
    for (const x of ['Mars/Base', '', null, 'x'.repeat(80)]) expect(isTimeZone(x)).toBe(false);
  });

  it('finds weeks and months', () => {
    expect(mondayOf('2026-12-22')).toBe('2026-12-21');
    expect(mondayOf('2026-12-20')).toBe('2026-12-14');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(monthBefore('2027-01-01')).toEqual({ from: '2026-12-01', until: '2027-01-01', label: 'December 2026' });
  });
  it('offers current zone names, and reads the old ones a browser may report', () => {
    const all = timeZones();
    for (const z of ['Asia/Kolkata', 'Europe/Kyiv', 'America/New_York', 'UTC']) expect(all).toContain(z);
    expect(all).not.toContain('Asia/Calcutta');
    expect(new Set(all).size).toBe(all.length);
    expect(zoneName('Asia/Calcutta')).toBe('Asia/Kolkata');
    expect(zoneName('Asia/Tokyo')).toBe('Asia/Tokyo');
  });
});

describe('a day of the calendar', () => {
  it('takes days and months that exist and refuses the others', () => {
    for (const ok of ['2026-12-28', '2028-02-29', '2026-07', '2026-07-01T10:00:00Z']) expect(isRealDay(ok), ok).toBe(true);
    for (const no of ['2026-02-30', '2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-13', 'x']) expect(isRealDay(no), no).toBe(false);
    expect(daySchema.safeParse('2026-02-30').error?.issues[0]?.message).toBe('There is no such day');
  });
});
