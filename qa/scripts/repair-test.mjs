/**
 * The test of the repair way, from the found bug to VERIFIED and back to REOPENED. It works in a copy of this project in a temporary
 * folder: there a bug is built into the code and committed, then the normal commands run. Your folder, your bug list and your branches
 * stay as they are. The repair is written by the real Claude Code, or with --stand-in by a small program that knows the answer.
 */
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QA, ROOT } from '../src/paths.mjs';
import { settings } from '../src/settings.mjs';
import { prepareSource } from '../src/stack/source.mjs';

const standIn = process.argv.includes('--stand-in'); const critical = process.argv.includes('--critical');
const BUG = critical
  ? { module: 'recruiters', file: 'apps/api/src/modules/recruiters/recruiters.ts', good: 'findOne({ _id: id, userId, deletedAt: null })', bad: 'findOne({ _id: id, deletedAt: null })', title: 'another person' }
  : { module: 'freelance', file: 'packages/shared/src/freelance.ts', good: 'received - taxReceived - costs', bad: 'received - taxReceived', title: 'INV-5' };
const home = mkdtempSync(join(tmpdir(), 'careerways-qa-repair-')); const dir = join(home, 'project');
const git = (...a) => execFileSync('git', ['-c', 'user.name=qa', '-c', 'user.email=qa@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' }).trim();
const say = (t) => console.log(`\n>>> ${t}`);
const must = (ok, t) => { console.log(`${ok ? 'ok     ' : 'FAILED '} ${t}`); if (!ok) throw new Error(t); };
const list = () => JSON.parse(readFileSync(join(home, 'local/bugs.json'), 'utf8')).bugs;
let child = null; for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child?.kill('SIGINT'));

try {
  const src = await prepareSource({ settings: settings(), log: () => {} });
  say('A copy of the project with a built-in bug');
  execFileSync('git', ['clone', '-q', '--no-hardlinks', ROOT, dir]);
  const text = readFileSync(join(dir, BUG.file), 'utf8'); must(text.split(BUG.good).length >= 2, 'the place for the bug is there');
  const plant = () => { const t = readFileSync(join(dir, BUG.file), 'utf8'); writeFileSync(join(dir, BUG.file), t.replace(BUG.good, BUG.bad)); git('commit', '-qam', 'work on this area'); };
  plant();
  execFileSync('pnpm', ['install', '--offline', '--frozen-lockfile', '--ignore-scripts'], { cwd: dir, stdio: 'ignore', env: { ...process.env, CI: 'true' } });
  const env = { ...process.env, QA_LOCAL_DIR: join(home, 'local'), QA_REPORTS_DIR: join(home, 'reports'), QA_WORKTREES: join(home, 'work'), QA_SOURCE: 'build', QA_WEBSITE: src.web };
  if (standIn) env.QA_DEVELOPER_COMMAND = makeStandIn();
  const qa = async (...a) => { say(`careerways qa ${a.join(' ')}`); child = spawn(process.execPath, [join(dir, 'qa/bin/careerways.mjs'), 'qa', ...a], { cwd: dir, env, stdio: 'inherit' }); return new Promise((r) => child.on('close', r)); };
  const area = `--module=${BUG.module}`;
  must(await qa(area, '--only=new') === 1, 'the run ends with findings');
  const found = Object.values(list()).find((b) => `${b.title} ${b.test?.title}`.includes(BUG.title)); must(found?.status === 'TRIAGED', `the bug is in the list: ${found?.bug_id} ${found?.title}`);
  const id = found.bug_id; const before = git('rev-parse', 'HEAD');
  must(await qa('approve', id) === 0, 'it can be approved');
  let code = await qa('--fix', area, '--only=new');
  if (critical) {
    must(list()[id].status === 'APPROVED' && list()[id].repair_plan, 'for a CRITICAL bug only a plan was written'); must(!git('branch', '--list', 'qa/fix-*'), 'nothing was changed without the second yes');
    must(await qa('approve', id, '--confirm') === 0, 'the plan is confirmed'); code = await qa('--fix', area, '--only=new');
  }
  const b = list()[id];
  must(b.status === 'VERIFIED', `${id} is VERIFIED (it is ${b.status}${b.blocked_why ? `: ${b.blocked_why}` : ''})`); must(code === 0, 'the command ends with 0');
  const order = b.history.map((h) => h.to).join(' '); must(/APPROVED.* IN_PROGRESS FIXED VERIFIED$/.test(order), `all states in order: ${order}`);
  must(git('rev-parse', 'HEAD') === before && !git('status', '--porcelain'), 'the project itself was not changed'); must(!existsSync(join(home, 'work', id)), 'the separate copy is gone');
  const run = readdirSync(join(home, 'reports')).filter((n) => existsSync(join(home, 'reports', n, `repair-${id}.md`))).sort().at(-1); console.log(readFileSync(join(home, 'reports', run, `repair-${id}.md`), 'utf8')); console.log(git('diff', `HEAD...${b.fix.branch}`));
  if (!process.argv.includes('--short')) {
    say('The repair is taken over, then somebody brings the bug back');
    git('merge', '-q', '--no-edit', b.fix.branch); must(await qa('--regression') === 0, 'after the merge the regression tests pass');
    git('checkout', '-q', before, '--', BUG.file); git('commit', '-qm', 'the bug again');
    must(await qa(area, '--only=new') === 1, 'the run ends with findings'); must(list()[id].status === 'REOPENED', `${id} is REOPENED`);
  }
  console.log(`\nTHE REPAIR WAY WORKS, ${standIn ? 'with a stand-in for Claude Code (the real one is NOT VERIFIED by this)' : 'with the real Claude Code'}.`);
} catch (e) { console.log(`\nTHE REPAIR WAY FAILED: ${e.message}`); process.exitCode = 1; } finally { if (process.argv.includes('--keep')) console.log(home); else rmSync(home, { recursive: true, force: true }); }

/** Answers like `claude --print` and does what a developer would do. */
function makeStandIn() {
  mkdirSync(join(home, 'bin'), { recursive: true }); const f = join(home, 'bin/claude-stand-in.mjs');
  const test = critical
    ? `import { expect, test } from '../fixtures/qa.mjs';\ntest('ID a contact stays with its owner', { tag: ['@recruiters', '@sev-critical'] }, async ({ me, other }) => {\n  const r = await me.ok('POST', '/recruiters', { name: 'qa_recruiter_001' });\n  expect((await other.get('/recruiters/' + (r._id ?? r.id))).status).toBe(404);\n});\n`
    : `import { expect, test } from '../fixtures/qa.mjs';\nimport { day, project } from '../fixtures/furnish.mjs';\ntest('ID costs are taken off the earnings', { tag: ['@freelance', '@sev-high'] }, async ({ me }) => {\n  const p = await project(me); await me.ok('POST', '/freelance/projects/' + p + '/log', { kind: 'cost', date: day(), amount: 10, label: 'qa Hosting' });\n  const v = await me.ok('GET', '/freelance/projects/' + p); expect((v.money ?? v.project.money).earned, 'Earned after costs of 10').toBe(-10);\n});\n`;
  writeFileSync(f, `#!${process.execPath}
import { readFileSync, writeFileSync } from 'node:fs';
const input = readFileSync(0, 'utf8'); const id = input.match(/"bug_id": "(QA-\\d+)"/)[1]; const plan = process.argv.includes('dontAsk');
const out = plan ? { root_cause: 'The query does not look at the owner of the record.', steps: ['Add the owner to the query'], files: [${JSON.stringify(BUG.file)}], test: 'Another person gets 404', risk: 'Small.' } : { root_cause: 'Stand-in: the built-in bug.', change: 'Put the right line back.', files: [${JSON.stringify(BUG.file)}], test: id, risk: 'Small.', gave_up: null };
if (!plan) { const f = ${JSON.stringify(BUG.file)}; writeFileSync(f, readFileSync(f, 'utf8').replace(${JSON.stringify(BUG.bad)}, ${JSON.stringify(BUG.good)})); writeFileSync('qa/tests/regression/' + id + '.spec.mjs', ${JSON.stringify(test)}.replaceAll('ID ', id + ' ')); }
console.log(JSON.stringify({ type: 'result', is_error: false, structured_output: out, total_cost_usd: 0 }));
`); chmodSync(f, 0o755); return f;
}
