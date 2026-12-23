/**
 * CareerOS redesign, applying and communicating (e2e): templates, the Apply page, scheduled email, approvals, the outreach
 * inbox, reading answers from Gmail, and the resume studio. Real MongoDB (careeros_apply_e2e). Google is a FAKE (mocked
 * fetch); all people, jobs and addresses are FIXTURES.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import request from 'supertest';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_apply_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-apply`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.GOOGLE_CLIENT_ID = 'fixture';
process.env.GOOGLE_CLIENT_SECRET = 'fixture';

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');
const { JobsService } = load('../dist/modules/jobs/jobs.js');
const { CryptoService } = load('../dist/common/crypto.service.js');
const { EmailService, GmailRepliesService } = load('../dist/modules/email/email.js');

const MIN = 60_000;
const DAY = 86400_000;
const READ = 'https://www.googleapis.com/auth/gmail.readonly';

describe('CareerOS redesign: apply and communicate (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let userId = '';
  let db: any;
  let email: any;
  let resumeId = '';
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const put = (url: string, body: object) => agent.put(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const patch = (url: string, body: object) => agent.patch(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const del = (url: string) => agent.delete(`/api/v1${url}`).set('x-csrf-token', csrf);
  const get = (url: string) => agent.get(`/api/v1${url}`);

  // ---- the fake Google ----
  const mails: Array<{ raw: string; threadId?: string }> = [];
  const mailbox = new Map<string, any>();
  let searches: string[] = [];
  let renewals = 0;
  /** What the fake Google does: 'ended' and 'busy' for the sign-in; 'offline', 'broke' and 'refuses old' for Gmail. */
  const google = { token: '', gmail: '' };
  const realFetch = globalThis.fetch;
  const received = (id: string, threadId: string, from: string, subject: string, body: string, at = new Date()) =>
    mailbox.set(id, { id, threadId, labelIds: ['INBOX'], internalDate: String(+at), snippet: body.slice(0, 50), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }, { name: 'Message-ID', value: `<${id}@mail.fixture>` }], body: { data: Buffer.from(body).toString('base64url') } } });
  const fakeGoogle = (async (u: any, init: any) => {
    const url = String(u);
    if (url === 'https://oauth2.googleapis.com/token') {
      renewals++;
      if (google.token === 'ended') return new Response('{"error":"invalid_grant"}', { status: 400 });
      if (google.token === 'busy') return new Response('try later', { status: 503 });
      return new Response('{"access_token":"new","expires_in":3600}', { status: 200 });
    }
    if (!url.startsWith('https://gmail.googleapis.com/')) return realFetch(u, init);
    if (google.gmail === 'offline') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    if (google.gmail === 'broke') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
    if (google.gmail === 'refuses old' && init.headers.authorization === 'Bearer old') return new Response('{"error":{"message":"Invalid Credentials"}}', { status: 401 });
    const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/messages/send')) {
      const b = JSON.parse(init.body);
      mails.push({ raw: Buffer.from(b.raw, 'base64url').toString(), threadId: b.threadId });
      return json({ id: `g${mails.length}`, threadId: b.threadId ?? `t${mails.length}` });
    }
    if (url.includes('/messages?')) {
      const q = new URL(url).searchParams.get('q')!;
      searches.push(q);
      return json({ messages: [...mailbox.values()].filter((m) => q.includes(m.payload.headers[0].value.match(/<(.+)>/)[1])).map((m) => ({ id: m.id })) });
    }
    const one = url.match(/\/messages\/([^?]+)/);
    if (one) return json(mailbox.get(one[1]!));
    const thread = url.match(/\/threads\/([^?]+)/);
    return json({ messages: [...mailbox.values()].filter((m) => m.threadId === thread![1]) });
  }) as typeof fetch;
  const connect = (address = 'me@fixture.example', scopes: string[] = []) => db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { $set: { status: 'connected', email: address, scopes, tokenEnc: app.get(CryptoService).encrypt(JSON.stringify({ access_token: 'fixture', expires_at: Date.now() + 3600_000 })) } }, { upsert: true });

  const addJob = async (key: string, title: string, extra: object = {}) => {
    await app.get(JobsService).ingest(userId, [{ externalId: key, url: `https://jobs.fixture.example/${key}`, title, company: `FIXTURE ${key}`, location: 'Remote', remote: true, description: `${title}. We need React and Node.js.`, postedAt: new Date(Date.now() - 5 * 3600_000), ...extra }], 'remotive', 'Remotive');
    return String((await db.jobs.findOne({ userId, title }).lean())._id);
  };
  const start = async (jobId: string) => (await post('/apply/sessions', { jobId }).expect(201)).body.id as string;
  const approve = async (id: string) => (await post(`/approvals/${id}/decision`, { approve: true })).body;
  const sendApproved = async (approvalId: string) => {
    const a = await approve(approvalId);
    const e: any = await db.emails.findOne({ approvalId }).lean();
    return post('/email/send', { approvalId, approvalToken: a.approvalToken, to: e.to, subject: e.subject, body: e.body, attachmentIds: e.attachmentIds });
  };

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    app = await createApp();
    await app.init();
    db = app.get(DbService);
    email = app.get(EmailService);
    globalThis.fetch = fakeGoogle;
    agent = request.agent(app.getHttpServer());
    csrf = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Person', email: 'apply@example.com', password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    userId = String((await db.users.findOne({ email: 'apply@example.com' }).lean())._id);
    await put('/profile', { fullName: 'FIXTURE Person', headline: 'Web developer', email: 'apply@example.com', phone: '+91 90000 00000', location: 'Pune, India', links: { github: 'https://github.com/fixture' }, preferences: { noticePeriodDays: 30 } }).expect(200);
    for (const title of ['React', 'Node.js', 'MongoDB']) await post('/skills', { type: 'skill', title, verification: 'verified' }).expect(201);
    resumeId = (await post('/resumes/versions/from-profile').expect(201)).body._id;
    await post(`/resumes/versions/${resumeId}/approve`).expect(201);
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await app?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  it('templates: built-in ones are copied before they change, and brackets are filled from records only', async () => {
    const all = (await get('/templates').expect(200)).body;
    const cold = all.templates.find((t: any) => t.key === 'cold_apply');
    expect(cold).toMatchObject({ builtIn: true, used: { sent: 0, replied: 0, rate: null } });
    const { key } = (await post('/templates', { name: 'My version', channel: 'email', whenToUse: 'x', subject: 'Hello [Company]', body: 'Hi [Recruiter name], about [Job title]. [My own words]', copiedFrom: 'cold_apply' }).expect(201)).body;
    await patch(`/templates/${key}`, { name: 'My better version' }).expect(200);
    await patch('/templates/cold_apply', { name: 'x' }).expect(400);
    const jobId = await addJob('tpl', 'React developer for templates');
    const f = (await post(`/templates/${key}/fill`, { jobId }).expect(201)).body;
    expect(f).toMatchObject({ subject: 'Hello FIXTURE tpl', body: 'Hi [Recruiter name], about React developer for templates. [My own words]', open: ['[Recruiter name]', '[My own words]'] });
    await post('/templates', { name: 'No subject', channel: 'email', body: 'x' }).expect(400);
    await post('/templates', { name: 'Too long', channel: 'linkedin_connection', body: 'x'.repeat(301) }).expect(400);
    await del(`/templates/${key}`).expect(200);
    expect((await get('/templates').expect(200)).body.templates.map((t: any) => t.name)).not.toContain('My better version');
  });

  it('apply by email: draft, checklist, approval, sent once, and recorded as applied without another click', async () => {
    const jobId = await addJob('mail', 'Frontend developer', { description: 'Frontend developer with React and Node.js. Send your resume to jobs@mail.fixture.example to apply.' });
    const id = await start(jobId);
    let c = (await get(`/apply/sessions/${id}/composer`).expect(200)).body;
    expect(c).toMatchObject({ channel: 'email', lead: false, channels: { email: { from: 'post', to: 'jobs@mail.fixture.example' } }, drafts: { email: { id: null, to: 'jobs@mail.fixture.example', attachmentIds: [`resume:${resumeId}`] } }, gmail: { connected: false } });
    const w = (await post(`/apply/sessions/${id}/write`, { channel: 'email', tone: 'concise', useAi: false }).expect(201)).body;
    expect(w.body).toContain('Frontend developer');
    const msg = { to: 'jobs@mail.fixture.example', subject: w.subject, body: w.body, attachmentIds: [`resume:${resumeId}`], templateId: 'cold_apply' };
    await post(`/apply/sessions/${id}/email`, msg).expect(400).then((r) => expect(r.body.code).toBe('GMAIL_NOT_CONNECTED'));
    await connect();
    // An open bracket stops the send.
    await post(`/apply/sessions/${id}/email`, { ...msg, body: `${w.body}\n[one more line]` }).expect(400).then((r) => expect(r.body.message).toContain('[one more line]'));

    const q = (await post(`/apply/sessions/${id}/checklist`, { channel: 'email', to: msg.to, attachmentIds: msg.attachmentIds }).expect(201)).body;
    const item = (k: string, x = q) => x.items.find((i: any) => i.key === k);
    expect(item('destination')).toMatchObject({ state: 'pass' });
    expect(item('attachments').state).toBe('pass');
    expect(item('consent')).toMatchObject({ state: 'check', confirmed: false });
    const ticked = (await post(`/apply/sessions/${id}/checklist/tick`, { channel: 'email', to: msg.to, attachmentIds: msg.attachmentIds, key: 'consent', confirmed: true }).expect(201)).body;
    expect(item('consent', ticked).confirmed).toBe(true);
    // Another address is another consent.
    const other = (await post(`/apply/sessions/${id}/checklist`, { channel: 'email', to: 'someone@else.example', attachmentIds: msg.attachmentIds }).expect(201)).body;
    expect(item('consent', other).confirmed).toBe(false);
    expect(item('destination', other).state).toBe('check');

    const r = (await post(`/apply/sessions/${id}/email`, msg).expect(201)).body;
    const detail = (await get(`/approvals/${r.approvalId}`).expect(200)).body.detail;
    expect(detail).toMatchObject({ kind: 'Send email', destination: 'jobs@mail.fixture.example', account: 'me@fixture.example', editable: true });
    expect(detail.attachments).toHaveLength(1);
    expect((await get('/applications/board').expect(200)).body.applied).toHaveLength(0);
    await sendApproved(r.approvalId).then((x) => expect(x.status).toBe(201));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.raw).toContain('application/pdf');
    const board = (await get('/applications/board').expect(200)).body;
    expect(board.applied).toHaveLength(1);
    expect(board.applied[0]).toMatchObject({ title: 'Frontend developer', confirmation: { by: 'gmail_api', method: 'email' }, submittedConfirmedByUser: true });
    // The web page confirms too: that must not record it twice.
    await post(`/apply/sessions/${id}/confirm`, { via: 'gmail' }).expect(201);
    expect(await db.appVersions.countDocuments({ userId, applicationId: board.applied[0]._id })).toBe(1);
    expect(String((await db.emails.findOne({ userId, approvalId: r.approvalId }).lean()).applicationId)).toBe(board.applied[0]._id);
    const kept = (await get(`/applications/${board.applied[0]._id}/quality`).expect(200)).body;
    expect(kept.items.find((i: any) => i.key === 'consent').confirmed).toBe(true);
    expect((await get('/templates').expect(200)).body.templates.find((t: any) => t.key === 'cold_apply').used).toEqual({ sent: 1, replied: 0, rate: null });
    c = (await get(`/apply/sessions/${id}/composer`).expect(200)).body;
    expect(c.sent).toHaveLength(1);
    // A second email about the same job is a message, not a second application.
    const again = (await post(`/apply/sessions/${id}/email`, { ...msg, subject: 'One more thing', body: 'A short addition.' }).expect(201)).body;
    expect(again.countsAsApplication).toBe(false);
    await post(`/approvals/${again.approvalId}/decision`, { approve: false }).expect(201);
  });

  it('an email waiting for approval can be changed: the old request ends, the new text is what goes out', async () => {
    const id = await start(await addJob('edit', 'Backend developer'));
    const r = (await post(`/apply/sessions/${id}/email`, { to: 'hr@edit.fixture.example', subject: 'Backend developer', body: 'First text.', attachmentIds: [] }).expect(201)).body;
    const first = await approve(r.approvalId);
    const e = (await post(`/email/pending/${r.approvalId}`, { body: 'Better text.' }).expect(201)).body;
    await post('/email/send', { approvalId: r.approvalId, approvalToken: first.approvalToken, to: 'hr@edit.fixture.example', subject: 'Backend developer', body: 'First text.', attachmentIds: [] }).expect(403);
    expect((await get(`/approvals/${r.approvalId}`).expect(200)).body.status).toBe('replaced');
    expect((await get('/approvals?view=waiting').expect(200)).body.items.map((a: any) => a.id)).toEqual([e.approval.id]);
    const n = mails.length;
    await sendApproved(e.approval.id).then((x) => expect(x.status).toBe(201));
    expect(mails.length).toBe(n + 1);
    expect(mails[n]!.raw).toContain(Buffer.from('Better text.').toString('base64').slice(0, 12));
    // The Apply session followed the edit, so the application is recorded.
    expect((await db.applySessions.findOne({ _id: id }).lean()).status).toBe('submitted');
  });

  it('LinkedIn: nothing is sent from here; the user says so, and decides if it was the application', async () => {
    const jobId = await addJob('li', 'Node.js developer');
    const id = await start(jobId);
    const n = mails.length;
    const m = { channel: 'linkedin', body: 'Hi, I would like to apply for the Node.js developer role.' };
    expect((await post(`/apply/sessions/${id}/sent`, { ...m, asApplication: false }).expect(201)).body.recorded).toBe(false);
    expect(await db.applications.countDocuments({ userId, jobId })).toBe(0);
    expect((await post(`/apply/sessions/${id}/sent`, { ...m, body: `${m.body} Thank you.`, asApplication: true }).expect(201)).body.recorded).toBe(true);
    const a: any = await db.applications.findOne({ userId, jobId }).lean();
    expect(a).toMatchObject({ status: 'applied', confirmation: { by: 'user', method: 'linkedin' } });
    expect(mails.length).toBe(n);
  });

  it('a role you already track is not applied to twice by accident', async () => {
    await post('/applications', { title: 'Data engineer', company: 'FIXTURE dup', status: 'shortlisted' }).expect(201);
    const id = await start(await addJob('dup', 'Data engineer'));
    const m = { to: 'hr@dup.fixture.example', subject: 'Data engineer', body: 'Hello, I want to apply.', attachmentIds: [] };
    await post(`/apply/sessions/${id}/email`, m).expect(409).then((r) => expect(r.body.code).toBe('DUPLICATE_APPLICATION'));
    await post(`/apply/sessions/${id}/acknowledge-duplicate`).expect(201);
    const r = (await post(`/apply/sessions/${id}/email`, m).expect(201)).body;
    await post(`/approvals/${r.approvalId}/decision`, { approve: false }).expect(201);
  });

  describe('scheduled email', () => {
    const inMin = (n: number) => new Date(Date.now() + n * MIN);
    const plan = async (key: string, at: Date, attachmentIds: string[] = []) => {
      const id = await start(await addJob(key, `Planned role ${key}`));
      const r = (await post(`/apply/sessions/${id}/email`, { to: `hr@${key}.fixture.example`, subject: `Role ${key}`, body: `Hello from ${key}.`, attachmentIds, sendAt: at.toISOString() }).expect(201)).body;
      const a = await approve(r.approvalId);
      return { id, approvalId: r.approvalId as string, token: a.approvalToken as string };
    };
    const confirm = (p: { approvalId: string; token: string }) => post('/email/schedule/confirm', { approvalId: p.approvalId, approvalToken: p.token });
    const rowOf = async (approvalId: string) => db.scheduled.findOne({ userId, approvalId }).lean();

    it('goes out at its time, once, and counts as the application', async () => {
      await start(await addJob('soon', 'Planned role soon')).then((id) => post(`/apply/sessions/${id}/email`, { to: 'hr@soon.fixture.example', subject: 'x', body: 'y', attachmentIds: [], sendAt: inMin(1).toISOString() }).expect(400));
      const at = inMin(60);
      const p = await plan('ok', at, [`resume:${resumeId}`]);
      // Approved is not yet scheduled, and the approval does not work for sending now.
      await post('/email/send', { approvalId: p.approvalId, approvalToken: p.token, to: 'hr@ok.fixture.example', subject: 'Role ok', body: 'Hello from ok.', attachmentIds: [`resume:${resumeId}`] }).expect(403);
      await confirm(p).expect(201);
      await confirm(p).expect(403);
      const n = mails.length;
      expect(await email.runDue(new Date())).toEqual([]);
      expect(mails.length).toBe(n);
      const [one, two] = await Promise.all([email.runDue(at), email.runDue(at)]);
      expect([...one, ...two].map((x: any) => x.status)).toEqual(['sent']);
      expect(mails.length).toBe(n + 1);
      expect((await db.applySessions.findOne({ _id: p.id }).lean()).status).toBe('submitted');
      expect((await get('/email/scheduled').expect(200)).body[0]).toMatchObject({ status: 'sent', to: 'hr@ok.fixture.example' });
    });

    it('a send that was interrupted is reported and never repeated on its own; one that runs now is left alone', async () => {
      const p = await plan('stuck', inMin(60));
      await confirm(p).expect(201);
      const n = mails.length;
      const s: any = await rowOf(p.approvalId);
      await db.scheduled.updateOne({ _id: s._id }, { $set: { status: 'sending' } });
      expect(await email.runDue(inMin(600))).toEqual([]);
      await db.scheduled.collection.updateOne({ _id: s._id }, { $set: { updatedAt: new Date(Date.now() - 11 * MIN) } });
      expect(await email.runDue(new Date())).toEqual([{ id: String(s._id), status: 'failed' }]);
      expect(await rowOf(p.approvalId)).toMatchObject({ status: 'failed', reason: expect.stringContaining('Sent') });
      await db.notifications.deleteMany({ userId, dedupeKey: { $regex: String(s._id) } });
      expect(mails.length).toBe(n);
    });

    it('is not sent late: CareerOS asks again instead', async () => {
      const at = inMin(60);
      const p = await plan('late', at);
      await confirm(p).expect(201);
      const n = mails.length;
      expect((await email.runDue(new Date(+at + 11 * MIN))).map((x: any) => x.status)).toEqual(['missed']);
      expect(mails.length).toBe(n);
      const again = (await get('/approvals?view=waiting').expect(200)).body.items;
      expect(again).toHaveLength(1);
      expect(again[0]).toMatchObject({ action: 'email.schedule', requestedBy: 'automation', detail: { destination: 'hr@late.fixture.example' } });
      expect(await db.notifications.countDocuments({ userId, title: 'Scheduled email not sent' })).toBe(1);
      await post(`/approvals/${again[0].id}/decision`, { approve: false }).expect(201);
    });

    it('ends when the draft, the attachment or the account changes, or when the user cancels', async () => {
      const at = inMin(60);
      const n = mails.length;
      const draft = await plan('draft', at);
      await confirm(draft).expect(201);
      await put(`/apply/sessions/${draft.id}/draft`, { channel: 'email', to: 'hr@draft.fixture.example', subject: 'Role draft', body: 'Another text.', attachmentIds: [] }).expect(200);
      expect(await rowOf(draft.approvalId)).toMatchObject({ status: 'changed', reason: 'You changed the draft after approving it.' });

      const file = await plan('file', at, [`resume:${resumeId}`]);
      await confirm(file).expect(201);
      const stopped = await plan('stop', at);
      await confirm(stopped).expect(201);
      const row = await rowOf(stopped.approvalId);
      await del(`/email/scheduled/${row._id}`).expect(200);
      await del(`/email/scheduled/${row._id}`).expect(400);
      // A change of the profile leaves an approved resume alone. A new wording of the resume itself is a change.
      await put('/profile', { summary: 'A new summary in the profile.' }).expect(200);
      const cv = (await get(`/resumes/${resumeId}`).expect(200)).body;
      await put(`/resumes/versions/${resumeId}`, { ...cv.content, summary: 'A new summary changes the resume.' }).expect(200);
      expect((await email.runDue(at)).map((x: any) => x.status)).toEqual(['changed']);
      expect((await rowOf(file.approvalId)).reason).toBe('An attached document changed.');

      const acc = await plan('acc', at);
      await confirm(acc).expect(201);
      await connect('other@fixture.example');
      expect((await email.runDue(at)).map((x: any) => x.status)).toEqual(['changed']);
      expect((await rowOf(acc.approvalId)).reason).toBe('Another Gmail account is connected now.');
      await connect();
      expect(mails.length).toBe(n);
      expect(await db.applications.countDocuments({ userId, title: /Planned role (draft|file|stop|acc)/, status: 'applied' })).toBe(0);
    });
  });

  describe('when Google does not play along', () => {
    const inMin = (n: number) => new Date(Date.now() + n * MIN);
    /** By default the stored key has run out, so the next use asks Google for a new one. */
    const runOut = (expires_at = 0) => db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { $set: { tokenEnc: app.get(CryptoService).encrypt(JSON.stringify({ access_token: 'old', refresh_token: 'lasting', expires_at })) } });
    const waiting = async (key: string, sendAt?: Date) => (await post(sendAt ? '/email/schedule' : '/email/preview', { to: `${key}@fixture.example`, subject: `About ${key}`, body: `Text ${key}.`, attachmentIds: [], ...(sendAt ? { sendAt: sendAt.toISOString() } : {}) }).expect(201)).body;
    const planned = async (key: string, at: Date) => {
      const r = await waiting(key, at);
      const approvalId = String(r.approval?._id ?? r.approval?.id ?? r.approvalId);
      const a = await approve(approvalId);
      await post('/email/schedule/confirm', { approvalId, approvalToken: a.approvalToken }).expect(201);
      return approvalId;
    };
    const row = (approvalId: string) => db.scheduled.findOne({ userId, approvalId }).lean();
    const account = () => db.emailAccounts.findOne({ userId }).lean();
    afterEach(async () => { Object.assign(google, { token: '', gmail: '' }); await connect(); });

    it('a Google that is down does not end the sign-in, and the approval stays good', async () => {
      const r = await waiting('busy');
      const id = String(r.approval?._id ?? r.approval?.id ?? r.approvalId);
      const n = mails.length;
      await runOut();
      google.token = 'busy';
      const a = await approve(id);
      const mail = { approvalId: id, approvalToken: a.approvalToken, to: 'busy@fixture.example', subject: 'About busy', body: 'Text busy.', attachmentIds: [] };
      expect((await post('/email/send', mail).expect(503)).body.code).toBe('GMAIL_UNREACHABLE');
      expect((await account()).status).toBe('connected');
      expect(mails.length).toBe(n);
      google.token = '';
      await post('/email/send', mail).expect(201);
      expect(mails.length).toBe(n + 1);
    });

    it('an ended sign-in is said once, with the way back, and nothing goes out', async () => {
      const r = await waiting('ended');
      const id = String(r.approval?._id ?? r.approval?.id ?? r.approvalId);
      const n = mails.length;
      await db.emailAccounts.updateOne({ userId }, { $set: { 'reading.enabled': true } });
      await runOut();
      google.token = 'ended';
      const a = await approve(id);
      const mail = { approvalId: id, approvalToken: a.approvalToken, to: 'ended@fixture.example', subject: 'About ended', body: 'Text ended.', attachmentIds: [] };
      expect((await post('/email/send', mail).expect(400)).body).toMatchObject({ code: 'GMAIL_SIGN_IN', message: expect.stringContaining('Connect Gmail again') });
      expect((await post('/email/send', mail).expect(400)).body.code).toBe('GMAIL_NOT_CONNECTED');
      expect((await account()).status).toBe('error');
      expect(await db.notifications.find({ userId, title: 'Gmail: please sign in again' }).lean()).toHaveLength(1);
      expect(mails.length).toBe(n);
      const card = (await get('/accounts').expect(200)).body.accounts.find((c: any) => c.id === 'gmail');
      expect(card.state).toBe('needs_auth');
      // Signing in again asks for what was switched on before, and the same approval still works.
      expect((await post('/email/gmail/connect', { read: false }).expect(201)).body.url).toContain('gmail.readonly');
      google.token = '';
      await connect();
      await post('/email/send', mail).expect(201);
      expect(mails.length).toBe(n + 1);
    });

    it('Gmail refuses the stored key: a new one is asked for and the email goes out once', async () => {
      const at = inMin(60);
      const id = await planned('oldkey', at);
      const n = mails.length;
      const before = renewals;
      await runOut(Date.now() + 3600_000);
      google.gmail = 'refuses old';
      expect((await email.runDue(at)).map((x: any) => x.status)).toEqual(['sent']);
      expect([mails.length, renewals]).toEqual([n + 1, before + 1]);
      expect((await row(id)).status).toBe('sent');
    });

    it('no internet at the planned time: tried again for ten minutes, then asked again, never sent late', async () => {
      const at = inMin(60);
      const [soon, never] = [await planned('soon2', at), await planned('never', at)];
      const n = mails.length;
      google.gmail = 'offline';
      expect((await email.runDue(at)).map((x: any) => x.status)).toEqual(['waiting', 'waiting']);
      expect(await row(soon)).toMatchObject({ status: 'scheduled', reason: expect.stringContaining('tries again') });
      expect((await db.emails.findOne({ approvalId: soon }).lean()).status).toBe('scheduled');
      await db.scheduled.updateOne({ userId, approvalId: never }, { $set: { sendAt: new Date(+at - 9 * MIN) } });
      google.gmail = '';
      expect((await email.runDue(new Date(+at + 2 * MIN))).map((x: any) => x.status).sort()).toEqual(['missed', 'sent']);
      expect(mails.length).toBe(n + 1);
      expect((await row(never)).reason).toBe('Gmail could not be reached at that time.');
      for (const w of (await get('/approvals?view=waiting').expect(200)).body.items) await post(`/approvals/${w.id}/decision`, { approve: false }).expect(201);
    });

    it('the line breaks while sending: not repeated, and the person is sent to the “Sent” folder', async () => {
      const at = inMin(60);
      const id = await planned('broke', at);
      const n = mails.length;
      google.gmail = 'broke';
      expect((await email.runDue(at)).map((x: any) => x.status)).toEqual(['failed']);
      google.gmail = '';
      expect(await email.runDue(new Date(+at + MIN))).toEqual([]);
      expect((await row(id)).reason).toMatch(/Look in your Gmail “Sent” folder/);
      expect(mails.length).toBe(n);
    });

    it('a failed check of the mailbox does not move the time of the last good one', async () => {
      const last = new Date(Date.now() - 5 * 3600_000);
      await connect('me@fixture.example', [READ]);
      await db.emailAccounts.updateOne({ userId }, { $set: { reading: { enabled: true, lastCheckedAt: last } } });
      await runOut();
      google.token = 'busy';
      expect(await app.get(GmailRepliesService).check(userId)).toMatchObject({ checked: true, error: expect.stringContaining('cannot be reached') });
      expect(await app.get(GmailRepliesService).check(userId)).toEqual({ checked: false, found: 0 }); // not every half minute
      expect(+new Date((await account()).reading.lastCheckedAt)).toBe(+last);
      await db.emailAccounts.updateOne({ userId }, { $set: { reading: { enabled: false } } });
    });
  });

  it('inbox: an answer is written down, waits for you, gets a suggested reply, and leaves when it is done', async () => {
    const before = (await get('/inbox').expect(200)).body;
    const k = before.threads.find((t: any) => t.application?.title === 'Node.js developer').key;
    expect((await get('/inbox/thread').query({ key: k }).expect(200)).body).toMatchObject({ state: 'waiting', items: [{ direction: 'outbound' }, { direction: 'outbound' }] });
    const r = (await post('/inbox/received', { key: k, channel: 'linkedin_message', text: 'Thanks! Please share your notice period and current CTC.', name: 'FIXTURE Recruiter' }).expect(201)).body;
    expect(r.key).toMatch(/^c:/);
    const t = (await get('/inbox/thread').query({ key: r.key }).expect(200)).body;
    expect(t).toMatchObject({ name: 'FIXTURE Recruiter', state: 'needs_reply', company: 'FIXTURE li', application: { title: 'Node.js developer' } });
    expect(t.items).toHaveLength(3);
    expect(t.suggestions[0].body).toContain('- Notice period: 30 days');
    expect(t.suggestions[0].body).toContain('- Current CTC: [current CTC]');
    expect((await get('/home/nav').expect(200)).body.replies).toBe(1);
    expect((await get('/home/today').expect(200)).body.replies).toMatchObject({ total: 1, items: [{ name: 'FIXTURE Recruiter' }] });
    // Open brackets are kept in a draft but not marked as sent.
    await post('/inbox/sent', { key: r.key, channel: 'linkedin_message', body: t.suggestions[0].body }).expect(400);
    await post('/inbox/draft', { key: r.key, channel: 'linkedin_message', body: t.suggestions[0].body }).expect(201);
    expect((await get('/inbox/thread').query({ key: r.key }).expect(200)).body.draft.body).toBe(t.suggestions[0].body);
    await post('/inbox/sent', { key: r.key, channel: 'linkedin_message', body: 'Thanks. My notice period is 30 days.' }).expect(201);
    const after = (await get('/inbox/thread').query({ key: r.key }).expect(200)).body;
    expect(after).toMatchObject({ state: 'waiting', draft: null });
    expect(after.items).toHaveLength(4);
    // The message they answered counts as answered.
    expect(await db.outreach.countDocuments({ userId, status: 'replied', recruiterId: r.key.slice(2) })).toBe(1);

    await post('/inbox/received', { key: r.key, channel: 'linkedin_message', text: 'Great, thank you!' }).expect(201);
    expect((await get('/inbox').expect(200)).body.counts.needs_reply).toBe(1);
    await post('/inbox/settle', { key: r.key }).expect(201);
    expect((await get('/inbox').expect(200)).body.counts.needs_reply).toBe(0);
    await post('/inbox/received', { key: r.key, channel: 'linkedin_message', text: 'One more question.' }).expect(201);
    expect((await get('/inbox').expect(200)).body.counts.needs_reply).toBe(1);
    await post('/inbox/settle', { key: r.key }).expect(201);
    // Someone who wrote first.
    await post('/inbox/received', { channel: 'other', text: 'Hello, are you open to work?' }).expect(400).then((x) => expect(x.body.code).toBe('NAME_NEEDED'));
    const first = (await post('/inbox/received', { channel: 'other', text: 'Hello, are you open to work?', name: 'FIXTURE Stranger' }).expect(201)).body;
    await patch(`/recruiters/${first.key.slice(2)}`, { status: 'do_not_contact' }).expect(200);
    const dnc = (await get('/inbox/thread').query({ key: first.key }).expect(200)).body;
    expect(dnc).toMatchObject({ state: 'done', canEmail: false, suggestions: [] });
    await post('/inbox/sent', { key: first.key, channel: 'other', body: 'Hi' }).expect(400);
  });

  it('inbox: a due follow-up without any message is listed, and dropping it clears the date', async () => {
    const a = (await post('/applications', { title: 'Portal role', company: 'FIXTURE portal', status: 'shortlisted' }).expect(201)).body;
    await post(`/applications/${a._id}/status`, { status: 'applied', confirmSubmittedByUser: true, submittedAt: new Date(Date.now() - 8 * DAY).toISOString() }).expect(201);
    const t = (await get('/inbox').expect(200)).body.threads.find((x: any) => x.key === `a:${a._id}`);
    expect(t).toMatchObject({ state: 'follow_up', messages: 0, name: 'FIXTURE portal' });
    expect((await get('/inbox/thread').query({ key: t.key }).expect(200)).body.suggestions.length).toBeGreaterThan(0);
    const card = (await get('/applications/board').expect(200)).body.applied.find((x: any) => x._id === a._id);
    expect(+new Date(card.followUpAt)).toBeLessThan(Date.now());
    await post('/inbox/settle', { key: t.key }).expect(201);
    expect((await get('/inbox').expect(200)).body.threads.find((x: any) => x.key === t.key)).toBeUndefined();
  });

  it('reads answers from Gmail only when switched on, only from known people, and each one once', async () => {
    await post('/email/gmail/check-replies').expect(400).then((r) => expect(r.body.code).toBe('READING_OFF'));
    await post('/email/gmail/reading', { enabled: true }).expect(400).then((r) => expect(r.body.code).toBe('READ_PERMISSION_MISSING'));
    await connect('me@fixture.example', [READ]);
    expect((await post('/email/gmail/reading', { enabled: true }).expect(201)).body).toMatchObject({ allowed: true, enabled: true });
    const sent: any = await db.emails.findOne({ userId, to: 'jobs@mail.fixture.example', status: 'sent' }).sort({ sentAt: 1 }).lean();
    received('in1', sent.threadId, 'Jobs Team <jobs@mail.fixture.example>', 'Re: your application', 'Thank you. When can you talk?\n\nOn Mon, 21 Dec 2026 someone wrote:\n> old text');
    received('in2', 'private', 'Bank <alerts@bank.example>', 'Your statement', 'Private matter');
    searches = [];
    expect((await post('/email/gmail/check-replies').expect(201)).body).toEqual({ checked: true, found: 1 });
    expect(searches.every((q) => q.startsWith('from:(') && !q.includes('bank.example'))).toBe(true);
    expect((await post('/email/gmail/check-replies').expect(201)).body.found).toBe(0);
    expect(await db.emails.countDocuments({ userId, status: 'received' })).toBe(1);
    const t = (await get('/inbox').expect(200)).body.threads.find((x: any) => x.state === 'needs_reply');
    const full = (await get('/inbox/thread').query({ key: t.key }).expect(200)).body;
    expect(full.items.at(-1)).toMatchObject({ direction: 'inbound', text: 'Thank you. When can you talk?', status: 'received' });
    expect(full).toMatchObject({ canEmail: true, address: 'jobs@mail.fixture.example', subject: 'Re: your application' });
    // The answer stays in the same Gmail conversation.
    const r = (await post('/inbox/send', { key: t.key, channel: 'email', subject: full.subject, body: 'On Tuesday at 3 pm.' }).expect(201)).body;
    await sendApproved(r.approval.id).then((x) => expect(x.status).toBe(201));
    expect(mails.at(-1)).toMatchObject({ threadId: sent.threadId });
    expect(mails.at(-1)!.raw).toContain('In-Reply-To: <in1@mail.fixture>');
    expect((await get('/inbox/thread').query({ key: t.key }).expect(200)).body.state).not.toBe('needs_reply');
    expect((await post('/email/gmail/reading', { enabled: false }).expect(201)).body.enabled).toBe(false);
  });

  it('resume studio: what each version was built for, where it was used, and what your best jobs ask for', async () => {
    await post('/job-matches/recompute', { force: true }).expect(201);
    const s = (await get('/resumes/studio').expect(200)).body;
    const v = s.versions.find((x: any) => x.id === resumeId);
    expect(v.usedIn).toBeGreaterThanOrEqual(2);
    expect(s.demand.jobs).toBeGreaterThan(0);
    expect(s.demand.skills).toEqual(expect.arrayContaining([expect.objectContaining({ skill: 'React.js', in: [resumeId] })]));
    const txt = await get(`/resumes/versions/${resumeId}/export?format=txt`).expect(200);
    expect(txt.headers['content-type']).toContain('text/plain');
    expect(txt.text).toContain('SKILLS');
    expect(txt.text).toContain('React');
  });

  it('another account sees none of it', async () => {
    const other = request.agent(app.getHttpServer());
    const c = (await other.post('/api/v1/auth/register').send({ name: 'FIXTURE Other', email: 'other-apply@example.com', password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    const ask = (url: string, body: object) => other.post(`/api/v1${url}`).set('x-csrf-token', c).send(body);
    const session = String((await db.applySessions.findOne({ userId }).lean())._id);
    const key = (await get('/inbox').expect(200)).body.threads[0].key;
    const approval = String((await db.approvals.findOne({ userId }).lean())._id);
    await other.get(`/api/v1/apply/sessions/${session}/composer`).expect(404);
    await other.get('/api/v1/inbox/thread').query({ key }).expect(404);
    await other.get(`/api/v1/approvals/${approval}`).expect(404);
    await ask(`/email/pending/${approval}`, { body: 'x' }).expect(404);
    await ask('/inbox/settle', { key }).expect(404);
    expect((await other.get('/api/v1/inbox').expect(200)).body).toMatchObject({ total: 0, counts: { needs_reply: 0 } });
    expect((await other.get('/api/v1/email/scheduled').expect(200)).body).toEqual([]);
  });
});
