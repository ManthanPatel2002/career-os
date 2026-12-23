/** Resume studio, connections (CV9). Real MongoDB (careeros_connections_e2e) and real files; Google is a FAKE, no email leaves. All persons and companies are invented. */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { startApp, type Me } from './helpers';

const load = createRequire(__filename);
const { CryptoService } = load('../dist/common/crypto.service.js');
const { ResumeExports } = load('../dist/modules/resume/exports.js');

describe('Resume studio: connections (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let me: Me;
  let other: Me;
  let general: string;
  let special: string;
  let jobId: string;
  let contact: string;
  const mails: string[] = [];
  const realFetch = globalThis.fetch;
  const item = async (b: object) => (await me.post('/profile/items', { verification: 'verified', ...b }).expect(201)).body;
  const ok = (r: any) => { if (r.status >= 300) throw new Error(`${r.status}: ${JSON.stringify(r.body)}`); return r.body; };
  const resume = async (name: string, skills: string[]) => { const id = ok(await me.post('/resumes', { name }))._id; ok(await me.patch(`/resumes/${id}`, { skills })); ok(await me.post(`/resumes/${id}/approve`)); return id as string; };
  const bytes = (path: string) => me.get(path).buffer(true).parse((res: any, cb: any) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
  const attached = (raw: string) => Buffer.from(raw.split('Content-Transfer-Encoding: base64').pop()!.split('--')[0]!.replace(/\s+/g, ''), 'base64');
  const mail = async (extra: object = {}) => ok(await me.post('/email/preview', { to: 'dana@example.com', subject: 'My application', body: 'Hello Dana.', attachmentIds: [`resume:${general}`], ...extra }));
  const send = async (p: any) => {
    const token = ok(await me.post(`/approvals/${p.approval.id}/decision`, { approve: true })).approvalToken;
    return me.post('/email/send', { to: p.preview.to, subject: p.preview.subject, body: p.preview.body, attachmentIds: p.preview.attachments, approvalId: p.approval.id, approvalToken: token });
  };

  beforeAll(async () => {
    t = await startApp('connections');
    globalThis.fetch = (async (u: any, init: any) => {
      if (!String(u).startsWith('https://gmail.googleapis.com/')) return realFetch(u, init);
      mails.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString());
      return new Response(JSON.stringify({ id: `g${mails.length}`, threadId: `t${mails.length}` }), { status: 200 });
    }) as typeof fetch;
    me = await t.person('connections');
    other = await t.person('stranger');
    ok(await me.put('/profile', { fullName: 'Mira Example', headline: 'Nurse', email: 'mira@example.com', location: 'Berlin, Germany' }));
    await item({ type: 'experience', title: 'Head nurse', organization: 'Lake Clinic', startDate: '2019-06', current: true, bullets: ['Planned the rota for 24 people.'] });
    for (const title of ['Microsoft Excel', 'Wound care', 'Triage']) await item({ type: 'skill', title });
    general = await resume('General', ['Triage']);
    special = await resume('With tools', ['Microsoft Excel', 'Wound care']);
    ok(await me.post(`/resumes/versions/${general}/default`));
    const j = ok(await me.post('/jobs/import', { title: 'Ward manager', company: 'Hill Hospital', location: 'Berlin', description: 'We need Excel, SQL and wound care.', url: 'https://jobs.example.com/ward' }));
    jobId = j._id ?? j.job?._id ?? j.id;
    contact = ok(await me.post('/recruiters', { name: 'Dana Fixture', company: 'Hill Hospital', email: 'dana@example.com' }))._id;
    await t.db.emailAccounts.updateOne({ userId: me.id, provider: 'gmail' }, { $set: { status: 'connected', email: 'mira@example.com', scopes: [], tokenEnc: t.app.get(CryptoService).encrypt(JSON.stringify({ access_token: 'x', expires_at: Date.now() + 3600_000 })) } }, { upsert: true });
  });
  afterAll(async () => { globalThis.fetch = realFetch; await t.stop(); });

  it('recommends the resume that shows most of what the job asks for, with reasons; one made for the job comes first', async () => {
    const r = ok(await me.get(`/jobs/${jobId}/recommended-resume`));
    expect(r.best).toMatchObject({ id: special, status: 'approved', number: 1, found: expect.arrayContaining(['Wound care']), gaps: ['SQL'], pct: 67 });
    expect(r.best.reasons).toEqual(['Shows 2 of 3 skills that the job asks for', 'Approved, version 1']);
    expect(r.others.map((x: any) => x.id)).toEqual([general]);
    expect(r.others[0].hidden).toHaveLength(2);
    const made = ok(await me.post(`/resumes/${general}/tailor`, { jobId })).id;
    expect(ok(await me.get(`/jobs/${jobId}/recommended-resume`)).best).toMatchObject({ id: made, forThisJob: true, status: 'draft' });
    await other.get(`/jobs/${jobId}/recommended-resume`).expect(404);
    ok(await me.del(`/resumes/${made}`));
  });

  let app: any;
  it('an application holds one exact version; another resume takes its place only after a confirmation', async () => {
    app = ok(await me.post('/applications', { title: 'Ward manager', company: 'Hill Hospital', jobId, resumeVersionId: general }));
    expect(ok(await me.get(`/applications/${app._id}`)).resume).toMatchObject({ name: 'General', held: { number: 1 }, newest: null });
    ok(await me.patch(`/resumes/${general}`, { headline: 'Senior nurse' }));
    ok(await me.post(`/resumes/${general}/approve`));
    expect(ok(await me.get(`/applications/${app._id}`)).resume).toMatchObject({ held: { number: 1 }, newest: 2 });
    expect((await me.patch(`/applications/${app._id}`, { resumeVersionId: special })).body).toMatchObject({ code: 'RESUME_ATTACHED' });
    expect((await me.patch(`/applications/${app._id}`, { newestVersion: true })).status).toBe(409);
    expect(ok(await me.get(`/applications/${app._id}`)).resume.held.number).toBe(1);
    // Saving other fields with the same resume asks nothing and changes nothing about it.
    ok(await me.patch(`/applications/${app._id}`, { notes: 'x', resumeVersionId: general }));
    ok(await me.patch(`/applications/${app._id}`, { newestVersion: true, confirmReplace: true }));
    expect(ok(await me.get(`/applications/${app._id}`)).resume).toMatchObject({ held: { number: 2 }, newest: null });
    const foreign = ok(await other.post('/resumes', { name: 'Not yours' }))._id;
    expect((await me.patch(`/applications/${app._id}`, { resumeVersionId: foreign, confirmReplace: true })).status).toBe(400);
  });

  it('the email that goes out carries exactly the file that was approved, also when the resume changed since', async () => {
    const p = await mail({ applicationId: app._id });
    const a = ok(await me.get(`/approvals/${p.approval.id}`));
    expect(a.detail.attachments).toEqual(['Resume: General']);
    expect(a.detail.files).toEqual([{ name: expect.stringMatching(/\.pdf$/), exportId: expect.any(String), version: 2 }]);
    const seen = (await bytes(`/resume-exports/${a.detail.files[0].exportId}/file?look=1`).expect(200).expect('content-disposition', /inline/)).body as Buffer;
    await other.get(`/resume-exports/${a.detail.files[0].exportId}/file?look=1`).expect(404);
    ok(await me.patch(`/resumes/${general}`, { headline: 'Changed after the approval' }));
    ok(await me.post(`/resumes/${general}/approve`));
    ok(await send(p));
    expect(mails).toHaveLength(1);
    expect(createHash('sha256').update(attached(mails[0]!)).digest('hex')).toBe(createHash('sha256').update(seen).digest('hex'));
    const row: any = await t.db.resumeExports.findById(a.detail.files[0].exportId).lean();
    expect(row).toMatchObject({ keep: true, usedFor: 'email', number: 2 });
    await t.app.get(ResumeExports).clean(new Date(Date.now() + 400 * 86400_000));
    await bytes(`/resume-exports/${a.detail.files[0].exportId}/file`).expect(200);
  });

  it('a file that was exchanged on the disk is not sent', async () => {
    const p = await mail();
    const id = p.approval.payload?.files?.[0]?.exportId ?? ok(await me.get(`/approvals/${p.approval.id}`)).detail.files[0].exportId;
    await t.db.resumeExports.updateOne({ _id: id }, { $set: { storageKey: 'another.pdf' } });
    const r = await send(p);
    expect(r.status).toBe(400);
    expect(r.body.message).toContain('not the one you approved');
    expect(mails).toHaveLength(1);
  });

  it('applied: the version is written down; who got what, for a resume and for a contact', async () => {
    ok(await me.post(`/applications/${app._id}/status`, { status: 'applied', confirmSubmittedByUser: true }));
    const mine = ok(await me.get(`/resumes/${general}/sent`));
    expect(mine.map((x: any) => [x.kind, x.number])).toEqual([['application', 2], ['email', 2]]);
    expect(mine[1]).toMatchObject({ to: 'Dana Fixture, Hill Hospital', contactId: contact, exportId: expect.any(String) });
    expect(ok(await me.get(`/resumes/sent?contactId=${contact}`))).toMatchObject([{ kind: 'email', name: 'General', number: 2 }]);
    expect(ok(await other.get(`/resumes/${general}/sent`))).toEqual([]);
    await other.get(`/resumes/sent?contactId=${contact}`).expect(404);
    expect((await me.patch(`/applications/${app._id}`, { resumeVersionId: special })).body.message).toContain('sent with it');
    const kinds = ok(await me.get('/analytics')).byResumeKind;
    expect(kinds.groups).toMatchObject([{ name: 'General resume', applied: 1 }]);
  });

  it('a draft that is attached to an application is written down when it goes out', async () => {
    const draft = ok(await me.post('/resumes', { name: 'Draft' }))._id;
    const a = ok(await me.post('/applications', { title: 'Night nurse', company: 'River Clinic', resumeVersionId: draft }));
    expect(ok(await me.get(`/applications/${a._id}`)).resume.held).toBeNull();
    ok(await me.post(`/applications/${a._id}/status`, { status: 'applied', confirmSubmittedByUser: true }));
    ok(await me.patch(`/resumes/${draft}`, { headline: 'Later' }));
    expect(ok(await me.get(`/applications/${a._id}`)).resume.held).toMatchObject({ number: 1 });
    expect(ok(await me.get(`/resumes/${draft}/sent`))).toMatchObject([{ number: 1, to: 'Night nurse, River Clinic' }]);
  });

  it('Application Assistant: the best resume is suggested, replacing one asks first, and a letter goes out as the approved file', async () => {
    const s = ok(await me.post('/apply/sessions', { jobId }));
    const composer = ok(await me.get(`/apply/sessions/${s.id}/composer`));
    expect(composer.drafts.email.attachmentIds).toEqual([`resume:${special}`]);
    ok(await me.post(`/apply/sessions/${s.id}/resume`, { mode: 'use', resumeVersionId: general }));
    expect((await me.post(`/apply/sessions/${s.id}/resume`, { mode: 'use', resumeVersionId: special })).body.code).toBe('RESUME_ATTACHED');
    expect((await me.post(`/apply/sessions/${s.id}/resume`, { mode: 'tailor' })).body.code).toBe('RESUME_ATTACHED');
    ok(await me.post(`/apply/sessions/${s.id}/resume`, { mode: 'use', resumeVersionId: general }));
    expect(ok(await me.post(`/apply/sessions/${s.id}/resume`, { mode: 'use', resumeVersionId: special, confirmReplace: true })).resume.name).toBe('With tools');
    const letter = ok(await me.post('/application-documents/cover-letter', { jobId, tone: 'formal' }))._id;
    ok(await me.post(`/application-documents/${letter}/approve`));
    const p = await mail({ attachmentIds: [`document:${letter}`] });
    const before = mails.length;
    ok(await send(p));
    expect(attached(mails[before]!).subarray(0, 4).toString()).toBe('%PDF');
  });

  it('a message to a recruiter takes the resume that was chosen, and none when none was', async () => {
    const d = ok(await me.post('/messages/drafts', { type: 'recruiter_email', channel: 'email', recruiterId: contact, jobId, subject: 'Ward manager', body: 'Hello Dana, I would like to talk about the ward manager role at Hill Hospital. Kind regards, Mira Example' }));
    const id = d._id ?? d.id ?? d.draft?._id;
    const none = ok(await me.post(`/messages/drafts/${id}/send-email`, {}));
    expect(none.preview.attachments).toEqual([]);
    const one = ok(await me.post(`/messages/drafts/${id}/send-email`, { resumeId: special }));
    expect(one.preview.attachments).toEqual([`resume:${special}`]);
    const draft = ok(await me.post('/resumes', { name: 'Not approved' }))._id;
    expect((await me.post(`/messages/drafts/${id}/send-email`, { resumeId: draft })).body.message).toContain('Approve this resume');
  });
});
