/** "ATS-first" is the result of this test: every template, every sample, PDF and Word, read back and compared. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ATS_TEST, cleanPicture, compareFile, pageImage, piecesOf, readBack, renderResume, renderResumeDocx, resolveLook, squash, TEMPLATES } from './index';
import { SAMPLES } from './samples.fixture';

const OUT = process.env.KEEP_FILES;
if (OUT) mkdirSync(OUT, { recursive: true });
for (const t of TEMPLATES)
  describe(`${t.name} (${t.ats})`, () => {
    for (const [key, s] of Object.entries(SAMPLES))
      it(`${key}: PDF and Word hold everything in the right order`, async () => {
        const look = resolveLook(t.key, s.content.design, s.content.country, s.content.language);
        const pdf = await renderResume(s.document, look);
        const docx = await renderResumeDocx(s.document, look);
        if (OUT) (writeFileSync(`${OUT}/${t.key}-${key}.pdf`, pdf.buf), writeFileSync(`${OUT}/${t.key}-${key}.docx`, docx));
        expect(pdf.missing).toEqual([]);
        for (const [kind, buf] of [['pdf', pdf.buf], ['docx', docx]] as const) {
          const f = await readBack(buf, kind);
          // In Word a narrow column on the left stands before the wide one; order counts for the ATS-first group.
          const c = compareFile(s.document, f, look.order, look.side);
          expect({ kind, missing: c.missing.map((p) => p.text), links: c.missingLinks }).toEqual({ kind, missing: [], links: [] });
          expect([kind, f.overlaps, f.cutOff]).toEqual([kind, [], []]);
          expect(f.structured).toBe(true);
          expect(f.language).toBe(s.document.meta?.language);
          expect(f.smallest).toBeGreaterThanOrEqual(8.5);
          if (kind === 'pdf') {
            expect(f.missingFonts).toEqual([]);
            expect(f.pages).toBe(pdf.pages);
            // No page begins with the last line of an entry from the page before.
            for (let n = 2; n <= pdf.pages; n++) expect(f.lines.find((l) => l.page === n)!.text).not.toMatch(/^(Link|Code|Demo|Role|Team size|Technologies):/);
            if (key === 'academic') expect(f.pages).toBeGreaterThan(1);
          }
          if (t.ats === 'first') {
            expect({ kind, order: c.outOfOrder.map((p) => p.text) }).toEqual({ kind, order: [] });
            expect([kind, f.columns, f.tables, f.textBoxes, f.images]).toEqual([kind, 1, 0, 0, 0]);
          }
        }
      });
  });

describe('where a page ends', { timeout: 60_000 }, () => {
  for (const key of ['executive', 'entry-level', 'classic-professional'])
    it(`${key}: a heading never stands alone at the foot of a page, however long the text before it is`, async () => {
      const alone: string[] = [];
      for (const s of [SAMPLES.fullstack!, SAMPLES.academic!])
        for (let n = 0; n < 12; n++) {
          const doc = { ...s.document, summary: Array.from({ length: n + 1 }, () => 'One more line.').join('\n') };
          const titles = piecesOf(doc).filter((x) => x.what === 'heading').map((x) => squash(x.text).toLowerCase());
          const f = await readBack((await renderResume(doc, resolveLook(key))).buf, 'pdf');
          for (let page = 1; page < f.pages!; page++) {
            const last = f.lines.filter((l) => l.page === page).at(-1)!.text;
            if (titles.includes(squash(last).toLowerCase())) alone.push(`${n}: ${last}`);
          }
        }
      expect(alone).toEqual([]);
    });
});

describe('pages as pictures and photos', () => {
  const { document } = SAMPLES.freelance!;
  const photo = () => {
    const c = createCanvas(300, 500);
    const x = c.getContext('2d');
    x.fillStyle = '#336699';
    x.fillRect(0, 0, 300, 500);
    return c.toBuffer('image/png');
  };
  it('the test covers what the label says', () => expect(Object.keys(SAMPLES)).toHaveLength(ATS_TEST.samples));
  it('makes a square JPEG without hidden data', async () => {
    const out = await cleanPicture(photo(), 200, true);
    const img = await loadImage(out);
    expect([img.width, img.height]).toEqual([200, 200]);
    expect(out.includes(Buffer.from('Exif'))).toBe(false);
  });
  it('a photo stands only in templates that have a place for it, with a description', async () => {
    const jpg = await cleanPicture(photo(), 200, true);
    for (const t of TEMPLATES) {
      const look = resolveLook(t.key);
      const pdf = await readBack((await renderResume(document, look, { photo: jpg })).buf, 'pdf');
      const docx = await readBack(await renderResumeDocx(document, look, { photo: jpg }), 'docx');
      expect([t.key, pdf.images, docx.images]).toEqual([t.key, t.photo ? 1 : 0, t.photo ? 1 : 0]);
      expect([t.key, pdf.overlaps, pdf.cutOff]).toEqual([t.key, [], []]);
    }
  });
  it('draws a page with its letters', async () => {
    const { buf } = await renderResume(document);
    for (const format of ['png', 'jpg'] as const) {
      const { buf: pic } = await pageImage(buf, 1, { format, width: 620 });
      const img = await loadImage(pic);
      expect(img.width).toBe(620);
      const c = createCanvas(img.width, img.height);
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, img.width, img.height).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i]! < 110 && d[i + 3]! > 200) dark++;
      expect(dark).toBeGreaterThan(2000);
    }
  });
  it('settings of the resume win over the template, a colour that cannot be read does not', () => {
    expect(resolveLook('classic-professional', { font: 'arimo', size: 12, accent: '#ffff00', pageSize: null }, 'United States')).toMatchObject({ font: 'arimo', size: 12, accent: '#1f3a5f', pageSize: 'LETTER' });
    expect(resolveLook('classic-professional', { photo: true })).toMatchObject({ photo: false });
    expect(resolveLook('no-such-template').template).toBe('modern-single-column');
  });
});
