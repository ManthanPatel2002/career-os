// Browser end-to-end tests for applying and communicating: the Apply page, templates, approvals, planned emails,
// the outreach inbox, reading answers from Gmail, the board and the resume studio.
// Google is a FAKE (fake-google.cjs); all people, jobs and addresses are FIXTURES. No request leaves this machine.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { call, register, toastOf, useStack } from './harness.mjs';

const google = mkdtempSync(join(tmpdir(), 'careeros-fake-google-'));
const x = useStack('communicate', 3, { env: { NODE_OPTIONS: `--require ${join(import.meta.dirname, 'fake-google.cjs')}`, FAKE_GOOGLE_DIR: google, GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture' } });
const { WEB, OWNER } = x;
let page;
const jobs = {};
const toast = (text) => toastOf(page, text);
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const mails = () => (existsSync(join(google, 'sent.jsonl')) ? readFileSync(join(google, 'sent.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const importJob = (title, company, more = {}) => api('POST', '/jobs/import', { title, company, location: 'Remote', description: `${company} looks for a ${title}. We need React, Node.js and MongoDB.`, url: `https://jobs.example/${title.replace(/\W+/g, '-')}`, ...more });
const applyTo = async (id, query = '') => { await page.goto(`${WEB}/apply?jobId=${id}${query}`); await page.waitForURL(/\/apply\/[a-f0-9]{24}/); };
const appliedCount = async () => (await api('GET', '/applications?limit=100')).items.filter((a) => a.status === 'applied').length;

describe('Applying and communicating', () => {
  before(async () => {
    ({ page } = x);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: WEB });
    // Google's own sign-in page is not opened: it answers at once with the permission that was asked for.
    await page.context().route('https://accounts.google.com/**', (r) => {
      const u = new URL(r.request().url());
      const code = u.searchParams.get('scope').includes('gmail.readonly') ? 'read' : 'send';
      return r.fulfill({ status: 302, headers: { location: `${WEB}/api/v1/email/gmail/callback?code=${code}&state=${u.searchParams.get('state')}` } });
    });
    await page.context().route('https://www.linkedin.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>FIXTURE LinkedIn</title>' }));
    await register(page, WEB, OWNER, true);
    await api('PUT', '/profile', { fullName: 'FIXTURE Owner', headline: 'Full-stack developer', email: 'owner@gmail.example', phone: '+00 000 000', location: 'Leeds' });
    for (const title of ['React.js', 'Node.js', 'MongoDB']) await api('POST', '/profile/items', { type: 'skill', title });
    await api('POST', '/profile/items', { type: 'project', title: 'FIXTURE Booking app', technologies: ['React.js', 'Node.js'], bullets: ['Built the booking flow.'] });
    jobs.mail = await importJob('React Developer', 'FIXTURE Alpha', { description: 'FIXTURE Alpha looks for a React Developer. We need React, Node.js and MongoDB. Send your resume to hr@alpha.example.' });
    jobs.linkedin = await importJob('Node Developer', 'FIXTURE Beta');
    jobs.later = await importJob('Web Developer', 'FIXTURE Gamma', { description: 'FIXTURE Gamma needs React and Kubernetes. Apply by email: send your CV to jobs@gamma.example.' });
  });
  after(() => rmSync(google, { recursive: true, force: true }));

  test('resume studio: first version, keywords from real jobs, approve, export, tailor for a job', async () => {
    await page.goto(`${WEB}/resume-studio`);
    await button('Create master resume').click();
    const card = page.getByRole('list', { name: 'Your resumes' }).getByRole('listitem').first();
    await card.getByText('Draft', { exact: true }).waitFor();
    await card.getByText('Default', { exact: true }).waitFor();
    await card.getByRole('link', { name: 'Not checked yet' }).click();
    await page.waitForURL(/panel=check/);
    await button(/Review$/).click();
    await button('Approve').click();
    await page.getByRole('heading', { name: 'This resume is approved' }).waitFor();
    await page.getByRole('link', { name: /All resumes/ }).click();
    await card.getByText('Approved', { exact: true }).waitFor();
    // The bars count the saved jobs; a skill the resume does not show is marked, never added.
    await page.getByText(/How many of your 3 best open jobs ask for each skill/).waitFor();
    assert.match(await page.getByRole('row').filter({ hasText: 'Kubernetes' }).last().textContent(), /1Missing$/);
    assert.match(await page.getByRole('row').filter({ hasText: /^React/ }).last().textContent(), /3Has it$/);
    await card.getByRole('button', { name: /^Download/ }).click();
    const [file] = await Promise.all([page.waitForEvent('download'), button('Plain text for portals', dialog()).click()]);
    assert.match(readFileSync(await file.path(), 'utf8'), /FIXTURE Owner[\s\S]*Booking app/);
    await page.keyboard.press('Escape');
    await button('Tailor for a job').click();
    await dialog().getByRole('button', { name: /Node Developer/ }).click();
    await toast('Tailored version made').waitFor();
    await page.waitForURL(/resume-studio\/[a-f0-9]{24}/);
    await page.getByText('Draft', { exact: true }).first().waitFor();
    await page.getByRole('link', { name: /All resumes/ }).click();
    await page.getByRole('listitem').filter({ hasText: 'Node Developer, FIXTURE Beta' }).getByText('Draft', { exact: true }).waitFor();
  });

  test('without Gmail nothing can be sent from CareerOS; connecting asks for sending only', async () => {
    await applyTo(jobs.mail.id);
    await page.getByText('Gmail is not connected, so CareerOS cannot send this for you.').waitFor();
    assert.equal(await button(/Approve & send/).count(), 0);
    await page.goto(`${WEB}/integrations?tab=accounts`);
    await page.waitForURL(/\/accounts/);
    const card = page.getByTestId('account-gmail');
    await button('Connect', card).click();
    await dialog().getByText(/cannot read your inbox/).waitFor();
    await button('Connect Gmail', dialog()).click();
    await toast('Gmail connected').waitFor();
    await dialog().getByText('Connected as owner@gmail.example').waitFor();
    await dialog().getByText('Read answers to your job emails').getByText('off').waitFor();
    await page.keyboard.press('Escape');
    await card.getByText('Sends the emails you approve').waitFor();
  });

  test('apply by email: draft from the profile, exact preview, rejected first, then sent once and recorded', async () => {
    await applyTo(jobs.mail.id);
    const text = page.getByLabel('Message', { exact: true });
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="Message"]')?.value.includes('React Developer'));
    assert.equal(await page.getByLabel('To', { exact: true }).inputValue(), 'hr@alpha.example');
    // An open [bracket] stops the send button.
    const draft = await text.inputValue();
    await text.fill(`${draft}\n[your salary wish]`);
    await page.getByText(/Still needs your input: \[your salary wish\]/).waitFor();
    assert.equal(await button(/Approve & send/).isDisabled(), true);
    await text.fill(`${draft}\nFIXTURE last line`);
    await button(/Approve & send/).click();
    await dialog().getByText(/FIXTURE last line/).first().waitFor();
    await dialog().getByText('hr@alpha.example').first().waitFor();
    await button('Reject', dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    assert.equal(mails().length, 0);
    assert.equal(await appliedCount(), 0);
    // The text is still there. Two quick clicks send one email.
    assert.match(await text.inputValue(), /FIXTURE last line/);
    await button(/Approve & send/).click();
    await dialog().getByRole('button', { name: /^(Approve|Send)/ }).dblclick();
    await page.getByText(/You applied on/).first().waitFor();
    assert.equal(mails().length, 1);
    assert.equal(await toast('already decided').count(), 0);
    assert.match(mails()[0].raw, /^To: hr@alpha\.example/m);
    assert.match(mails()[0].raw, /application\/pdf/);
    assert.equal(await appliedCount(), 1);
    await page.goto(`${WEB}/applications`);
    const card = page.getByRole('region', { name: 'Applied, 1' });
    await card.getByText('Email · confirmed').waitFor();
    await card.getByText(/^Follow up /).waitFor();
  });

  test('a planned email: approved for a time, shown, cancelled; nothing goes out', async () => {
    await applyTo(jobs.later.id);
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="Message"]')?.value.includes('Web Developer'));
    await button('Schedule').click();
    await button('Tomorrow 09:30', dialog()).click();
    await button('Next: check and approve', dialog()).click();
    await dialog().getByText('jobs@gamma.example').first().waitFor();
    await dialog().getByRole('button', { name: /^(Approve|Schedule)/ }).click();
    await dialog().waitFor({ state: 'detached' });
    await page.goto(`${WEB}/inbox?view=sent`);
    const planned = page.getByRole('region', { name: 'Planned emails' });
    await planned.getByText(/To jobs@gamma\.example .*09:30/).waitFor();
    await button('Cancel', planned).click();
    await toast('It will not be sent').waitFor();
    await planned.waitFor({ state: 'detached' });
    assert.equal(mails().length, 1);
    assert.equal(await appliedCount(), 1);
  });

  test('approvals: edit the waiting email, reject it, and prepare it again from the history', async () => {
    const r = await api('POST', '/email/preview', { to: 'someone@delta.example', subject: 'FIXTURE question', body: 'FIXTURE first text', attachmentIds: [] });
    assert.ok(r.approval ?? r.id ?? r.approvalId);
    await page.goto(`${WEB}/approvals`);
    await page.getByText('FIXTURE first text').first().waitFor();
    await button('Edit').click();
    await page.getByLabel(/^(Message|Text)/).fill('FIXTURE second text');
    await button(/^Save/).click();
    await page.getByText('FIXTURE second text').first().waitFor();
    // The old text is no longer waiting: one request, with the new text.
    await page.getByRole('tab', { name: /Waiting 1$|Waiting\s*1/ }).waitFor();
    await button('Reject').click();
    await toast('Nothing was sent').waitFor();
    await page.getByText('Nothing is waiting for you').waitFor();
    await page.goto(`${WEB}/approvals?view=history`);
    await button('Prepare again').click();
    await toast('It waits for your approval').waitFor();
    await page.getByRole('tab', { name: /Waiting\s*1/ }).waitFor();
    await button('Reject').click();
    await toast('Nothing was sent').waitFor();
    assert.equal(mails().length, 1);
  });

  test('templates: my own text, filled for a job, unknown facts stay in brackets', async () => {
    await page.goto(`${WEB}/templates`);
    await button('New template').click();
    await dialog().getByLabel(/^Name/).fill('FIXTURE short hello');
    await dialog().getByLabel(/^Channel/).selectOption('linkedin_message');
    await dialog().getByLabel(/^Text/).fill('Hi [Recruiter name], I saw the [Job title] role at [Company]. [One line of your own]');
    await button('Save template', dialog()).click();
    await toast('Template saved').waitFor();
    await page.getByRole('heading', { name: 'FIXTURE short hello' }).waitFor();
    await page.getByText('Not used yet').first().waitFor();
    await button('Use for a job').click();
    await dialog().getByRole('button', { name: /Node Developer/ }).click();
    await page.waitForURL(/\/apply\/[a-f0-9]{24}/);
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="Message"]')?.value.includes('I saw the Node Developer role at FIXTURE Beta.'));
    const text = page.getByLabel('Message', { exact: true });
    assert.match(await text.inputValue(), /\[One line of your own\]/);
    // LinkedIn: copied and opened, and it counts only after the person says so.
    await text.fill('Hi, I saw the Node Developer role at FIXTURE Beta.');
    await button(/Copy & open LinkedIn/).click();
    await dialog().getByText(/CareerOS cannot see it, so only you can say so/).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Hi, I saw the Node Developer role at FIXTURE Beta.');
    await button('Not yet', dialog()).click();
    assert.equal(await appliedCount(), 1);
    await button('I sent it').click();
    await button('Yes, I sent it', dialog()).click();
    await page.getByText(/You applied on/).first().waitFor();
    assert.equal(await appliedCount(), 2);
    await page.goto(`${WEB}/applications`);
    await page.getByRole('region', { name: 'Applied, 2' }).getByText('LinkedIn · you confirmed').waitFor();
    await page.goto(`${WEB}/templates`);
    await button(/FIXTURE short hello.*Used 1 time.*0 of 1/s).waitFor();
  });

  test('outreach inbox: an answer I add, a suggested reply, and settled when I confirm it', async () => {
    await page.goto(`${WEB}/inbox`);
    await button('Add a message you received').click();
    await dialog().getByLabel(/^Who wrote it/).fill('FIXTURE Nadia Karim');
    await dialog().getByLabel(/^Company/).fill('FIXTURE Epsilon');
    await dialog().getByLabel(/^Their message/).fill('Thanks for your message. What is your notice period and when are you free for a call?');
    await button('Save message', dialog()).click();
    await page.getByRole('heading', { name: /FIXTURE Epsilon/ }).waitFor();
    await page.getByRole('tab', { name: /Needs reply\s*1/ }).waitFor();
    const nav = page.getByRole('navigation', { name: 'Main' });
    assert.match(await nav.getByRole('link', { name: /Email & messages/ }).textContent(), /1/);
    // The suggestion asks for what the profile does not say, and invents nothing.
    assert.match(await page.getByLabel('Your answer').inputValue(), /\[/);
    await page.getByLabel('Your answer').fill('One month. I am free on Tuesday.');
    await button(/Copy & open LinkedIn/).click();
    await button('Yes, I sent it', dialog()).click();
    await toast('Recorded as sent by you').waitFor();
    await page.getByRole('tab', { name: /Needs reply\s*0/ }).waitFor();
    await page.goto(`${WEB}/inbox?view=all`);
    await button(/FIXTURE Epsilon/).click();
    await page.getByLabel('Messages', { exact: true }).getByText('One month. I am free on Tuesday.').waitFor();
  });

  test('reading answers from Gmail: off until allowed, then only the conversation CareerOS started', async () => {
    const mail = (id, threadId, from, body) => ({ id, threadId, from, subject: 'Re: your application', body, at: Date.now() });
    writeFileSync(join(google, 'mailbox.json'), JSON.stringify([mail('r1', mails()[0].threadId, 'FIXTURE HR <hr@alpha.example>', 'We would like to invite you to an interview. Are you free on Friday?'), mail('p1', 'private', 'A friend <friend@home.example>', 'FIXTURE private note')]));
    await page.goto(`${WEB}/inbox`);
    assert.equal(await button('Check Gmail').count(), 0);
    await page.getByRole('link', { name: 'switch on reading answers' }).click();
    await page.getByText(/Google gives this permission for your whole mailbox/).waitFor();
    await button('Allow in Google').click();
    await toast('Gmail connected').waitFor();
    await button('Switch off').waitFor();
    await page.goto(`${WEB}/inbox`);
    await button('Check Gmail').click();
    await toast('Checked Gmail for answers').waitFor();
    await page.getByRole('tab', { name: /Needs reply\s*1/ }).waitFor();
    await page.getByRole('heading', { name: /FIXTURE Alpha · React Developer/ }).waitFor();
    await page.getByText('We would like to invite you to an interview').last().waitFor();
    assert.equal(await page.getByText('FIXTURE private note').count(), 0);
    // The answer goes into the same conversation, after one more look.
    await page.getByLabel('Your answer').fill('Friday works for me.');
    await button(/^Approve & send/).click();
    await dialog().getByRole('button', { name: /^(Approve|Send)/ }).click();
    await page.getByRole('tab', { name: /Needs reply\s*0/ }).waitFor();
    assert.equal(mails().length, 2);
    assert.equal(mails()[1].threadId, mails()[0].threadId);
    await page.goto(`${WEB}/accounts?open=gmail`);
    await button('Switch off').click();
    await button('Switch on').waitFor();
  });

  test('phone: the six screens fit the width, and a conversation opens and closes', async () => {
    const phone = await x.browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
    const p = await phone.newPage();
    p.setDefaultTimeout(15000);
    const session = (await api('GET', '/apply/sessions'))[0].id;
    for (const path of ['/applications', `/apply/${session}`, '/inbox?view=all', '/templates', '/approvals?view=history', '/resume-studio']) {
      await p.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      assert.ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, `${path} is wider than the screen`);
    }
    await p.goto(`${WEB}/inbox?view=all`);
    await p.getByRole('button', { name: /FIXTURE Alpha/ }).click();
    await p.getByLabel('Your answer').waitFor();
    await p.getByRole('button', { name: '← All conversations' }).click();
    await p.getByRole('button', { name: /FIXTURE Epsilon/ }).waitFor();
    await phone.close();
  });
});
