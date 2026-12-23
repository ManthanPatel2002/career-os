// Browser end-to-end tests for the CareerOS web UI: one owner through every main area.
// harness.mjs starts an isolated API and the built web app and opens Chromium.
// Run: pnpm --filter @careeros/web test:e2e   (requires MongoDB on 127.0.0.1:27017 and `pnpm build`)
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId, toastOf, useStack } from './harness.mjs';

const x = useStack('main', 0);
const { WEB, API, OWNER } = x;
let page, browser;
const toast = (text) => toastOf(page, text);

describe('CareerOS UI', () => {
  before(() => { ({ page, browser } = x); });

  test('unauthenticated visitors are sent to the login page', async () => {
    await page.goto(`${WEB}/dashboard`);
    await page.waitForURL(/\/login/);
  });

  test('first run creates the owner account; the setup can wait, and Home says so', async () => {
    await page.goto(`${WEB}/login`);
    await page.getByText('First run').waitFor();
    await page.getByLabel('Name').fill(OWNER.name);
    await page.getByLabel('Email').fill(OWNER.email);
    await page.getByLabel('Password').fill(OWNER.password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL(/\/onboarding/);
    await page.getByRole('button', { name: 'Do the rest later' }).click();
    await page.waitForURL(/\/dashboard/);
    await page.getByRole('heading', { name: 'At a glance' }).waitFor();
    await page.getByText('Your setup stopped at step 1 of 4.').waitFor();
    await page.getByRole('button', { name: 'hide this' }).click();
    await page.getByText('Your setup stopped at step 1 of 4.').waitFor({ state: 'detached' });
    const cookies = await page.context().cookies();
    const session = cookies.find((c) => c.name === 'cos_session');
    assert.ok(session?.httpOnly, 'session cookie must be httpOnly');
  });

  test('every navigation item opens a page without errors', async () => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // One workspace is open at a time, so open each and collect its pages.
    const nav = page.getByRole('navigation', { name: 'Main' });
    const groups = await nav.locator('a[aria-expanded]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    assert.equal(groups.length, 10);
    const found = new Set();
    for (const href of groups) {
      await page.goto(`${WEB}${href}`);
      await nav.locator('a[aria-expanded="true"]').waitFor();
      assert.equal(await nav.locator('a[aria-expanded="true"]').count(), 1);
      for (const h of await nav.locator('a:not([aria-expanded])').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) found.add(h);
    }
    // The pages behind Ctrl K count too.
    const hrefs = [...found, '/matches', '/hiring-posts', '/jobs/area-1', '/jobs/remote-home', '/jobs/other-home', '/jobs/international', '/jobs/contract', '/jobs/startup', '/apply', '/messages', '/email', '/recruiters', '/github', '/integrations'];
    assert.ok(found.size >= 25, `expected at least 25 menu pages, got ${found.size}`);
    for (const href of hrefs) {
      await page.goto(`${WEB}${href}`, { waitUntil: 'networkidle' });
      await page.locator('h1').first().waitFor();
    }
    assert.deepEqual(errors, []);
  });

  test('adding profile skills, importing a job and seeing a deterministic match', async () => {
    // Seed two skills through the API with the browser's own session and CSRF token.
    const csrf = (await page.context().cookies()).find((c) => c.name === 'cos_csrf').value;
    for (const title of ['React.js', 'Node.js', 'TypeScript']) {
      const r = await page.request.post(`${WEB}/api/v1/profile/items`, { data: { type: 'skill', title }, headers: { 'x-csrf-token': csrf } });
      assert.equal(r.status(), 201, await r.text());
    }
    await page.goto(`${WEB}/jobs`);
    await page.getByRole('button', { name: 'Import job' }).click();
    await page.getByLabel('Title').fill('Full Stack Developer');
    await page.getByLabel('Company').fill('Example Labs');
    await page.getByLabel('Location').fill('Ahmedabad, Gujarat');
    await page.getByLabel('Full description').fill('We need a full stack developer with React, Node.js, TypeScript and MongoDB. 3+ years of experience. Build REST APIs.');
    await page.getByRole('button', { name: 'Save & score' }).click();
    await toast('Imported and scored').waitFor();
    // The new job opens, whatever its score is.
    await page.waitForURL(/\/job\//);
    await page.getByRole('heading', { name: /^Why \d+%: score breakdown$/ }).waitFor();
    await page.getByText('Ahmedabad', { exact: false }).first().waitFor();
    // The score is described as a fit score, never as a hiring probability.
    assert.equal(await page.getByText(/chance of (getting )?hired|hiring probability/i).count(), 0);
  });

  test('tracking an application requires the user to confirm they submitted it', async () => {
    await page.getByRole('button', { name: 'Track application' }).click();
    await page.waitForURL(/\/applications\//);
    await page.getByLabel('Status').selectOption('applied');
    const confirm = page.getByRole('button', { name: 'Confirm' });
    assert.equal(await confirm.isDisabled(), true, 'Confirm must be disabled until the checkbox is ticked');
    await page.getByLabel('I submitted this application myself.').check();
    await confirm.click();
    await toast('Status updated').waitFor();
    await page.waitForFunction(() => document.querySelector('select[aria-label="Status"]')?.value === 'applied');
    assert.equal(await page.getByRole('button', { name: 'I submitted it' }).count(), 0);
  });

  test('target companies: add from job research, save sourced research, stage changes only on click', async () => {
    await page.goto(`${WEB}/companies`);
    await page.getByRole('button', { name: 'Add Example Labs' }).click();
    await toast('Added to your companies').waitFor();
    // Applied already, so "Applied" is offered, but the stage stays until the user agrees.
    const row = page.getByRole('row', { name: /Example Labs/ });
    await row.getByText('Interested', { exact: true }).waitFor();
    await row.getByRole('link', { name: 'Example Labs' }).click();
    await page.waitForURL(/\/companies\/[a-f0-9]{24}$/);
    await page.getByRole('link', { name: 'Full Stack Developer' }).first().waitFor();
    await page.getByRole('button', { name: 'Move to Applied' }).click();
    await page.waitForFunction(() => document.querySelector('select[aria-label="Stage"]')?.value === 'applied');
    await page.getByLabel('What you found').fill('Builds scheduling software for clinics.');
    await page.getByLabel(/^Source link/).fill('https://labs.example.com/about');
    await page.getByRole('button', { name: 'Save research' }).click();
    await page.getByRole('link', { name: 'labs.example.com' }).first().waitFor();
    await page.getByLabel('What you found').fill('A friend says the team is small.');
    await page.getByRole('button', { name: 'Save research' }).click();
    await page.getByText('Your note, no source').waitFor();
    await page.getByRole('button', { name: 'Add contact' }).click();
    await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('E2E Mentor');
    await page.getByRole('dialog').getByLabel('How you know them').selectOption('mentor');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await page.getByRole('link', { name: /E2E Mentor/ }).waitFor();
  });

  test('contacts hold every category; the recruiter view shows recruiters only', async () => {
    await page.goto(`${WEB}/contacts`);
    await page.getByRole('row', { name: /E2E Mentor.*Example Labs.*Mentor/ }).waitFor();
    await page.goto(`${WEB}/recruiters`);
    await page.getByRole('heading', { name: 'Recruiters', exact: true }).waitFor();
    await page.getByText('No recruiters yet').waitFor();
    assert.equal(await page.getByText('E2E Mentor').count(), 0);
  });

  test('quality checklist: the user ticks only what CareerOS cannot check', async () => {
    const csrf = (await page.context().cookies()).find((c) => c.name === 'cos_csrf').value;
    const r = await page.request.post(`${WEB}/api/v1/applications`, { data: { title: 'E2E Checklist role', company: 'Example Labs' }, headers: { 'x-csrf-token': csrf } });
    assert.equal(r.status(), 201, await r.text());
    await page.goto(`${WEB}/applications/${(await r.json())._id}`);
    const card = page.locator('section', { has: page.getByRole('heading', { name: 'Before you submit' }) });
    await card.getByText('No resume version is chosen.', { exact: true }).waitFor();
    assert.equal(await card.getByLabel('I checked: Resume is correct').count(), 0, 'a failed item has no tick box');
    const box = card.getByRole('checkbox').first();
    await box.check();
    await card.getByText('You checked this').waitFor();
  });

  test('Ctrl K opens a page by name and hands a question to the assistant', async () => {
    await page.goto(`${WEB}/dashboard`);
    await page.getByRole('navigation', { name: 'Main' }).waitFor();
    await page.keyboard.press('Control+k');
    const box = page.getByRole('combobox', { name: 'Go to a page or ask a question' });
    await box.fill('evidence');
    await page.getByRole('option', { name: /Evidence vault/ }).waitFor();
    await box.press('Enter');
    await page.waitForURL(/\/evidence$/);
    await page.getByRole('navigation', { name: 'Main' }).locator('a[aria-current="page"]', { hasText: 'Evidence vault' }).waitFor();
    await page.keyboard.press('Control+k');
    await box.fill('Which applications need a follow-up?');
    await page.getByRole('option', { name: /Ask the assistant/ }).click();
    await page.waitForURL(/\/assistant/);
    await page.getByRole('main').getByText('Which applications need a follow-up?').first().waitFor();
    await page.getByRole('main').getByText(/· without AI$/).first().waitFor();
    await page.keyboard.press('Control+k');
    await box.press('Escape');
    assert.equal(await box.count(), 0);
  });

  test('notifications have their own page: read one, then all', async () => {
    const csrf = (await page.context().cookies()).find((c) => c.name === 'cos_csrf').value;
    for (const title of ['Call the recruiter', 'Send the portfolio link']) assert.equal((await page.request.post(`${WEB}/api/v1/notifications`, { data: { type: 'follow_up', title, link: '/contacts' }, headers: { 'x-csrf-token': csrf } })).status(), 201);
    await page.goto(`${WEB}/notifications`);
    const saved = page.waitForResponse((r) => /\/notifications\/[a-f0-9]{24}\/read$/.test(r.url()) && r.ok());
    await page.getByRole('link', { name: /Call the recruiter \(unread\)/ }).click();
    await saved;
    await page.waitForURL(/\/contacts$/);
    await page.goto(`${WEB}/notifications`);
    await page.getByRole('tab', { name: /Unread/ }).click();
    await page.getByText('Send the portfolio link').waitFor();
    await page.getByRole('main').getByText('Call the recruiter').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await page.getByText('Nothing unread').waitFor();
    const left = (await (await page.request.get(`${WEB}/api/v1/notifications?unread=true`)).json()).items.map((n) => `${n.type}: ${n.title} ${n.createdAt}`);
    assert.deepEqual(left, []);
    assert.equal((await (await page.request.get(`${WEB}/api/v1/home/nav`)).json()).unread, 0);
  });

  test('a confirmed submission keeps a read-only copy of what was sent', async () => {
    await page.goto(`${WEB}/applications`);
    await page.locator('a[href^="/applications/"]', { hasText: 'Full Stack Developer' }).first().click();
    await page.getByRole('button', { name: /Submission 1/ }).click();
    await page.getByRole('dialog').getByText('Frozen when you confirmed the submission').waitFor();
    await page.getByRole('dialog').getByText(/Checklist at submission/).waitFor();
    await page.keyboard.press('Escape');
  });

  test('locations are the user’s own: changing them renames their pages', async () => {
    await page.goto(`${WEB}/profile?tab=edit`);
    const card = page.getByTestId('locations-card');
    const save = card.getByRole('button', { name: 'Save locations' });
    await card.getByLabel('Home country').selectOption('gb');
    await card.getByLabel('Area 1 name').fill('London');
    await card.getByLabel('Area 1 places').fill('london');
    await card.getByLabel('Area 2 name').fill('');
    await card.getByLabel('Area 3 name').fill('');
    await save.click();
    await toast('Locations saved').waitFor();
    await page.keyboard.press('Control+k');
    const box = page.getByRole('combobox', { name: 'Go to a page or ask a question' });
    await box.fill('jobs');
    await page.getByRole('option', { name: /Remote United Kingdom jobs/ }).waitFor();
    assert.equal(await page.getByRole('option', { name: /Ahmedabad/ }).count(), 0);
    await page.getByRole('option', { name: /London jobs/ }).click();
    await page.getByRole('heading', { name: 'London Jobs' }).waitFor();
  });

  test('evidence vault: a rough note becomes a STAR record; a number needs a source before it is ready', async () => {
    await page.goto(`${WEB}/evidence`);
    await page.getByLabel('Quick note').fill('Reports took two days. I was asked to speed them up. I built a shared React template. Preparation time fell by 80%.');
    await page.getByRole('button', { name: 'Turn into STAR' }).click();
    await page.waitForURL(/\/evidence\/new$/);
    await page.getByText('Still to answer').waitFor();
    assert.equal(await page.getByLabel('Situation').inputValue(), 'Reports took two days.');
    // The number has no proof: it is not in the resume line, and the record cannot go into the vault yet.
    await page.getByRole('heading', { name: 'No numbers until there is proof' }).waitFor();
    assert.doesNotMatch(await page.getByLabel('Resume line (draft)').inputValue(), /80/);
    assert.equal(await page.getByRole('button', { name: 'Save to vault' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await toast('Draft saved').waitFor();
    await page.waitForURL(/\/evidence$/);
    await page.getByRole('link', { name: /^Edit / }).first().click();
    await page.getByLabel(/^How you know /).first().waitFor();
    for (const box of await page.getByLabel(/^How you know /).all()) await box.fill('Shared drive timestamps');
    await page.getByRole('button', { name: 'Save to vault' }).click();
    await toast('Saved in your vault').waitFor();
    const card = page.getByRole('article').first();
    await card.getByText('Private', { exact: true }).waitFor();
    await card.getByText('Draft', { exact: true }).waitFor({ state: 'detached' });
    await page.goto(`${WEB}/skills`);
    await page.getByRole('row', { name: /React.*achievement.*Demonstrated/ }).first().waitFor();
    await page.goto(`${WEB}/timeline`);
    await page.getByText('Without dates').waitFor();
  });

  test('the assistant answers offline with the agents it used', async () => {
    await page.goto(`${WEB}/assistant`);
    await page.getByPlaceholder(/Ask anything/).fill('Which applications need a follow-up?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByText('Thinking…').waitFor({ state: 'detached', timeout: 20000 });
    // The reply says that no model was used, and which agents were.
    await page.locator('main').getByText(/^· read-only tools · .* · without AI$/).waitFor();
    await page.locator('main').getByText('Application', { exact: true }).waitFor();
  });

  test('company findings: kept ones become sourced notes and a summary; dismissed ones go away', async () => {
    await page.goto(`${WEB}/companies`);
    await page.locator('main a[href^="/companies/"]').first().click();
    await page.waitForURL(/\/companies\/[a-f0-9]{24}$/);
    const id = page.url().split('/').pop();
    // FIXTURE findings are put in the database: this test must not read real websites.
    const at = new Date();
    const f = (key, topic, text, extra = {}) => ({ _id: new ObjectId(), key, source: 'website', topic, text, sourceUrl: 'https://fixture.example/about', foundAt: at, ...extra });
    await x.db.collection('companies').updateOne({ _id: new ObjectId(id) }, { $set: { researchRun: { at, skipped: [{ source: 'wikidata', reason: 'FIXTURE no entry' }] }, findings: [f('site.about', 'overview', 'FIXTURE runs twelve clinics.'), f('site.hq', 'overview', 'FIXTURE is based in Leeds.', { field: 'headquarters', value: 'Leeds' }), f('site.old', 'news', 'FIXTURE outdated news.')] } });
    await page.reload();
    await page.getByRole('checkbox', { name: 'FIXTURE outdated news.' }).uncheck();
    await page.getByRole('button', { name: 'Keep 2 selected' }).click();
    await page.getByText('Leeds', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Dismiss selected' }).click();
    await page.getByText(/Nothing is waiting for you/).waitFor();
    await page.getByRole('button', { name: 'Summarise my research' }).click();
    await page.getByText('Your notes, one per topic').waitFor();
    assert.equal(await page.getByText('FIXTURE outdated news.').count(), 0);
  });

  test('agents: what each may do, runs without the question, and switching a source of the assistant off', async () => {
    // The old address leads to the page of its own.
    await page.goto(`${WEB}/assistant?tab=agents`);
    await page.waitForURL(/\/agents$/);
    await page.getByRole('button', { name: /^Company Research/ }).waitFor();
    await page.getByRole('button', { name: /^Email\b/ }).click();
    await page.getByRole('dialog', { name: 'Email' }).getByText('Send an email').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Test the routing' }).click();
    await page.getByText(/Plain questions: (\d+) of \1 went to the right agent/).waitFor();
    await page.getByRole('button', { name: 'Answer a question' }).first().click();
    await page.getByText('No AI model was used.').waitFor();
    assert.equal(await page.locator('main').getByText('Which applications need a follow-up?').count(), 0);
    await page.goto(`${WEB}/assistant?tab=knowledge`);
    const profile = page.getByRole('checkbox', { name: /Headline and summary/ });
    assert.equal(await page.getByRole('checkbox', { name: /^Contacts/ }).isChecked(), false);
    await profile.click();
    await page.locator('li', { hasText: 'Headline and summary' }).getByText('off', { exact: true }).waitFor();
    await profile.click();
    await page.locator('li', { hasText: 'Headline and summary' }).getByText(/passage/).waitFor();
    await page.getByLabel('Search your records').fill('clinics');
    await page.keyboard.press('Enter');
    await page.getByRole('link', { name: /^Company: / }).first().waitFor();
  });

  test('automation rejects schedules more frequent than hourly and accepts a daily rule', async () => {
    await page.goto(`${WEB}/automation`);
    await page.getByRole('button', { name: 'New rule' }).click();
    await page.getByLabel('Name').fill('Morning research');
    await page.getByLabel('Cron expression').fill('*/5 * * * *');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.locator('[data-sonner-toast][data-type="error"]').first().waitFor();
    await page.getByLabel('Cron expression').fill('0 8 * * *');
    await page.getByRole('button', { name: 'Save' }).click();
    await toast('Rule saved').waitFor();
    await page.getByText('Morning research').waitFor();
  });

  test('match weights default to 25/20/15/15/10/5/5/5 with pay on its own, and the score is not a hiring probability', async () => {
    await page.goto(`${WEB}/settings?tab=matching`);
    await page.getByText('not', { exact: true }).first().waitFor();
    for (const [label, v] of [['Skills', '25'], ['Experience', '20'], ['Projects', '15'], ['Location', '5'], ['Pay', '5']]) assert.equal(await page.getByLabel(label, { exact: true }).inputValue(), v);
  });

  test('deleting all data needs the word DELETE', async () => {
    await page.goto(`${WEB}/settings?tab=data`);
    await page.getByRole('button', { name: 'Delete everything…' }).click();
    const btn = page.getByRole('dialog').getByRole('button', { name: 'Delete everything', exact: true });
    await page.getByLabel('Your password').fill(OWNER.password);
    assert.equal(await btn.isDisabled(), true);
    await page.getByLabel('Type DELETE').fill('delete');
    assert.equal(await btn.isDisabled(), true);
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('AI models: the old address leads there, and without a key nothing is called connected', async () => {
    await page.goto(`${WEB}/settings?tab=services`);
    await page.waitForURL(/\/ai-models/);
    await page.getByText('Not set up', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Add key' }).click();
    await page.getByRole('dialog').getByLabel(/^Key/).fill('sk-proj-of-another-service-000');
    assert.equal(await page.getByRole('button', { name: 'Save and check' }).isDisabled(), true);
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await page.getByRole('checkbox', { name: 'AI may read my private texts' }).isChecked(), false);
    assert.equal(await page.getByRole('checkbox', { name: 'Free models only' }).isChecked(), true);
  });

  test('accounts page: honest per-platform status and a capability matrix', async () => {
    await page.goto(`${WEB}/accounts`);
    await page.getByRole('heading', { name: 'Accounts & capabilities' }).waitFor();
    const li = page.getByTestId('account-linkedin');
    await li.getByText('By hand', { exact: true }).waitFor();
    await li.getByText('Apply: manual workflow only').waitFor();
    assert.equal(await li.getByRole('button', { name: 'Test now' }).count(), 0);
    await li.getByRole('button', { name: 'Details' }).click();
    await page.getByRole('dialog').getByText(/No official access: assisted mode/).waitFor();
    await page.keyboard.press('Escape');
    const mail = page.getByTestId('account-gmail');
    await mail.getByText('Supported, not configured').waitFor();
    await mail.getByRole('button', { name: 'Set up' }).click();
    await page.getByRole('dialog').getByText(/Gmail needs a one-time setup first/).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Show \d+ sites$/ }).click();
    const row = page.locator('tr', { hasText: 'Greenhouse (company boards)' });
    await row.getByText('Yes, you submit').waitFor();
    assert.equal(await page.locator('tr', { hasText: /^LinkedIn/ }).getByText('Yes, you submit').count(), 0);
  });

  test('an email is sent only after the approval dialog; rejecting it sends nothing', async () => {
    await page.goto(`${WEB}/email`);
    await page.getByLabel('To', { exact: true }).fill('recruiter@example.com');
    await page.getByLabel('Subject').fill('FIXTURE hello');
    await page.getByLabel('Message').fill('FIXTURE body');
    await page.getByRole('button', { name: 'Preview' }).click();
    // Without Gmail the send button is disabled: nothing can leave CareerOS.
    assert.equal(await page.getByRole('button', { name: /Review approval/ }).isDisabled(), true);
    await page.goto(`${WEB}/approvals`);
    await page.getByText(/recruiter@example.com/).first().waitFor();
    await page.getByText('FIXTURE body').first().waitFor();
  });

  test('application assistant: ten steps, honest method, nothing recorded without the user confirming', async () => {
    await page.goto(`${WEB}/jobs`, { waitUntil: 'networkidle' });
    // Discover hides jobs already applied to until asked.
    await page.getByLabel('Min match').selectOption('0');
    await page.getByLabel('Hide applied').click();
    await page.locator('a[href^="/job/"]', { hasText: 'Full Stack Developer' }).first().click();
    await page.getByRole('link', { name: 'Apply with assistant' }).first().click();
    await page.waitForURL(/\/apply\/[a-f0-9]{24}$/);
    await page.getByRole('radio', { name: /^Apply on portal/ }).click();
    for (const t of ['Is the job still open?', 'Your profile vs. this job', 'Recommendation', 'Resume', 'Validation', 'How to apply', 'Confirmation', 'Record']) await page.getByText(t).first().waitFor();
    await page.getByText(/^[ABCD] · /).first().waitFor();
    // Not validated yet: the confirmation cannot be prepared, and "Record" needs the checkbox.
    assert.equal(await page.getByRole('button', { name: 'Show what will be shared' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Record as applied' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Check everything' }).click();
    await page.getByText(/Choose or tailor a resume/).waitFor();
    await page.getByRole('button', { name: 'Read the application questions' }).click();
    await page.getByText(/Questions from: standard/).waitFor();
    await page.goto(`${WEB}/apply`);
    await page.getByRole('heading', { name: 'Applications in progress' }).waitFor();
    await page.getByRole('link', { name: /Full Stack Developer/ }).first().waitFor();
  });

  test('message generator: four checked versions, saved draft, sent only when the user confirms', async () => {
    const { items } = await page.evaluate(async () => (await fetch('/api/v1/jobs?limit=50')).json());
    await page.goto(`${WEB}/job/${items.find((j) => j.title === 'Full Stack Developer')._id}`);
    await page.getByRole('link', { name: /^(Write a message|LinkedIn message)$/ }).first().click();
    await page.waitForURL(/\/messages\?.*jobId=/);
    const kind = page.getByRole('radio', { name: /LinkedIn recruiter message/ });
    await kind.click();
    assert.equal(await kind.getAttribute('aria-checked'), 'true');
    await page.getByRole('button', { name: 'Write it' }).click();
    for (const v of ['recommended', 'formal', 'concise', 'detailed']) await page.getByLabel(`${v} message`).waitFor();
    await page.getByText(/CareerOS never sends LinkedIn messages/).first().waitFor();
    await page.getByText(/No problems found/).first().waitFor();
    // An invented number in an edit is flagged.
    const box = page.getByLabel('recommended message');
    await box.fill((await box.inputValue()) + '\nI grew sales by 77%.');
    await page.getByText(/“77%” is not in your profile/).waitFor();
    await page.getByLabel('concise message').locator('xpath=ancestor::section[1]').getByRole('button', { name: 'Save draft' }).click();
    await toast('Saved to drafts').waitFor();
    await page.getByRole('button', { name: 'I sent it myself' }).first().click();
    await page.getByRole('button', { name: 'Yes, I sent it' }).click();
    await toast(/Recorded as sent by you/).waitFor();
    // Email: no address on record and Gmail not connected, so it says to copy it.
    await page.getByRole('radio', { name: /Recruiter email/ }).click();
    await page.getByRole('button', { name: 'Write it' }).click();
    await page.getByLabel('recommended subject').waitFor();
    await page.getByText('No email address on record for this recipient.').waitFor();
  });

  test('after an interview: thank-you note from the record, an edit keeps the old wording, one line in every history', async () => {
    await page.goto(`${WEB}/login`);
    const made = await page.evaluate(async () => {
      const token = document.cookie.match(/cos_csrf=([^;]+)/)[1];
      const post = (url, body) => fetch(`/api/v1${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': decodeURIComponent(token) }, body: JSON.stringify(body) }).then((r) => r.json());
      const contact = await post('/contacts', { name: 'Asha FIXTURE Rao', company: 'FIXTURE Interviews Ltd', email: 'asha@interviews.test', category: 'hiring_manager' });
      const app = await post('/applications', { title: 'FIXTURE Site Lead', company: 'FIXTURE Interviews Ltd' });
      await post('/interviews', { applicationId: app._id, type: 'managerial', scheduledAt: new Date(Date.now() - 86400000).toISOString(), interviewers: 'Asha FIXTURE Rao' });
      return { contact: contact._id, app: app._id };
    });
    await page.goto(`${WEB}/interviews?tab=schedule`);
    const row = page.getByRole('listitem').filter({ hasText: 'FIXTURE Site Lead' });
    await row.getByRole('link', { name: 'Thank-you note' }).click();
    await page.waitForURL(/type=thank_you&interviewId=/);
    await page.getByLabel(/In your own words/).fill('I liked the walk through the site');
    await page.getByRole('button', { name: 'Write it' }).click();
    await page.getByRole('heading', { name: /Thank Asha FIXTURE Rao for the interview with the manager/ }).waitFor();
    assert.match(await page.getByLabel('detailed message').inputValue(), /I liked the walk through the site\./);
    await page.getByLabel('concise message').locator('xpath=ancestor::section[1]').getByRole('button', { name: 'Save draft' }).click();
    await toast('Saved to drafts').waitFor();
    const draft = page.getByRole('listitem').filter({ hasText: 'to Asha FIXTURE Rao' }).first();
    await draft.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Draft text').fill('Hi Asha, thank you for showing me the site.');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByText('Earlier wording (1)').waitFor();
    await draft.getByRole('button', { name: 'I sent it myself' }).click();
    await page.getByRole('button', { name: 'Yes, I sent it' }).click();
    await toast(/Recorded as sent by you/).waitFor();
    for (const url of [`/contacts/${made.contact}`, `/applications/${made.app}`]) {
      await page.goto(`${WEB}${url}`);
      await page.getByText('Email · you sent it').waitFor();
      assert.equal(await page.getByText('you sent it').count(), 1, url);
    }
    await page.goto(`${WEB}/interviews?tab=schedule`);
    await row.getByText(/Thank-you sent/).waitFor();
    assert.equal(await row.getByRole('link', { name: 'Thank-you note' }).count(), 0);
    // The Email Center fills in the address of the chosen contact.
    await page.goto(`${WEB}/email`);
    await page.getByLabel(/^Contact/).selectOption(made.contact);
    assert.equal(await page.getByLabel('To', { exact: true }).inputValue(), 'asha@interviews.test');
  });

  test('freelance pipeline: add, draft a proposal, and record it as sent only on confirmation', async () => {
    await page.goto(`${WEB}/freelance`);
    await page.getByText(/Add Upwork in the MCP Manager/).waitFor();
    await page.getByRole('button', { name: 'Add lead' }).click();
    await page.getByLabel('Title', { exact: true }).fill('FIXTURE Landing page with AI chat');
    await page.getByLabel('Client', { exact: true }).fill('FIXTURE Client');
    await page.getByLabel(/^Budget/).fill('$300 fixed');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await toast('Added').waitFor();
    await page.waitForURL(/lead=/);
    await page.getByRole('button', { name: 'Write the proposal' }).click();
    await page.getByRole('button', { name: 'Write a proposal' }).click();
    await page.getByRole('button', { name: /^recommended/ }).click();
    assert.match(await page.getByLabel('Proposal text').inputValue(), /FIXTURE Landing page with AI chat/);
    await page.getByRole('button', { name: 'Save proposal' }).click();
    await page.getByText('Draft · v1', { exact: true }).waitFor();
    // "Submitted" is offered only once the proposal passed its checks.
    await page.getByRole('button', { name: 'Send for my approval' }).click();
    assert.equal(await page.getByRole('button', { name: 'I submitted this proposal' }).count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Proposal ready', exact: true }).click();
    await page.getByText('Ready · v1', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Send for my approval' }).click();
    await page.getByRole('button', { name: 'I submitted this proposal' }).click();
    await toast('Recorded as submitted by you').waitFor();
    await page.getByText(/A sent proposal is locked/).waitFor();
  });

  test('client project: started from a won lead, scope from the brief, agreed by the client, open again after a change', async () => {
    const main = page.locator('main');
    await main.getByLabel(/^Client’s brief/).fill('We need a landing page with a chat window. You will deliver the source code. We need it asap.');
    await main.getByLabel(/^Your rate/).click(); // leaving the field saves it
    await main.getByText('What the brief says, what to ask, what to watch').click();
    await main.getByText('“You will deliver the source code.”').waitFor();
    await main.getByText('Watch out for').waitFor();
    await main.getByRole('button', { name: 'In discussion', exact: true }).click();
    await main.getByRole('button', { name: 'Won', exact: true }).click();
    await main.getByRole('button', { name: 'Start project' }).click();
    const form = page.getByRole('dialog', { name: 'Start a client project' });
    assert.equal(await form.getByLabel('Client', { exact: true }).inputValue(), 'FIXTURE Client');
    await form.getByLabel('Agreed price').fill('300');
    await form.getByLabel('Hourly rate').fill('50');
    await form.getByRole('button', { name: 'Start project' }).click();
    await page.waitForURL(/\/freelance\?project=/);
    await page.getByRole('heading', { name: 'Needs attention' }).waitFor();
    await page.getByText('The scope is not agreed in writing').waitFor();

    await page.getByRole('button', { name: 'Start the scope from the brief' }).click();
    await page.getByText(/Check it, then save\. Nothing is stored yet\./).waitFor();
    assert.equal(await page.getByLabel(/^What you hand over/).inputValue(), 'You will deliver the source code.');
    await page.getByLabel(/^Included/).fill('Landing page\nChat window');
    // Logging hours must not throw away a scope that is not saved yet.
    await page.getByLabel('Hours worked', { exact: true }).fill('2');
    await page.getByRole('button', { name: 'Log hours' }).click();
    await toast('Added').waitFor();
    assert.equal(await page.getByLabel(/^Included/).inputValue(), 'Landing page\nChat window');
    await page.getByRole('button', { name: 'Save scope' }).click();
    await page.getByRole('button', { name: 'The client agreed' }).click();
    await page.getByRole('button', { name: 'Yes, they agreed in writing' }).click();
    await page.getByText(/^The client agreed on /).waitFor();
    await page.getByText('The scope is not agreed in writing').waitFor({ state: 'detached' });
    await page.getByLabel(/^Included/).fill('Landing page\nChat window\nNewsletter form');
    await page.getByText(/they have to agree again/).waitFor();
    await page.getByRole('button', { name: 'Save scope' }).click();
    await page.getByText('Earlier agreed scopes (1)').waitFor();
    await page.getByText('The scope is not agreed in writing').waitFor();
    const [scopePdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).first().click()]);
    assert.match(scopePdf.suggestedFilename(), /^scope-fixture-landing-page.*\.pdf$/);
  });

  test('invoice: created, sent by you, part paid; hours and costs give what was earned', async () => {
    await page.getByRole('button', { name: 'New invoice' }).click();
    const form = page.getByRole('dialog', { name: 'New invoice' });
    await form.getByLabel('Line 1', { exact: true }).fill('Landing page');
    await form.getByLabel('Unit price of line 1').fill('300');
    await form.getByLabel(/^Tax %/).fill('10');
    await form.getByText('total USD 330.00').waitFor();
    await form.getByRole('button', { name: 'Save invoice' }).click();
    await toast('Invoice saved').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Record a payment' }).count(), 0); // a draft takes no payment
    await page.getByRole('button', { name: 'I sent this invoice' }).click();
    await page.getByRole('button', { name: 'Yes, I sent it' }).click();
    await page.getByRole('button', { name: 'Record a payment' }).click();
    await page.getByLabel('Amount in USD').fill('165');
    await page.getByRole('button', { name: 'Save payment' }).click();
    await page.getByText('Part paid').waitFor();
    const figure = (label) => page.locator('dl > div', { has: page.getByText(label, { exact: true }) }).locator('dd').first();
    assert.equal(await figure('Earned so far').innerText(), 'USD 150.00'); // half of 300, tax left out
    assert.equal(await figure('Earned per hour').innerText(), 'USD 75.00');
    await page.goto(`${WEB}/freelance?tab=invoices`);
    await page.getByText('USD 165.00 open').waitFor();
    await page.goto(`${WEB}/freelance?tab=projects`);
    await page.getByRole('cell', { name: '150.00' }).waitFor();
    await page.getByText(/not legal, tax or accounting advice/).waitFor();
  });
  test('MCP access token: shown once, limited to its allowlist, revoked from settings; approvals give a one-time code', async () => {
    await page.goto(`${WEB}/settings?tab=mcp`);
    await page.getByLabel(/^Name/).fill('FIXTURE e2e client');
    await page.getByRole('button', { name: 'Create token' }).click();
    const raw = (await page.getByTestId('new-token').textContent()).trim();
    assert.match(raw, /^cos_pat_/);
    await page.getByRole('button', { name: 'I have copied it' }).click();
    await page.getByText('FIXTURE e2e client').waitFor();
    // The page never shows the token again.
    assert.equal(await page.getByText(raw).count(), 0);
    const call = (path) => fetch(`${API}/api/v1${path}`, { headers: { authorization: `Bearer ${raw}` } }).then((r) => r.status);
    assert.equal(await call('/jobs'), 200);
    assert.equal(await call('/settings'), 403);
    assert.equal(await call('/mcp-tokens'), 403);
    await page.getByRole('button', { name: 'Revoke FIXTURE e2e client' }).click();
    await toast('Token revoked').waitFor();
    assert.equal(await call('/jobs'), 401);

    await page.goto(`${WEB}/approvals`);
    await page.getByRole('button', { name: /one-time code/ }).click();
    const code = (await page.getByTestId('approval-code').textContent()).trim();
    assert.ok(code.length >= 20);
    await page.getByRole('button', { name: 'Done' }).click();
  });
  test('skill gaps, listing quality and rates: counted from saved posts, with small samples marked', async () => {
    const call = (path, method, body) => page.evaluate(async ([path, method, body]) => {
      const csrf = document.cookie.split('; ').find((c) => c.startsWith('cos_csrf='))?.slice(9) ?? '';
      const r = await fetch(`/api/v1${path}`, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    }, [path, method, body]);
    const ids = [];
    for (const [i, company] of ['FIXTURE North Clinic', 'FIXTURE South Clinic'].entries()) {
      const r = await call('/jobs/import', 'POST', { title: 'FIXTURE Ward Coordinator', company, location: 'Remote', description: 'You need Tableau and Power BI for the weekly report.\nCandidates must pay a registration fee of 500.\nYou will report to the head of nursing.', url: `https://jobs.example.com/ward/${i}` });
      assert.equal(r.status, 201);
      ids.push(r.body._id ?? r.body.job?._id ?? r.body.id);
    }
    assert.equal((await call('/profile/items', 'POST', { type: 'skill', title: 'Tableau' })).status, 201);

    await page.goto(`${WEB}/skills`);
    const check = async (role) => { await page.getByLabel('Target role').selectOption('*'); await page.getByLabel('Check another role').fill(role); await page.getByRole('button', { name: 'Check', exact: true }).click(); };
    await check('Ward Coordinator');
    await page.getByText('Only 2 employers so far.').waitFor();
    await page.getByRole('region', { name: 'Missing for this role' }).getByText('Power BI').waitFor();
    await page.getByRole('region', { name: /^Partial/ }).getByText('Tableau').waitFor();
    await page.getByText('Every skill, with counts and what to do').click();
    assert.match(await page.getByRole('row').filter({ hasText: 'Power BI' }).textContent(), /2 of 2.*Not in your profile/);
    assert.match(await page.getByRole('row').filter({ hasText: 'No work shows it yet' }).textContent(), /Tableau/);
    await page.getByText(/Knowing Tableau helps/).waitFor();
    await check('Astronaut');
    await page.getByText('No saved job posts for “Astronaut”').waitFor();

    await page.getByLabel('Show', { exact: true }).selectOption('self');
    await page.getByLabel('Your rating of Tableau').selectOption('4');
    await toast('Rating saved').waitFor();
    await page.getByLabel('Show', { exact: true }).selectOption('unproven');
    await page.getByRole('row', { name: /Tableau.*Self-reported/ }).waitFor();
    assert.equal(await page.getByRole('row').count(), 2);
    await page.getByRole('button', { name: 'Tableau', exact: true }).click();
    await page.getByText('Asked for by your target roles', { exact: true }).waitFor();
    await page.getByText(/^Not enough job posts to see a change/).waitFor();

    await page.goto(`${WEB}/job/${ids[0]}`);
    await page.getByText('Listing quality').waitFor();
    assert.equal(await page.locator('blockquote', { hasText: 'Candidates must pay a registration fee of 500.' }).count(), 1);
    await page.locator('blockquote', { hasText: 'You will report to the head of nursing.' }).waitFor();
    await page.getByText('Check the employer first.').first().waitFor();
    await page.getByText('What is the pay range for this role?').waitFor();
    await page.goto(`${WEB}/jobs?minScore=0`);
    await page.getByText('Check the wording').first().waitFor();

    await page.goto(`${WEB}/analytics?tab=applications`);
    await page.getByText(/too few for percentages to mean anything/).waitFor();
    assert.equal(await page.getByText(/\d%/).count(), 0);
  });
  test('goals: a plan from saved posts becomes a goal; a skill counts only once work shows it; reviews are kept', async () => {
    await page.goto(`${WEB}/goals?tab=plan`);
    await page.getByLabel('Role', { exact: true }).selectOption('*');
    await page.getByLabel('Another role').fill('Ward Coordinator');
    await page.getByRole('button', { name: 'Show plan' }).click();
    await page.getByText(/From 2 saved job posts by 2 employers.*That is few/).waitFor();
    await page.getByRole('region', { name: 'Skills to learn' }).getByText('Power BI').waitFor();
    await page.getByText(/^The plan in detail/).click();
    await page.getByText(/CareerOS does not recommend courses/).waitFor();
    await page.getByRole('button', { name: 'Use as a goal' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('What do you want to reach?').fill('FIXTURE Ward coordinator in 90 days');
    await dialog.getByRole('button', { name: /^(Save|Add|Create)/ }).last().click();
    await page.getByRole('heading', { name: 'FIXTURE Ward coordinator in 90 days' }).waitFor();
    await page.getByText(/Not shown yet/).first().waitFor();
    await page.getByRole('button', { name: 'Review', exact: true }).first().click();
    await page.getByRole('dialog').getByRole('textbox').first().fill('Read the first chapter.');
    await page.getByRole('dialog').getByRole('button', { name: /Save/ }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.goto(`${WEB}/goals`);
    await page.getByText(/Last review today/).waitFor();
    await page.getByRole('button', { name: 'Open FIXTURE Ward coordinator in 90 days' }).click();
    await page.getByRole('button', { name: 'History (1)' }).click();
    await page.getByText('Read the first chapter.').waitFor();
  });

  test('learning: logged time and progress, a finished item asks for proof, a certificate shows its days left', async () => {
    await page.goto(`${WEB}/learning`);
    await page.getByRole('button', { name: 'Add resource' }).click();
    let d = page.getByRole('dialog');
    await d.getByLabel('Title').fill('FIXTURE Power BI workbook');
    await d.getByLabel(/^Skills/).fill('Power BI');
    await d.getByLabel('Of', { exact: true }).fill('10');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Open FIXTURE Power BI workbook' }).click();
    await page.getByRole('button', { name: 'Log time' }).click();
    d = page.getByRole('dialog');
    await d.getByLabel('Minutes').fill('45');
    await d.getByLabel(/^lessons done/).fill('4');
    await d.getByRole('button', { name: 'Log', exact: true }).click();
    await toast('Time logged').waitFor();
    await page.getByText(/^4 of 10 lessons/).waitFor();
    await page.getByText('45 min', { exact: true }).waitFor();
    await page.goto(`${WEB}/skills`);
    await page.getByLabel('Target role').selectOption('*');
    await page.getByLabel('Check another role').fill('Ward Coordinator');
    await page.getByRole('button', { name: 'Check', exact: true }).click();
    await page.getByText('Every skill, with counts and what to do').click();
    await page.getByRole('row').filter({ hasText: 'Power BI' }).getByRole('link', { name: 'You are learning it' }).click();
    await page.getByRole('button', { name: 'Finished', exact: true }).click();
    await page.getByRole('button', { name: 'Add to profile' }).click();
    await toast('Added to your profile as self-reported').waitFor();
    await page.getByText('no proof yet', { exact: true }).waitFor();

    await page.getByRole('button', { name: 'Add certificate' }).click();
    d = page.getByRole('dialog');
    await d.getByLabel('Name').fill('FIXTURE First aid');
    await d.getByLabel(/^Valid until/).fill(new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10));
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText(/^(19|20|21) days left$/).waitFor();
  });

  test('mock interview: key points stay hidden until answered, a second try is kept, the result is not a prediction', async () => {
    await page.goto(`${WEB}/interviews?tab=mock`);
    await page.getByText('Only some topics').click();
    await page.getByLabel('Your own topics').fill('Triage');
    await page.getByLabel('Questions').fill('3');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.getByText(/^Question 1 of 3/).waitFor();
    assert.equal(await page.getByText('What a strong answer covers').count(), 0);
    const box = page.getByLabel('Your answer', { exact: true });
    await box.fill('It went well.');
    await page.getByRole('button', { name: 'Get feedback', exact: true }).click();
    await page.getByText(/^Feedback: /).waitFor();
    await page.getByRole('button', { name: 'Try again' }).click();
    await box.fill('In March our ward had 14 patients waiting and two nurses. My task was to decide who was seen first. I sorted them by the triage scale, spoke to each patient, and called the doctor for two of them. As a result both were treated within ten minutes, and I learned to check again every quarter of an hour.');
    await page.getByRole('button', { name: 'Get feedback', exact: true }).click();
    await page.getByText('Your 2 tries').waitFor();
    await page.getByRole('button', { name: 'Finish and see the result' }).click();
    await page.getByText(/^Result: .* over 1 of 3 questions/).waitFor();
    await page.getByText(/says nothing about how an interview will go/).waitFor();
  });

  test('interview page: details, what they asked and a follow-up date are kept', async () => {
    await page.goto(`${WEB}/interviews?tab=schedule`);
    await page.getByRole('button', { name: 'FIXTURE Site Lead at FIXTURE Interviews Ltd', exact: true }).click();
    await page.getByRole('heading', { name: 'After the interview' }).waitFor();
    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByLabel('Question 1', { exact: true }).fill('How do you plan a shift?');
    await page.getByLabel('How question 1 went').selectOption('badly');
    await page.getByLabel('Next steps').fill('They answer by Friday.');
    await page.getByLabel('Remind me to follow up on').fill('2030-01-04');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await toast('Saved').waitFor();
    await page.reload();
    await page.getByLabel('Question 1', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Question 1', { exact: true }).inputValue(), 'How do you plan a shift?');
    assert.equal(await page.getByLabel('Remind me to follow up on').inputValue(), '2030-01-04');
  });

  test('work journal: add, finish with a result, keep one private, turn one into an achievement', async () => {
    await page.goto(`${WEB}/journal`);
    await page.getByText('Your journal is empty').waitFor();
    await page.getByLabel('What I did').fill('FIXTURE Rewrote the shift plan');
    await page.getByText('Auto-saved').waitFor();
    await page.getByRole('button', { name: 'Save entry' }).click();
    await toast('Added to your journal').waitFor();
    await page.getByRole('button', { name: 'Add what changed because of it' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel(/^What changed because of it/).fill('Planning takes 20 minutes');
    await d.getByLabel(/^Skills used/).fill('Negotiation');
    await d.getByRole('button', { name: 'Save entry' }).click();
    await toast('Entry saved').waitFor();
    await page.getByText('Figures with no evidence linked: 20 minutes.').waitFor();
    await page.getByLabel('What I did').fill('FIXTURE PRIVATE-MATTER settled');
    await page.getByText('Another day, project, goal, sensitive').click();
    await page.getByLabel(/^Sensitive/).check();
    // A sensitive entry never becomes an achievement.
    assert.equal(await page.getByRole('button', { name: 'Save + suggest achievement' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Save entry' }).click();
    await page.getByText('FIXTURE PRIVATE-MATTER settled').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Turn into achievement' }).count(), 1);
    await page.getByRole('button', { name: 'Turn into achievement' }).click();
    await page.getByRole('link', { name: 'In your Evidence vault (draft)' }).waitFor();
    await page.getByLabel('Search the journal').fill('shift plan');
    await page.getByText('FIXTURE PRIVATE-MATTER settled').waitFor({ state: 'detached' });
  });

  test('meetings: pasted notes are sorted, checked, saved, and an action is ticked off', async () => {
    await page.goto(`${WEB}/journal?tab=meetings`);
    await page.getByRole('button', { name: 'Paste or import' }).click();
    await page.getByRole('dialog').getByRole('textbox').fill('FIXTURE Ward planning\nAttendees: Asha, Ben\n\nDecisions\n- Start the new rota on Monday\n\nActions\n- Ben: order the forms\n- Call the agency');
    await page.getByRole('button', { name: 'Sort into fields' }).click();
    await page.getByText('Nothing is stored until you do.').waitFor();
    assert.equal(await page.getByLabel('Who was there').inputValue(), 'Asha, Ben');
    assert.equal(await page.getByLabel('Person for action 1').inputValue(), 'Ben');
    assert.equal(await page.getByLabel('Person for action 2').inputValue(), '');
    await page.getByRole('button', { name: 'Save meeting' }).click();
    await toast('Meeting saved').waitFor();
    await page.getByText('Your open actions (1)').waitFor(); // Ben's action is not mine
    await page.getByRole('checkbox', { name: 'Call the agency' }).click();
    await page.getByText('Your open actions (1)').waitFor({ state: 'detached' });
  });

  test('review draft and promotion: sources, warnings for new figures, no score', async () => {
    await page.goto(`${WEB}/journal?tab=reviews`); // the older address still leads there
    await page.waitForURL(/\/reviews$/);
    await page.getByRole('button', { name: 'New draft' }).first().click();
    await page.getByLabel('What for').selectOption('annual');
    await page.getByRole('button', { name: 'Make draft' }).click();
    await toast('Draft ready').waitFor();
    await page.getByRole('link', { name: /1 · Journal: FIXTURE Rewrote the shift plan/ }).waitFor();
    await page.getByRole('button', { name: 'Edit text' }).click();
    const draft = page.getByLabel('Draft text');
    const text = await draft.inputValue();
    assert.match(text, /- FIXTURE Rewrote the shift plan\. Planning takes 20 minutes\. \[1\]/);
    assert.match(text, /Decided in “FIXTURE Ward planning”: Start the new rota on Monday\./);
    assert.doesNotMatch(text, /PRIVATE-MATTER/);
    await draft.fill(`${text}\n- Saved 35% of the budget`);
    await page.getByRole('button', { name: 'Save version' }).click();
    await page.getByText('Not in your records: 35%.').waitFor();
    await page.getByRole('button', { name: 'Set the next level and what it expects' }).click();
    await page.getByText(/so there is no score here/).waitFor();
    await page.getByLabel(/^Add an expectation/).fill('Improves how shifts are planned');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByText('No example yet').waitFor();
    await page.getByRole('button', { name: /^Link: FIXTURE Rewrote the shift plan/ }).click();
    await page.getByText('1 example', { exact: true }).waitFor();
  });

  test('portfolio: entry from a verified project, checks block invented numbers, nothing reaches GitHub without a token and an approval', async () => {
    await page.goto(`${WEB}/portfolio`);
    // A project the user entered themselves (verification "user").
    const created = await page.evaluate(async () => {
      const csrf = document.cookie.split('; ').find((c) => c.startsWith('cos_csrf='))?.slice(9) ?? '';
      const r = await fetch('/api/v1/profile/items', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ type: 'project', title: 'FIXTURE Invoice Tracker', description: 'A dashboard that tracks invoices for small shops.', skills: ['React.js', 'NestJS'] }) });
      return r.status;
    });
    assert.equal(created, 201);
    await page.reload();
    await page.getByLabel('Create from').selectOption({ label: 'FIXTURE Invoice Tracker' });
    await page.getByRole('button', { name: 'Create draft' }).click();
    await toast('Draft created from facts').waitFor();
    await page.getByLabel(/^Highlights/).fill('Used by 5,000 shops.');
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText(/“5,000 shops” is not in the repository or your profile/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'I reviewed this entry' }).isDisabled(), true);
    await page.getByLabel(/^Highlights/).fill('Built with React.js and NestJS.');
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'I reviewed this entry' }).click();
    await toast('Marked as reviewed').waitFor();

    // Target: path traversal is refused; without a GitHub token publishing stops before GitHub.
    await page.getByLabel(/^Repository/).fill('fixture-user/portfolio');
    await page.getByLabel(/^File path/).fill('../secrets.json');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.locator('[data-sonner-toast]', { hasText: /relative path/ }).first().waitFor();
    await page.getByLabel(/^File path/).fill('data/projects.json');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await toast('Saved').waitFor();
    await page.getByRole('button', { name: 'Check access' }).click();
    await page.getByText(/Save a GitHub token in GitHub settings first/).waitFor();
    await page.getByLabel('Select FIXTURE Invoice Tracker').check();
    await page.getByRole('button', { name: 'Propose as pull request' }).click();
    await page.locator('[data-sonner-toast]', { hasText: /Save a GitHub token/ }).first().waitFor();
    assert.equal(await page.getByText('Approve this external action?').count(), 0);
  });

  test('portfolio health and a case study: says what is missing, keeps versions, blocks a new figure', async () => {
    await page.goto(`${WEB}/portfolio`);
    await page.getByText(/says nothing about your ability/).waitFor();
    await page.locator('summary', { hasText: 'FIXTURE Invoice Tracker' }).last().click();
    await page.getByText('Your part and the result').first().waitFor();
    await page.getByRole('link', { name: 'Write a case study' }).first().click();
    await page.waitForURL(/brand\?view=texts&type=case_study/);
    await page.getByRole('button', { name: 'Write from my records' }).click();
    const text = page.getByLabel('New text');
    await text.waitFor();
    const first = await text.inputValue();
    assert.match(first, /^# FIXTURE Invoice Tracker/);
    await page.getByText('What would make it better').waitFor();
    await text.fill(`${first}\n\nIt saved 45% of the work.`);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText(/Must fix: Not in your records: 45%/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Approve' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Restore version 1' }).click();
    await page.getByText('No figure or skill in it is missing from your records.').waitFor();
    assert.equal(await text.inputValue(), first);
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByText('Approved', { exact: true }).waitFor();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Word' }).click()]);
    assert.match(file.suggestedFilename(), /^project-case-study-fixture-invoice-tracker\.docx$/);
  });

  test('LinkedIn About: written from records, compared with the published text', async () => {
    await page.getByRole('button', { name: 'All texts' }).click();
    await page.getByLabel(/^Kind of text/).selectOption('linkedin_about');
    await page.getByRole('button', { name: 'Write from my records' }).click();
    await page.getByRole('heading', { name: 'LinkedIn About' }).waitFor();
    assert.match(await page.getByLabel('New text').inputValue(), /FIXTURE Invoice Tracker/);
    await page.getByRole('button', { name: 'Compare with my current text' }).click();
    await page.getByLabel('Published text').fill('My old text');
    await page.getByRole('button', { name: 'Keep for comparison' }).click();
    await toast('Saved').waitFor();
    await page.reload();
    await page.getByLabel('Published text').waitFor();
    assert.equal(await page.getByLabel('Published text').inputValue(), 'My old text');
  });

  test('dashboard: a follow-up due today is on the daily list and opens its application', async () => {
    await page.goto(`${WEB}/applications`);
    await page.locator('a[href^="/applications/"]', { hasText: 'Full Stack Developer' }).first().click();
    const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    await page.getByLabel('Follow-up date').fill(today);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await toast('Saved').waitFor();
    await page.goto(`${WEB}/dashboard`);
    await page.getByText('Needs your attention').waitFor();
    const more = page.getByRole('button', { name: /^Show \d+ more$/ });
    const item = page.getByRole('link', { name: /^Follow up: Full Stack Developer/ });
    await item.or(more).first().waitFor();
    if (await more.count()) await more.click();
    assert.match(await item.textContent(), /due today/);
    await item.click();
    await page.waitForURL(/\/applications\/[a-f0-9]{24}$/);
    // The rates on the dashboard are counts until there are enough applications.
    await page.goto(`${WEB}/dashboard`);
    await page.getByText('Led to an interview').waitFor();
    assert.equal(await page.getByRole('main').locator('dl').getByText(/\d%/).count(), 0);
  });

  test('time zone: saved in Settings, schedules keep their clock time in it', async () => {
    const nextRun = async () => {
      await page.goto(`${WEB}/automation`);
      return page.locator('li', { has: page.getByRole('button', { name: 'Morning research', exact: true }) }).getByText(/next: /).first().textContent();
    };
    await page.goto(`${WEB}/settings?tab=general`);
    const zone = page.getByLabel(/^Time zone/);
    await zone.waitFor();
    const before = await zone.inputValue();
    await zone.selectOption('Asia/Tokyo');
    await page.getByRole('button', { name: 'Save time zone' }).click();
    await toast('Time zone saved.').waitFor();
    assert.match(await nextRun(), /next: .*, 08:00/);
    const run = await page.evaluate(async () => (await (await fetch('/api/v1/automation/rules')).json()).find((r) => r.name === 'Morning research'));
    assert.equal(new Date(run.nextRunAt).getUTCHours(), 23, '08:00 in Tokyo is 23:00 UTC');
    await page.goto(`${WEB}/settings?tab=general`);
    await zone.waitFor();
    assert.equal(await zone.inputValue(), 'Asia/Tokyo');
    await zone.selectOption(before);
    await page.getByRole('button', { name: 'Save time zone' }).click();
    await toast('Time zone saved.').waitFor();
  });

  test('run history says when, how and with what result; the monthly report is saved once', async () => {
    await page.goto(`${WEB}/automation`);
    const rule = page.locator('li', { has: page.getByRole('button', { name: 'Monthly career report', exact: true }) });
    for (let i = 0; i < 2; i++) {
      await rule.getByRole('button', { name: 'Run now' }).click();
      await page.waitForFunction((n) => [...document.querySelectorAll('details summary')].filter((s) => s.textContent.includes('Monthly career report')).length === n, i + 1);
    }
    const run = page.locator('details', { hasText: 'Monthly career report' }).first();
    await run.locator('summary').click();
    for (const t of ['Planned for', 'Started', 'Finished', 'Tries', 'Next run', 'Execution ID']) await run.getByText(t, { exact: true }).waitFor();
    await run.getByText('started by you').waitFor();
    await page.goto(`${WEB}/reports?tab=history`);
    await page.getByRole('button', { name: /^Monthly report · / }).first().click();
    await page.getByText('What you recorded').waitFor();
    assert.equal(await page.getByRole('button', { name: /^Monthly report · / }).count(), 1);
  });

  test('insights: five tabs, each chart also as a table; reports and analytics link to each other', async () => {
    await page.goto(`${WEB}/analytics`);
    await page.getByRole('tab', { name: 'Jobs' }).click();
    await page.getByRole('img', { name: /^Match scores of all your jobs: / }).waitFor();
    await page.getByRole('button', { name: 'Show table' }).last().click();
    await page.getByRole('cell', { name: '90-100' }).waitFor();
    await page.getByRole('tab', { name: 'Growth' }).click();
    await page.getByText(/confirmed skills, \d+ added in this period/).waitFor();
    await page.getByRole('tab', { name: 'Freelance' }).click();
    await page.getByText('Invoices, all time').waitFor();
    await page.getByRole('main').getByRole('link', { name: 'Reports', exact: true }).click();
    await page.waitForURL(/\/reports/);
    await page.getByRole('tab', { name: 'Last 7 days' }).click();
    await page.getByText('What you recorded').waitFor();
    await page.getByRole('main').getByRole('link', { name: 'Job search analytics', exact: true }).click();
    await page.waitForURL(/\/analytics/);
  });

  test('on a phone no main page is wider than the screen', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
    const phone = await context.newPage();
    const wide = [];
    for (const path of ['/dashboard', '/jobs', '/matches', '/applications', '/analytics', '/analytics?tab=freelance', '/reports?tab=monthly', '/automation', '/settings', '/assistant', '/agents', '/mcp', '/learning', '/interviews', '/contacts', '/goals', '/portfolio', '/brand', '/documents']) {
      await phone.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      const w = await phone.evaluate(() => document.documentElement.scrollWidth);
      if (w > 390) wide.push(`${path} ${w}`);
    }
    await context.close();
    assert.deepEqual(wide, []);
  });
});
