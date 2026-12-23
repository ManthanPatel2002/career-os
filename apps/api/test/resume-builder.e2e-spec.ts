/** Resume studio, builder (CV3): the guided form, autosave, review, settings, the start page. Real MongoDB (careeros_builder_e2e). Invented persons. */
import { startApp, type Me } from './helpers';

describe('Resume studio: builder (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let me: Me;
  const item = async (b: object) => (await me.post('/profile/items', { verification: 'verified', ...b }).expect(201)).body;
  const start = async (b: object) => (await me.post('/resumes', { name: 'One', ...b }).expect(201)).body;
  const findings = async (id: string) => (await me.get(`/resumes/${id}/review`).expect(200)).body.items.flatMap((i: any) => i.findings) as any[];

  beforeAll(async () => {
    t = await startApp('builder');
    me = await t.person('builder');
    await me.put('/profile', { fullName: 'Mira Fixture', headline: 'Nurse', email: 'mira@example.com', phone: '+49 30 0000000', location: 'Berlin, Germany', summary: 'Nurse with eight years in intensive care who trains new colleagues and plans the rota of one ward.' }).expect(200);
    await item({ type: 'experience', title: 'Ward nurse', organization: 'City Hospital', startDate: '2016-01', endDate: '2018-03', bullets: ['Responsible for twelve beds.', 'Worked on the rota.'] });
    await item({ type: 'experience', title: 'Head nurse', organization: 'Lake Clinic', startDate: '2019-06', current: true, bullets: ['Cut waiting time by 20%.', 'I train the new colleagues.'] });
    await item({ type: 'skill', title: 'Intensive care' });
    await item({ type: 'education', title: 'Nursing diploma', organization: 'Example School', startDate: '2012-09', endDate: '2015-07' });
  });
  afterAll(() => t.stop());

  it('settings for new resumes are used, and what is chosen for one resume wins', async () => {
    await me.put('/profile', { preferences: { resume: { template: 'minimalist', language: 'en-US', design: { size: 11 } } } }).expect(200);
    expect((await start({})).content).toMatchObject({ template: 'minimalist', language: 'en-US', design: { size: 11 } });
    expect((await start({ template: 'entry-level', design: { margin: 60 } })).content).toMatchObject({ template: 'entry-level', design: { size: 11, margin: 60 } });
    await me.put('/profile', { preferences: { resume: { template: '../x' } } }).expect(400);
  });
  it('autosave keeps the step, sends no history back, and a second window is refused', async () => {
    const r = await start({ from: 'empty' });
    const a = (await me.patch(`/resumes/${r._id}`, { rev: r.rev, step: 3, headline: 'Head nurse' }).expect(200)).body;
    expect(a).toMatchObject({ step: 3, rev: 1, content: { headline: 'Head nurse' } });
    expect(a.history).toBeUndefined();
    const no = (await me.patch(`/resumes/${r._id}`, { rev: 0, headline: 'Old window' }).expect(409)).body;
    expect(no.code).toBe('STALE');
    expect((await me.get('/resumes/studio').expect(200)).body.versions.find((v: any) => v.id === r._id).step).toBe(3);
  });
  it('the review names what is missing, vague and not possible, each with its step and entry', async () => {
    const r = await start({ name: 'Review me' });
    const fs = await findings(r._id);
    const by = (k: string) => fs.filter((f) => f.key.startsWith(k));
    expect(by('weak').map((f) => f.place.step)).toEqual([4, 4]);
    expect(by('gap')[0].text).toContain('14 months between “Ward nurse” and “Head nurse”');
    expect(by('person')[0].text).toContain('I train');
    // A figure of a confirmed entry is known. One that only this resume tells is named, with the place where it stands.
    expect(by('claim')).toEqual([]);
    const role = r.content.experienceIds[0];
    await me.patch(`/resumes/${r._id}`, { bulletOverrides: { [role]: ['Cut waiting time by 35%.'] } }).expect(200);
    const claim = (await findings(r._id)).find((f) => f.key.startsWith('claim'));
    expect(claim).toMatchObject({ text: expect.stringContaining('35%'), place: { step: 4, entry: role, line: 0 } });
    const wrong = await item({ type: 'experience', title: 'Volunteer medic', organization: 'Fixture Aid', startDate: '2018-05', endDate: '2018-02' });
    await me.patch(`/resumes/${r._id}`, { experienceIds: [...r.content.experienceIds, wrong._id] }).expect(200);
    expect((await findings(r._id)).find((f) => f.text.includes('ends before it starts')).place.entry).toBe(wrong._id);
    await me.del(`/profile/items/${wrong._id}`).expect(200);
  });
  it('an entry typed in the form is in the profile and in the resume; undoing it leaves the profile alone', async () => {
    const r = await start({ from: 'empty', name: 'By hand' });
    const { item: made, resume } = (await me.post(`/resumes/${r._id}/entries`, { type: 'project', title: 'Rota planner', details: { problem: 'Gaps at night', teamSize: 3 } }).expect(201)).body;
    expect(resume.content.projectIds).toEqual([made._id]);
    expect(resume.history).toBeUndefined();
    const back = (await me.patch(`/resumes/${r._id}`, { rev: resume.rev, projectIds: [] }).expect(200)).body;
    expect(back.content.projectIds).toEqual([]);
    expect((await me.get('/profile/items?type=project').expect(200)).body.map((p: any) => p.title)).toContain('Rota planner');
  });
  it('the start page shows template, version, progress, hints and the last download', async () => {
    const r = await start({ name: 'Card', targetTitle: 'Head of nursing', type: 'senior', template: 'executive' });
    const card = async () => (await me.get('/resumes/studio').expect(200)).body.versions.find((v: any) => v.id === r._id);
    expect(await card()).toMatchObject({ targetTitle: 'Head of nursing', type: 'senior', template: { key: 'executive', name: 'Executive' }, number: null, archived: false, downloaded: null, application: null, progress: { total: 10 } });
    expect((await card()).hints.length).toBeGreaterThan(0);
    await me.post(`/resumes/${r._id}/approve`).expect(201);
    await me.get(`/resumes/versions/${r._id}/export?format=docx`).expect(200);
    expect(await card()).toMatchObject({ number: 1, downloaded: { format: 'docx' } });
    const e = await t.db.resumeExports.findOne({ resumeId: r._id }).lean();
    expect(e).toMatchObject({ number: 1, state: 'done', usedFor: 'download', keep: false });
    await me.post(`/resumes/${r._id}/archive`, { archived: true }).expect(201);
    expect((await card()).archived).toBe(true);
  });
  it('another person sees none of it', async () => {
    const r = await start({ name: 'Mine' });
    const other = await t.person('builder-other');
    await other.get(`/resumes/${r._id}/review`).expect(404);
    expect((await other.get('/resumes/studio').expect(200)).body.versions).toEqual([]);
  });
});
