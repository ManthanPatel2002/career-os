// A second person in another field and country, from sign-up to the report, beside an account whose data stays out of reach.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, register, useStack } from './harness.mjs';

const x = useStack('journey', 1);
const { WEB } = x;

// One person from sign-up to the report, in another field and country than the first account.
describe('A whole journey: profile, job, application, interview, report', () => {
  let ctx, p, jobId, theirs;
  const say = (text) => p.locator('[data-sonner-toast]', { hasText: text }).first();
  const me = (path) => p.evaluate(async (path) => { const r = await fetch(`/api/v1${path}`); return { status: r.status, body: await r.json() }; }, path);

  before(async () => {
    // The first account, whose data the second one must never see.
    await register(x.page, WEB, x.OWNER, true);
    const made = await call(x.page, WEB, 'POST', '/jobs/import', { title: 'Private job of the owner', company: 'FIXTURE Other Company', description: 'A job only the first account may see. It asks for React and Node.js and three years of experience.' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    theirs = (await call(x.page, WEB, 'GET', '/jobs?limit=1')).body.items[0]._id;
    ctx = await x.browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/New_York' }); p = await ctx.newPage();
  });
  after(async () => { await ctx?.close(); });

  test('a second account starts empty, in its own time zone, and is told to set its own roles', async () => {
    await p.goto(`${WEB}/login`);
    await p.getByRole('button', { name: 'Create another account' }).click();
    await p.getByLabel('Name').fill('E2E Nurse');
    await p.getByLabel('Email').fill('nurse@e2e.local');
    await p.getByLabel('Password').fill('E2e-Passw0rd-2027');
    await p.getByRole('button', { name: 'Create account' }).click();
    await p.waitForURL(/\/onboarding/);
    await p.getByRole('button', { name: 'Do the rest later' }).click();
    await p.waitForURL(/\/dashboard/);
    await p.getByText(/still the ones CareerOS starts with/).waitFor();
    await p.getByText('Nothing is due today or in the next seven days.').waitFor();
    const d = (await me('/dashboard')).body;
    assert.equal(d.jobsTotal, 0);
    assert.equal((await me('/auth/me')).body.timeZone, 'America/New_York');
  });

  test('profile: headline, target roles, places and confirmed skills', async () => {
    await p.goto(`${WEB}/profile?tab=edit`);
    await p.getByLabel('Headline').fill('Registered Nurse');
    await p.getByLabel(/^Total experience/).fill('6');
    await p.getByLabel(/^Target job titles/).fill('Ward Nurse, Charge Nurse');
    await p.getByRole('button', { name: /^Save( profile)?$/ }).first().click();
    await say(/saved/i).waitFor();
    await p.getByRole('heading', { name: 'Job preferences' }).waitFor();
    await p.getByText('Registered Nurse').first().waitFor();
    await p.goto(`${WEB}/profile?tab=edit`);
    const card = p.getByTestId('locations-card');
    await card.getByLabel('Home country').selectOption('us');
    await card.getByLabel('Area 1 name').fill('Boston');
    await card.getByLabel('Area 1 places').fill('boston');
    await card.getByLabel('Area 2 name').fill('');
    await card.getByLabel('Area 3 name').fill('');
    await card.getByRole('button', { name: 'Save locations' }).click();
    await say('Locations saved').waitFor();
    const csrf = (await ctx.cookies()).find((c) => c.name === 'cos_csrf').value;
    for (const data of [
      { type: 'skill', title: 'Patient Care' }, { type: 'skill', title: 'Triage' },
      { type: 'experience', title: 'Staff Nurse', organization: 'FIXTURE City Hospital', startDate: '2020-01', current: true, bullets: ['Cared for 14 patients per shift on a surgical ward.'], skills: ['Patient Care', 'Triage'] },
    ]) assert.equal((await p.request.post(`${WEB}/api/v1/profile/items`, { data, headers: { 'x-csrf-token': csrf } })).status(), 201);
    await p.goto(`${WEB}/dashboard`);
    await p.getByText('Needs your attention').waitFor();
    assert.equal(await p.getByText(/still the ones CareerOS starts with/).count(), 0);
    await p.keyboard.press('Control+k');
    await p.getByRole('combobox', { name: 'Go to a page or ask a question' }).fill('boston');
    await p.getByRole('option', { name: /Boston jobs/ }).waitFor();
    await p.keyboard.press('Escape');
  });

  test('job: imported, scored against the profile, then applied for with a reviewed resume', async () => {
    await p.goto(`${WEB}/jobs`);
    await p.getByRole('button', { name: 'Import job' }).click();
    await p.getByLabel('Title').fill('Ward Nurse');
    await p.getByLabel('Company').fill('FIXTURE Harbor Hospital');
    await p.getByLabel('Location').fill('Boston, MA');
    await p.getByLabel('Full description').fill('We need a registered nurse for our surgical ward. You will do triage and patient care. 3+ years of experience.');
    await p.getByRole('button', { name: 'Save & score' }).click();
    await say('Imported and scored').waitFor();
    await p.waitForURL(/\/job\/[a-f0-9]{24}/);
    jobId = p.url().match(/job\/([a-f0-9]{24})/)[1];
    await p.getByRole('heading', { name: /^Why \d+%: score breakdown$/ }).waitFor();
    await p.getByRole('link', { name: 'Apply with assistant' }).click();
    await p.waitForURL(/\/apply\/[a-f0-9]{24}$/);
    await p.getByRole('button', { name: 'Tailor a version for this job' }).click();
    await p.getByRole('button', { name: 'I reviewed it: approve' }).click();
    await p.getByRole('button', { name: 'I reviewed it: approve' }).waitFor({ state: 'detached' });
    const record = p.getByRole('button', { name: 'Record as applied' });
    assert.equal(await record.isDisabled(), true, 'nothing is recorded before the person says they sent it');
    await p.getByLabel(/I submitted this application myself/).check();
    await record.click();
    await say('Recorded as applied').waitFor();
    await p.getByText(/Recorded as applied on .*you confirmed you submitted it/).waitFor();
  });

  test('interview: scheduled for the application and shown on the daily list in the person’s own time', async () => {
    const tomorrow = await p.evaluate(() => new Date(Date.now() + 864e5).toLocaleDateString('en-CA'));
    await p.goto(`${WEB}/interviews?tab=schedule`);
    await p.getByRole('button', { name: 'Log an interview' }).first().click();
    const dialog = p.getByRole('dialog');
    await dialog.getByRole('option', { name: 'Ward Nurse @ FIXTURE Harbor Hospital' }).waitFor({ state: 'attached' });
    await dialog.getByLabel(/^Application/).selectOption({ label: 'Ward Nurse @ FIXTURE Harbor Hospital' });
    await dialog.getByLabel(/^Type/).selectOption('phone');
    await dialog.getByLabel(/^When/).fill(`${tomorrow}T10:30`);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await say('Interview logged').waitFor();
    await p.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
    const item = p.getByRole('link', { name: /^Phone interview with FIXTURE Harbor Hospital/ });
    await item.waitFor();
    assert.match(await item.textContent(), /10:30.*tomorrow/);
  });

  test('report: the week counts the application; small numbers stay counts; the first account’s data is out of reach', async () => {
    await p.goto(`${WEB}/reports?tab=weekly`);
    const row = (name) => p.getByRole('row').filter({ hasText: name });
    await p.getByRole('row', { name: /^Skills confirmed 2/ }).waitFor();
    const main = p.getByRole('main');
    assert.match(await main.textContent(), /New jobs1Applications sent1Interviews next 7 days1/);
    assert.match(await row('New contacts').textContent(), /0$/);
    await p.goto(`${WEB}/analytics?tab=applications`);
    await p.getByText(/too few for percentages to mean anything/).waitFor();
    assert.match(await main.textContent(), /Applied1.*Interviewed1/);
    assert.equal(await main.getByText(/\d%/).count(), 0);
    assert.match(theirs, /^[a-f0-9]{24}$/);
    assert.equal((await me(`/jobs/${theirs}`)).status, 404);
    assert.equal((await me(`/jobs/${jobId}`)).status, 200);
  });
});
