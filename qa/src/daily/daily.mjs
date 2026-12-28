/** What happens around the daily run: may it start now, what is written down, who is told. */
import { memory } from '../stack/computer.mjs';
import { run as sh } from '../stack/processes.mjs';
import { GRACE, clock, loadDays, markMissed, minutes, saveDays } from './days.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export function note(status, why, more = {}) {
  const d = loadDays(); const zone = d.on?.zone ?? 'Asia/Kolkata'; const { day } = clock(new Date(), zone);
  d.days[day] = { status, why, noted: new Date().toISOString(), ...more }; saveDays(d); return day;
}

/** With `timer` the run was started by the schedule: not late, and with enough memory. By hand it starts at once. */
export async function beforeDaily({ settings, timer, say, now = () => new Date(), free = () => memory().freeMb, sleep = wait }) {
  const d = loadDays();
  if (!timer) { const m = markMissed(d, now()).filter((x) => x !== clock(now(), d.on.zone).day); if (m.length) { for (const x of Object.keys(d.days)) if (x === clock(now(), d.on.zone).day && d.days[x].status === 'missed') delete d.days[x]; saveDays(d); say(`Missed since the last run: ${m.join(', ')}. The computer was off then; nothing was tested on these days.`); } return { stop: false }; }
  const on = d.on ?? { time: settings.daily.time, zone: settings.daily.zone, from: clock(now(), settings.daily.zone).day };
  const { day, minute } = clock(now(), on.zone); const late = minute - minutes(on.time);
  if (late > GRACE || late < -1) {
    d.on = on; markMissed(d, now()); saveDays(d);
    say(`The daily run of ${day} at ${on.time} was missed: the computer was off or asleep. It is not started late. By hand: careerways qa --daily`); return { stop: true, code: 0 };
  }
  markMissed({ ...d, days: { ...d.days, [day]: { status: 'running' } } }, now());
  const before = structuredClone(d); before.days[day] = { status: 'running', why: null, noted: now().toISOString() }; markMissed(before, now()); saveDays(before);
  const end = minutes(on.time) + settings.daily.retryUntilHours * 60;
  while (free() < settings.memory.neededMb) {
    if (clock(now(), on.zone).minute + settings.daily.retryEveryMinutes > end || clock(now(), on.zone).day !== day) {
      const why = `Not enough free memory until ${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}: ${free()} MB free, ${settings.memory.neededMb} MB needed.`;
      note('not done', why); say(`The daily run was not done. ${why}`); return { stop: true, code: 2 };
    }
    say(`Only ${free()} MB memory is free. Next try in ${settings.daily.retryEveryMinutes} minutes.`);
    await sleep(settings.daily.retryEveryMinutes * 60_000);
  }
  return { stop: false };
}

/** Writes the day down and tells about new CRITICAL and HIGH bugs. The notice names only numbers, no details. */
export async function afterDaily({ settings, result: r, notify = desktop }) {
  void settings;
  const stopped = r.stopped || r.status.word === 'BLOCKED';
  note(stopped ? 'not done' : 'done', stopped ? (r.blocked[0]?.why ?? 'The run was stopped.') : null, { report: r.id, result: r.status.word, passed: r.totals.passed, failed: r.totals.failed });
  const serious = r.findings.filter((f) => ['CRITICAL', 'HIGH'].includes(f.severity) && [...(r.changes?.fresh ?? []), ...(r.changes?.back ?? [])].includes(f.bug_id));
  if (serious.length) return notify(`${serious.length} new serious bug(s) in CareerWays`, `${serious.map((f) => `${f.bug_id} (${f.severity})`).join(', ')}. Look: careerways qa --report`);
  return false;
}
async function desktop(title, text) {
  const r = await sh(process.platform === 'darwin' ? 'osascript' : 'notify-send', process.platform === 'darwin' ? ['-e', `display notification ${JSON.stringify(text)} with title ${JSON.stringify(title)}`] : ['--app-name=CareerWays QA', '--urgency=critical', title, text], { timeout: 10_000 });
  return r.code === 0;
}
