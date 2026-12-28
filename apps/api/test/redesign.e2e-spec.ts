/**
 * CareerOS redesign (e2e): the daily scan, lanes, Discover filters, saved searches, bulk work, the Today page and the daily email.
 * Real MongoDB (database careeros_redesign_e2e). Google is a FAKE (mocked fetch); all data are FIXTURES.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import request from 'supertest';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_redesign_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-redesign`;

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');
const { JobsService } = load('../dist/modules/jobs/jobs.js');
const { CryptoService } = load('../dist/common/crypto.service.js');
const { AutomationRunner } = load('../dist/modules/automation/automation.js');

const ago = (h: number) => new Date(Date.now() - h * 3600_000);

describe('CareerOS redesign (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let userId = '';
  let db: any;
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const put = (url: string, body: object) => agent.put(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const del = (url: string) => agent.delete(`/api/v1${url}`).set('x-csrf-token', csrf);
  const get = (url: string) => agent.get(`/api/v1${url}`);
  const raw = (id: string, title: string, extra: object = {}) => ({ externalId: id, url: `https://jobs.fixture.example/${id}`, title, company: `FIXTURE ${id}`, location: 'Remote', remote: true, description: `${title}. We need React and Node.js.`, postedAt: ago(5), ...extra });
  const ingest = (rows: object[], rules?: object) => app.get(JobsService).ingest(userId, rows, 'remotive', 'Remotive', rules);

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    app = await createApp();
    await app.init();
    db = app.get(DbService);
    agent = request.agent(app.getHttpServer());
    const r = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Person', email: 'redesign@example.com', password: 'Correct-Horse-9-Battery' }).expect(201)).body;
    csrf = r.csrfToken;
    userId = String((await db.users.findOne({ email: 'redesign@example.com' }).lean())._id);
    for (const title of ['React', 'Node.js', 'MongoDB']) await post('/skills', { type: 'skill', title, verification: 'verified' }).expect(201);
  });
  afterAll(async () => {
    await app?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  it('a scan leaves out what the rules say and counts it, and never touches a listing already saved', async () => {
    const rules = { skipWords: ['PHP only'], maxYears: 5, postedWithinDays: 7 };
    const r = await ingest([
      raw('keep', 'React developer'),
      raw('word', 'Web developer', { description: 'PHP only, on site.' }),
      raw('years', 'Architect', { description: 'You bring 12+ years of experience with React.' }),
      raw('old', 'Old post', { postedAt: ago(24 * 20) }),
      raw('silent', 'Designer', { postedAt: null, description: 'React and design.' }),
    ], rules);
    expect({ created: r.created, filtered: r.filtered }).toEqual({ created: 2, filtered: 3 });
    const again = await ingest([raw('keep', 'React developer', { postedAt: ago(24 * 20) })], rules);
    expect({ updated: again.updated, filtered: again.filtered }).toEqual({ updated: 1, filtered: 0 });
  });

  it('Discover counts each lane under the same filters, and can hide what was applied to', async () => {
    await ingest([
      raw('local', 'Local developer', { location: 'Ahmedabad, Gujarat, India', remote: false }),
      raw('gig', 'Build a shop', { kind: 'freelance', budget: '₹60,000 fixed', authorName: 'Asha Rao', description: 'Looking for a React and Node.js developer. 3 weeks.' }),
      raw('senior', 'Senior developer', { description: 'We ask for 9+ years of experience with React.' }),
    ]);
    await post('/job-matches/recompute', { force: true }).expect(201);
    const all = (await get('/jobs?counts=true&limit=50').expect(200)).body;
    expect(all.total).toBe(5);
    expect(Object.values(all.lanes as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(5);
    expect(all.lanes.local).toBe(1);
    expect(all.lanes.freelance).toBe(1);
    const lead = (await get('/jobs?lane=freelance&counts=true').expect(200)).body;
    expect(lead.items.map((j: any) => [j.title, j.lane])).toEqual([['Build a shop', 'freelance']]);
    expect(lead.lanes).toEqual(all.lanes);
    expect((await get('/jobs?maxYears=5&limit=50').expect(200)).body.items.map((j: any) => j.title)).not.toContain('Senior developer');
    const target = all.items.find((j: any) => j.title === 'Local developer')._id;
    const made = (await post(`/applications/from-job/${target}`).expect(201)).body;
    expect((await get('/jobs?hideApplied=true&limit=50').expect(200)).body.total).toBe(5);
    await db.applications.updateOne({ _id: made._id }, { status: 'applied', appliedAt: new Date() });
    const hidden = (await get('/jobs?hideApplied=true&counts=true&limit=50').expect(200)).body;
    expect(hidden.total).toBe(4);
    expect(hidden.lanes.local).toBe(0);
    expect((await get('/jobs?lane=local').expect(200)).body.items[0].application).toMatchObject({ status: 'applied' });
    await get('/jobs?lane=somewhere').expect(400);
  });

  it('says how many openings only the lowest score leaves out, under the same filters', async () => {
    const all = (await get('/jobs?counts=true&limit=50').expect(200)).body;
    const scored = await db.matches.find({ userId, jobId: { $in: all.items.map((j: any) => j._id) }, score: { $ne: null } }).lean();
    expect(all).not.toHaveProperty('below');
    const high = (await get('/jobs?counts=true&limit=50&minScore=100').expect(200)).body;
    expect(high.below).toBe(all.total - high.total);
    expect(high.below).toBeGreaterThan(0);
    // A post without a score is not a low one: it stays in the list and is not counted as left out.
    const kept = (await get('/jobs?counts=true&limit=50&minScore=100&unscored=true').expect(200)).body;
    expect(kept.below).toBe(scored.filter((m: any) => m.score < 100).length);
    const lane = (await get('/jobs?counts=true&limit=50&minScore=100&lane=freelance').expect(200)).body;
    expect(lane.below + lane.total).toBe((await get('/jobs?lane=freelance&limit=50').expect(200)).body.total);
  });

  it('an opening is hidden, or deleted for good when no record of yours uses it', async () => {
    await ingest([raw('extra', 'Listing nobody needs')]);
    const list = (await get('/jobs?limit=50').expect(200)).body.items;
    const [free, held] = [list.find((j: any) => j.title === 'Listing nobody needs'), list.find((j: any) => j.title === 'Local developer')];
    await del(`/jobs/${free._id}`).expect(200);
    expect(await db.jobs.findOne({ _id: free._id }).lean()).toMatchObject({ hidden: true });
    await del(`/jobs/${free._id}?forever=true`).expect(200);
    expect(await db.jobs.exists({ _id: free._id })).toBeNull();
    expect(await db.matches.exists({ jobId: free._id })).toBeNull();
    await get(`/jobs/${free._id}`).expect(404);
    expect((await del(`/jobs/${held._id}?forever=true`).expect(409)).body).toMatchObject({ code: 'JOB_IN_USE' });
    expect(await db.jobs.exists({ _id: held._id })).not.toBeNull();
  });

  it('saved searches keep their filters and count only what is new since the last look', async () => {
    const s = (await post('/jobs/searches', { name: 'Remote React', params: { lane: 'remote', q: 'react', minScore: 10 } }).expect(201)).body;
    expect((await get('/jobs/searches').expect(200)).body).toEqual([{ id: s.id, name: 'Remote React', params: { lane: 'remote', q: 'react', minScore: '10' }, fresh: 0 }]);
    await db.savedSearches.updateOne({ _id: s.id }, { openedAt: ago(1) });
    expect((await get('/jobs/searches').expect(200)).body[0].fresh).toBeGreaterThan(0);
    await post(`/jobs/searches/${s.id}/open`).expect(201);
    expect((await get('/jobs/searches').expect(200)).body[0].fresh).toBe(0);
    await post('/jobs/searches', { name: 'Bad', params: { $where: 'x' } }).expect(400);
    await del(`/jobs/searches/${s.id}`).expect(200);
    expect((await get('/jobs/searches').expect(200)).body).toEqual([]);
  });

  it('bulk work saves several jobs, and writes one draft per job without sending or repeating anything', async () => {
    const items = (await get('/jobs?limit=50').expect(200)).body.items as any[];
    const id = (t: string) => items.find((j) => j.title === t)._id;
    expect((await post('/jobs/bulk', { ids: [id('React developer'), id('Designer')], action: 'save' }).expect(201)).body).toEqual({ changed: 2 });
    expect((await get('/jobs?saved=true').expect(200)).body.total).toBe(2);
    const r = (await post('/outreach/bulk', { jobIds: [id('React developer'), id('Build a shop')] }).expect(201)).body;
    expect(r.results.map((x: any) => [x.title, x.state])).toEqual([['React developer', 'drafted'], ['Build a shop', 'drafted']]);
    const drafts: any[] = await db.outreach.find({ userId }).lean();
    expect(drafts.map((d) => [d.messageType, d.status]).sort()).toEqual([['job_specific', 'draft'], ['lead_dm', 'draft']]);
    const dm = drafts.find((d) => d.messageType === 'lead_dm');
    expect(dm.body).toMatch(/^Hi Asha,/);
    expect(dm.body).not.toMatch(/₹|60,000/);
    expect(r.results[0].applicationId).toBeTruthy();
    expect(r.results[1].applicationId).toBeNull();
    const twice = (await post('/outreach/bulk', { jobIds: [id('React developer')] }).expect(201)).body;
    expect(twice.results[0]).toMatchObject({ state: 'exists', note: 'A draft is already waiting.' });
    expect(await db.outreach.countDocuments({ userId })).toBe(2);
    await post('/outreach/bulk', { jobIds: Array(11).fill(id('Designer')) }).expect(400);
  });

  it('a job page lists what the post asks for next to what your records show, and how to apply', async () => {
    const j = (await get('/jobs?limit=50').expect(200)).body.items.find((x: any) => x.title === 'React developer');
    const r = (await get(`/job-matches/${j._id}/insights`).expect(200)).body;
    const react = r.requirements.find((x: any) => /^React/.test(x.name));
    expect(react).toMatchObject({ kind: 'skill', state: 'yes', evidence: 'On your profile, no work shows it yet' });
    expect(r.requirements.some((x: any) => x.kind === 'place')).toBe(true);
    expect(r.resume).toBeNull();
    expect(r.apply).toHaveProperty('email');
    const v = (await post('/resumes/versions', { name: 'FIXTURE resume', summary: 'React work', skills: [], experienceIds: [], projectIds: [], educationIds: [] }).expect(201)).body;
    await db.resumes.create({ userId, kind: 'version', name: 'FIXTURE for another job', status: 'approved', jobId: '0123456789abcdef01234567', content: { summary: 'x', skills: [], experienceIds: [], projectIds: [], educationIds: [] } });
    const again = (await get(`/job-matches/${j._id}/insights`).expect(200)).body.resume;
    expect(again).toMatchObject({ id: String(v._id), name: 'FIXTURE resume', forThisJob: false });
    expect(again.found).toContain(react.name);
    expect(again.found.length + again.missing.length).toBe(again.total);
  });

  it('a public comment is one of the message types and holds no name or link', async () => {
    const lead = (await get('/jobs?lane=freelance').expect(200)).body.items[0];
    const r = (await post('/messages/compose', { type: 'post_comment', jobId: lead._id, useAi: false }).expect(201)).body;
    expect(r.variants[0].body).toMatch(/^Interested\. I work with .*React/);
    expect(r.variants[0].body).not.toMatch(/https?:|FIXTURE Person/);
    expect(r.send.via).toBe('copy');
  });

  it('freelance leads show what the post says, where the client is, and what you already did', async () => {
    const all = (await get('/jobs/leads').expect(200)).body;
    expect(all.items.length).toBe(all.counts.all);
    const shop = all.items.find((x: any) => x.title === 'Build a shop');
    expect(shop).toMatchObject({ contacted: false, record: null });
    expect(shop.drafts.lead_dm).toMatch(/^[a-f0-9]{24}$/);
    await db.jobs.updateOne({ _id: shop._id }, { $set: { location: 'Bengaluru, India', budget: null, salaryText: null, description: 'Build a shop. Budget ₹60-80k fixed, 3-4 weeks. Email owner@client.example' } });
    const now = (await get('/jobs/leads?view=home').expect(200)).body;
    expect(now.items[0]).toMatchObject({ title: 'Build a shop', budget: '₹60-80k fixed', duration: '3-4 weeks', email: 'owner@client.example', home: true });
    const record = (await post('/freelance', { jobId: shop._id }).expect(201)).body;
    await agent.patch(`/api/v1/outreach/${shop.drafts.lead_dm}`).set('x-csrf-token', csrf).send({ status: 'approved' }).expect(200);
    await post(`/outreach/${shop.drafts.lead_dm}/mark-sent`).expect(201);
    expect(await db.freelance.findById(record._id).lean()).toMatchObject({ status: 'contacted' });
    expect((await get('/jobs/leads?view=contacted').expect(200)).body.counts).toMatchObject({ contacted: 1 });
    await post('/jobs/bulk', { ids: [shop._id], action: 'hide' }).expect(201);
    const hidden = (await get(`/jobs/leads?view=hidden&open=${shop._id}`).expect(200)).body;
    expect([hidden.counts.all, hidden.counts.hidden, hidden.picked.title]).toEqual([all.counts.all - 1, 1, 'Build a shop']);
    await post('/jobs/bulk', { ids: [shop._id], action: 'unhide' }).expect(201);
    await get('/jobs/leads?view=x').expect(400);
  });

  it('one project listed for several places is one lead', async () => {
    const before = (await get('/jobs/leads').expect(200)).body.counts.all;
    await ingest(['Poland', 'Serbia', 'Estonia'].map((place, i) => raw(`multi${i}`, 'Same project', { kind: 'freelance', company: 'FIXTURE Agency', location: place, description: `React project in ${place}. ${'x'.repeat(i * 40)}` })));
    const now = (await get('/jobs/leads').expect(200)).body;
    expect(now.counts.all).toBe(before + 1);
    const lead = now.items.find((x: any) => x.title === 'Same project');
    expect([lead.ids.length, lead.places.length]).toEqual([3, 2]);
    expect((await get(`/jobs/leads?open=${lead.ids[2]}`).expect(200)).body.picked._id).toBe(lead._id);
    await post('/jobs/bulk', { ids: lead.ids, action: 'hide' }).expect(201);
    expect((await get('/jobs/leads').expect(200)).body.counts).toMatchObject({ all: before, hidden: 1 });
  });

  it('Today shows new matches by lane, the last scan by source, applications this week and people who wait for an answer', async () => {
    await put('/settings/notifications', { inApp: true, browser: false, highMatchThreshold: 10, types: {} }).expect(200);
    await db.searches.create({ userId, status: 'partial', mode: 'full', trigger: 'automation', startedAt: ago(1), finishedAt: new Date(), perSource: [{ source: 'remotive', fetched: 9, created: 5, duplicates: 2, filtered: 3 }, { source: 'jobicy', fetched: 0, error: 'HTTP 503' }], totals: { fetched: 9, created: 5, duplicates: 2, filtered: 3 } });
    const c = (await post('/contacts', { name: 'Mira Fixture', company: 'FIXTURE Studio', category: 'client' }).expect(201)).body;
    await db.recruiters.updateOne({ _id: c._id }, { $push: { communications: { $each: [{ occurredAt: ago(30), direction: 'outbound', channel: 'email', summary: 'Hello' }, { occurredAt: ago(3), direction: 'inbound', channel: 'email', summary: 'When can we talk?' }] } } });
    const t = (await get('/home/today').expect(200)).body;
    expect(t.threshold).toBe(10);
    expect(t.newMatches.lanes.freelance).toBe(1);
    expect(t.newMatches.total).toBe(Object.values(t.newMatches.lanes as Record<string, number>).reduce((a, b) => a + b, 0));
    expect(t.lanes.map((l: any) => l.lane)).toEqual(['local', 'remote', 'freelance']);
    expect(t.lanes[2]).toMatchObject({ fresh: true, new: 1 });
    expect(t.applied).toEqual({ total: 1, by: [{ channel: 'Remotive', n: 1 }] });
    expect(t.replies.items).toMatchObject([{ name: 'Mira Fixture', category: 'client', summary: 'When can we talk?' }]);
    expect(t.scan).toMatchObject({ status: 'partial', checked: 9, created: 5, duplicates: 2, filtered: 3 });
    expect(t.scan.sources).toMatchObject([{ label: 'Remotive', checked: 9, state: 'read' }, { state: 'failed', note: 'HTTP 503' }]);
    expect((await get('/home/nav').expect(200)).body).toMatchObject({ newLeads: 1, newJobs: t.newMatches.total - 1 });
    const waiting = async () => (await get('/dashboard/briefing').expect(200)).body.items.filter((i: any) => i.kind === 'reply');
    expect(await waiting()).toMatchObject([{ title: 'Reply to Mira Fixture', detail: 'FIXTURE Studio · When can we talk?', link: `/inbox?open=${encodeURIComponent(`c:${c._id}`)}` }]);
    // An answer takes the person off the list.
    await db.recruiters.updateOne({ _id: c._id }, { $push: { communications: { occurredAt: new Date(), direction: 'outbound', channel: 'email', summary: 'Tomorrow' } } });
    expect((await get('/home/today').expect(200)).body.replies.total).toBe(0);
    expect(await waiting()).toEqual([]);
  });

  it('something due can be ticked off once, and only what has an end', async () => {
    const a: any = await db.applications.findOne({ userId, status: 'applied' }).lean();
    await db.applications.updateOne({ _id: a._id }, { followUpAt: ago(24) });
    const due = (await get('/dashboard/briefing').expect(200)).body.items.find((i: any) => i.id === `application:${a._id}`);
    expect(due).toMatchObject({ when: 'overdue', tick: true });
    await post('/home/done', { id: due.id }).expect(201);
    expect((await get('/dashboard/briefing').expect(200)).body.items.some((i: any) => i.id === due.id)).toBe(false);
    expect((await db.applications.findOne({ _id: a._id }).lean()).activity.at(-1)).toMatchObject({ type: 'follow_up', note: 'Follow-up done' });
    await post('/home/done', { id: `interview:${a._id}` }).expect(400);
    await post('/home/done', { id: `contact:${'0'.repeat(24)}` }).expect(404);
  });

  it('the scan page reads and writes the two schedule rules, pauses both, and keeps phrases and rules', async () => {
    const before = (await get('/automation/scan').expect(200)).body;
    expect(before).toMatchObject({ paused: false, schedule: { time: '08:00', daysOff: [], recheckEvery: 1, recheckUntil: 20 }, minMatchScore: 60, rules: { skipWords: [], maxYears: null } });
    const saved = (await put('/automation/scan', { schedule: { time: '07:30', daysOff: [0], recheckEvery: 3, recheckUntil: 21 }, titles: ['Ward nurse'], tiers: [4, 1], minMatchScore: 70, rules: { skipWords: ['night shift'], maxYears: 6, postedWithinDays: 14 } }).expect(200)).body;
    expect(saved).toMatchObject({ schedule: { time: '07:30', daysOff: [0], recheckEvery: 3, recheckUntil: 19 }, titles: ['Ward nurse'], minMatchScore: 70, rules: { skipWords: ['night shift'], maxYears: 6 } });
    expect(saved.lanes.map((l: any) => l.tier)).toEqual([4, 1]);
    await put('/automation/scan', { tiers: [1, 1] }).expect(400);
    const rules: any[] = (await get('/automation/rules').expect(200)).body;
    expect(rules.find((r) => r.task === 'full_scan').cron).toBe('30 7 * * 1,2,3,4,5,6');
    expect(rules.filter((r) => ['full_scan', 'incremental_scan'].includes(r.task))).toHaveLength(2);
    expect((await put('/automation/scan', { paused: true }).expect(200)).body).toMatchObject({ paused: true, nextRunAt: null, schedule: { recheckEvery: 3 } });
    expect((await get('/home/nav').expect(200)).body.nextScan).toBeNull();
    await put('/automation/scan', { schedule: { time: '07:30', daysOff: [], recheckEvery: 0, recheckUntil: 21 } }).expect(200);
    // Switched off stays off when the scans start again.
    expect((await put('/automation/scan', { paused: false }).expect(200)).body).toMatchObject({ paused: false, schedule: { recheckEvery: 0 } });
    await put('/automation/scan', { schedule: { time: '25:00', daysOff: [], recheckEvery: 0, recheckUntil: 21 } }).expect(400);
    await put('/automation/scan', { titles: [] }).expect(400);
  });

  it('the daily email needs Gmail and your yes, goes to your own address only, and stops when the account changes', async () => {
    await put('/automation/scan', { digest: { on: true, time: '09:00' } }).expect(400);
    const connect = (email: string) => db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { $set: { status: 'connected', email, tokenEnc: app.get(CryptoService).encrypt(JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600_000 })) } }, { upsert: true });
    await connect('me@fixture.example');
    expect((await put('/automation/scan', { digest: { on: true, time: '09:15' } }).expect(200)).body.digest).toMatchObject({ on: true, time: '09:15', to: 'me@fixture.example' });
    const rule: any = await db.rules.findOne({ userId, task: 'email_digest' }).lean();
    const real = globalThis.fetch;
    const mails: string[] = [];
    globalThis.fetch = (async (u: any, init: any) => {
      if (!String(u).startsWith('https://gmail.googleapis.com/')) return real(u, init);
      mails.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString());
      return new Response(JSON.stringify({ id: 'g1' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const run = await app.get(AutomationRunner).execute({ ruleId: String(rule._id), userId, trigger: 'manual' });
      expect(run.result).toMatchObject({ emailed: 'me@fixture.example' });
      expect(mails).toHaveLength(1);
      expect(mails[0]).toMatch(/^To: me@fixture\.example\r?$/m);
      expect(mails[0]).not.toMatch(/^(Cc|Bcc):/m);
      await connect('other@fixture.example');
      await expect(app.get(AutomationRunner).execute({ ruleId: String(rule._id), userId, trigger: 'manual' })).rejects.toThrow(/another Gmail account/);
      expect((await put('/automation/scan', { digest: { on: false, time: '09:15' } }).expect(200)).body.digest.on).toBe(false);
      await expect(app.get(AutomationRunner).execute({ ruleId: String(rule._id), userId, trigger: 'manual' })).rejects.toThrow(/switched off/);
      expect(mails).toHaveLength(1);
    } finally {
      globalThis.fetch = real;
    }
  });
});
