/**
 * CareerOS redesign R6 (e2e): learning plan and week, interview prep pack and calendar file, texts for public profiles, documents.
 * Real MongoDB (database careeros_growth_e2e). GitHub is a FAKE; all data are FIXTURES.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import request from 'supertest';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_growth_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-growth`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');
const { JobsService } = load('../dist/modules/jobs/jobs.js');

const DAY = 86400_000;
const TZ = 'Asia/Kolkata';
const dayIn = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const weekday = () => ((new Date(`${dayIn(new Date())}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

describe('CareerOS redesign: learning, interviews, texts and documents (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let userId = '';
  let db: any;
  let nurseJob = '';
  let devJob = '';
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const put = (url: string, body: object) => agent.put(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const patch = (url: string, body: object) => agent.patch(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const del = (url: string) => agent.delete(`/api/v1${url}`).set('x-csrf-token', csrf);
  const get = (url: string) => agent.get(`/api/v1${url}`);
  const upload = (title: string, text: string, q = '') => agent.post(`/api/v1/career-documents?title=${encodeURIComponent(title)}${q}`).set('x-csrf-token', csrf).attach('file', Buffer.from(text), { filename: `${title}.txt`, contentType: 'text/plain' });
  const other = async () => {
    const a = request.agent(app.getHttpServer());
    const t = (await a.post('/api/v1/auth/register').send({ name: 'FIXTURE Other', email: `other${Date.now()}@example.com`, password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    return { get: (u: string) => a.get(`/api/v1${u}`), post: (u: string, b: object = {}) => a.post(`/api/v1${u}`).set('x-csrf-token', t).send(b), put: (u: string, b: object) => a.put(`/api/v1${u}`).set('x-csrf-token', t).send(b), patch: (u: string, b: object) => a.patch(`/api/v1${u}`).set('x-csrf-token', t).send(b) };
  };
  const raw = (id: string, title: string, company: string, description: string) => ({ externalId: id, url: `https://jobs.fixture.example/${id}`, title, company, location: 'Remote', remote: true, description, postedAt: new Date(), raw: {} });
  const realFetch = globalThis.fetch;
  let readme: string | null = null;
  const asked: string[] = [];
  const fakeGithub = (async (u: any, init: any) => {
    const url = String(u);
    if (!url.startsWith('https://api.github.com/')) return realFetch(u, init);
    asked.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    if (!url.includes('/repos/fixture-user/fixture-user') || readme === null) return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
    return url.endsWith('/readme') ? new Response(readme, { status: 200 }) : new Response(JSON.stringify({ private: false }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    globalThis.fetch = fakeGithub;
    app = await createApp();
    await app.init();
    db = app.get(DbService);
    agent = request.agent(app.getHttpServer());
    csrf = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Person', email: 'growth@example.com', password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    userId = String((await db.users.findOne({ email: 'growth@example.com' }).lean())._id);
    await put('/profile', { fullName: 'FIXTURE Person', headline: 'Full Stack Developer', email: 'growth@example.com', location: 'Pune, India', links: { linkedin: 'https://www.linkedin.com/in/fixture' }, preferences: { timezone: TZ, jobTitles: ['Full Stack Developer'] } }).expect(200);
    for (const title of ['React.js', 'Node.js']) await post('/skills', { type: 'skill', title, verification: 'verified' }).expect(201);
    await post('/profile/items', { type: 'project', title: 'Orders API', description: 'An API for orders.', skills: ['Node.js', 'React.js'], url: 'https://example.com/orders', verification: 'verified' }).expect(201);
    const text = (n: number) => `We need a Full Stack Developer. Must have: React.js, Node.js, Docker, AWS. ${n}+ years of experience with Node.js. You will own the checkout service end to end.`;
    await app.get(JobsService).ingest(userId, [
      ...[1, 2, 3, 4, 5, 6].map((n) => raw(`d${n}`, 'Full Stack Developer', `FIXTURE Company ${n}`, text(n))),
      raw('n1', 'Emergency Nurse', 'FIXTURE Hospital', 'Emergency Nurse wanted.\nResponsibilities:\n- Plan the care of eight patients on a night shift\n- Teach new colleagues how the triage desk works\nRequirements:\n- Triage\n- Patient communication'),
    ], 'manual');
    await post('/job-matches/recompute', { force: true }).expect(201);
    devJob = String((await db.jobs.findOne({ userId, externalId: 'd5' }).lean())?._id ?? (await db.jobs.findOne({ userId, company: 'FIXTURE Company 5' }).lean())._id);
    nurseJob = String((await db.jobs.findOne({ userId, company: 'FIXTURE Hospital' }).lean())._id);
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await app?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  describe('learning', () => {
    let goalId = '';
    it('suggests steps from saved posts with official links only, and saves nothing', async () => {
      const s = (await get('/growth/learning/suggest?role=Full Stack Developer').expect(200)).body;
      expect(s.posts).toBe(6);
      const docker = s.steps.find((x: any) => x.skills.includes('Docker') && x.type === 'documentation');
      expect(docker.url).toMatch(/^https:\/\/docs\.docker\.com/);
      expect(s.steps.some((x: any) => x.type === 'experiment')).toBe(true);
      expect(s.steps.some((x: any) => ['course', 'book'].includes(x.type))).toBe(false);
      expect((await get('/growth/learning').expect(200)).body.items).toHaveLength(0);
      expect((await get('/growth/learning/suggest?role=Astronaut').expect(200)).body).toMatchObject({ posts: 0, steps: [] });
    });
    it('makes the plan once: the same steps and the same goal are not made twice', async () => {
      const { steps } = (await get('/growth/learning/suggest?role=Full Stack Developer').expect(200)).body;
      const body = { role: 'Full Stack Developer', horizon: '90d', steps: steps.map(({ type, title, url, skills, projectId }: any) => ({ type, title, url, skills, projectId })) };
      const a = (await post('/growth/learning/plan', body).expect(201)).body;
      expect(a).toMatchObject({ madeGoal: true, added: steps.length, skipped: 0 });
      goalId = a.goalId;
      expect((await post('/growth/learning/plan', body).expect(201)).body).toEqual({ goalId, madeGoal: false, added: 0, skipped: steps.length });
      const l = (await get('/growth/learning').expect(200)).body;
      expect(l.items).toHaveLength(steps.length);
      expect(l.plans).toHaveLength(1);
      expect(l.plans[0]).toMatchObject({ goalId, fromGaps: 'Full Stack Developer', done: 0 });
      expect((await get('/growth/learning/suggest?role=Full Stack Developer').expect(200)).body.steps.every((s: any) => s.already)).toBe(true);
    });
    it('keeps the order the user gives, inside one plan', async () => {
      const l = (await get('/growth/learning').expect(200)).body;
      const ids = [...l.plans[0].steps].reverse();
      await post('/growth/learning/order', { ids }).expect(201);
      expect((await get('/growth/learning').expect(200)).body.plans[0].steps).toEqual(ids);
      const loose = (await post('/growth/learning', { title: 'Loose book', type: 'book' }).expect(201)).body;
      await post('/growth/learning/order', { ids: [ids[0], loose._id] }).expect(400);
      await del(`/growth/learning/${loose._id}`).expect(200);
    });
    it('shows this week from study days, logged time and revisions', async () => {
      const l = (await get('/growth/learning').expect(200)).body;
      const id = l.plans[0].steps[0];
      await patch(`/growth/learning/${id}`, { status: 'in_progress', days: [{ weekday: weekday(), minutes: 40 }, { weekday: weekday() === 7 ? 1 : 7, minutes: 60 }] }).expect(200);
      await patch(`/growth/learning/${id}`, { days: [{ weekday: 2, minutes: 40 }, { weekday: 2, minutes: 60 }] }).expect(400);
      await post(`/growth/learning/${id}/sessions`, { minutes: 25 }).expect(201);
      const { week, items } = (await get('/growth/learning').expect(200)).body;
      expect(items.find((x: any) => x._id === id).weeklyMinutes).toBe(100);
      expect(week).toMatchObject({ minutes: 25, planned: 100 });
      expect(week.rows.find((r: any) => r.date === dayIn(new Date()))).toMatchObject({ kind: 'study', id, minutes: 40, logged: 25 });
    });
    it('a finished step strengthens a skill only when something shows it', async () => {
      const l = (await get('/growth/learning').expect(200)).body;
      const docs = l.items.find((x: any) => x.type === 'documentation' && x.skills.includes('Docker'));
      await patch(`/growth/learning/${docs._id}`, { status: 'done' }).expect(200);
      let now = (await get('/growth/learning').expect(200)).body;
      expect(now.strengthened.skills).toEqual([]);
      expect(now.items.find((x: any) => x._id === docs._id).proven).toBe(false);
      const doc = (await upload('Docker notes', 'FIXTURE notes about containers', '&category=other').expect(201)).body;
      await patch(`/growth/learning/${docs._id}`, { evidenceRefs: [{ kind: 'document', id: doc._id }] }).expect(200);
      now = (await get('/growth/learning').expect(200)).body;
      expect(now.strengthened.skills).toEqual(['Docker']);
      expect(now.strengthened.quarter).toMatch(/^Q[1-4] \d{4}$/);
      expect(now.items.find((x: any) => x._id === docs._id).proven).toBe(true);
    });
    it('another account sees none of it and cannot order it', async () => {
      const o = await other();
      expect((await o.get('/growth/learning').expect(200)).body).toMatchObject({ items: [], plans: [] });
      const ids = (await get('/growth/learning').expect(200)).body.plans[0].steps;
      await o.post('/growth/learning/order', { ids }).expect(404);
      await o.post('/growth/learning/plan', { role: 'Nurse', goalId, steps: [{ type: 'other', title: 'Stolen' }] }).expect(400);
    });
  });

  describe('interviews', () => {
    let first = '';
    let second = '';
    it('counts rounds and brings the feedback of the round before', async () => {
      const appl = (await post('/applications', { jobId: devJob, title: 'Full Stack Developer', company: 'FIXTURE Company 5' }).expect(201)).body;
      const at = (d: number) => new Date(Date.now() + d * DAY).toISOString();
      first = (await post('/interviews', { applicationId: appl._id, type: 'phone', scheduledAt: at(-3), rounds: 3 }).expect(201)).body._id;
      await patch(`/interviews/${first}`, { feedback: 'Go deeper on testing', questions: [{ question: 'How do you test?', went: 'badly' }] }).expect(200);
      second = (await post('/interviews', { applicationId: appl._id, type: 'technical', scheduledAt: at(4), durationMinutes: 45, meetingUrl: 'https://meet.example.com/x' }).expect(201)).body._id;
      const list = (await get('/interviews').expect(200)).body;
      expect(list.find((x: any) => x._id === second).round).toEqual({ n: 2, of: 3, feedbackFrom: { id: first, n: 1 } });
      const d = (await get(`/interviews/${second}`).expect(200)).body;
      expect(d.previous).toMatchObject({ id: first, n: 1, feedback: 'Go deeper on testing', asked: ['How do you test?'] });
    });
    it('builds the prep pack from the post and the profile', async () => {
      await post('/evidence/achievements', { title: 'Faster checkout', situation: 'Checkout was slow', task: 'Make it faster', action: 'I moved the calls to Node.js workers', result: 'Checkout became faster', skills: ['Node.js'], visibility: 'shareable' });
      const { pack } = (await get(`/interviews/${second}`).expect(200)).body;
      expect(pack.job.meets).toEqual(expect.arrayContaining(['React.js', 'Node.js']));
      const aws = pack.job.gaps.find((g: any) => g.skill === 'AWS');
      expect(aws.learning.title).toContain('AWS');
      expect(pack.job.years.min).toBe(5);
      expect(pack.job.level.join(' ')).toContain('own the checkout service end to end');
      expect(pack.questions.length).toBeGreaterThanOrEqual(4);
      expect(pack.exercise).toMatchObject({ category: 'system_design', from: 'bank' });
      const again = (await get(`/interviews/${second}`).expect(200)).body.pack;
      expect(again.questions).toEqual(pack.questions);
    });
    it('a round from the pack asks exactly what the pack shows', async () => {
      const { pack } = (await get(`/interviews/${second}`).expect(200)).body;
      const round = (await post('/interviews/preps', { interviewId: second, part: 'technical' }).expect(201)).body;
      expect(round.questions.map((q: any) => q.question)).toEqual(pack.questions.map((q: any) => q.question));
      const e = (await post('/interviews/preps', { interviewId: second, part: 'exercise' }).expect(201)).body;
      expect(e.questions).toHaveLength(1);
      await post('/interviews/preps', { part: 'technical' }).expect(400);
    });
    it('uses the post itself for work that is not software', async () => {
      const n = (await post('/interviews', { jobId: nurseJob, title: 'Emergency Nurse', company: 'FIXTURE Hospital', type: 'hr' }).expect(201)).body;
      const { pack } = (await get(`/interviews/${n._id}`).expect(200)).body;
      expect(pack.exercise).toMatchObject({ from: 'post', question: expect.stringContaining('Plan the care of eight patients') });
      expect(pack.questions.map((q: any) => q.question)).toEqual([expect.stringContaining('Teach new colleagues how the triage desk works')]);
      await get(`/interviews/${n._id}/calendar`).expect(400);
    });
    it('keeps your questions for them and gives a calendar file', async () => {
      await patch(`/interviews/${second}`, { askThem: ['How do you release?', 'Who reviews the code?'] }).expect(200);
      expect((await get(`/interviews/${second}`).expect(200)).body.askThem).toEqual(['How do you release?', 'Who reviews the code?']);
      const f = await get(`/interviews/${second}/calendar`).expect(200);
      expect(f.headers['content-type']).toContain('text/calendar');
      expect(f.text).toContain(`UID:interview-${second}@careeros.local`);
      expect(f.text).toContain('LOCATION:https://meet.example.com/x');
    });
    it('another account reaches none of it', async () => {
      const o = await other();
      await o.get(`/interviews/${second}`).expect(404);
      await o.get(`/interviews/${second}/calendar`).expect(404);
      expect((await o.post('/interviews/preps', { interviewId: second, part: 'technical' })).status).toBe(404);
    });
  });

  describe('texts for public profiles', () => {
    it('a certificate counts until the end of its last month, and not after it', async () => {
      const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
      const ids: string[] = [];
      for (const [title, expiresAt] of [['FIXTURE still valid', month], ['FIXTURE long over', '2020-05']]) ids.push((await post('/profile/items', { type: 'certification', title, expiresAt }).expect(201)).body._id);
      const d = (await post('/presence', { type: 'biography', voice: 'first' }).expect(201)).body;
      expect(d.text).toContain('FIXTURE still valid');
      expect(d.text).not.toContain('FIXTURE long over');
      for (const id of ids) await del(`/profile/items/${id}`).expect(200);
      await del(`/presence/${d._id}`).expect(200);
    });
    it('keeps the public version even before there is a suggestion, and checks it', async () => {
      const s = (await put('/presence/studio/linkedin_about/current', { text: 'Passionate expert in Kubernetes.' }).expect(200)).body;
      expect(s.doc?.text ?? '').toBe('');
      expect(s.current).toMatchObject({ text: 'Passionate expert in Kubernetes.', from: 'pasted' });
      expect(s.checks.find((c: any) => c.key === 'current')).toMatchObject({ state: 'warn', text: expect.stringContaining('“Kubernetes”') });
      expect((await get('/presence').expect(200)).body.filter((x: any) => x.type === 'linkedin_about')).toHaveLength(0);
      const d = (await post('/presence', { type: 'linkedin_about', voice: 'first' }).expect(201)).body;
      expect(d).toMatchObject({ version: 1, original: 'Passionate expert in Kubernetes.' });
      const now = (await get('/presence/studio/linkedin_about').expect(200)).body;
      expect(now.doc._id).toBe(d._id);
      expect(now.keywords).toMatchObject({ role: 'Full Stack Developer', posts: 6 });
      expect(now.checks.find((c: any) => c.key === 'current').text).toContain('so the suggestion leaves them out');
      expect(now.open).toMatchObject({ url: 'https://www.linkedin.com/in/fixture', label: 'LinkedIn' });
    });
    it('counts as published only after approval, and only because the user says so', async () => {
      const { doc } = (await get('/presence/studio/linkedin_about').expect(200)).body;
      await post(`/presence/${doc._id}/published`).expect(400);
      await patch(`/presence/${doc._id}`, { text: 'I am a full stack developer. I work with React.js and Node.js.' }).expect(200);
      await post(`/presence/${doc._id}/approve`).expect(201);
      const p = (await post(`/presence/${doc._id}/published`).expect(201)).body;
      expect(p.liveVersion).toBe(p.version);
      const s = (await get('/presence/studio/linkedin_about').expect(200)).body;
      expect(s.current).toMatchObject({ text: p.text, from: 'published' });
      expect(s.checks.find((c: any) => c.key === 'current')).toMatchObject({ state: 'ok' });
    });
    it('reads the GitHub profile README and writes nothing there', async () => {
      await agent.put('/api/v1/settings').set('x-csrf-token', csrf).send({ githubUsername: 'fixture-user' });
      await db.settings.updateOne({ userId }, { $set: { githubUsername: 'fixture-user' } }, { upsert: true });
      expect((await post('/presence/studio/github_profile/read').expect(400)).body.message).toContain('no public repository named “fixture-user”');
      readme = '# Hi\n\nExpert in Rust.';
      const s = (await post('/presence/studio/github_profile/read').expect(201)).body;
      expect(s.current).toMatchObject({ text: '# Hi\n\nExpert in Rust.', from: 'github' });
      const d = (await post('/presence', { type: 'github_profile', voice: 'first' }).expect(201)).body;
      expect(d.text).toContain('[Orders API](https://example.com/orders)');
      expect(d.text).not.toContain('Rust');
      expect(asked.every((a) => a.startsWith('GET '))).toBe(true);
    });
    it('refuses wrong kinds, and other accounts see nothing', async () => {
      await get('/presence/studio/readme').expect(400);
      await get('/presence/studio/nonsense').expect(400);
      const o = await other();
      expect((await o.get('/presence/studio/linkedin_about').expect(200)).body).toMatchObject({ doc: null, current: null });
      const { doc } = (await get('/presence/studio/linkedin_about').expect(200)).body;
      await o.post(`/presence/${doc._id}/published`).expect(404);
    });
  });

  describe('documents', () => {
    const rows = async (q = '') => (await get(`/library${q}`).expect(200)).body;
    it('lists every kind of file with its group, versions and use', async () => {
      const v = (await post('/resumes/versions/from-profile', {}).expect(201)).body;
      const appl = (await db.applications.findOne({ userId }).lean())._id;
      await db.applications.updateOne({ _id: appl }, { $set: { resumeVersionId: v._id } });
      await post('/presence', { type: 'biography', voice: 'third' }).expect(201);
      const all = await rows();
      expect(all.total).toBe(all.rows.length);
      const resume = all.rows.find((r: any) => r.kind === 'resume' && r.id === v._id);
      expect(resume).toMatchObject({ group: 'resume', version: 1, versions: 1, usedIn: [{ label: 'Application: FIXTURE Company 5', href: `/applications/${appl}` }], access: { key: 'private' } });
      const notes = all.rows.find((r: any) => r.name === 'Docker notes');
      expect(notes).toMatchObject({ kind: 'upload', group: 'other', origin: 'uploaded', access: { key: 'assistant' } });
      expect(notes.usedIn[0]).toMatchObject({ label: expect.stringContaining('Learning: Docker'), href: expect.stringMatching(/^\/learning\?open=[a-f0-9]{24}$/) });
      expect(all.rows.find((r: any) => r.name === 'LinkedIn About')).toMatchObject({ kind: 'text', access: { key: 'public' } });
      expect(all.groups.resume).toBe(1);
    });
    it('finds words inside files and shows them', async () => {
      const r = await rows('?q=CONTAINERS');
      expect(r.rows.map((x: any) => x.name)).toEqual(['Docker notes']);
      expect(r.rows[0].found).toContain('notes about containers');
      expect((await rows('?q=zzz-not-there')).rows).toEqual([]);
      expect((await rows('?q=orders')).rows.some((x: any) => x.kind === 'resume')).toBe(true);
      await get('/library?q=%28%2B').expect(200);
    });
    it('keeps old versions readable', async () => {
      const id = (await rows()).rows.find((r: any) => r.name === 'Docker notes').id;
      await agent.post(`/api/v1/career-documents/${id}/versions`).set('x-csrf-token', csrf).attach('file', Buffer.from('FIXTURE second text'), { filename: 'two.txt', contentType: 'text/plain' }).expect(201);
      const d = (await get(`/library/upload/${id}`).expect(200)).body;
      expect(d).toMatchObject({ version: 2, versions: 2, text: 'FIXTURE second text', shown: 2, assistant: { on: true, readable: true } });
      expect(d.history.map((h: any) => [h.version, h.current])).toEqual([[2, true], [1, false]]);
      const old = await get(d.history[1].file).buffer(true).parse((res, cb) => { const xs: Buffer[] = []; res.on('data', (c: Buffer) => xs.push(c)); res.on('end', () => cb(null, Buffer.concat(xs))); }).expect(200);
      expect(String(old.body)).toContain('about containers');
      expect((await get(`/library/upload/${id}?version=1`).expect(200)).body).toMatchObject({ shown: 1, version: 2, text: expect.stringContaining('about containers') });
      await get(`/library/upload/${id}?version=9`).expect(404);
      const t = (await rows()).rows.find((r: any) => r.name === 'LinkedIn About');
      const now = (await get(`/library/text/${t.id}`).expect(200)).body;
      const before = (await get(`/library/text/${t.id}?version=${now.history[1].version}`).expect(200)).body;
      expect(before.text).not.toBe(now.text);
      expect(before.text.length).toBeGreaterThan(20);
      await get(`/library/text/${t.id}?version=99`).expect(404);
    });
    it('an edited resume keeps its earlier text', async () => {
      const r = (await rows()).rows.find((x: any) => x.kind === 'resume');
      const v = (await get(`/resumes/${r.id}`).expect(200)).body;
      await put(`/resumes/versions/${r.id}`, { ...v.content, name: 'FIXTURE resume', summary: 'I build second things.' }).expect(200);
      const d = (await get(`/library/resume/${r.id}`).expect(200)).body;
      expect(d).toMatchObject({ version: 2, versions: 2, name: 'FIXTURE resume' });
      expect(d.text).toContain('I build second things.');
      expect((await get(`/library/resume/${r.id}?version=1`).expect(200)).body.text).not.toContain('second things');
      expect(d.remove.warnings.join(' ')).toContain('1 application uses it');
    });
    it('says why a proposal cannot be deleted here, and deletes the rest by their own rules', async () => {
      const lead = (await post('/freelance', { title: 'FIXTURE lead', client: 'FIXTURE Client' }).expect(201)).body;
      expect((await rows()).rows.some((r: any) => r.kind === 'proposal')).toBe(false);
      await patch(`/freelance/${lead._id}`, { proposal: 'Hello, I can do this.' }).expect(200);
      const p = (await rows()).rows.find((r: any) => r.kind === 'proposal');
      expect(p).toMatchObject({ group: 'proposal', status: 'Draft' });
      const d = (await get(`/library/proposal/${p.id}`).expect(200)).body;
      expect(d.remove).toMatchObject({ path: null, why: expect.stringContaining('lead') });
      expect(d.text).toContain('Hello, I can do this.');
      const notes = (await rows()).rows.find((r: any) => r.name === 'Docker notes');
      const nd = (await get(`/library/upload/${notes.id}`).expect(200)).body;
      await del(nd.remove.path).expect(200);
      await get(`/library/upload/${notes.id}`).expect(404);
      expect((await rows()).rows.some((r: any) => r.id === notes.id)).toBe(false);
    });
    it('every download in the list works', async () => {
      for (const r of (await rows()).rows) {
        const d = (await get(`/library/${r.kind}/${r.id}`).expect(200)).body;
        for (const x of d.downloads) await get(x.path).expect(200);
      }
    });
    it('another account sees an empty list and no file', async () => {
      const o = await other();
      expect((await o.get('/library').expect(200)).body).toMatchObject({ rows: [], total: 0 });
      for (const r of (await rows()).rows) await o.get(`/library/${r.kind}/${r.id}`).expect(404);
      await get('/library/nonsense/64b000000000000000000001').expect(400);
    });
  });
});
