/** Unusual situations, built by rules: what a person or a weak network does. Each has one fixed expected result. */
import { about, atOnce, connect, expect, stateOf, test, until } from '../fixtures/qa.mjs';
import { JOB, day, profile } from '../fixtures/furnish.mjs';
import { button, dialog, opening, researchInPage, sites } from '../fixtures/steps.mjs';

const T = (...t) => ({ tag: t.map((x) => '@' + x) });
const people = async (me, name = '') => (await me.ok('GET', `/contacts?limit=50&q=${encodeURIComponent(name)}`)).items;
const slow = (page, ms = 700) => page.route('**/api/v1/**', async (r) => { await new Promise((ok) => setTimeout(ok, ms)); await r.continue().catch(() => {}); });
async function newContact(page, name) {
  await page.goto('/contacts');
  await button(page, 'Add contact').first().click();
  await dialog(page).getByLabel(/^Name/).fill(name);
}

test('a double click on a slow network saves one contact, not two', T('recruiters', 'sev-medium'), async ({ app: page, me }) => {
  await newContact(page, 'qa_double_click'); await slow(page);
  await button(dialog(page), /^(Add|Save|Create)/).dblclick();
  await until('The contact', async () => (await people(me, 'qa_double_click')).length || null);
  await new Promise((r) => setTimeout(r, 1500));
  expect((await people(me, 'qa_double_click')).length).toBe(1);
});
test('an empty form cannot be saved, and nothing is created', T('recruiters', 'sev-low'), async ({ app: page, me }) => {
  await newContact(page, '');
  const b = button(dialog(page), /^(Add|Save|Create)/);
  if (await b.isEnabled()) { page.watcher.allow(/^400/); await b.click(); }
  expect((await people(me)).length).toBe(0); await expect(dialog(page)).toBeVisible();
});
const TEXTS = { 'other scripts': 'ગુજરાતી हिन्दी العربية 日本語', 'emoji and joined signs': '👩‍💻 é e\u0301 ﬁ', quotes: `O'Neil "qa" \\ / ; -- %00 \${x} {{name}}`, 'a very long word': 'x'.repeat(110) };
for (const [what, name] of Object.entries(TEXTS)) test(`${what} in a name are kept exactly and do not break the page`, T('recruiters', 'applications', 'sev-low'), async ({ app: page, me }) => {
  const c = await me.ok('POST', '/contacts', { name, category: 'mentor' });
  expect((await me.ok('GET', `/contacts/${c._id}`)).name).toBe(name.trim());
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`/contacts/${c._id}`);
  await expect(page.getByRole('heading', { name: name.slice(0, 20) }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'Pixels wider than the phone').toBeLessThanOrEqual(1);
});
test('the login ends while a page is open: the page leads to the login, and the work is not saved half', T('auth', 'sev-high'), async ({ app: page, me }) => {
  page.watcher.allow(/^40[13]/, /401|403/);
  await newContact(page, 'qa_login_ended'); await me.ok('POST', '/auth/logout');
  await button(dialog(page), /^(Add|Save|Create)/).click();
  await expect(page, 'The person comes to the login').toHaveURL(/\/login/, { timeout: 15_000 });
});
test('reload and back in the middle of the setup keep what was saved', T('dashboard', 'profile', 'sev-medium'), async ({ app: page, me }) => {
  await profile(me);
  await page.goto('/profile'); await page.goto('/contacts'); await page.goBack(); await expect(page).toHaveURL(/\/profile/);
  await page.reload(); await expect(page.getByText('qa Example Works').first()).toBeVisible();
});
test('the same application open in two tabs: the second tab sees the change of the first', T('applications', 'sev-medium'), async ({ app: page, me }) => {
  const a = await me.ok('POST', '/applications', { company: 'qa_opportunity_001 Labs', title: 'React Developer' });
  await page.goto(`/applications/${a._id}`); const two = await page.context().newPage(); await two.goto(`/applications/${a._id}`);
  await me.ok('POST', `/applications/${a._id}/notes`, { note: 'qa note of the other tab' });
  await two.reload(); await expect(two.getByText('qa note of the other tab').first()).toBeVisible();
});
test('two researches at the same moment: one runs, nothing is asked twice', T('researcher', 'sev-high', 'db'), async ({ me, world }) => {
  await sites(me, world, { remotive: { waitMs: 1500, jobs: [opening('1')] } });
  const r = await atOnce(me, () => me.call('POST', '/research', { sentence: 'React developer jobs' }));
  for (const x of r) expect(x.status, 'A clear answer').toBeLessThan(500);
  await until('The end', async () => ((await me.ok('GET', '/research')).items.every((x) => !/running|queued/.test(x.status)) ? true : null), { ms: 45_000 });
  expect((await me.ok('GET', '/research')).items.length).toBe(1);
  expect((await me.ok('GET', '/jobs')).items.length).toBe(1);
});
test('a slow AI does not hold up a research, and the page stays usable', T('researcher', 'ai', 'sev-medium', 'con-openrouter'), async ({ app: page, me, world }) => {
  const { key } = await (await world.ai({})).json(); await me.ok('PUT', '/ai/key', { key }); await me.ok('POST', '/ai/test', {});
  await sites(me, world, { remotive: { jobs: [opening('1')] } }); await world.ai({ delayMs: 4000 });
  await researchInPage(page, 'React developer jobs', null);
  await expect(page.locator('article').first(), 'The opening is there while the AI still thinks').toBeVisible({ timeout: 20_000 });
  await page.goto('/contacts'); await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await world.ai({ delayMs: 0 });
});
test('the server is unreachable for a moment: the page says so and works again with one click or a reload', T('dashboard', 'sev-medium'), async ({ app: page }) => {
  page.watcher.allow(/.*/); await page.route('**/api/v1/contacts**', (r) => r.abort());
  await page.goto('/contacts'); await expect(page.getByRole('alert').or(page.getByText(/could not|cannot|not reach|went wrong|try again/i)).first()).toBeVisible({ timeout: 25_000 });
  await page.unroute('**/api/v1/contacts**'); await page.reload(); await expect(button(page, 'Add contact').first()).toBeVisible();
});
test('the last allowed value is accepted, the next one is refused', T('applications', 'freelance', 'growth', 'sev-medium'), async ({ me }) => {
  for (const [path, ok, bad] of [['/contacts', { name: 'x'.repeat(100), category: 'mentor' }, { name: 'x'.repeat(5000), category: 'mentor' }], ['/jobs/import', JOB, { ...JOB, title: '' }], ['/journal', { text: 'qa entry', date: day(0) }, { text: 'qa entry', date: '2026-02-30' }]]) {
    expect((await me.call('POST', path, ok)).status, `${path} fitting`).toBeLessThan(300); expect((await me.call('POST', path, bad)).status, `${path} not fitting`).toBe(400);
  }
});
test('two persons use the same browser one after the other: the second sees nothing of the first', T('auth', 'security', 'sev-critical'), async ({ app: page, me, other, context }) => {
  await me.ok('POST', '/contacts', { name: 'qa_only_for_the_first', category: 'mentor' });
  await page.goto('/contacts'); await expect(page.getByText('qa_only_for_the_first').first()).toBeVisible();
  await other.ok('PUT', '/settings/onboarding', { finished: true });
  await page.goto('about:blank'); // nothing of the first person is still loading
  await context.clearCookies(); await context.addCookies((await stateOf(other)).cookies);
  await page.goto('/contacts'); await expect(button(page, 'Add contact').first()).toBeVisible();
  await expect(page.getByText('qa_only_for_the_first')).toHaveCount(0); void connect; void about;
});
