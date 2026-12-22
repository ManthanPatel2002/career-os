/**
 * CareerOS v3 (e2e): Evidence Vault, skill evidence, timeline, document versions; contacts, target companies, pay, quality checklist;
 * skill gaps by role, listing quality and questions, rates with sample sizes.
 * Real MongoDB (database careeros_v3_e2e). The AI provider is a FAKE local server (mocked), all data are FIXTURES.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { readdirSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { createRequire } from 'node:module';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_v3_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-v3`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DataUpgrades } = load('../dist/database/upgrades.js');
const { JobSourcesService } = load('../dist/modules/job-sources/job-sources.js');
const { DbService } = load('../dist/database/database.module.js');
const { MatchingService } = load('../dist/modules/matching/matching.js');

describe('CareerOS v3 (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let llm: Server;
  let llmReply: unknown = {};
  let expId = '';
  let docId = '';
  let achId = '';
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const patch = (url: string, body: object) => agent.patch(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const del = (url: string) => agent.delete(`/api/v1${url}`).set('x-csrf-token', csrf);
  const get = (url: string) => agent.get(`/api/v1${url}`);
  const upload = (url: string, text: string, name: string) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).attach('file', Buffer.from(text), { filename: name, contentType: 'text/plain' });

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    llm = createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ model: 'fake', message: { role: 'assistant', content: JSON.stringify(llmReply) }, done: true, choices: [{ message: { content: JSON.stringify(llmReply) } }] }));
    });
    await new Promise<void>((r) => llm.listen(0, '127.0.0.1', r));
    app = await createApp();
    await app.init();
    agent = request.agent(app.getHttpServer());
    csrf = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Nurse', email: 'v3@example.com', password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
  });
  afterAll(async () => {
    await app?.close();
    llm?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  it('skill evidence: demonstrated, supported and self-reported; unconfirmed items do not count', async () => {
    expId = (await post('/profile/items', { type: 'experience', title: 'FIXTURE Ward Manager', organization: 'FIXTURE Clinic', startDate: '2020-01', endDate: '2023-01', bullets: ['People management for the night shift'] }).expect(201)).body._id;
    await post('/profile/items', { type: 'project', title: 'FIXTURE Unchecked', skills: ['Tableau'], verification: 'extracted' }).expect(201);
    await post('/profile/items', { type: 'certification', title: 'FIXTURE Negotiation course', startDate: '2021-05', expiresAt: '2022-05', credentialId: 'F-1' }).expect(201);
    for (const title of ['People Management', 'Negotiation', 'Tableau']) await post('/profile/items', { type: 'skill', title, proficiency: 4 }).expect(201);
    await post('/profile/items', { type: 'skill', title: 'Mentoring', proficiency: 9 }).expect(400);
    const r = (await get('/evidence/skills').expect(200)).body;
    const by = Object.fromEntries(r.skills.map((s: any) => [s.name, s]));
    expect(by['People Management']).toMatchObject({ strength: 'demonstrated', spanMonths: 36, lastUsed: '2023-01', proficiency: 4 });
    expect(by.Negotiation.strength).toBe('supported');
    expect(by.Tableau).toMatchObject({ strength: 'self_reported', refs: [], unconfirmed: [{ label: 'FIXTURE Unchecked' }] });
    expect(r.counts).toEqual({ demonstrated: 1, supported: 1, self_reported: 1 });
  });

  it('experience years count overlapping roles once', async () => {
    const other = (await post('/profile/items', { type: 'experience', title: 'FIXTURE Tutor', startDate: '2021-01', endDate: '2022-01' }).expect(201)).body._id;
    expect((await get('/profile/summary').expect(200)).body.totalYears).toBe(3);
    await del(`/profile/items/${other}`).expect(200);
  });

  it('timeline: dated entries newest first, expired credentials marked', async () => {
    const t = (await get('/evidence/timeline').expect(200)).body;
    expect(t.entries[0].title).toBe('FIXTURE Ward Manager');
    expect(t.entries.find((e: any) => e.type === 'certification').expired).toBe(true);
    expect(t.undated.map((e: any) => e.title)).toContain('FIXTURE Unchecked');
  });

  it('documents: new versions keep the old file; the same file is refused; nothing leaks a path', async () => {
    docId = (await upload('/career-documents?category=performance_review&title=FIXTURE%20Review', 'Falls dropped by 30% in 2022.', 'review.txt').expect(201)).body._id;
    await upload(`/career-documents/${docId}/versions`, 'Falls dropped by 30% in 2022.', 'review.txt').expect(409);
    const v2 = await upload(`/career-documents/${docId}/versions`, 'Falls dropped by 30% in 2022. Signed.', 'review-signed.txt').expect(201);
    expect(v2.body.version).toBe(2);
    await patch(`/career-documents/${docId}`, { tags: ['safety'] }).expect(200);
    const list = await get('/career-documents').expect(200);
    expect(list.body[0]).toMatchObject({ version: 2, tags: ['safety'], fileName: 'review-signed.txt' });
    expect(list.body[0].previousVersions[0]).toMatchObject({ version: 1, fileName: 'review.txt' });
    for (const r of [v2, list, await get('/data/export')]) expect(Buffer.isBuffer(r.body) ? r.body.toString() : JSON.stringify(r.body)).not.toMatch(/storagePath|e2e-storage/);
    expect((await get(`/career-documents/${docId}/file?version=1`).buffer(true)).text ?? '').toBe('Falls dropped by 30% in 2022.');
    expect((await get(`/career-documents/${docId}/file`).buffer(true)).text ?? '').toMatch(/Signed/);
    await get(`/career-documents/${docId}/file?version=7`).expect(404);
  });

  it('assistant: sorts the note, saves nothing, and drops an AI draft that invents a number (FAKE provider)', async () => {
    const note = 'Patients kept falling at night. I was asked to fix it. I introduced hourly rounds. Falls dropped by 30%.';
    const r = (await post('/evidence/assist', { note }).expect(201)).body;
    expect(r).toMatchObject({ generatedBy: 'rules', notice: null, draft: { situation: 'Patients kept falling at night.', result: 'Falls dropped by 30%.' } });
    expect(r.questions.join()).toMatch(/30%/);
    expect((await get('/evidence/achievements')).body).toEqual([]);

    const port = (llm.address() as AddressInfo).port;
    await post('/settings/ai/providers', { id: 'fake', kind: 'ollama', label: 'FAKE', baseUrl: `http://127.0.0.1:${port}`, model: 'fake', enabled: true, allowPersonalData: true }).expect(201);
    llmReply = { title: 'Cut falls', situation: 'Patients fell at night.', task: 'Fix it.', action: 'I introduced hourly rounds.', result: 'Falls dropped by 30%.' };
    expect((await post('/evidence/assist', { note })).body).toMatchObject({ generatedBy: 'llm:fake', draft: { title: 'Cut falls' } });
    llmReply = { title: 'Cut falls', situation: '', task: '', action: 'I introduced hourly rounds.', result: 'Falls dropped by 30%, saving $50,000.' };
    const bad = (await post('/evidence/assist', { note })).body;
    expect(bad.generatedBy).toBe('rules');
    expect(bad.notice).toMatch(/\$50,000/);
    expect(JSON.stringify(bad.draft)).not.toContain('50,000');
    await del('/settings/ai/providers/fake').expect(200);
  });

  it('a number needs evidence before a record is ready; deleting the proof withdraws it everywhere', async () => {
    const star = { title: 'FIXTURE Fewer falls', situation: 'Patients fell at night.', task: 'I owned the fix.', action: 'I introduced hourly rounds.', result: 'Falls dropped by 30%.' };
    const a = (await post('/evidence/achievements', star).expect(201)).body;
    achId = a._id;
    expect(a).toMatchObject({ status: 'draft', visibility: 'private', usable: false });
    expect((await post(`/evidence/achievements/${achId}/ready`, { ready: true }).expect(400)).body.message).toMatch(/30%/);

    await patch(`/evidence/achievements/${achId}`, { evidenceRefs: [{ kind: 'document', id: 'a'.repeat(24) }] }).expect(400);
    await patch(`/evidence/achievements/${achId}`, { evidenceRefs: [{ kind: 'link', url: 'http://example.com' }] }).expect(400);
    await patch(`/evidence/achievements/${achId}`, { metrics: [{ claim: '30%', evidenceIndex: 3 }] }).expect(400);
    const linked = (await patch(`/evidence/achievements/${achId}`, { evidenceRefs: [{ kind: 'document', id: docId }], metrics: [{ claim: '30%', evidenceIndex: 0 }] }).expect(200)).body;
    expect(linked).toMatchObject({ strength: 'proven', issues: [] });
    expect((await get('/career-documents')).body[0].usedAsEvidence).toBe(1);

    const search = async () => (await post('/knowledge/search', { query: 'hourly rounds falls at night' })).body.some((h: any) => h.sourceType === 'achievement');
    await post(`/evidence/achievements/${achId}/ready`, { ready: true }).expect(201);
    expect(await search()).toBe(false); // ready but still private
    expect((await patch(`/evidence/achievements/${achId}`, { visibility: 'shareable' }).expect(200)).body.usable).toBe(true);
    expect(await search()).toBe(true);
    await patch(`/evidence/achievements/${achId}`, { visibility: 'private' }).expect(200);
    expect(await search()).toBe(false);
    await patch(`/evidence/achievements/${achId}`, { visibility: 'shareable' }).expect(200);

    // An edit that adds an unproven number sends it back to draft.
    expect((await patch(`/evidence/achievements/${achId}`, { result: 'Falls dropped by 30% and we saved 400 hours.' }).expect(200)).body).toMatchObject({ status: 'draft', usable: false });
    await patch(`/evidence/achievements/${achId}`, { result: star.result }).expect(200);
    await post(`/evidence/achievements/${achId}/ready`, { ready: true }).expect(201);
    expect(await search()).toBe(true);

    const files = () => readdirSync(process.env.STORAGE_DIR!, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
    expect(files()).toBe(2);
    await del(`/career-documents/${docId}`).expect(200);
    expect(files()).toBe(0); // the earlier version is deleted too
    expect(await search()).toBe(false);
    const after = (await get('/evidence/achievements')).body[0];
    expect(after.usable).toBe(false);
    expect(after.issues.map((i: any) => i.code)).toContain('evidence_missing');
  });

  it('letters state only recorded facts: no invented headline, employer, current job or relocation', async () => {
    const job = (await post('/jobs/import', { title: 'FIXTURE Ward Lead', company: 'FIXTURE Hospital', location: 'Remote', description: 'We need a ward lead with people management experience and negotiation skills.', url: 'https://example.com/jobs/ward' }).expect(201)).body;
    const jobId = job._id ?? job.job?._id ?? job.id;
    const letter = (await post('/application-documents/cover-letter', { jobId }).expect(201)).body.content as string;
    expect(letter).toMatch(/most recently as FIXTURE Ward Manager at FIXTURE Clinic/);
    expect(letter).not.toMatch(/software engineer|currently|undefined|Gujarat/i);
  });

  describe('M2', () => {
    let userId = '';
    const imp = async (title: string, company: string, extra: object = {}) => {
      const r = (await post('/jobs/import', { title, company, location: 'Remote', description: `We need people management and negotiation skills for ${title}.`, url: `https://jobs.example.com/${encodeURIComponent(title)}`, ...extra }).expect(201)).body;
      return (r._id ?? r.job?._id ?? r.id) as string;
    };

    it('upgrade: old contacts become recruiters and untouched old weights move to the new defaults; custom ones stay', async () => {
      const db = app.get(DbService);
      userId = (await get('/auth/me').expect(200)).body.id;
      const old = { skills: 30, experience: 20, projects: 15, responsibilities: 15, seniority: 10, location: 5, other: 5 };
      await db.settings.collection.updateOne({ userId: new mongoose.Types.ObjectId(userId) }, { $set: { matchWeights: old } });
      const ins = await db.recruiters.collection.insertOne({ userId: new mongoose.Types.ObjectId(userId), name: 'FIXTURE Old Contact', status: 'engaged', communications: [{ channel: 'email', direction: 'inbound', summary: 'hello', occurredAt: new Date('2025-01-01') }], lastContactedAt: new Date('2025-01-01') });
      await app.get(DataUpgrades).onApplicationBootstrap();
      const c = (await get(`/recruiters/${ins.insertedId}`).expect(200)).body;
      expect(c).toMatchObject({ category: 'recruiter', communications: [{ summary: 'hello' }] });
      expect((await get('/settings').expect(200)).body.matchWeights).toMatchObject({ skills: 25, compensation: 5 });

      await db.settings.collection.updateOne({ userId: new mongoose.Types.ObjectId(userId) }, { $set: { matchWeights: { ...old, skills: 40 } } });
      await app.get(DataUpgrades).onApplicationBootstrap();
      expect((await db.settings.findOne({ userId }).lean()).matchWeights).toEqual({ ...old, skills: 40 });
      await db.settings.collection.updateOne({ userId: new mongoose.Types.ObjectId(userId) }, { $set: { matchWeights: { ...old, skills: 25, compensation: 5 } } });
      // Quiet relationship: engaged, silent for months, nothing planned.
      expect((await get('/contacts?quiet=true').expect(200)).body.items.map((x: any) => x.name)).toEqual(['FIXTURE Old Contact']);
    });

    it('contacts: categories, tags, goals; /recruiters is the same list; interactions set the follow-up', async () => {
      const m = (await post('/contacts', { name: 'FIXTURE Mentor', company: 'FIXTURE Hospital Ltd', category: 'mentor', tags: ['alumni'], goal: 'Advice on moving into management' }).expect(201)).body;
      await post('/contacts', { name: 'X', category: 'enemy' }).expect(400);
      expect((await get('/contacts?category=mentor').expect(200)).body.items).toHaveLength(1);
      expect((await get('/recruiters?category=recruiter').expect(200)).body.items.map((x: any) => x.name)).toEqual(['FIXTURE Old Contact']);
      expect((await get('/contacts?tag=alumni').expect(200)).body.total).toBe(1);
      const c = (await post(`/contacts/${m._id}/communications`, { channel: 'call', direction: 'outbound', summary: 'Talked about the role', occurredAt: '2026-01-10T10:00:00.000Z', nextFollowUpAt: '2026-02-10T10:00:00.000Z' }).expect(201)).body;
      expect(c).toMatchObject({ status: 'contacted', category: 'mentor', lastContactedAt: '2026-01-10T10:00:00.000Z', nextFollowUpAt: '2026-02-10T10:00:00.000Z' });
      // Logging an older talk does not move "last contacted" back, and an edit does not reset the category.
      expect((await post(`/contacts/${m._id}/communications`, { channel: 'meeting', direction: 'outbound', summary: 'Earlier talk', occurredAt: '2025-06-01T10:00:00.000Z' }).expect(201)).body.lastContactedAt).toBe('2026-01-10T10:00:00.000Z');
      expect((await patch(`/contacts/${m._id}`, { role: 'Director' }).expect(200)).body).toMatchObject({ category: 'mentor', status: 'contacted' });
    });

    it('pay: read from the posting and scored only in the same currency', async () => {
      await agent.put('/api/v1/profile').set('x-csrf-token', csrf).send({ preferences: { expectedSalaryMin: 100000, salaryCurrency: 'USD' } }).expect(200);
      const low = await imp('FIXTURE Night Lead', 'FIXTURE Hospital', { description: 'We need people management skills for nights.\nUSD 60,000.00 - 70,000.00 per year' });
      const inr = await imp('FIXTURE Day Lead', 'FIXTURE Hospital Ltd', { description: 'We need people management skills for days.\nCTC 8 - 12 LPA' });
      const pay = async (id: string) => (await get(`/job-matches/${id}`).expect(200)).body.result.factors.find((f: any) => f.key === 'compensation');
      expect(await pay(low)).toMatchObject({ score: 0.1, detail: expect.stringMatching(/below your minimum of USD 100,000/) });
      expect(await pay(inr)).toMatchObject({ score: 0.6, detail: expect.stringMatching(/Not compared/) });
      // A value stored by an older parser is corrected when the job is scored again.
      const db = app.get(DbService);
      await db.jobs.updateOne({ _id: low }, { $set: { salary: { min: 600007000000, max: null, currency: 'USD', period: 'year' } } });
      await post('/job-matches/recompute', { force: true }).expect(201);
      expect((await db.jobs.findById(low).lean()).salary).toMatchObject({ min: 60000, max: 70000, currency: 'USD', period: 'year' });
    });

    it('target companies: counted from records, joined by name and alias; stages are suggested, never moved', async () => {
      expect((await get('/companies/suggestions').expect(200)).body[0]).toMatchObject({ name: expect.stringMatching(/FIXTURE Hospital/), openRoles: 3 });
      const c = (await post('/companies', { name: 'FIXTURE Hospital', website: 'https://hospital.example.com' }).expect(201)).body;
      await post('/companies', { name: 'fixture hospital ltd.' }).expect(409);
      await post('/companies', { name: 'FIXTURE Elsewhere', website: 'javascript:alert(1)' }).expect(400);
      let d = (await get(`/companies/${c._id}`).expect(200)).body;
      expect(d).toMatchObject({ stage: 'interested', openRoleCount: 3, postsSeen: 3, suggestion: { stage: expect.stringMatching(/job_found|networking/) } });
      expect(d.contacts.map((x: any) => x.name)).toEqual(['FIXTURE Mentor']);
      expect(d.tech.find((t: any) => t.skill === 'People Management')).toMatchObject({ posts: 3, mine: true });
      expect(d.pay).toEqual(expect.arrayContaining(['USD 60,000–70,000 a year']));
      expect(d.trend).toHaveLength(6);

      await imp('FIXTURE Clinic Lead', 'FIXTURE Hospital Group North');
      await patch(`/companies/${c._id}`, { aliases: ['FIXTURE Hospital Group North'] }).expect(200);
      expect((await get(`/companies/${c._id}`)).body.openRoleCount).toBe(4);

      await post(`/companies/${c._id}/research`, { topic: 'size', text: 'About 900 staff', sourceUrl: 'https://hospital.example.com/about' }).expect(201);
      d = (await post(`/companies/${c._id}/research`, { topic: 'culture', text: 'My mentor says teams are small' }).expect(201)).body;
      expect(d.research.map((r: any) => r.sourceUrl)).toEqual(['https://hospital.example.com/about', null]);
      expect((await del(`/companies/${c._id}/research/${d.research[1]._id}`).expect(200)).body.research).toHaveLength(1);
      expect((await get('/companies').expect(200)).body[0]).toMatchObject({ stage: 'interested', researchCount: 1, contacts: 1 });
      expect((await post(`/companies/${c._id}/stage`, { stage: 'networking' }).expect(201)).body.stageHistory).toHaveLength(2);

      const other = (await post('/companies', { name: 'FIXTURE Empty Co' }).expect(201)).body;
      const cmp = (await get(`/companies/compare?ids=${c._id},${other._id}`).expect(200)).body;
      expect(cmp.map((x: any) => x.openRoles)).toEqual([4, 0]);
      expect(cmp[1]).toMatchObject({ bestMatch: null, lastPostAt: null, pay: [] });
      await get(`/companies/compare?ids=${c._id}`).expect(400);
    });

    it('one alert per target company and scan; a company marked not interested stays silent', async () => {
      const svc = app.get(JobSourcesService);
      const ids = [await imp('FIXTURE New A', 'FIXTURE Hospital'), await imp('FIXTURE New B', 'FIXTURE Hospital'), await imp('FIXTURE New C', 'FIXTURE Empty Co')];
      const empty = (await get('/companies')).body.find((x: any) => x.name === 'FIXTURE Empty Co');
      await post(`/companies/${empty._id}/stage`, { stage: 'not_interested' }).expect(201);
      expect(await svc.alertTargetCompanies(userId, ids, 'scan-1')).toBe(1);
      expect(await svc.alertTargetCompanies(userId, ids, 'scan-1')).toBe(0);
      const n = (await get('/notifications').expect(200)).body.items.filter((x: any) => x.type === 'target_company');
      expect(n).toHaveLength(1);
      expect(n[0].title).toBe('2 new roles at FIXTURE Hospital');
    });

    it('quality checklist: failures cannot be ticked away, ticks lapse when the fact changes, and the state is frozen on submission', async () => {
      const jobId = await imp('FIXTURE Quality Lead', 'FIXTURE Hospital');
      const appId = (await post(`/applications/from-job/${jobId}`).expect(201)).body._id;
      const q = async () => (await get(`/applications/${appId}/quality`).expect(200)).body;
      const item = (r: any, k: string) => r.items.find((x: any) => x.key === k);
      let r = await q();
      expect(r.items).toHaveLength(10);
      expect(item(r, 'resume_correct').state).toBe('fail');
      expect(item(r, 'destination')).toMatchObject({ state: 'pass' });
      expect((await post(`/applications/${appId}/quality`, { key: 'resume_correct', confirmed: true }).expect(400)).body.message).toMatch(/Fix this first/);
      await post(`/applications/${appId}/quality`, { key: 'nope', confirmed: true }).expect(400);
      r = (await post(`/applications/${appId}/quality`, { key: 'consent', confirmed: true }).expect(201)).body;
      expect(item(r, 'consent').confirmed).toBe(true);
      await patch(`/applications/${appId}`, { url: 'https://elsewhere.example.org/apply' }).expect(200);
      r = await q();
      expect(item(r, 'consent').confirmed).toBe(false);
      expect(item(r, 'destination').state).toBe('check');

      const version = (await post('/resumes/versions/from-profile', {}).expect(201)).body;
      // Saving other fields keeps the status (partial updates used to fill in defaults).
      expect((await patch(`/applications/${appId}`, { resumeVersionId: version._id, notes: 'FIXTURE note' }).expect(200)).body.status).toBe('shortlisted');
      expect(item(await q(), 'resume_correct').state).toBe('fail'); // a draft until approved
      await post(`/resumes/versions/${version._id}/approve`).expect(201);
      expect(item(await q(), 'resume_correct').state).not.toBe('fail');
      await post(`/applications/${appId}/status`, { status: 'applied', confirmSubmittedByUser: true }).expect(201);
      const v = (await get(`/applications/${appId}/versions/1`).expect(200)).body;
      expect(v.quality.items).toHaveLength(10);
      expect(item(v.quality, 'consent').confirmed).toBe(false);
      expect((await get('/companies')).body.find((x: any) => x.name === 'FIXTURE Hospital').suggestion).toMatchObject({ stage: 'applied' });
    });

    it('companies belong to one user and are exported and deleted with the rest', async () => {
      const c = (await get('/companies')).body[0];
      const other = request.agent(app.getHttpServer());
      const t = (await other.post('/api/v1/auth/register').send({ name: 'Third', email: 'third-v3@example.com', password: 'Another-Strong-Pass-8' }).expect(201)).body.csrfToken;
      await other.get(`/api/v1/companies/${c._id}`).expect(404);
      await other.post(`/api/v1/companies/${c._id}/stage`).set('x-csrf-token', t).send({ stage: 'offer' }).expect(404);
      expect(JSON.stringify((await get('/data/export')).body)).toContain('FIXTURE Hospital Group North');
    });
  });

  describe('M3', () => {
    let userId = '';
    const ids: string[] = [];
    const imp = async (title: string, company: string | undefined, description: string, extra: object = {}) => {
      const r = (await post('/jobs/import', { title, company, location: 'Remote', description, url: `https://jobs.example.com/m3/${ids.length}`, ...extra }).expect(201)).body;
      ids.push((r._id ?? r.job?._id ?? r.id) as string);
      return ids.at(-1)!;
    };

    it('skill gap: counted per employer from saved posts, compared with confirmed work', async () => {
      userId = (await get('/auth/me').expect(200)).body.id;
      const ask = 'You need people management, negotiation, Tableau and Power BI. 5+ years of experience.';
      await imp('FIXTURE Clinic Manager', 'FIXTURE One', ask);
      await imp('Senior FIXTURE Clinic Manager (Nights)', 'FIXTURE Two', `${ask} Also Kafka.`);
      // Same employer again: it does not count twice.
      await imp('FIXTURE Clinic Manager Pune', 'FIXTURE Two', `${ask} Kafka is a must.`);
      await imp('FIXTURE Clinic Receptionist', 'FIXTURE Three', ask);
      const g = (await get('/skill-intelligence/gap?role=FIXTURE%20Clinic%20Manager').expect(200)).body;
      expect(g).toMatchObject({ posts: 3, employers: 2, years: { median: 5, posts: 3 } });
      const by = Object.fromEntries(g.rows.map((r: any) => [r.skill, r]));
      // Last used 2023-01, only a certificate, imported project only, absent.
      expect(by['People Management']).toMatchObject({ state: 'refresh', employers: 2, required: 2, pct: 100, proficiency: 4 });
      expect(by.Negotiation.state).toBe('claimed');
      expect(by.Tableau.state).toBe('claimed');
      expect(by['Power BI']).toMatchObject({ state: 'missing', helpedBy: ['Tableau'], learnFirst: ['Microsoft Excel'] });
      expect(by.Kafka).toBeUndefined();
      expect(g.next.learn.map((r: any) => r.skill)).toEqual(['Power BI']);
      expect(g.examples.map((e: any) => e.company).sort()).toEqual(['FIXTURE One', 'FIXTURE Two']);
      await get('/skill-intelligence/gap?role=x').expect(400);
      await get('/skill-intelligence/gap?role=Senior').expect(400);
      expect((await get('/skill-intelligence/gap?role=Astronaut').expect(200)).body).toMatchObject({ posts: 0, rows: [] });
    });

    it('target roles, skill matrix and rising skills', async () => {
      await agent.put('/api/v1/profile').set('x-csrf-token', csrf).send({ preferences: { jobTitles: ['FIXTURE Clinic Manager', 'Senior FIXTURE Clinic Manager', 'FIXTURE Pilot'] } }).expect(200);
      expect((await get('/skill-intelligence/roles').expect(200)).body).toEqual([{ role: 'FIXTURE Clinic Manager', posts: 3, employers: 2 }, { role: 'FIXTURE Pilot', posts: 0, employers: 0 }]);
      const m = (await get('/skill-intelligence/matrix').expect(200)).body;
      expect(m.employers).toBe(2);
      expect(m.skills.find((s: any) => s.name === 'People Management')).toMatchObject({ strength: 'demonstrated', proficiency: 4, refresh: true, employers: 2 });
      expect((await get('/skill-intelligence/rising').expect(200)).body).toMatchObject({ enough: false, rising: [] });
    });

    it('listing quality: says what is missing, quotes wording worth checking, never accuses', async () => {
      const id = await imp('FIXTURE Data Clerk', undefined, 'Easy work from home for everyone, start now.\nCandidates must pay a registration fee of 500.\nShare your resume on WhatsApp +91 90000 00000.');
      const r = (await get(`/job-matches/${id}/insights`).expect(200)).body;
      const sig = Object.fromEntries(r.quality.signals.map((s: any) => [s.key, s]));
      expect(sig.wording).toMatchObject({ state: 'warn', quotes: ['Candidates must pay a registration fee of 500.', 'Share your resume on WhatsApp +91 90000 00000.'] });
      expect(sig.link.detail).toMatch(/has not confirmed/);
      expect(JSON.stringify(r)).not.toMatch(/fraud|scam/i);
      expect(r.questions).toEqual(expect.arrayContaining(['Who is the hiring company?', 'What is the pay range for this role?']));
      expect(r.strategy.steps[0].text).toMatch(/Check the employer first/);
      expect((await get(`/jobs?q=${encodeURIComponent('FIXTURE Data Clerk')}`).expect(200)).body.items[0].wordingWarnings).toEqual(['fee', 'chat_only']);
    });

    it('insights: relevant achievements, people you know, the employer’s own site, repeated listings', async () => {
      await post('/contacts', { name: 'FIXTURE Insider', company: 'FIXTURE One', category: 'colleague' });
      await post('/companies', { name: 'FIXTURE One', website: 'https://example.com' }).expect(201);
      const a = (await post('/evidence/achievements', { title: 'FIXTURE Rota redesign', situation: 'Nights were short of staff.', action: 'I rebuilt the rota using people management practice.', result: 'Shifts were covered.', evidenceRefs: [{ kind: 'experience', id: expId }], skills: ['People Management'], visibility: 'shareable' }).expect(201)).body;
      await post(`/evidence/achievements/${a._id}/ready`, { ready: true }).expect(201);
      const r = (await get(`/job-matches/${ids[0]}/insights`).expect(200)).body;
      expect(r.achievements).toEqual([{ id: a._id, title: 'FIXTURE Rota redesign', skills: ['People Management'] }]);
      expect(r.quality.signals.find((s: any) => s.key === 'employer').state).toBe('good');
      const steps = r.strategy.steps.map((s: any) => s.text).join('\n');
      expect(steps).toMatch(/Lead with “FIXTURE Rota redesign”/);
      expect(steps).toMatch(/Tableau experience carries over to Power BI/);
      expect(steps).toMatch(/You know FIXTURE Insider/);
      expect(r.questions.join(' ')).toMatch(/How much Power BI experience is needed from day one/);
    });

    it('older readings are refreshed, AI-refined ones are kept', async () => {
      const db = app.get(DbService);
      await db.jobs.updateOne({ _id: ids[0] }, { $set: { 'requirements.requiredSkills': ['Hiring'] }, $unset: { 'requirements.version': 1 } });
      await db.jobs.updateOne({ _id: ids[1] }, { $set: { 'requirements.requiredSkills': ['Negotiation'], 'requirements.method': 'llm+deterministic' }, $unset: { 'requirements.version': 1 } });
      await db.matches.updateMany({ userId }, { $set: { 'result.algorithmVersion': 'v5-deterministic', weightsHash: 'old' } });
      expect(await app.get(MatchingService).refreshOutdated()).toBeGreaterThan(4);
      expect((await db.jobs.findById(ids[0]).lean()).requirements.requiredSkills).toEqual(['Negotiation', 'People Management', 'Power BI', 'Tableau']);
      expect((await db.jobs.findById(ids[1]).lean()).requirements).toMatchObject({ requiredSkills: ['Negotiation'], version: 2 });
      expect(await app.get(MatchingService).refreshOutdated()).toBe(0);
    });

    it('rates: history decides, small samples give no percentage, groups are compared only when it is fair', async () => {
      const db = app.get(DbService);
      const uid = new mongoose.Types.ObjectId(userId);
      await db.applications.deleteMany({ userId });
      const day = (n: number) => new Date(Date.now() - n * 86400_000);
      const row = (source: string, status: string, steps: string[] = []) => ({ userId: uid, title: 'FIXTURE', company: 'FIXTURE', source, status, appliedAt: day(20), activity: [{ type: 'status', to: 'applied', at: day(20) }, ...steps.map((to, i) => ({ type: 'status', to, at: day(14 - i) }))] });
      await db.applications.collection.insertMany([row('Board A', 'rejected', ['interview', 'rejected']), row('Board A', 'applied'), row('Board B', 'withdrawn')]);
      let r = (await get('/analytics?days=30').expect(200)).body;
      expect(r.funnel).toEqual({ applied: 3, responded: 1, interviewed: 1, offers: 0, rejected: 1, waiting: 1 });
      expect(r.rates.responseRate).toEqual({ k: 1, n: 3, pct: null, low: null, high: null });
      expect(r.daysToResponse).toEqual({ median: 6, n: 1 });
      expect(r.bySource.verdict).toMatch(/Too few/);
      await db.applications.collection.insertMany([...Array.from({ length: 40 }, () => row('Board A', 'interview', ['interview'])), ...Array.from({ length: 40 }, () => row('Board B', 'applied'))]);
      r = (await get('/analytics?days=30').expect(200)).body;
      expect(r.note).toBeNull();
      expect(r.rates.responseRate.pct).toBe(49.4);
      expect(r.rates.responseRate.low).toBeLessThan(r.rates.responseRate.pct);
      expect(r.bySource.verdict).toMatch(/^Board A gets more responses than Board B/);
      expect((await get('/job-matches/skill-gaps').expect(200)).body.every((g: any) => g.of >= g.jobs)).toBe(true);
      await get('/job-matches?tier=8').expect(200);
    });

    it('belongs to one user', async () => {
      const other = request.agent(app.getHttpServer());
      await other.post('/api/v1/auth/register').send({ name: 'Fourth', email: 'fourth-v3@example.com', password: 'Another-Strong-Pass-9' }).expect(201);
      await other.get(`/api/v1/job-matches/${ids[0]}/insights`).expect(404);
      expect((await other.get('/api/v1/skill-intelligence/gap?role=FIXTURE%20Clinic%20Manager').expect(200)).body.posts).toBe(0);
      expect((await other.get('/api/v1/skill-intelligence/matrix').expect(200)).body.skills).toEqual([]);
      await request(app.getHttpServer()).get('/api/v1/skill-intelligence/roles').expect(401);
    });
  });

  it('another user cannot read or link these records', async () => {
    const other = request.agent(app.getHttpServer());
    const c = (await other.post('/api/v1/auth/register').send({ name: 'Other', email: 'other-v3@example.com', password: 'Another-Strong-Pass-7' }).expect(201)).body.csrfToken;
    expect((await other.get('/api/v1/evidence/achievements').expect(200)).body).toEqual([]);
    await other.patch(`/api/v1/evidence/achievements/${achId}`).set('x-csrf-token', c).send({ title: 'FIXTURE stolen' }).expect(404);
    await other.post('/api/v1/evidence/achievements').set('x-csrf-token', c).send({ title: 'FIXTURE', evidenceRefs: [{ kind: 'experience', id: expId }] }).expect(400);
  });
});
