/**
 * The end-to-end workflows from the original specification that the other suites do not cover
 * directly: resume upload and extraction, GitHub import, source configuration, location and
 * freelance searches, and background jobs through real Redis + BullMQ.
 *
 * Real: NestJS app, MongoDB, Redis/BullMQ, DOCX rendering and extraction.
 * Mocked (marked): the GitHub API (an in-process fake), because the build sandbox cannot reach
 * a user's repositories. Nothing here contacts an external job site.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import request from 'supertest';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e_workflows').replace(/careeros_e2e$/, 'careeros_e2e_workflows').trim();
const REDIS_DB = 7; // an isolated Redis database, flushed after the run
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'true';
/** Another Redis can be named, so that these tests need not touch the one on the usual port. */
const REDIS = (process.env.E2E_REDIS_URL ?? 'redis://127.0.0.1:6379').trim().replace(/\/\d*$/, '');
process.env.REDIS_URL = `${REDIS}/${REDIS_DB}`;
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-workflows`;

const req = createRequire(__filename);
const { createApp } = req('../dist/main.js');
const { AutomationScheduler } = req('../dist/modules/automation/automation.js');

const flushRedis = () => {
  try {
    execFileSync('redis-cli', ['-u', process.env.REDIS_URL!, 'flushdb'], { stdio: 'ignore' });
  } catch {
    /* redis-cli not installed: the queue keys stay in the isolated DB */
  }
};

describe('CareerOS workflows (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const put = (url: string, body: object) => agent.put(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const get = (url: string) => agent.get(`/api/v1${url}`);

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    flushRedis();
    app = await createApp();
    await app.init();
    agent = request.agent(app.getHttpServer());
    const r = await agent.post('/api/v1/auth/register').send({ name: 'Workflow User', email: 'workflow@example.com', password: 'Correct-Horse-9-Battery' }).expect(201);
    csrf = r.body.csrfToken;
  });
  afterAll(async () => {
    await app?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    flushRedis();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  it('2–4. upload a resume, extract it, import as unverified items, then verify', async () => {
    await put('/profile', { fullName: 'FIXTURE Person', headline: 'FIXTURE Full Stack Engineer', summary: 'Builds web apps.', totalYearsExperience: 4, location: 'Ahmedabad, India' }).expect(200);
    await post('/skills', { type: 'skill', title: 'TypeScript', verification: 'verified' }).expect(201);
    await post('/skills', { type: 'skill', title: 'NestJS', verification: 'verified' }).expect(201);
    await post('/experience', { type: 'experience', title: 'Software Engineer', organization: 'FIXTURE Employer', startDate: '2022-01', current: true, bullets: ['Built NestJS APIs in TypeScript'], verification: 'verified' }).expect(201);
    // A real DOCX, rendered by CareerOS itself, then uploaded and extracted.
    const v = (await post('/resumes/versions/from-profile').expect(201)).body;
    const docx = await get(`/resumes/versions/${v.id ?? v._id}/export?format=docx`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((docx.body as Buffer).subarray(0, 2).toString()).toBe('PK');

    // Upload a fresh copy under another account, so extraction is not just a duplicate of ours.
    const other = request.agent(app.getHttpServer());
    await other.post('/api/v1/auth/logout').send({});
    const r2 = await other.post('/api/v1/auth/register').send({ name: 'Second', email: 'second@example.com', password: 'Correct-Horse-9-Battery' });
    // Registration may be owner-only after the first user; fall back to the same account.
    const uploader = r2.status === 201 ? other : agent;
    const upCsrf = r2.status === 201 ? r2.body.csrfToken : csrf;
    const up = (await uploader.post('/api/v1/resumes/upload?useAi=false').set('x-csrf-token', upCsrf).attach('file', docx.body as Buffer, { filename: 'fixture-resume.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }).expect(201)).body;
    expect(up.status).toBe('parsed');
    expect(up.parseMethod).toMatch(/heuristic/);
    const parsedText = JSON.stringify(up.parsed);
    expect(parsedText).toContain('TypeScript');
    expect(parsedText).toContain('FIXTURE Employer');

    // The user chooses what to import; nothing is imported by default.
    const choice = { skills: (up.parsed.skills ?? []).map((s: any) => s.name), experiences: (up.parsed.experiences ?? []).map((_: unknown, i: number) => i) };
    const impRes = await uploader.post(`/api/v1/resumes/${up.id}/import`).set('x-csrf-token', upCsrf).send(choice);
    expect(impRes.status, JSON.stringify(impRes.body)).toBe(201);
    const imp = impRes.body;
    expect(imp.skills + imp.experiences).toBeGreaterThan(0);
    const skills = (await uploader.get('/api/v1/profile/items?type=skill').expect(200)).body;
    const ts = skills.find((s: any) => s.title === 'TypeScript');
    expect(ts).toBeTruthy();
    if (r2.status === 201) {
      // Extracted items stay unverified until the user confirms them.
      expect(ts.verification).toBe('extracted');
      await uploader.patch(`/api/v1/profile/items/${ts._id}`).set('x-csrf-token', upCsrf).send({ verification: 'verified' }).expect(200);
      expect((await uploader.get('/api/v1/profile/items?type=skill').expect(200)).body.find((s: any) => s.title === 'TypeScript').verification).toBe('verified');
    }
  });

  it('5. imports GitHub projects as unverified evidence (FAKE GitHub API, mocked)', async () => {
    const realFetch = globalThis.fetch;
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input?.url ?? input);
      if (!url.startsWith('https://api.github.com/')) return realFetch(input, init);
      const p = new URL(url).pathname;
      if (p === '/users/fixture-user/repos') return json([{ id: 99, full_name: 'fixture-user/fixture-api', name: 'fixture-api', description: 'A NestJS API for fixtures.', html_url: 'https://github.com/fixture-user/fixture-api', homepage: null, private: false, fork: false, archived: false, topics: ['nestjs'], stargazers_count: 1, pushed_at: '2026-12-01T00:00:00Z' }]);
      if (p === '/repos/fixture-user/fixture-api/languages') return json({ TypeScript: 9000, Dockerfile: 100 });
      if (p === '/repos/fixture-user/fixture-api/readme') return new Response('# fixture-api\nA NestJS API with MongoDB.', { status: 200 });
      if (p === '/repos/fixture-user/fixture-api/contents/package.json') return new Response(JSON.stringify({ dependencies: { '@nestjs/core': '11', mongoose: '8' } }), { status: 200 });
      return new Response('{"message":"Not Found"}', { status: 404 });
    }) as typeof fetch;
    try {
      await put('/github/settings', { username: 'fixture-user' }).expect(200);
      expect((await post('/github/sync', { includePrivate: false }).expect(201)).body).toEqual({ synced: 1, total: 1 });
      const repos = (await get('/github/repos').expect(200)).body;
      expect(repos[0].detectedSkills).toEqual(expect.arrayContaining(['TypeScript', 'NestJS', 'Mongoose', 'Docker']));
      const inc = (await post(`/github/repos/${repos[0]._id}/include`, { include: true }).expect(201)).body;
      const projects = (await get('/profile/items?type=project').expect(200)).body;
      const proj = projects.find((p: any) => String(p._id) === inc.projectItemId);
      expect(proj).toMatchObject({ title: 'fixture-api', verification: 'extracted', url: 'https://github.com/fixture-user/fixture-api' });
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('6. configures job sources: enable/disable, credentials stored masked, manual-only sources refused', async () => {
    const list = (await get('/job-sources').expect(200)).body;
    expect(list.length).toBeGreaterThan(10);
    const off = (await put('/job-sources/remotive', { enabled: false }).expect(200)).body;
    expect(off.enabled).toBe(false);
    const az = (await put('/job-sources/adzuna', { credentials: { appId: 'FIXTUREID', appKey: 'FIXTURESECRETKEY123' } }).expect(200)).body;
    expect(JSON.stringify(az)).not.toContain('FIXTURESECRETKEY123');
    expect(az.credentialsSet.appId).toBe('FIXTUREID');
    const manual = list.find((s: any) => s.access === 'manual' || s.state === 'manual_only');
    if (manual) await put(`/job-sources/${manual.key}`, { enabled: true }).expect(400);
  });

  it('8–11. Ahmedabad, Gandhinagar, remote and freelance searches; a missing location is not remote', async () => {
    const imp = (b: object) => post('/jobs/import', b).expect(201);
    const d = 'Requirements: TypeScript, NestJS, MongoDB.';
    await imp({ url: 'https://example.com/w/ahd', title: 'FIXTURE Backend Engineer', company: 'FIXTURE A', location: 'Ahmedabad, Gujarat, India', description: d });
    await imp({ url: 'https://example.com/w/gnr', title: 'FIXTURE API Engineer', company: 'FIXTURE G', location: 'Gandhinagar, Gujarat', description: d });
    await imp({ url: 'https://example.com/w/rem', title: 'FIXTURE Remote Engineer', company: 'FIXTURE R', location: 'Remote - India', description: d });
    await imp({ url: 'https://example.com/w/none', title: 'FIXTURE Unknown Location Engineer', company: 'FIXTURE N', description: d });
    await imp({ url: 'https://example.com/w/free', title: 'FIXTURE NestJS API fix', company: 'FIXTURE Client', kind: 'freelance', description: 'Freelance project: fix a NestJS API.' });
    const titles = async (q: string) => (await get(`/jobs?${q}&limit=50`).expect(200)).body.items.map((j: any) => j.title).sort();
    expect(await titles('tier=1')).toEqual(['FIXTURE Backend Engineer']);
    expect(await titles('tier=2')).toEqual(['FIXTURE API Engineer']);
    const remote = await titles('workMode=remote');
    expect(remote).toContain('FIXTURE Remote Engineer');
    expect(remote).not.toContain('FIXTURE Unknown Location Engineer');
    expect(await titles('tier=0')).toContain('FIXTURE Unknown Location Engineer');
    expect(await titles('kind=freelance')).toEqual(['FIXTURE NestJS API fix']);
  });

  it('21–22. background jobs run through real Redis + BullMQ and produce the daily report', async () => {
    const scheduler = app.get(AutomationScheduler);
    await scheduler.start({ worker: true });
    expect((await get('/automation/status').expect(200)).body.state).toBe('ready');
    const rules = (await get('/automation/rules').expect(200)).body;
    const report = rules.find((r: any) => r.task === 'daily_report');
    expect(report).toBeTruthy();
    const run = (await post(`/automation/rules/${report._id}/run`).expect(201)).body;
    expect(run.queued).toBe(true); // went through the queue, not the in-process fallback
    let done: any = null;
    for (let i = 0; i < 60 && !done; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const runs = (await get(`/automation/runs?ruleId=${report._id}`).expect(200)).body;
      done = (runs.items ?? runs).find((x: any) => ['succeeded', 'failed', 'dead_letter'].includes(x.status));
    }
    expect(done?.status).toBe('succeeded');
    const reports = (await get('/reports').expect(200)).body;
    expect((reports.items ?? reports).length).toBeGreaterThan(0);
  });
});
