/**
 * CareerOS redesign R5 (e2e): target companies, contacts with merge and undo, freelance leads with proposal versions.
 * Real MongoDB (database careeros_business_e2e). Gmail is a FAKE; all data are FIXTURES. No email leaves this machine.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import request from 'supertest';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_business_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-business`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');
const { JobsService } = load('../dist/modules/jobs/jobs.js');
const { CryptoService } = load('../dist/common/crypto.service.js');
const { ClientWorkService } = load('../dist/modules/freelance/business.js');

const DAY = 86400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
/** A day of the calendar in the zone of the account, as the app counts it. In UTC this fails between midnight and 05:30 in India. */
const day = (n: number) => new Date(Date.now() + n * DAY).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

describe('CareerOS redesign: companies, contacts and freelance (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let userId = '';
  let db: any;
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const put = (url: string, body: object) => agent.put(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const patch = (url: string, body: object) => agent.patch(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const get = (url: string) => agent.get(`/api/v1${url}`);
  const bytes = (r: request.Test) => r.buffer(true).parse((res, cb) => { const xs: Buffer[] = []; res.on('data', (c: Buffer) => xs.push(c)); res.on('end', () => cb(null, Buffer.concat(xs))); });
  const mails: string[] = [];
  const realFetch = globalThis.fetch;
  const fakeGoogle = (async (u: any, init: any) => {
    if (!String(u).startsWith('https://gmail.googleapis.com/')) return realFetch(u, init);
    mails.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString());
    return new Response(JSON.stringify({ id: `g${mails.length}`, threadId: `t${mails.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const connect = () => db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { $set: { status: 'connected', email: 'me@fixture.example', scopes: [], tokenEnc: app.get(CryptoService).encrypt(JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600_000 })) } }, { upsert: true });
  const raw = (id: string, title: string, extra: object = {}) => ({ externalId: id, url: `https://jobs.fixture.example/${id}`, title, company: 'FIXTURE Kaveri Tech', location: 'Remote', remote: true, description: `${title}. We need React, Node.js and MongoDB. Kafka is required.`, postedAt: ago(5), ...extra });
  const other = async () => {
    const a = request.agent(app.getHttpServer());
    const t = (await a.post('/api/v1/auth/register').send({ name: 'FIXTURE Other', email: `other${Date.now()}@example.com`, password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    return { get: (u: string) => a.get(`/api/v1${u}`), post: (u: string, b: object = {}) => a.post(`/api/v1${u}`).set('x-csrf-token', t).send(b) };
  };

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    app = await createApp();
    await app.init();
    db = app.get(DbService);
    globalThis.fetch = fakeGoogle;
    agent = request.agent(app.getHttpServer());
    csrf = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Person', email: 'business@example.com', password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    userId = String((await db.users.findOne({ email: 'business@example.com' }).lean())._id);
    await put('/profile', { fullName: 'FIXTURE Person', headline: 'Web developer', email: 'business@example.com', location: 'Pune, India', preferences: { timezone: 'Asia/Kolkata', targetTitles: ['Full Stack Developer'], minMatchScore: 40 } }).expect(200);
    for (const title of ['React', 'Node.js', 'MongoDB']) await post('/skills', { type: 'skill', title, verification: 'verified' }).expect(201);
    await post('/profile/items', { type: 'project', title: 'Orders API', description: 'An API for orders.', skills: ['Node.js', 'MongoDB'], verification: 'verified' }).expect(201);
    await app.get(JobsService).ingest(userId, [raw('k1', 'Full Stack Developer'), raw('k2', 'Node.js Developer'), raw('k3', 'React Developer', { postedAt: ago(20) }), raw('s1', 'Full Stack Developer (shop)', { company: 'FIXTURE Small Shop' })], 'remotive', 'Remotive');
    await post('/job-matches/recompute', { force: true }).expect(201);
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await app?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  let company = '';
  describe('target companies', () => {
    it('suggests a company from three fitting roles in 60 days; the others stay in the longer list', async () => {
      const xs = (await get('/companies/suggestions').expect(200)).body;
      expect(xs.find((x: any) => x.name === 'FIXTURE Kaveri Tech')).toMatchObject({ openRoles: 3, recentFits: 3, suggested: true });
      expect(xs.find((x: any) => x.name === 'FIXTURE Small Shop')).toMatchObject({ openRoles: 1, suggested: false });
      // Old posts do not count, and roles that closed since still show how often the company hires.
      await db.jobs.updateOne({ userId, title: 'React Developer' }, { $set: { postedAt: ago(70) } });
      expect((await get('/companies/suggestions')).body.find((x: any) => x.name === 'FIXTURE Kaveri Tech').suggested).toBe(false);
      await db.jobs.updateOne({ userId, title: 'React Developer' }, { $set: { postedAt: ago(20), status: 'expired' } });
      expect((await get('/companies/suggestions')).body.find((x: any) => x.name === 'FIXTURE Kaveri Tech')).toMatchObject({ openRoles: 2, recentFits: 3, suggested: true });
    });

    it('the list shows the stack from posts and one next step from real records', async () => {
      company = (await post('/companies', { name: 'FIXTURE Kaveri Tech', headquarters: 'Gandhinagar', industry: 'Fintech' }).expect(201)).body._id;
      const row = async () => (await get('/companies').expect(200)).body.find((c: any) => c._id === company);
      const first = await row();
      expect(first).toMatchObject({ postsSeen: 3, openRoles: 2, fittingRoles: 2, lookedAt: null, nextStep: { kind: 'apply', href: expect.stringMatching(/^\/job\//) } });
      expect(first.stack).toEqual(['Kafka', 'MongoDB', 'Node.js']); // each in 3 of 3 posts, so by name
      expect(first.stack).toHaveLength(3);
      // An interview comes before everything else.
      const app1 = (await post('/applications', { title: 'Full Stack Developer', company: 'FIXTURE Kaveri Tech', status: 'interview' }).expect(201)).body;
      const iv = (await post('/interviews', { applicationId: app1._id, type: 'technical', scheduledAt: new Date(Date.now() + 2 * DAY).toISOString() }).expect(201)).body;
      expect((await row()).nextStep).toMatchObject({ kind: 'interview', text: 'Prepare: Technical interview', href: `/interviews/${iv._id}` });
      await patch(`/interviews/${iv._id}`, { outcome: 'passed' }).expect(200);
      expect((await row()).nextStep.kind).not.toBe('interview');
      // An interview noted without an application counts through the company’s name, and only for that company.
      const solo = (await post('/interviews', { company: 'fixture kaveri tech', title: 'Backend talk', type: 'hr', scheduledAt: new Date(Date.now() + DAY).toISOString() }).expect(201)).body;
      await post('/interviews', { company: 'FIXTURE Somewhere Else', title: 'Another talk', type: 'hr', scheduledAt: new Date(Date.now() + DAY).toISOString() }).expect(201);
      expect((await row()).nextStep).toMatchObject({ kind: 'interview', href: `/interviews/${solo._id}` });
      expect((await get(`/companies/${company}`)).body.interviews.map((i: any) => i.id ?? i._id)).toContain(solo._id);
      await patch(`/interviews/${solo._id}`, { outcome: 'passed' }).expect(200);
      await post(`/companies/${company}/stage`, { stage: 'not_interested' }).expect(201);
      expect((await row()).nextStep).toBeNull();
      await post(`/companies/${company}/stage`, { stage: 'interviewing' }).expect(201);
    });

    it('the page has an interview angle from kept notes, posts and confirmed work, and says which roles are in the pipeline', async () => {
      await post(`/companies/${company}/research`, { topic: 'technology', text: 'They moved from a PHP monolith to NestJS. It took a year.', sourceUrl: 'https://kaveri.fixture.example/blog' }).expect(201);
      const job = await db.jobs.findOne({ userId, title: 'Node.js Developer' }).lean();
      const a = (await post('/applications', { jobId: String(job._id), title: job.title, company: job.company }).expect(201)).body;
      const c = (await get(`/companies/${company}`).expect(200)).body;
      expect(c.angle.find((p: any) => p.kind === 'show')).toMatchObject({ text: expect.stringMatching(/^Bring “Orders API”: it shows .*MongoDB/), ref: { kind: 'project' } });
      expect(c.angle.find((p: any) => p.kind === 'prepare')).toMatchObject({ text: expect.stringContaining('Kafka'), basis: 'named in 3 of 3 posts seen' });
      expect(c.angle.find((p: any) => p.kind === 'ask')).toMatchObject({ text: 'Ask about this: “They moved from a PHP monolith to NestJS.”', url: 'https://kaveri.fixture.example/blog' });
      expect(c.openRoles.find((j: any) => j._id === String(job._id))).toMatchObject({ applicationId: a._id, fits: true });
      expect(c.openRoles.find((j: any) => j.title === 'Full Stack Developer').applicationId).toBeNull();
      expect(c.trend).toHaveLength(6);
    });
  });

  describe('contacts', () => {
    let asha = '';
    let twin = '';
    let ben = '';
    it('a double click adds one person; the pills count categories and what is due today', async () => {
      const body = { name: 'Asha FIXTURE Rao', company: 'FIXTURE Kaveri Tech', role: 'Talent partner', category: 'recruiter', tags: ['warm'] };
      const two = await Promise.all([post('/contacts', body), post('/contacts', body)]);
      expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
      asha = two.find((r) => r.status === 201)!.body._id;
      ben = (await post('/contacts', { name: 'Ben FIXTURE', category: 'mentor', nextFollowUpAt: new Date(Date.now() + 60_000).toISOString() }).expect(201)).body._id;
      await post(`/contacts/${asha}/communications`, { channel: 'call', direction: 'outbound', summary: 'First call' }).expect(201);
      await post(`/contacts/${asha}/communications`, { channel: 'linkedin_message', direction: 'inbound', summary: 'Asked for the notice period' }).expect(201);
      // Due later today counts as due the whole day.
      expect((await get('/contacts/summary').expect(200)).body).toMatchObject({ total: 2, due: 1, categories: { recruiter: 1, mentor: 1, client: 0 } });
      expect((await get('/contacts?followUpDue=true').expect(200)).body.items.map((x: any) => x._id)).toEqual([ben]);
      const row = (await get('/contacts').expect(200)).body.items.find((x: any) => x._id === asha);
      expect(row).toMatchObject({ lastChannel: 'linkedin_message', lastDirection: 'inbound', linked: { applications: 0, leads: 0, projects: 0 } });
      expect(row.communications).toBeUndefined();
      await patch(`/contacts/${ben}`, { status: 'do_not_contact' }).expect(200);
      expect((await get('/contacts/summary')).body.due).toBe(0);
    });

    it('names in other scripts are not taken for one another', async () => {
      await post('/contacts', { name: 'आशा राव', company: 'FIXTURE Script Co' }).expect(201);
      await post('/contacts', { name: 'Иван Петров', company: 'FIXTURE Script Co' }).expect(201);
      await post('/contacts', { name: 'Иван Петров', company: 'FIXTURE Script Co' }).expect(409);
    });

    it('offers likely duplicates, and not again once you said they are two people', async () => {
      twin = (await post('/contacts', { name: 'Asha FIXTURE Rao (Kaveri)', email: 'asha@kaveri.fixture.example', role: 'Recruiter', tags: ['fintech'], notes: 'From a post', phone: '+91 98765 43210' }).expect(201)).body._id;
      await patch(`/contacts/${twin}`, { name: 'Asha FIXTURE Rao' }).expect(200);
      const pairs = (await get('/contacts/duplicates').expect(200)).body;
      expect(pairs).toHaveLength(1);
      expect(pairs[0]).toMatchObject({ why: 'Same name; one of them has no company', sure: false });
      expect((await get(`/contacts/duplicates?of=${asha}`).expect(200)).body[0].b._id).toBe(twin);
      expect((await get(`/contacts/duplicates?of=${ben}`).expect(200)).body).toEqual([]);
      await post('/contacts/apart', { a: asha, b: twin }).expect(201);
      expect((await get('/contacts/duplicates')).body).toEqual([]);
      expect((await get(`/contacts/duplicates?of=${twin}`)).body).toEqual([]);
      await db.recruiters.updateOne({ _id: asha }, { $unset: { apartFrom: 1 } });
    });

    let mergeId = '';
    let app1 = '';
    let app2 = '';
    it('a merge fills gaps, keeps your choice, and moves history and links', async () => {
      app1 = (await post('/applications', { title: 'FIXTURE one', company: 'X' }).expect(201)).body._id;
      app2 = (await post('/applications', { title: 'FIXTURE both', company: 'X' }).expect(201)).body._id;
      const oid = (s: string) => new mongoose.Types.ObjectId(s);
      await db.applications.updateOne({ _id: app1 }, { $set: { recruiterIds: [oid(twin)] } });
      await db.applications.updateOne({ _id: app2 }, { $set: { recruiterIds: [oid(asha), oid(twin)] } });
      const lead = (await post('/freelance', { title: 'FIXTURE lead of Asha', contactId: twin }).expect(201)).body._id;
      const msg = await db.outreach.create({ userId, channel: 'email', recruiterId: twin, body: 'x', status: 'draft' });
      await post(`/contacts/${twin}/communications`, { channel: 'email', direction: 'outbound', summary: 'Sent the resume' }).expect(201);
      const p = (await get(`/contacts/merge-preview?keep=${asha}&other=${twin}`).expect(200)).body;
      expect(p.conflicts).toEqual([{ field: 'role', label: 'Role', keep: 'Talent partner', other: 'Recruiter' }]);
      expect(p.adds).toEqual(expect.arrayContaining(['email', 'phone', 'notes', 'tags']));
      expect(p.moves).toEqual({ history: 1, applications: 2, messages: 1, emails: 0, leads: 1, projects: 0 });
      await post(`/contacts/${asha}/merge`, { otherId: twin }).expect(400);
      await post(`/contacts/${asha}/merge`, { otherId: asha, confirm: true }).expect(400);
      const two = await Promise.all([post(`/contacts/${asha}/merge`, { otherId: twin, take: ['role'], confirm: true }), post(`/contacts/${asha}/merge`, { otherId: twin, take: ['role'], confirm: true })]);
      expect(two.map((r) => r.status).sort()).toEqual([201, 404]);
      mergeId = two.find((r) => r.status === 201)!.body.mergeId;
      const c = (await get(`/contacts/${asha}`).expect(200)).body;
      expect(c).toMatchObject({ role: 'Recruiter', company: 'FIXTURE Kaveri Tech', email: 'asha@kaveri.fixture.example', tags: ['warm', 'fintech'], notes: 'From a post' });
      expect(c.communications).toHaveLength(3);
      expect(c.applications.map((a: any) => a._id).sort()).toEqual([app1, app2].sort());
      expect(c.leads.map((l: any) => l._id)).toEqual([lead]);
      expect(c.outreach.map((o: any) => o._id)).toEqual([String(msg._id)]);
      expect((await db.applications.findById(app2).lean()).recruiterIds.map(String)).toEqual([asha]);
      const gone = await get(`/contacts/${twin}`).expect(404);
      expect(gone.body).toMatchObject({ code: 'CONTACT_MERGED', into: asha });
      expect((await get('/contacts/summary')).body.categories.recruiter).toBe(3);
    });

    it('undo brings both back exactly, and keeps what you changed since', async () => {
      await patch(`/contacts/${asha}`, { notes: 'My own new note' }).expect(200);
      await post(`/contacts/${asha}/communications`, { channel: 'call', direction: 'outbound', summary: 'Called after the merge' }).expect(201);
      expect((await get(`/contacts/${asha}/merges`).expect(200)).body).toMatchObject([{ _id: mergeId, otherName: 'Asha FIXTURE Rao' }]);
      const stranger = await other();
      await stranger.post(`/contacts/merges/${mergeId}/undo`).expect(404);
      await post(`/contacts/merges/${mergeId}/undo`).expect(201);
      await post(`/contacts/merges/${mergeId}/undo`).expect(404);
      const a = (await get(`/contacts/${asha}`).expect(200)).body;
      const b = (await get(`/contacts/${twin}`).expect(200)).body;
      expect(a).toMatchObject({ role: 'Talent partner', email: null, tags: ['warm'], notes: 'My own new note' });
      expect(a.communications.map((x: any) => x.summary)).toEqual(expect.arrayContaining(['First call', 'Called after the merge']));
      expect(a.communications.map((x: any) => x.summary)).not.toContain('Sent the resume');
      expect(b).toMatchObject({ role: 'Recruiter', email: 'asha@kaveri.fixture.example', tags: ['fintech'] });
      expect(a.applications.map((x: any) => x._id)).toEqual([app2]);
      expect(b.applications.map((x: any) => x._id).sort()).toEqual([app1, app2].sort());
      expect(b.leads).toHaveLength(1);
      expect(b.outreach).toHaveLength(1);
    });

    it('merges are undone newest first, and Do Not Contact is never lost', async () => {
      const ids: string[] = [];
      for (const [i, status] of ['engaged', 'do_not_contact', 'new'].entries()) ids.push((await post('/contacts', { name: `FIXTURE Chain ${i}`, status, company: `Chain ${i}` }).expect(201)).body._id);
      const m1 = (await post(`/contacts/${ids[0]}/merge`, { otherId: ids[1], confirm: true }).expect(201)).body.mergeId;
      expect((await get(`/contacts/${ids[0]}`)).body.status).toBe('do_not_contact');
      const m2 = (await post(`/contacts/${ids[2]}/merge`, { otherId: ids[0], confirm: true }).expect(201)).body.mergeId;
      expect((await get(`/contacts/${ids[2]}`)).body.status).toBe('do_not_contact');
      await post(`/contacts/merges/${m1}/undo`).expect(409);
      await post(`/contacts/merges/${m2}/undo`).expect(201);
      await post(`/contacts/merges/${m1}/undo`).expect(201);
      expect((await get(`/contacts/${ids[0]}`)).body.status).toBe('engaged');
      expect((await get(`/contacts/${ids[2]}`)).body.status).toBe('new');
    });

    it('another account sees and merges nothing of this', async () => {
      const o = await other();
      expect((await o.get('/contacts/summary').expect(200)).body.total).toBe(0);
      expect((await o.get('/contacts/duplicates').expect(200)).body).toEqual([]);
      await o.get(`/contacts/merge-preview?keep=${asha}&other=${twin}`).expect(404);
      await o.post(`/contacts/${asha}/merge`, { otherId: twin, confirm: true }).expect(404);
      await o.post('/contacts/apart', { a: asha, b: twin }).expect(404);
    });
  });

  describe('freelance', () => {
    let lead = '';
    let client = '';
    const PLAN = {
      scope: { summary: 'An admin dashboard for orders.', inScope: ['Login with three roles', 'Six screens for orders'], deliverables: ['The source code'], outOfScope: ['A mobile app'], assumptions: [], acceptance: 'Dana approves each part', revisions: 2 },
      milestones: [{ title: 'Login and roles', week: 1, sharePct: 30 }, { title: 'Screens', week: 2, sharePct: 40 }, { title: 'Handover', week: 3, sharePct: 30 }],
      currency: 'INR',
      total: 90000,
    };
    const TEXT = 'Hello Dana,\n\nI read your brief about the admin dashboard. I have worked with React and Node.js, and I can start next week. The scope and the milestones are attached.\n\nBest regards,\nFIXTURE Person';
    it('one board: seven stages, every status in one of them', async () => {
      const r = await get('/freelance').expect(200);
      expect(r.body.stages.map((s: any) => s.label)).toEqual(['Lead', 'Contacted', 'Discussion', 'Proposal', 'Negotiation', 'Won / in progress', 'Completed']);
    });

    it('suggests a scope in the client’s own words and names what is open; no price is filled in', async () => {
      client = (await post('/contacts', { name: 'Dana FIXTURE', category: 'client', company: 'FIXTURE B2B' }).expect(201)).body._id;
      lead = (await post('/freelance', { title: 'FIXTURE Ops admin dashboard', client: 'Dana FIXTURE', contactId: client, brief: 'We need a login with three roles and screens for orders, etc.\nThe dashboard should show a few charts.\nYou will hand over the source code.' }).expect(201)).body._id;
      const s = (await post(`/freelance/${lead}/plan/suggest`, { useAi: false }).expect(201)).body;
      expect(s.scope.inScope.join(' ')).toMatch(/login with three roles/);
      expect(s).toMatchObject({ milestones: [], generatedBy: 'rules' });
      const d = (await get(`/freelance/${lead}`).expect(200)).body;
      expect(d).toMatchObject({ version: 0, versions: [], status: 'discovered', contact: { name: 'Dana FIXTURE' }, request: null });
      expect(d.risks.map((r: any) => r.key)).toEqual(expect.arrayContaining(['open_ended', 'no_scope', 'no_milestones', 'no_price']));
    });

    it('each saved change is a version; an older tab cannot overwrite a newer one', async () => {
      let d = (await patch(`/freelance/${lead}`, { plan: { ...PLAN, total: 80000 }, proposal: 'Hello Dana.', baseVersion: 0 }).expect(200)).body;
      expect(d).toMatchObject({ version: 1, status: 'proposal_preparing' });
      d = (await patch(`/freelance/${lead}`, { plan: PLAN, proposal: TEXT, baseVersion: 1 }).expect(200)).body;
      expect(d.version).toBe(2);
      // Nothing changed: no new version.
      expect((await patch(`/freelance/${lead}`, { plan: PLAN, proposal: TEXT }).expect(200)).body.version).toBe(2);
      const old = await patch(`/freelance/${lead}`, { proposal: 'From an old tab', baseVersion: 1 }).expect(409);
      expect(old.body.code).toBe('PROPOSAL_CHANGED');
      const both = await Promise.all([patch(`/freelance/${lead}`, { notes: 'a' }), patch(`/freelance/${lead}`, { notes: 'b' })]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      const x = (await get(`/freelance/${lead}`).expect(200)).body;
      expect(x.versions.map((v: any) => v.v)).toEqual([2, 1]);
      expect(x.figures).toEqual({ share: 100, amounts: [27000, 36000, 27000], weeks: 3 });
      // The scope settled the open words and the missing parts; the short brief stays what it is.
      expect(x.risks.map((r: any) => r.key)).toEqual(['thin_brief']);
      const c = (await get(`/freelance/${lead}/proposal/compare?from=1`).expect(200)).body;
      expect(c.to.v).toBe(2);
      expect(c.changes.map((p: any) => p.part)).toEqual(['Price', 'Milestones', 'Message to the client']);
      expect(c.changes[0].lines).toEqual([{ kind: 'removed', text: 'INR 80,000.00' }, { kind: 'added', text: 'INR 90,000.00' }]);
      await get(`/freelance/${lead}/proposal/compare?from=9`).expect(404);
    });

    it('refuses wrong numbers', async () => {
      await patch(`/freelance/${lead}`, { plan: { ...PLAN, total: -5 } }).expect(400);
      await patch(`/freelance/${lead}`, { plan: { ...PLAN, milestones: [{ title: 'x', sharePct: 140 }] } }).expect(400);
      await patch(`/freelance/${lead}`, { plan: { ...PLAN, currency: 'XXX' } }).expect(400);
      expect((await get(`/freelance/${lead}`)).body.version).toBe(2);
    });

    it('exports each kept version as PDF and Word', async () => {
      const pdf = await bytes(get(`/freelance/${lead}/proposal/export?format=pdf`)).expect(200);
      expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(decodeURIComponent(pdf.headers['content-disposition']!)).toContain('proposal-fixture-ops-admin-dashboard-v2.pdf');
      const doc = await bytes(get(`/freelance/${lead}/proposal/export?format=docx&v=1`)).expect(200);
      expect(doc.body.subarray(0, 2).toString()).toBe('PK');
      await get(`/freelance/${lead}/proposal/export?v=7`).expect(404);
    });

    it('sending needs an address, a connected account and your approval; an edit ends the request', async () => {
      const send = (more: object = {}) => post(`/freelance/${lead}/proposal/send`, { subject: 'Proposal: Ops admin dashboard', ...more });
      expect((await send().expect(400)).body.code).toBe('NO_ADDRESS');
      await patch(`/contacts/${client}`, { email: 'dana@b2b.fixture.example' }).expect(200);
      expect((await send().expect(400)).body.code).toBe('GMAIL_NOT_CONNECTED');
      await connect();
      expect((await send({ baseVersion: 1 }).expect(409)).body.code).toBe('PROPOSAL_CHANGED');
      const r = (await send().expect(201)).body;
      expect(r.to).toBe('dana@b2b.fixture.example');
      expect(mails).toHaveLength(0);
      const waiting = (await get(`/freelance/${lead}`)).body;
      expect(waiting).toMatchObject({ status: 'proposal_ready', request: { approvalId: r.approvalId, status: 'pending_approval', to: 'dana@b2b.fixture.example' } });
      const a = (await get(`/approvals/${r.approvalId}`).expect(200)).body;
      expect(JSON.stringify(a)).toContain('Proposal v2: FIXTURE Ops admin dashboard');
      // The edit makes version 3; the old request can no longer be approved.
      await patch(`/freelance/${lead}`, { proposal: `${TEXT}\nPS: Fridays are fine too.` }).expect(200);
      expect((await get(`/freelance/${lead}`)).body).toMatchObject({ version: 3, status: 'proposal_preparing', request: null });
      const d = await post(`/approvals/${r.approvalId}/decision`, { approve: true });
      expect(d.body.approvalToken).toBeUndefined();
      expect(mails).toHaveLength(0);
    });

    it('rejected: nothing goes out and the lead stays; approved: sent once with the exact version, and the lead moves on', async () => {
      const send = () => post(`/freelance/${lead}/proposal/send`, { subject: 'Proposal: Ops admin dashboard' });
      const no = (await send().expect(201)).body;
      await post(`/approvals/${no.approvalId}/decision`, { approve: false }).expect(201);
      expect(mails).toHaveLength(0);
      expect((await get(`/freelance/${lead}`)).body.request).toBeNull();
      // Run out of time: nobody is asked any more either.
      const late = (await send().expect(201)).body;
      expect((await get(`/freelance/${lead}`)).body.request).toMatchObject({ approvalId: late.approvalId });
      await db.approvals.updateOne({ _id: late.approvalId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await get(`/freelance/${lead}`)).body.request).toBeNull();
      const yes = (await send().expect(201)).body;
      const ok = (await post(`/approvals/${yes.approvalId}/decision`, { approve: true }).expect(201)).body;
      const e: any = await db.emails.findOne({ approvalId: yes.approvalId }).lean();
      const body = { approvalId: yes.approvalId, approvalToken: ok.approvalToken, to: e.to, subject: e.subject, body: e.body, attachmentIds: e.attachmentIds };
      expect(e.attachmentIds).toEqual([`proposal:${lead}:3`]);
      await post('/email/send', body).expect(201);
      expect((await post('/email/send', body)).status).toBeGreaterThanOrEqual(400);
      expect(mails).toHaveLength(1);
      expect(mails[0]).toContain('dana@b2b.fixture.example');
      expect(mails[0]).toMatch(/proposal-fixture-ops-admin-dashboard-v3\.pdf/);
      const x = (await get(`/freelance/${lead}`)).body;
      expect(x).toMatchObject({ status: 'proposal_sent', sentVersion: 3, request: null });
      expect(x.history.at(-1).note).toBe('Sent by email to dana@b2b.fixture.example after your approval');
      await patch(`/freelance/${lead}`, { proposal: 'changed' }).expect(400);
      await patch(`/freelance/${lead}`, { plan: PLAN }).expect(400);
      await send().expect(400);
      expect((await get(`/contacts/${client}`)).body.communications.at(-1)).toMatchObject({ channel: 'email', direction: 'outbound' });
    });

    it('a planned next step reminds you once', async () => {
      const at = new Date(Date.now() + 3 * 3600_000).toISOString();
      await patch(`/freelance/${lead}`, { nextStep: { text: 'Call Dana', at } }).expect(200);
      expect((await get('/freelance')).body.items.find((x: any) => x._id === lead).nextStep).toMatchObject({ text: 'Call Dana' });
      expect((await app.get(ClientWorkService).remind(userId)).nextSteps).toBe(1);
      expect((await app.get(ClientWorkService).remind(userId)).nextSteps).toBe(0);
      await patch(`/freelance/${lead}`, { nextStep: null }).expect(200);
      expect((await get(`/freelance/${lead}`)).body.nextStep).toBeNull();
    });

    it('a won lead becomes a project with the scope, dates and payments of the proposal', async () => {
      await patch(`/freelance/${lead}`, { status: 'won' }).expect(200);
      const start = day(3);
      const two = await Promise.all([1, 2].map(() => post('/freelance/projects', { title: 'FIXTURE Ops admin dashboard', leadId: lead, currency: 'INR', price: 100000, startDate: start, status: 'active' })));
      expect(two.map((r) => r.status).sort()).toEqual([201, 400]);
      const p = two.find((r) => r.status === 201)!.body;
      expect(p).toMatchObject({ clientName: 'Dana FIXTURE', scope: { inScope: PLAN.scope.inScope, outOfScope: ['A mobile app'], revisions: 2 }, price: 100000 });
      expect(p.milestones.map((m: any) => [m.title, m.dueDate, m.amount])).toEqual([['Login and roles', day(10), 30000], ['Screens', day(17), 40000], ['Handover', day(24), 30000]]);
      await post(`/freelance/projects/${p._id}/log`, { kind: 'time', date: day(0), hours: 4.5 }).expect(201);
      expect((await get('/freelance')).body.items.find((x: any) => x._id === lead)).toMatchObject({ status: 'in_progress', project: { id: p._id, hours: 4.5, done: 0, of: 3 } });
      expect((await get('/freelance/business')).body.projects[0]).toMatchObject({ leadId: lead });
    });

    it('a proposal written before versions were kept becomes version 1', async () => {
      const x = await db.freelance.create({ userId, title: 'FIXTURE Old lead', status: 'proposal_preparing', proposal: 'Old text' });
      await db.freelance.collection.updateOne({ _id: x._id }, { $unset: { version: 1, versions: 1, plan: 1 } });
      expect((await get(`/freelance/${x._id}`).expect(200)).body).toMatchObject({ version: 0, proposal: 'Old text', plan: { milestones: [] } });
      await patch(`/freelance/${x._id}`, { proposal: 'New text' }).expect(200);
      const c = (await get(`/freelance/${x._id}/proposal/compare?from=1&to=2`).expect(200)).body;
      expect(c.changes).toEqual([{ part: 'Message to the client', lines: [{ kind: 'removed', text: 'Old text' }, { kind: 'added', text: 'New text' }] }]);
    });

    it('another account cannot read, compare, export or send it; and everything is part of the data export', async () => {
      const o = await other();
      for (const u of ['', '/proposal/compare?from=1', '/proposal/export']) await o.get(`/freelance/${lead}${u}`).expect(404);
      await o.post(`/freelance/${lead}/proposal/send`, { subject: 'Hello there' }).expect(404);
      await o.post(`/freelance/${lead}/plan/suggest`).expect(404);
      const all = JSON.stringify((await get('/data/export').expect(200)).body);
      expect(all).toContain('contactMerges');
    });
  });
});
