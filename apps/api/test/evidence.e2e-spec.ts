/**
 * CareerOS redesign R4 (e2e): career timeline, skills, evidence, achievements, goals, journal and reviews.
 * Real MongoDB (database careeros_evidence_e2e). The AI provider is a FAKE server on this machine; all data are FIXTURES.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import request from 'supertest';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_evidence_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-evidence`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');

/** A day of the calendar in the zone of the account, as the app counts it. In UTC this fails between midnight and 05:30 in India. */
const day = (n: number) => new Date(Date.now() + n * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const month = (n: number) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)).toISOString().slice(0, 7); };

describe('CareerOS career and evidence (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let db: any;
  let userId = '';
  let llm: Server;
  let llmReply: any = {};
  const asked: string[] = [];
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const put = (url: string, body: object) => agent.put(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const patch = (url: string, body: object) => agent.patch(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const del = (url: string) => agent.delete(`/api/v1${url}`).set('x-csrf-token', csrf);
  const get = (url: string) => agent.get(`/api/v1${url}`);
  const file = (url: string, text: string, name: string) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).attach('file', Buffer.from(text), { filename: name, contentType: name.endsWith('.txt') ? 'text/plain' : 'application/json' });
  const fakeAi = async (on: boolean) => void (on ? await post('/settings/ai/providers', { id: 'fake', kind: 'ollama', label: 'FAKE', baseUrl: `http://127.0.0.1:${(llm.address() as AddressInfo).port}`, model: 'fake', enabled: true, allowPersonalData: true }).expect(201) : await del('/settings/ai/providers/fake').expect(200));
  const bytes = (r: request.Test) => r.buffer(true).parse((res, cb) => { const xs: Buffer[] = []; res.on('data', (c: Buffer) => xs.push(c)); res.on('end', () => cb(null, Buffer.concat(xs))); });
  let role = '';
  let older = '';
  let project = '';
  let cert = '';
  let docId = '';
  let achId = '';

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    llm = createServer((req, res) => {
      let body = '';
      req.on('data', (x) => (body += x));
      req.on('end', () => {
        asked.push(body);
        const content = JSON.stringify(typeof llmReply === 'function' ? llmReply(body) : llmReply);
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ model: 'fake', message: { role: 'assistant', content }, done: true, choices: [{ message: { content } }] }));
      });
    });
    await new Promise<void>((r) => llm.listen(0, '127.0.0.1', r));
    app = await createApp();
    await app.init();
    db = app.get(DbService);
    agent = request.agent(app.getHttpServer());
    csrf = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Nurse', email: 'evidence@example.com', password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    userId = String((await db.users.findOne({ email: 'evidence@example.com' }).lean())._id);
  });
  afterAll(async () => {
    await app?.close();
    llm?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  it('empty account: every page answers without inventing anything', async () => {
    expect((await get('/evidence/timeline').expect(200)).body).toMatchObject({ entries: [], checks: [] });
    expect((await get('/resumes/claims').expect(200)).body).toEqual({ documents: 0, total: 0, claims: [] });
    expect((await get('/skill-intelligence/found').expect(200)).body).toEqual({ resume: null, skills: [] });
    expect((await get('/journal/draft').expect(200)).body).toEqual({ draft: null });
    expect((await get('/journal/talking-points').expect(200)).body.points.every((p: any) => p.refs.length === 0 && p.kind === 'ask')).toBe(true);
    expect((await get('/automation/capture').expect(200)).body).toMatchObject({ enabled: false, weekday: 5, time: '17:05', nextAt: null, candidates: [] });
  });

  it('timeline: employment type, role change, milestone, proof and what is missing', async () => {
    older = (await post('/profile/items', { type: 'experience', title: 'FIXTURE Nurse', organization: 'FIXTURE Clinic', startDate: '2020-01', endDate: '2022-12', employmentType: 'full_time', skills: ['Patient Care'], bullets: ['Cared for 20 patients a day'] }).expect(201)).body._id;
    role = (await post('/profile/items', { type: 'experience', title: 'FIXTURE Ward Manager', organization: 'fixture clinic', startDate: '2023-01', current: true, skills: ['Team Leadership'], bullets: ['Runs the ward'] }).expect(201)).body._id;
    project = (await post('/profile/items', { type: 'project', title: 'FIXTURE Rota planner', organization: 'FIXTURE Clinic', startDate: '2023-03', skills: ['Excel'], bullets: ['Shared rota for all wards'] }).expect(201)).body._id;
    cert = (await post('/profile/items', { type: 'certification', title: 'FIXTURE First aid', startDate: month(-20), expiresAt: month(1) }).expect(201)).body._id;
    await post('/profile/items', { type: 'milestone', title: 'FIXTURE Promoted to ward manager', category: 'promotion', startDate: '2023-01', organization: 'FIXTURE Clinic' }).expect(201);
    docId = (await file('/career-documents?category=other&title=FIXTURE%20Letter', 'FIXTURE letter: the ward report shows falls went down by 30%.', 'letter.txt').expect(201)).body._id;
    const t = (await get('/evidence/timeline').expect(200)).body;
    const e = (title: string) => t.entries.find((x: any) => x.title === title);
    expect(e('FIXTURE Ward Manager')).toMatchObject({ changedFrom: 'FIXTURE Nurse', backing: 'self_reported', projects: 1, source: 'Added by you', text: 'Runs the ward' });
    expect(e('FIXTURE Nurse')).toMatchObject({ changedFrom: null, employmentType: 'full_time' });
    expect(e('FIXTURE Promoted to ward manager')).toMatchObject({ milestone: 'promotion', type: 'milestone' });
    expect(t.checks.filter((c: any) => !c.ok).map((c: any) => c.key)).toEqual(expect.arrayContaining(['promotion_proof', 'expiring']));
    // Proof: someone else's or a made-up document is refused, and an entry cannot prove itself.
    await patch(`/profile/items/${role}`, { evidenceRefs: [{ kind: 'document', id: 'a'.repeat(24) }] }).expect(400);
    await patch(`/profile/items/${role}`, { evidenceRefs: [{ kind: 'experience', id: role }] }).expect(400);
    await patch(`/profile/items/${role}`, { evidenceRefs: [{ kind: 'link', url: 'http://not-secure.example' }] }).expect(400);
    await patch(`/profile/items/${role}`, { evidenceRefs: [{ kind: 'document', id: docId }] }).expect(200);
    const again = (await get('/evidence/timeline')).body.entries.find((x: any) => x.id === role);
    expect(again).toMatchObject({ backing: 'verified', evidenceRefs: [{ kind: 'document', label: 'FIXTURE Letter', found: true }] });
    await patch(`/profile/items/${role}`, { employmentType: 'sleeping' }).expect(400);
  });

  it('the career profile goes out as JSON Resume and Word, and comes back in through the resume import', async () => {
    const out = await bytes(get('/evidence/timeline/export?format=json').expect(200));
    expect(out.headers['content-disposition']).toContain('.json');
    const r = JSON.parse(out.body.toString('utf8'));
    expect(r.work.map((w: any) => w.position)).toEqual(expect.arrayContaining(['FIXTURE Nurse', 'FIXTURE Ward Manager']));
    expect((await bytes(get('/evidence/timeline/export?format=docx').expect(200))).body.subarray(0, 2).toString()).toBe('PK');
    expect((await bytes(get('/evidence/timeline/export?format=pdf').expect(200))).body.subarray(0, 4).toString()).toBe('%PDF');
    await get('/evidence/timeline/export?format=exe').expect(400);
    const up = (await file('/resumes/upload', JSON.stringify({ ...r, work: [...r.work, { position: 'FIXTURE Assistant', name: 'FIXTURE Hospital', startDate: '2018-02', endDate: '2019-11', highlights: ['Used Docker and Excel'] }] }), 'profile.json').expect(201)).body;
    expect(up).toMatchObject({ status: 'parsed', parseMethod: 'json_resume' });
    const n = up.parsed.experiences.map((_: unknown, i: number) => i);
    expect((await post(`/resumes/${up.id}/import`, { experiences: n, markVerified: true }).expect(201)).body).toMatchObject({ experiences: 1, skippedDuplicates: 2 });
    expect((await file('/resumes/upload', '{"a":1}', 'x.json').expect(400)).body.message).toMatch(/PDF, DOCX and JSON Resume/);
    await file('/resumes/upload', 'just text', 'x.json').expect(400);
  });

  it('skills: what records name and the profile does not list, and how each skill is backed', async () => {
    const f = (await get('/skill-intelligence/found').expect(200)).body;
    expect(f.resume).toBe('profile.json');
    expect(f.skills.map((s: any) => s.name)).toEqual(expect.arrayContaining(['Docker', 'Microsoft Excel']));
    expect(f.skills.find((s: any) => s.name === 'Docker').places[0]).toBe('profile.json');
    await post('/skills', { title: 'Docker', proficiency: 3 }).expect(201);
    expect((await get('/skill-intelligence/found')).body.skills.map((s: any) => s.name)).not.toContain('Docker');
    const m = (await get('/skill-intelligence/matrix').expect(200)).body.skills.find((s: any) => s.name === 'Docker');
    expect(m).toMatchObject({ kinds: 1, strength: 'demonstrated', lastUsed: '2019-11', refresh: true, backedBy: [{ kind: 'experience', label: expect.stringContaining('FIXTURE Assistant') }] });
  });

  it('achievement: category, links, open figures, resume line and where it is used', async () => {
    const star = { title: 'FIXTURE Fewer falls', situation: 'Falls went up in winter.', action: 'I changed the night checks.', result: 'Falls dropped by 30% in one year.', skills: ['Patient Care'], date: month(-1) };
    await post('/evidence/achievements', { ...star, employerId: project }).expect(400);
    await post('/evidence/achievements', { ...star, projectId: 'b'.repeat(24) }).expect(400);
    await post('/evidence/achievements', { ...star, category: 'magic' }).expect(400);
    const a = (await post('/evidence/achievements', { ...star, employerId: role, projectId: project, category: 'improvement' }).expect(201)).body;
    achId = a._id;
    expect(a).toMatchObject({ openFigures: ['30%'], employer: { organization: 'fixture clinic' }, project: { title: 'FIXTURE Rota planner' }, usedIn: [], usable: false });
    const line = (await post('/evidence/line', { ...star, style: 'standard' }).expect(201)).body;
    expect(line).toMatchObject({ generatedBy: 'rules', open: a.openFigures });
    expect(line.line).toBe('Changed the night checks. Falls dropped in one year.');
    const linked = (await patch(`/evidence/achievements/${achId}`, { evidenceRefs: [{ kind: 'document', id: docId }], metrics: a.openFigures.map((claim: string) => ({ claim, evidenceIndex: 0 })) }).expect(200)).body;
    expect(linked.openFigures).toEqual([]);
    const proven = (await post('/evidence/line', { ...star, evidenceRefs: linked.evidenceRefs.map(({ found: _f, ...r }: any) => r), metrics: linked.metrics, style: 'manager' }).expect(201)).body;
    expect(proven.line).toMatch(/^Falls dropped by 30% in one year\. Changed the night checks/);
    await post('/evidence/line', { title: 'x', style: 'shorter' }).expect(400);
    // The line goes to the profile only when the record may be used, and only once.
    expect((await post(`/evidence/achievements/${achId}/line`).expect(400)).body.message).toMatch(/private/);
    await patch(`/evidence/achievements/${achId}`, { line: proven.line, visibility: 'public' }).expect(200);
    await post(`/evidence/achievements/${achId}/ready`, { ready: true }).expect(201);
    expect((await post(`/evidence/achievements/${achId}/line`).expect(201)).body).toEqual({ added: true, to: 'FIXTURE Rota planner' });
    expect((await post(`/evidence/achievements/${achId}/line`).expect(201)).body.added).toBe(false);
    const g = (await get(`/evidence/achievements/${achId}`).expect(200)).body;
    expect(g).toMatchObject({ usable: true, visibility: 'public', usedIn: [{ label: 'Resume line of FIXTURE Rota planner' }] });
    // A public record of a project also stands in its portfolio entry.
    const p = (await post('/portfolio/items', { profileItemId: project }).expect(201)).body;
    expect(p.highlights[0]).toBe(proven.line);
    expect((await get(`/evidence/achievements/${achId}`)).body.usedIn.map((u: any) => u.label)).toContain('Portfolio: FIXTURE Rota planner');
    await get('/evidence/achievements/nothing').expect(400);
    await get(`/evidence/achievements/${'c'.repeat(24)}`).expect(404);
  });

  it('AI wording of a line is dropped when it says more than the record (FAKE provider)', async () => {
    const star = { title: 'FIXTURE', action: 'I changed the night checks.', result: 'Falls dropped.', style: 'standard' };
    await fakeAi(true);
    llmReply = { line: 'Changed the night checks, so that falls dropped.' };
    expect((await post('/evidence/line', star).expect(201)).body).toMatchObject({ generatedBy: 'llm:fake', notice: null, line: 'Changed the night checks, so that falls dropped.' });
    llmReply = { line: 'Cut falls by 45% with Kubernetes.' };
    const r = (await post('/evidence/line', star).expect(201)).body;
    expect(r).toMatchObject({ generatedBy: 'rules', line: 'Changed the night checks. Falls dropped.', notice: expect.stringContaining('45%') });
    // A figure without proof is refused even when the record contains it.
    llmReply = { line: 'Changed the night checks; falls dropped by 30%.' };
    expect((await post('/evidence/line', { ...star, result: 'Falls dropped by 30%.' }).expect(201)).body).toMatchObject({ generatedBy: 'rules', open: ['30%'], line: 'Changed the night checks. Falls dropped.' });
    await fakeAi(false);
  });

  it('claims without evidence: lines of the resume that no proof backs', async () => {
    await post('/profile/items', { type: 'experience', title: 'FIXTURE Volunteer', organization: 'FIXTURE Shelter', startDate: '2017-01', endDate: '2017-12', bullets: ['Raised $4,000 for the shelter', 'Led a team of 6'] }).expect(201);
    const items = (await get('/profile/items').expect(200)).body;
    const ids = (t: string) => items.filter((i: any) => i.type === t).map((i: any) => i._id);
    await post('/resumes/versions', { name: 'FIXTURE Default', experienceIds: ids('experience'), projectIds: ids('project'), educationIds: [], skills: [] }).expect(201);
    const c = (await get('/resumes/claims').expect(200)).body;
    const lines = c.claims.map((x: any) => x.line);
    expect(lines).toEqual(expect.arrayContaining(['Raised $4,000 for the shelter', 'Led a team of 6']));
    expect(c.claims.find((x: any) => x.line.startsWith('Raised'))).toMatchObject({ claim: '$4,000', reason: 'figure', document: { kind: 'resume', name: 'FIXTURE Default' }, entry: { title: 'FIXTURE Volunteer', type: 'experience' } });
    // The achievement above proves its own line.
    expect(lines.some((l: string) => l.includes('30%'))).toBe(false);
    const vol = items.find((i: any) => i.title === 'FIXTURE Volunteer')._id;
    await patch(`/profile/items/${vol}`, { evidenceRefs: [{ kind: 'link', url: 'https://example.com/shelter' }] }).expect(200);
    expect((await get('/resumes/claims')).body.claims.map((x: any) => x.line)).not.toContain('Raised $4,000 for the shelter');
  });

  it('an email can be linked as evidence, and only your own', async () => {
    const e = await db.emails.create({ userId, direction: 'inbound', from: 'manager@example.com', to: 'evidence@example.com', subject: 'FIXTURE Well done', body: 'Private text', status: 'received' });
    const foreign = await db.emails.create({ userId: new mongoose.Types.ObjectId(), direction: 'inbound', from: 'x@example.com', to: 'y@example.com', subject: 'Not yours', status: 'received' });
    const opts = (await get('/evidence/options').expect(200)).body.filter((o: any) => o.kind === 'email');
    expect(opts).toEqual([{ kind: 'email', id: String(e._id), label: 'Email from manager@example.com: FIXTURE Well done' }]);
    const a = (await post('/evidence/achievements', { title: 'FIXTURE Praise', action: 'I trained the new staff.', result: 'They work alone now.', evidenceRefs: [{ kind: 'email', id: String(e._id) }] }).expect(201)).body;
    expect(a).toMatchObject({ strength: 'proven', evidenceRefs: [{ label: 'Email from manager@example.com: FIXTURE Well done', found: true }] });
    await post('/evidence/achievements', { title: 'FIXTURE Other', evidenceRefs: [{ kind: 'email', id: String(foreign._id) }] }).expect(400);
    await del(`/evidence/achievements/${a._id}`).expect(200);
  });

  it('journal: the day form saves itself, becomes entries once, and offers achievements', async () => {
    const form = { date: day(0), did: 'Moved the FIXTURE store room', result: 'Supplies are found faster', decisions: 'We chose one supplier', learned: 'How the new lift works', blockers: 'Two shelves are missing', projectId: project };
    expect((await put('/journal/draft', { did: 'Moved the' }).expect(200)).body.savedAt).toBeTruthy();
    await put('/journal/draft', form).expect(200);
    expect((await get('/journal/draft')).body.draft).toMatchObject({ did: form.did, projectId: project, date: day(0) });
    expect(await db.journalDrafts.countDocuments({ userId })).toBe(1);
    await put('/journal/draft', { ...form, projectId: 'd'.repeat(24) }).expect(400);
    await post('/journal/day', { did: '  ' }).expect(400);
    const r = (await post('/journal/day', form).expect(201)).body;
    expect(r.added).toBe(4);
    expect(r.items.map((i: any) => i.kind)).toEqual(['accomplishment', 'decision', 'learning', 'challenge']);
    expect(r.items[0]).toMatchObject({ result: 'Supplies are found faster', project: 'FIXTURE Rota planner' });
    expect((await get('/journal/draft')).body.draft).toBeNull();
    // Sent twice (a double click or a second tab): nothing is doubled.
    expect((await post('/journal/day', form).expect(201)).body.added).toBe(0);
    expect(await db.journal.countDocuments({ userId })).toBe(4);
    // Also when both arrive in the same moment.
    const twice = { date: day(0), did: 'FIXTURE Labelled the shelves' };
    const both = await Promise.all([post('/journal/day', twice), post('/journal/day', twice)]);
    expect(both.map((r) => r.body.added).sort()).toEqual([0, 1]);
    const label = both[0].body.items[0]._id;
    const made2 = await Promise.all([post(`/journal/${label}/achievement`), post(`/journal/${label}/achievement`)]);
    expect(made2.map((r) => r.body.created).sort()).toEqual([false, true]);
    expect(new Set(made2.map((r) => r.body.achievementId)).size).toBe(1);
    await post('/journal/day', { did: 'FIXTURE private matter with HR', sensitive: true }).expect(201);
    const c = (await get('/automation/capture').expect(200)).body;
    expect(c.candidates.map((x: any) => x.text)).toEqual([form.did]);
    const made = (await post(`/journal/${c.candidates[0].id}/achievement`).expect(201)).body;
    expect(made.created).toBe(true);
    expect((await get('/automation/capture')).body.candidates).toEqual([]);
    await put('/journal/draft', { did: '' }).expect(200);
    expect((await get('/journal/draft')).body.draft).toBeNull();
  });

  it('the weekly question: day and time, on and off, and it asks people without a journal too', async () => {
    const on = (await put('/automation/capture', { enabled: true, weekday: 4, time: '18:30' }).expect(200)).body;
    expect(on).toMatchObject({ enabled: true, weekday: 4, time: '18:30' });
    expect(new Date(on.nextAt).getTime()).toBeGreaterThan(Date.now());
    const rules = (await get('/automation/rules').expect(200)).body.filter((r: any) => r.task === 'journal_weekly');
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ cron: '30 18 * * 4', enabled: true, params: { ask: true } });
    await put('/automation/capture', { enabled: true, weekday: 7, time: '18:30' }).expect(400);
    await put('/automation/capture', { enabled: true, weekday: 1, time: '25:00' }).expect(400);
    await db.journal.updateMany({ userId }, { $set: { date: '2020-01-06' } });
    await post(`/automation/rules/${rules[0]._id}/run`).expect(201);
    const note = await db.notifications.findOne({ userId, title: 'What did you finish this week?' }).lean();
    expect(note).toMatchObject({ link: '/evidence' });
    await db.journal.updateMany({ userId }, { $set: { date: day(0) } });
    const off = (await put('/automation/capture', { enabled: false, weekday: 4, time: '18:30' }).expect(200)).body;
    expect(off).toMatchObject({ enabled: false, nextAt: null });
    // The summary for people who keep a journal stays on.
    expect((await db.rules.findOne({ userId, task: 'journal_weekly' }).lean())).toMatchObject({ enabled: true, params: { ask: false } });
    await db.rules.deleteMany({ userId, task: 'journal_weekly' });
    expect((await put('/automation/capture', { enabled: true, weekday: 1, time: '09:05' }).expect(200)).body.enabled).toBe(true);
  });

  it('review: versions, shorter and more specific wording, files, and talking points', async () => {
    const r = (await post('/journal/reviews', { type: 'self_assessment', from: day(-100), to: day(0) }).expect(201)).body;
    expect(r.text).toContain('Moved the FIXTURE store room');
    expect(r.text).not.toContain('private matter');
    const mine = `${r.text}\n\n- A long point. It has a second sentence. And one more that says little.`;
    const v1 = (await patch(`/journal/reviews/${r._id}`, { text: mine, version: true }).expect(200)).body;
    expect(v1.versions).toMatchObject([{ text: r.text }]);
    // Saving the same text again, or without asking for a version, adds none.
    expect((await patch(`/journal/reviews/${r._id}`, { text: mine, version: true })).body.versions).toHaveLength(1);
    const short = (await post(`/journal/reviews/${r._id}/wording`, { mode: 'shorter', text: mine }).expect(201)).body;
    expect(short).toMatchObject({ changed: true, generatedBy: 'rules' });
    expect(short.text).not.toContain('says little');
    const n = r.sources.find((s: any) => s.text.startsWith('Moved the')).n;
    const spec = (await post(`/journal/reviews/${r._id}/wording`, { mode: 'specific', text: `- Moved the FIXTURE store room. [${n}]` }).expect(201)).body;
    expect(spec.text).toMatch(new RegExp(`Supplies are found faster \\([A-Z][a-z]{2} \\d{4}\\)\\. \\[${n}\\]$`));
    expect((await get(`/journal/reviews/${r._id}`)).body.text).toBe(mine);
    await post(`/journal/reviews/${r._id}/wording`, { mode: 'louder', text: mine }).expect(400);
    await post(`/journal/reviews/${r._id}/wording`, { mode: 'shorter', text: mine, useAi: true }).expect(400);
    await fakeAi(true);
    llmReply = { points: [{ i: 0, text: 'The FIXTURE store room moved; supplies are found faster. [99]' }] };
    const src = `## A\n\n- Moved the FIXTURE store room. Supplies are found faster, as the ward says. [${n}]`;
    const ai = (await post(`/journal/reviews/${r._id}/wording`, { mode: 'shorter', text: src, useAi: true }).expect(201)).body;
    expect(ai).toMatchObject({ generatedBy: 'llm:fake', notice: null, text: `## A\n\n- The FIXTURE store room moved; supplies are found faster. [${n}]` });
    expect(asked.at(-1)).not.toContain('private matter');
    llmReply = { points: [{ i: 0, text: 'Saved 90%. [1]' }] };
    expect((await post(`/journal/reviews/${r._id}/wording`, { mode: 'shorter', text: src, useAi: true }).expect(201)).body).toMatchObject({ text: src, notice: expect.stringContaining('dropped') });
    await fakeAi(false);
    const md = (await bytes(get(`/journal/reviews/${r._id}/export?format=md`).expect(200))).body.toString('utf8');
    expect(md).toContain('Moved the FIXTURE store room');
    expect(md).not.toMatch(/\[\d+\]/);
    expect((await bytes(get(`/journal/reviews/${r._id}/export?format=docx`).expect(200))).body.subarray(0, 2).toString()).toBe('PK');
    const t = (await get('/journal/talking-points').expect(200)).body;
    expect(t.points.find((p: any) => p.kind === 'help').text).toContain('Two shelves are missing');
    expect(JSON.stringify(t)).not.toContain('private matter');
  });

  it('development plan: milestones with dates, evidence gaps, and a file', async () => {
    expect((await get('/growth/plan/export?role=Ward%20Manager&format=md').expect(400)).body.message).toMatch(/no saved posts/);
    const rows = Array.from({ length: 6 }, (_, i) => ({ userId, title: 'Ward Manager', company: `FIXTURE Hospital ${i}`, source: 'manual', fingerprint: `fx-${i}`, hidden: false, kind: 'job', status: 'active', firstSeenAt: new Date(), postedAt: new Date(), description: 'You lead a team and manage budgets. Excel and Docker.', requirements: { requiredSkills: ['Excel', 'Budgeting'], preferredSkills: ['Docker'] } }));
    await db.jobs.insertMany(rows);
    const p = (await get('/growth/plan?role=Ward%20Manager&horizon=90d').expect(200)).body;
    expect(p.milestones).toHaveLength(p.phases.length);
    expect(p.milestones[0].by > day(0)).toBe(true);
    expect(Array.isArray(p.evidenceGaps)).toBe(true);
    const md = (await bytes(get('/growth/plan/export?role=Ward%20Manager&format=md').expect(200))).body.toString('utf8');
    expect(md).toContain('# Development plan: Ward Manager');
    expect(md).toContain(`By ${p.milestones[0].by}`);
    expect((await bytes(get('/growth/plan/export?role=Ward%20Manager&format=docx').expect(200))).body.subarray(0, 2).toString()).toBe('PK');
  });

  it('a second account sees and changes nothing of the first', async () => {
    const other = request.agent(app.getHttpServer());
    const reg = await other.post('/api/v1/auth/register').send({ name: 'FIXTURE Other', email: 'other-evidence@example.com', password: 'Correct-Horse-9-Battery' });
    if (reg.status !== 201) return void expect(reg.status).toBe(403); // One account per installation.
    const c = reg.body.csrfToken;
    const o = (m: 'post' | 'patch' | 'put' | 'delete', url: string, body: object = {}) => (other as any)[m](`/api/v1${url}`).set('x-csrf-token', c).send(body);
    await other.get(`/api/v1/evidence/achievements/${achId}`).expect(404);
    await o('post', `/evidence/achievements/${achId}/line`).expect(404);
    await o('put', '/journal/draft', { did: 'x', projectId: project }).expect(400);
    await o('post', '/profile/items', { type: 'milestone', title: 'FIXTURE', evidenceRefs: [{ kind: 'document', id: docId }] }).expect(400);
    const r = (await get('/journal/reviews')).body[0];
    await o('post', `/journal/reviews/${r._id}/wording`, { mode: 'shorter', text: 'Hello there' }).expect(404);
    await other.get(`/api/v1/journal/reviews/${r._id}/export`).expect(404);
    expect((await other.get('/api/v1/evidence/timeline')).body.entries).toEqual([]);
    expect((await other.get('/api/v1/resumes/claims')).body.total).toBe(0);
    expect([older, cert].every(Boolean)).toBe(true);
  });
});
