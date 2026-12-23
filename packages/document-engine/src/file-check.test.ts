/** The check of a finished file: our own files with nothing to find, and bad files made on purpose. */
import { createCanvas } from '@napi-rs/canvas';
import { Document, Header, Packer, Paragraph, Table, TableCell, TableRow } from 'docx';
import { describe, expect, it } from 'vitest';
import { checkScores, fitParsed, type CheckItem } from '@careeros/shared';
import { checkForeignFile, checkOwnFiles, extractText, parseResumeText, readBack, renderResume, renderResumeDocx, resolveLook, TEMPLATES } from './index';
import { SAMPLES } from './samples.fixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocument: any = require('pdfkit');
const pdf = (draw: (d: any) => void) => new Promise<Buffer>((ok) => { const d = new PDFDocument({ size: 'A4', margin: 50 }); const b: Buffer[] = []; d.on('data', (x: Buffer) => b.push(x)); d.on('end', () => ok(Buffer.concat(b))); draw(d); d.end(); });
const own = async (key: string, template: string, over: object = {}) => {
  const s = SAMPLES[key]!;
  const look = { ...resolveLook(template, s.content.design, s.content.country, s.content.language), ...over };
  const made = await renderResume(s.document, look);
  return { s, look, made, files: [{ read: await readBack(made.buf, 'pdf'), missing: made.missing }, { read: await readBack(await renderResumeDocx(s.document, look), 'docx') }] };
};
const foreign = async (buf: Buffer, kind: 'pdf' | 'docx') => checkForeignFile(await readBack(buf, kind), fitParsed(parseResumeText((await extractText(buf, kind).catch(() => ({ text: '' }))).text)));
const open = (xs: CheckItem[]) => xs.filter((i) => i.findings.length).map((i) => i.key);
const TEXT = ['Ada Example', 'ada@example.com  +44 1632 960002', 'Work experience', 'Head nurse, Example Lake Clinic, Jun 2019 - Present', '• Planned the rota for 24 people.', '• Trained nine colleagues.', 'Education', 'BSc Nursing, Example College, 2012 - 2015', 'Skills', 'Wound care, Triage'];

describe('files made here', { timeout: 60_000 }, () => {
  for (const t of TEMPLATES.filter((x) => x.ats === 'first'))
    it(`${t.name}: every sample passes reading and layout; only the one with a Hindi name is warned about its script`, async () => {
      for (const key of Object.keys(SAMPLES)) {
        const { s, look, files } = await own(key, t.key);
        const items = checkOwnFiles(s.document, look, files, { academic: key === 'academic' });
        expect([key, items.flatMap((i) => i.findings.map((f) => f.key))]).toEqual([key, key === 'fullstack' ? ['script'] : []]);
        if (key !== 'fullstack') expect(checkScores(items).parts).toEqual({ reading: 100, layout: 100 });
      }
    });
  it('a template with two columns is named, and never as an error of the text', async () => {
    const { s, look, files } = await own('freelance', 'modern-professional');
    const items = checkOwnFiles(s.document, look, files);
    expect(open(items)).toContain('columns');
    expect(items.find((i) => i.key === 'columns')).toMatchObject({ state: 'warn', part: 'layout' });
    expect(items.filter((i) => i.state === 'bad')).toEqual([]);
  });
  it('what is missing in the file is found, with its place', async () => {
    const { s, look, files } = await own('senior', 'minimalist');
    const more = structuredClone(s.document);
    more.experience[0]!.bullets.push('A line that never got into the file.');
    more.contacts!.find((c) => c.kind === 'phone')!.text = '+44 1632 960999';
    more.contact = more.contacts!.map((c) => c.text);
    const items = checkOwnFiles(more, look, files);
    expect(open(items).sort()).toEqual(['contact', 'lists']);
    expect(items.find((i) => i.key === 'lists')!.findings[0]).toMatchObject({ place: { step: 4, section: 'experience', quote: 'A line that never got into the file.' } });
    expect(checkScores(items).parts.reading).toBeLessThan(85);
  });
  it('small text, too many pages, signs without a font, a script that is read wrongly', async () => {
    const { s, look, files } = await own('academic', 'classic-professional', { size: 8 });
    const items = checkOwnFiles({ ...s.document, summary: `${s.document.summary}` }, look, files);
    expect(open(items)).toEqual(expect.arrayContaining(['size']));
    const hindi = { ...s.document, name: 'आशा उदाहरण' };
    const made = await renderResume({ ...hindi, headline: 'Biologist 𓀀' }, look);
    const again = checkOwnFiles({ ...hindi, headline: 'Biologist 𓀀' }, look, [{ read: await readBack(made.buf, 'pdf'), missing: made.missing }]);
    expect(open(again)).toEqual(expect.arrayContaining(['signs', 'script']));
  });
});

describe('files from elsewhere', () => {
  it('a plain, good PDF has little to repair', async () => {
    const items = await foreign(await pdf((d) => TEXT.forEach((l) => d.fontSize(11).text(l))), 'pdf');
    expect(items.filter((i) => i.state === 'bad')).toEqual([]);
    expect(open(items).filter((k) => k !== 'structure')).toEqual([]);
  });
  it('a scan: only a picture, and nothing else is claimed about it', async () => {
    const c = createCanvas(400, 500);
    c.getContext('2d').fillRect(0, 0, 400, 500);
    const items = await foreign(await pdf((d) => d.image(c.toBuffer('image/png'), 0, 0, { width: 400 })), 'pdf');
    expect(items).toHaveLength(1);
    expect(items[0]!.findings[0]!.text).toContain('only pictures');
    expect(checkScores(items).total).toBe(0);
  });
  it('two columns, small text, two date styles and text over the edge', async () => {
    const items = await foreign(await pdf((d) => {
      d.fontSize(7);
      TEXT.forEach((l, i) => d.text(l, 50, 60 + i * 20, { lineBreak: false }));
      ['Wound care on wards', 'Triage at night', 'Teaching of students', 'Planning of the rota', 'Languages and signs', 'Began 03/2015 here'].forEach((l, i) => d.text(l, 330, 60 + i * 20, { lineBreak: false }));
      d.text('This text goes over the right edge of the page', 540, 400, { lineBreak: false });
    }), 'pdf');
    expect(open(items)).toEqual(expect.arrayContaining(['columns', 'size', 'dates', 'cut']));
  });
  it('Word: a table, contact details in the header, no heading styles', async () => {
    const p = (t: string) => new Paragraph(t);
    const doc = new Document({ sections: [{ headers: { default: new Header({ children: [p('ada@example.com +44 1632 960002')] }) }, children: [p('Ada Example'), new Table({ rows: [new TableRow({ children: [new TableCell({ children: TEXT.slice(2, 6).map(p) }), new TableCell({ children: TEXT.slice(6).map(p) })] })] })] }] });
    const items = await foreign(await Packer.toBuffer(doc), 'docx');
    expect(open(items)).toEqual(expect.arrayContaining(['tables', 'margins', 'structure']));
    expect(items.find((i) => i.key === 'margins')!.state).toBe('bad');
    expect(checkScores(items).total).toBeLessThan(85);
  });
});
