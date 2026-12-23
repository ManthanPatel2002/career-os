import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { compareFile, extractText, readBack, renderResume, renderResumeDocx, renderResumePdf, resolveLook, squash, type ResumeDocument } from './index';
import { SAMPLES } from './samples.fixture';

const person: ResumeDocument = {
  name: 'Łukasz Żółć', headline: 'Senior Developer', contact: ['lukasz@example.com', 'linkedin.com/in/example'],
  contacts: [{ kind: 'email', text: 'lukasz@example.com', url: 'mailto:lukasz@example.com' }, { kind: 'linkedin', text: 'linkedin.com/in/example', url: 'https://www.linkedin.com/in/example' }],
  summary: 'Saved ₹4,50,000 a year → less waiting.', skills: [{ category: 'Languages', items: ['TypeScript'] }],
  experience: [{ title: 'Developer', organization: 'Example GmbH', dates: '2020 – Present', bullets: ['Built the thing.'] }],
  projects: [], education: [], certifications: [],
};

describe('faults found in the audit', () => {
  it('fault 1: names and currencies are written with the right signs', async () => {
    const { text } = await extractText(await renderResumePdf(person), 'pdf');
    expect(text).toContain('Łukasz Żółć');
    expect(text).toContain('₹4,50,000 a year → less');
  });
  it('fault 5: links can be clicked in both files', async () => {
    const pdf = (await renderResumePdf(person)).toString('latin1');
    expect(pdf).toContain('https://www.linkedin.com/in/example');
    expect(pdf).toContain('mailto:lukasz@example.com');
    const rels = strFromU8(unzipSync(await renderResumeDocx(person))['word/_rels/document.xml.rels']!);
    expect(rels).toContain('https://www.linkedin.com/in/example');
  });
  it('fault 6: Word gets real headings, the PDF a structure and a language', async () => {
    const xml = strFromU8(unzipSync(await renderResumeDocx(person))['word/document.xml']!);
    expect(xml).toMatch(/w:pStyle w:val="Heading1"/);
    const pdf = (await renderResumePdf(person)).toString('latin1');
    expect(pdf).toContain('/Marked true');
    expect(pdf).toMatch(/\/Lang \(/);
  });
});

describe('reading back', () => {
  const { document: doc } = SAMPLES.fullstack!;
  it('notices what is missing, in the wrong place, and a lost link', async () => {
    const f = await readBack(await renderResumePdf(doc), 'pdf');
    expect(compareFile(doc, f, resolveLook().order)).toEqual({ missing: [], outOfOrder: [], missingLinks: [] });
    const more = { ...doc, experience: [...doc.experience, { title: 'Head of Nothing', dates: '1999', bullets: ['Never stood in the file.'] }] };
    expect(compareFile(more, f, resolveLook().order).missing.map((p) => p.text)).toEqual(['Head of Nothing', '1999', 'Never stood in the file.']);
    expect(compareFile(doc, f, ['education', 'summary']).outOfOrder.length).toBeGreaterThan(3);
    expect(compareFile({ ...doc, contacts: [{ kind: 'website', text: 'priya.example.com', url: 'https://other.example.com' }] }, f, resolveLook().order).missingLinks).toEqual(['https://other.example.com']);
  });
  it('names signs that no font can write and leaves them out, instead of writing a wrong one', async () => {
    const r = await renderResume({ ...doc, summary: 'Speaks 日本語 and draws 🎨 plans.' });
    expect(r.missing.sort()).toEqual(['語', '日', '本', '🎨'].sort());
    expect((await extractText(r.buf, 'pdf')).text).toContain('Speaks and draws plans.'.split(' and ')[0]);
  });
  it('Hindi and Gujarati are written with their own fonts', async () => {
    const r = await renderResume({ ...doc, summary: 'हिन्दी में किताब। ગુજરાતી ભાષા.' });
    expect(r.missing).toEqual([]);
    const f = await readBack(r.buf, 'pdf');
    expect(f.fonts.join()).toMatch(/Devanagari/);
    expect(f.fonts.join()).toMatch(/Gujarati/);
    expect(f.missingFonts).toEqual([]);
  });
  it('an address or word longer than the line is broken, not cut off', async () => {
    const f = await readBack(await renderResumePdf({ ...doc, summary: `https://example.com/${'a'.repeat(300)}` }), 'pdf');
    expect(f.cutOff).toEqual([]);
    expect(squash(f.text)).toContain('a'.repeat(300));
  });
  it('a Word file that unpacks to a huge size is refused', async () => {
    const bomb = Buffer.from(zipSync({ 'word/document.xml': new Uint8Array(41 * 1024 * 1024) }));
    await expect(readBack(bomb, 'docx')).rejects.toThrow(/far larger/);
  });
  it('control signs in a text do not break the Word file', async () => {
    const f = await readBack(await renderResumeDocx({ ...doc, summary: 'Good\u0007 & <fine> \ud800' }), 'docx');
    expect(f.text).toContain('Good & <fine>');
  });
});
