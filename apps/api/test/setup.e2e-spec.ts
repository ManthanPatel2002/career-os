/**
 * CareerOS redesign (e2e): profile, portfolio and GitHub, insights, accounts and safety rules, setup, and what alerts you.
 * Real MongoDB (database careeros_setup_e2e). Google, GitHub and job sites are FAKES (mocked fetch); all data are FIXTURES.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import request from 'supertest';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_setup_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-setup`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.GOOGLE_CLIENT_ID = 'fixture';
process.env.GOOGLE_CLIENT_SECRET = 'fixture';

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');
const { CryptoService } = load('../dist/common/crypto.service.js');
const { AutomationRunner } = load('../dist/modules/automation/automation.js');
const { NotificationsService } = load('../dist/modules/notifications/notifications.js');
const { EmailService } = load('../dist/modules/email/email.js');

const HOUR = 3600_000;
const ago = (h: number) => new Date(Date.now() - h * HOUR);

describe('Profile, accounts and setup (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let userId = '';
  let db: any;
  const real = globalThis.fetch;
  /** Answers for addresses outside; what is not here goes to the real fetch, which has no way out in a test. */
  const outside = new Map<string, (init: any, url: string) => { status?: number; body: unknown }>();
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const put = (url: string, body: object) => agent.put(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const patch = (url: string, body: object) => agent.patch(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const del = (url: string) => agent.delete(`/api/v1${url}`).set('x-csrf-token', csrf);
  const get = (url: string) => agent.get(`/api/v1${url}`);
  const id = () => new mongoose.Types.ObjectId();
  const connectGmail = () => db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { $set: { status: 'connected', email: 'me@fixture.example', scopes: ['https://www.googleapis.com/auth/gmail.send'], tokenEnc: app.get(CryptoService).encrypt(JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + HOUR })) } }, { upsert: true });

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    globalThis.fetch = (async (u: any, init: any = {}) => {
      const url = String(u?.url ?? u);
      const key = [...outside.keys()].filter((k) => url.startsWith(k)).sort((a, b) => b.length - a.length)[0];
      if (!key) return real(u, init);
      const r = outside.get(key)!(init, url);
      return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': typeof r.body === 'string' ? 'text/html' : 'application/json' } });
    }) as typeof fetch;
    app = await createApp();
    await app.init();
    db = app.get(DbService);
    agent = request.agent(app.getHttpServer());
    const r = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Person', email: 'setup@example.com', password: 'Correct-Horse-9-Battery' }).expect(201)).body;
    csrf = r.csrfToken;
    userId = String((await db.users.findOne({ email: 'setup@example.com' }).lean())._id);
  });
  afterAll(async () => {
    globalThis.fetch = real;
    await app?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });
  beforeEach(() => outside.clear());

  it('a new account starts in the setup, remembers its step, and an older account has none', async () => {
    expect((await get('/settings').expect(200)).body.onboarding).toEqual({ step: 1, finishedAt: null });
    expect((await put('/settings/onboarding', { step: 3 }).expect(200)).body.onboarding).toMatchObject({ step: 3 });
    await put('/settings/onboarding', { step: 9 }).expect(400);
    const done = (await put('/settings/onboarding', { finished: true }).expect(200)).body.onboarding;
    expect(done.finishedAt).toBeTruthy();
    await db.settings.updateOne({ userId }, { $unset: { onboarding: 1 } });
    expect((await get('/settings').expect(200)).body.onboarding).toBeNull();
  });

  it('the setup switches on the job sites that need no account, and leaves alone what you switched off', async () => {
    await put('/job-sources/jobicy', { enabled: false }).expect(200);
    const on = (await post('/job-sources/enable-free').expect(201)).body.enabled.map((s: any) => s.key);
    expect(on).toContain('remotive');
    expect(on).not.toContain('jobicy');
    const all: any[] = (await get('/job-sources').expect(200)).body;
    expect(all.filter((s) => s.enabled).every((s) => !s.credentials.length)).toBe(true);
    expect(all.find((s) => s.key === 'jobicy').enabled).toBe(false);
    expect((await post('/job-sources/enable-free').expect(201)).body.enabled).toEqual([]);
  });

  it('each alert goes the way you chose, once', async () => {
    const n = app.get(NotificationsService);
    const prefs = { inApp: true, browser: false, highMatchThreshold: 75, types: { growth: false }, channels: { interview: 'app_desktop', certification: 'digest' } };
    await put('/settings/notifications', prefs).expect(200);
    await put('/settings/notifications', { ...prefs, channels: { interview: 'pigeon' } }).expect(400);
    await n.notify(userId, { type: 'interview', title: 'FIXTURE interview', dedupeKey: 'a' });
    await n.notify(userId, { type: 'follow_up', title: 'FIXTURE follow-up', dedupeKey: 'b' });
    expect(await n.notify(userId, { type: 'growth', title: 'off', dedupeKey: 'c' })).toBeNull();
    // Certificates were part of "growth" once: switched off there, and never chosen on their own, they stay off.
    expect(await n.notify(userId, { type: 'certification', title: 'off too', dedupeKey: 'd' })).toBeNull();
    await put('/settings/notifications', { ...prefs, types: { growth: false, certification: true }, channels: {} }).expect(200);
    await n.notify(userId, { type: 'certification', title: 'FIXTURE certificate expires', body: 'Soon', dedupeKey: 'd' });
    const poll = (await get('/notifications/poll').expect(200)).body;
    expect(poll.unread).toBe(2); // the one for the daily email adds nothing to the number
    const stored: any[] = await db.notifications.find({ userId }).lean();
    expect(Object.fromEntries(stored.map((x) => [x.type, x.channel]))).toEqual({ interview: 'app_desktop', follow_up: 'app', certification: 'digest' });
    const fresh = (await get(`/notifications/poll?since=${encodeURIComponent(ago(1).toISOString())}`).expect(200)).body.fresh;
    expect(Object.fromEntries(fresh.map((x: any) => [x.type, x.desktop]))).toMatchObject({ interview: true, follow_up: false });
  });

  it('the daily email brings the alerts you asked for there, each one time', async () => {
    await connectGmail();
    await put('/automation/scan', { digest: { on: true, time: '09:00' } }).expect(200);
    const mails: string[] = [];
    outside.set('https://gmail.googleapis.com/', (init) => { mails.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString()); return { body: { id: 'g1' } }; });
    const rule: any = await db.rules.findOne({ userId, task: 'email_digest' }).lean();
    const run = () => app.get(AutomationRunner).execute({ ruleId: String(rule._id), userId, trigger: 'manual' });
    expect((await run()).result).toMatchObject({ alerts: 1 });
    const text = Buffer.from(mails[0]!.split('\r\n\r\n').slice(1).join(''), 'base64').toString();
    expect(text).toContain('FIXTURE certificate expires');
    expect(text).not.toContain('FIXTURE follow-up');
    expect((await run()).result).toMatchObject({ skipped: expect.any(String) });
    expect(mails).toHaveLength(1);
  });

  it('an interview is announced a day before and an hour before, and again only when it moves', async () => {
    const runner = app.get(AutomationRunner);
    const at = new Date(Date.now() + 23 * HOUR);
    const iv: any = await db.interviews.create({ userId, type: 'technical', company: 'FIXTURE Interviews', scheduledAt: at, outcome: 'pending' });
    // Written down only now, less than a day before: no reminder of what you just typed.
    expect(await runner.interviewReminders(new Date(), userId)).toBe(0);
    await db.interviews.collection.updateOne({ _id: iv._id }, { $set: { createdAt: ago(100) } });
    expect(await runner.interviewReminders(new Date(), userId)).toBe(1);
    expect(await runner.interviewReminders(new Date(), userId)).toBe(0);
    expect(await runner.interviewReminders(new Date(+at - 50 * 60_000), userId)).toBe(1);
    expect(await runner.interviewReminders(new Date(+at - 40 * 60_000), userId)).toBe(0);
    await db.interviews.updateOne({ _id: iv._id }, { scheduledAt: new Date(+at + HOUR / 2) });
    expect(await runner.interviewReminders(new Date(+at - 20 * 60_000), userId)).toBe(1);
    const titles = (await db.notifications.find({ userId, link: `/interviews/${iv._id}` }).sort({ createdAt: 1 }).lean()).map((x: any) => x.title);
    expect(titles[0]).toMatch(/FIXTURE Interviews (today|tomorrow) at \d\d:\d\d$/);
    expect(titles[1]).toMatch(/FIXTURE Interviews starts in 50 minutes$/);
    await db.interviews.deleteOne({ _id: iv._id });
  });

  it('your daily email limit stops the next email before the approval is used, and holds back a planned one', async () => {
    await put('/settings/safety', { emailPerDay: 0 }).expect(400);
    await put('/settings/safety', { emailPerDay: 500 }).expect(400);
    const s = (await put('/settings/safety', { emailPerDay: 1 }).expect(200)).body;
    expect(s).toMatchObject({ emailPerDay: 1, linkedinPerDay: 25, stopOnBlock: true, localOnly: false, today: { email: { limit: 1, sent: 0, left: 1 } } });
    let sent = 0;
    outside.set('https://gmail.googleapis.com/', () => ({ body: { id: `g${++sent}`, threadId: 't' } }));
    const draft = async (to: string) => (await post('/email/preview', { to, subject: 'FIXTURE', body: 'Hello' }).expect(201)).body;
    const [one, two] = [await draft('a@fixture.example'), await draft('b@fixture.example')];
    const later = (await post('/email/schedule', { to: 'c@fixture.example', subject: 'FIXTURE later', body: 'Hello', sendAt: new Date(Date.now() + 10 * 60_000).toISOString() }).expect(201)).body;
    const approve = async (x: any) => ({ approvalId: x.approval.id, approvalToken: (await post(`/approvals/${x.approval.id}/decision`, { approve: true }).expect(201)).body.approvalToken });
    const ok = await approve(one);
    await post('/email/send', { to: 'a@fixture.example', subject: 'FIXTURE', body: 'Hello', ...ok }).expect(201);
    expect(sent).toBe(1);
    const second = await approve(two);
    const no = (await post('/email/send', { to: 'b@fixture.example', subject: 'FIXTURE', body: 'Hello', ...second }).expect(400)).body;
    expect(no.message ?? no.error?.message).toMatch(/daily limit you set/);
    await post('/email/preview', { to: 'd@fixture.example', subject: 'x', body: 'y' }).expect(400);
    await post('/email/schedule/confirm', await approve(later)).expect(201);
    await db.scheduled.updateOne({ userId }, { sendAt: new Date(Date.now() - 1000) });
    await db.emails.updateOne({ userId, to: 'c@fixture.example' }, { sendAt: new Date(Date.now() - 1000) });
    await app.get(EmailService).runDue();
    expect(sent).toBe(1);
    expect(((await db.approvals.find({ userId, target: 'c@fixture.example', status: 'pending' }).lean()) as any[]).length).toBe(1); // asks again
    await put('/settings/safety', { emailPerDay: 5 }).expect(200);
    await post('/email/send', { to: 'b@fixture.example', subject: 'FIXTURE', body: 'Hello', ...second }).expect(201); // the approval was not used up
    expect(sent).toBe(2);
    expect((await get('/settings/safety').expect(200)).body.today.email).toEqual({ limit: 5, sent: 2, left: 3 });
  });

  it('a source that asks for a sign-in is left alone for a day at the first refusal, and you are told', async () => {
    outside.set('https://remotive.com/', () => ({ status: 403, body: '<title>Just a moment...</title> captcha' }));
    const r = (await post('/job-search/run', { sources: ['remotive'] }).expect(201)).body;
    expect(r.perSource[0].error).toMatch(/bot protection/);
    const s: any = await db.sources.findOne({ userId, key: 'remotive' }).lean();
    expect(s.lastStatus).toBe('blocked');
    expect(+s.circuitOpenUntil - Date.now()).toBeGreaterThan(23 * HOUR);
    expect(await db.notifications.findOne({ userId, type: 'integration_failure' }).lean()).toMatchObject({ title: 'Remotive showed a CAPTCHA' });
    expect((await post('/job-search/run', { sources: ['remotive'] }).expect(201)).body.perSource[0].skippedReason).toMatch(/left alone for a day/);
    outside.set('https://remotive.com/', () => ({ body: { jobs: [{ id: 1, title: 'x', url: 'https://remotive.com/1' }] } }));
    expect((await post('/accounts/source:remotive/test').expect(201)).body).toMatchObject({ ok: true });
    expect((await db.sources.findOne({ userId, key: 'remotive' }).lean()).circuitOpenUntil).toBeNull();
  });

  it('a test is a real call, its result is kept with the time, and a site without a connection has nothing to test', async () => {
    outside.set('https://oauth2.googleapis.com/tokeninfo', () => ({ body: { scope: 'openid email https://www.googleapis.com/auth/gmail.send' } }));
    expect((await post('/accounts/gmail/test').expect(201)).body).toMatchObject({ ok: true, detail: expect.stringContaining('sending only') });
    outside.set('https://oauth2.googleapis.com/tokeninfo', () => ({ status: 400, body: { error: 'invalid_token' } }));
    expect((await post('/accounts/gmail/test').expect(201)).body).toMatchObject({ ok: false, detail: expect.stringContaining('Connect Gmail again') });
    expect((await post('/accounts/database/test').expect(201)).body.ok).toBe(true);
    await post('/accounts/linkedin/test').expect(400);
    await post('/accounts/mcp:nothing/test').expect(400);
    const cards: any[] = (await get('/accounts').expect(200)).body.accounts;
    const of = (k: string) => cards.find((c) => c.id === k);
    expect(of('gmail')).toMatchObject({ testable: true, reads: 'Your email address only', test: { ok: false } });
    expect(of('database')).toMatchObject({ identifier: 'On this computer', test: { ok: true } });
    expect(of('linkedin')).toMatchObject({ testable: false, state: 'assisted', test: null });
    for (const c of cards) expect([c.id, !!c.reads && !!c.acts]).toEqual([c.id, true]);
  });

  it('“keep my data on this computer” switches online AI off everywhere, and gives it back', async () => {
    await post('/settings/ai/providers', { id: 'fixture-online', kind: 'anthropic', label: 'FIXTURE online AI', model: 'fixture', apiKey: 'fixture', enabled: true, allowPersonalData: true }).expect(201);
    const online = ((await get('/settings/safety').expect(200)).body.online as any[]).map((p) => p.label);
    expect(online).toEqual(['FIXTURE online AI']);
    const pid = (await get('/settings/safety')).body.online[0].id;
    await put('/settings/safety', { localOnly: true }).expect(200);
    let asked = 0;
    outside.set('https://api.anthropic.com/', () => { asked++; return { status: 500, body: {} }; });
    expect((await post(`/settings/ai/providers/${pid}/test`).expect(201)).body).toMatchObject({ ok: false, detail: expect.stringContaining('on this computer') });
    expect(asked).toBe(0);
    expect((await get('/accounts')).body.accounts.find((c: any) => c.id === `ai:${pid}`)).toMatchObject({ state: 'not_connected', testable: false, reads: 'Nothing now' });
    await put('/settings/safety', { localOnly: false }).expect(200);
    expect((await get('/accounts')).body.accounts.find((c: any) => c.id === `ai:${pid}`)).toMatchObject({ state: 'connected', reads: 'Job texts and your profile' });
    await del(`/settings/ai/providers/${pid}`).expect(200);
  });

  it('the portfolio page joins repositories and projects; a new one waits for your word, and one you take out is named to nobody', async () => {
    await db.settings.updateOne({ userId }, { githubUsername: 'fixture', githubTokenEnc: app.get(CryptoService).encrypt('fixture-token') });
    outside.set('https://api.github.com/users/fixture/repos', () => ({ body: [{ id: 7, full_name: 'fixture/shop', name: 'shop', description: 'A shop with React and Node.js', html_url: 'https://github.com/fixture/shop', private: false, fork: false, archived: false, topics: [], stargazers_count: 4, pushed_at: ago(48).toISOString(), default_branch: 'main' }] }));
    outside.set('https://api.github.com/repos/', (_i, u) => (u.endsWith('/languages') ? { body: { TypeScript: 900, CSS: 100 } } : { status: 404, body: {} }));
    outside.set('https://api.github.com/graphql', () => ({ body: { data: { user: { contributionsCollection: { contributionCalendar: { totalContributions: 12, weeks: [{ contributionDays: [{ date: '2026-05-01', contributionCount: 5 }, { date: '2026-06-01', contributionCount: 7 }] }] } } } } } }));
    expect((await post('/github/sync', {}).expect(201)).body.synced).toBe(1);
    let o = (await get('/portfolio/overview').expect(200)).body;
    expect(o).toMatchObject({ github: { username: 'fixture', repos: 1 }, activity: { total: 12, months: [{ month: '2026-05', n: 5 }, { month: '2026-06', n: 7 }] }, activeRepos: 1 });
    expect(o.languages[0]).toEqual({ name: 'TypeScript', pct: 90 });
    const repoId = o.projects[0].repoId;
    expect(o.projects[0]).toMatchObject({ name: 'shop', stars: 4, use: 'off', entry: null });
    const u = (await put('/portfolio/use', { repoId, use: true }).expect(200)).body;
    expect(u.use).toBe('confirm');
    await post('/profile/items/verify', { ids: [u.projectId], state: 'user' }).expect(201);
    expect((await put('/portfolio/use', { repoId, use: true }).expect(200)).body.use).toBe('on');
    const job = (await post('/jobs/import', { title: 'React developer', company: 'FIXTURE Portfolio', description: 'We need React and Node.js. TypeScript is a plus.' }).expect(201)).body;
    const jobId = job._id ?? job.job?._id ?? job.id;
    expect((await get(`/portfolio/for-job/${jobId}`).expect(200)).body.projects.map((p: any) => p.title)).toEqual(['shop']);
    expect((await get(`/job-matches/${jobId}`).expect(200)).body.result.relevantProjects.map((p: any) => p.name)).toEqual(['shop']);
    expect((await put('/portfolio/use', { repoId, projectId: u.projectId, use: false }).expect(200)).body.use).toBe('off');
    expect((await get(`/portfolio/for-job/${jobId}`).expect(200)).body.projects).toEqual([]);
    expect((await get(`/job-matches/${jobId}`).expect(200)).body.result.relevantProjects).toEqual([]);
    await post('/skills', { type: 'skill', title: 'Go', verification: 'user' }).expect(201);
    const v = (await post('/resumes/versions/from-profile', {}).expect(201)).body;
    expect(v.content.projectIds).toEqual([]);
    // A draft for the site and back.
    const e = (await post('/portfolio/items', { repoId }).expect(201)).body;
    o = (await get('/portfolio/overview').expect(200)).body;
    expect(o.projects[0].entry).toEqual({ id: e._id, status: 'draft' });
    expect(o.site).toMatchObject({ drafts: 1, ready: 0 });
    await del(`/portfolio/items/${e._id}`).expect(200);
    expect((await get('/portfolio/overview')).body.projects[0].entry).toBeNull();
    await put('/portfolio/use', { projectId: String(id()), use: true }).expect(404);
    await put('/portfolio/use', { use: true }).expect(400);
  });

  it('skills are grouped, and the core ones are those a role or project shows', async () => {
    await post('/skills', { type: 'skill', title: 'React', verification: 'verified' });
    await post('/profile/items', { type: 'experience', title: 'Developer', organization: 'FIXTURE', bullets: ['Built screens in React.js'], verification: 'user' }).expect(201);
    await post('/skills', { type: 'skill', title: 'Kafka', verification: 'user' });
    const all = ((await get('/profile/skill-groups').expect(200)).body as any[]).flatMap((g) => g.skills);
    expect(all.find((s) => s.title === 'React.js')).toMatchObject({ core: true });
    expect(all.find((s) => s.title === 'Kafka')).toMatchObject({ core: false, proof: 0 });
  });

  it('insights count what was found, sent and answered, by the way it went out, without a percentage below ten', async () => {
    const base = { userId, title: 'Dev', company: 'FIXTURE', appliedAt: ago(24 * 5) };
    await db.applications.create([
      { ...base, status: 'applied', confirmation: { method: 'email' } },
      { ...base, status: 'interview', confirmation: { method: 'email' }, activity: [{ type: 'status', to: 'interview', at: ago(24) }] },
      { ...base, status: 'applied', confirmation: { method: 'linkedin' } },
      { ...base, status: 'rejected' },
    ]);
    await db.freelance.create([{ userId, title: 'Shop', status: 'discussion', sentAt: ago(48) }, { userId, title: 'App', status: 'proposal_sent', sentAt: ago(48) }]);
    await db.outreach.create([{ userId, channel: 'linkedin_message', status: 'replied', sentAt: ago(10), body: 'x' }]);
    const x = (await get('/analytics?days=30').expect(200)).body;
    expect(x.pipeline).toMatchObject({ threshold: 75, applied: 4, replied: 2, interview: 1, offer: 0 });
    const by = Object.fromEntries(x.channels.rows.map((r: any) => [r.name, [r.sent, r.replied, r.rate.pct]]));
    expect(by).toMatchObject({ Email: [2, 1, null], LinkedIn: [1, 0, null], 'Way not written down': [1, 1, null], 'Freelance proposals': [2, 1, null], 'LinkedIn messages': [1, 1, null] });
    expect(x.channels.tip).toMatch(/Too few/);
    expect(x.interviewsByLane).toMatchObject({ other: 1 });
  });

  it('keeps the freelance rate, the Naukri link and the day it was updated, and refuses a link that is none', async () => {
    const day = '2026-12-01T00:00:00.000Z';
    await put('/profile', { links: { naukri: 'https://www.naukri.com/mnjuser/profile' }, naukriUpdatedAt: day, preferences: { freelanceRate: 1500, freelanceCurrency: 'INR' } }).expect(200);
    const p = (await get('/profile').expect(200)).body;
    expect(p.profile ?? p).toMatchObject({ links: { naukri: 'https://www.naukri.com/mnjuser/profile' }, naukriUpdatedAt: day, preferences: { freelanceRate: 1500 } });
    await put('/profile', { links: { naukri: 'not a link' } }).expect(400);
    void patch;
  });
});
