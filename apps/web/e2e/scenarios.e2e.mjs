// Browser end-to-end tests that follow one matter through the whole of CareerOS, in both directions: what is done on one
// page shows on the others, and what happens without a click (a scan, a connected program, another tab) shows on the page.
// Then what goes wrong in real life: an ended sign-in, a computer that was off, a server that stops, hostile and very long text.
// Google and the job board are FAKES (fake-google.cjs), all people and jobs are FIXTURES. No request leaves this machine.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { call, register, toastOf, useStack } from './harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'careeros-scenarios-'));
const x = useStack('scenarios', 9, { env: { NODE_OPTIONS: `--require ${join(import.meta.dirname, 'fake-google.cjs')}`, FAKE_GOOGLE_DIR: dir, FAKE_CLOSED: '1', GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture' } });
const { WEB, API, OWNER } = x;
let page;
const toast = (text, on = page) => toastOf(on, text);
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const file = (name, content) => writeFileSync(join(dir, name), JSON.stringify(content));
const mails = () => (existsSync(join(dir, 'sent.jsonl')) ? readFileSync(join(dir, 'sent.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
/** Through the menu, as a person does. The pages keep what they loaded, so an old number would show. */
const GROUP = { Notifications: 'Home', 'Job research': 'Opportunities', Pipeline: 'Applications', Automation: 'AI & integrations', 'Job search analytics': 'Reports' };
const menu = async (label, on = page) => {
  const nav = on.getByRole('navigation', { name: 'Main' });
  const item = nav.getByRole('link', { name: new RegExp(`^${label}`) }).first();
  if (GROUP[label] && !(await item.isVisible())) await nav.getByRole('link', { name: new RegExp(`^${GROUP[label]}`) }).first().click();
  await item.click();
};
const post = (id, title, company, more = {}) => ({ id, url: `https://remotive.com/jobs/${id}`, title, company_name: company, candidate_required_location: 'Worldwide', description: `<p>${company} looks for a ${title}. You will build APIs with React, Node.js and MongoDB.</p>`, job_type: 'full_time', tags: ['react'], publication_date: new Date().toISOString(), ...more });
const main = () => page.getByRole('main');
let jobId;
let appId;

describe('Whole journeys, in both directions, and what goes wrong', () => {
  before(async () => {
    ({ page } = x);
    page.on('dialog', (d) => { page.lastDialog = d.message(); void d.accept(); });
    await page.context().route('https://accounts.google.com/**', (r) => {
      const u = new URL(r.request().url());
      const code = u.searchParams.get('scope').includes('gmail.readonly') ? 'read' : 'send';
      return r.fulfill({ status: 302, headers: { location: `${WEB}/api/v1/email/gmail/callback?code=${code}&state=${u.searchParams.get('state')}` } });
    });
    await register(page, WEB, OWNER, true);
    await api('PUT', '/settings/onboarding', { finished: true });
    await api('PUT', '/profile', { fullName: 'FIXTURE Owner', headline: 'React Developer', email: 'owner@gmail.example', phone: '+00 000 000', location: 'Leeds', totalYearsExperience: 5, preferences: { jobTitles: ['React Developer', 'Node Developer'] } });
    await api('PUT', '/settings/notifications', { inApp: true, browser: false, highMatchThreshold: 50, types: {} });
    for (const title of ['React.js', 'Node.js', 'MongoDB']) await api('POST', '/profile/items', { type: 'skill', title });
    await api('POST', '/profile/items', { type: 'project', title: 'FIXTURE Booking app', technologies: ['React.js', 'Node.js'], bullets: ['Built the booking flow.'] });
    await api('PUT', '/job-sources/remotive', { enabled: true });
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('a scan: the new job reaches Home, the menu, the alerts and Discover, and a second scan adds nothing twice', async () => {
    file('jobs.json', [post(1, 'React Developer', 'FIXTURE Nova'), post(2, 'Head of Fundraising', 'FIXTURE Charity', { description: '<p>Lead our donor events.</p>', tags: [] })]);
    // Look at the job list and Home first: both are kept, so an old state would show.
    await page.goto(`${WEB}/jobs?minScore=0`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await menu('Home');
    await page.getByRole('heading', { name: 'No new matches since yesterday' }).waitFor();
    await button('Run scan now').click();
    await toast('Scan finished').waitFor();
    await page.getByRole('heading', { name: '1 new match since yesterday' }).waitFor();
    await page.getByRole('link', { name: 'React Developer', exact: true }).first().waitFor();
    await page.getByText(/checked 2 postings from 1 source/).waitFor();
    await menu('Job research');
    await page.getByRole('link', { name: 'React Developer', exact: true }).first().waitFor();
    // The alert opens the job.
    await menu('Notifications');
    await main().getByText(/\d+% match: React Developer/).click();
    await page.waitForURL(/\/job\/[a-f0-9]{24}/);
    jobId = page.url().match(/job\/([a-f0-9]{24})/)[1];
    await page.getByRole('heading', { name: 'React Developer', level: 1 }).waitFor();
    // Again: the same posts are known. The message of the first scan has to be gone, or it would pass for the second.
    await toast('Scan finished').waitFor({ state: 'detached' });
    await menu('Automation');
    await button('Run scan').click();
    await toast('Scan finished').waitFor();
    assert.equal((await api('GET', '/jobs?limit=50')).items.filter((j) => j.title === 'React Developer').length, 1);
    // Two search words found the same posts: each counts once, and the history says who started the scan.
    const [last] = await x.db.collection('job_searches').find({}).sort({ startedAt: -1 }).limit(1).toArray();
    assert.deepEqual([last.trigger, last.totals.fetched, last.totals.created, !!last.finishedAt], ['manual', 2, 0, true]);
    assert.equal((await api('GET', '/notifications?limit=50')).items.filter((n) => /match: React Developer/.test(n.title)).length, 1);
  });

  test('a job board that is down is named, and what was found before stays', async () => {
    file('jobs.json', { status: 503 });
    await button('Run scan').click();
    await toast('No job source answered (Remotive)').waitFor();
    await main().getByRole('table').getByText(/Remotive/).first().waitFor();
    await menu('Home');
    await page.getByText('Remotive').first().waitFor();
    const card = main().locator('section, div').filter({ has: page.getByRole('heading', { name: /scan$/ }) }).last();
    await card.getByText('did not answer').first().waitFor();
    await page.getByRole('heading', { name: '1 new match since yesterday' }).waitFor();
    file('jobs.json', [post(1, 'React Developer', 'FIXTURE Nova')]);
  });

  test('from the match to the offer: every page follows, and text typed on one card survives a save on another', async () => {
    await page.goto(`${WEB}/analytics?tab=applications`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await menu('Pipeline');
    await page.getByText('No applications tracked').waitFor();
    await page.goto(`${WEB}/job/${jobId}`);
    await page.getByRole('link', { name: 'Apply with assistant' }).click();
    await page.waitForURL(/\/apply\/[a-f0-9]{24}$/);
    await page.getByText('Apply on portal').first().click();
    await button('Tailor a version for this job').click();
    await button('I reviewed it: approve').click();
    await button('I reviewed it: approve').waitFor({ state: 'detached' });
    await page.getByLabel(/I submitted this application myself/).check();
    await button('Record as applied').click();
    await toast('Recorded as applied').waitFor();
    // The board, the menu page visited a moment ago, has it.
    await menu('Pipeline');
    await page.getByRole('region', { name: 'Applied, 1' }).getByRole('link', { name: /React Developer/ }).click();
    await page.waitForURL(/\/applications\/[a-f0-9]{24}/);
    appId = page.url().match(/applications\/([a-f0-9]{24})/)[1];
    await page.getByText(/^Submission 1/).waitFor();
    await page.getByLabel('Notes').fill('FIXTURE half a thought');
    await page.getByPlaceholder(/^Add a note/).fill('FIXTURE called them');
    await button('Add').click();
    await toast('Note added').waitFor();
    await main().getByText('FIXTURE called them').waitFor();
    assert.equal(await page.getByLabel('Notes').inputValue(), 'FIXTURE half a thought', 'typed but not saved text stays');
    await button('Save').click();
    await toast('Saved').waitFor();
    assert.equal((await api('GET', `/applications/${appId}`)).notes, 'FIXTURE half a thought');
    // An interview moves it on.
    await page.getByRole('link', { name: 'Schedule →' }).click();
    const tomorrow = await page.evaluate(() => new Date(Date.now() + 864e5).toLocaleDateString('en-CA'));
    await dialog().getByLabel(/^When/).fill(`${tomorrow}T11:00`);
    await button('Save', dialog()).click();
    await toast('Interview logged').waitFor();
    await menu('Pipeline');
    await page.getByRole('region', { name: 'Interview, 1' }).getByRole('link', { name: /React Developer/ }).waitFor();
    await menu('Home');
    await page.getByRole('link', { name: /interview with FIXTURE Nova/ }).waitFor();
    // The offer.
    await page.goto(`${WEB}/applications/${appId}`);
    await page.getByLabel('Status', { exact: true }).selectOption('offer');
    await toast('Status updated').waitFor();
    await main().getByText(/Offer after Interview/).waitFor();
    await menu('Pipeline');
    await page.getByRole('region', { name: 'Offer, 1' }).waitFor();
    // A second one, added by hand and rejected.
    await button('Add manually').click();
    await dialog().getByLabel('Role').fill('Web Developer');
    await dialog().getByLabel('Company').fill('FIXTURE Orbit');
    await dialog().getByRole('button', { name: /^(Add|Save)/ }).click();
    await toast('Application added').waitFor();
    await page.getByRole('link', { name: /Web Developer/ }).click();
    await page.waitForURL(/\/applications\/[a-f0-9]{24}/);
    await page.getByLabel('Status', { exact: true }).selectOption('applied');
    await dialog().getByRole('checkbox').first().check();
    await dialog().getByRole('button', { name: /applied|submitted|Confirm/i }).last().click();
    // Not the message: the one of the step before may still be there.
    await main().getByText('Confirmed by').waitFor();
    await page.getByLabel('Status', { exact: true }).selectOption('rejected');
    await main().getByText(/Rejected after Applied/).waitFor();
    // The numbers elsewhere, visited before, count both.
    await menu('Job search analytics');
    await page.getByRole('tab', { name: /Applications/ }).or(page.getByRole('link', { name: 'Applications', exact: true })).last().click();
    const text = async () => (await main().innerText()).replace(/\s+/g, ' ');
    for (let i = 0; i < 50 && !/Applied 2/.test(await text()); i++) await page.waitForTimeout(100);
    assert.match(await text(), /Applied 2/);
    assert.match(await text(), /Offer 1/);
  });

  test('a program connected with a token adds a job: the open page shows it when you come back to it', async () => {
    await page.goto(`${WEB}/settings?tab=mcp`);
    await page.getByLabel(/^Name/).fill('FIXTURE helper');
    await page.getByRole('checkbox', { name: 'Scope prepare' }).check();
    await button('Create token').click();
    const raw = (await page.getByTestId('new-token').textContent()).trim();
    await button('I have copied it').click();
    const outside = (path, body) => fetch(`${API}/api/v1${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${raw}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    await menu('Job research');
    await page.getByRole('heading', { level: 1 }).waitFor();
    const r = await outside('/jobs/import', { title: 'Node Developer', company: 'FIXTURE Outside', location: 'Remote', description: 'We need Node.js, React and MongoDB for our APIs.' });
    assert.equal(r.status, 201, await r.text());
    // What it may only prepare, and what it may not do at all.
    assert.equal((await outside(`/applications/${appId}/status`, { status: 'applied', confirmSubmittedByUser: true })).status, 403);
    // Coming back to the tab reads the list again.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    await page.getByRole('link', { name: 'Node Developer', exact: true }).first().waitFor();
  });

  test('Gmail sign-in ended: said clearly, nothing goes out, and after signing in the same email can go', async () => {
    // A key that lasts a second, so the next use has to ask Google for a new one.
    file('google.json', { short: true });
    await page.goto(`${WEB}/accounts?open=gmail`);
    await button('Connect Gmail', dialog()).click();
    await toast('Gmail connected').waitFor();
    const mail = await api('POST', '/email/preview', { to: 'hr@nova.example', subject: 'FIXTURE thank you', body: 'Thank you for the talk.', attachmentIds: [] });
    file('google.json', { token: 'ended' });
    await page.goto(`${WEB}/approvals?open=${mail.approval.id}`);
    await button(/^Approve\b/, main()).last().click();
    await toast('Google ended the sign-in. Nothing was sent.').waitFor();
    assert.equal(mails().length, 0);
    // It says so in the alerts and on the card, and the way back is one click.
    await menu('Notifications');
    await main().getByText('Gmail: please sign in again').click();
    await page.waitForURL(/\/accounts/);
    await button('Sign in again', dialog()).waitFor();
    file('google.json', {});
    await button('Sign in again', dialog()).click();
    await toast('Gmail connected').waitFor();
    await page.keyboard.press('Escape');
    // The approved one is in the history, says that it has not gone out, and can be prepared again.
    await page.goto(`${WEB}/approvals?view=history&open=${mail.approval.id}`);
    await page.getByText('You approved it, but it has not gone out.').waitFor();
    await button('Prepare again').click();
    await toast('Prepared again').waitFor();
    await button(/^Approve\b/, main()).last().click();
    await toast('Sent to hr@nova.example').waitFor();
    assert.equal(mails().length, 1);
  });

  test('a planned email while the computer was off: not sent late, asked again, and sent only after a new yes', async () => {
    const later = new Date(Date.now() + 3600_000).toISOString();
    const r = await api('POST', '/email/schedule', { to: 'hr@late.example', subject: 'FIXTURE planned', body: 'On time or not at all.', attachmentIds: [], sendAt: later });
    await page.goto(`${WEB}/approvals?open=${r.approval.id}`);
    await button(/^Approve\b/, main()).last().click();
    await toast('Scheduled for').waitFor();
    await x.stopApi();
    // The planned time passes while it is off.
    const past = { $set: { sendAt: new Date(Date.now() - 3600_000) } };
    await x.db.collection('scheduled_messages').updateOne({ status: 'scheduled' }, past);
    await x.db.collection('email_messages').updateOne({ status: 'scheduled' }, past);
    await x.startApi();
    for (let i = 0; i < 50 && !(await x.db.collection('scheduled_messages').countDocuments({ status: 'missed' })); i++) await page.waitForTimeout(100);
    await page.goto(`${WEB}/inbox?view=sent`);
    const planned = page.getByRole('region', { name: 'Planned emails' });
    await planned.getByText(/CareerOS was not running at that time/).waitFor();
    assert.equal(mails().length, 1);
    await planned.getByRole('link', { name: 'Decide again' }).click();
    await main().getByText('FIXTURE planned').first().click();
    await button(/^Approve\b/, main()).last().click();
    await toast('Sent to hr@late.example').waitFor();
    assert.equal(mails().length, 2);
  });

  test('CareerOS stops while you type: the page and the text stay, it says why, and saving works when it is back', async () => {
    await page.goto(`${WEB}/applications/${appId}`);
    await page.getByLabel('Notes').fill('FIXTURE written while it was down');
    await page.getByLabel('Salary discussed').fill('45,000');
    await x.stopApi();
    await button('Save').click();
    await toast('CareerOS does not answer').waitFor({ timeout: 40_000 });
    assert.equal(await page.getByLabel('Notes').inputValue(), 'FIXTURE written while it was down');
    await x.startApi();
    await button('Save').click();
    await toast('Saved').waitFor();
    const a = await api('GET', `/applications/${appId}`);
    assert.deepEqual([a.notes, a.salary], ['FIXTURE written while it was down', '45,000']);
    // A page opened while it is off says so, and loads with one click afterwards.
    await x.stopApi();
    await menu('Job research');
    await main().getByRole('alert').first().waitFor({ timeout: 40_000 });
    await x.startApi();
    await main().getByRole('button', { name: /Try again|Retry/ }).first().click();
    await page.getByRole('link', { name: 'Node Developer', exact: true }).first().waitFor();
  });

  test('after an outage "Retry" reads the search settings again too, not only the list', async () => {
    let down = true, settings = 0;
    const scan = /\/api\/v1\/automation\/scan$/, list = /\/api\/v1\/jobs\?/;
    const gate = (r) => { if (scan.test(r.request().url())) settings++; return down ? r.fulfill({ status: 503, json: { message: 'CareerOS does not answer' } }) : r.continue(); };
    await page.route(scan, gate);
    await page.route(list, gate);
    try {
      await page.goto(`${WEB}/jobs`);
      const retry = main().getByRole('button', { name: 'Retry' }).first();
      await retry.waitFor({ timeout: 40_000 });
      down = false;
      const before = settings;
      await retry.click();
      await page.getByRole('link', { name: 'Node Developer', exact: true }).first().waitFor();
      assert.ok(settings > before, 'the settings were asked for again');
    } finally {
      await page.unroute(scan, gate);
      await page.unroute(list, gate);
    }
  });

  test('hostile and very long text: nothing runs, everything is shown as text, and no page gets wider than a phone', async () => {
    const evil = '<img src=x onerror="window.hit=1"><script>window.hit=1</script>"\'`${7*7}{{7*7}}';
    const long = `${'W'.repeat(180)} مرحبا بالعالم 👩🏽‍💻`;
    const big = `${evil}\n${'Lorem ipsum '.repeat(1500)}\n${'x'.repeat(900)}`;
    const put = async (path, body) => (await call(page, WEB, 'POST', path, body)).status;
    const made = {
      job: await api('POST', '/jobs/import', { title: long, company: evil, location: long.slice(0, 150), description: big }),
      app: await api('POST', '/applications', { title: evil, company: long.slice(0, 150), notes: big.slice(0, 4000), status: 'shortlisted' }),
      contact: await api('POST', '/contacts', { name: long.slice(0, 110), company: evil, category: 'recruiter', notes: evil }),
      company: await api('POST', '/companies', { name: evil.slice(0, 100), notes: big.slice(0, 3000) }),
      entry: await put('/journal', { kind: 'task', date: new Date().toISOString().slice(0, 10), text: `${evil} ${'y'.repeat(600)}` }),
      win: await api('POST', '/achievements', { title: evil, actions: ['z'.repeat(400)] }),
      goal: await put('/goals', { title: long, horizon: 'quarter' }),
      tpl: await put('/templates', { name: long.slice(0, 90), channel: 'email', subject: evil, body: big.slice(0, 3000) }),
      skill: await api('POST', '/profile/items', { type: 'skill', title: `${'S'.repeat(90)}` }),
      proj: await api('POST', '/profile/items', { type: 'project', title: long, bullets: [evil], url: 'https://a.example/' }),
    };
    // An address that is code is refused.
    assert.equal(await put('/jobs/import', { title: 'x', company: 'y', description: 'z'.repeat(50), url: 'javascript:alert(1)' }), 400);
    const id = (o) => o.id ?? o._id ?? o.job?._id ?? o.application?._id;
    await page.setViewportSize({ width: 390, height: 844 });
    const wide = [];
    for (const path of ['/dashboard', '/jobs?minScore=0', `/job/${id(made.job)}`, '/applications', `/applications/${id(made.app)}`, '/contacts', `/contacts/${id(made.contact)}`, '/companies', `/companies/${id(made.company)}`, '/journal', '/evidence', `/evidence/${id(made.win)}`, '/goals', '/templates', '/skills', '/timeline', '/profile', '/portfolio', '/inbox?view=all', '/resume-studio', '/matches?minScore=0', '/reports', '/notifications', '/freelance', `/email?applicationId=${id(made.app)}`, `/messages?applicationId=${id(made.app)}`]) {
      await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      if (w > 390) wide.push(`${path.replace(/[a-f0-9]{24}/, ':id')} ${w} ${await page.evaluate(() => { const r = document.createRange(); const w = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT); const o = []; for (let n; (n = w.nextNode()); ) { r.selectNodeContents(n); if (r.getBoundingClientRect().right > 391 && !n.parentElement.closest('.overflow-x-auto')) o.push(`${n.parentElement.tagName}.${String(n.parentElement.className).slice(0, 60)} “${n.data.slice(0, 15)}”`); } return o.slice(0, 3).join(' | '); })}`);
      assert.equal(await page.evaluate(() => window.hit), undefined, `code ran on ${path}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.deepEqual(wide, []);
    // As text it is all there.
    await page.goto(`${WEB}/companies/${id(made.company)}`);
    await page.getByRole('heading', { level: 1 }).getByText('<img src=x onerror=').waitFor();
    // Longer than the limit: refused with the field and the reason, never cut silently.
    const refused = await call(page, WEB, 'POST', '/contacts', { name: 'n'.repeat(5000), category: 'recruiter' });
    assert.equal(refused.status, 400);
    assert.match(JSON.stringify(refused.body), /name/);
  });

  test('two tabs: a change in one shows in the other when you go there, and a decision counts once', async () => {
    const two = await page.context().newPage();
    two.on('dialog', (d) => void d.accept());
    two.setDefaultTimeout(15000);
    const made = await api('POST', '/applications', { title: 'Tab Tester', company: 'FIXTURE Twin', status: 'shortlisted' });
    await page.goto(`${WEB}/applications/${made._id}`);
    await page.getByLabel('Notes').fill('FIXTURE typed in the first tab');
    await two.goto(`${WEB}/applications/${made._id}`);
    await two.getByLabel('Status', { exact: true }).selectOption('assessment');
    await toast('Status updated', two).waitFor();
    // Back in the first tab: the new status, and the text that was being typed.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    await page.waitForFunction(() => document.querySelector('select[aria-label="Status"]')?.value === 'assessment');
    assert.equal(await page.getByLabel('Notes').inputValue(), 'FIXTURE typed in the first tab');
    // The same request decided in both tabs: one email.
    const mail = await api('POST', '/email/preview', { to: 'twin@example.com', subject: 'FIXTURE once', body: 'Only once.', attachmentIds: [] });
    const n = mails().length;
    await Promise.all([page.goto(`${WEB}/approvals?open=${mail.approval.id}`), two.goto(`${WEB}/approvals?open=${mail.approval.id}`)]);
    const yes = (p) => button(/^Approve\b/, p.getByRole('main')).last();
    await Promise.all([yes(page).waitFor(), yes(two).waitFor()]);
    await Promise.all([yes(page).click(), yes(two).click()]);
    for (let i = 0; i < 60 && mails().length === n; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(500);
    assert.equal(mails().length, n + 1);
    await two.close();
  });
});
