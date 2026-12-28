// Browser end-to-end tests for finding work: Today, Discover, the job page, freelance leads and automation.
// Run: pnpm --filter @careeros/web test:e2e   (requires MongoDB on 127.0.0.1:27017 and `pnpm build`)
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, register, toastOf, useStack } from './harness.mjs';

const x = useStack('findwork', 2);
const { WEB, OWNER } = x;
let page;
const toast = (text) => toastOf(page, text);
const api = async (method, path, data, status = method === 'GET' || method === 'PUT' || method === 'PATCH' ? 200 : 201) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const job = (title, more = {}) => api('POST', '/jobs/import', { title, company: 'FIXTURE Labs', location: 'Remote', description: 'We need React, Node.js and MongoDB. Build REST APIs.', ...more });

describe('Finding work', () => {
  before(async () => {
    ({ page } = x);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: WEB });
    await register(page, WEB, OWNER, true);
    for (const title of ['React.js', 'Node.js', 'MongoDB']) await api('POST', '/profile/items', { type: 'skill', title });
    await api('PUT', '/settings/notifications', { inApp: true, browser: false, highMatchThreshold: 20, types: {} });
  });

  test('Today: an empty workspace shows no invented numbers and says what to do first', async () => {
    await page.goto(`${WEB}/dashboard`);
    await page.getByRole('heading', { name: 'At a glance' }).waitFor();
    assert.equal(await page.getByText(/\d+ checked/).count(), 0);
    assert.equal(await page.getByText(/^\d+%$/).count(), 0);
  });

  test('Today: new matches by lane, and a follow-up that can be ticked off once', async () => {
    const remote = await job('React developer, remote', { location: 'Remote, worldwide' });
    await job('React developer, Ahmedabad', { location: 'Ahmedabad, Gujarat, India' });
    const a = await api('POST', '/applications', { jobId: remote.id, title: 'React developer, remote', company: 'FIXTURE Labs' });
    await api('POST', `/applications/${a._id}/status`, { status: 'applied', confirmSubmittedByUser: true });
    const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    await api('PATCH', `/applications/${a._id}`, { followUpAt: today });
    await page.goto(`${WEB}/dashboard`);
    await page.getByRole('heading', { name: /^\d+ new match(es)? / }).waitFor();
    await page.getByRole('region', { name: 'Remote' }).getByRole('link', { name: 'React developer, remote', exact: true }).waitFor();
    await page.getByRole('checkbox', { name: /^Done: Follow up: React developer, remote/ }).click();
    await page.getByRole('checkbox', { name: /^Done: Follow up/ }).waitFor({ state: 'detached' });
    const kept = await api('GET', `/applications/${a._id}`);
    assert.equal((kept.application ?? kept).followUpAt ?? null, null);
  });

  test('Discover: lanes, filters in the address, a saved search, and hiding several at once', async () => {
    for (const n of [1, 2]) await job(`React contractor ${n}`, { kind: 'contract', location: 'Remote, worldwide' });
    await page.goto(`${WEB}/jobs?minScore=0`);
    await page.getByRole('link', { name: 'React developer, Ahmedabad', exact: true }).waitFor();
    await page.getByLabel('Search jobs').fill('contractor');
    await page.waitForURL(/q=contractor/);
    await page.getByRole('link', { name: 'React developer, Ahmedabad', exact: true }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Save this search' }).click();
    await page.getByLabel('Name').fill('Contractor work');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await toast('Search saved').waitFor();
    await page.getByLabel('Select all on this page').check();
    await page.getByRole('region', { name: 'Chosen jobs' }).getByRole('button', { name: 'Hide' }).click();
    await toast('2 hidden').waitFor();
    await page.goto(`${WEB}/jobs?minScore=0`);
    await page.getByRole('group', { name: 'Saved searches' }).getByRole('button', { name: /^Contractor work/ }).click();
    await page.waitForURL(/q=contractor/);
    await page.getByText('No listing fits these filters').waitFor();
  });

  test('Discover: a low score is never a silent zero, and an unwanted opening can be deleted for good', async () => {
    const low = await job('Mainframe programmer', { description: 'You need COBOL, JCL, DB2 and Assembler. Payroll batch programs on z/OS.' });
    await page.goto(`${WEB}/jobs?q=mainframe&minScore=60`);
    await page.getByText('One opening is below 60%').waitFor();
    await page.getByText('Only a match from 60% is shown and counted here.').waitFor();
    await page.getByRole('button', { name: 'Show every score' }).click();
    await page.getByRole('link', { name: 'Mainframe programmer', exact: true }).waitFor();
    // Beside others that fit, it is a line above the list.
    await page.goto(`${WEB}/jobs?minScore=40`);
    await page.getByText(/below 40% and not counted above/).waitFor();
    await page.goto(`${WEB}/job/${low.id}`);
    await page.getByRole('button', { name: 'Not interested' }).click();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Delete it for good' }).click();
    await toast('Deleted').waitFor();
    await page.waitForURL(/\/jobs$/);
    await api('GET', `/jobs/${low.id}`, undefined, 404);
  });

  test('a page follows its address: another ?tab= on an open page shows that tab, and a tab writes the address', async () => {
    const tab = (name) => page.getByRole('tab', { name, exact: true }).or(page.getByRole('button', { name, exact: true })).first();
    const chosen = async (name) => { for (let i = 0; i < 40; i++) { if (await tab(name).evaluate((e) => e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-current') !== null)) return; await page.waitForTimeout(100); } assert.fail(`${name} is not chosen`); };
    for (const [path, start, next, other, key] of [['/analytics', 'Overview', 'jobs', 'Jobs', 'jobs'], ['/reports', 'Month or week', 'daily', 'Last 24 hours', 'daily'], ['/integrations', 'Built-in sources', 'custom', 'Your sources', 'custom']]) {
      await page.goto(`${WEB}${path}`);
      await chosen(start);
      await page.evaluate((u) => history.pushState(null, '', u), `${path}?tab=${next}`);
      await chosen(other);
      await tab(start).click();
      await page.waitForURL((u) => u.pathname === path && !u.search);
      await tab(other).click();
      await page.waitForURL((u) => u.searchParams.get('tab') === key);
      await chosen(other);
    }
  });

  test('Discover: drafts for several jobs are written and reported, and nothing is sent', async () => {
    await page.goto(`${WEB}/jobs?minScore=0`);
    await page.getByLabel('Select React developer, Ahmedabad').check();
    await page.getByRole('button', { name: 'Draft applications' }).click();
    await page.getByText(/^Nothing was sent\./).waitFor();
    const drafts = await api('GET', '/outreach');
    assert.ok(drafts.length >= 1);
    assert.ok(drafts.every((m) => m.status === 'draft' && !m.sentAt));
  });

  test('job page: what the post asks for against the records, and the keyword match of the resume to send', async () => {
    const own = (type) => api('GET', '/profile').then((p) => (p.items ?? []).filter((i) => i.type === type).map((i) => i._id));
    await api('POST', '/profile/items', { type: 'project', title: 'FIXTURE shop', bullets: ['Built the REST APIs with Node.js.'], skills: ['Node.js'] });
    await api('POST', '/resumes/versions', { name: 'FIXTURE resume', summary: 'I build with React.', skills: ['React.js'], experienceIds: [], projectIds: await own('project'), educationIds: [] });
    const r = await job('Full-stack engineer', { description: 'Requirements: React, Node.js, MongoDB and Kubernetes. 3+ years of experience.' });
    await page.goto(`${WEB}/job/${r.id}`);
    await page.getByRole('heading', { name: 'Requirements and your profile' }).waitFor();
    await page.getByText('Kubernetes', { exact: true }).first().waitFor();
    const card = page.locator('section, div', { has: page.getByRole('heading', { name: 'Resume to send' }) }).last();
    await card.getByText('FIXTURE resume').waitFor();
    assert.match(await card.textContent(), /keyword match/i);
    assert.equal(await page.getByText(/ATS score|chance of (getting )?hired|hiring probability/i).count(), 0);
  });

  test('freelance leads: a pasted post, a reply that only counts as sent when confirmed, and the pipeline follows', async () => {
    await page.goto(`${WEB}/jobs/freelance?paste=1`);
    await page.getByLabel('Post text').fill('Looking for a freelance React and Node.js developer to build a booking page. Budget ₹60,000 fixed, 3-4 weeks. Send me a message.');
    await page.getByRole('button', { name: 'Extract details' }).click();
    await page.getByLabel('Role').fill('FIXTURE booking page');
    await page.getByRole('button', { name: 'Save opportunity' }).click();
    const lead = page.getByRole('article', { name: 'FIXTURE booking page' });
    await lead.getByText('3-4 weeks', { exact: true }).waitFor();
    await lead.getByText('₹60,000 fixed', { exact: true }).waitFor();
    await lead.getByRole('button', { name: 'Draft DM' }).click();
    const reply = page.getByRole('complementary', { name: 'Reply' });
    const text = reply.getByLabel('Direct message');
    await text.waitFor();
    assert.doesNotMatch(await text.inputValue(), /\{|undefined|null/);
    await reply.getByRole('button', { name: 'Add to freelance pipeline' }).click();
    await toast('Added to your freelance pipeline').waitFor();
    const status = async () => (await api('GET', '/freelance')).items[0]?.status;
    const start = await status();
    assert.ok(start && start !== 'contacted');
    await reply.getByRole('button', { name: /^Copy the message$|^Copy & open post$/ }).click();
    await reply.getByText(/confirm only after you really sent it/).waitFor();
    assert.equal(await status(), start, 'copying is not sending');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await text.inputValue());
    await reply.getByRole('button', { name: 'Yes, I sent it' }).click();
    await toast('Recorded as sent by you').waitFor();
    assert.equal(await status(), 'contacted');
    await page.getByRole('tab', { name: /^Contacted/ }).or(page.getByRole('button', { name: /^Contacted/ })).first().click();
    await lead.waitFor();
  });

  test('automation: the schedule, the places and the rules are saved, and the scan can be paused', async () => {
    const scan = () => api('GET', '/automation/scan');
    await page.goto(`${WEB}/automation`);
    const time = page.getByLabel('Time of the full scan');
    await time.fill('07:15');
    await time.press('Enter');
    const until = async (check, what) => { for (let i = 0; i < 40; i++) { if (check(await scan())) return; await page.waitForTimeout(100); } assert.fail(`not saved: ${what}`); };
    await until((s) => s.schedule.time === '07:15', 'time');
    await page.getByRole('button', { name: 'No scans on Sunday' }).or(page.getByRole('button', { name: 'No scans on Sun', exact: true })).first().click();
    await until((s) => s.schedule.daysOff.length === 1, 'day off');
    await page.getByRole('button', { name: 'Add a word' }).click();
    await page.getByRole('textbox', { name: 'Add a word' }).fill('night shift');
    await page.keyboard.press('Enter');
    await until((s) => JSON.stringify(s).includes('night shift'), 'word');
    await page.getByRole('button', { name: 'Pause scans' }).click();
    await page.getByRole('button', { name: 'Resume scans' }).waitFor();
    await until((s) => s.paused && !s.nextRunAt, 'pause');
    await page.getByRole('button', { name: 'Resume scans' }).click();
    await until((s) => !s.paused && s.nextRunAt, 'resume');
    // The email with news needs Gmail: it cannot be switched on without it.
    assert.equal(await page.getByLabel('Time of the daily email').isDisabled(), true);
  });

  test('phone: none of the five pages is wider than the screen', async () => {
    const { items } = await api('GET', '/jobs?limit=5');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/dashboard', '/jobs?minScore=0', `/job/${items[0]._id}`, '/jobs/freelance', '/automation']) {
      await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      // On failure, name what sticks out.
      const wide = await page.evaluate(() => (document.documentElement.scrollWidth <= 390 ? [] : [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > 390 && !e.closest('.overflow-x-auto')).slice(0, 5).map((e) => `${e.tagName} ${String(e.className).slice(0, 70)} “${(e.textContent ?? '').slice(0, 40)}”`)));
      assert.deepEqual(wide, [], path);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
