// Browser end-to-end tests for companies, contacts and freelance work: stages and next steps, joining and separating
// contacts, and one proposal from the lead over versions and an approved email to the project and its invoice.
// Google is a FAKE (fake-google.cjs); all people, companies and amounts are FIXTURES. No request leaves this machine.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { call, register, toastOf, useStack } from './harness.mjs';

const google = mkdtempSync(join(tmpdir(), 'careeros-fake-google-'));
const x = useStack('business', 6, { env: { NODE_OPTIONS: `--require ${join(import.meta.dirname, 'fake-google.cjs')}`, FAKE_GOOGLE_DIR: google, FAKE_CLOSED: '1', GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture' } });
const { WEB, OWNER } = x;
let page;
const toast = (text) => toastOf(page, text);
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const mails = () => (existsSync(join(google, 'sent.jsonl')) ? readFileSync(join(google, 'sent.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const column = (name) => page.getByRole('region', { name, exact: true });
const leads = async () => (await api('GET', '/freelance')).items;
const at = (n) => new Date(Date.now() + n * 86_400_000).toISOString();

describe('Companies, contacts and freelance work', () => {
  before(async () => {
    ({ page } = x);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: WEB });
    await page.context().route('https://accounts.google.com/**', (r) => r.fulfill({ status: 302, headers: { location: `${WEB}/api/v1/email/gmail/callback?code=send&state=${new URL(r.request().url()).searchParams.get('state')}` } }));
    await page.context().route('https://post.example/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>FIXTURE post</title>' }));
    await register(page, WEB, OWNER, true);
    await api('PUT', '/profile', { fullName: 'FIXTURE Owner', headline: 'Full-stack developer', email: 'owner@gmail.example' });
    for (const title of ['React.js', 'MongoDB']) await api('POST', '/profile/items', { type: 'skill', title });
  });
  after(() => rmSync(google, { recursive: true, force: true }));

  test('empty pages say what to do and show no numbers that are not there', async () => {
    for (const [path, text] of [['/companies', 'No target companies yet'], ['/contacts', 'No contacts yet'], ['/recruiters', 'No recruiters yet'], ['/freelance', 'No leads yet']]) {
      await page.goto(`${WEB}${path}`);
      await page.getByText(text).first().waitFor();
      assert.equal(await page.getByText(/\d+\s?%/).count(), 0, `${path} shows a percentage without data`);
    }
    await page.getByText('No project is running.').first().waitFor();
  });

  test('companies: the stage tiles count and filter, the next step comes from your own records', async () => {
    const north = await api('POST', '/companies', { name: 'FIXTURE North', industry: 'Logistics' });
    await api('POST', '/companies', { name: 'FIXTURE South' });
    await api('POST', `/companies/${north._id}/stage`, { stage: 'networking' });
    await api('POST', '/contacts', { name: 'FIXTURE Tom', company: 'FIXTURE North', category: 'hiring_manager', nextFollowUpAt: at(-3) });
    await page.goto(`${WEB}/companies`);
    await page.getByRole('row', { name: /FIXTURE North.*Logistics.*Networking.*Follow up: FIXTURE Tom/ }).waitFor();
    const tile = page.getByRole('group', { name: 'Stage' }).getByRole('button', { name: /^Networking/ });
    assert.match(await tile.innerText(), /1/);
    await tile.click();
    await page.getByRole('row', { name: /FIXTURE South/ }).waitFor({ state: 'detached' });
    assert.equal(await tile.getAttribute('aria-pressed'), 'true');
    await tile.click();
    await page.getByRole('row', { name: /FIXTURE South/ }).waitFor();
    assert.equal(await button(/^Compare selected/).isDisabled(), true);
    await page.getByLabel('Compare FIXTURE North').check();
    await page.getByLabel('Compare FIXTURE South').check();
    await button('Compare selected (2)').click();
    await dialog().getByText('FIXTURE South').first().waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'FIXTURE North' }).click();
    await page.getByRole('link', { name: /FIXTURE Tom/ }).first().waitFor();
    await page.getByText('CareerOS does not guess internal team details or private information.').waitFor();
  });

  test('contacts: groups with counts, a follow-up that is due, tags and a logged talk', async () => {
    await api('POST', '/contacts', { name: 'FIXTURE Lena Hoff', company: 'FIXTURE South', category: 'recruiter', email: 'lena@south.example' });
    await page.goto(`${WEB}/contacts`);
    await button('All · 2').waitFor();
    await button('Follow-up due · 1').click();
    await page.getByRole('row', { name: /FIXTURE Tom.*Overdue/ }).waitFor();
    assert.equal(await page.getByRole('row', { name: /Lena/ }).count(), 0);
    await button('All · 2').click();
    await button('Recruiters · 1').click();
    await button('FIXTURE Lena Hoff').click();
    await page.getByRole('heading', { name: 'FIXTURE Lena Hoff' }).waitFor();
    await button('tag').click();
    await page.getByLabel('New tag').fill('warm');
    await page.keyboard.press('Enter');
    await button('Remove tag warm').waitFor();
    await button('Log interaction').click();
    await dialog().getByLabel(/^How/).selectOption('call');
    await dialog().getByLabel('What was said').fill('FIXTURE asked for my notice period');
    await button('Log', dialog()).click();
    await page.getByText('FIXTURE asked for my notice period').waitFor();
    await page.getByRole('row', { name: /Lena.*Today · Call/ }).waitFor();
    await page.getByRole('link', { name: 'Draft reply' }).waitFor();
  });

  test('one person twice: joined only by you, nothing is lost, and undo gives both back', async () => {
    await api('POST', '/contacts', { name: 'FIXTURE Lena Hoff', role: 'Talent partner', category: 'recruiter', phone: '+44 20 0000 0000' });
    await page.goto(`${WEB}/contacts`);
    await button('1 possible duplicate: review').click();
    await button('Review FIXTURE Lena Hoff').click();
    await dialog().getByText(/You can undo this/).waitFor();
    await button('Same person: join them').click();
    await toast('Joined into one contact').waitFor();
    await button('All · 2').waitFor();
    const lena = (await api('GET', '/contacts?q=Lena')).items;
    assert.equal(lena.length, 1);
    const full = await api('GET', `/contacts/${lena[0]._id}`);
    assert.deepEqual([full.email, full.phone, full.role, full.company, full.communications.length], ['lena@south.example', '+44 20 0000 0000', 'Talent partner', 'FIXTURE South', 1]);
    await page.goto(`${WEB}/contacts/${lena[0]._id}`);
    await button('Undo').click();
    await toast('Two contacts again').waitFor();
    assert.equal((await api('GET', '/contacts?q=Lena')).total, 2);
    // “Two different people” is remembered.
    await button('Review merge').click();
    await button('Two different people').click();
    await toast('Noted').waitFor();
    await page.goto(`${WEB}/contacts`);
    await button('All · 3').waitFor();
    await page.getByRole('row', { name: /FIXTURE Tom/ }).waitFor();
    assert.equal(await button(/possible duplicate/).count(), 0);
  });

  test('a new proposal: from a brief to scope, milestones and price, kept in versions', async () => {
    await page.goto(`${WEB}/freelance`);
    await button('New proposal').click();
    await dialog().getByLabel('Title').fill('FIXTURE Orders dashboard');
    await dialog().getByLabel('Client', { exact: true }).fill('FIXTURE Dana');
    await dialog().getByLabel(/^Brief/).fill('We need a login with three roles.\nYou will deliver the source code.\nWe need it asap.');
    await button('Continue', dialog()).click();
    await page.waitForURL(/lead=/);
    const text = page.getByLabel('Proposal text');
    await text.fill('Hello Dana, FIXTURE first text about the orders dashboard you described.');
    await button('Start from the brief').click();
    await page.getByText(/Nothing is stored yet/).waitFor();
    assert.equal(await page.getByLabel(/^What you hand over/).inputValue(), 'You will deliver the source code.');
    assert.equal(await page.getByLabel(/^Your price/).inputValue(), '', 'CareerOS never fills in a price');
    await button('Add milestone').click();
    await page.getByLabel('Milestone 1', { exact: true }).fill('Login online');
    await page.getByLabel('Week of milestone 1').fill('1');
    await page.getByLabel('Payment share of milestone 1').fill('40');
    await button('Add milestone').click();
    await page.getByLabel('Milestone 2', { exact: true }).fill('Dashboard and handover');
    await page.getByLabel('Week of milestone 2').fill('3');
    await page.getByLabel('Payment share of milestone 2').fill('60');
    await page.getByText('Payments add up to 100%').waitFor();
    await page.getByLabel(/^Your price/).fill('2000');
    await page.getByLabel('Currency').selectOption('EUR');
    // Leaving with unsaved work asks first.
    page.once('dialog', (d) => d.dismiss());
    await button(/FIXTURE Orders dashboard/, column('Lead')).click();
    assert.equal(await text.inputValue(), 'Hello Dana, FIXTURE first text about the orders dashboard you described.');
    await button('Save proposal').click();
    await toast('Saved as a new version').waitFor();
    await page.getByText('Draft · v1', { exact: true }).waitFor();
    await page.getByRole('row', { name: /Login online Week 1 40% EUR 800\.00/ }).waitFor();
    await page.getByRole('row', { name: /Total estimate EUR 2,000\.00 100%/ }).waitFor();
    await page.getByText('Draft help only. Not legal or tax advice; check contract terms yourself.').waitFor();

    await button('Edit').click();
    await page.getByLabel(/^Your price/).fill('2500');
    await button('Save proposal').click();
    await page.getByText('Draft · v2', { exact: true }).waitFor();
    await button('Compare with v1').click();
    await dialog().getByLabel('Removed').first().waitFor();
    await dialog().getByText(/2,500/).first().waitFor();
    await page.keyboard.press('Escape');
    const [pdf] = await Promise.all([page.waitForEvent('download'), button('Export PDF').click()]);
    assert.match(readFileSync(await pdf.path()).subarray(0, 5).toString(), /%PDF-/);
  });

  test('two tabs: the older text cannot overwrite the newer one', async () => {
    const [lead] = await leads();
    await button('Edit').click();
    await page.getByLabel('Proposal text').fill('Hello Dana, FIXTURE text from the slower tab.');
    await api('PATCH', `/freelance/${lead._id}`, { proposal: 'Hello Dana, FIXTURE text from the faster tab.' });
    await button('Save proposal').click();
    await page.getByText(/saved somewhere else as v3 while you were writing/).waitFor();
    assert.equal(await page.getByLabel('Proposal text').inputValue(), 'Hello Dana, FIXTURE text from the slower tab.', 'nothing typed is lost');
    assert.match((await api('GET', `/freelance/${lead._id}`)).proposal, /faster tab/);
    await button('Save mine as the newest version').click();
    await page.getByText('Draft · v4', { exact: true }).waitFor();
    const now = await api('GET', `/freelance/${lead._id}`);
    assert.match(now.proposal, /slower tab/);
    assert.deepEqual(now.versions.map((v) => v.v), [4, 3, 2, 1], 'the other text is still there');
  });

  test('sending by email: needs an address and Gmail, rejected first, then sent once with the PDF', async () => {
    await button('Send for my approval').click();
    await dialog().getByText(/Choose the client’s contact on this lead first/).waitFor();
    assert.equal(await button('Continue to my approval').count(), 0);
    await page.keyboard.press('Escape');
    await button('Add them to contacts').click();
    await dialog().getByLabel('Email', { exact: true }).fill('dana@holt.example');
    await button('Save', dialog()).click();
    await page.getByRole('link', { name: 'Open contact' }).waitFor();

    await page.goto(`${WEB}/accounts?open=gmail`);
    await button('Connect Gmail', dialog()).click();
    await toast('Gmail connected').waitFor();
    await page.goto(`${WEB}/freelance`);
    await button('Send for my approval').click();
    await dialog().getByText('FIXTURE Dana, dana@holt.example').waitFor();
    await button('Continue to my approval', dialog()).click();
    await dialog().getByText(/slower tab/).first().waitFor();
    await button('Reject', dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    assert.equal(mails().length, 0);
    assert.notEqual((await leads())[0].status, 'proposal_sent');

    await button('Send for my approval').click();
    await button('Continue to my approval', dialog()).click();
    await dialog().getByText(/slower tab/).first().waitFor();
    await dialog().getByRole('button', { name: /^(Approve|Send)/ }).dblclick();
    await page.getByText('Sent · v4', { exact: true }).waitFor();
    assert.equal(mails().length, 1);
    assert.match(mails()[0].raw, /^To: dana@holt\.example/m);
    assert.match(mails()[0].raw, /application\/pdf/);
    await page.getByText(/A sent proposal is locked/).waitFor();
    assert.equal(await button('Edit').count(), 0);
    await button(/FIXTURE Orders dashboard Sent/, column('Proposal')).waitFor();
  });

  test('a next step stands on the board; a won lead becomes a project with its milestones', async () => {
    await page.getByLabel('Next step', { exact: true }).fill('Call Dana');
    await button('Save').click();
    await toast('Saved').waitFor();
    await button(/FIXTURE Orders dashboard Call Dana/, column('Proposal')).waitFor();
    await button('Negotiating', page.locator('main')).click();
    await button(/FIXTURE Orders dashboard/, column('Negotiation')).waitFor();
    await button('Won', page.locator('main')).click();
    await button(/FIXTURE Orders dashboard/, column('Won / in progress')).waitFor();
    await button('Start project').click();
    assert.equal(await dialog().getByLabel(/^Agreed price/).inputValue(), '2500');
    await button('Start project', dialog()).dblclick();
    await page.waitForURL(/project=/);
    await page.getByRole('heading', { name: 'Needs attention' }).waitFor();
    const work = await api('GET', '/freelance/business');
    assert.equal(work.projects.length, 1, 'two quick clicks start one project');
    const project = await api('GET', `/freelance/projects/${work.projects[0]._id}`);
    assert.deepEqual(project.milestones.map((m) => [m.title, m.amount]), [['Login online', 1000], ['Dashboard and handover', 1500]]);
    assert.deepEqual(project.scope.deliverables, ['You will deliver the source code.']);
  });

  test('beside the board: hours, the next milestone and the invoice of the running project', async () => {
    const [p] = (await api('GET', '/freelance/business')).projects;
    await api('POST', `/freelance/projects/${p._id}/log`, { kind: 'time', date: at(0).slice(0, 10), hours: 6 });
    const inv = await api('POST', '/freelance/invoices', { projectId: p._id, dueDate: at(12).slice(0, 10), lines: [{ label: 'Login online', qty: 1, unitPrice: 1000 }] });
    await page.goto(`${WEB}/freelance`);
    await page.getByText(/Login online due /).waitFor();
    const row = page.getByRole('listitem').filter({ hasText: inv.number });
    await row.getByText('Draft', { exact: true }).waitFor();
    await api('POST', `/freelance/invoices/${inv._id}/sent`, { on: at(0).slice(0, 10), confirmSentByUser: true });
    await page.reload();
    await row.getByText(/^Due /).waitFor();
    await button('Open invoices').click();
    await page.waitForURL(/tab=invoices/);
    await page.getByRole('heading', { name: 'Invoices', exact: true }).first().waitFor();
    await page.getByRole('link', { name: /Freelance CRM/ }).last().click();
    await column('Lead').waitFor();
  });

  test('on a platform you send it yourself; closing and removing a lead keep the others', async () => {
    const made = await api('POST', '/freelance', { title: 'FIXTURE Landing page', client: 'FIXTURE Agency', platform: 'Upwork', url: 'https://post.example/1' });
    await api('PATCH', `/freelance/${made._id}`, { proposal: 'Hello, FIXTURE I can build this landing page.' });
    await page.goto(`${WEB}/freelance?lead=${made._id}`);
    await button('Send for my approval').click();
    const [tab] = await Promise.all([page.context().waitForEvent('page'), button('Copy & open', dialog()).click()]);
    await tab.waitForLoadState();
    assert.equal(tab.url(), 'https://post.example/1');
    await tab.close();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Hello, FIXTURE I can build this landing page.');
    assert.equal((await leads()).find((l) => l._id === made._id).status, 'proposal_ready', 'copying is not sending');
    await button('I submitted this proposal', dialog()).click();
    await toast('Recorded as submitted by you').waitFor();
    await button('Lost', page.locator('main')).click();
    await page.getByText('Closed (1)').click();
    page.once('dialog', (d) => d.accept());
    await button('Remove from pipeline').click();
    await toast('Removed').waitFor();
    assert.deepEqual((await leads()).map((l) => l.title), ['FIXTURE Orders dashboard']);
    assert.equal(mails().length, 1);
  });

  test('another account sees nothing of this', async () => {
    const [lead] = await leads();
    const [person] = (await api('GET', '/contacts')).items;
    const context = await x.browser.newContext();
    const other = await context.newPage();
    await register(other, WEB, { name: 'FIXTURE Other', email: 'other@e2e.local', password: 'E2e-Passw0rd-2027' });
    for (const path of [`/freelance/${lead._id}`, `/contacts/${person._id}`, `/freelance/${lead._id}/proposal/export?format=pdf`]) assert.equal((await call(other, WEB, 'GET', path)).status, 404, path);
    assert.equal((await call(other, WEB, 'GET', '/contacts/summary')).body.total, 0);
    await context.close();
  });

  test('on a phone no page of this part is wider than the screen', async () => {
    const [lead] = await leads();
    const [person] = (await api('GET', '/contacts')).items;
    const [company] = await api('GET', '/companies');
    const context = await x.browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
    const phone = await context.newPage();
    const wide = [];
    for (const path of ['/companies', `/companies/${company._id}`, '/contacts', `/contacts?open=${person._id}`, `/contacts/${person._id}`, '/freelance', `/freelance?lead=${lead._id}`, '/freelance?tab=projects', '/freelance?tab=invoices']) {
      await phone.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      const w = await phone.evaluate(() => document.documentElement.scrollWidth);
      if (w > 390) wide.push(`${path} ${w}`);
    }
    await context.close();
    assert.deepEqual(wide, []);
  });
});
