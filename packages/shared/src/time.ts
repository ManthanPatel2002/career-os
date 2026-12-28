/** Days and clock times in a person's own time zone. No fixed offsets: summer time changes are taken from the platform's zone data. */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Is there such a day (or month)? The calendar decides: 30 February and month 13 do not exist. */
export function isRealDay(v: string): boolean {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(v);
  if (!m) return false;
  const d = new Date(`${m[1]}-${m[2]}-${m[3] ?? '01'}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === `${m[1]}-${m[2]}-${m[3] ?? '01'}`;
}

export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 60) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Places whose zone was renamed. Browsers and Node still report the old names of these, which mean the same clock. */
const RENAMED: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires', 'America/Catamarca': 'America/Argentina/Catamarca', 'America/Coral_Harbour': 'America/Atikokan', 'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk', 'America/Indianapolis': 'America/Indiana/Indianapolis', 'America/Jujuy': 'America/Argentina/Jujuy', 'America/Louisville': 'America/Kentucky/Louisville', 'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Atlantic/Faeroe': 'Atlantic/Faroe', 'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton', 'Pacific/Ponape': 'Pacific/Pohnpei', 'Pacific/Truk': 'Pacific/Chuuk',
};
/** The current name of a zone. */
export const zoneName = (tz: string): string => RENAMED[tz] ?? tz;
/** Every zone to choose from, under its current name. */
export const timeZones = (): string[] => [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone').map(zoneName)])].filter(isTimeZone).sort();

/** The calendar day (YYYY-MM-DD) it is in a zone at that moment. */
export const dayIn = (tz: string, at: Date | string = new Date()): string => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));

/** How far the zone's clock is ahead of UTC at that moment, in milliseconds. */
function offsetAt(tz: string, at: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(+at / 1000) * 1000;
}

/** The moment a clock in that zone shows this day and time. A time that the clocks skip moves to the hour after it. */
export function zonedTime(day: string, time: string, tz: string): Date {
  const wall = Date.parse(`${day}T${time.length === 5 ? `${time}:00` : time}Z`);
  // Second pass: the first guess may sit on the other side of a clock change.
  const first = wall - offsetAt(tz, new Date(wall));
  return new Date(wall - offsetAt(tz, new Date(first)));
}

/** Midnight at the start of today in that zone. */
export const startOfDayIn = (tz: string, now = new Date()): Date => zonedTime(dayIn(tz, now), '00:00', tz);

/** What a date-and-time field wants (YYYY-MM-DDTHH:mm) for a moment, on that zone's clock. */
export function dateTimeInput(tz: string, at?: Date | string | null): string {
  if (!at) return '';
  const d = new Date(at);
  return new Date(+d + offsetAt(tz, d)).toISOString().slice(0, 16);
}

/** Dates without a time are stored as midnight UTC. They mean a calendar day, so they are never moved into a zone. */
export const isDayOnly = (d: Date | string): boolean => (typeof d === 'string' && DAY.test(d)) || +new Date(d) % 86_400_000 === 0;

/** The day a stored date stands for: itself when it has no time, else the day it was in that zone. */
export const calendarDay = (d: Date | string, tz: string): string => (isDayOnly(d) ? new Date(d).toISOString().slice(0, 10) : dayIn(tz, d));

/** `YYYY-MM-DD` moved by whole days. */
export const shiftDay = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The month before the one that contains `day`, as its first day and the first day of the month after it. */
export function monthBefore(day: string): { from: string; until: string; label: string } {
  const [y, m] = day.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 2, 1));
  return { from: from.toISOString().slice(0, 10), until: `${day.slice(0, 7)}-01`, label: from.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}

/** The Monday of the week that contains `day`. */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return shiftDay(day, -((d.getUTCDay() + 6) % 7));
}
