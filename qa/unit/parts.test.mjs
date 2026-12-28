/** Lock, screen, values from input rules, matching of requests, comparison with earlier runs, cleaning of reports. */
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'qa-parts-')); process.env.QA_LOCAL_DIR = join(home, 'local'); process.env.TMPDIR = home;
after(() => rmSync(home, { recursive: true, force: true }));
const { BusyError, holder, takeLock } = await import('../src/cli/lock.mjs');
const { createScreen } = await import('../src/cli/screen.mjs');
const { put, valid, wrong } = await import('../src/map/sample.mjs');
const { router } = await import('../src/report/requests.mjs');
const { compare, history, remember, unreliable } = await import('../src/report/compare.mjs');
const { clean } = await import('../src/report/write.mjs');
const { balance } = await import('../src/run/jobs.mjs');
const { grepFor, planOf } = await import('../src/run/plan.mjs');
const { databaseMemory } = await import('../src/stack/copy.mjs');
const { modulesOfSource, moduleOfRoute } = await import('../src/map/modules.mjs');
const { compare: judge } = await import('../scripts/self-test.mjs');
const { accepts } = await import('../src/run/ideas-form.mjs');

test('only one run at a time; the lock of a program that is gone does not count', () => {
  const free = takeLock('complete'); assert.equal(holder().pid, process.pid); assert.throws(() => takeLock('quick'), BusyError); free(); assert.equal(holder(), null);
  { const f2 = takeLock('complete'); process.env.QA_PARENT_RUN = String(process.pid); takeLock('check of a repair')(); assert.equal(holder().pid, process.pid); delete process.env.QA_PARENT_RUN; f2(); }
  writeFileSync(join(home, `careerways-qa-${process.getuid()}.lock`), JSON.stringify({ pid: process.pid, started: 'another program with the same number', what: 'x', at: new Date().toISOString() }));
  takeLock('quick')();
});
test('the screen shows ten steps with counted numbers only, and plain lines in a log file', () => {
  let text = ''; const s = createScreen({ out: /** @type {any} */ ({ write: (t) => { text += t; }, isTTY: false }) });
  s.open(); s.start(7); s.plan(7, 3); s.count(7, 'passed'); s.count(7, 'failed'); s.count(7, 'flaky'); s.end(7, 'FAIL'); s.close();
  assert.match(text, /\[7\/10\] Browser E2E testing \.+ FAIL  3\/3 · 2 passed · 1 failed · 0 skipped · 1 unreliable/); assert.doesNotMatch(text, /\u001b|%/); assert.equal(s.steps.length, 10);
});
test('values made from an input rule: the good one fits, every bad one does not', () => {
  const schema = { type: 'object', required: ['name', 'kind', 'n'], properties: { name: { type: 'string', minLength: 3, maxLength: 9 }, kind: { enum: ['a', 'b'] }, n: { type: 'integer', minimum: 2, maximum: 5 }, tags: { type: 'array', maxItems: 2, items: { type: 'string' } }, note: { anyOf: [{ type: 'string', maxLength: 5 }, { type: 'null' }] } } };
  const good = valid(schema); for (const [k, v] of Object.entries(good)) assert.ok(accepts(schema.properties[k], v), k);
  const bad = wrong(schema); assert.ok(bad.length >= 11);
  for (const b of bad) { const body = put(good, b); assert.ok(b.gone ? !(b.path[0] in body) : !accepts(schema.properties[b.path[0]], body[b.path[0]]), `${b.path} ${b.why}`); }
});
test('a request belongs to the route with the fewest open parts', () => {
  const find = router(['GET /jobs/:id', 'GET /jobs/stats', 'POST /jobs/:id/tags'].map((key) => ({ key, method: key.split(' ')[0], path: key.split(' ')[1] })));
  assert.equal(find('GET', '/api/v1/jobs/stats')?.key, 'GET /jobs/stats'); assert.equal(find('GET', '/api/v1/jobs/65a1b2c3d4e5f6a7b8c9d0e1?x=1')?.key, 'GET /jobs/:id'); assert.ok(!find('GET', '/api/v1/nothing/here/x'));
});
test('two runs are compared; a test that changes its answer on the same version is unreliable', () => {
  const r = (title, status) => ({ file: 'a.mjs', title, status }); const o = { at: 'x', profile: 'quick', scope: null, commit: 'c', version: 'v', ms: 1, stopped: false, features: {} };
  remember(history(), { ...o, id: '1', results: [r('a', 'passed'), r('b', 'failed')] });
  const c = compare(history(), { profile: 'quick', scope: null, results: [r('a', 'failed'), r('b', 'passed'), r('c', 'passed')] });
  assert.deepEqual([c.newlyFailed.length, c.repaired.length, c.newTests], [1, 1, 1]); assert.equal(compare(history(), { profile: 'full', scope: null, results: [] }).with, null);
  remember(history(), { ...o, id: '2', results: [r('a', 'failed')] }); assert.deepEqual(unreliable(history()).map((x) => x.test), ['a']);
});
test('no key, cookie or token gets into a report', () => {
  for (const t of ['cookie: careeros_session=abcdefabcdefabcdefabcdef12345678', 'Authorization: Bearer abcdef1234567890abcdef1234567890', 'cookie: a=1; careeros_other=abcdefabcdefabcdefab12', '{"cookie":"x=abcdefabcdefabcdefab"}', `key ${'sk'}-or-v1-0123456789abcdef0123456789abcdef`]) assert.doesNotMatch(clean(t), /abcdefabcdef|abcdef12345|0123456789abcdef0/, t);
  assert.equal(clean('Basic information about the cookie page'), 'Basic information about the cookie page');
});
test('files are shared out evenly', () => { const cost = { a: 10, b: 9, c: 2, d: 1 }; const parts = balance(Object.keys(cost), 2, (f) => cost[f]); assert.deepEqual(parts.map((p) => p.files.reduce((n, f) => n + cost[f], 0)).sort(), [11, 11]); });
test('--module takes the area, and what belongs to it is chosen from changed files', () => {
  assert.deepEqual(planOf({ profile: 'module', options: { module: 'freelance' } }).scope, ['freelance']); assert.match(String(grepFor(planOf({ profile: 'module', options: { module: 'freelance' } }), 'rules')), /freelance/);
  assert.ok(modulesOfSource('apps/api/src/modules/freelance/freelance.ts').includes('freelance')); assert.equal(moduleOfRoute('/freelance/projects'), 'freelance');
});
test('with little memory the database stays small', () => { const m = { mongoLimitMb: 500, mongoCacheMb: 256, parallelFromMb: 6000 }; assert.equal(databaseMemory(m, 1200).mongoLimitMb, 500); assert.ok(databaseMemory(m, 9000).mongoLimitMb >= 2000); });
test('the self-test: right area and severity count, and nothing unexplained is left out', () => {
  const f = { what: 'x', found: 'INV-5', module: 'freelance', severity: ['HIGH'] }; const x = { title: 'INV-5 sum', modules: ['freelance'], severity: 'HIGH', kind: 'confirmed_bug' };
  assert.equal(judge([x], [['a', f]]).rows[0].found, true); assert.equal(judge([{ ...x, severity: 'LOW' }], [['a', f]]).rows[0].found, false); assert.equal(judge([x, { ...x, title: 'other' }], [['a', f]]).strange.length, 1);
});
test('an internal error counts, except while a test had switched the database off', async () => {
  const { countRequests } = await import('../src/report/requests.mjs'); const routes = [{ key: 'GET /contacts', method: 'GET', path: '/contacts' }]; const q = (t) => ({ t, m: 'GET', p: '/api/v1/contacts', s: 500, ms: 5, suite: 'copy' });
  assert.equal(countRequests(routes, [q(100)], [[50, 200]]).crashes.length, 0); assert.equal(countRequests(routes, [q(300)], [[50, 200]]).crashes.length, 1);
});
test('one page that fails on desktop and phone is one finding, and its title says which page', async () => {
  const { findingsOf } = await import('../src/report/findings.mjs'); const r = (title) => ({ file: 'qa/tests/pages/pages.spec.mjs', title, modules: ['resume'], status: 'failed', tries: 2, error: 'TimeoutError: locator.waitFor: Timeout 15000ms exceeded.', tags: [] });
  const l = findingsOf([r('desktop /x'), r('phone /x'), r('phone /y')]); assert.equal(l.length, 2); assert.match(l[0].title, /\/x: locator/); assert.deepEqual(l[0].also, ['phone /x']);
});

test('a fault of requests at the same moment counts, also when the second try passes; another test is then only unreliable', () => {
  // The reporter writes straight to the output, so it runs in a program of its own.
  const code = `
    const { default: Reporter } = await import(${JSON.stringify(new URL('../src/run/playwright-reporter.mjs', import.meta.url).href)});
    const parent = { type: 'file', location: { file: '/x/a.spec.mjs' }, project: () => ({ name: 'rules' }) };
    for (const annotations of [[{ type: 'moment' }], []]) {
      const test = { expectedStatus: 'passed', retries: 1, results: [], parent, location: { file: '/x/a.spec.mjs', line: 3 }, titlePath: () => ['', 'rules', 'a.spec.mjs', 'one'], tags: [], annotations: [] };
      for (const [retry, status] of ['failed', 'passed'].entries()) {
        const result = { status, retry, duration: 5, attachments: [], annotations, steps: [], errors: status === 'failed' ? [{ message: 'two records' }] : [] };
        test.results.push(result); new Reporter().onTestEnd(test, result);
      }
    }`;
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  const [race, other] = out.stdout.split('\n').filter((l) => l.includes('"result"')).map((l) => JSON.parse(l.slice(l.indexOf('{'))));
  assert.equal(race.status, 'failed', out.stderr); assert.match(race.error, /two records/);
  assert.equal(other.status, 'flaky');
});
