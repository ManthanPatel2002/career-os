/** One QA run: makes the folder of the report, gives the agents their tools and lets the Orchestrator work. */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { QA, REPORTS, ROOT, inLocal } from '../paths.mjs';
import { runAgent } from '../agents/agent.mjs';
import { orchestrator } from '../agents/orchestrator.mjs';
import { mapFile, projectMap } from '../map/build.mjs';
import { modulesOfTest } from '../map/modules.mjs';
import { loadBugs, record, saveBugs } from '../report/bugs.mjs';
import { compare, history, remember, unreliable } from '../report/compare.mjs';
import { coverage, featureKeys } from '../report/coverage.mjs';
import { countRequests, readRequests } from '../report/requests.mjs';
import { publish, writeReport } from '../report/write.mjs';
import { runJobs } from '../run/jobs.mjs';
import { grepFor, planOf, wantExisting } from '../run/plan.mjs';
import { existingJobs, newJobs } from '../run/suites.mjs';
import { lookAtComputer, memory } from '../stack/computer.mjs';
import { emptyDatabases, guardLog, servicesLost, startCopy, startServices, stopLeftover, yourAppIsUp } from '../stack/copy.mjs';
import { onEnd, run } from '../stack/processes.mjs';
import { startControl, startDoor } from '../stack/side.mjs';
import { buildServer, prepareSource } from '../stack/source.mjs';

const stamp = (d) => d.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '');
const rules = () => { const f = join(QA, 'scenarios/rules.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []; };
const questions = () => { const f = join(QA, 'scenarios/questions.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []; };

export async function qaRun({ profile, options, settings, screen, signal, testRoot = QA }) {
  const now = new Date(); const id = stamp(now);
  const dir = join(REPORTS, id); const logs = join(dir, 'api-logs');
  mkdirSync(logs, { recursive: true, mode: 0o700 });
  const log = (t) => { try { appendFileSync(join(dir, 'execution-log.txt'), `${new Date().toISOString().slice(11, 19)} ${t}\n`); } catch { /* the report was removed */ } };
  log(`careerways qa, ${profile}, ${JSON.stringify(options)}`);
  let yours = { web: false, api: false }; /** @type {any} */ let copy = null; let services = null; let plan = null; let door = null; let control = null; let map = null; let computer = null;

  const chosen = new Map();
  const buildIfNew = async (step) => {
    if (options.fault || process.env.QA_NO_BUILD) return;
    await buildServer({ log: (t) => { screen.note(step, t); log(t); }, room: () => { const { freeMb } = memory(); if (freeMb < settings.memory.neededMb) throw new Error(`The server must be built first, and only ${freeMb} MB memory is free. ${settings.memory.neededMb} MB are needed. Close some programs and try again.`); } });
  };
  /** @type {number[][]} */ const outages = []; // times in which a test had switched the database off
  const tools = {
    // The map is read out of the built server, so what is new is built before.
    'map.build': async () => { await buildIfNew(1); return (map = await projectMap()); },
    'git.changes': async () => {
      const last = history().runs.filter((r) => r.commit && !r.stopped).at(-1)?.commit;
      const names = async (...a) => (await run('git', a, { cwd: ROOT })).out.split('\n').filter(Boolean);
      const open = (await names('status', '--porcelain')).map((l) => l.slice(3));
      return { since: last ?? null, files: [...new Set([...(last ? await names('diff', '--name-only', last, 'HEAD') : []), ...open])] };
    },
    'plan.make': async (changedModules) => { plan = planOf({ profile, options, changedModules }); const news = plan.folders ?? ['pages', 'journeys', 'api', 'rules', 'scenarios', 'integrations', 'security', 'regression', 'last']; plan.folders = news; plan.needsCopy = !options.only || options.only === 'new'; log(`plan: ${plan.name}, areas ${plan.scope?.join(', ') ?? 'all'}, folders ${news.join(', ')}`); return plan; },
    'computer.look': async () => { [computer, yours] = await Promise.all([lookAtComputer({ settings }), yourAppIsUp(settings.yourApp)]); return computer; },
    'source.prepare': async () => { await buildIfNew(2); return prepareSource({ settings, log }); },
    'services.start': async () => { await stopLeftoverIfOther(); services = await startServices({ settings, log }); return services; },
    'copy.start': async ({ source }) => {
      door = await startDoor({ port: settings.ports.world + 3, logs });
      copy = await startCopy({ settings, source, services, logs, fault: options.fault ?? null, log });
      control = await startControl({ port: settings.ports.world + 2, actions: {
        restart: () => copy.restart(), 'server-off': () => copy.off(), 'server-on': () => copy.on(),
        'database-off': async () => { outages.push([Date.now(), Infinity]); await run('docker', ['pause', 'careerways-qa-mongo-1']); }, 'database-on': async () => { await run('docker', ['unpause', 'careerways-qa-mongo-1']); outages.at(-1)[1] = Date.now() + 60_000; },
        'queue-off': async () => { await run('docker', ['pause', 'careerways-qa-redis-1']); }, 'queue-on': async () => { await run('docker', ['unpause', 'careerways-qa-redis-1']); },
        memory: async () => copy.memory(),
      } });
      return copy;
    },
    'copy.check': async ({ copy: c, services: s }) => {
      const ask = async (u) => { const t = Date.now(); try { const r = await fetch(u, { signal: AbortSignal.timeout(5000), redirect: 'manual' }); return { ok: r.status < 400, text: `answers in ${Date.now() - t} ms` }; } catch (e) { return { ok: false, text: e.message }; } };
      const info = await s.client.db('admin').command({ buildInfo: 1 }).catch(() => null);
      const [web, api] = c ? await Promise.all([ask(`${c.WEB}/login`), ask(`${c.API}/api/v1/health`)]) : [{ ok: false }, { ok: false }];
      return { website: web.ok, websiteText: `${c?.WEB} ${web.text}`, server: api.ok, serverText: `${c?.API} ${api.text}`, database: !!info, databaseText: info ? `own MongoDB ${info.version} on port ${settings.ports.mongo}` : 'does not answer' };
    },
    'copy.stop': async () => { await copy?.stop(); },
    'chrome.check': async ({ copy: c, browser }) => {
      const { chromium } = await import('@playwright/test');
      const b = await chromium.launch({ executablePath: browser.path, args: [`--proxy-server=http://127.0.0.1:${settings.ports.world + 3}`], headless: !options.headed });
      try { const p = await b.newPage(); await p.goto(`${c.WEB}/login`); await p.getByRole('heading').first().waitFor(); return { text: browser.version }; } finally { await b.close(); }
    },
    'tests.choose': async (w) => w,
    'tests.jobs': async ({ wishes, copy: c, source, chrome }) => {
      const want = wantExisting(plan, modulesOfTest);
      const jobs = [];
      const folders = [...new Set(wishes.flatMap((w) => w.folders))].filter((f) => plan.folders.includes(f) || (options.full && ['speed', 'real'].includes(f)));
      if (c && options.only !== 'existing') {
        for (const f of folders) {
          if (!chrome && ['pages', 'journeys', 'speed'].includes(f)) continue;
          jobs.push(...newJobs({ settings, copy: c, dir, logs, browser: computer.browser, folders: [f], grep: process.env.QA_GREP ?? grepFor(plan, f), headed: !!options.headed, workers: computer.memory.freeMb >= settings.memory.parallelFromMb ? 2 : 1, mapFile: mapFile(), control: { url: control.url, token: control.token }, video: hasVideo(), root: testRoot }));
        }
      }
      if (services && source && plan.existing && options.only !== 'new') {
        const e = existingJobs({ settings, source, logs, browser: computer.browser, want, parts: computer.memory.freeMb >= settings.memory.parallelFromMb ? 3 : 1, headed: !!options.headed });
        jobs.push(...e);
      }
      return jobs;
    },
    'tests.run': async (jobs) => {
      const little = memory().freeMb < settings.memory.parallelFromMb;
      const go = (list) => runJobs(list, { logs: dir, screen, settings, signal, watch: services ? async () => (await servicesLost()) ?? (copy ? await copy.lost() : null) : undefined, onResult: (r) => { if (r.status === 'failed') log(`failed: ${r.suite}: ${r.title}`); } });
      if (!little) return go(jobs);
      // Little memory: first the tests of the copy, then the copy is closed, then the existing tests, which start their own.
      const a = await go(jobs.filter((j) => j.layer === 'new'));
      if (jobs.some((j) => j.layer === 'existing') && copy) { chosen.set('memory', copy.memory()); await copy.stop(); }
      const b = signal.aborted || a.lost ? { results: [], broken: [], ran: [] } : await go(jobs.filter((j) => j.layer === 'existing'));
      return { results: [...a.results, ...b.results], broken: [...a.broken, ...b.broken], ran: [...a.ran, ...b.ran], parallel: 1, lost: a.lost ?? b.lost };
    },
    'results.read': async () => null,
    'rules.read': async () => rules(),
    'requests.read': async () => countRequests(map.routes, readRequests(join(logs, 'requests')), outages),
    'guard.read': async () => ({ copy: guardLog(logs), tests: guardLog(logs, 'internet-guard-tests.jsonl'), chrome: door?.seen ?? [], errors: guardLog(logs, 'process-errors.jsonl') }),
    'facts.read': async ({ copy: c, results }) => {
      const findings = [];
      if (c && !signal.aborted) for (const e of new Map(c.crashes.map((x) => [x.name, x])).values()) findings.push({ kind: 'confirmed_bug', severity: 'CRITICAL', module: null, title: `The ${e.name} of the private copy stopped by itself`, expected: `The ${e.name} keeps running.`, actual: `It ended with ${e.signal ?? `code ${e.code}`}, ${c.crashes.filter((x) => x.name === e.name).length} time(s). Last words: ${e.tail.slice(-400)}`, steps: [`See api-logs/${e.name}.log.`], suspected_files: [], fingerprint: `ended:${e.name}` });
      const slow = services && c ? await services.client.db(c.DB).collection('system.profile').find({ ns: { $not: /system\./ }, millis: { $gte: settings.limits.slowDatabaseMs } }).toArray().catch(() => []) : [];
      const by = Map.groupBy(slow, (q) => q.ns.split('.').slice(1).join('.'));
      return { findings, slowQueries: [...by].map(([collection, l]) => ({ collection, times: l.length, ms: Math.max(...l.map((q) => q.millis)) })), speed: results.flatMap((r) => r.notes?.speed ?? []) };
    },
    'coverage.count': async (o) => coverage({ ...o, before: history().features, run: id, scope: plan.scope }),
    'history.compare': async () => { const h = history(); return { compared: compare(h, { profile: kindOfRun(), scope: plan?.scope?.join(',') ?? null, results: last.results ?? [] }), unreliable: unreliable(h) }; },
    'history.keep': async ({ data }) => remember(history(), { id, at: data.at, profile: kindOfRun(), scope: data.scope?.join(',') ?? null, commit: data.commit, version: data.source?.version ?? null, results: data.results, ms: data.ms, stopped: data.stopped, features: data.coverage ? featureKeys(data.coverage) : {} }),
    'bugs.record': async (findings) => {
      // A copy with a built-in fault must not fill your own bug list.
      const list = loadBugs();
      // A run that was stopped or lost its database is no judge: what failed there may only have been cut off.
      if (signal.aborted || last.lost) return { findings, fresh: [], back: [], gone: [], still: [] };
      const results = last.results ?? [];
      // A suspicion from the list of requests has no test of its own. Only a run of everything that called the route with success can clear it.
      const calls = ['complete', 'full'].includes(kindOfRun()) && !plan.scope && !last.broken?.length ? countRequests(map.routes, readRequests(join(logs, 'requests')), outages) : null;
      const cleared = (b) => (b.kind === 'suspected_bug' && b.endpoint && calls?.list.find((s) => s.key === b.endpoint)?.ok ? 'passed' : null);
      const ran = (b) => { if (!b.test) return cleared(b); const t = results.find((r) => r.file === b.test.file && r.title === b.test.title); return t ? (t.status === 'flaky' ? null : t.status) : null; };
      const inCode = new Map(); for (const b of Object.values(list.bugs)) if (b.fix?.commit) inCode.set(b.bug_id, (await run('git', ['merge-base', '--is-ancestor', b.fix.commit, 'HEAD'], { cwd: ROOT })).code === 0);
      const r = record(list, findings, { run: id, ran, commit: computer?.commit, merged: (b) => inCode.get(b.bug_id) ?? true });
      saveBugs(list);
      return r;
    },
    'ai.ideas': async (findings) => (await import('../agents/ideas.mjs')).ideas({ findings, settings, map, log }),
    'report.write': async (data) => { writeReport(dir, data); publish(dir, settings.keepReports); return dir; },
  };
  /** Two runs are compared only when both ran the same parts. */
  const kindOfRun = () => `${plan?.profile ?? profile}${options.only ? ` (only ${options.only})` : ''}`;
  const last = {};
  const runTests = tools['tests.run'];
  tools['tests.run'] = async (jobs) => { const r = await runTests(jobs); last.results = r.results; last.lost = r.lost; last.broken = r.broken; return r; };

  async function stopLeftoverIfOther() { if (existsSync(inLocal('copy.json'))) { log('closing the copy that an earlier run left open'); await stopLeftover({ settings }); } }
  onEnd(async () => { if (services && !options.keep) { await emptyDatabases({ client: services.client, ports: settings.ports, tests: true }).catch(() => {}); } });
  const ctx = { id, at: now.toISOString(), dir, logs, options: { ...options, full: profile === 'full' }, profile, settings, screen, signal, log, tools, questions: questions(), yours: () => yours };
  const data = await runAgent(orchestrator, ctx, {});
  if (options.keep && copy && !signal.aborted) /** @type {any} */ (copy).keep();
  return { ...data, dir };
}

/** Playwright records video only with its own small helper program. Without it there are pictures and traces. */
export function hasVideo() {
  const places = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), '.cache/ms-playwright'), '/opt/pw-browsers'].filter(Boolean);
  return places.some((p) => { try { return readdirSync(p).some((n) => n.startsWith('ffmpeg-')); } catch { return false; } });
}
