/**
 * CareerOS v3 (e2e): Evidence Vault, skill evidence, timeline, document versions.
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

const { createApp } = createRequire(__filename)('../dist/main.js');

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

  it('another user cannot read or link these records', async () => {
    const other = request.agent(app.getHttpServer());
    const c = (await other.post('/api/v1/auth/register').send({ name: 'Other', email: 'other-v3@example.com', password: 'Another-Strong-Pass-7' }).expect(201)).body.csrfToken;
    expect((await other.get('/api/v1/evidence/achievements').expect(200)).body).toEqual([]);
    await other.patch(`/api/v1/evidence/achievements/${achId}`).set('x-csrf-token', c).send({ title: 'FIXTURE stolen' }).expect(404);
    await other.post('/api/v1/evidence/achievements').set('x-csrf-token', c).send({ title: 'FIXTURE', evidenceRefs: [{ kind: 'experience', id: expId }] }).expect(400);
  });
});
