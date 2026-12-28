/** Turns "which tests" into jobs: the existing tests of the project, and the new ones of the QA system. */
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { QA, ROOT } from '../paths.mjs';
import { MODULE_KEYS, modulesOfTest } from '../map/modules.mjs';
import { bareEnv, testEnv } from '../stack/env.mjs';
import { lockDatabase, lockRedis } from '../stack/locks.mjs';
import { memory } from '../stack/computer.mjs';
import { smallNode } from '../stack/copy.mjs';
import { balance, expected } from './jobs.mjs';

const VITEST = join(import.meta.dirname, 'vitest-reporter.mjs');
const NODE = join(import.meta.dirname, 'node-reporter.mjs');
const PLAY = join(import.meta.dirname, 'playwright-reporter.mjs');
const vitest = (dir) => join(dirname(createRequire(join(dir, 'package.json')).resolve('vitest/package.json')), 'vitest.mjs');
const PACKAGES = ['shared', 'config', 'ai', 'document-engine', 'integrations', 'mcp-client', 'mcp-servers'];
export const chromeArgs = (ports) => [`--proxy-server=http://127.0.0.1:${ports.world + 3}`, '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run', ...(memory().freeMb < 6000 ? ['--renderer-process-limit=1', '--disable-gpu'] : [])];
const inModule = (modules) => (r) => modules(r.file);

/**
 * The tests that were there before. `want(file)` chooses. Their database and queue are the ones of the QA copy, never others.
 */
export function existingJobs(/** @type {any} */ { settings, source, logs, browser, want = () => true, parts = 2, headed = false }) {
  const { ports } = settings;
  // As the starter of pnpm does it: some tests use a package that only another package names.
  const NODE_PATH = join(ROOT, 'node_modules/.pnpm/node_modules');
  const env = (suite, more) => testEnv({ ports, logs, suite, more: { NODE_PATH, ...more } });
  const probe = env('check');
  lockDatabase(probe.E2E_MONGODB_URI, ports, { tests: true });
  lockRedis(probe.E2E_REDIS_URL, ports);
  const jobs = [];
  const unit = (id, dir, suite) => ({ id, layer: 'existing', agent: 'orchestrator', step: 8, cmd: process.execPath, args: [vitest(dir), 'run', `--reporter=${VITEST}`], cwd: dir, env: env(suite, { E2E_PLAYWRIGHT: PLAYWRIGHT, E2E_BROWSER: browser?.path ?? '' }), mb: 450, order: 3, ms: 8000, modules: inModule(modulesOfTest) });
  for (const p of PACKAGES) if (want(`packages/${p}/`)) { const j = unit(`package ${p}`, join(ROOT, 'packages', p), 'packages'); jobs.push({ ...j, retry: () => ({ ...j, id: `${j.id} (again)` }) }); }
  if (want('apps/web/src/')) { const j = unit('page parts', join(ROOT, 'apps/web'), 'page-parts'); jobs.push({ ...j, step: 7, retry: () => ({ ...j, id: `${j.id} (again)` }) }); }
  const apiDir = join(ROOT, 'apps/api');
  const specs = readdirSync(join(apiDir, 'test')).filter((f) => f.endsWith('.e2e-spec.ts')).map((f) => `apps/api/test/${f}`).concat(apiSrcSpecs()).filter(want);
  const api = (id, files) => ({ id, layer: 'existing', agent: 'api', step: 8, cmd: process.execPath, args: [vitest(apiDir), 'run', `--reporter=${VITEST}`, ...files.map((f) => f.replace('apps/api/', ''))], cwd: apiDir, env: env('api', { NODE_OPTIONS: `${probe.NODE_OPTIONS} --max-old-space-size=1500` }), mb: 900, cpus: 1.5, order: 1, modules: inModule(modulesOfTest) });
  // The one test that empties a queue stays alone in its part of the queue; the database names differ per file already.
  if (specs.length) balance(specs, parts).forEach((p, i) => jobs.push({ ...api(`server tests ${i + 1}`, p.files), ms: p.ms, retry: (files) => api(`server tests ${i + 1} (again)`, files) }));
  if (browser) for (const f of readdirSync(join(ROOT, 'apps/web/e2e')).filter((n) => n.endsWith('.e2e.mjs')).map((n) => `apps/web/e2e/${n}`).filter(want)) {
    const one = (id) => ({
      id, layer: 'existing', agent: 'browser', step: 7, cmd: process.execPath, args: ['--test', `--test-reporter=${NODE}`, '--test-reporter-destination=stdout', join(ROOT, f)], cwd: join(ROOT, 'apps/web'),
      env: env('browser', { E2E_PLAYWRIGHT: PLAYWRIGHT, E2E_BROWSER: browser.path, E2E_BROWSER_ARGS: JSON.stringify(chromeArgs(ports)), E2E_WEB_SERVER: source.web, E2E_API_DIR: source.api, ...(headed ? { E2E_HEADED: '1' } : {}), ...(browser.kind === 'Google Chrome' ? { E2E_NO_EXTENSION: 'Google Chrome does not load an extension from a folder' } : {}) }),
      mb: 1100, cpus: 1.5, order: 2, ms: expected(f, 30_000), modules: () => modulesOfTest(f), timeoutMs: 900_000,
    });
    jobs.push({ ...one(`browser ${basename(f, '.e2e.mjs')}`), retry: () => one(`browser ${basename(f, '.e2e.mjs')} (again)`) });
  }
  return jobs;
}
export const PLAYWRIGHT = createRequire(join(QA, 'package.json')).resolve('@playwright/test');
function apiSrcSpecs(dir = join(ROOT, 'apps/api/src')) {
  return readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && e.name.endsWith('.spec.ts')).map((e) => join(e.parentPath, e.name).slice(ROOT.length + 1)).sort();
}

/** Which program part looks after which folder of qa/tests. */
export const FOLDERS = {
  pages: { agent: 'browser', step: 7 }, journeys: { agent: 'browser', step: 7 }, api: { agent: 'api', step: 8 }, rules: { agent: 'rules', step: 8 }, scenarios: { agent: 'rules', step: 8 },
  integrations: { agent: 'connections', step: 9 }, security: { agent: 'security', step: 9 }, regression: { agent: 'regression', step: 9 }, last: { agent: 'connections', step: 9 }, speed: { agent: 'browser', step: 7 }, real: { agent: 'connections', step: 9 },
};
/** Folders that change the stand-in world or the clock of the copy. They run one test at a time, in this order. */
const ALONE = ['journeys', 'integrations', 'rules', 'scenarios', 'regression'];

/** The new tests, all through Playwright Test, against the one private copy. */
export function newJobs({ settings, copy, dir, logs, browser, folders, grep, workers = 2, headed = false, video = false, mapFile, control, root = QA, times = 1 }) {
  const { ports } = settings;
  const runFile = join(dir, 'run.json');
  writeFileSync(runFile, JSON.stringify({ web: copy.WEB, api: copy.API, world: copy.WORLD, mongo: `mongodb://127.0.0.1:${ports.mongo}/${copy.DB}`, redis: `redis://127.0.0.1:${ports.redis}`, storage: copy.storage, logs, dir, map: mapFile, browser: browser?.path ?? null, chromeArgs: chromeArgs(ports), headed, video, limits: settings.limits, retries: settings.retries, control, real: settings.realChecks, ports }, null, 1), { mode: 0o600 });
  const job = (id, names, n, order) => ({
    id, layer: 'new', agent: FOLDERS[names[0]].agent, step: FOLDERS[names[0]].step, cmd: process.execPath,
    args: [...smallNode(500), PLAYWRIGHT.replace(/index\.js$/, 'cli.js'), 'test', '-c', join(root, 'playwright.config.mjs'), `--reporter=${PLAY}`, `--workers=${n}`, ...names.map((x) => `--project=${x}`), ...(grep ? ['--grep', grep] : []), ...(times > 1 ? [`--repeat-each=${times}`] : []), '--pass-with-no-tests'],
    cwd: root, env: { ...bareEnv(), QA_RUN_FILE: runFile, QA_ROOT: ROOT, QA_PART: 'new-tests', QA_TEST_ROOT: root, NODE_PATH: join(QA, 'node_modules') }, group: 'copy', mb: 700, cpus: n > 1 ? 2 : 1.5, order, modules: (m) => (m.tags ?? []).map((t) => t.slice(1)).filter((t) => MODULE_KEYS.includes(t)), timeoutMs: 2_400_000,
  });
  const has = (n) => folders.includes(n);
  const jobs = [];
  // One job per folder, so that the screen and the report say what is worked on.
  for (const n of ALONE.filter(has)) jobs.push(job(`new ${n}`, [n], 1, 1));
  for (const n of ['pages', 'api', 'security'].filter(has)) jobs.push(job(`new ${n}`, [n], workers, 1.5));
  for (const n of ['speed', 'real', 'last'].filter(has)) jobs.push({ ...job(`new ${n}`, [n], 1, 9), alone: true });
  return jobs;
}
export const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
