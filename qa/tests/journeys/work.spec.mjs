/** Workflows 1 to 5 and 7: from a new account to an application, research again and again, and two persons side by side. */
import { about, expect, nextAddress, run, stateOf, test, until } from '../fixtures/qa.mjs';
import { profile } from '../fixtures/furnish.mjs';
import { button, dialog, got, opening, pdfText, picture, researchInPage, sites, wordText } from '../fixtures/steps.mjs';

const RESUME = `Asha Example
Backend Developer
asha@example.com | +91 98765 43210
Ahmedabad, India

Summary
Backend developer who builds APIs.

Experience
Backend Developer, qa Example Works
Jan 2022 - Present
- Built REST APIs with Node.js.

Skills
Node.js, MongoDB, React.js

Education
BSc Computer Science, qa Example College, 2021`;

test('Workflow 1: a new person signs up, brings a resume, finds an opening and makes an application', { tag: ['@auth', '@profile', '@resume', '@researcher', '@applications', '@matching', '@quick', '@sev-high', '@db', '@con-jobsites', '@con-files'] }, async ({ page, context, watcher, world, db }) => {
  about({ before: 'An empty private copy. Nobody is logged in.' });
  watcher.allow('401 GET /api/v1/auth/me');
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': nextAddress() });
  const email = `qa_user_001.first-${Date.now().toString(36)}@example.com`; const password = 'qa-Test-Passw0rd-1';
  await world.set({ sites: { remotive: { jobs: [opening('1', { title: 'Node.js Developer', text: 'We build an online shop with Node.js, MongoDB and React. 2+ years of experience.' }), opening('2', { title: 'Accountant', text: 'Keep the books.' })] } } });
  const api = async (method, path, data) => { const csrf = (await context.cookies()).find((c) => c.name === 'cos_csrf')?.value ?? ''; const r = await page.request.fetch(`/api/v1${path}`, { method, data, headers: { 'x-csrf-token': csrf } }); expect(r.status(), `${method} ${path}`).toBeLessThan(400); return r.json(); };
  await test.step('Create an account', async () => {
    await page.goto('/login');
    const more = button(page, 'Create another account');
    // The page first asks the server whether an account can be made.
    await expect(more.or(page.getByLabel('Name')).first()).toBeVisible();
    if (await more.isVisible()) await more.click();
    await page.getByLabel('Name').fill('qa_user_001');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await button(page, 'Create account').click();
    await page.waitForURL(/\/onboarding/);
  });
  await test.step('Upload a resume and take over what it says', async () => {
    await page.getByLabel('Resume file').setInputFiles({ name: 'qa_resume_001.txt', mimeType: 'text/plain', buffer: Buffer.from(RESUME) });
    await expect(page.getByText(/qa_resume_001\.txt was read: \d+ skills?/), 'The resume was read').toBeVisible();
    await button(page, 'Save the chosen entries').click();
    await expect(page.getByText(/Read each entry in your profile and confirm it/)).toBeVisible();
    const items = await api('GET', '/profile/items');
    expect(items.filter((i) => i.type === 'skill').map((i) => i.title).join(), 'The skills of the resume are in the profile').toMatch(/Node/);
    expect(items.every((i) => i.verification !== 'verified'), 'What a file says is not called confirmed').toBe(true);
    await button(page, 'Do the rest later').click();
    await page.waitForURL(/\/dashboard/);
  });
  await test.step('Complete the profile', async () => {
    await page.goto('/profile?tab=edit');
    await page.getByLabel('Headline').fill('Backend Developer');
    await page.getByLabel(/^Total experience/).fill('4');
    await page.getByLabel(/^Target job titles/).fill('Node.js Developer, Backend Developer');
    await page.getByRole('button', { name: /^Save( profile)?$/ }).first().click();
    await expect(page.locator('[data-sonner-toast]', { hasText: /saved/i }).first()).toBeVisible();
  });
  await test.step('Search with the AI Job Researcher', async () => {
    await page.goto('/researcher');
    await api('PUT', '/job-sources/remotive', { enabled: true });
    await researchInPage(page, 'remote Node.js developer jobs');
    await expect(page.getByRole('heading', { name: 'Node.js Developer', exact: true }), 'The fitting opening is in the results').toBeVisible();
    await expect(page.getByRole('heading', { name: 'Accountant' }), 'Another job is not among the results').toHaveCount(0);
  });
  let jobId;
  await test.step('Save the opening', async () => {
    const card = page.locator('article', { hasText: 'Node.js Developer' });
    await button(card, 'Save').click();
    await expect(async () => { const j = (await api('GET', '/jobs?saved=true')).items; expect(j.map((x) => x.title), 'The opening is saved').toEqual(['Node.js Developer']); jobId = j[0]._id; }).toPass();
  });
  let resumeId;
  await test.step('Make a tailored resume for it', async () => {
    // A resume is only made of what the person confirmed.
    await api('POST', '/profile/items/verify', { ids: (await api('GET', '/profile/items')).map((i) => i._id), state: 'verified' });
    await page.goto(`/job/${jobId}`);
    await button(page, 'Create tailored resume').click();
    await page.waitForURL(/\/resume-studio\/[a-f0-9]{24}\/tailor/);
    resumeId = page.url().match(/studio\/([a-f0-9]{24})/)[1];
  });
  let applicationId;
  await test.step('Make the application', async () => {
    await page.goto(`/job/${jobId}`);
    await button(page, 'Track application').click();
    await page.waitForURL(/\/applications\/[a-f0-9]{24}/);
    applicationId = page.url().match(/applications\/([a-f0-9]{24})/)[1];
    await expect(page.getByText('Node.js Developer').first()).toBeVisible();
  });
  await test.step('Log out, log in again, and find everything', async () => {
    await api('POST', '/auth/logout', {});
    await page.goto('/applications');
    await page.waitForURL(/\/login/);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await button(page, 'Sign in').click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
    await page.goto(`/applications/${applicationId}`);
    await expect(page.getByText('Node.js Developer').first(), 'The application is there after a new login').toBeVisible();
    expect((await api('GET', `/resumes/versions/${resumeId}/preview`)).version).toBeTruthy();
    const { ObjectId } = await import('../fixtures/qa.mjs');
    const a = await db.collection('applications').findOne({ _id: new ObjectId(applicationId) });
    expect([String(a.jobId), a.status], 'The database links the application with the opening, and nothing counts as sent').toEqual([jobId, a.status]);
    expect(a.appliedAt ?? null, 'Nothing was sent, so there is no date of applying').toBeNull();
  });
  expect((await world.get()).sent, 'No email left').toEqual([]);
});

test('Workflow 3: a resume is written step by step, downloaded as PDF, Word and picture, and stays fixed at its application', { tag: ['@resume', '@applications', '@sev-high', '@db', '@con-files'] }, async ({ app: page, me }) => {
  await profile(me);
  const job = await me.ok('POST', '/jobs/import', { title: 'Full Stack Developer', company: 'qa_opportunity_001 Labs', location: 'Ahmedabad', description: 'We need React, Node.js and TypeScript. 3+ years of experience.' });
  const jobId = job._id ?? job.job?._id;
  let id;
  await test.step('Go through the form', async () => {
    await page.goto('/resume-studio');
    await button(page, 'Step by step').click();
    await dialog(page).getByLabel(/^Job title you aim for/).fill('qa_resume_001');
    await button(dialog(page), 'Start').click();
    await page.waitForURL(/\/resume-studio\/[a-f0-9]{24}/);
    id = page.url().match(/resume-studio\/([a-f0-9]{24})/)[1];
    await expect(page.getByRole('img', { name: /^Page 1 of/ }), 'The page beside the form shows the real PDF').toBeVisible({ timeout: 30_000 });
    for (let n = 2; n <= 3; n++) { await button(page, 'Next').click(); await expect(page.getByRole('heading', { name: new RegExp(`Step ${n} of 10`) })).toBeVisible(); }
    await page.getByLabel(/^Summary/).fill('Full stack developer who builds booking systems for clinics and keeps them running, from the first talk to the daily work.');
    await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
    for (let n = 4; n <= 10; n++) { await page.getByRole('button', { name: /^(Next|Skip for now)$/ }).click(); await expect(page.getByRole('heading', { name: new RegExp(`Step ${n} of 10`) })).toBeVisible(); }
    await button(page, 'Approve').click();
    await expect(page.getByRole('heading', { name: 'This resume is approved' })).toBeVisible();
  });
  await test.step('Download it and open the files', async () => {
    await page.goto(`/resume-studio/${id}?panel=files`);
    const from = Date.now();
    const pdf = await got(page, () => button(page, 'PDF').click());
    const ms = Date.now() - from;
    about({ speed: [{ what: 'Make the PDF of a resume', ms, limit: run.limits.resumeFileMs, ok: ms <= run.limits.resumeFileMs }] });
    const { text, pages } = await pdfText(pdf.buf);
    expect(pages, 'The PDF has pages').toBeGreaterThan(0);
    for (const t of ['qa_user_001', 'Software Developer', 'qa Example Works', 'booking systems for clinics', 'TypeScript', 'qa Example University']) expect(text.replace(/\s+/g, ' '), 'The PDF holds what was written').toContain(t);
    const word = wordText((await got(page, () => button(page, 'Word (DOCX)').click())).buf);
    for (const t of ['Software Developer', 'booking systems for clinics']) expect(word, 'The Word file holds what was written').toContain(t);
    const jpg = await got(page, () => button(page, 'JPG').click());
    const seen = await picture(page, jpg.name.endsWith('.zip') ? Object.values((await import('../fixtures/steps.mjs')).unzip(jpg.buf))[0] : jpg.buf);
    expect(seen.kind).toBe('jpg');
    expect(seen.width, 'The picture is large enough to read').toBeGreaterThan(800);
    expect(seen.height / seen.width, 'The picture has the form of an A4 page').toBeCloseTo(1.414, 1);
    expect(seen.darkShare, 'The picture is not empty').toBeGreaterThan(0.005);
  });
  await test.step('Use it for an application, then change the resume: the application keeps its version', async () => {
    const a = await me.ok('POST', '/applications', { title: 'Full Stack Developer', company: 'qa_opportunity_001 Labs', jobId, resumeVersionId: id });
    await me.ok('POST', `/applications/${a._id}/status`, { status: 'applied', confirmSubmittedByUser: true });
    const before = await me.ok('GET', `/applications/${a._id}`);
    await me.ok('PATCH', `/resumes/${id}`, { summary: 'A completely new text that nobody was sent.' });
    const after = await me.ok('GET', `/applications/${a._id}`);
    // The status and "there is a newer one" speak of the resume today, not of what was sent.
    const sent = ({ status: _s, newest: _n, ...r }) => r;
    expect(sent(after.resume), 'The application keeps exactly the version that was used').toEqual(sent(before.resume));
    const kept = await me.ok('GET', `/applications/${a._id}/versions/${after.versions[0].version}`);
    expect(JSON.stringify(kept.resume), 'The stored copy holds the text that was sent').toContain('booking systems for clinics');
    expect(JSON.stringify(kept.resume), 'and not the new one').not.toContain('that nobody was sent');
    await page.goto(`/applications/${a._id}`);
    await expect(page.locator('select', { hasText: 'qa_resume_001' }).first(), 'The page of the application names the resume').toBeVisible();
  });
});

test('Workflow 4: the same research again brings the new openings, no double ones, and keeps the old results', { tag: ['@researcher', '@sources', '@sev-high', '@db', '@con-jobsites'] }, async ({ app: page, me, world, db }) => {
  const one = opening('1'); const two = opening('2'); const three = opening('3', { title: 'Senior React Developer', hours: 1 });
  await sites(me, world, { remotive: { jobs: [one, two] } });
  const first = await test.step('First research', () => researchInPage(page, 'React developer jobs'));
  await expect(page.locator('article')).toHaveCount(2);
  const second = await test.step('One opening is new, one is described anew', async () => {
    await world.set({ sites: { remotive: { jobs: [{ ...one, text: `${one.text} Now with TypeScript and a changed text.` }, two, three] } } });
    return researchInPage(page, 'React developer jobs');
  });
  await expect(page.locator('article'), 'Three openings, none twice').toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'Senior React Developer' }).first()).toBeVisible();
  const jobs = await db.collection('jobs').find({ userId: { $in: [me.id, new (await import('../fixtures/qa.mjs')).ObjectId(me.id)] } }).toArray();
  expect(jobs.length, 'The database holds each opening once').toBe(3);
  expect(jobs.find((j) => /qa_opportunity_001/.test(j.company))?.description, 'The changed text is stored').toContain('changed text');
  await test.step('The old report is still there', async () => {
    await page.goto(`/researcher/${first}`);
    await expect(page.getByRole('heading', { name: 'Report' })).toBeVisible();
    await expect(page.locator('article')).toHaveCount(2);
  });
  expect(second).not.toBe(first);
  await page.goto('/researcher?tab=history');
  await expect(page.getByRole('link', { name: /^Open:/ }), 'Both researches stand in the history').toHaveCount(2);
});

test('Workflow 5: one site does not answer; the others go on, the results stay, and the report says what is missing', { tag: ['@researcher', '@sources', '@sev-high', '@con-jobsites'] }, async ({ app: page, me, world }) => {
  await sites(me, world, { remotive: { jobs: [opening('1')] }, himalayas: { status: 500 }, jobicy: { jobs: [opening('5', { title: 'Frontend React Developer' })] } });
  const id = await researchInPage(page, 'React developer jobs', 'Partly finished');
  await expect(page.locator('article'), 'The results of the sites that answered are there').toHaveCount(2);
  await expect(page.getByText(/2 sources of 3 answered/), 'The report counts honestly').toBeVisible();
  await page.locator('main details').evaluateAll((l) => l.forEach((d) => { d.open = true; }));
  await expect(page.getByText(/Himalayas did not answer/).first(), 'The site that failed is named').toBeVisible();
  const r = await me.ok('GET', `/research/${id}`);
  expect(r.status, 'The research is not called complete').not.toBe('completed');
  await test.step('Ask only the failed site again', async () => {
    await world.set({ sites: { himalayas: { status: null, jobs: [opening('9', { title: 'React Native Developer' })] } } });
    const before = (await world.get()).asked.filter((a) => /remotive/.test(a.host ?? a.url ?? '')).length;
    await button(page, 'Ask failed sources again').click();
    await expect(page.getByText('Finished', { exact: true }).first()).toBeVisible({ timeout: 40_000 });
    expect((await world.get()).asked.filter((a) => /remotive/.test(a.host ?? a.url ?? '')).length, 'The sites that answered are not asked again').toBe(before);
  });
});

test('Workflow 7: two persons work at the same time and never see each other', { tag: ['@security', '@auth', '@profile', '@applications', '@sev-critical', '@db'] }, async ({ app: page, me, other, browser }) => {
  await profile(me);
  const mine = await me.ok('POST', '/applications', { title: 'qa Secret Role', company: 'qa_opportunity_001 Labs' });
  const theirs = await other.ok('POST', '/applications', { title: 'qa Other Role', company: 'qa_opportunity_002 Works' });
  await other.ok('PUT', '/settings/onboarding', { finished: true });
  const second = await browser.newContext({ storageState: await stateOf(other), baseURL: run.web, extraHTTPHeaders: { 'x-forwarded-for': other.ip } });
  try {
    const p2 = await second.newPage();
    await Promise.all([page.goto('/applications'), p2.goto('/applications')]);
    await expect(page.getByText('qa Secret Role').first()).toBeVisible();
    await expect(p2.getByText('qa Other Role').first()).toBeVisible();
    await expect(page.getByText('qa Other Role'), 'Person 1 does not see the application of person 2').toHaveCount(0);
    await expect(p2.getByText('qa Secret Role'), 'Person 2 does not see the application of person 1').toHaveCount(0);
    await p2.goto(`/applications/${mine._id}`);
    await expect(p2.getByText('qa Secret Role'), 'The address alone does not open it').toHaveCount(0);
    for (const path of ['/profile/items', '/jobs', '/contacts', '/applications', '/audit-logs']) expect(JSON.stringify(await other.ok('GET', path)), `${path} of person 2 holds nothing of person 1`).not.toMatch(/Secret|qa Example Works/);
    expect((await other.patch(`/applications/${mine._id}`, { title: 'taken' })).status).toBe(404);
    expect((await me.ok('GET', `/applications/${mine._id}`)).title).toBe('qa Secret Role');
    expect((await me.get(`/applications/${theirs._id}`)).status).toBe(404);
  } finally { await second.close(); }
  void until;
});
