/** Workflow 2 and 6, and three more of this app: freelance work, interviews, backup. */
import { about, expect, test, until } from '../fixtures/qa.mjs';
import { day, profile } from '../fixtures/furnish.mjs';
import { button, dialog, got, opening, pdfText, researchInPage, sites } from '../fixtures/steps.mjs';

const POST = `We are hiring!
Senior React Developer at Fogwich Labs
Location: Ahmedabad (Hybrid)
Experience: 3-6 years
Skills: React, TypeScript, Node.js
Send your resume to careers@fogwich.example.com`;

test('Workflow 2: from a hiring post to a message for the recruiter; nothing is sent by itself', { tag: ['@social', '@recruiters', '@matching', '@email', '@sev-high', '@db', '@con-gmail'] }, async ({ app: page, me, world, db }) => {
  await profile(me);
  await test.step('Paste a hiring post', async () => {
    await page.goto('/hiring-feed?add=1');
    const form = page.getByRole('dialog', { name: 'Add a post' });
    await form.getByLabel('Text of the post').fill(POST);
    await form.getByText('Who wrote it and when').click();
    await form.getByLabel('Name', { exact: true }).fill('qa_recruiter_001');
    await button(form, 'Read the post').click();
    await expect(page.getByRole('heading', { name: 'Senior React Developer' }), 'The post is understood').toBeVisible();
    await button(page, 'Add to my list').click();
    await expect(page.toast(/1 added to your list/)).toBeVisible();
  });
  const job = (await me.ok('GET', '/jobs?origin=post')).items[0];
  expect(job.score ?? job.match?.score ?? job.matchScore, 'The opening is compared with the profile').toBeGreaterThan(0);
  const person = await until('The contact of the post', async () => (await me.ok('GET', '/contacts?q=qa_recruiter_001')).items[0]);
  await test.step('Open the person', async () => {
    await page.goto(`/contacts/${person._id}`);
    await expect(page.getByRole('heading', { name: 'qa_recruiter_001' }).first()).toBeVisible();
  });
  const draft = await test.step('Write a message and change it', async () => {
    const d = await me.ok('POST', '/messages/drafts', { type: 'recruiter_email', subject: 'Senior React Developer', body: 'First text', recruiterId: person._id, jobId: job._id });
    const id = d._id ?? d.id;
    await me.ok('PATCH', `/outreach/${id}`, { body: 'Changed by hand: I build booking systems with React.' });
    return id;
  });
  const all = JSON.stringify(await me.ok('GET', '/outreach'));
  expect(all, 'The changed text is kept').toContain('Changed by hand');
  const stored = await db.collection('outreaches').findOne({ body: /Changed by hand/ }) ?? await db.collection('outreach').findOne({ body: /Changed by hand/ });
  expect(stored?.sentAt ?? null, `The draft ${draft} is not marked as sent`).toBeNull();
  expect((await world.get()).sent, 'No email left').toEqual([]);
});

test('Workflow 6: the free AI requests are used up; the research goes on, keeps everything and says what waits', { tag: ['@ai', '@researcher', '@sev-high', '@con-openrouter'] }, async ({ app: page, me, world }) => {
  const { key } = await (await world.ai({})).json();
  await me.ok('PUT', '/ai/key', { key });
  await me.ok('POST', '/ai/test', {});
  await sites(me, world, { remotive: { jobs: [opening('1'), opening('2')] } });
  const limit = (await world.get()).openrouter.limit;
  await world.ai({ used: limit });
  const before = (await world.get()).openrouter.asked.length;
  const id = await researchInPage(page, 'React developer jobs');
  await expect(page.locator('article'), 'The openings are there without AI').toHaveCount(2);
  await expect(page.getByText(/2 openings still wait to be read\. The free AI requests of today are used up/), 'The page says what waits').toBeVisible();
  const asked = (await world.get()).openrouter.asked.length - before;
  expect(asked, 'The app does not ask again and again').toBeLessThanOrEqual(3);
  await new Promise((r) => setTimeout(r, 4000));
  expect((await world.get()).openrouter.asked.length - before, 'Nothing goes on asking in the background').toBe(asked);
  expect((await me.ok('GET', `/research/${id}`)).status).toBe('completed');
  expect((await me.ok('GET', '/jobs')).total, 'The openings are stored').toBe(2);
});

test('Workflow 9: freelance work from the post to the paid invoice', { tag: ['@freelance', '@sev-high', '@db', '@con-files'] }, async ({ app: page, me }) => {
  await me.ok('PUT', '/profile', { headline: 'Full stack developer', email: 'qa_user_001@example.com' });
  const main = page.locator('main');
  await test.step('A lead with a proposal', async () => {
    await page.goto('/freelance');
    await button(page, 'New proposal').click();
    await dialog(page).getByLabel('Title').fill('qa_opportunity_003 Orders page');
    await dialog(page).getByLabel('Client', { exact: true }).fill('qa_client_001');
    await dialog(page).getByLabel(/^Brief/).fill('We need a page for orders.\nYou will deliver the source code.');
    await button(dialog(page), 'Continue').click();
    await page.waitForURL(/lead=/);
    await page.getByLabel('Proposal text').fill('Hello, this is a qa proposal about the orders page.');
    await button(page, 'Add milestone').click();
    await page.getByLabel('Milestone 1', { exact: true }).fill('Page online');
    await page.getByLabel('Week of milestone 1').fill('2');
    await page.getByLabel('Payment share of milestone 1').fill('100');
    await page.getByLabel(/^Your price/).fill('2000');
    await page.getByLabel('Currency').selectOption('EUR');
    await button(page, 'Save proposal').click();
    await expect(page.toast('Saved as a new version')).toBeVisible();
  });
  await test.step('Won, and the project starts once', async () => {
    const [lead] = (await me.ok('GET', '/freelance')).items;
    await me.ok('PATCH', `/freelance/${lead._id}`, { status: 'proposal_ready' });
    await page.goto(`/freelance?lead=${lead._id}`);
    // Sent by hand on the platform. The app writes it down only after this click.
    await button(page, 'Send for my approval').click();
    await button(page, 'I submitted this proposal').click();
    await button(main, 'Negotiating').click();
    await button(main, 'Won').click();
    await button(page, 'Start project').click();
    await button(dialog(page), 'Start project').dblclick();
    await page.waitForURL(/project=/);
  });
  const work = await me.ok('GET', '/freelance/business');
  expect(work.projects.length, 'Two quick clicks start one project').toBe(1);
  const project = work.projects[0]._id;
  const inv = await test.step('Invoice, sent, part payment, rest', async () => {
    await me.ok('POST', `/freelance/projects/${project}/log`, { kind: 'time', date: day(), hours: 6 });
    const i = await me.ok('POST', '/freelance/invoices', { projectId: project, dueDate: day(14), lines: [{ label: 'Page online', qty: 1, unitPrice: 2000 }] });
    await me.ok('POST', `/freelance/invoices/${i._id}/sent`, { on: day(), confirmSentByUser: true });
    await me.ok('POST', `/freelance/invoices/${i._id}/payments`, { amount: 500, date: day() });
    const half = (await me.ok('GET', '/freelance/business')).invoices.find((x) => x._id === i._id);
    expect([half.paid ?? half.paidTotal, half.status], 'After 500 of 2,000 the invoice is not paid').not.toContain('paid');
    await me.ok('POST', `/freelance/invoices/${i._id}/payments`, { amount: 1500, date: day() });
    return i;
  });
  await page.goto('/freelance?tab=invoices');
  const row = page.locator('tr, li').filter({ hasText: inv.number }).first();
  await expect(row, 'The page shows the invoice as paid').toContainText('Paid');
  const pdf = await me.get(`/freelance/invoices/${inv._id}/export?format=pdf`);
  if (pdf.status === 200) expect((await pdfText(pdf.bytes)).text.replace(/\s+/g, ' '), 'The invoice names the amount').toMatch(/2,000\.00/);
});

test('Workflow 10: from the application over the interview to the offer', { tag: ['@applications', '@growth', '@dashboard', '@sev-high', '@db'] }, async ({ app: page, me }) => {
  await profile(me);
  const app = await me.ok('POST', '/applications', { title: 'Full Stack Developer', company: 'qa_opportunity_001 Labs' });
  await me.ok('POST', `/applications/${app._id}/status`, { status: 'applied', confirmSubmittedByUser: true });
  await test.step('Write down the interview', async () => {
    await page.goto('/interviews?tab=schedule');
    await button(page, 'Log an interview').first().click();
    const box = dialog(page);
    await box.getByLabel(/^Application/).selectOption({ label: 'Full Stack Developer @ qa_opportunity_001 Labs' });
    await box.getByLabel(/^Type/).selectOption('phone');
    await box.getByLabel(/^When/).fill(`${day(1)}T10:30`);
    await button(box, 'Save').click();
    await expect(page.toast('Interview logged')).toBeVisible();
  });
  await test.step('Home reminds of it', async () => {
    await page.goto('/dashboard');
    await expect(page.getByRole('link', { name: /^Phone interview with qa_opportunity_001 Labs/ })).toBeVisible();
  });
  await test.step('The offer', async () => {
    await me.ok('POST', `/applications/${app._id}/status`, { status: 'offer' });
    await page.goto(`/applications/${app._id}`);
    await expect(page.getByLabel('Status'), 'The page shows the offer').toHaveValue('offer');
  });
  const a = await me.ok('GET', `/applications/${app._id}`);
  expect(a.status).toBe('offer');
  expect(JSON.stringify(a.activity), 'Every step stands in the history').toMatch(/applied.*offer/s);
});

test('Workflow 11: a backup is made, everything is deleted, and the backup brings it back', { tag: ['@integrations', '@sev-critical', '@db', '@con-files'] }, async ({ app: page, me }) => {
  await profile(me);
  await me.ok('POST', '/contacts', { name: 'qa_mentor_001', category: 'mentor', company: 'qa_opportunity_001 Labs' });
  await me.ok('POST', '/applications', { title: 'Full Stack Developer', company: 'qa_opportunity_001 Labs' });
  const settled = () => until('The backup', async () => !(await me.ok('GET', '/backup')).busy, { ms: 40_000 });
  const state = async () => ({ items: (await me.ok('GET', '/profile/items')).map((i) => i.title).sort(), contacts: (await me.ok('GET', '/contacts')).items.map((c) => c.name), applications: (await me.ok('GET', '/applications')).items.map((a) => `${a.title} ${a.status}`) });
  const before = await state();
  await test.step('Back up', async () => {
    await page.goto('/settings?tab=backup');
    await button(page, 'Back up now').click();
    await expect(page.getByRole('status').getByText(/^Backup made: \d+ records/)).toBeVisible({ timeout: 40_000 });
  });
  await test.step('The file is encrypted', async () => {
    await button(page, 'Restore from backup…').click();
    const f = await got(page, () => dialog(page).getByRole('link', { name: /^Download the backup/ }).first().click());
    expect(f.buf.length).toBeGreaterThan(1000);
    for (const plain of ['qa_mentor_001', 'qa Example Works', me.email]) expect(f.buf.includes(plain), 'Nobody can read the backup file without the password').toBe(false);
    await page.keyboard.press('Escape');
  });
  await test.step('Delete everything', async () => {
    await page.goto('/settings?tab=data');
    await button(page, 'Delete everything…').click();
    const box = dialog(page);
    await expect(button(box, 'Delete everything'), 'One click is not enough').toBeDisabled();
    await box.getByLabel('Type DELETE').fill('DELETE');
    await box.getByLabel('Your password').fill(me.password);
    await button(box, 'Delete everything').click();
    await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
    expect((await me.ok('GET', '/profile/items')).length).toBe(0);
  });
  await test.step('Put it back', async () => {
    await page.goto('/settings?tab=backup');
    await button(page, 'Restore from backup…').click();
    const box = dialog(page);
    // The oldest file is the one from before the deletion; deleting made a safety copy too.
    await button(box, 'Restore…').last().click();
    await box.getByLabel('Type RESTORE').fill('RESTORE');
    await box.getByLabel('Your CareerOS password').fill(me.password);
    await button(box, 'Restore this backup').click();
    await expect(box).toHaveCount(0, { timeout: 40_000 });
    await settled();
  });
  expect(await state(), 'Everything is back exactly as before').toEqual(before);
});
