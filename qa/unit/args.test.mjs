import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HELP, UsageError, parseArgs } from '../src/cli/args.mjs';
import { MODULE_KEYS } from '../src/map/modules.mjs';

const run = (s) => parseArgs(s.split(' ').filter(Boolean));
test('each command of the plan is understood', () => {
  assert.deepEqual(run('qa'), { command: 'run', profile: 'complete', options: {} });
  for (const k of ['quick', 'full', 'regression', 'daily']) assert.equal(run(`qa --${k}`).profile, k);
  for (const m of MODULE_KEYS) assert.deepEqual(run(`qa --module=${m}`), { command: 'run', profile: 'module', options: { module: m } });
  assert.equal(run('qa --module resume').options.module, 'resume');
  assert.equal(run('qa --headed').options.headed, true);
  assert.equal(run('qa --headless').profile, 'complete');
  assert.equal(run('qa --fix').options.fix, true);
  assert.equal(run('qa --report').command, 'report');
  assert.equal(run('qa --stop').command, 'stop');
  assert.equal(run('qa bugs').command, 'bugs');
  assert.deepEqual(run('qa approve qa-0007').ids, ['QA-0007']);
  assert.deepEqual(run('qa schedule --time 09:00').options, { time: '09:00' });
  for (const h of ['', 'help', '--help', '-h', 'qa --help', 'qa -h', 'qa bugs --help']) assert.equal(run(h).command, 'help', h);
});
test('a wrong command says what is wrong and starts nothing', () => {
  for (const [s, re] of /** @type {Array<[string, RegExp]>} */ ([['qa --modul=x', /do not know --modul/], ['qa --module=nothing', /no area "nothing"/], ['qa --module', /needs a value/], ['qa --quick --full', /only one of --quick and --full/], ['qa --headed --headless', /only one/], ['qa approve', /Which bug/], ['qa approve 7', /not a bug number/], ['qa schedule --time 25:00', /09:00/], ['qa schedule --off --status', /only one/], ['test', /do not know "test"/], ['qa now', /qa now/], ['qa --quick=yes', /takes no value/]])) assert.throws(() => run(s), (e) => e instanceof UsageError && re.test(e.message), s);
});
test('the help names every command and every area', () => {
  for (const w of ['--quick', '--full', '--module=', '--headed', '--headless', '--regression', '--daily', '--report', '--fix', '--help', 'bugs', 'approve', 'schedule', ...MODULE_KEYS]) assert.ok(HELP.includes(w), w);
});
