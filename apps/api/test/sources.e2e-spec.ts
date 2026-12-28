/**
 * Where posts come from (e2e): job alerts in Gmail, the browser button, public sources, and the evening round.
 * Real MongoDB (database careeros_sources_e2e). Google and Mastodon are fakes in this file. All posts and names are FIXTURES.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import request from 'supertest';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_sources_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-sources`;
process.env.GOOGLE_CLIENT_ID = 'fixture';
process.env.GOOGLE_CLIENT_SECRET = 'fixture';
// A whole key, half a pair, and nothing for the others.
process.env.JOOBLE_API_KEY = 'fixture-jooble-0123456789';
process.env.ADZUNA_APP_ID = 'fixture-id';
process.env.ADZUNA_APP_KEY = '';

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');
const { CryptoService } = load('../dist/common/crypto.service.js');
const { GmailAlertsService, alertPause } = load('../dist/modules/posts/alerts.js');
const { RetentionService } = load('../dist/modules/backup/retention.js');
const { AutomationRunner } = load('../dist/modules/automation/automation.js');
const { parseEml } = load('@careeros/integrations');

const READ = 'https://www.googleapis.com/auth/gmail.readonly';
const MIN = 60_000;
const DAY = 86400_000;
const fixture = (name: string) => parseEml(readFileSync(`${__dirname}/fixtures/posts/${name}`));

describe('Where posts come from (e2e)', () => {
  let app: INestApplication;
  let db: any;
  let alerts: any;
  let n = 0;
  type Me = Awaited<ReturnType<typeof join>>;
  async function join() {
    const agent = request.agent(app.getHttpServer());
    const email = `sources${++n}@example.com`;
    const csrf = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Person', email, password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    const id = String((await db.users.findOne({ email }).lean())._id);
    const send = (m: 'post' | 'put' | 'delete') => (url: string, body: object = {}) => agent[m](`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
    return { id, get: (url: string) => agent.get(`/api/v1${url}`), post: send('post'), put: send('put'), del: send('delete') };
  }

  // ---- the fakes ----
  const real = globalThis.fetch;
  const box = new Map<string, any>();
  const google = { labels: [{ id: 'INBOX', name: 'INBOX', type: 'system' }, { id: 'L1', name: 'Job alerts', type: 'user' }, { id: 'L2', name: 'Family', type: 'user' }], down: 0, read: [] as string[], granted: '' };
  let toots: any = [];
  /** Projects of Freelancer.com: open ones are found by the search, others only by their number. */
  const market = { open: [] as any[], quiet: [] as any[], asked: [] as URL[] };
  const b64 = (s: string) => Buffer.from(s).toString('base64url');
  const mail = (id: string, label: string, m: { from: string; subject: string; text?: string; html?: string; mid?: string }, at = Date.now() - 60 * MIN) =>
    box.set(id, { id, threadId: id, labelIds: [label], internalDate: String(at), snippet: '', payload: { mimeType: 'multipart/alternative', headers: [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject }, { name: 'Message-ID', value: m.mid ?? `<${id}@mail.fixture>` }], parts: [{ mimeType: 'text/plain', body: { data: b64(m.text ?? '') } }, { mimeType: 'text/html', body: { data: b64(m.html ?? '') } }] } });
  const fake = (async (u: any, init: any) => {
    const url = new URL(String(u));
    const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
    if (url.href.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'new', refresh_token: 'r', expires_in: 3600, scope: google.granted });
    if (url.hostname === 'gmail.googleapis.com') {
      if (google.down) return json({ error: { message: 'Backend Error' } }, google.down);
      if (url.pathname.endsWith('/labels')) return json({ labels: google.labels });
      if (url.pathname.endsWith('/messages')) {
        const [label, after] = [url.searchParams.get('labelIds')!, Number(url.searchParams.get('q')!.match(/after:(\d+)/)![1]) * 1000];
        return json({ messages: [...box.values()].filter((m) => m.labelIds.includes(label) && Number(m.internalDate) >= after).sort((a, b) => b.internalDate - a.internalDate).map((m) => ({ id: m.id })) });
      }
      const id = url.pathname.split('/').pop()!;
      google.read.push(id);
      return json(box.get(id));
    }
    if (url.hostname === 'mastodon.social') return typeof toots === 'number' ? json({ error: 'This method requires an authenticated user' }, toots) : json(url.pathname.endsWith('/hiring') ? toots : []);
    if (url.hostname === 'www.freelancer.com') {
      market.asked.push(url);
      if (init?.headers?.['freelancer-oauth-v1'] !== 'fixture-freelancer-token') return json({ message: 'You must be logged in to perform this request' }, 401);
      if (url.pathname.endsWith('/self/')) return json({ result: { id: 9 } });
      const ids = url.searchParams.getAll('projects[]').map(Number);
      return json({ result: { projects: url.pathname.endsWith('/active/') ? market.open : [...market.open, ...market.quiet].filter((p) => ids.includes(p.id)) } });
    }
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return real(u, init);
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  }) as typeof fetch;
  const connect = (me: Me, scopes: string[] = [READ]) => db.emailAccounts.updateOne({ userId: me.id, provider: 'gmail' }, { $set: { status: 'connected', email: 'me@fixture.example', scopes, tokenEnc: app.get(CryptoService).encrypt(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: Date.now() + DAY })) } }, { upsert: true });

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    app = await createApp();
    await app.init();
    db = app.get(DbService);
    alerts = app.get(GmailAlertsService);
    globalThis.fetch = fake;
  });
  beforeEach(() => { box.clear(); Object.assign(google, { down: 0, read: [], granted: '' }); toots = []; });

  it('takes keys from the settings file of the server, never shows them, and what is entered in the app comes first', async () => {
    const me = await join();
    const list = async () => { const r = await me.get('/job-sources').expect(200); expect(r.text).not.toContain('fixture-jooble-0123456789'); return new Map<string, any>(r.body.map((s: any) => [s.key, s])); };
    let s = await list();
    expect(s.get('jooble')).toMatchObject({ state: 'disabled', missingCredentials: [] });
    expect(s.get('adzuna')).toMatchObject({ state: 'needs_credentials', missingCredentials: ['App key'] });
    for (const k of ['findwork', 'reed', 'usajobs', 'brave_search']) expect(s.get(k).state).toBe('needs_credentials');
    await me.put('/job-sources/jooble', { credentials: { apiKey: 'entered-in-the-app-98765' } }).expect(200);
    s = await list();
    expect(s.get('jooble').credentialsSet.apiKey).toMatch(/8765$|765$|65$/);
  });
  afterAll(async () => {
    globalThis.fetch = real;
    await app?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  it('Freelancer.com: a project is looked at again, closes when it closed, and its copy is gone after a day', async () => {
    const me = await join();
    const at = Math.round((Date.now() - 3 * 3600_000) / 1000);
    const project = (id: number) => ({ id, title: `FIXTURE project ${id}`, status: 'active', frontend_project_status: 'open', seo_url: `nodejs/fixture-${id}`, description: `FIXTURE brief ${id}: an API with Node.js and MongoDB for a bakery that takes orders online.`, type: 'fixed', currency: { code: 'USD' }, budget: { minimum: 200, maximum: 300 }, jobs: [{ name: 'Node.js' }], time_submitted: at, bidperiod: 7, local: false });
    const [a, b, c, d] = [1, 2, 3, 4].map(project);
    // The short scan, as it runs every hour. The pause between two calls is put aside here.
    const scan = async () => { await db.sources.updateOne({ userId: me.id, key: 'freelancer' }, { $set: { lastFetchAt: null } }); return me.post('/job-search/run-incremental', { sources: ['freelancer'], titles: ['Node.js Developer'] }).expect(201); };
    const jobs = async () => Object.fromEntries(((await db.jobs.find({ userId: me.id, source: 'freelancer' }).lean()) as any[]).map((j) => [j.externalId, j]));
    // Wrong token: the test says no.
    await me.put('/job-sources/freelancer', { enabled: true, credentials: { token: 'wrong' } }).expect(200);
    expect((await me.post('/job-sources/freelancer/health').expect((r) => expect(r.status).toBeLessThan(300))).body.ok).toBe(false);
    await me.put('/job-sources/freelancer', { enabled: true, credentials: { token: 'fixture-freelancer-token' } }).expect(200);
    expect((await me.post('/job-sources/freelancer/health')).body).toMatchObject({ ok: true });

    market.open = [a, b, c, d];
    await scan();
    let now = await jobs();
    expect(Object.keys(now).sort()).toEqual(['1', '2', '3', '4']);
    expect(now['1']).toMatchObject({ kind: 'freelance', budget: 'USD 200 - 300 fixed price', url: 'https://www.freelancer.com/projects/nodejs/fixture-1' });

    // Not in the search any more, but still open: asked by number. One that is closed says so.
    [market.open, market.quiet] = [[a, b], [c]];
    await db.jobs.updateMany({ userId: me.id }, { $set: { lastSeenAt: new Date(Date.now() - 20 * 3600_000) } });
    await scan();
    now = await jobs();
    expect(market.asked.at(-1)!.searchParams.getAll('projects[]').sort()).toEqual(['3', '4']);
    expect(now['4'].status).toBe('closed');
    for (const k of ['1', '2', '3']) { expect(now[k].status).toBe('active'); expect(+now[k].lastSeenAt).toBeGreaterThan(Date.now() - 60_000); }

    // Two are yours: one is saved, one has an application. The others go after a day.
    await db.jobs.updateOne({ _id: now['2']._id }, { $set: { saved: true } });
    await me.post('/applications', { title: 'FIXTURE project 3', company: 'FIXTURE client', status: 'preparing', jobId: String(now['3']._id) }).expect(201);
    const keep = app.get(RetentionService);
    await keep.shortLived(new Date(Date.now() + 23 * 3600_000));
    expect(Object.keys(await jobs()).sort()).toEqual(['1', '2', '3']);
    await keep.shortLived(new Date(Date.now() + 25 * 3600_000));
    now = await jobs();
    expect(Object.keys(now).sort()).toEqual(['2', '3']);
    for (const k of ['2', '3']) expect(now[k]).toMatchObject({ description: '', status: 'expired', title: `FIXTURE project ${k}` });
    expect(await db.matches.countDocuments({ userId: me.id, jobId: { $nin: Object.values(now).map((j: any) => j._id) } })).toBe(0);

    // A later scan finds them again, with their text, and the one that was removed as well.
    [market.open, market.quiet] = [[a, b], []];
    await scan();
    now = await jobs();
    expect(Object.keys(now).sort()).toEqual(['1', '2', '3']);
    expect(now['2']).toMatchObject({ status: 'active', textRemovedAt: null, saved: true });
    expect(now['2'].description).toContain('FIXTURE brief 2');
    expect(now['1'].description).toContain('FIXTURE brief 1');
  });

  describe('job alerts in Gmail', () => {
    it('is off until reading is allowed and a label of your own is chosen', async () => {
      const me = await join();
      expect((await me.get('/email/gmail/alerts').expect(200)).body).toMatchObject({ connected: false, allowed: false, enabled: false, labels: [], available: null });
      await me.put('/email/gmail/alerts', { enabled: true, labels: ['L1'] }).expect(400).then((r) => expect(r.body.code).toBe('GMAIL_NOT_CONNECTED'));
      await connect(me, []);
      await me.put('/email/gmail/alerts', { enabled: true, labels: ['L1'] }).expect(400).then((r) => expect(r.body.code).toBe('READ_PERMISSION_MISSING'));
      await connect(me);
      expect((await me.get('/email/gmail/alerts').expect(200)).body.available).toEqual([{ id: 'L2', name: 'Family' }, { id: 'L1', name: 'Job alerts' }]);
      await me.put('/email/gmail/alerts', { enabled: true }).expect(400).then((r) => expect(r.body.code).toBe('NO_LABEL'));
      // The inbox itself cannot be chosen.
      await me.put('/email/gmail/alerts', { enabled: true, labels: ['INBOX'] }).expect(400);
      await me.post('/email/gmail/alerts/run').expect(400).then((r) => expect(r.body.code).toBe('ALERTS_OFF'));
    });

    it('an alert gives formal listings, a hiring email a post, everything else leaves only its number', async () => {
      const me = await join();
      await connect(me);
      const a = fixture('alert.eml');
      const h = fixture('hiring.eml');
      mail('m1', 'L1', { from: a.from, subject: a.subject, text: a.text, html: a.html, mid: a.id });
      mail('m2', 'L1', { from: `Asha Fixture <${h.from}>`, subject: h.subject, text: h.text, html: h.html, mid: h.id });
      mail('m3', 'L1', { from: 'Shop <news@shop.example>', subject: 'Our winter sale', text: 'All shoes are 30 percent cheaper until Sunday. Visit our shop today.' });
      mail('m4', 'L2', { from: 'Aunt <aunt@family.example>', subject: 'Dinner', text: 'We are hiring a clown for the birthday party. Call me.' });
      expect((await me.put('/email/gmail/alerts', { enabled: true, labels: ['L1'] }).expect(200)).body).toMatchObject({ enabled: true, labels: [{ id: 'L1', name: 'Job alerts', gone: false }] });
      const r = (await me.post('/email/gmail/alerts/run').expect(201)).body;
      expect(r.result).toMatchObject({ emails: 3, alerts: 1, posts: 1, other: 1, more: false });
      expect(r.result.openings).toBeGreaterThan(0);
      // The other label was not looked at, and the advertisement is not kept.
      expect(google.read.sort()).toEqual(['m1', 'm2', 'm3']);
      expect(await db.records.countDocuments({ userId: me.id })).toBe(2);
      expect(await db.records.countDocuments({ userId: me.id, text: /shoes|clown/ })).toBe(0);
      const jobs = await db.jobs.find({ userId: me.id, source: /^alert:/ }).lean();
      expect(jobs.length).toBeGreaterThan(0);
      expect(jobs.every((j: any) => j.origin === 'listing')).toBe(true);
      // Again: nothing is read twice.
      google.read = [];
      expect((await me.post('/email/gmail/alerts/run').expect(201)).body.result).toMatchObject({ emails: 0, openings: 0 });
      expect(google.read).toEqual([]);
      // The same alert as a file is known.
      const kept = await db.jobs.countDocuments({ userId: me.id });
      await alerts.check(me.id, true);
      expect(await db.jobs.countDocuments({ userId: me.id })).toBe(kept);
      // Switched off, nothing is asked.
      await me.put('/email/gmail/alerts', { enabled: false }).expect(200);
      expect(await alerts.check(me.id)).toEqual({ checked: false });
    });

    it('a failure is shown, the pauses grow, and nothing that came meanwhile is lost', async () => {
      const me = await join();
      await connect(me);
      await me.put('/email/gmail/alerts', { enabled: true, labels: ['L1'] }).expect(200);
      const t0 = Date.now();
      expect((await alerts.check(me.id, false, new Date(t0))).checked).toBe(true);
      google.down = 503;
      mail('late', 'L1', { from: 'Asha <asha@fogwich.example.com>', subject: 'We are hiring', text: 'We are hiring an accountant in Pune. 3 years of experience. Send your CV to jobs@fogwich.example.com' }, t0 + 5 * MIN);
      expect(await alerts.check(me.id, false, new Date(t0 + 31 * MIN))).toMatchObject({ checked: true, error: expect.stringContaining('503') });
      const st = (await me.get('/email/gmail/alerts').expect(200)).body;
      expect(st.lastError).toContain('503');
      expect(+new Date(st.lastCheckedAt)).toBe(t0);
      // One failure: an hour. Two: two hours.
      expect((await alerts.check(me.id, false, new Date(t0 + 80 * MIN))).checked).toBe(false);
      expect((await alerts.check(me.id, false, new Date(t0 + 92 * MIN))).checked).toBe(true);
      expect((await alerts.check(me.id, false, new Date(t0 + 200 * MIN))).checked).toBe(false);
      expect([0, 1, 2, 3, 9].map((f) => alertPause(f) / MIN)).toEqual([30, 60, 120, 240, 360]);
      google.down = 0;
      expect((await alerts.check(me.id, false, new Date(t0 + 213 * MIN))).result).toMatchObject({ emails: 1, posts: 1 });
      expect((await me.get('/email/gmail/alerts').expect(200)).body.lastError).toBeNull();
    });

    it('asked for alerts, the permission does not switch on reading answers; the end of the sign-in stops both', async () => {
      const me = await join();
      const url = (await me.post('/email/gmail/connect', { read: true, use: 'alerts', from: 'accounts' }).expect(201)).body.url;
      google.granted = `https://www.googleapis.com/auth/gmail.send ${READ}`;
      await me.get(`/email/gmail/callback?code=c&state=${new URL(url).searchParams.get('state')}`).expect(302);
      expect((await me.get('/email/status').expect(200)).body.reading).toMatchObject({ allowed: true, enabled: false });
      await me.put('/email/gmail/alerts', { enabled: true, labels: ['L1'] }).expect(200);
      await me.post('/email/gmail/disconnect').expect(201);
      expect((await me.get('/email/gmail/alerts').expect(200)).body).toMatchObject({ connected: false, enabled: false });
    });
  });

  describe('the browser button', () => {
    const TEXT = 'We are hiring a Senior React Developer at Fogwich Labs in Pune. 4-6 years. Send your CV to careers@fogwich.example.com';
    const withKey = (key: string) => {
      const a = request(app.getHttpServer());
      const h = { authorization: `Bearer ${key}` };
      return { get: (u: string) => a.get(`/api/v1${u}`).set(h), post: (u: string, b: object = {}) => a.post(`/api/v1${u}`).set(h).send(b), patch: (u: string, b: object = {}) => a.patch(`/api/v1${u}`).set(h).send(b), del: (u: string) => a.delete(`/api/v1${u}`).set(h) };
    };

    it('its key adds posts and opens nothing else', async () => {
      const me = await join();
      const made = (await me.post('/capture/keys').expect(201)).body;
      expect(made.token).toMatch(/^cos_pat_/);
      const k = withKey(made.token);
      expect((await k.get('/capture/check').expect(200)).body).toEqual({ ok: true });
      // The answer says nothing about your data.
      expect((await k.post('/capture', { text: TEXT, url: 'https://www.linkedin.com/posts/fixture-1' }).expect(201)).body).toEqual({ ok: true, known: false, needsText: false });
      expect((await k.post('/capture', { text: TEXT, url: 'https://www.linkedin.com/posts/fixture-1' }).expect(201)).body.known).toBe(true);
      expect((await k.post('/capture', { url: 'https://www.linkedin.com/posts/fixture-2' }).expect(201)).body.needsText).toBe(true);
      const recs = await db.records.find({ userId: me.id }).sort({ createdAt: 1 }).lean();
      expect(recs.map((r: any) => [r.channel, r.platform, r.state])).toEqual([['button', 'linkedin', 'check'], ['button', 'linkedin', 'check']]);
      for (const u of ['/posts', `/posts/${recs[0]._id}`, '/jobs', '/profile', '/capture/keys', '/mcp-tokens', '/email/status', '/contacts', '/settings', '/accounts']) await k.get(u).expect(403);
      for (const u of ['/posts', `/posts/${recs[0]._id}/accept`, '/capture/keys', '/mcp-tokens', '/email/send', '/email/gmail/alerts/run', '/job-search/run']) await k.post(u, { text: TEXT }).expect(403);
      await k.patch(`/posts/${recs[0]._id}`, { kind: 'closed' }).expect(403);
      await k.del(`/capture/keys/${made._id}`).expect(403);
      expect((await me.get('/capture/keys').expect(200)).body).toMatchObject({ added: 2, keys: [{ name: 'Browser button' }] });
      expect(JSON.stringify((await me.get('/capture/keys')).body)).not.toContain(made.token);
      await me.del(`/capture/keys/${made._id}`).expect(200);
      await k.post('/capture', { text: TEXT }).expect(401);
    });

    it('a key for programs cannot be used for it, and the text is checked', async () => {
      const me = await join();
      const mcp = (await me.post('/mcp-tokens', { name: 'FIXTURE program', scopes: ['read', 'prepare'], expiresInDays: 7 }).expect(201)).body.token;
      await withKey(mcp).post('/capture', { text: TEXT }).expect(403);
      await me.post('/mcp-tokens', { name: 'FIXTURE program', scopes: ['capture'], expiresInDays: 7 }).expect(400);
      const key = (await me.post('/capture/keys').expect(201)).body.token;
      await withKey(key).post('/capture', { text: 'short' }).expect(400);
      await withKey(key).post('/capture', { text: TEXT, url: 'javascript:alert(1)' }).expect(400);
    });
  });

  describe('public sources', () => {
    const toot = (id: string, text: string, who = 'mira', at = new Date().toISOString()) => ({ id, uri: `https://mastodon.social/users/${who}/statuses/${id}`, url: `https://mastodon.social/@${who}/${id}`, visibility: 'public', created_at: at, content: `<p>${text}</p>`, account: { username: who, display_name: `FIXTURE ${who}`, url: `https://mastodon.social/@${who}`, noindex: false } });
    const state = async (me: Me, key: string) => (await me.get('/accounts').expect(200)).body.accounts.find((a: any) => a.id === key);

    it('posts are read one by one: clear ones are listed, unclear ones wait, the rest is filed; a second scan adds nothing', async () => {
      const me = await join();
      await me.put('/profile', { preferences: { jobTitles: ['React Developer'] } }).expect(200);
      expect((await me.post('/job-sources/enable-free').expect(201)).body.enabled.map((x: any) => x.key)).not.toContain('mastodon');
      await db.sources.deleteMany({ userId: me.id });
      expect(await state(me, 'source:mastodon')).toMatchObject({ service: 'available', group: 'posts' });
      await me.put('/job-sources/mastodon', { enabled: true }).expect(200);
      // Switched on is not connected.
      expect((await state(me, 'source:mastodon')).service).not.toBe('connected');
      toots = [
        toot('1', 'We are hiring a React developer at Fogwich Labs in Pune. 2-4 years of experience. Send your CV to jobs@fogwich.example.com'),
        toot('2', 'I am looking for a new job as a React developer. Boosts welcome!', 'noor'),
        toot('3', 'Great React opportunity, DM me for details', 'sam'),
      ];
      const r = (await me.post('/job-search/run', {}).expect(201)).body;
      expect(r.perSource[0]).toMatchObject({ source: 'mastodon', fetched: 3, created: 1, toCheck: 1, skipped: 1 });
      const [job] = await db.jobs.find({ userId: me.id }).lean();
      expect(job).toMatchObject({ origin: 'post', platform: 'mastodon', url: 'https://mastodon.social/@mira/1' });
      expect(await db.recruiters.countDocuments({ userId: me.id })).toBe(0);
      expect((await me.post('/job-search/run', {}).expect(201)).body.perSource[0]).toMatchObject({ created: 0, duplicates: 3 });
      expect(await db.records.countDocuments({ userId: me.id })).toBe(3);
      expect(await state(me, 'source:mastodon')).toMatchObject({ service: 'connected', state: 'connected' });
      await me.post('/accounts/source:mastodon/revoke', { confirm: true }).expect(201);
      expect((await state(me, 'source:mastodon')).service).toBe('available');
      expect(await db.jobs.countDocuments({ userId: me.id })).toBe(1);
    });

    it('a server that is closed, busy or down is said as it is, and the pauses grow', async () => {
      const me = await join();
      await me.put('/job-sources/mastodon', { enabled: true }).expect(200);
      toots = 503;
      await me.post('/job-search/run', {}).expect(201);
      expect(await state(me, 'source:mastodon')).toMatchObject({ service: 'temporarily_unavailable', lastError: expect.stringContaining('503') });
      const rest = async () => { const s = await db.sources.findOne({ userId: me.id, key: 'mastodon' }).lean(); return s.circuitOpenUntil ? Math.round((+s.circuitOpenUntil - Date.now()) / MIN / 60) : 0; };
      const pauses: number[] = [];
      for (let i = 0; i < 4; i++) { await db.sources.updateOne({ userId: me.id, key: 'mastodon' }, { $set: { circuitOpenUntil: null, consecutiveFailures: 2 + i } }); await me.post('/job-search/run', {}).expect(201); pauses.push(await rest()); }
      expect(pauses).toEqual([2, 4, 8, 16]);
      toots = 401;
      await me.post('/job-sources/mastodon/health').expect(201).then((r) => expect(r.body.ok).toBe(false));
      await db.sources.updateOne({ userId: me.id, key: 'mastodon' }, { $set: { circuitOpenUntil: null, consecutiveFailures: 0 } });
      await me.post('/job-search/run', {}).expect(201);
      expect((await state(me, 'source:mastodon')).service).toBe('error');
    }, 60_000);

    it('every service says what it is for you now', async () => {
      const me = await join();
      const all = (await me.get('/accounts').expect(200)).body.accounts;
      const of = (id: string) => all.find((a: any) => a.id === id)?.service;
      expect([of('gmail'), of('linkedin'), of('reddit'), of('chat_groups'), of('browser_button'), of('source:adzuna'), of('google_calendar'), of('indeed'), of('dice')]).toEqual(['requires_authorisation', 'restricted', 'not_supported', 'not_supported', 'available', 'requires_credentials', 'not_supported', 'requires_authorisation', 'available']);
      expect(all.filter((a: any) => a.service === 'connected').map((a: any) => a.id)).toEqual(['database']);
    });
  });

  it('the evening round joins, ages and reports what came in', async () => {
    const me = await join();
    await me.post('/posts', { text: 'We are hiring someone great. DM me for details about this opportunity.' }).expect(201);
    const { id } = (await me.post('/posts', { text: 'We are hiring a React developer at Fogwich Labs in Pune. Send your CV to jobs@fogwich.example.com' }).expect(201)).body;
    const [jobId] = (await me.post(`/posts/${id}/accept`).expect(201)).body.created;
    await db.jobs.updateOne({ _id: jobId }, { $set: { postedAt: new Date(Date.now() - 95 * DAY), status: 'possibly_active' } });
    const r = await app.get(AutomationRunner).dailyReport(me.id, { timezone: 'Asia/Kolkata' });
    expect(r).toMatchObject({ round: { closed: 1 }, posts: { came: 2, listed: 1, waiting: 1 } });
    expect((await db.jobs.findOne({ _id: jobId }).lean()).status).toBe('expired');
    expect((await db.reports.findOne({ userId: me.id }).lean()).data.scanSummary.posts).toMatchObject({ waiting: 1 });
    expect(await db.notifications.countDocuments({ userId: me.id, body: /1 post waits for you/ })).toBe(1);
    // The same posts in the analytics, beside formal jobs, and an application counted where its opening came from.
    await db.applications.create({ userId: me.id, jobId, title: 'React developer', company: 'Fogwich Labs', status: 'applied', appliedAt: new Date() });
    const a = (await me.get('/analytics?days=30').expect(200)).body.posts;
    expect(a).toMatchObject({ came: 2, listed: 1, waiting: 1, others: 0, platforms: [{ name: 'Pasted text', came: 2, listed: 1 }] });
    expect(a.applications).toMatchObject([{ origin: 'post', applied: 1, responded: 0, response: { pct: null } }, { origin: 'listing', applied: 0 }]);
  });
});
