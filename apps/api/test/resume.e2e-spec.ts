/**
 * Resume studio, base (CV0): fixed versions, complete records of what was sent, only confirmed facts, nothing lost.
 * Real MongoDB (careeros_resume_e2e). All persons and companies are invented.
 */
import { startApp, type Me } from './helpers';

describe('Resume studio: base (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let me: Me;
  const item = async (b: object) => (await me.post('/profile/items', { verification: 'verified', ...b }).expect(201)).body;
  const text = async (id: string, q = '') => (await me.get(`/resumes/versions/${id}/export?format=txt${q}`).expect(200)).text;
  let role: any;

  beforeAll(async () => {
    t = await startApp('resume');
    me = await t.person('resume');
    await me.put('/profile', { fullName: 'Tilda Fixture', headline: 'Baker', email: 'tilda@example.com', phone: '+44 20 7946 0958', location: 'Leeds, UK', summary: 'Bakes bread.' }).expect(200);
    role = await item({ type: 'experience', title: 'Head baker', organization: 'Old Mill Bakery', startDate: '2020-01', current: true, bullets: ['Baked 400 loaves a day', 'Trained two new bakers'] });
    await item({ type: 'skill', title: 'Bread baking' });
    await item({ type: 'education', title: 'Diploma in baking', organization: 'Fixture College', startDate: '2016-09', endDate: '2018-06' });
  });
  afterAll(() => t.stop());

  it('fault 3: an approved resume does not follow the profile', async () => {
    const r = (await me.post('/resumes/versions/from-profile').expect(201)).body;
    await me.post(`/resumes/versions/${r._id}/approve`).expect(201);
    const before = await text(r._id);
    expect(before).toContain('Old Mill Bakery');
    await me.patch(`/profile/items/${role._id}`, { organization: 'New Mill Bakery', bullets: ['Baked 900 loaves a day'] }).expect(200);
    await me.put('/profile', { fullName: 'Tilda Fixture-Smith' }).expect(200);
    expect(await text(r._id)).toBe(before);
    await me.patch(`/profile/items/${role._id}`, { organization: 'Old Mill Bakery', bullets: ['Baked 400 loaves a day', 'Trained two new bakers'] }).expect(200);
    await me.put('/profile', { fullName: 'Tilda Fixture' }).expect(200);
  });

  it('fault 2: the record of a sent application keeps the complete text', async () => {
    const r = (await me.post('/resumes/versions/from-profile').expect(201)).body;
    await me.post(`/resumes/versions/${r._id}/approve`).expect(201);
    const a = (await me.post('/applications', { title: 'Baker', company: 'Fixture Foods', status: 'preparing', resumeVersionId: r._id }).expect(201)).body;
    await me.post(`/applications/${a._id}/status`, { status: 'applied', confirmSubmittedByUser: true }).expect(201);
    await me.patch(`/profile/items/${role._id}`, { organization: 'Changed Later Ltd', bullets: ['Something else'] }).expect(200);
    const kept = JSON.stringify((await me.get(`/applications/${a._id}/versions/1`).expect(200)).body.resume);
    for (const x of ['Tilda Fixture', 'Old Mill Bakery', 'Head baker', 'Jan 2020', 'Baked 400 loaves a day', 'Fixture College', 'tilda@example.com']) expect(kept, x).toContain(x);
    expect(kept).not.toContain('Changed Later');
    await me.patch(`/profile/items/${role._id}`, { organization: 'Old Mill Bakery', bullets: ['Baked 400 loaves a day', 'Trained two new bakers'] }).expect(200);
  });

  it('fault 4: unconfirmed entries and skills that are not in the profile stay out of the file', async () => {
    const guess = await item({ type: 'experience', title: 'Astronaut', organization: 'Read From A File', startDate: '2010-01', endDate: '2011-01', bullets: ['Flew'], verification: 'extracted' });
    const r = (await me.post('/resumes/versions', { name: 'Loose', skills: ['Bread baking', 'Rocket science'], experienceIds: [role._id, guess._id], projectIds: [], educationIds: [] }).expect(201)).body;
    const out = await text(r._id);
    expect(out).toContain('Bread baking');
    expect(out).not.toContain('Rocket science');
    expect(out).not.toContain('Astronaut');
    const no = (await me.post(`/resumes/versions/${r._id}/approve`).expect(400)).body;
    expect(no).toMatchObject({ code: 'UNCONFIRMED' });
    await me.del(`/profile/items/${guess._id}`).expect(200);
  });

  it('fault 8: a resume in use is not deleted without a word, and an old state can be opened and restored', async () => {
    const r = (await me.post('/resumes/versions/from-profile').expect(201)).body;
    await me.put(`/resumes/versions/${r._id}`, { ...r.content, summary: 'The second summary.' }).expect(200);
    const old = (await me.get(`/resumes/${r._id}/versions`).expect(200)).body;
    expect(old.states.length).toBeGreaterThan(1);
    await me.post(`/resumes/${r._id}/states/${old.states.at(-1).id}/restore`).expect(201);
    expect(await text(r._id)).not.toContain('The second summary.');
    await me.post('/applications', { title: 'Baker two', company: 'Fixture Foods', status: 'preparing', resumeVersionId: r._id }).expect(201);
    expect((await me.del(`/resumes/${r._id}`).expect(409)).body).toMatchObject({ code: 'RESUME_IN_USE' });
    await me.del(`/resumes/${r._id}?confirm=true`).expect(200);
    // An application holds on to it, so it stays readable there. The earlier states are gone.
    expect(await t.db.resumes.findOne({ _id: r._id }).lean()).toMatchObject({ deletedAt: expect.any(Date), history: [] });
  });

  it('a resume nobody refers to is deleted for good, with its versions', async () => {
    const r = (await me.post('/resumes/versions/from-profile').expect(201)).body;
    await me.post(`/resumes/versions/${r._id}/approve`).expect((x) => expect([201, 400]).toContain(x.status));
    const x = (await me.post(`/resumes/${r._id}/exports`, { format: 'txt' }).expect(202)).body.id;
    for (let i = 0; i < 100 && (await me.get(`/resume-exports/${x}`).expect(200)).body.state !== 'done'; i++) await new Promise((ok) => setTimeout(ok, 100));
    await me.get(`/resume-exports/${x}/file`).expect(200);
    await me.del(`/resumes/${r._id}`).expect(200);
    expect(await t.db.resumes.exists({ _id: r._id })).toBeNull();
    expect(await t.db.resumeExports.exists({ resumeId: r._id })).toBeNull();
    expect(await t.db.resumeVersions.exists({ resumeId: r._id })).toBeNull();
    await me.get(`/resumes/${r._id}`).expect(404);
  });

  it('shows what changed in the profile, takes it over on request, and never by itself', async () => {
    const r = (await me.post('/resumes', { name: 'Bakery resume' }).expect(201)).body;
    expect((await me.get(`/resumes/${r._id}/profile-changes`).expect(200)).body.changes).toEqual([]);
    await me.patch(`/profile/items/${role._id}`, { organization: 'Mill Lane Bakery' }).expect(200);
    const c = (await me.get(`/resumes/${r._id}/profile-changes`).expect(200)).body.changes;
    expect(c).toEqual([expect.objectContaining({ id: role._id, title: 'Head baker', fields: [{ field: 'organization', label: 'Organisation', old: 'Old Mill Bakery', now: 'Mill Lane Bakery' }] })]);
    expect(await text(r._id)).toContain('Old Mill Bakery');
    await me.post(`/resumes/${r._id}/profile-changes`, { ids: [role._id] }).expect(201);
    expect(await text(r._id)).toContain('Mill Lane Bakery');
    // Removed from the profile: the draft keeps it until you take that over.
    const gone = await item({ type: 'education', title: 'Pastry course', startDate: '2019-01' });
    await me.patch(`/resumes/${r._id}`, { educationIds: [gone._id] }).expect(200);
    await me.del(`/profile/items/${gone._id}`).expect(200);
    expect(await text(r._id)).toContain('Pastry course');
    expect((await me.get(`/resumes/${r._id}/profile-changes`)).body.changes[0]).toMatchObject({ id: gone._id, gone: true });
    await me.post(`/resumes/${r._id}/profile-changes`).expect(201);
    expect(await text(r._id)).not.toContain('Pastry course');
  });

  it('versions: complete, numbered, with their changes; editing makes a draft; restoring copies; nothing can rewrite them', async () => {
    const r = (await me.post('/resumes', { name: 'Versions' }).expect(201)).body;
    expect((await me.post(`/resumes/${r._id}/approve`).expect(201)).body).toMatchObject({ status: 'approved', fixed: { number: 1 } });
    expect((await me.post(`/resumes/${r._id}/approve`).expect(201)).body.fixed.number).toBe(1);
    expect((await me.patch(`/resumes/${r._id}`, { summary: 'Bakes sourdough bread.' }).expect(200)).body.status).toBe('draft');
    expect((await me.post(`/resumes/${r._id}/approve`).expect(201)).body.fixed.number).toBe(2);
    const v = (await me.get(`/resumes/${r._id}/versions`).expect(200)).body.versions;
    expect(v.map((x: any) => x.number)).toEqual([2, 1]);
    expect(v[0]).toMatchObject({ parentNumber: 1, summary: '1 change: summary', changes: [{ section: 'summary', kind: 'changed', old: 'Bakes bread.', now: 'Bakes sourdough bread.' }] });
    expect(await text(r._id, '&number=1')).toContain('Bakes bread.');
    expect((await me.get(`/resumes/${r._id}/open?number=1`).expect(200)).body.document.summary).toBe('Bakes bread.');
    expect((await me.post(`/resumes/${r._id}/versions/1/restore`).expect(201)).body).toMatchObject({ status: 'draft', content: { summary: 'Bakes bread.' } });
    expect((await me.get(`/resumes/${r._id}/open?number=2`)).body.document.summary).toBe('Bakes sourdough bread.');
    await expect(t.db.resumeVersions.updateOne({ resumeId: r._id, number: 1 }, { $set: { name: 'x' } })).rejects.toThrow(/append-only/);
  });

  it('two windows cannot overwrite each other, and autosaves of one sitting are one state', async () => {
    const r = (await me.post('/resumes', { name: 'Autosave', from: 'empty' }).expect(201)).body;
    const a = (await me.patch(`/resumes/${r._id}`, { summary: 'One', rev: 0, step: 3 }).expect(200)).body;
    expect(a).toMatchObject({ rev: 1, step: 3 });
    expect((await me.patch(`/resumes/${r._id}`, { summary: 'Other window', rev: 0 }).expect(409)).body.code).toBe('STALE');
    for (const [i, s] of ['Two', 'Three'].entries()) await me.patch(`/resumes/${r._id}`, { summary: s, rev: i + 1 }).expect(200);
    const st = (await me.get(`/resumes/${r._id}/versions`)).body.states;
    expect(st.map((x: any) => x.note)).toEqual(['autosaved', 'created']);
    expect((await me.get(`/resumes/${r._id}/open?state=${st[1].id}`).expect(200)).body.document.summary).toBe('Bakes bread.');
  });

  it('entries typed in the form become facts of the profile, with the source of every field', async () => {
    const r = (await me.post('/resumes', { name: 'Form', from: 'empty' }).expect(201)).body;
    const x = (await me.post(`/resumes/${r._id}/entries`, { type: 'extra', category: 'language', title: 'Welsh', level: 'Fluent' }).expect(201)).body;
    expect((await me.get('/profile/items?type=extra').expect(200)).body).toEqual([expect.objectContaining({ title: 'Welsh', category: 'language' })]);
    await me.post(`/resumes/${r._id}/entries`, { type: 'extra', title: 'No kind' }).expect(400);
    await me.patch(`/resumes/${r._id}/entries/${x.item._id}`, { level: 'Native' }).expect(200);
    const d = (await me.get(`/resumes/versions/${r._id}/preview`).expect(200)).body;
    expect(d.document.extras).toEqual([{ kind: 'language', items: [expect.objectContaining({ title: 'Welsh', detail: 'Native' })] }]);
    const f = (await me.get(`/profile/items/${x.item._id}/fields`).expect(200)).body;
    expect(f.level).toMatchObject({ source: 'manual', state: 'user' });
    expect(f.title).toMatchObject({ source: 'manual' });
  });

  it('duplicate, archive and other accounts', async () => {
    const r = (await me.post('/resumes', { name: 'Copy me' }).expect(201)).body;
    const c = (await me.post(`/resumes/${r._id}/duplicate`, {}).expect(201)).body;
    expect(c).toMatchObject({ name: 'Copy me (copy)', parentId: r._id, isDefault: false });
    await me.post(`/resumes/${c._id}/archive`, { archived: true }).expect(201);
    await me.post(`/resumes/versions/${c._id}/default`).expect(400);
    const you = await t.person('stranger');
    for (const u of [`/resumes/${r._id}/versions`, `/resumes/${r._id}/profile-changes`, `/resumes/${r._id}/open?number=1`, `/resumes/versions/${r._id}/export?format=txt`]) await you.get(u).expect(404);
    await you.patch(`/resumes/${r._id}`, { summary: 'x' }).expect(404);
    await you.post(`/resumes/${r._id}/duplicate`, {}).expect(404);
  });

  it('upgrade: old records get their facts and a first fixed version, twice without harm, and an old submission says so', async () => {
    const { DataUpgrades } = t.load('../dist/database/upgrades.js');
    const old = await t.db.resumes.collection.insertOne({ userId: (await t.db.resumes.findOne({ userId: me.id }).lean()).userId, kind: 'version', name: 'From before', status: 'approved', version: 3, isDefault: false, content: { name: 'From before', summary: 'Old words.', skills: ['Bread baking'], experienceIds: [role._id], projectIds: [], educationIds: [], certificationIds: [], bulletOverrides: { [role._id]: ['Old wording of a line'] } }, history: [], createdAt: new Date('2025-01-01'), updatedAt: new Date('2025-01-02') });
    const id = String(old.insertedId);
    const run = () => t.app.get(DataUpgrades).onApplicationBootstrap();
    await run();
    await run();
    const r = await t.db.resumes.findOne({ _id: id }).lean();
    expect(r.facts.items[role._id]).toMatchObject({ organization: 'Mill Lane Bakery' });
    expect(+r.updatedAt).toBe(+new Date('2025-01-02'));
    const v = await t.db.resumeVersions.find({ resumeId: id }).lean();
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ number: 1, reason: 'upgrade', note: expect.stringContaining('come from your profile on that day') });
    await me.patch(`/profile/items/${role._id}`, { organization: 'Yet Another Bakery' }).expect(200);
    expect(await text(id)).toContain('Mill Lane Bakery');
    // A submission recorded before the repair holds ids only.
    const a = (await me.post('/applications', { title: 'Baker old', company: 'Fixture Foods', status: 'preparing' }).expect(201)).body;
    await t.db.appVersions.create({ userId: me.id, applicationId: a._id, version: 1, capturedAt: new Date(), job: { title: 'Baker old' }, resume: { name: 'From before', version: 3, content: r.content }, contentHash: 'old' });
    const s = (await me.get(`/applications/${a._id}/versions/1`).expect(200)).body.resume;
    expect(s.note).toMatch(/come from today’s profile/);
    expect(s.document.experience[0]).toMatchObject({ title: 'Head baker', bullets: ['Old wording of a line'] });
  });
});
