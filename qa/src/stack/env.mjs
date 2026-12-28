/** The surroundings of the private copy and of the existing tests: made-up keys, own addresses, nothing taken over from yours. */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../paths.mjs';
import { FAKE, lockEnv } from './locks.mjs';

/** All names the server knows, with the ones that have a default. Read from its own rule, so a new name cannot be forgotten. */
export function configNames(root = ROOT) {
  const text = readFileSync(join(root, 'apps/api/src/config.ts'), 'utf8');
  const start = text.indexOf('const schema = z.object({');
  const body = text.slice(start, text.indexOf('\n});', start));
  const parts = body.split(/\n {2}(?=[A-Z][A-Z0-9_]*:)/).slice(1);
  return parts.map((p) => ({ name: p.slice(0, p.indexOf(':')), hasDefault: /\.default\(/.test(p) }));
}

/** From your surroundings only what a program needs to run at all. No keys, no proxy, no NODE_OPTIONS. */
const KEEP = ['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'TMPDIR', 'TMP', 'TEMP', 'SystemRoot', 'DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'LD_LIBRARY_PATH', 'PLAYWRIGHT_BROWSERS_PATH', 'DOCKER_HOST', 'NODE_PATH'];
export const bareEnv = (from = process.env) => Object.fromEntries(KEEP.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));

/** One key for the whole run: server and worker, also after a restart, must be able to read what the other one locked. */
const MASTER = `${FAKE}master-key-${randomBytes(16).toString('hex')}`;

/** Folders, not keys. An empty text would mean "the folder I stand in". */
const NOT_EMPTY = ['BACKUP_DIR', 'BACKUP_DIR_NAME'];
/** Every key of the server set to empty, and a made-up master key. A name that is set, even to nothing, is not taken from .env. */
export function emptyKeys(root = ROOT) {
  const out = {};
  for (const { name, hasDefault } of configNames(root)) if (!hasDefault && !NOT_EMPTY.includes(name)) out[name] = '';
  out.CAREEROS_MASTER_KEY = MASTER;
  return out;
}

const pre = (...files) => files.filter(Boolean).map((f) => `--require ${JSON.stringify(f)}`).join(' ');
export const GUARD = join(import.meta.dirname, 'guard.cjs');
export const RECORDER = join(import.meta.dirname, 'recorder.cjs');
export const OUTSIDE = join(import.meta.dirname, 'outside.cjs');
export const FAULTS = join(import.meta.dirname, 'faults.cjs');

/** Surroundings of the server or the worker of the private copy. */
export function copyEnv(/** @type {any} */ { ports, db, storage, logs, names, part, fault, root = ROOT, more = {} }) {
  /** @type {any} */ const env = {
    ...bareEnv(),
    ...emptyKeys(root),
    NODE_ENV: 'test',
    API_PORT: String(ports.api), API_HOST: '127.0.0.1', WEB_ORIGIN: `http://localhost:${ports.web}`,
    MONGODB_URI: `mongodb://127.0.0.1:${ports.mongo}/${db}`, REDIS_URL: `redis://127.0.0.1:${ports.redis}/0`,
    STORAGE_DIR: storage, BACKUP_DIR: join(storage, 'backups'), ALLOW_REGISTRATION: 'true', ENABLE_QUEUES: 'true', RUN_WORKER_IN_API: 'false', TZ_DEFAULT: 'Asia/Kolkata', COOKIE_SECURE: 'auto',
    GOOGLE_CLIENT_ID: `${FAKE}google-client`, GOOGLE_CLIENT_SECRET: `${FAKE}google-secret`, GOOGLE_REDIRECT_URI: `http://localhost:${ports.web}/api/v1/email/gmail/callback`, MCP_OAUTH_REDIRECT_URI: `http://localhost:${ports.web}/api/v1/mcp/oauth/callback`,
    OPENROUTER_BASE_URL: `http://127.0.0.1:${ports.world + 1}/api/v1`,
    QA_PART: part, QA_GUARD_LOG: join(logs, 'internet-guard.jsonl'), QA_WORLD: `http://127.0.0.1:${ports.world}`, QA_WORLD_NAMES: names.join(','), QA_ERROR_LOG: join(logs, 'process-errors.jsonl'),
    ...(fault ? { QA_FAULT: fault } : {}),
    ...(part === 'server' ? { QA_RECORD_DIR: join(logs, 'requests'), QA_RECORD_SUITE: 'copy' } : {}),
    ...more,
  };
  lockEnv(env, ports);
  env.NODE_OPTIONS = `${pre(GUARD, OUTSIDE, part === 'server' && RECORDER, fault && FAULTS)} --max-old-space-size=700`;
  return env;
}

/** Surroundings of the website of the copy. */
export function webEnv(/** @type {any} */ { ports, logs, fault }) {
  return {
    ...bareEnv(), NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', PORT: String(ports.web), HOSTNAME: '127.0.0.1', API_INTERNAL_URL: `http://127.0.0.1:${ports.api}`,
    QA_PART: 'website', QA_GUARD_LOG: join(logs, 'internet-guard.jsonl'), QA_ERROR_LOG: join(logs, 'process-errors.jsonl'), ...(fault ? { QA_FAULT: fault } : {}),
    NODE_OPTIONS: `${pre(GUARD, fault && FAULTS)} --max-old-space-size=400`,
  };
}

/** Surroundings of the existing tests: the QA database and queue, no real key, no internet. */
export function testEnv({ ports, logs, suite, more = {} }) {
  return {
    ...bareEnv(), ...emptyKeys(),
    E2E_MONGODB_URI: `mongodb://127.0.0.1:${ports.mongo}/careeros_e2e`, E2E_REDIS_URL: `redis://127.0.0.1:${ports.redis}`,
    QA_PART: suite, QA_GUARD_LOG: join(logs, 'internet-guard-tests.jsonl'), QA_RECORD_DIR: join(logs, 'requests'), QA_RECORD_SUITE: suite,
    NODE_OPTIONS: pre(GUARD, RECORDER),
    ...more,
  };
}
