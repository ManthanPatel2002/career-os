/** "ATS-first" is the result of this test: every template, every sample, PDF and Word, read back and compared. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareFile, readBack, renderResume, renderResumeDocx, resolveLook, TEMPLATES } from './index';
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
            if (key === 'academic') expect(f.pages).toBeGreaterThan(1);
          }
          if (t.ats === 'first') {
            expect({ kind, order: c.outOfOrder.map((p) => p.text) }).toEqual({ kind, order: [] });
            expect([kind, f.columns, f.tables, f.textBoxes, f.images]).toEqual([kind, 1, 0, 0, 0]);
          }
        }
      });
  });
