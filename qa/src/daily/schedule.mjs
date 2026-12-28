/** The timer of Ubuntu (systemd, for your user only, without administrator password). It is switched on only by you. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { QA } from '../paths.mjs';
import { run as sh } from '../stack/processes.mjs';
import { clock, loadDays, markMissed, saveDays } from './days.mjs';

const dir = () => join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'systemd/user');
const NAME = 'careerways-qa'; const MARK = '# Made by careerways qa schedule';
const files = () => ({ service: join(dir(), `${NAME}.service`), timer: join(dir(), `${NAME}.timer`) });
const quote = (s) => `"${s.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%').replaceAll('$', '$$$$')}"`;

export function units({ time, zone, node = process.execPath, bin = join(QA, 'bin/careerways.mjs'), path = process.env.PATH ?? '' }) {
  return {
    service: `${MARK}\n[Unit]\nDescription=CareerWays QA, daily run\n\n[Service]\nType=oneshot\nEnvironment=${quote(`PATH=${[dirname(node), ...path.split(':')].filter((p, i, l) => p.startsWith('/') && l.indexOf(p) === i).join(':')}`)}\nExecStart=${quote(node)} ${quote(bin)} qa --daily --timer\nNice=10\nIOSchedulingClass=idle\nSuccessExitStatus=1 2\nTimeoutStartSec=5h\nKillSignal=SIGINT\nTimeoutStopSec=60\n`,
    // Persistent=false: a run whose time passed while the computer was off is not made up.
    timer: `${MARK}\n[Unit]\nDescription=CareerWays QA, every day at ${time} (${zone})\n\n[Timer]\nOnCalendar=*-*-* ${time}:00 ${zone}\nPersistent=false\nAccuracySec=1min\n\n[Install]\nWantedBy=timers.target\n`,
  };
}
const ours = (f) => !existsSync(f) || readFileSync(f, 'utf8').startsWith(MARK);

export async function schedule({ options, settings, say, fail }) {
  const f = files(); const ctl = (...a) => sh('systemctl', ['--user', ...a], { timeout: 20_000 });
  if (!options.time && !options.off) {
    const d = loadDays(); const missed = markMissed(d, new Date()); if (missed.length) saveDays(d);
    const on = existsSync(f.timer) && (await ctl('is-active', `${NAME}.timer`)).code === 0;
    say(on && d.on ? `The daily run is ON: every day at ${d.on.time} (${d.on.zone}).` : 'The daily run is OFF. Switch it on: careerways qa schedule --time 09:00');
    if (on) { const n = (await ctl('show', `${NAME}.timer`, '--property=NextElapseUSecRealtime', '--value')).out.trim(); if (n) say(`Next: ${n}`); }
    const days = Object.entries(d.days).sort().slice(-10).reverse();
    if (days.length) say(`\nLast days:\n${days.map(([day, x]) => `  ${day}  ${x.status.padEnd(9)} ${x.status === 'done' ? `${x.result}, ${x.passed} passed, ${x.failed} failed` : (x.why ?? '')}`).join('\n')}`);
    return 0;
  }
  if (!ours(f.service) || !ours(f.timer)) { fail(`${f.timer} exists and was not made by this command. Nothing was changed.`); return 2; }
  if (process.platform !== 'linux' || (await ctl('show-environment')).code !== 0) {
    if (options.off && !existsSync(f.timer)) { say('The daily run is OFF.'); return 0; }
    fail('This computer has no timer service for your user (systemd). The daily run cannot be switched on here. By hand: careerways qa --daily'); return 2;
  }
  if (options.off) {
    await ctl('disable', '--now', `${NAME}.timer`); rmSync(f.timer, { force: true }); rmSync(f.service, { force: true }); await ctl('daemon-reload');
    const d = loadDays(); markMissed(d, new Date()); d.on = null; saveDays(d);
    say('The daily run is OFF. The list of earlier days is kept.'); return 0;
  }
  const time = options.time; const zone = options.zone ?? settings.daily.zone;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); if (!/^[\w+/-]+$/.test(zone)) throw new Error('form'); } catch { fail(`I do not know the time zone "${zone}". Example: Asia/Kolkata`); return 2; }
  const u = units({ time, zone }); mkdirSync(dir(), { recursive: true });
  writeFileSync(f.service, u.service); writeFileSync(f.timer, u.timer);
  await ctl('daemon-reload'); const r = await ctl('enable', '--now', `${NAME}.timer`); if (!r.code) await ctl('restart', `${NAME}.timer`);
  if (r.code) { rmSync(f.timer, { force: true }); rmSync(f.service, { force: true }); fail(`The timer could not be switched on: ${r.err.trim().slice(0, 200)}`); return 2; }
  const d = loadDays(); markMissed(d, new Date()); const c = clock(new Date(), zone); const [h, m] = time.split(':').map(Number);
  // Today counts only when its time is still to come.
  d.on = { time, zone, from: c.minute < h * 60 + m ? c.day : new Date(Date.parse(`${c.day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) }; saveDays(d);
  say(`The daily run is ON: every day at ${time} (${zone}), from ${d.on.from}.\nChange it: careerways qa schedule --time 18:30\nSwitch it off: careerways qa schedule --off`);
  return 0;
}
