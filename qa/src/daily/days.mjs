/** The list of daily runs. A day on which nothing ran is written down as missed, never as done. */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { inLocal } from '../paths.mjs';

const file = () => inLocal('daily.json');
export const loadDays = () => { try { return existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : { on: null, days: {} }; } catch { return { on: null, days: {} }; } };
export function saveDays(d) { writeFileSync(`${file()}.new`, JSON.stringify(d, null, 1), { mode: 0o600 }); renameSync(`${file()}.new`, file()); }

/** Day and minute of the day in the zone of the schedule. */
export function clock(now, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}
export const minutes = (time) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
const next = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** Quarter of an hour after its time a run counts as missed: the computer was off or asleep. */
export const GRACE = 15;

/** Fills in the days since the schedule was switched on that have no entry. Gives back the new missed days. */
export function markMissed(d, now) {
  if (!d.on) return [];
  const { day, minute } = clock(now, d.on.zone); const missed = [];
  for (let x = d.on.from; x <= day; x = next(x)) {
    if (d.days[x] || (x === day && minute < minutes(d.on.time) + GRACE)) continue;
    d.days[x] = { status: 'missed', why: `The computer was off or asleep at ${d.on.time}.`, noted: now.toISOString() }; missed.push(x);
  }
  return missed;
}
