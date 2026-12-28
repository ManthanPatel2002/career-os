/** Trap 1: the real keys in .env. Proved with the real program files of the server and a .env full of marks. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ROOT } from '../src/paths.mjs';
import { settings } from '../src/settings.mjs';
import { configNames, copyEnv, testEnv, webEnv } from '../src/stack/env.mjs';

const { ports } = settings();
const MARK = 'REAL-VALUE-MARK';
let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'qa-env-'));
  // The server looks for .env in the folder it stands in and in the project folder. Both hold marks here.
  mkdirSync(join(dir, 'apps/api/dist'), { recursive: true });
  cpSync(join(ROOT, 'apps/api/dist/config.js'), join(dir, 'apps/api/dist/config.js'));
  execFileSync('ln', ['-s', join(ROOT, 'apps/api/node_modules'), join(dir, 'apps/api/node_modules')]);
  const text = configNames().filter((n) => !n.hasDefault).map(({ name }) => `${name}=${/PORT/.test(name) ? 4000 : /URI|URL/.test(name) ? `http://${MARK}.example.com` : /^(ENABLE|ALLOW|RUN)/.test(name) ? 'true' : `${MARK}-${name}-0123456789abcdef`}`).join('\n');
  for (const f of ['.env', 'apps/api/.env']) writeFileSync(join(dir, f), text);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const read = (env, cwd) => execFileSync(process.execPath, ['-e', 'const { config } = require("./dist/config.js"); process.stdout.write(JSON.stringify(config()))'], { cwd, env, encoding: 'utf8' });

test('the .env of this test would really be read without the protection', () => {
  const out = execFileSync(process.execPath, ['-e', 'const { config } = require("./dist/config.js"); try { process.stdout.write(JSON.stringify(config())) } catch (e) { process.stdout.write(e.message) } ; process.stdout.write(process.env.ADZUNA_APP_KEY ?? "")'], { cwd: join(dir, 'apps/api'), env: { PATH: process.env.PATH }, encoding: 'utf8' });
  assert.ok(out.includes(MARK), 'the server reads .env by itself');
});
test('the server and the worker of the private copy never see a value of .env', () => {
  for (const part of ['server', 'worker']) assert.ok(!read(copyEnv({ ports, db: 'careerways_qa_app', storage: join(dir, 's'), logs: dir, names: [], part }), join(dir, 'apps/api')).includes(MARK));
});
test('the existing tests never see a value of .env, also when the guard is not loaded', () => {
  const env = testEnv({ ports, logs: dir, suite: 'api' });
  assert.ok(!read(env, join(dir, 'apps/api')).includes(MARK));
  const { NODE_OPTIONS: _n, ...bare } = env;
  const out = read(bare, join(dir, 'apps/api'));
  for (const { name, hasDefault } of configNames()) if (!hasDefault && !name.startsWith('BACKUP_')) assert.ok(!out.includes(`${MARK}-${name}-`), name);
});
test('nothing of your surroundings reaches the copy: no key, no address of a proxy, no database', () => {
  const before = { ...process.env };
  try {
    Object.assign(process.env, { MONGODB_URI: `mongodb://${MARK}/careeros`, ADZUNA_APP_KEY: MARK, HTTPS_PROXY: MARK, OPENAI_API_KEY: MARK, NODE_OPTIONS: '' });
    for (const env of [copyEnv({ ports, db: 'careerways_qa_app', storage: dir, logs: dir, names: [], part: 'server' }), webEnv({ ports, logs: dir }), testEnv({ ports, logs: dir, suite: 'x' })]) assert.ok(!JSON.stringify(env).includes(MARK));
  } finally { for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k]; Object.assign(process.env, before); }
});
test('trap 2 and 3: the existing tests always get the database and the queue of the QA copy', () => {
  const env = testEnv({ ports, logs: dir, suite: 'api' });
  assert.equal(new URL(env.E2E_MONGODB_URI).port, String(ports.mongo));
  assert.equal(new URL(env.E2E_REDIS_URL).port, String(ports.redis));
});
test('a new name in the settings of the server is found by itself', () => {
  const names = configNames().map((n) => n.name);
  assert.ok(names.length > 25);
  for (const n of ['CAREEROS_MASTER_KEY', 'MONGODB_URI', 'GOOGLE_CLIENT_SECRET', 'ADZUNA_APP_KEY']) assert.ok(names.includes(n), n);
});

test('server and worker of the copy can read what the other one locked, also after a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-key-'));
  const key = (part) => copyEnv({ ports, db: 'careerways_qa_app', storage: dir, logs: dir, names: [], part }).CAREEROS_MASTER_KEY;
  assert.equal(key('server'), key('worker'));
  assert.equal(key('server'), key('server'));
  assert.match(key('server'), /^qa-made-up-/);
});
