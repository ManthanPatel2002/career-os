// Browser end-to-end tests for the first-time setup, the profile, portfolio and GitHub, accounts and safety rules,
// alerts, and insights. Google and GitHub are FAKES (fake-google.cjs) and every other address outside answers
// “nothing here”; all people, jobs and repositories are FIXTURES. No request leaves this machine.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ObjectId, call, toastOf, useStack } from './harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'careeros-setup-'));
const x = useStack('setup', 4, { env: { NODE_OPTIONS: `--require ${join(import.meta.dirname, 'fake-google.cjs')}`, FAKE_GOOGLE_DIR: dir, FAKE_CLOSED: '1', GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture' } });
const { WEB } = x;
let page;
const toast = (text) => toastOf(page, text);
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const step = (n) => page.locator('ol[aria-label="Setup steps"] button[aria-current="step"]', { hasText: String(n) }).waitFor();
const account = (id) => page.getByTestId(`account-${id}`);

describe('Setup, profile, portfolio, accounts, alerts and insights', () => {
  before(async () => {
    ({ page } = x);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write', 'notifications'], { origin: WEB });
    await page.context().route('https://accounts.google.com/**', (r) => {
      const u = new URL(r.request().url());
      return r.fulfill({ status: 302, headers: { location: `${WEB}/api/v1/email/gmail/callback?code=send&state=${u.searchParams.get('state')}` } });
    });
    await page.context().route('https://www.linkedin.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>FIXTURE LinkedIn</title>' }));
    // A resume as a person would have it: a PDF.
    const p = await page.context().newPage();
    await p.setContent(`<h1>Asha FIXTURE</h1><p>Backend Developer</p><p>asha@resume.example | +00 111 222</p>
      <h2>Summary</h2><p>Backend developer who builds APIs.</p>
      <h2>Experience</h2><p><b>Backend Developer</b>, FIXTURE Works</p><p>Jan 2022 - Present</p><ul><li>Built REST APIs with Node.js.</li></ul>
      <h2>Skills</h2><p>Node.js, MongoDB, Docker</p><h2>Education</h2><p>BSc Computer Science, FIXTURE College, 2021</p>`);
    writeFileSync(join(dir, 'resume.pdf'), await p.pdf());
    writeFileSync(join(dir, 'notes.txt'), 'not a resume');
    await p.close();
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('a new account starts with the setup: a resume is read, and only what is ticked goes into the profile', async () => {
    await page.goto(`${WEB}/login`);
    await page.getByLabel('Name').fill('E2E Asha');
    await page.getByLabel('Email').fill('asha@e2e.local');
    await page.getByLabel('Password').fill('E2e-Passw0rd-2026');
    await button('Create account').click();
    await page.waitForURL(/\/onboarding/);
    await step(1);
    const file = page.getByLabel('Resume file');
    await file.setInputFiles({ name: 'scan.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await page.getByText('Choose a PDF, a DOCX, a text file or a JSON Resume file.').waitFor();
    await file.setInputFiles(join(dir, 'resume.pdf'));
    await page.getByText(/resume\.pdf was read: \d+ skills?/).waitFor();
    const skills = page.getByRole('group', { name: /^Skills/ });
    await button(/^Docker$/, skills).click();
    await button('Save the chosen entries').click();
    await page.getByText(/Read each entry in your profile and confirm it/).waitFor();
    const items = await api('GET', '/profile/items');
    assert.ok(items.some((i) => i.type === 'skill' && /Node/.test(i.title) && i.verification === 'extracted'));
    assert.ok(!items.some((i) => i.title === 'Docker'));
  });

  test('accounts in the setup: GitHub and Gmail connect and bring you back; LinkedIn is honest', async () => {
    await button('Continue').click();
    await step(2);
    await button('Connect').first().click();
    await dialog().getByLabel('GitHub username').fill('fixture');
    await dialog().getByLabel(/^Access token/).fill('fixture-token');
    await button('Save and read repositories', dialog()).click();
    await page.getByText('Connected: fixture').waitFor();
    await button('Connect').click();
    await toast('Gmail connected').waitFor();
    await page.waitForURL(/\/onboarding\?step=2/);
    await step(2);
    await page.getByText('Connected', { exact: true }).waitFor();
    assert.equal(await page.getByText('Nothing to connect').count(), 2);
  });

  test('preferences: own places in own order, checked before going on, and kept', async () => {
    await button('Continue').click();
    await step(3);
    // From the resume, not from CareerOS's own list.
    assert.equal(await page.getByLabel(/^Roles you look for/).inputValue(), 'Backend Developer');
    await page.getByLabel(/^Roles you look for/).fill('');
    await button('Continue').click();
    await toast('Write at least one role you look for.').waitFor();
    await page.getByLabel(/^Roles you look for/).fill('Backend Developer, Platform Engineer');
    for (const p of ['Ahmedabad', 'Gandhinagar', 'Gujarat', 'Remote, worldwide', 'Freelance and contract']) await button(`Remove ${p}`).click();
    await page.getByLabel('Home country').selectOption('gb');
    await page.getByLabel('City or region').fill('Leeds');
    await button('Add city').click();
    await button('Move Remote, United Kingdom up').click();
    assert.deepEqual(await page.locator('fieldset ol li > span:nth-child(2)').allTextContents(), ['Remote, United Kingdom', 'Leeds', 'Anywhere else in United Kingdom']);
    await button('Internship').click();
    await page.getByLabel('Currency').selectOption('GBP');
    await page.getByRole('spinbutton', { name: 'Expected pay per year' }).fill('45000');
    await page.getByLabel('Notice period (days)').fill('30');
    await button('Continue').click();
    await step(4);
    const p = await api('GET', '/profile');
    assert.deepEqual(p.preferences.locationTiers, [4, 1, 5]);
    assert.deepEqual(p.preferences.jobTitles, ['Backend Developer', 'Platform Engineer']);
    assert.ok(p.preferences.employmentTypes.includes('internship'));
    assert.equal((await api('GET', '/jobs/location-settings')).preferences.areas[0].label, 'Leeds');
  });

  test('the daily scan is planned, the free sources are switched on, and Home opens', async () => {
    await page.getByLabel('Run every day at').fill('07:15');
    await page.getByLabel('Email me what is new').check();
    await button('Finish and run first scan').click();
    await page.waitForURL(/\/dashboard/);
    const s = await api('GET', '/automation/scan');
    assert.equal(s.schedule.time, '07:15');
    assert.equal(s.paused, false);
    assert.deepEqual([s.digest.on, s.digest.to], [true, 'owner@gmail.example']);
    const sources = await api('GET', '/job-sources');
    assert.ok(sources.filter((r) => r.enabled).length >= 3);
    assert.equal(sources.filter((r) => r.enabled && r.access === 'api_key').length, 0);
    assert.ok((await api('GET', '/settings')).onboarding.finishedAt);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.getByText(/Your setup stopped/).count(), 0);
  });

  test('profile: what was read is marked until confirmed; roles, rate and Naukri date are kept', async () => {
    await page.goto(`${WEB}/profile`);
    await page.getByRole('heading', { name: 'Asha FIXTURE' }).waitFor();
    await page.getByText('Open to remote').waitFor();
    await page.getByText(/^1\. .*United Kingdom/).waitFor();
    await page.getByText('from £45,000 a year').waitFor();
    await page.getByText(/not confirmed yet/).waitFor();
    await page.getByRole('link', { name: 'Check them' }).click();
    await page.waitForURL(/tab=/);
    await page.getByRole('tab', { name: 'Skills' }).click();
    await page.waitForURL(/tab=skill/);
    page.once('dialog', (d) => d.accept());
    await button(/^Confirm all/).click();
    await toast('Confirmed').waitFor();
    await page.getByRole('link', { name: '← Career profile' }).click();
    await button('Add role').click();
    await dialog().getByLabel('Title').fill('Junior Developer');
    await dialog().getByLabel('Organization').fill('FIXTURE Start');
    await dialog().getByLabel('Start (YYYY-MM)').fill('2020-06');
    await dialog().getByRole('textbox', { name: 'End (YYYY-MM)' }).fill('2021-12');
    await button('Save', dialog()).click();
    await page.getByText('FIXTURE Start · Jun 2020 – Dec 2021').waitFor();
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await page.getByLabel('Freelance rate per hour').fill('40');
    await page.getByLabel('Currency of the freelance rate').selectOption('GBP');
    await page.getByLabel('Naukri profile').fill('https://www.naukri.com/mnjuser/profile');
    await button('Today').click();
    await button('Save profile').click();
    await page.waitForURL(/\/profile$/);
    await page.getByText('£40 / hour').waitFor();
    await page.getByText('updated today').waitFor();
  });

  test('portfolio: a repository goes on the site only after a look at its text, and into applications only when it is true', async () => {
    await page.goto(`${WEB}/github`);
    await page.waitForURL(/\/portfolio\?settings=github/);
    await dialog().getByLabel('GitHub username').waitFor();
    await page.keyboard.press('Escape');
    await page.getByText('12 contributions').waitFor();
    await page.getByText('Most active: TypeScript').waitFor();
    const shop = page.getByRole('article', { name: 'shop' });
    await shop.getByLabel('Use in applications').click();
    await dialog().getByText('A shop with React and Node.js').waitFor();
    await button('Yes, this is true', dialog()).click();
    await toast('Can be used in applications now').waitFor();
    assert.equal(await shop.getByLabel('Use in applications').isChecked(), true);
    await shop.getByLabel('Use in applications').click();
    await toast('Not used in applications any more').waitFor();
    assert.equal((await api('GET', '/portfolio/overview')).projects.find((p) => p.name === 'shop').use, 'off');
    await button('Publish portfolio').click();
    await toast('Nothing new to publish').waitFor();
    await shop.getByLabel('On portfolio').click();
    await dialog().waitFor();
    await page.keyboard.press('Escape');
    await shop.getByText('Portfolio: draft', { exact: false }).waitFor();
    await button('Publish portfolio').click();
    await toast('Check the text of your drafts first').waitFor();
    await shop.getByLabel('On portfolio').click();
    await shop.getByText('Portfolio:').waitFor({ state: 'detached' });
  });

  test('accounts: each test is a real call with its time; safety rules are kept and stay inside their limits', async () => {
    await page.goto(`${WEB}/accounts`);
    await button('Test now', account('gmail')).click();
    await account('gmail').getByText('Tested today').waitFor();
    await account('gmail').getByText('Supported and tested').waitFor();
    await button('Test now', account('database')).click();
    await account('database').getByText('Tested today').waitFor();
    await page.getByText('Always on').waitFor();
    const mails = page.getByLabel('Daily limit for emails');
    await mails.fill('5000');
    await mails.press('Enter');
    assert.equal(await mails.inputValue(), '30');
    await mails.fill('12');
    await mails.press('Enter');
    await toast('Saved').waitFor();
    await page.getByLabel(/^Keep all data on this computer/).check();
    await page.reload();
    await page.getByLabel(/^Keep all data on this computer/).waitFor();
    const s = await api('GET', '/settings/safety');
    assert.deepEqual([s.emailPerDay, s.localOnly], [12, true]);
    // Leaving is one step, says what stops, and is honest afterwards.
    await button('Manage', account('github')).click();
    await button('Remove the token', dialog()).click();
    await button('Disconnect', dialog()).click();
    await dialog().getByText(/Delete it on GitHub as well/).waitFor();
    await button('Close', dialog()).last().click();
  });

  test('the LinkedIn limit stops the next message before LinkedIn opens; what you did send can still be written down', async () => {
    await api('PUT', '/settings/safety', { linkedinPerDay: 1 });
    const job = await api('POST', '/jobs/import', { title: 'Node Developer', company: 'FIXTURE Beta', location: 'Remote', description: 'FIXTURE Beta looks for a Node Developer. We need Node.js and MongoDB.', url: 'https://jobs.example/node' });
    const { insertedId } = await x.db.collection('outreach_messages').insertOne({ userId: new ObjectId((await x.db.collection('users').findOne({ email: 'asha@e2e.local' }))._id), channel: 'linkedin_message', status: 'sent', body: 'FIXTURE sent today', recipientName: 'FIXTURE Person', sentAt: new Date(), createdAt: new Date(), updatedAt: new Date() });
    assert.ok(insertedId);
    await page.goto(`${WEB}/apply?jobId=${job.id}`);
    await page.waitForURL(/\/apply\/[a-f0-9]{24}/);
    await page.getByRole('radio', { name: /^LinkedIn message/ }).click();
    await page.getByRole('textbox', { name: 'Message' }).fill('Hello, I would like to talk about the Node Developer role.');
    const pages = page.context().pages().length;
    await button(/Copy & open LinkedIn/).click();
    await toast('You have sent 1 LinkedIn message today').waitFor();
    assert.equal(page.context().pages().length, pages);
    await button('I sent it').click();
    await button('Yes, I sent it', dialog()).click();
    await toast(/Recorded/).waitFor();
  });

  test('alerts: each one has its own switch and its own way; the desktop shows only what you want there', async () => {
    await page.goto(`${WEB}/notifications`);
    await page.getByRole('heading', { name: 'What alerts you' }).waitFor();
    const how = (name) => page.getByLabel(`How: ${name}`);
    await how('Follow-up due').selectOption('app_desktop');
    await how('Certificate about to expire').selectOption('digest');
    await page.getByLabel('Automation failures', { exact: true }).uncheck();
    await page.waitForFunction(() => !document.querySelector('#alert-integration_failure').checked && !document.querySelector('#alert-system').disabled);
    const n = (await api('GET', '/settings')).notifications;
    assert.deepEqual([n.channels.follow_up, n.channels.certification, n.types.integration_failure], ['app_desktop', 'digest', false]);
    await api('POST', '/notifications', { type: 'follow_up', title: 'FIXTURE call back' });
    await api('POST', '/notifications', { type: 'system', title: 'FIXTURE quiet' });
    const poll = await api('GET', '/notifications/poll');
    assert.deepEqual(poll.fresh.filter((i) => /FIXTURE/.test(i.title)).map((i) => [i.title, i.desktop]).sort(), [['FIXTURE call back', true], ['FIXTURE quiet', false]]);
    // The automation page has the same switch for new matches.
    await page.goto(`${WEB}/automation`);
    await page.getByLabel('Show a desktop alert for strong matches').check();
    await toast('Saved').waitFor();
    assert.equal((await api('GET', '/settings')).notifications.channels.high_match, 'app_desktop');
    // The daily email carries what was sent there. When it is off, the page says so.
    await api('PUT', '/automation/scan', { digest: { on: false, time: '09:00' } });
    await page.goto(`${WEB}/settings?tab=notifications`);
    await page.getByText(/The daily email is off, so what you send there does not reach you/).waitFor();
  });

  test('insights: plain counts while there is little to count, and every number from own records', async () => {
    await page.goto(`${WEB}/analytics`);
    await page.getByRole('heading', { name: 'Insights' }).waitFor();
    await page.getByRole('heading', { name: 'Reply rate by channel' }).waitFor();
    const main = await page.getByRole('main').textContent();
    assert.match(main, /Applications sent1/);
    assert.match(main, /0 of 1 replied\. A percentage appears from 10 on/);
    assert.ok(!/\d%/.test(main), 'no percentage below ten');
  });

  test('an account that signs in again is not sent through the setup', async () => {
    const other = await x.browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await other.newPage();
    await p.goto(`${WEB}/login`);
    await p.getByLabel('Email').fill('asha@e2e.local');
    await p.getByLabel('Password').fill('E2e-Passw0rd-2026');
    await p.getByRole('button', { name: 'Sign in' }).click();
    await p.waitForURL(/\/dashboard/);
    await other.close();
  });

  test('phone: the six screens fit the width', async () => {
    const phone = await x.browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
    const p = await phone.newPage();
    for (const path of ['/profile', '/profile?tab=edit', '/profile?tab=import', '/profile?tab=skill', '/portfolio', '/analytics', '/accounts', '/notifications', '/onboarding?step=1', '/onboarding?step=2', '/onboarding?step=3', '/onboarding?step=4']) {
      await p.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      assert.ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, `${path} is wider than the screen`);
    }
    await phone.close();
  });
});
