/** Resume studio, files and templates (CV1, CV2). Real MongoDB (careeros_files_e2e). All persons and companies are invented. */
import { compareFile, readBack } from '@careeros/document-engine';
import { startApp, type Me } from './helpers';

describe('Resume studio: files (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let me: Me;
  let id: string;
  const item = async (b: object) => (await me.post('/profile/items', { verification: 'verified', ...b }).expect(201)).body;

  beforeAll(async () => {
    t = await startApp('files');
    me = await t.person('files');
    await me.put('/profile', { fullName: 'Łucja Fixture', headline: 'Electrician', email: 'lucja@example.com', phone: '+48 600 000 000', location: 'Łódź, Poland', summary: 'Saved ₹4,50,000 for one client.', links: { linkedin: 'https://www.linkedin.com/in/example-lucja' } }).expect(200);
    await item({ type: 'experience', title: 'Electrician', organization: 'Żuraw Fixture', startDate: '2019-04', current: true, bullets: ['Wired 30 houses.', 'Trained two apprentices.'] });
    await item({ type: 'skill', title: 'Wiring' });
    await item({ type: 'project', title: 'Solar shed', url: 'https://example.com/shed', bullets: ['Built it alone.'] });
    id = (await me.post('/resumes/versions/from-profile').expect(201)).body._id;
  });
  afterAll(() => t.stop());

  it('PDF and Word hold everything the preview shows, with links, signs, language and headings', async () => {
    const { document } = (await me.get(`/resumes/versions/${id}/preview`).expect(200)).body;
    for (const kind of ['pdf', 'docx'] as const) {
      const r = await me.bytes(`/resumes/versions/${id}/export?format=${kind}`);
      expect(r.status).toBe(200);
      expect(r.headers['content-disposition']).toContain(`filename*=UTF-8''%C5%81ucja_Fixture`);
      const f = await readBack(r.body, kind);
      expect({ kind, ...compareFile(document, f, ['summary', 'skills', 'experience', 'projects']) }).toEqual({ kind, missing: [], outOfOrder: [], missingLinks: [] });
      expect(f.text).toContain('Łucja Fixture');
      expect(f.text).toContain('₹4,50,000');
      expect(f.structured).toBe(true);
      expect(f.language).toBe('en-GB');
    }
  });
  it('a letter has real signs and links too', async () => {
    const d = await t.db.appDocs.create({ userId: me.id, type: 'cover_letter', title: 'Letter', content: 'Dear Żaneta,\n\nI wire houses.', version: 1, status: 'draft' });
    const f = await readBack((await me.bytes(`/application-documents/${d._id}/export?format=pdf`)).body, 'pdf');
    expect(f.text).toContain('Dear Żaneta,');
    expect(f.links).toContain('mailto:lucja@example.com');
    expect(f.missingFonts).toEqual([]);
  });
  it('a fixed version keeps its complete look', async () => {
    await me.post(`/resumes/${id}/approve`).expect(201);
    const v = await t.db.resumeVersions.findOne({ resumeId: id }).sort({ number: -1 }).lean();
    expect(v.look).toMatchObject({ template: 'modern-single-column', font: 'carlito', pageSize: 'A4', ats: 'first' });
    expect(v.look.margin).toBeGreaterThan(0);
  });

  const pic = async (color: string) => {
    const { createCanvas } = t.load('@napi-rs/canvas');
    const c = createCanvas(400, 500);
    const x = c.getContext('2d');
    x.fillStyle = color;
    x.fillRect(0, 0, 400, 500);
    return c.toBuffer('image/png') as Buffer;
  };
  it('13 templates, 8 of them ATS-first with their test, and a page picture for each without saving anything', async () => {
    const { templates, fonts } = (await me.get('/resume-templates').expect(200)).body;
    expect(templates).toHaveLength(13);
    expect(templates.filter((x: any) => x.ats === 'first').map((x: any) => x.name)).toEqual(['Classic professional', 'Modern single column', 'Software developer', 'Technical specialist', 'Entry level', 'Experienced professional', 'Senior engineer', 'Minimalist']);
    expect(templates.every((x: any) => (x.ats === 'first') === !!x.tested && (x.ats !== 'first' || (!x.photo && x.columns === 1)))).toBe(true);
    expect(fonts).toHaveLength(3);
    const seen = new Set<string>();
    for (const x of templates.slice(0, 3)) {
      const r = await me.bytes(`/resumes/${id}/page.png?template=${x.key}&width=200`);
      expect(r.headers['content-type']).toBe('image/png');
      seen.add(r.body.toString('base64'));
    }
    expect(seen.size).toBe(3);
    expect((await me.get(`/resumes/${id}`).expect(200)).body.content.template).toBe('modern-single-column');
  });
  it('template and settings change the file, and the target country the paper', async () => {
    const r = (await me.post(`/resumes/${id}/duplicate`).expect(201)).body;
    await me.patch(`/resumes/${r._id}`, { template: 'classic-professional', country: 'United States', design: { size: 12, dateStyle: 'long' } }).expect(200);
    const f = await readBack((await me.bytes(`/resumes/${r._id}/preview.pdf`)).body, 'pdf');
    expect(f.fonts.join()).toMatch(/Tinos/);
    expect(f.text).toContain('April 2019 – Present');
    expect((await me.bytes(`/resumes/${r._id}/preview.pdf`)).body.toString('latin1')).toContain('/MediaBox [0 0 612 792]');
    await me.patch(`/resumes/${r._id}`, { design: { size: 40 } }).expect(400);
  });
  it('a photo is cleaned, private, only in templates for it, and stays for a fixed version', async () => {
    await me.file('/profile/photo', Buffer.from('<svg onload=alert(1)>'), 'x.png', 'image/png').expect(400);
    const { photo } = (await me.file('/profile/photo', await pic('#aa3300'), 'me.png', 'image/png').expect(201)).body;
    const got = await me.bytes(`/profile/pictures/${photo.key}`);
    expect(got.body.subarray(0, 2).toString('hex')).toBe('ffd8');
    const other = await t.person('files-other');
    expect((await other.bytes(`/profile/pictures/${photo.key}`)).status).toBe(404);
    expect((await me.get(`/profile/pictures/..%2F..%2Fsecret.jpg`)).status).toBe(404);

    const r = (await me.post('/resumes', { name: 'With photo', template: 'executive' }).expect(201)).body;
    const images = async (q = '') => (await readBack((await me.bytes(`/resumes/${r._id}/preview.pdf?${q}`)).body, 'pdf')).images;
    expect(await images()).toBe(1);
    expect(await images('template=minimalist')).toBe(0);
    await me.post(`/resumes/${r._id}/approve`).expect(201);
    await me.file('/profile/photo', await pic('#0033aa'), 'new.png', 'image/png').expect(201);
    expect((await me.get(`/resumes/${r._id}/profile-changes`).expect(200)).body.changes[0].fields).toEqual([expect.objectContaining({ field: 'photo', now: 'Another photo' })]);
    // The old photo belongs to version 1 and is still there.
    expect((await me.bytes(`/profile/pictures/${photo.key}`)).status).toBe(200);
    expect(await images('number=1')).toBe(1);
  });
  it('a project picture stands in templates that show pictures', async () => {
    const p = (await me.get('/projects').expect(200)).body[0];
    const up = (await me.file(`/profile/items/${p._id}/picture`, await pic('#118833'), 'shed.png', 'image/png').expect(201)).body;
    expect(up.details.picture).toMatch(/\.jpg$/);
    const r = (await me.post('/resumes', { name: 'Portfolio', template: 'portfolio' }).expect(201)).body;
    expect((await readBack((await me.bytes(`/resumes/${r._id}/preview.pdf`)).body, 'pdf')).images).toBe(1);
  });
});
