/** The private copy: own database, own queue, own server, worker and website, on own ports, without internet. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MongoClient } from 'mongodb';
import { LOCAL, QA, inLocal } from '../paths.mjs';
import { WORLD_NAMES } from '../world/server.mjs';
import { memory, portFree } from './computer.mjs';
import { bareEnv, copyEnv, webEnv } from './env.mjs';
import { DB_PREFIX, FORBIDDEN_PORTS, LockError, lockDatabase, lockPorts, lockRedis } from './locks.mjs';
import { onEnd, run, start, stop } from './processes.mjs';

export const COMPOSE_PROJECT = 'careerways-qa';
const STATE = () => join(LOCAL, 'copy.json');
export const DB = `${DB_PREFIX}app`;
export const mongoUri = (ports, db = DB) => `mongodb://127.0.0.1:${ports.mongo}/${db}`;
/** With little memory, Node keeps its working areas small. Measured on 2026-12-28: the server needs a third less. */
export const smallNode = (heapMb) => (memory().freeMb < SMALL_BELOW_MB ? ['--max-semi-space-size=2', '--optimize-for-size', `--max-old-space-size=${heapMb}`] : []);
const SMALL_BELOW_MB = 6000;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const get = async (url, ms = 3000) => { try { const r = await fetch(url, { signal: AbortSignal.timeout(ms), redirect: 'manual' }); return { status: r.status, body: r }; } catch { return null; } };

/** Is your own app up? One harmless question to each, nothing else. */
export async function yourAppIsUp(yourApp) {
  const [web, api] = await Promise.all([get(yourApp.web), get(yourApp.api)]);
  return { web: !!web && web.status < 500, api: api?.status === 200 };
}

/** Few megabytes free: small limits, and the tests run one after another. Much free: more, because many test databases are open at once. */
export const databaseMemory = (m, freeMb) => (freeMb >= m.parallelFromMb ? { ...m, mongoLimitMb: Math.max(m.mongoLimitMb, 2000), mongoCacheMb: Math.max(m.mongoCacheMb, 512) } : m);
/** Null while database and queue run, else why not. A paused one still runs: some tests pause it on purpose. */
export async function servicesLost() {
  const r = await run('docker', ['ps', '-a', '--filter', `label=com.docker.compose.project=${COMPOSE_PROJECT}`, '--format', '{{.ID}}'], { timeout: 10_000 });
  const ids = r.out.trim().split('\n').filter(Boolean);
  if (r.code || !ids.length) return r.code ? null : 'The QA database is gone.';
  const s = await run('docker', ['inspect', '--format', '{{.Name}} {{.State.Running}} {{.State.OOMKilled}} {{.State.ExitCode}}', ...ids], { timeout: 10_000 });
  for (const l of s.out.trim().split('\n')) { const [name, runs, oom, code] = l.split(' '); if (runs === 'false') return `The QA ${/mongo/.test(name) ? 'database' : 'queue'} ended ${oom === 'true' ? 'because its memory was not enough' : `with code ${code}`}. The tests after that say nothing about the app.`; }
  return null;
}
const compose = (ports, memoryLimits, ...args) => run('docker', ['compose', '-p', COMPOSE_PROJECT, '-f', join(QA, 'docker/compose.yml'), ...args], {
  timeout: 300_000, cwd: join(QA, 'docker'),
  // Nothing of your surroundings: COMPOSE_PROJECT_NAME or COMPOSE_FILE there must not lead to another project.
  env: { PATH: process.env.PATH, HOME: process.env.HOME, ...(process.env.DOCKER_HOST ? { DOCKER_HOST: process.env.DOCKER_HOST } : {}), ...(process.env.DOCKER_CONFIG ? { DOCKER_CONFIG: process.env.DOCKER_CONFIG } : {}), QA_MONGO_PORT: String(ports.mongo), QA_REDIS_PORT: String(ports.redis), QA_MONGO_CACHE_GB: String(Math.max(0.25, memoryLimits.mongoCacheMb / 1024)), QA_MONGO_LIMIT: `${memoryLimits.mongoLimitMb}m` },
});

/** Database and queue. Started when they are not there yet; the ones of an earlier QA run are used again. */
export async function startServices({ settings, log }) {
  const { ports } = settings;
  lockPorts(ports);
  lockDatabase(mongoUri(ports), ports);
  lockRedis(`redis://127.0.0.1:${ports.redis}`, ports);
  const ours = await run('docker', ['ps', '-q', '--filter', `label=com.docker.compose.project=${COMPOSE_PROJECT}`]);
  const had = ours.code === 0 && ours.out.trim().split('\n').filter(Boolean).length >= 2;
  if (!had) {
    for (const p of [ports.mongo, ports.redis]) if (!(await portFree(p))) throw new LockError('ports', `Port ${p} is used by another program. Choose another port in qa/config/settings.local.json.`);
    log?.('starting the QA database and queue');
    onEnd(() => compose(ports, settings.memory, 'down', '-v', '--timeout', '3'));
    const r = await compose(ports, databaseMemory(settings.memory, memory().freeMb), 'up', '-d', '--quiet-pull');
    if (r.code) throw new Error(`The QA database did not start: ${r.err.trim().split('\n').slice(-3).join(' ')}`);
  }
  const client = new MongoClient(mongoUri(ports), { serverSelectionTimeoutMS: 2000 });
  const end = Date.now() + 60_000;
  for (;;) {
    try { await client.db().command({ ping: 1 }); break; } catch (e) { if (Date.now() > end) throw new Error(`The QA database does not answer: ${e.message}`); await new Promise((r) => setTimeout(r, 400)); }
  }
  onEnd(() => client.close());
  return { client, reused: had, stop: () => compose(ports, settings.memory, 'down', '-v', '--timeout', '3') };
}

/** Empties the QA databases. The locks are asked again right before, for each name. */
export async function emptyDatabases({ client, ports, tests = false }) {
  const { databases } = await client.db('admin').command({ listDatabases: 1, nameOnly: true });
  for (const { name } of databases) {
    if (['admin', 'config', 'local'].includes(name)) continue;
    try { lockDatabase(mongoUri(ports, name), ports, { tests }); } catch { continue; }
    await client.db(name).dropDatabase();
  }
}

const waitFor = async (url, entry, what, ms = 90_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (entry.exited) throw new Error(`The ${what} of the QA copy stopped right after its start:\n${entry.tail.slice(-1200)}`);
    const r = await get(url, 4000);
    if (r && r.status < 500) return r;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`The ${what} of the QA copy did not answer within ${ms / 1000} seconds:\n${entry.tail.slice(-1200)}`);
};

const readState = () => { try { return JSON.parse(readFileSync(STATE(), 'utf8')); } catch { return null; } };

/** A copy that an earlier run left open (--keep), if it is healthy and tests the same version. */
export async function runningCopy(/** @type {any} */ { settings, source, fault }) {
  const s = readState();
  if (!s || s.version !== source.version || s.web !== source.web || (s.fault ?? null) !== (fault ?? null) || !s.pids.every(alive)) return null;
  const [api, web, world] = await Promise.all([get(`http://127.0.0.1:${settings.ports.api}/api/v1/health`), get(`http://127.0.0.1:${settings.ports.web}/login`), get(`http://127.0.0.1:${settings.ports.world}/__world`)]);
  return api?.status === 200 && web?.status === 200 && world?.status === 200 ? s : null;
}

/** Ends a copy that was left open. Only programs whose number we wrote down and that still look like ours. */
export async function stopLeftover({ settings }) {
  const s = readState();
  if (!s) return false;
  for (const pid of s.pids) {
    if (!alive(pid)) continue;
    const env = (() => { try { return readFileSync(`/proc/${pid}/environ`, 'utf8'); } catch { return ''; } })();
    if (!env.includes('QA_PART=') && !env.includes(`QA_COPY=${s.id}`)) continue;
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
  }
  await compose(settings.ports, settings.memory, 'down', '-v', '--timeout', '3');
  rmSync(STATE(), { force: true });
  return true;
}

export async function startCopy({ settings, source, services, logs, fault = null, log }) {
  const { ports } = settings;
  lockPorts(ports);
  for (const p of [ports.web, ports.api, ports.world, ports.world + 1]) if (!(await portFree(p))) throw new LockError('ports', `Port ${p} is used by another program. Close it, or choose another port in qa/config/settings.local.json.`);
  mkdirSync(join(logs, 'requests'), { recursive: true });
  const storage = join(inLocal('storage'), 'copy');
  rmSync(storage, { recursive: true, force: true });
  mkdirSync(storage, { recursive: true });
  onEnd(() => rmSync(storage, { recursive: true, force: true }));
  lockDatabase(mongoUri(ports), ports);
  await services.client.db(DB).dropDatabase();
  await services.client.db(DB).setProfilingLevel('slow_only').catch(() => {});
  await services.client.db(DB).command({ profile: 1, slowms: settings.limits.slowDatabaseMs });
  const world = start('world', process.execPath, [join(QA, 'src/world/run.mjs'), String(ports.world)], { cwd: QA, env: { ...bareEnv(), QA_PART: 'world' }, log: join(logs, 'world.log') });
  await waitFor(`http://127.0.0.1:${ports.world}/__world`, world, 'stand-in world');
  const separate = memory().freeMb >= settings.memory.separateWorkerFromMb;
  const env = (part, more = {}) => copyEnv({ ports, db: DB, storage, logs, names: WORLD_NAMES, part, fault, more });
  const small = { server: smallNode(450), worker: smallNode(350), website: smallNode(250) };
  const part = (name, args, o) => start(name, process.execPath, [...small[name], ...args], { ...o, log: join(logs, `${name}.log`) });
  const startServer = () => part('server', ['dist/main.js'], { cwd: source.api, env: env('server', { RUN_WORKER_IN_API: separate ? 'false' : 'true' }) });
  let server = startServer();
  await waitFor(`http://127.0.0.1:${ports.api}/api/v1/health`, server, 'server');
  let worker = separate ? part('worker', ['dist/worker.js'], { cwd: source.api, env: env('worker') }) : null;
  let web = part('website', [source.web], { cwd: join(source.web, '..'), env: webEnv({ ports, logs, fault }) });
  await waitFor(`http://127.0.0.1:${ports.web}/login`, web, 'website');
  const copy = {
    ports, DB, storage, logs, separate, WEB: `http://localhost:${ports.web}`, API: `http://127.0.0.1:${ports.api}`, WORLD: `http://127.0.0.1:${ports.world}`,
    parts: () => ({ server, worker, website: web, world }),
    crashes: [], quiet: false,
    /** Null while every part runs. One that the system ended for lack of memory ends the run. One that fell over by itself is started again and becomes a finding. */
    async lost() {
      if (copy.quiet || copy.closed) return null;
      for (const [name, e] of Object.entries(copy.parts())) {
        if (!e?.exited || e.told) continue;
        e.told = true;
        if (e.exited.signal === 'SIGKILL') return `The ${name} of the private copy was ended by the system, most likely because memory ran out. Close some programs and try again.`;
        copy.crashes.push({ name, ...e.exited, tail: e.tail.slice(-600) });
        if (copy.crashes.length > 5) return `The ${name} of the private copy stopped by itself again and again.`;
        if (name === 'server') { server = startServer(); await waitFor(`http://127.0.0.1:${ports.api}/api/v1/health`, server, 'server').catch(() => {}); }
        if (name === 'worker') worker = part('worker', ['dist/worker.js'], { cwd: source.api, env: env('worker') });
        if (name === 'website') { web = part('website', [source.web], { cwd: join(source.web, '..'), env: webEnv({ ports, logs, fault }) }); await waitFor(`http://127.0.0.1:${ports.web}/login`, web, 'website').catch(() => {}); }
        if (name === 'world') return 'The stand-ins for outside services stopped by themselves.';
        save();
      }
      return null;
    },
    /** Switches the server off and on again, as when the computer was off. */
    async restart(/** @type {any} */ { offMs = 0, between } = {}) {
      copy.quiet = true;
      await stop(server);
      if (worker) await stop(worker);
      if (between) await between();
      if (offMs) await new Promise((r) => setTimeout(r, offMs));
      server = startServer();
      await waitFor(`http://127.0.0.1:${ports.api}/api/v1/health`, server, 'server');
      if (separate) worker = part('worker', ['dist/worker.js'], { cwd: source.api, env: env('worker') });
      save(); copy.quiet = false;
    },
    /** Memory of each part in MB, read from the system. */
    memory() {
      const rss = (e) => { try { return Math.round(Number(readFileSync(`/proc/${e.p.pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]) / 1024); } catch { return null; } };
      return { server: rss(server), worker: worker ? rss(worker) : null, website: rss(web) };
    },
    /** Only the server and the worker, for tests of "the app was off". */
    async off() { copy.quiet = true; await stop(server); if (worker) await stop(worker); },
    async on() { server = startServer(); await waitFor(`http://127.0.0.1:${ports.api}/api/v1/health`, server, 'server'); if (separate) worker = part('worker', ['dist/worker.js'], { cwd: source.api, env: env('worker') }); save(); copy.quiet = false; },
    closed: false,
    async stop() { copy.closed = true; await Promise.all([web, server, worker, world].filter(Boolean).map((e) => stop(e))); rmSync(STATE(), { force: true }); },
    keep() { for (const e of [server, worker, web, world]) if (e) e.keep = true; },
  };
  const save = () => writeFileSync(STATE(), JSON.stringify({ version: source.version, web: source.web, fault, pids: [server, worker, web, world].filter(Boolean).map((e) => e.p.pid), at: new Date().toISOString() }), { mode: 0o600 });
  save();
  onEnd(() => { rmSync(STATE(), { force: true }); });
  return copy;
}

/** For the report: what the guard refused. */
export function guardLog(logs, name = 'internet-guard.jsonl') {
  const f = join(logs, name);
  return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
export { FORBIDDEN_PORTS };
