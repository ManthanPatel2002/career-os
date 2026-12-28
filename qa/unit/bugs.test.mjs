/** The bug list, the handoff and what a repair may change. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { check } from '../src/run/form.mjs';
import { move, record } from '../src/report/bugs.mjs';
import { findingsOf, severityOf } from '../src/report/findings.mjs';
import { claudeArgs, handoff, judgeChange, notYet, testFile } from '../src/agents/developer.mjs';
import { accepts, refuseIdea } from '../src/run/ideas-form.mjs';
import { QA, ROOT } from '../src/paths.mjs';
import { settings } from '../src/settings.mjs';

const finding = (more = {}) => ({ kind: 'confirmed_bug', severity: 'LOW', module: 'freelance', modules: ['freelance'], title: 'The sum is wrong', expected: '100', actual: '107', steps: ['Open'], fingerprint: 'f1', test: { file: 'qa/tests/rules/money.spec.mjs', title: 'INV-5' }, evidence: { error: 'x' }, suspected_files: [], ...more });
const list = () => ({ next: 1, bugs: {} });
const opts = (how, more = {}) => ({ run: 'r', commit: 'c0ffee', ran: () => how, ...more });
const form = (n) => JSON.parse(readFileSync(join(QA, 'schemas', `${n}.json`), 'utf8'));

test('a bug keeps its number, is gone when its test passes, and comes back as REOPENED', () => {
  const l = list(); const a = record(l, [finding()], opts('failed')); assert.deepEqual(a.fresh, ['QA-0001']); assert.equal(l.bugs['QA-0001'].status, 'TRIAGED');
  assert.deepEqual(record(l, [finding()], opts('failed')).still, ['QA-0001']); assert.equal(l.bugs['QA-0001'].times, 2);
  assert.deepEqual(record(l, [], opts(null)).gone, [], 'Not tested is not repaired');
  assert.deepEqual(record(l, [], opts('passed')).gone, ['QA-0001']); assert.equal(l.bugs['QA-0001'].status, 'VERIFIED');
  assert.deepEqual(record(l, [finding()], opts('failed')).back, ['QA-0001']); assert.equal(l.bugs['QA-0001'].status, 'REOPENED');
  assert.deepEqual(check(form('bug'), JSON.parse(JSON.stringify(l.bugs['QA-0001']))), []);
});
test('a repaired bug whose branch is not taken over yet does not come back as REOPENED', () => {
  const l = list(); record(l, [finding()], opts('failed')); const b = l.bugs['QA-0001']; for (const s of ['APPROVED', 'IN_PROGRESS', 'FIXED', 'VERIFIED']) move(b, s, { by: 'x' }); b.fix = { commit: 'abc' };
  assert.deepEqual(record(l, [finding()], opts('failed', { merged: () => false })).waiting, ['QA-0001']); assert.equal(b.status, 'VERIFIED');
  assert.deepEqual(record(l, [finding()], opts('failed', { merged: () => true })).back, ['QA-0001']);
});
test('a suspicion without a test is closed when a complete run did not see it again', () => {
  const l = list(); const f = finding({ kind: 'suspected_bug', test: null, endpoint: 'GET /contacts' });
  record(l, [f], opts(null)); assert.equal(l.bugs['QA-0001'].status, 'NEW');
  record(l, [], opts(null)); assert.equal(l.bugs['QA-0001'].status, 'NEW', 'A small run does not clear it');
  record(l, [], opts('passed')); assert.equal(l.bugs['QA-0001'].status, 'VERIFIED'); assert.match(l.bugs['QA-0001'].history.at(-1).why, /did not see it again/);
  assert.deepEqual(record(l, [f], opts(null)).back, ['QA-0001']);
});
test('no state is jumped over', () => { const l = list(); record(l, [finding()], opts('failed')); for (const s of ['IN_PROGRESS', 'FIXED', 'REOPENED']) assert.throws(() => move(l.bugs['QA-0001'], s, { by: 'x' }), /cannot become/); });
test('failed twice is a bug, failed once and then passed is unreliable, a missing copy is a failure of the test system', () => {
  const r = (more) => ({ file: 'qa/tests/rules/money.spec.mjs', title: 'INV-5', suite: 'rules', modules: ['freelance'], status: 'failed', tries: 2, error: 'Error: wrong', tags: [], ...more });
  assert.equal(findingsOf([r({})])[0].kind, 'confirmed_bug'); assert.equal(findingsOf([r({ status: 'flaky' })])[0].kind, 'flaky_test'); assert.equal(findingsOf([r({ error: 'connect ECONNREFUSED 127.0.0.1:4900' })])[0].kind, 'test_infrastructure_failure'); assert.equal(findingsOf([r({ tries: 1 })])[0].kind, 'suspected_bug');
  assert.equal(severityOf(r({ tags: ['@sev-critical'] })), 'CRITICAL');
});
test('the handoff has the fixed form; a suspicion or a bug that was not seen just now is not handed over', () => {
  const l = list(); record(l, [finding()], opts('failed')); const b = l.bugs['QA-0001']; move(b, 'APPROVED', { by: 'you' });
  assert.deepEqual(check(form('handoff'), handoff(b)), []); assert.equal(notYet(b, 'r'), null); assert.match(notYet(b, 'another run'), /did not fail/); assert.match(notYet({ ...b, kind: 'suspected_bug' }, 'r'), /suspicion/);
  assert.equal(check(form('handoff'), { ...handoff(b), do_this: 'x' }).length, 1);
});
test('Claude Code gets no terminal, no web, no MCP and no .env', () => {
  const a = claudeArgs({ settings: settings(), schema: form('repair'), write: true }); const of = (k) => a[a.indexOf(k) + 1];
  assert.equal(of('--tools'), 'Read,Glob,Grep,Edit,Write'); assert.match(of('--disallowedTools'), /Bash.*WebFetch.*WebSearch.*\.env/); assert.ok(a.includes('--strict-mcp-config')); assert.ok(of('--disallowedTools').includes(`Read(/${ROOT}/**)`)); assert.ok(Number(of('--max-budget-usd')) > 0); assert.ok(!a.includes('--model'), 'Your own setting counts');
  assert.equal(claudeArgs({ settings: settings(), schema: {}, write: false }).join().includes('Edit,'), false);
});
test('what a repair may change is checked before one line of it runs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-judge-')); const git = (...a) => execFileSync('git', ['-c', 'user.name=qa', '-c', 'user.email=qa@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' }).trim();
  const put = (f, t) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); }; const APP = 'apps/api/src/a.ts'; const own = testFile('QA-0007');
  const good = "import { expect, test } from '../fixtures/qa.mjs';\ntest('QA-0007 the sum', async () => { expect(1).toBe(1); });\n";
  try {
    git('init', '-q'); put(APP, 'export const a = 1;\n'); put('apps/api/test/a.e2e-spec.ts', 'x\n'); put('package.json', '{}\n'); git('add', '.'); git('commit', '-qm', 'x'); const base = git('rev-parse', 'HEAD');
    const judge = async (files) => { for (const [f, t] of Object.entries(files)) put(f, t); const r = await judgeChange(dir, 'QA-0007', base); git('reset', '-q', '--hard', base); git('clean', '-fdq'); return r.stop; };
    const fix = { [APP]: 'export const a = 2;\n' };
    assert.equal(await judge({ ...fix, [own]: good }), null);
    for (const [why, files] of Object.entries({ 'Nothing was changed': {}, 'no new test': fix, 'not repaired': { [own]: good }, 'may not be changed': { ...fix, [own]: good, 'package.json': '{"x":1}\n' }, 'existing test': { ...fix, [own]: good, 'apps/api/test/a.e2e-spec.ts': 'y\n' }, 'your own look': { [own]: good, [APP]: "import { exec } from 'node:child_process';\n" }, 'may not use': { ...fix, [own]: `import 'node:fs';\n${good}` }, 'wanted form': { ...fix, [own]: good.replace("test('", "test.skip('") } })) assert.match(String(await judge(files)), new RegExp(why), why);
    assert.match(String(await judge({ ...fix, [own]: good, 'qa/src/report/findings.mjs': 'x\n' })), /may not be changed/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('a scenario proposed by AI becomes a test only when it fits the input rule and is harmless', () => {
  const map = { routes: [{ key: 'POST /contacts', method: 'POST', path: '/contacts', inputs: [{ kind: 'body', schema: { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, when: { type: 'string', pattern: 'x' } } } }] }, { key: 'POST /email/send', method: 'POST', path: '/email/send', inputs: [{ kind: 'body', schema: { type: 'object', properties: { to: { type: 'string' } } } }] }] };
  const x = { module: 'recruiters', route: 'POST /contacts', title: 'A name that is too long', field: 'name', value: 'x'.repeat(101), expect: 'refused' };
  assert.equal(refuseIdea(x, map), null);
  for (const [why, more] of Object.entries({ contradicts: { expect: 'works' }, 'no such route': { route: 'POST /x' }, 'not in the input rule': { field: 'y' }, 'too open': { field: 'when', value: 'x' }, 'not open': { route: 'POST /email/send', field: 'to' }, 'unknown part': { run: 'rm' }, 'unknown area': { module: 'x' } })) assert.match(String(refuseIdea({ ...x, ...more }, map)), new RegExp(why), why);
  assert.equal(accepts({ type: 'integer', minimum: 1 }, 0), false); assert.equal(accepts({ anyOf: [{ type: 'null' }, { type: 'string' }] }, null), true);
});
