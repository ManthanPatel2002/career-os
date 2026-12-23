/**
 * End-to-end API test against a real MongoDB (separate database: careeros_e2e).
 * All job/recruiter data below are SYNTHETIC FIXTURES ("FIXTURE" in names, example.com URLs).
 * Requires MongoDB on MONGODB_URI (default mongodb://127.0.0.1:27017). Queues are disabled here.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import request from 'supertest';
import { createRequire } from 'node:module';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim();
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9'; // nothing listens: AI stays offline, deterministic paths are tested

// Load the compiled app with Node's own require (decorator metadata + ESM deps like pdfkit/fontkit work as in production).
// Run `pnpm build` first (`pnpm test:e2e` does it).
const { createApp } = createRequire(__filename)('../dist/main.js');

describe('CareerOS API (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let jobId = '';
  let appId = '';
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const put = (url: string, body: object) => agent.put(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const patch = (url: string, body: object) => agent.patch(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const get = (url: string) => agent.get(`/api/v1${url}`);

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    app = await createApp();
    await app.init();
    agent = request.agent(app.getHttpServer());
  });
  afterAll(async () => {
    await app?.close();
  });

  it('health is public', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(r.body.checks.mongodb).toBe('up');
  });

  it('rejects unauthenticated access', async () => {
    await request(app.getHttpServer()).get('/api/v1/profile').expect(401);
  });

  it('registers the first user and sets httpOnly session cookie', async () => {
    const r = await agent.post('/api/v1/auth/register').send({ name: 'E2E User', email: 'e2e@example.com', password: 'Correct-Horse-9-Battery' }).expect(201);
    csrf = r.body.csrfToken;
    const cookies = String(r.headers['set-cookie']);
    expect(cookies).toMatch(/cos_session=.*HttpOnly/i);
    expect(csrf).toHaveLength(32);
  });

  it('enforces CSRF on mutations', async () => {
    await agent.put('/api/v1/profile').send({ headline: 'x' }).expect(403);
    await agent.put('/api/v1/profile').set('x-csrf-token', 'wrong').send({ headline: 'x' }).expect(403);
  });

  it('builds a profile with verified and user-entered items', async () => {
    await put('/profile', { headline: 'Full Stack Engineer', totalYearsExperience: 4, location: 'Ahmedabad, India' }).expect(200);
    for (const s of ['React', 'Node.js', 'TypeScript', 'MongoDB', 'Express']) await post('/skills', { type: 'skill', title: s, verification: 'verified' }).expect(201);
    await post('/experience', { type: 'experience', title: 'Software Engineer', organization: 'FIXTURE Employer', startDate: '2022-01', current: true, bullets: ['Built React and Node.js features'], verification: 'verified' }).expect(201);
    await post('/projects', { type: 'project', title: 'FIXTURE CRM', bullets: ['CRM in React with a Node.js API on MongoDB'], skills: ['React', 'Node.js', 'MongoDB'], verification: 'verified' }).expect(201);
    const c = await get('/profile/completeness').expect(200);
    expect(c.body.percent).toBeGreaterThan(30);
  });

  it('imports a job manually, de-duplicates, and classifies location tier', async () => {
    const job = { url: 'https://example.com/jobs/fixture-1?utm_source=x', title: 'FIXTURE Full Stack Developer', company: 'FIXTURE Labs', location: 'Ahmedabad, Gujarat, India', description: 'Requirements:\n- 3+ years with React, Node.js and TypeScript\n- MongoDB\nNice to have:\n- AWS\n- Docker' };
    const a = await post('/jobs/import', job).expect(201);
    expect(a.body.created).toBe(true);
    jobId = a.body.id;
    const b = await post('/jobs/import', { ...job, url: 'https://example.com/jobs/fixture-1' }).expect(201);
    expect(b.body.duplicate).toBe(true);
    const j = await get(`/jobs/${jobId}`).expect(200);
    expect(j.body.locationTier).toBe(1);
    expect(j.body.status).toBe('unverified');
  });

  it('scores the match deterministically with an explanation (not a hiring probability)', async () => {
    const m1 = await get(`/job-matches/${jobId}`).expect(200);
    await post('/job-matches/recompute', { force: true }).expect(201);
    const m2 = await get(`/job-matches/${jobId}`).expect(200);
    expect(m1.body.score).toBe(m2.body.score);
    expect(m1.body.score).toBeGreaterThanOrEqual(50);
    expect(m1.body.result.matchedSkills).toEqual(expect.arrayContaining(['React.js', 'Node.js']));
    expect(JSON.stringify(m1.body)).not.toMatch(/probability/i);
  });

  it('tracks an application; "applied" requires the user to confirm they submitted it', async () => {
    const r = await post(`/applications/from-job/${jobId}`).expect(201);
    appId = r.body._id;
    await post(`/applications/from-job/${jobId}`).expect(409);
    const bad = await post(`/applications/${appId}/status`, { status: 'applied' }).expect(400);
    expect(bad.body.code ?? bad.body.message).toBeTruthy();
    const ok = await post(`/applications/${appId}/status`, { status: 'applied', confirmSubmittedByUser: true }).expect(201);
    expect(ok.body.appliedAt).toBeTruthy();
    expect(ok.body.followUpAt).toBeTruthy();
    const board = await get('/applications/board').expect(200);
    expect(board.body.applied).toHaveLength(1);
  });

  it('freezes what was sent: append-only snapshot, evidence, outcome; no submission date without confirmation', async () => {
    const a = (await get(`/applications/${appId}`).expect(200)).body;
    expect(a.versions).toHaveLength(1);
    expect(a.confirmation).toMatchObject({ by: 'user' });
    const before = (await get(`/applications/${appId}/versions/1`).expect(200)).body;
    expect(before.job.title).toBe(a.title);
    expect(before.contentHash).toMatch(/^[a-f0-9]{64}$/);
    // The live job changes; the snapshot does not, and the model refuses updates.
    const db = mongoose.connection.readyState === 1 ? mongoose.connection : await mongoose.createConnection(MONGO).asPromise();
    await db.collection('jobs').updateOne({ _id: new mongoose.Types.ObjectId(jobId) }, { $set: { description: 'FIXTURE edited later' } });
    expect((await get(`/applications/${appId}/versions/1`)).body.job.description).toBe(before.job.description);
    await db.collection('jobs').updateOne({ _id: new mongoose.Types.ObjectId(jobId) }, { $set: { description: before.job.description } });
    if (db !== mongoose.connection) await db.close();

    const b = (await post('/applications', { title: 'FIXTURE Analyst', company: 'FIXTURE Snapshots Ltd', status: 'researching' }).expect(201)).body;
    expect(b.status).toBe('researching');
    await post('/applications', { title: 'FIXTURE Other', company: 'FIXTURE Backdate Ltd', appliedAt: new Date().toISOString() }).expect(400);
    await patch(`/applications/${b._id}`, { appliedAt: new Date().toISOString() }).expect(400);
    await post(`/applications/${b._id}/status`, { status: 'applied', confirmSubmittedByUser: true, submittedAt: new Date(Date.now() + 3 * 86400_000).toISOString() }).expect(400);
    const two = await Promise.all([1, 2].map(() => post(`/applications/${b._id}/status`, { status: 'applied', confirmSubmittedByUser: true, method: 'company_site', reference: 'FIX-1', submittedAt: '2026-01-05T06:00:00.000Z' })));
    expect(two.filter((r) => r.status === 201).length).toBeGreaterThanOrEqual(1);
    const sent = (await get(`/applications/${b._id}`)).body;
    expect(sent.versions).toHaveLength(1); // a double click records one submission
    expect(sent).toMatchObject({ appliedAt: '2026-01-05T06:00:00.000Z', confirmation: { method: 'company_site', reference: 'FIX-1' } });
    for (let i = 0; i < 15; i++) {
      const c = (await post('/applications', { title: `FIXTURE Race ${i}`, company: 'FIXTURE Race Ltd' }).expect(201)).body;
      const rs = await Promise.all([0, 5, 10, 15].map(async (ms) => {
        await new Promise((r) => setTimeout(r, ms));
        return (await post(`/applications/${c._id}/status`, { status: 'applied', confirmSubmittedByUser: true })).status;
      }));
      expect(rs.every((x) => x === 201 || x === 409)).toBe(true);
      expect((await get(`/applications/${c._id}`)).body.versions).toHaveLength(1);
      await agent.delete(`/api/v1/applications/${c._id}`).set('x-csrf-token', csrf).expect(200);
    }
    await post(`/applications/${b._id}/status`, { status: 'interview' }).expect(201);
    const rej = await post(`/applications/${b._id}/status`, { status: 'rejected', note: 'Position filled' }).expect(201);
    expect(rej.body.outcome).toMatchObject({ result: 'rejected', stage: 'interview', reason: 'Position filled' });
    const back = await post(`/applications/${b._id}/status`, { status: 'interview' }).expect(201);
    expect(back.body.outcome).toBeUndefined();
    await agent.delete(`/api/v1/applications/${b._id}`).set('x-csrf-token', csrf).expect(200);
  });

  it('location settings: a UK user gets their own areas, stored jobs are re-classified, and it is reversible', async () => {
    const d = (await get('/jobs/location-settings').expect(200)).body;
    expect(d.saved).toBe(false);
    const tier = async () => (await get(`/jobs/${jobId}`)).body.locationTier ?? (await get(`/jobs/${jobId}`)).body.job?.locationTier;
    const original = await tier();
    const gb = d.presets.find((p: any) => p.code === 'gb');
    const saved = (await put('/jobs/location-settings', { locations: { homeCountry: gb, areas: [{ label: 'London', terms: [] }] }, careerFields: ['design', 'nonsense'] }).expect(200)).body;
    expect(saved.labels['1']).toBe('London');
    expect(saved.labels['4']).toBe('Remote United Kingdom');
    expect(saved.careerFields).toEqual(['design']);
    expect(saved.reclassified).toBeGreaterThanOrEqual(1);
    expect(await tier()).not.toBe(original);
    await put('/jobs/location-settings', { locations: { homeCountry: gb, areas: [1, 2, 3, 4].map((n) => ({ label: `Area ${n}`, terms: [] })) } }).expect(400);
    await put('/jobs/location-settings', { locations: d.preferences, careerFields: [] }).expect(200);
    expect(await tier()).toBe(original);
  });

  it('generates a fact-only cover letter without AI and versions edits', async () => {
    const r = await post('/application-documents/cover-letter', { jobId }).expect(201);
    expect(r.body.generatedBy).toBe('template');
    expect(r.body.content).toContain('FIXTURE Labs');
    expect(r.body.content).not.toMatch(/\d+%/);
    const u = await put(`/application-documents/${r.body._id}`, { content: `${r.body.content}\n\nP.S. edited` }).expect(200);
    expect(u.body.version).toBe(2);
    const pdf = await get(`/application-documents/${r.body._id}/export?format=pdf`).expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
  });

  it('creates a resume version from the profile and exports DOCX', async () => {
    const v = await post('/resumes/versions/from-profile').expect(201);
    const d = await get(`/resumes/versions/${v.body._id}/export?format=docx`).expect(200);
    expect(d.headers['content-type']).toContain('wordprocessingml');
  });

  it('email: preview opens a central approval; only the human decision gives a token; content is locked; fails clearly without Gmail', async () => {
    const msg = { to: 'recruiter@example.com', subject: 'FIXTURE subject', body: 'FIXTURE body', applicationId: appId };
    const p = await post('/email/preview', msg).expect(201);
    expect(p.body.canSend).toBe(false);
    expect(p.body.approvalToken).toBeUndefined();
    expect(p.body.approval).toMatchObject({ action: 'email.send', tier: 'external', platform: 'gmail', status: 'pending' });
    const approvalId = p.body.approval.id;
    // Not approved yet: refused.
    await post('/email/send', { ...msg, approvalId, approvalToken: 'x'.repeat(32) }).expect(403);
    const d = await post(`/approvals/${approvalId}/decision`, { approve: true }).expect(201);
    const approvalToken = d.body.approvalToken;
    await post('/email/send', { ...msg, body: 'changed', approvalId, approvalToken }).expect(403);
    await post('/email/send', { ...msg, approvalId, approvalToken: 'x'.repeat(32) }).expect(403);
    const s = await post('/email/send', { ...msg, approvalId, approvalToken }).expect(400);
    expect(s.body.code ?? s.body.message).toMatch(/GMAIL_NOT_CONNECTED|not connected/i);
    // The failed connection check did not use the approval up.
    expect((await get(`/approvals/${approvalId}`).expect(200)).body.status).toBe('approved');
  });

  it('recruiter CRM: duplicate detection and manual LinkedIn send flow', async () => {
    const r = await post('/recruiters', { name: 'FIXTURE Recruiter', company: 'FIXTURE Labs', linkedinUrl: 'https://www.linkedin.com/in/fixture-recruiter/' }).expect(201);
    await post('/recruiters', { name: 'Someone', linkedinUrl: 'https://linkedin.com/in/fixture-recruiter' }).expect(409);
    const d = await post('/outreach/generate', { channel: 'linkedin_connection', recruiterId: r.body._id, jobId, purpose: 'introduction' }).expect(201);
    expect(d.body.status).toBe('draft');
    expect(d.body.body.length).toBeLessThanOrEqual(300);
    await post(`/outreach/${d.body._id}/mark-sent`).expect(400);
    await patch(`/outreach/${d.body._id}`, { status: 'approved' }).expect(200);
    await post(`/outreach/${d.body._id}/mark-sent`).expect(201);
    const rec = await get(`/recruiters/${r.body._id}`).expect(200);
    // A connection note was sent: that is a request, not a message yet.
    expect(rec.body.status).toBe('connection_requested');
    expect(rec.body.communications).toHaveLength(1);
  });

  it('interview prep works offline (bank + profile projects) and scores mock answers', async () => {
    const p = await post('/interviews/preps', { jobId, count: 6 }).expect(201);
    expect(p.body.questions.length).toBeGreaterThanOrEqual(4);
    const a = await post(`/interviews/preps/${p.body._id}/answers`, { questionIndex: 0, answer: 'The call stack runs code; promises go to the microtask queue which drains before the next macrotask like setTimeout.' }).expect(201);
    expect(a.body.feedbackBy).toMatch(/offline/);
    expect(typeof a.body.score).toBe('number');
  });

  it('orchestrator chat answers from data when no AI is configured', async () => {
    const r = await post('/agents/chat', { message: 'What are my best job matches?' }).expect(201);
    expect(r.body.providerId).toBe('offline');
    expect(r.body.intents).toContain('matching');
    expect(r.body.answer).toContain('FIXTURE Full Stack Developer');
  });

  it('automation: default rules exist and "run now" works without queues', async () => {
    const rules = await get('/automation/rules').expect(200);
    expect(rules.body.map((r: any) => r.task).sort()).toEqual(['daily_report', 'expiry_check', 'follow_up_reminders', 'full_scan', 'growth_reminders', 'incremental_scan', 'journal_weekly', 'monthly_report', 'portfolio_review', 'weekly_report']);
    const inc = rules.body.find((r: any) => r.task === 'incremental_scan');
    expect(inc).toMatchObject({ cron: '0 9-20 * * *', timezone: 'Asia/Kolkata' });
    const exp = rules.body.find((r: any) => r.task === 'expiry_check');
    const run = await post(`/automation/rules/${exp._id}/run`).expect(201);
    expect(run.body.queued).toBe(false);
    await patch(`/automation/rules/${exp._id}`, { cron: '*/5 * * * *' }).expect(400);
  });

  it('dashboard and analytics return real counts', async () => {
    const d = await get('/dashboard').expect(200);
    expect(d.body.applicationsByStatus.applied).toBe(1);
    const a = await get('/analytics?days=30').expect(200);
    expect(a.body.funnel.applied).toBe(1);
    expect(a.body.note).toMatch(/too few for percentages/);
    expect(a.body.rates.responseRate).toMatchObject({ n: 1, pct: null });
  });

  it('data export removes secrets', async () => {
    const r = await get('/data/export').expect(200);
    const text = Buffer.isBuffer(r.body) ? r.body.toString() : JSON.stringify(r.body);
    expect(text).not.toMatch(/apiKeyEnc|tokenEnc|storagePath|passwordHash/);
  });

  it('isolates users from each other', async () => {
    const other = request.agent(app.getHttpServer());
    await other.post('/api/v1/auth/register').send({ name: 'Other', email: 'other@example.com', password: 'Another-Strong-Pass-7' }).expect(201);
    await other.get(`/api/v1/jobs/${jobId}`).expect(404);
    await other.get(`/api/v1/applications/${appId}`).expect(404);
  });
});
