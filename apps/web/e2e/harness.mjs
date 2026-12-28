// The stack every browser test file runs on: its own API, web server, database and upload folder,
// so files can run side by side. Queues are off and there is no AI model.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, afterEach, before } from 'node:test';

const root = resolve(import.meta.dirname, '../../..');
// Options for another place to run (the QA command sets them). Without them everything is as before.
const { chromium } = createRequire(import.meta.url)(process.env.E2E_PLAYWRIGHT ?? 'playwright');
const apiDir = process.env.E2E_API_DIR ?? join(root, 'apps/api');
const mongoose = createRequire(join(root, 'apps/api/package.json'))('mongoose');

export const { ObjectId } = mongoose.Types;

async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

/**
 * Starts the stack for this file. `name` is part of the database name, `slot` moves the ports (3100 + slot, 4100 + slot).
 * Returns live values: read them inside tests, not while the file loads.
 */
export function useStack(name, slot, { env = {} } = {}) {
  const x = { API: `http://127.0.0.1:${4100 + slot}`, WEB: `http://localhost:${3100 + slot}`, OWNER: { name: 'E2E Owner', email: 'owner@e2e.local', password: 'E2e-Passw0rd-2026' }, browser: null, page: null, db: null };
  const base = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_ui_e2e').trim();
  const DB = base.replace(/\/careeros(_ui)?_e2e(?=$|\?)/, `/careeros_ui_e2e_${name}`);
  if (!DB.includes(`careeros_ui_e2e_${name}`)) throw new Error('E2E_MONGODB_URI must end in /careeros_e2e or /careeros_ui_e2e: the tests empty their database.');
  const procs = [];
  let storage;
  const start = (cmd, args, extra, cwd) => {
    // What was set for all programs (a guard, a recorder) stays in front of what one file adds.
    const both = extra.NODE_OPTIONS && process.env.NODE_OPTIONS ? { NODE_OPTIONS: `${process.env.NODE_OPTIONS} ${extra.NODE_OPTIONS}` } : {};
    const p = spawn(cmd, args, { cwd, env: { ...process.env, ...extra, ...both }, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    p.log = () => log;
    procs.push(p);
    return p;
  };
  before(async () => {
    x.db = await mongoose.createConnection(DB).asPromise();
    await x.db.dropDatabase();
    storage = mkdtempSync(join(tmpdir(), 'careeros-ui-e2e-'));
    const run = () => start('node', ['dist/main.js'], { API_PORT: String(4100 + slot), MONGODB_URI: DB, ENABLE_QUEUES: 'false', ALLOW_REGISTRATION: 'true', STORAGE_DIR: storage, WEB_ORIGIN: x.WEB, NODE_ENV: 'test', ...env }, apiDir);
    let api = run();
    /** Switches CareerOS off, as when the computer is off, and on again. */
    x.stopApi = () => new Promise((done) => { api.once('exit', done); api.kill('SIGTERM'); });
    x.startApi = async () => { api = run(); await waitFor(`${x.API}/api/v1/health`); };
    if (process.env.E2E_WEB_SERVER) start(process.execPath, [process.env.E2E_WEB_SERVER], { PORT: String(3100 + slot), HOSTNAME: '127.0.0.1', NODE_ENV: 'production', API_INTERNAL_URL: x.API }, dirname(process.env.E2E_WEB_SERVER));
    else start(process.execPath, [join(root, 'apps/web/node_modules/next/dist/bin/next'), 'start', '-p', String(3100 + slot)], { API_INTERNAL_URL: x.API }, join(root, 'apps/web'));
    await waitFor(`${x.API}/api/v1/health`);
    await waitFor(`${x.WEB}/login`);
    x.browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER || undefined, args: process.env.E2E_BROWSER_ARGS ? JSON.parse(process.env.E2E_BROWSER_ARGS) : [], headless: process.env.E2E_HEADED !== '1' });
    x.page = await (await x.browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    x.page.setDefaultTimeout(Number(process.env.E2E_WAIT ?? 15000));
    // Every change the page asked for and every refusal, next to the screenshots.
    if (process.env.E2E_SHOTS) x.page.on('response', (r) => { const m = r.request().method(); if (r.url().includes('/api/v1/') && (m !== 'GET' || r.status() >= 400)) calls.push(`${new Date().toISOString().slice(11, 23)} ${m} ${r.status()} ${new URL(r.url()).pathname}`); });
  });
  const calls = [];
  // Screenshot after every test (useful when one fails). E2E_SHOTS=dir to keep them.
  afterEach(async (t) => {
    if (x.page && process.env.E2E_SHOTS) await x.page.screenshot({ path: join(process.env.E2E_SHOTS, `${name}-${t.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.png`) }).catch(() => {});
    if (process.env.E2E_SHOTS) writeFileSync(join(process.env.E2E_SHOTS, `${name}-${t.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.txt`), `${calls.splice(0).join('\n')}\n`);
  });
  after(async () => {
    await x.browser?.close();
    for (const p of procs) p.kill('SIGTERM');
    await x.db?.dropDatabase().catch(() => {});
    await x.db?.close();
    if (storage) rmSync(storage, { recursive: true, force: true });
  });
  return x;
}

/** The message that appears after an action. */
export const toastOf = (page, text) => page.locator('[data-sonner-toast]', { hasText: text }).first();

/** Creates an account through the page and waits for the first screen. */
export async function register(page, WEB, who, first = false) {
  await page.goto(`${WEB}/login`);
  if (!first) await page.getByRole('button', { name: 'Create another account' }).click();
  await page.getByLabel('Name').fill(who.name);
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/\/(dashboard|onboarding)/);
}

/** Calls the API with the session of the page. */
export async function call(page, WEB, method, path, data) {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'cos_csrf')?.value;
  const r = await page.request.fetch(`${WEB}/api/v1${path}`, { method, data, headers: { 'x-csrf-token': csrf ?? '' } });
  const type = r.headers()['content-type'] ?? '';
  return { status: r.status(), body: type.includes('json') ? await r.json() : await r.body() };
}
