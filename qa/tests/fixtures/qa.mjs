/**
 * What every new test gets: invented persons with an own login, the server as such a person, the database of the copy,
 * the stand-in world, and a watcher that looks for errors inside each opened page.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';
import { lockDatabase } from '../../src/stack/locks.mjs';

export const run = JSON.parse(readFileSync(process.env.QA_RUN_FILE, 'utf8'));
export const map = JSON.parse(readFileSync(run.map, 'utf8'));
export const PASSWORD = 'qa-Test-Passw0rd-1';
export { ObjectId, expect };

const RUN = process.env.QA_DEV ? Date.now().toString(36) : hash(run.dir);
let address = Math.floor(Math.random() * 60_000);
/** Each person comes from an own invented address, so the limit of 300 requests a minute counts for each one alone. */
export const nextAddress = () => { address++; return `10.${(address >> 16) & 255}.${(address >> 8) & 255}.${address & 255}`; };

/** The server as one person sees it. `at` is the website or the server itself. */
export async function connect(playwright, /** @type {any} */ { address: ip = nextAddress(), storageState, at = run.api } = {}) {
  const ctx = await playwright.request.newContext({ baseURL: at, extraHTTPHeaders: { 'x-forwarded-for': ip }, storageState });
  const me = {
    ctx, ip, csrf: '',
    async call(method, path, body, /** @type {any} */ { csrf = me.csrf, headers = {}, query, form, raw = false, maxRedirects = 0 } = {}) {
      // Files and long texts make some answers slow; 60 seconds is longer than every limit inside the app.
      const r = await ctx.fetch(`/api/v1${path}`, { method, timeout: 60_000, maxRedirects, params: query, headers: { ...(csrf ? { 'x-csrf-token': csrf } : {}), ...headers }, ...(form ? { multipart: form } : body !== undefined ? { data: body } : {}) });
      const type = r.headers()['content-type'] ?? '';
      const buf = await r.body();
      let out = buf;
      if (!raw && type.includes('json')) { const t = buf.toString(); out = t ? JSON.parse(t) : null; }
      return { status: r.status(), body: out, bytes: buf, type, headers: r.headers() };
    },
    get: (p, o) => me.call('GET', p, undefined, o), post: (p, b = {}, o) => me.call('POST', p, b, o), put: (p, b = {}, o) => me.call('PUT', p, b, o), patch: (p, b = {}, o) => me.call('PATCH', p, b, o), del: (p, b, o) => me.call('DELETE', p, b, o),
    upload: (p, name, mimeType, buffer, more = {}) => me.call('POST', p, undefined, { form: { ...more, file: { name, mimeType, buffer } } }),
    /** For calls that must work, so that a test stops right where something went wrong. */
    async ok(method, path, body, o) { const r = await me.call(method, path, body, o); if (r.status >= 400) throw new Error(`${method} ${path} should work, but answered ${r.status}: ${r.bytes.toString().slice(0, 300)}`); return r.body; },
  };
  return me;
}

export async function register(playwright, key, name = 'qa_user_001') {
  const me = await connect(playwright);
  // The run is part of the address: a copy that was left open (--keep) knows the persons of the run before.
  const email = `qa_user_001.${key}.${RUN}@example.com`.toLowerCase();
  const r = await me.post('/auth/register', { name, email, password: PASSWORD });
  if (r.status !== 201) throw new Error(`The test person ${email} could not be created: ${r.status} ${r.bytes.toString().slice(0, 200)}`);
  Object.assign(me, { email, name, password: PASSWORD, csrf: r.body.csrfToken });
  const who = await me.ok('GET', '/auth/me');
  return Object.assign(me, { id: String(who.user?.id ?? who.user?._id ?? who.id ?? who._id) });
}

/** Session of the person for a page of the website. Cookies belong to a host name, not to a port. */
export async function stateOf(me) {
  const s = await me.ctx.storageState();
  return { cookies: s.cookies.map((c) => ({ ...c, domain: 'localhost' })), origins: [] };
}

const local = (u) => { try { return ['localhost', '127.0.0.1', '[::1]', ''].includes(new URL(u).hostname) || /^(data|blob|about|chrome)/.test(u); } catch { return true; } };
/** Collects what goes wrong inside pages. Every test that opens a page fails when an error stays unexplained. */
export function watch(context) {
  const seen = { errors: [], console: [], network: [], outside: [], requests: [], pages: [] }; const allowed = [];
  const see = (page) => {
    page.on('pageerror', (e) => seen.errors.push(`${e.name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) seen.console.push(m.text().slice(0, 300)); });
    page.on('request', (r) => { if (!local(r.url())) seen.outside.push(r.url().slice(0, 200)); if (r.url().includes('/api/v1/')) seen.requests.push({ method: r.method(), path: new URL(r.url()).pathname.replace('/api/v1', '') + new URL(r.url()).search, at: Date.now() }); });
    page.on('response', (r) => { if (r.status() >= 400 && local(r.url())) seen.network.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
    page.on('requestfailed', (r) => { const why = r.failure()?.errorText ?? ''; if (!/ERR_ABORTED/.test(why) && local(r.url())) seen.network.push(`failed ${r.method()} ${new URL(r.url()).pathname} (${why})`); });
  };
  context.pages().forEach(see);
  context.on('page', see);
  return {
    ...seen,
    /** This test causes a refusal on purpose, for example 400 or "GET /x". */
    allow: (...x) => allowed.push(...x),
    problems() {
      const ok = (t) => allowed.some((a) => (a instanceof RegExp ? a.test(t) : t.includes(String(a))));
      return [...seen.errors.map((e) => `Error inside the page: ${e}`), ...seen.console.filter((c) => !ok(c)).map((c) => `Error in the page console: ${c}`), ...seen.network.filter((n) => !ok(n)).map((n) => `Failed request: ${n}`), ...seen.outside.filter((n) => !ok(n)).map((n) => `The page asks an address outside this computer: ${n}`)].filter((t) => !ok(t));
    },
  };
}

export const note = (info, key, value) => info.annotations.push({ type: `qa:${key}`, description: JSON.stringify(value) });
/** What the report says about a fault that this test finds. */
export const about = (o) => { for (const [k, v] of Object.entries(o)) note(test.info(), k, v); };

let client = null;
/** The database of the private copy, never another one: the lock is asked each time. */
export async function database() {
  lockDatabase(run.mongo, run.ports);
  client ??= await new MongoClient(run.mongo, { serverSelectionTimeoutMS: 5000 }).connect();
  return client.db();
}
/** One number for each collection over everything that belongs to a person. Two equal answers: nothing was changed. */
export async function belongings(userId) {
  const db = await database(); const out = {};
  // What the server writes down by itself while somebody works is not a record of the person.
  const skip = ['sessions', 'auditlogs', 'agentruns', 'automationruns'];
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.') && !skip.includes(n.toLowerCase().replaceAll('_', '')));
  await Promise.all(names.map(async (n) => { const list = await db.collection(n).find({ userId: { $in: [new ObjectId(userId), userId] } }).sort({ _id: 1 }).toArray(); if (list.length) out[n] = `${list.length}:${hash(JSON.stringify(list))}`; }));
  return out;
}
export const world = {
  get: async () => (await fetch(`${run.world}/__world`)).json(),
  set: (o) => fetch(`${run.world}/__world`, { method: 'PUT', body: JSON.stringify(o) }),
  ai: (o) => fetch(`${run.world}/__world/openrouter`, { method: 'PUT', body: JSON.stringify(o) }),
  reset: () => fetch(`${run.world}/__world/reset`, { method: 'POST' }),
};
/** Switches parts of the copy off and on. Only for tests in tests/last, which run alone. */
export const control = async (what) => { const r = await fetch(`${run.control.url}/${what}`, { method: 'POST', headers: { 'x-qa-control': run.control.token } }); if (!r.ok) throw new Error(`${what}: ${await r.text()}`); return r.json(); };

const keyOf = (info) => `${info.titlePath.slice(0, 1).join('')}${info.titlePath.slice(1).join(' ')}`.replace(/^.*\/|\.spec\.mjs/g, '').replace(/[^a-z0-9]+/gi, '-').slice(0, 40).replace(/-$/, '') + `-${hash(info.titlePath.join('|') + info.project.name)}${info.retry ? `.r${info.retry}` : ''}${info.repeatEachIndex ? `.n${info.repeatEachIndex}` : ''}`;
function hash(s) { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36); }

/** The same request twelve times at the same moment. The connections are opened first: otherwise the first request is through before the second arrives. */
export async function atOnce(me, f, n = 12) {
  test.info().annotations.push({ type: 'moment' }); // One failure proves the fault, also when the second try has better luck.
  await Promise.all(Array.from({ length: n }, () => me.get('/auth/me'))); return Promise.all(Array.from({ length: n }, f)); }

export const test = /** @type {any} */ (base).extend({
  /** A new person for this test, known to the server only. */
  me: async ({ playwright }, use, info) => { const me = await register(playwright, keyOf(info)); await use(me); await me.ctx.dispose(); },
  /** A second person who must never see anything of the first. */
  other: async ({ playwright }, use, info) => { const o = await register(playwright, `other-${keyOf(info)}`, 'qa_user_002'); await use(o); await o.ctx.dispose(); },
  /** Somebody without login. */
  nobody: async ({ playwright }, use) => { const n = await connect(playwright); await use(n); await n.ctx.dispose(); },
  watcher: [async ({ context }, use, info) => {
    const w = watch(context);
    await use(w);
    if (w.console.length || w.errors.length) note(info, 'console', [...w.errors, ...w.console].slice(0, 20));
    if (w.network.length) note(info, 'network', w.network.slice(0, 20));
    const bad = w.problems();
    if (info.status === info.expectedStatus && bad.length) throw new Error(`${bad[0]}${bad.length > 1 ? `\nand ${bad.length - 1} more: ${bad.slice(1, 6).join(' · ')}` : ''}`);
  }, { auto: false }],
  /** The browser with the login of `me`. The setup is marked as done, so that each page opens as asked. */
  app: async ({ context, page, me, watcher }, use) => {
    await me.ok('PUT', '/settings/onboarding', { finished: true });
    await context.addCookies((await stateOf(me)).cookies);
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': me.ip });
    await use(Object.assign(page, { watcher, toast: (t) => page.locator('[data-sonner-toast]', { hasText: t }).first() }));
  },
  /** An account full of records, one for each worker. Tests may read it, but not change it. */
  rich: [async ({ playwright }, use, info) => {
    const { furnish } = await import('./furnish.mjs');
    const me = await register(playwright, `rich-${info.project.name}-${info.workerIndex}`);
    await me.ok('PUT', '/settings/onboarding', { finished: true });
    const ids = await furnish(me);
    await use({ me, ids });
    await me.ctx.dispose();
  }, { scope: 'worker', timeout: 90_000 }],
  world: async ({}, use) => { await world.reset(); await use(world); await world.reset(); },
  db: async ({}, use) => { await use(await database()); },
});
export const logLine = (name, o) => { if (existsSync(run.dir)) appendFileSync(join(run.dir, 'api-logs', name), `${JSON.stringify(o)}\n`); };
/** Waits until the server says so. For work that a person would watch on the screen too. */
export async function until(what, f, { ms = 30_000, every = 300 } = {}) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { last = await f(); if (last) return last; await new Promise((r) => setTimeout(r, every)); }
  throw new Error(`${what} did not happen within ${ms / 1000} seconds.`);
}
