/** One test for every bug that was found and repaired. They run in every kind of run except --quick and --module. */
import { atOnce, expect, test } from '../fixtures/qa.mjs';
import { JOB, day, profile, project, sent } from '../fixtures/furnish.mjs';

test('a change on the page of a job does not show “could not be refreshed”', { tag: ['@sources', '@matching', '@sev-low'] }, async ({ app: page, me }) => {
  const j = await me.ok('POST', '/jobs/import', JOB);
  await page.goto(`/jobs/${j._id ?? j.id}`); await expect(page.getByRole('heading', { name: JOB.title }).first()).toBeVisible();
  await me.ok('POST', `/applications/from-job/${j._id ?? j.id}`, {}); await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('button', { name: /save|shortlist/i }).first().click(); await page.waitForTimeout(1500);
  await expect(page.getByText(/could not be refreshed/i)).toHaveCount(0);
});
test('a link inside a sentence on the analytics page can be recognised without its colour', { tag: ['@growth', '@sev-low'] }, async ({ app: page }) => {
  await page.goto('/analytics'); await page.getByRole('heading', { level: 1 }).first().waitFor();
  const plain = await page.locator('main p a').evaluateAll((l) => l.filter((a) => !getComputedStyle(a).textDecorationLine.includes('underline')).map((a) => a.textContent));
  expect(plain).toEqual([]);
});
test('several clicks at the same moment track a job once', { tag: ['@applications', '@sev-medium'] }, async ({ me }) => {
  const j = await me.ok('POST', '/jobs/import', JOB); const id = j._id ?? j.id;
  await atOnce(me, () => me.call('POST', `/applications/from-job/${id}`, {}));
  expect((await me.ok('GET', '/applications')).items.length).toBe(1);
});
test('several payments at the same moment never go over the open amount of an invoice', { tag: ['@freelance', '@sev-medium'] }, async ({ me }) => {
  const i = await sent(me, await project(me));
  const r = await atOnce(me, () => me.call('POST', `/freelance/invoices/${i._id}/payments`, { amount: 100, date: day() }));
  expect(r.filter((x) => x.status < 300).length, 'Payments that were taken').toBe(1);
});
test('a request that is too large is refused in plain words', { tag: ['@dashboard', '@sev-low'] }, async ({ me }) => {
  expect((await me.call('POST', '/contacts', { name: 'x'.repeat(2 << 20) })).status).toBe(413);
});
test('a day that does not exist is refused', { tag: ['@growth', '@freelance', '@sev-medium', '@db'] }, async ({ me }) => {
  for (const [path, body] of /** @type {[string, any][]} */ ([['/journal', { text: 'qa entry' }], ['/journal/meetings', { title: 'qa meeting' }]])) for (const date of ['2026-02-30', '2026-13-45']) expect((await me.call('POST', path, { ...body, date })).status, `${path} ${date}`).toBe(400);
  expect((await me.call('POST', '/freelance/projects', { title: 'qa', clientName: 'qa_client_001', currency: 'USD', price: 1, deadline: '2026-02-30' })).status).toBe(400);
});
test('the fields of a message on the page of a contact have names', { tag: ['@recruiters', '@sev-low'] }, async ({ app: page, me }) => {
  const r = await me.ok('POST', '/recruiters', { name: 'qa_recruiter_009', email: 'qa_recruiter_009@example.com' }); const id = r._id ?? r.id;
  await me.ok('POST', '/messages/drafts', { type: 'recruiter_email', subject: 'qa', body: 'Hello, this is a qa text.', recruiterId: id });
  await page.goto(`/recruiters/${id}`);
  await expect(page.getByLabel('Text of the message')).toHaveValue(/qa text/); await expect(page.getByLabel('Subject', { exact: true })).toHaveValue('qa');
});
test('every control on the list of resumes is read aloud with the word that is on it', { tag: ['@resume', '@sev-low'] }, async ({ app: page, me }) => {
  await profile(me); await me.ok('POST', '/resumes/versions/from-profile', {}); const second = await me.ok('POST', '/resumes/versions/from-profile', { name: 'qa_resume_002' }); expect(second.id ?? second._id).toBeTruthy();
  await page.goto('/resume-studio'); await expect(page.getByRole('button', { name: /^Delete / }).first()).toBeVisible();
  const other = await page.locator('main [aria-label]:is(a, button)').evaluateAll((l) => l.filter((e) => e.textContent.trim() && !e.getAttribute('aria-label').toLowerCase().includes(e.textContent.trim().toLowerCase())).map((e) => `${e.textContent} / ${e.getAttribute('aria-label')}`));
  expect(other).toEqual([]);
});

test('the switch for desktop alerts does not jump back while the new state is loaded', { tag: ['@scheduler', '@sev-low'] }, async ({ app: page, context }) => {
  await context.grantPermissions(['notifications']);
  await page.goto('/automation');
  const box = page.getByLabel('Show a desktop alert for strong matches'); await expect(box).toBeEnabled();
  await page.route('**/api/v1/settings', async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue(); });
  await box.evaluate((e) => { /** @type {any} */ (window).qaSeen = []; setInterval(() => { /** @type {any} */ (window).qaSeen.push(/** @type {HTMLInputElement} */ (e).checked); }, 20); });
  await box.check(); await expect(box).toBeEnabled();
  const seen = await page.evaluate(() => /** @type {any} */ (window).qaSeen);
  expect(seen.slice(seen.indexOf(true)), 'It stays on').not.toContain(false);
});
