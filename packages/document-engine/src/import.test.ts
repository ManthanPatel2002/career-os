import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { checkUpload, extractText, fromJsonResume, linksOf, parseResumeText, plainText, renderResumeDocx, renderResumePdf, toJsonResume } from './index';
import { SAMPLES } from './samples.fixture';

const people = Object.entries(SAMPLES).map(([k, v]) => [k, v.document] as const);

describe('reading a file in', () => {
  it('plain text in the usual encodings, and nothing that is not text', () => {
    expect(plainText(Buffer.from('Zoë Example'))).toBe('Zoë Example');
    expect(plainText(Buffer.from([0xff, 0xfe, 0x5a, 0, 0xf6, 0]))).toBe('Zö');
    expect(plainText(Buffer.from([0x5a, 0x6f, 0xeb]))).toBe('Zoë');
    expect(plainText(Buffer.from([1, 2, 0, 5]))).toBeNull();
  });
  it('further sections become their own entries, with level, place and date', () => {
    const p = parseResumeText(`Ada Example\nTeacher\nada@example.com | linkedin.com/in/ada-example\nExperience\nTeacher | Example School 2019-01 - Present\nTeacher, Example School Jan 2019 - Present\nTaught maths to 90 pupils.\nLanguages\nGerman (native), English: C1, Hindi\nVolunteering\nTrainer, Example Club 2017 - 2019\n• Coached a team of ten.\nAwards\nTeacher of the year, Example City 2021\nPublications\nFractions, explained slowly. Example Press, 2020\nInterests\nChess, hiking\nReferences\nOn request`);
    const of = (k: string) => p.extras.filter((e) => e.kind === k);
    expect(of('language').map((e) => [e.title, e.level])).toEqual([['German', 'native'], ['English', 'C1'], ['Hindi', null]]);
    expect(of('volunteering')[0]).toMatchObject({ title: 'Trainer', organization: 'Example Club', startDate: '2017', endDate: '2019', description: 'Coached a team of ten.' });
    expect(of('award')[0]).toMatchObject({ title: 'Teacher of the year', organization: 'Example City', startDate: '2021' });
    expect(of('publication')[0]!.title).toContain('Fractions, explained slowly');
    expect(of('interest').map((e) => e.title)).toEqual(['Chess', 'hiking']);
    expect(p.links.linkedin).toBe('https://linkedin.com/in/ada-example');
    expect(JSON.stringify(p)).not.toContain('On request');
  });
  it('certificates keep issuer and date', () => {
    const p = parseResumeText('Ada Example\nNurse\nada@example.com\nCertifications\nFirst Aid Certificate, Example Red Cross, Mar 2023\nCertified Trainer');
    expect(p.certifications).toEqual([{ title: 'First Aid Certificate', organization: 'Example Red Cross', startDate: '2023-03' }, { title: 'Certified Trainer', organization: null, startDate: null }]);
  });
  it('a Word file with macros or a packed bomb is refused', async () => {
    const xml = strToU8('<w:document><w:body><w:p ><w:t>Hi</w:t></w:p></w:body></w:document>');
    await expect(checkUpload(Buffer.from(zipSync({ 'word/document.xml': xml, 'word/vbaProject.bin': strToU8('x') })), 'docx')).rejects.toThrow(/macros/);
    await expect(checkUpload(Buffer.from(zipSync({ 'word/document.xml': new Uint8Array(41 * 1024 * 1024) })), 'docx')).rejects.toThrow(/far larger/);
  });
  it('which link is which', () => {
    expect(linksOf(['https://www.linkedin.com/in/a', 'github.com/a/repo', 'https://github.com/a', 'https://a.example/', 'javascript:alert(1)'])).toEqual({ linkedin: 'https://www.linkedin.com/in/a', github: 'https://github.com/a', website: 'https://a.example/' });
  });
  it('JSON Resume keeps languages, awards and the like in both directions', () => {
    const extra = (category: string, title: string, o = {}) => ({ type: 'extra', category, title, ...o });
    const out = toJsonResume({ name: 'Ada', headline: null, summary: null, email: null, phone: null, location: null, links: [], items: [extra('language', 'German', { level: 'native' }), extra('award', 'Prize', { organization: 'City' }), extra('volunteering', 'Trainer', { organization: 'Club', startDate: '2020-01' }), extra('publication', 'Paper'), extra('interest', 'Chess')] });
    expect(fromJsonResume(JSON.stringify(out))!.extras.map((e) => [e.kind, e.title, e.organization ?? e.level])).toEqual([['award', 'Prize', 'City'], ['language', 'German', 'native'], ['publication', 'Paper', null], ['volunteering', 'Trainer', 'Club'], ['interest', 'Chess', null]]);
  });
  // Our own files are the best measure: what we write is known exactly.
  it.each(people)('%s: roles, schools and contact are found again in our own PDF and Word file', async (_name, d) => {
    for (const [buf, kind] of [[await renderResumePdf(d), 'pdf'], [await renderResumeDocx(d), 'docx']] as const) {
      const p = parseResumeText((await extractText(buf, kind)).text);
      expect(p.fullName?.toLowerCase()).toBe(d.name!.toLowerCase());
      const found = d.experience.filter((e) => p.experiences.some((x) => x.title.toLowerCase() === e.title.toLowerCase()));
      expect(`${kind}: ${found.length} of ${d.experience.length}`).toBe(`${kind}: ${d.experience.length} of ${d.experience.length}`);
      expect(p.education.length, kind).toBeGreaterThanOrEqual(Math.min(1, d.education.length));
    }
  });
});
