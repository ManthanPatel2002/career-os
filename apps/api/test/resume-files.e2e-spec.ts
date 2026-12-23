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
});
