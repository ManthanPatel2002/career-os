/** The daily run: missed days, late starts, little memory, notices and the timer. */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'qa-daily-'));
process.env.QA_LOCAL_DIR = join(home, 'local');
const { clock, loadDays, markMissed, saveDays } = await import('../src/daily/days.mjs');
const { afterDaily, beforeDaily } = await import('../src/daily/daily.mjs');
const { schedule, units } = await import('../src/daily/schedule.mjs');
const settings = /** @type {any} */ ({ daily: { time: '09:00', zone: 'Asia/Kolkata', retryUntilHours: 2, retryEveryMinutes: 15 }, memory: { neededMb: 1000 } });
const at = (t) => new Date(`2026-07-10T${t}:00+05:30`);
const said = []; const say = (t) => said.push(t);
beforeEach(() => { said.length = 0; saveDays({ on: { time: '09:00', zone: 'Asia/Kolkata', from: '2026-07-08' }, days: {} }); });

test('the day is counted in the zone of the schedule', () => { assert.deepEqual(clock(new Date('2026-07-09T20:00:00Z'), 'Asia/Kolkata'), { day: '2026-07-10', minute: 90 }); });
test('days without a run are missed, a day whose time is still to come is not', () => {
  const d = loadDays(); assert.deepEqual(markMissed(d, at('08:59')), ['2026-07-08', '2026-07-09']); assert.deepEqual(markMissed(d, at('09:10')), []); assert.deepEqual(markMissed(d, at('09:16')), ['2026-07-10']);
});
test('a timer that comes late, because the computer was asleep, does not start the run', async () => {
  const r = await beforeDaily({ settings, timer: true, say, now: () => at('10:40'), free: () => 9000 });
  assert.deepEqual(r, { stop: true, code: 0 }); assert.equal(loadDays().days['2026-07-10'].status, 'missed'); assert.match(said[0], /missed/);
});
test('on time and with memory it starts, and the days before are listed as missed', async () => {
  assert.deepEqual(await beforeDaily({ settings, timer: true, say, now: () => at('09:01'), free: () => 9000 }), { stop: false });
  assert.equal(loadDays().days['2026-07-09'].status, 'missed'); assert.equal(loadDays().days['2026-07-10'].status, 'running');
});
test('with too little memory it tries again until 11:00 and then says why it was not done', async () => {
  let now = +at('09:00'); let tries = 0;
  const r = await beforeDaily({ settings, timer: true, say, now: () => new Date(now), free: () => 300, sleep: async (ms) => { now += ms; tries++; } });
  assert.deepEqual(r, { stop: true, code: 2 }); assert.equal(tries, 8); assert.match(said.at(-1), /until 11:00: 300 MB free, 1000 MB needed/);
});
test('memory that becomes free in time is enough', async () => {
  let now = +at('09:00'); const r = await beforeDaily({ settings, timer: true, say, now: () => new Date(now), free: () => (now > +at('09:20') ? 2000 : 300), sleep: async (ms) => { now += ms; } });
  assert.deepEqual(r, { stop: false });
});
test('only new or returned serious bugs give a notice, and it holds no details', async () => {
  const seen = []; const notify = async (...a) => { seen.push(a.join(' ')); return true; };
  const f = (bug_id, severity) => ({ bug_id, severity, title: 'a secret detail' });
  const base = { id: 'x', status: { word: 'FAILED' }, blocked: [], totals: { passed: 1, failed: 2 } };
  await afterDaily({ settings, notify, result: { ...base, findings: [f('QA-0001', 'LOW'), f('QA-0002', 'CRITICAL')], changes: { fresh: ['QA-0001'], back: [] } } });
  assert.equal(seen.length, 0);
  await afterDaily({ settings, notify, result: { ...base, findings: [f('QA-0001', 'LOW'), f('QA-0003', 'HIGH')], changes: { fresh: ['QA-0001', 'QA-0003'], back: [] } } });
  assert.equal(seen.length, 1); assert.match(seen[0], /QA-0003 \(HIGH\)/); assert.doesNotMatch(seen[0], /secret|QA-0001/);
});
test('the timer: right time and zone, no late start, no administrator', () => {
  const u = units({ time: '18:30', zone: 'Asia/Kolkata', node: '/opt/my node/bin/node', bin: '/home/a b/50%/careerways.mjs', path: '/usr/bin:relative:/bin' });
  assert.match(u.timer, /OnCalendar=\*-\*-\* 18:30:00 Asia\/Kolkata\nPersistent=false/);
  assert.match(u.service, /ExecStart="\/opt\/my node\/bin\/node" "\/home\/a b\/50%%\/careerways.mjs" qa --daily --timer/); assert.doesNotMatch(u.service, /relative|User=/);
});
test('switching on, looking and switching off, with a stand-in for systemctl; a foreign file is left alone', async () => {
  const bin = join(home, 'bin'); mkdirSync(bin, { recursive: true }); const calls = join(home, 'calls');
  writeFileSync(join(bin, 'systemctl'), `#!/bin/sh\necho "$@" >> ${calls}\n`); chmodSync(join(bin, 'systemctl'), 0o755);
  const before = { PATH: process.env.PATH, XDG: process.env.XDG_CONFIG_HOME }; process.env.PATH = `${bin}:${before.PATH}`; process.env.XDG_CONFIG_HOME = join(home, 'config');
  const timer = join(home, 'config/systemd/user/careerways-qa.timer'); const bad = [];
  try {
    const go = (options) => schedule({ options, settings, say, fail: (t) => bad.push(t) });
    assert.equal(await go({ time: '18:30' }), 0); assert.match(readFileSync(timer, 'utf8'), /18:30:00 Asia\/Kolkata/); assert.equal(loadDays().on.time, '18:30');
    assert.match(readFileSync(calls, 'utf8'), /--user enable --now careerways-qa.timer/);
    said.length = 0; assert.equal(await go({ status: true }), 0); assert.match(said[0], /ON: every day at 18:30/);
    assert.equal(await go({ time: '09:00', zone: 'Mars/Base' }), 2);
    assert.equal(await go({ off: true }), 0); assert.equal(existsSync(timer), false); assert.equal(loadDays().on, null);
    writeFileSync(timer, '[Timer]\n'); assert.equal(await go({ time: '09:00' }), 2); assert.equal(readFileSync(timer, 'utf8'), '[Timer]\n'); assert.match(bad.at(-1), /not made by this command/);
  } finally { process.env.PATH = before.PATH; if (before.XDG === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = before.XDG; rmSync(home, { recursive: true, force: true }); }
});
