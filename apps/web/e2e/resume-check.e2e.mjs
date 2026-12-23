// Browser end-to-end tests for the check of a resume: result, places, repairs, reasons, jobs, foreign files, phone.
// All people, companies and texts are FIXTURES. No AI model runs here.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { call, register, useStack } from './harness.mjs';

const x = useStack('resume-check', 13);
const { WEB, OWNER } = x;
let page;
let id;
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const saved = () => page.getByRole('status').filter({ hasText: 'All changes saved' }).waitFor();
const shots = async (p, name) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, `check-${name}.png`), fullPage: true }); };
const total = async () => Number((await page.getByRole('region', { name: 'Result' }).textContent()).match(/^(\d+)/)[1]);
const part = (name) => page.getByRole('region', { name, exact: true });
const again = async () => { const r = page.waitForResponse((q) => q.url().endsWith('/check') && q.request().method() === 'POST'); await button('Check again').click(); assert.equal((await r).status(), 201); await button('Check again').isEnabled(); };
const openGroup = async (label) => { const d = page.locator('details').filter({ hasText: label }).first(); if ((await d.getAttribute('open')) === null) await d.locator('summary').click(); return d; };

describe('Resume check', () => {
  before(async () => {
    ({ page } = x);
    await register(page, WEB, OWNER, true);
    await api('PUT', '/profile', { fullName: 'FIXTURE Mira Example', headline: 'Nurse', email: 'mira@example.com', phone: '+49 30 0000000', location: 'Berlin, Germany', summary: 'Nurse with eight years in intensive care who trains new colleagues and plans the rota of one ward.' });
    await api('POST', '/profile/items', { type: 'experience', title: 'Head nurse', organization: 'FIXTURE Lake Clinic', startDate: '2019-06', current: true, bullets: ['Planned the rota for 24 people and cut overtime.', 'Teached new colleagues to work safely.'] });
    for (const title of ['Triage', 'Wound care', 'Excel']) await api('POST', '/profile/items', { type: 'skill', title });
    id = (await api('POST', '/resumes', { name: 'Head of nursing' }))._id;
    await api('PATCH', `/resumes/${id}`, { skills: ['Triage'] });
  });

  test('the card leads to the check; four parts, a total with its honest note, and the way to a place', async () => {
    await page.goto(`${WEB}/resume-studio`);
    await page.getByRole('listitem', { name: 'Head of nursing' }).getByRole('link', { name: 'Not checked yet' }).click();
    await page.getByText('Nothing leaves this computer.').waitFor();
    await button('Check this resume').click();
    await page.getByRole('region', { name: 'Result' }).waitFor({ timeout: 20000 });
    await page.getByText('the number is no chance of being hired').waitFor();
    for (const p of ['Reading the file', 'Layout', 'Content']) await part(p).waitFor();
    assert.equal(await part('Fit for the job').count(), 0);
    const g = await openGroup('Spelling and grammar');
    await shots(page, 'panel');
    await g.getByRole('button', { name: 'Go to the place' }).click();
    await page.getByRole('heading', { name: /Step 4 of 10/ }).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-line')?.endsWith(':1'));
  });

  test('a word is put right at once, and checking again shows it', async () => {
    const before = await total();
    const g = await openGroup('Spelling and grammar');
    await g.getByRole('button', { name: 'Write “Taught”' }).click();
    await page.getByText('You changed the resume after this check.').waitFor();
    await saved();
    assert.equal(await page.getByLabel('Line 2 of Head nurse').inputValue(), 'Taught new colleagues to work safely.');
    await again();
    await page.getByText(/It was \d+ before/).waitFor();
    assert.ok((await total()) > before);
    assert.equal(await page.getByText('“Teached”').count(), 0);
  });

  test('leaving a point needs a reason; it stays visible and can be looked at again', async () => {
    const g = await openGroup('Important sections are there');
    await g.getByRole('button', { name: /^Leave it: There is no education/ }).click();
    assert.equal(await button('Leave it', dialog()).isDisabled(), true);
    await dialog().getByLabel(/^Your reason/).fill('It is in another document');
    await button('Leave it', dialog()).click();
    await page.getByText('Left on purpose: It is in another document').waitFor({ state: 'attached' });
    await page.getByText(/1 point left on purpose/).waitFor();
    await openGroup('Important sections are there');
    await page.getByRole('button', { name: /^Look at it again/ }).click();
    await page.getByText('Left on purpose: It is in another document').waitFor({ state: 'detached' });
  });

  test('a pasted job: what you have can be shown, a gap cannot be added', async () => {
    await button('Paste a job').click();
    await dialog().getByLabel('Job title').fill('Head nurse');
    await dialog().getByLabel(/^Company/).fill('FIXTURE Hill Hospital');
    await dialog().getByLabel(/^Description/).fill('Requirements:\n- Excel and SAP\n- 3+ years of experience\nResponsibilities:\n- Plan the rota of the ward and cut overtime');
    await button('Compare', dialog()).click();
    await part('Fit for the job').waitFor({ timeout: 20000 });
    await page.getByText('You have it, not shown').first().waitFor();
    const g = await openGroup('Required skills');
    assert.equal(await g.getByRole('button', { name: /^Show “/ }).count(), 1);
    await shots(page, 'job');
    await g.getByRole('button', { name: 'Show “Microsoft Excel”' }).click();
    await saved();
    const c = (await api('GET', `/resumes/versions/${id}/preview`)).version.content;
    assert.deepEqual(c.skills, ['Triage', 'Microsoft Excel']);
  });

  test('a file from elsewhere is checked on the start page and not stored', async () => {
    const PDFDocument = createRequire(join(import.meta.dirname, '../../../packages/document-engine/package.json'))('pdfkit');
    const pdf = await new Promise((ok) => { const d = new PDFDocument(); const b = []; d.on('data', (y) => b.push(y)); d.on('end', () => ok(Buffer.concat(b))); d.fontSize(6); for (const l of ['FIXTURE Mira Example', 'Things I did', 'Nurse for years']) d.text(l.padEnd(40, '.')); d.end(); });
    await page.goto(`${WEB}/resume-studio?tab=check`);
    await page.getByText('Choose what to check').waitFor();
    await page.getByLabel('File to check').setInputFiles({ name: 'old.pdf', mimeType: 'application/pdf', buffer: pdf });
    await page.getByRole('heading', { level: 2, name: 'old.pdf' }).waitFor({ timeout: 20000 });
    await page.getByText('No email address was found.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Go to the place' }).count(), 0);
    await shots(page, 'file');
    assert.equal((await api('GET', '/resumes?kind=upload')).filter?.((r) => r.kind === 'upload').length ?? 0, 0);
    await page.getByRole('button', { name: /^Head of nursing/ }).first().click();
    await page.getByRole('link', { name: /Open it beside the resume/ }).waitFor();
  });

  test('phone: the tab and the panel fit, and every control has a name', async () => {
    const phone = await x.browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
    const p = await phone.newPage();
    for (const path of ['/resume-studio?tab=check', `/resume-studio/${id}?panel=check`]) {
      await p.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      if (path.includes('tab')) { await p.getByRole('button', { name: /^Head of nursing/ }).first().click(); await p.getByRole('region', { name: 'Result' }).waitFor(); }
      await p.evaluate(() => { for (const d of document.querySelectorAll('main details')) d.open = true; });
      assert.ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, path);
      assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('button,a[href],input,select,textarea')].filter((e) => e.offsetParent && !(e.getAttribute('aria-label') || e.textContent || e.title || [...(e.labels ?? [])].map((l) => l.textContent).join('')).trim()).map((e) => e.outerHTML.slice(0, 120))), []);
      await shots(p, `phone-${path.includes('tab') ? 'tab' : 'panel'}`);
    }
    await phone.close();
  });
});
