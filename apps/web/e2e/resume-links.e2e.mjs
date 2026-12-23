// Browser end-to-end tests for the connections of a resume: job, application, email, hiring post, contact, who got what.
// All people, companies and texts are FIXTURES. No AI model runs here and no email leaves: a sent one is written into the test database.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ObjectId, call, register, useStack } from './harness.mjs';

const x = useStack('resume-links', 16);
const { WEB, OWNER } = x;
let page;
let jobId;
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const shots = async (p, name) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, `links-${name}.png`), fullPage: true }); };
const axe = async (p) => {
  if (!process.env.AXE_PATH) return;
  await p.waitForTimeout(600); // a message that is still fading in
  await p.addScriptTag({ path: process.env.AXE_PATH });
  const bad = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`));
  assert.deepEqual(bad, []);
};

let general;
let special;
let contact;
let app;
const resume = async (name, skills) => {
  const r = await api('POST', '/resumes', { name });
  await api('PATCH', `/resumes/${r._id}`, { skills });
  await api('POST', `/resumes/${r._id}/approve`);
  return r._id;
};
const phone = async (path, wait, name) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${WEB}${path}`);
  await wait().waitFor();
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} is wider than the phone`);
  await shots(page, `${name}-phone`);
  await page.setViewportSize({ width: 1280, height: 800 });
};

describe('Connections of a resume', () => {
  before(async () => {
    ({ page } = x);
    await register(page, WEB, OWNER, true);
    await api('PUT', '/profile', { fullName: 'FIXTURE Mira Example', headline: 'Nurse', email: 'mira@example.com', location: 'Berlin, Germany' });
    await api('POST', '/profile/items', { type: 'experience', title: 'Head nurse', organization: 'FIXTURE Lake Clinic', startDate: '2019-06', current: true, bullets: ['Planned the rota for 24 people.'] });
    for (const title of ['Microsoft Excel', 'Wound care', 'Triage']) await api('POST', '/profile/items', { type: 'skill', title, verification: 'verified' });
    general = await resume('General', ['Triage']);
    special = await resume('With tools', ['Microsoft Excel', 'Wound care']);
    await api('POST', `/resumes/versions/${general}/default`);
    const j = await api('POST', '/jobs/import', { title: 'Ward manager', company: 'FIXTURE Hill Hospital', location: 'Berlin', description: 'We need Excel, SQL and wound care.', url: 'https://jobs.example.com/ward' });
    jobId = j._id ?? j.job?._id ?? j.id;
    contact = (await api('POST', '/recruiters', { name: 'Dana Fixture', company: 'FIXTURE Hill Hospital', email: 'dana@example.com' }))._id;
  });

  test('job page: the best resume with its reasons, and a tailored one with one click', async () => {
    await page.goto(`${WEB}/job/${jobId}`);
    await page.getByText('Shows 2 of 3 skills that the job asks for').waitFor();
    await page.getByRole('link', { name: 'With tools' }).waitFor();
    await page.getByText('Other resumes (1)').click();
    await page.getByRole('link', { name: 'General' }).waitFor();
    await shots(page, 'job');
    await axe(page);
    await button('Create tailored resume').click();
    await page.waitForURL(/\/resume-studio\/[a-f0-9]{24}\/tailor/);
    const id = page.url().match(/studio\/([a-f0-9]{24})/)[1];
    await phone(`/job/${jobId}`, () => page.getByText('Made for this job').first(), 'job');
    await api('DELETE', `/resumes/${id}`);
  });

  test('application: another resume, or a newer version, only after a question', async () => {
    app = (await api('POST', '/applications', { title: 'Ward manager', company: 'FIXTURE Hill Hospital', jobId, resumeVersionId: general }))._id;
    await page.goto(`${WEB}/applications/${app}`);
    await page.getByText('version 1 is attached').waitFor();
    await page.getByLabel(/Resume version used/).selectOption(special);
    await button('Save').click();
    await dialog().getByText('“General” is attached to this application.').waitFor();
    await shots(page, 'replace');
    await axe(page);
    await button('Keep “General”', dialog()).click();
    assert.equal((await api('GET', `/applications/${app}`)).resume.name, 'General');
    await button('Save').click();
    await button('Replace it', dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    assert.equal((await api('GET', `/applications/${app}`)).resume.name, 'With tools');
    await api('PATCH', `/resumes/${special}`, { headline: 'Senior nurse' });
    await api('POST', `/resumes/${special}/approve`);
    await page.reload();
    await page.getByText('Version 1 of “With tools” stays attached.').waitFor();
    await shots(page, 'application');
    await button('Attach version 2').click();
    await page.getByText('version 2 is attached').waitFor();
  });

  test('Application Assistant: says which resume fits, and asks before it takes the place of another', async () => {
    const s = await api('POST', '/apply/sessions', { jobId });
    await api('POST', `/apply/sessions/${s.id}/resume`, { mode: 'use', resumeVersionId: general });
    await api('PUT', `/apply/sessions/${s.id}/channel`, { channel: 'portal' });
    await page.goto(`${WEB}/apply?jobId=${jobId}`);
    await page.getByText('“With tools” fits this job best').waitFor();
    await shots(page, 'apply');
    await button('Use it').click();
    await button('Replace it', dialog()).click();
    await page.getByText('“With tools” fits this job best').waitFor({ state: 'detached' });
  });

  test('approval of an email: the exact file can be opened before the decision', async () => {
    const p = await api('POST', '/email/preview', { to: 'dana@example.com', subject: 'My application', body: 'Hello Dana.', attachmentIds: [`resume:${special}`] });
    await page.goto(`${WEB}/approvals`);
    const link = page.getByRole('link', { name: /^Open .*\.pdf, version 2$/ }).first();
    if (!(await link.isVisible().catch(() => false))) await page.getByText('My application').first().click();
    await link.waitFor();
    const file = await page.request.get(new URL(await link.getAttribute('href'), WEB).href);
    assert.equal(file.status(), 200);
    assert.match(file.headers()['content-disposition'], /^inline/);
    assert.equal((await file.body()).subarray(0, 4).toString(), '%PDF');
    await page.getByText('Exactly these files are sent.').first().waitFor();
    await shots(page, 'approval');
    await axe(page);
    // As if Gmail had taken it: no email leaves in this test.
    await x.db.collection('email_messages').updateOne({ _id: new ObjectId(p.id) }, { $set: { status: 'sent', sentAt: new Date(), recruiterId: new ObjectId(contact) } });
  });

  test('who got what: in the studio and on the contact', async () => {
    await api('POST', `/applications/${app}/status`, { status: 'applied', confirmSubmittedByUser: true });
    await page.goto(`${WEB}/resume-studio/${special}?panel=sent`);
    const rows = page.getByRole('list', { name: 'Who got it' }).getByRole('listitem');
    await rows.nth(1).waitFor();
    const text = (await rows.allTextContents()).join(' | ');
    assert.match(text, /Ward manager, FIXTURE Hill Hospital/);
    assert.match(text, /Dana Fixture, FIXTURE Hill Hospital.*version 2/);
    await shots(page, 'sent');
    await axe(page);
    await page.goto(`${WEB}/contacts/${contact}`);
    await page.getByRole('heading', { name: 'Resumes they got' }).waitFor();
    await page.getByRole('list', { name: 'Who got it' }).getByRole('link', { name: 'With tools' }).waitFor();
    await shots(page, 'contact');
    await axe(page);
    await phone(`/contacts/${contact}`, () => page.getByRole('list', { name: 'Who got it' }), 'contact');
  });

  test('hiring post: a tailored resume from the post itself, and the best one once it is in the list', async () => {
    const p = await api('POST', '/posts', { text: 'We are hiring a Ward manager at FIXTURE Lake Hospital in Berlin. You need wound care, triage and Excel. Send your resume to jobs@example.com.', authorName: 'Rusk Fixture' });
    await page.goto(`${WEB}/hiring-feed?open=${p.id}`);
    await button('Create tailored resume').first().waitFor();
    await shots(page, 'post');
    await axe(page);
    await button('Create tailored resume').first().click();
    await page.waitForURL(/\/resume-studio\/[a-f0-9]{24}\/tailor/);
    await page.getByText(/Ward manager/).first().waitFor();
    const { created } = await api('POST', `/posts/${p.id}/accept`, {});
    const r = await api('GET', `/jobs/${created[0]}/recommended-resume`);
    assert.ok(r.best.reasons.length > 0);
    await page.goto(`${WEB}/hiring-feed?open=${p.id}`);
    await page.getByRole('heading', { name: 'Resume to send' }).waitFor();
  });
});
