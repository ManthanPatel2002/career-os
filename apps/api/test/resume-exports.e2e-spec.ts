/** Resume studio, letters and downloads (CV8). Real MongoDB (careeros_exports_e2e) and real files; the model is a FAKE. All persons and companies are invented. */
import { readBack } from '@careeros/document-engine';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fakeModel, startApp, type Me } from './helpers';

const load = createRequire(__filename);
const { DataCareService } = load('../dist/modules/backup/data-care.js');
const { ResumeExports } = load('../dist/modules/resume/exports.js');

describe('Resume studio: letters and downloads (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let ai: Awaited<ReturnType<typeof fakeModel>>;
  let me: Me;
  let other: Me;
  let id: string;
  let jobId: string;
  const item = async (b: object) => (await me.post('/profile/items', { verification: 'verified', ...b }).expect(201)).body;
  const ready = async (x: string) => { for (let i = 0; i < 200; i++) { const r = (await me.get(`/resume-exports/${x}`).expect(200)).body; if (!['waiting', 'making'].includes(r.state)) return r; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error('never ready'); };
  const file = (x: string) => me.get(`/resume-exports/${x}/file`).buffer(true).parse((res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
  const make = async (b: object) => { const r = await me.post(`/resumes/${id}/exports`, b).expect(202); return { started: r.body, row: await ready(r.body.id) }; };
  /** Names in the list at the end of the ZIP. */
  const names = (zip: Buffer) => {
    const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
    const out: string[] = [];
    for (let at = zip.readUInt32LE(end + 16), n = zip.readUInt16LE(end + 10); n > 0; n--) { const len = zip.readUInt16LE(at + 28); out.push(zip.subarray(at + 46, at + 46 + len).toString()); at += 46 + len + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32); }
    return out;
  };

  beforeAll(async () => {
    t = await startApp('exports');
    ai = await fakeModel();
    me = await t.person('exports');
    other = await t.person('stranger');
    await me.put('/profile', { fullName: 'Mira Example', headline: 'Nurse', email: 'mira@example.com', phone: '+49 30 0000000', location: 'Berlin, Germany' }).expect(200);
    const lines = Array.from({ length: 20 }, (_, i) => `Planned part ${i + 1} of the rota for the ward, wrote down who does what, and told every colleague of the ward about it in time.`);
    await item({ type: 'experience', title: 'Head nurse', organization: 'Lake Clinic', startDate: '2019-06', current: true, bullets: lines });
    await item({ type: 'experience', title: 'Nurse', organization: 'River Clinic', startDate: '2012-01', endDate: '2019-05', bullets: lines });
    await item({ type: 'skill', title: 'Microsoft Excel' });
    await item({ type: 'project', title: 'New rota', bullets: ['Planned the rota for 24 people.'] });
    id = (await me.post('/resumes/versions/from-profile').expect(201)).body._id;
    const j = (await me.post('/jobs/import', { title: 'Ward manager', company: 'Hill Hospital', location: 'Berlin', description: 'We need Excel and SQL skills. 10 years of experience.', url: 'https://jobs.example.com/ward' }).expect(201)).body;
    jobId = j._id ?? j.job?._id ?? j.id;
  });
  afterAll(async () => { ai.stop(); await t.stop(); });

  it('PNG and JPG of each page, and ZIP; the answer comes before the file is made', async () => {
    const png = await make({ format: 'png' });
    expect(png.started).toMatchObject({ state: 'waiting', reused: false });
    expect(png.row).toMatchObject({ state: 'done', format: 'png', kept: true });
    const p = (await file(png.row.id).expect(200)).body as Buffer;
    expect(p.subarray(1, 4).toString()).toBe('PNG');
    expect(p.readUInt32BE(16)).toBeGreaterThan(1600);
    const jpg = await make({ format: 'jpg', page: 2 });
    const j = await file(jpg.row.id).expect(200).expect('content-type', 'image/jpeg');
    expect((j.body as Buffer).subarray(0, 2).toString('hex')).toBe('ffd8');
    expect(j.headers['content-disposition']).toContain('_page_2.jpg');
    expect((await make({ format: 'png', page: 9 })).row).toMatchObject({ state: 'failed', error: 'This resume has 2 pages.' });
    const pages = (await file((await make({ format: 'zip', of: 'png' })).row.id).expect(200)).body as Buffer;
    expect(names(pages).map((n) => n.slice(-10))).toEqual(['page_1.png', 'page_2.png']);
    const all = (await file((await make({ format: 'zip', of: 'all' })).row.id).expect(200)).body as Buffer;
    expect(names(all).map((n) => n.split('.').pop())).toEqual(['pdf', 'docx', 'txt']);
  }, 60_000);

  it('the same file is made once; a fixed version keeps its file after the resume changes', async () => {
    const a = await make({ format: 'pdf' });
    const [x, y] = await Promise.all([me.post(`/resumes/${id}/exports`, { format: 'pdf' }), me.post(`/resumes/${id}/exports`, { format: 'pdf' })]);
    expect([x.body.id, y.body.id, x.body.reused, y.body.reused]).toEqual([a.row.id, a.row.id, true, true]);
    await me.post(`/resumes/${id}/approve`).expect((r: any) => expect(r.status).toBeLessThan(300));
    const v1 = await make({ format: 'pdf', number: 1 });
    const words = (await readBack((await file(v1.row.id)).body, 'pdf')).text;
    await me.patch(`/resumes/${id}`, { summary: 'Another summary.' }).expect(200);
    expect((await make({ format: 'pdf', number: 1 })).row.id).toBe(v1.row.id);
    expect((await make({ format: 'pdf' })).row.id).not.toBe(v1.row.id);
    expect(words).not.toContain('Another summary');
  }, 60_000);

  it('history: format, version, name, time, size and state; nobody else can see or fetch it', async () => {
    const rows = (await me.get(`/resume-exports?resumeId=${id}`).expect(200)).body;
    expect(rows.length).toBeGreaterThan(5);
    const done = rows.find((r: any) => r.state === 'done' && r.number === 1);
    expect(done).toMatchObject({ format: 'pdf', number: 1, fileName: expect.stringMatching(/^Mira_Example_.*\.pdf$/), size: expect.any(Number), at: expect.any(String), downloads: 1 });
    expect(JSON.stringify(rows)).not.toMatch(/storageKey|\/exports\//);
    await other.get(`/resume-exports/${done.id}`).expect(404);
    await other.get(`/resume-exports/${done.id}/file`).expect(404);
    await other.post(`/resumes/${id}/exports`, { format: 'pdf' }).expect(404);
    expect((await other.get(`/resume-exports?resumeId=${id}`).expect(200)).body).toEqual([]);
    await me.post(`/resumes/${id}/exports`, { format: 'exe' }).expect(400);
  });

  it('after 30 days the file goes and the record stays; it can be made again; an attached file is never touched', async () => {
    const svc = t.app.get(ResumeExports);
    const dir = join(process.env.STORAGE_DIR!, 'exports', me.id);
    const { row } = await make({ format: 'docx' });
    await file(row.id).expect(200);
    const kept: any = await t.db.resumeExports.create({ userId: me.id, resumeId: id, format: 'pdf', fileName: 'x.pdf', state: 'done', storageKey: 'attached-file.pdf', keep: true, usedFor: 'application', at: new Date('2020-01-01') });
    expect(await svc.clean(new Date(Date.now() + 29 * 86400_000))).toBe(0);
    const before = readdirSync(dir).length;
    // The nightly work does it, also for a person who switched on no other clean-up.
    await t.app.get(DataCareService).tick(new Date(Date.now() + 31 * 86400_000));
    expect(readdirSync(dir).length).toBeLessThan(before);
    expect((await me.get(`/resume-exports/${row.id}`).expect(200)).body).toMatchObject({ state: 'gone', kept: false, downloads: 1, size: row.size });
    expect((await t.db.resumeExports.findById(kept._id).select('+storageKey').lean() as any).storageKey).toBe('attached-file.pdf');
    await file(row.id).expect(404);
    const again = (await me.post(`/resume-exports/${row.id}/retry`).expect(202)).body;
    expect(await ready(again.id)).toMatchObject({ state: 'done', format: 'docx' });
    expect(existsSync(dir)).toBe(true);
  }, 60_000);

  it('work that was cut off is shown as failed and can be tried again', async () => {
    const x: any = await t.db.resumeExports.create({ userId: me.id, resumeId: id, format: 'txt', fileName: 'x.txt', state: 'making', usedFor: 'download', options: {}, at: new Date(Date.now() - 10 * 60_000) });
    expect((await me.get(`/resume-exports/${x._id}`).expect(200)).body).toMatchObject({ state: 'failed', error: 'The work was cut off. Try again.' });
    expect(await ready((await me.post(`/resume-exports/${x._id}/retry`).expect(202)).body.id)).toMatchObject({ state: 'done', format: 'txt' });
  });

  it('a letter in four tones, from the chosen resume; the text before is kept', async () => {
    const l = (await me.post('/application-documents/cover-letter', { jobId, tone: 'formal', baseResumeVersionId: id }).expect(201)).body;
    expect(l).toMatchObject({ tone: 'formal', generatedBy: 'template', resumeId: id, status: 'draft' });
    expect(l.content).toMatch(/^Dear Sir or Madam,[\s\S]*Head nurse at Lake Clinic[\s\S]*Yours faithfully,\nMira Example$/);
    const texts = [l.content];
    for (const tone of ['professional', 'concise', 'personal']) texts.push((await me.post(`/application-documents/${l._id}/rewrite`, { tone }).expect(201)).body.content);
    expect(new Set(texts).size).toBe(4);
    const now = (await me.get(`/application-documents/${l._id}`).expect(200)).body;
    expect(now).toMatchObject({ version: 4, tone: 'personal', sent: null });
    expect(now.previousVersions.map((v: any) => v.tone)).toEqual(['formal', 'professional', 'concise']);
    for (const format of ['pdf', 'docx']) await me.get(`/application-documents/${l._id}/export?format=${format}`).expect(200);
    expect((await me.get(`/resume-exports?documentId=${l._id}`).expect(200)).body.map((r: any) => r.format)).toEqual(['docx', 'pdf']);
    await other.post(`/application-documents/${l._id}/rewrite`, { tone: 'formal' }).expect(404);
    await other.post(`/application-documents/${l._id}/copy`).expect(404);
  });

  it('a letter of a FAKE model: name and contact stay here, a claim that nothing backs is left out and named', async () => {
    await me.post('/settings/ai/providers', ai.provider).expect(201);
    ai.asked.length = 0;
    ai.state.reply = 'Dear Hiring Team at Hill Hospital,\n\nI would like to join you as Ward manager. Today I am Head nurse at Lake Clinic, where I planned the rota for 24 people. I have led teams with SQL for years. I raised quality by 35%. I would be glad to show you how I use Excel for planning, and I look forward to hearing from you.\n\nSincerely,\n[name]';
    const l = (await me.post('/application-documents/cover-letter', { jobId, tone: 'warm' }).expect(201)).body;
    expect(l).toMatchObject({ generatedBy: 'llm:fake', tone: 'personal' });
    expect(l.content).toMatch(/Sincerely,\nMira Example$/);
    expect(l.content).not.toMatch(/35|SQL/);
    expect(l.notice).toMatch(/Left out.*35%/);
    expect(ai.asked).toHaveLength(1);
    expect(ai.asked[0]).not.toMatch(/Mira|mira@example|0000000|Berlin, Germany/);
    ai.state.reply = 'I know Kubernetes and SQL.';
    expect((await me.post(`/application-documents/${l._id}/rewrite`, { tone: 'formal' }).expect(201)).body).toMatchObject({ generatedBy: 'template', notice: expect.stringContaining('not backed') });
    await me.del('/settings/ai/providers/fake').expect(200);
  });

  it('a letter is kept with an application; once sent it stays as it is, and a copy can be changed', async () => {
    const l = (await me.post('/application-documents/cover-letter', { jobId }).expect(201)).body;
    const app: any = await t.db.applications.create({ userId: me.id, jobId, title: 'Ward manager', company: 'Hill Hospital', status: 'preparing' });
    const foreign: any = await t.db.applications.create({ userId: other.id, title: 'X', company: 'Y', status: 'preparing' });
    await me.post(`/application-documents/${l._id}/approve`).expect(201);
    await me.put(`/application-documents/${l._id}`, { content: l.content, applicationId: String(foreign._id) }).expect(404);
    expect((await me.put(`/application-documents/${l._id}`, { content: l.content, applicationId: String(app._id) }).expect(200)).body).toMatchObject({ status: 'approved', version: l.version, applicationId: String(app._id) });
    await t.db.applications.updateOne({ _id: app._id }, { $set: { coverLetterId: l._id, status: 'applied', appliedAt: new Date() } });
    expect((await me.get(`/application-documents/${l._id}`).expect(200)).body.sent).toMatchObject({ company: 'Hill Hospital' });
    expect((await me.put(`/application-documents/${l._id}`, { content: 'Changed.' }).expect(409)).body.code).toBe('SENT');
    await me.post(`/application-documents/${l._id}/rewrite`, { tone: 'formal' }).expect(409);
    const c = (await me.post(`/application-documents/${l._id}/copy`).expect(201)).body;
    expect(c).toMatchObject({ content: l.content, status: 'draft' });
    expect(c.applicationId).toBeUndefined();
    await me.put(`/application-documents/${c._id}`, { content: 'Changed.' }).expect(200);
    expect((await t.db.appDocs.findById(l._id).lean() as any).content).toBe(l.content);
  });
});
