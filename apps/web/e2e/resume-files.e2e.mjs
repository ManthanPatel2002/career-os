// Browser end-to-end tests for downloads and letters: pictures, ZIP, the history, four tones, a sent letter that stays.
// All people, companies and texts are FIXTURES. No AI model runs here. The files are real.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, register, useStack } from './harness.mjs';

const x = useStack('resume-files', 15);
const { WEB, OWNER } = x;
let page;
let id;
let jobId;
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const shots = async (p, name) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, `files-${name}.png`), fullPage: true }); };
const axe = async (p) => {
  if (!process.env.AXE_PATH) return;
  await p.waitForTimeout(600); // a message that is still fading in
  await p.addScriptTag({ path: process.env.AXE_PATH });
  const bad = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`));
  assert.deepEqual(bad, []);
};
const got = async (click) => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), click()]);
  return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) };
};
const history = () => page.getByRole('list', { name: 'Downloads' }).getByRole('listitem');

describe('Downloads and letters', () => {
  before(async () => {
    ({ page } = x);
    await register(page, WEB, OWNER, true);
    await api('PUT', '/profile', { fullName: 'FIXTURE Mira Example', headline: 'Nurse', email: 'mira@example.com', phone: '+49 30 0000000', location: 'Berlin, Germany' });
    const bullets = Array.from({ length: 20 }, (_, i) => `Planned part ${i + 1} of the rota for the ward, wrote down who does what, and told every colleague about it in time.`);
    await api('POST', '/profile/items', { type: 'experience', title: 'Head nurse', organization: 'FIXTURE Lake Clinic', startDate: '2019-06', current: true, bullets });
    await api('POST', '/profile/items', { type: 'experience', title: 'Nurse', organization: 'FIXTURE River Clinic', startDate: '2012-06', endDate: '2019-05', bullets });
    await api('POST', '/profile/items', { type: 'skill', title: 'Excel' });
    id = (await api('POST', '/resumes', { name: 'Head of nursing' }))._id;
    const j = await api('POST', '/jobs/import', { title: 'Ward manager', company: 'FIXTURE Hill Hospital', location: 'Berlin', description: 'We need Excel and SQL skills.', url: 'https://jobs.example.com/ward' });
    jobId = j._id ?? j.job?._id ?? j.id;
  });

  test('PDF, one picture, all pages as ZIP; each download is in the history and can be fetched again', async () => {
    await page.goto(`${WEB}/resume-studio/${id}?panel=files`);
    await page.getByText('Nothing was downloaded yet.').waitFor();
    const pdf = await got(() => button('PDF').click());
    assert.match(pdf.name, /\.pdf$/);
    assert.equal(pdf.buf.subarray(0, 4).toString(), '%PDF');
    const zip = await got(() => button('PNG').click());
    assert.match(zip.name, /_png\.zip$/);
    assert.equal(zip.buf.subarray(0, 2).toString(), 'PK');
    await page.getByLabel('Which pages').selectOption('2');
    const jpg = await got(() => button('JPG').click());
    assert.match(jpg.name, /_page_2\.jpg$/);
    assert.equal(jpg.buf.subarray(0, 2).toString('hex'), 'ffd8');
    await history().nth(2).waitFor();
    assert.equal(await history().count(), 3);
    await page.getByText('Do not upload pictures to job portals').waitFor();
    const again = await got(() => button('Download again: PDF').click());
    assert.ok(again.buf.equals(pdf.buf));
    assert.equal(await history().count(), 3);
    await shots(page, 'downloads');
    await axe(page);
  });

  test('the same choices on the start page', async () => {
    await page.goto(`${WEB}/resume-studio`);
    await button(/^Download Head of nursing/).click();
    const all = await got(() => button('All three as ZIP', dialog()).click());
    assert.match(all.name, /\.zip$/);
    await dialog().getByText('ZIP: PDF, Word and text').waitFor();
    await page.keyboard.press('Escape');
    await page.getByText(/just now, ZIP|ago, ZIP|now, ZIP/).waitFor();
  });

  test('a letter: new for a job, another tone, edited, approved, kept with an application', async () => {
    await page.goto(`${WEB}/resume-studio?tab=docs`);
    await button('New letter').first().click();
    await dialog().getByRole('tab', { name: 'Formal' }).click();
    await dialog().getByLabel(/Goes with this resume/).selectOption({ label: 'Head of nursing' });
    await dialog().getByText(/Ward manager/).first().click();
    await page.waitForURL(/doc=/);
    const text = page.getByLabel('Text of the letter');
    await text.waitFor();
    assert.match(await text.inputValue(), /^Dear Sir or Madam,[\s\S]*Head nurse at FIXTURE Lake Clinic/);
    await page.getByRole('radio', { name: 'Personal' }).click();
    await button('Write in this tone').click();
    await page.waitForFunction(() => /caught my attention/.test(document.querySelector('textarea')?.value ?? ''));
    await button('1 earlier text').click();
    await dialog().getByText('Dear Sir or Madam,').waitFor();
    await page.keyboard.press('Escape');
    await text.fill(`${await text.inputValue()}\n\nP.S. I can start in May.`);
    await page.getByText('Not saved yet').waitFor();
    await button('Write in this tone').click();
    await dialog().getByText('would be lost').waitFor();
    await button('Go back', dialog()).click();
    await button('Approve').click();
    await page.getByText('Approved', { exact: true }).first().waitFor();
    const word = await got(() => button('Word').click());
    assert.match(word.name, /^Cover_Letter_.*\.docx$/);
    await history().first().waitFor();
    await shots(page, 'letter');
    await axe(page);
    const app = await api('POST', '/applications', { title: 'Ward manager', company: 'FIXTURE Hill Hospital', jobId });
    await page.reload();
    await page.getByLabel('Application', { exact: true }).selectOption(app._id);
    await page.getByRole('link', { name: 'Open the application' }).waitFor();
    assert.match(await text.inputValue(), /P\.S\. I can start in May\./);
    await page.getByText('Approved', { exact: true }).first().waitFor();
  });

  test('a letter that was sent stays; a copy can be changed', async () => {
    const list = await api('GET', '/applications');
    const app = (Array.isArray(list) ? list : list.items)[0];
await api('POST', `/applications/${app._id}/status`, { status: 'applied', confirmSubmittedByUser: true });
    await page.reload();
    await page.getByText('It stays as it was sent.').waitFor();
    assert.equal(await page.getByLabel('Text of the letter').getAttribute('readonly'), '');
    assert.equal(await button('Write in this tone').count(), 0);
    const before = page.url();
    await button('Make a copy to change it').click();
    await page.waitForURL((u) => u.href !== before);
    await button('Write in this tone').waitFor();
    assert.equal(await page.getByLabel('Text of the letter').getAttribute('readonly'), null);
  });

  test('on a phone', async () => {
    const ctx = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
    const p = await ctx.newPage();
    for (const [name, url, sign] of [['phone-files', `/resume-studio/${id}?panel=files`, 'Download history'], ['phone-letter', page.url().replace(WEB, ''), 'Write it again']]) {
      await p.goto(`${WEB}${url}`);
      await p.getByText(sign).first().waitFor();
      await shots(p, name);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} is not wider than the phone`);
      await axe(p);
    }
    await ctx.close();
  });
});
