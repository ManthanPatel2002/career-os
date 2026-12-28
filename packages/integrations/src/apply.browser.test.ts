/**
 * Runs the assisted-fill bookmarklet in a real Chromium against local FIXTURE pages served under
 * an ATS hostname and under linkedin.com (page.route: no network access).
 */
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { buildFillBookmarklet } from './apply';

const req = createRequire(__filename);
let chromium: any = null;
try {
  chromium = req(process.env.E2E_PLAYWRIGHT ?? 'playwright').chromium;
} catch {
  chromium = null;
}

const FORM = `<!doctype html><html><body><form id="f" action="/submitted">
<label for="first_name">First Name *</label><input id="first_name" name="first_name" required>
<label for="email">Email</label><input id="email" name="email">
<label for="q1">LinkedIn Profile</label><input id="q1" name="question_111">
<label for="visa">Will you require visa sponsorship?</label><select id="visa" name="question_222" required><option value=""></option><option value="1">Yes</option><option value="0">No</option></select>
<label for="cv">Resume</label><input id="cv" type="file" name="resume">
<label for="why">Why us?</label><textarea id="why" name="question_333" required></textarea>
<button type="submit">Submit application</button></form>
<script>window.__submitted=false;document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();window.__submitted=true})</script></body></html>`;

const run = (b: string) => decodeURIComponent(b.slice('javascript:'.length));

describe.skipIf(!chromium)('assisted fill bookmarklet (real browser)', () => {
  it('fills by name and label on an ATS page, skips sensitive and file fields, never submits', async () => {
    const browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER || undefined });
    try {
      const page = await browser.newPage();
      await page.route('https://boards.greenhouse.io/**', (r: any) => r.fulfill({ contentType: 'text/html', body: FORM }));
      await page.goto('https://boards.greenhouse.io/fixture/jobs/1');
      const b = buildFillBookmarklet([
        { name: 'first_name', label: 'First Name', value: 'Asha' },
        { name: 'nope', label: 'Email', value: 'asha@example.com' },
        { name: 'question_111', label: 'LinkedIn Profile', value: 'https://linkedin.com/in/fixture' },
        { name: 'question_222', label: 'Will you require visa sponsorship?', value: '' },
      ]);
      await page.evaluate(run(b));
      expect(await page.inputValue('#first_name')).toBe('Asha');
      expect(await page.inputValue('#email')).toBe('asha@example.com');
      expect(await page.inputValue('#q1')).toBe('https://linkedin.com/in/fixture');
      expect(await page.inputValue('#visa')).toBe('');
      expect(await page.inputValue('#cv')).toBe('');
      expect(await page.evaluate('window.__submitted')).toBe(false);
      const panel = await page.locator('text=CareerOS filled 3 field(s)').count();
      expect(panel).toBe(1);
      expect(await page.locator('text=/Still required: .*visa sponsorship/i').count()).toBe(1);
    } finally {
      await browser.close();
    }
  }, 60000);

  it('refuses to run on LinkedIn and fills nothing', async () => {
    const browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER || undefined });
    try {
      const page = await browser.newPage();
      await page.route('https://www.linkedin.com/**', (r: any) => r.fulfill({ contentType: 'text/html', body: FORM }));
      await page.goto('https://www.linkedin.com/jobs/view/1');
      let alerted = '';
      page.on('dialog', async (d: any) => {
        alerted = d.message();
        await d.dismiss();
      });
      await page.evaluate(run(buildFillBookmarklet([{ name: 'first_name', label: 'First Name', value: 'Asha' }])));
      expect(alerted).toMatch(/only runs on company application forms/);
      expect(await page.inputValue('#first_name')).toBe('');
    } finally {
      await browser.close();
    }
  }, 60000);
});
