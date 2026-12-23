// Browser end-to-end tests for the resume studio: start page, guided form, autosave, undo, live preview, templates,
// version history, phone. All people, companies and texts are FIXTURES. No AI model runs here.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { call, register, toastOf, useStack } from './harness.mjs';

const x = useStack('resume', 12);
const { WEB, OWNER } = x;
let page;
let id;
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const saved = () => page.getByRole('status').filter({ hasText: 'All changes saved' }).waitFor();
const step = async (name) => { await page.getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: new RegExp(name) }).click(); await page.getByRole('heading', { level: 2, name: new RegExp(name) }).waitFor(); };
const content = async () => (await api('GET', `/resumes/versions/${id}/preview`)).version.content;
/** Controls without a name, and ids that stand twice. */
const problems = (p) => p.evaluate(() => {
  const out = [];
  const name = (e) => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') ?? '').split(' ').map((i) => document.getElementById(i)?.textContent ?? '').join('') || [...(e.labels ?? [])].map((l) => l.textContent).join('') || e.textContent || e.title || e.querySelector('img')?.alt || '').trim();
  for (const e of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea')) if (e.offsetParent && !e.closest('[aria-hidden=true]') && !name(e)) out.push(`no name: ${e.outerHTML.slice(0, 140)}`);
  for (const i of document.querySelectorAll('img:not([alt])')) out.push(`no alt: ${i.src}`);
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  for (const i of new Set(ids.filter((v, k) => ids.indexOf(v) !== k))) out.push(`id twice: ${i}`);
  return out;
});
export const shots = async (p, name) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, `studio-${name}.png`), fullPage: true }); };

describe('Resume studio', () => {
  before(async () => {
    ({ page } = x);
    await register(page, WEB, OWNER, true);
    await api('PUT', '/profile', { fullName: 'FIXTURE Mira Example', headline: 'Nurse', email: 'mira@example.com', phone: '+49 30 0000000', location: 'Berlin, Germany', summary: 'Nurse with eight years in intensive care who trains new colleagues and plans the rota of one ward.' });
    await api('POST', '/profile/items', { type: 'experience', title: 'Head nurse', organization: 'FIXTURE Lake Clinic', startDate: '2019-06', current: true, bullets: ['Planned the rota for 24 people.', 'Responsible for new colleagues.'] });
    await api('POST', '/profile/items', { type: 'experience', title: 'Ward nurse', organization: 'FIXTURE City Hospital', startDate: '2016-01', endDate: '2019-05', bullets: ['Cared for twelve beds.'] });
    for (const title of ['Intensive care', 'Rota planning', 'First aid']) await api('POST', '/profile/items', { type: 'skill', title });
  });

  test('a new resume is made in the guided form, and the next visit goes on where it stopped', async () => {
    await page.goto(`${WEB}/resume-studio`);
    await page.getByText('No resumes yet').waitFor();
    await button('Step by step').click();
    await dialog().getByLabel('Kind of resume').selectOption('senior');
    await dialog().getByLabel(/^Job title you aim for/).fill('Head of nursing');
    await button('Start', dialog()).click();
    await page.waitForURL(/\/resume-studio\/[a-f0-9]{24}/);
    id = page.url().match(/resume-studio\/([a-f0-9]{24})/)[1];
    assert.equal((await content()).name, 'Head of nursing');
    // The page beside the form is the real PDF.
    await page.getByRole('img', { name: 'Page 1 of 1 of the PDF' }).waitFor();
    await button('Next').click();
    await page.getByRole('heading', { name: /Step 2 of 10/ }).waitFor();
    await button('Next').click();
    await page.getByLabel(/^Summary/).fill('Head nurse who keeps a ward of 24 people running, day and night, and likes to teach. Looks for a role with more say in how care is planned.');
    await saved();
    await button('Save and close').click();
    const card = page.getByRole('listitem', { name: 'Head of nursing' });
    await card.getByText(/you were at “Summary”/).waitFor();
    await card.getByRole('link', { name: /^Edit|^Continue/ }).click();
    await page.getByRole('heading', { name: /Step 3 of 10/ }).waitFor();
    assert.match(await page.getByLabel(/^Summary/).inputValue(), /^Head nurse who keeps/);
  });

  test('details go into the profile, a wrong address is named at its field, and a contact line can be hidden here', async () => {
    await step('Personal details');
    await page.getByLabel('Email', { exact: true }).fill('not an address');
    await page.getByLabel('City').click();
    await page.getByRole('alert').filter({ hasText: /email/i }).waitFor();
    await page.getByLabel('Email', { exact: true }).fill('mira.example@example.com');
    await page.getByLabel('City').click();
    await page.getByRole('alert').filter({ hasText: /email/i }).waitFor({ state: 'detached' });
    await saved();
    assert.equal((await api('GET', '/profile')).email, 'mira.example@example.com');
    await button('Phone is shown. Hide it on this resume').click();
    await saved();
    const { document } = await api('GET', `/resumes/versions/${id}/preview`);
    assert.deepEqual(document.contact, ['mira.example@example.com', 'Berlin, Germany']);
  });

  test('roles: own lines, order, undo and redo, a new role that is saved in the profile too', async () => {
    await step('Experience');
    await page.getByRole('button', { name: /^Head nurse/ }).click();
    const line = page.getByLabel('Line 2 of Head nurse');
    await line.fill('Trained 9 new colleagues.');
    await saved();
    await page.getByText('All changes saved').waitFor();
    const profile = (await api('GET', '/profile/items?type=experience')).find((i) => i.title === 'Head nurse');
    assert.equal(profile.bullets[1], 'Responsible for new colleagues.', 'the wording stays in the resume');
    await button('Undo').click();
    assert.equal(await line.inputValue(), 'Responsible for new colleagues.');
    await page.keyboard.press('Control+Shift+Z');
    assert.equal(await line.inputValue(), 'Trained 9 new colleagues.');
    await button('Move Ward nurse up').click();
    await saved();
    assert.equal((await content()).experienceIds[1], profile._id);
    await button('Undo').click();
    await button('Add a role').click();
    await dialog().getByLabel('Title').fill('Night medic');
    await dialog().getByLabel('Organization').fill('FIXTURE Aid');
    await dialog().getByLabel('Start (YYYY-MM)').fill('2014-02');
    await dialog().getByRole('textbox', { name: 'End (YYYY-MM)' }).fill('2015-12');
    await button('Save', dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    await page.getByRole('button', { name: /^Night medic/ }).first().waitFor();
    await saved();
    assert.ok((await api('GET', '/profile/items?type=experience')).some((i) => i.title === 'Night medic'));
    const facts = (await api('GET', `/resumes/versions/${id}/preview`)).document.experience.map((e) => e.title);
    assert.deepEqual(facts, ['Head nurse', 'Ward nurse', 'Night medic'], 'the oldest role stands last');
    assert.deepEqual(await problems(page), []);
    await shots(page, 'experience');
  });

  test('skills in own groups, more sections, and a section that is switched off keeps its content', async () => {
    await step('Skills');
    await page.getByLabel('Add a skill').fill('Wound care');
    await page.getByLabel(/^Group/).first().fill('Care');
    await button('Add').click();
    await page.getByRole('region', { name: 'Care', exact: true }).getByText('Wound care').waitFor();
    await saved();
    await shots(page, 'skills');
    assert.deepEqual(await problems(page), []);
    await step('More sections');
    await page.getByRole('switch', { name: 'Languages' }).click();
    await button('Add to languages').click();
    await dialog().getByLabel('Language', { exact: true }).fill('German');
    await dialog().getByLabel(/^Level/).fill('native');
    await button('Save', dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    await saved();
    const doc = () => api('GET', `/resumes/versions/${id}/preview`).then((r) => r.document);
    assert.equal((await doc()).extras[0].items[0].title, 'German');
    await page.getByRole('switch', { name: 'Languages' }).click();
    await saved();
    assert.deepEqual((await doc()).extras, []);
    assert.equal((await content()).extraIds.length, 1);
    await page.getByRole('switch', { name: 'Languages' }).click();
    await saved();
    assert.equal((await doc()).extras.length, 1);
  });

  test('look: template, size and order change the real page; the picture gallery shows your own text', async () => {
    await page.getByRole('tab', { name: 'Look' }).click();
    await page.getByLabel(/^Template/).selectOption('executive');
    await page.getByText('Made for people. A job portal may read it wrongly.', { exact: false }).waitFor();
    await page.getByLabel(/^Paper/).selectOption('LETTER');
    await button('Move Skills up').click();
    await saved();
    const c = await content();
    assert.equal(c.template, 'executive');
    assert.equal(c.design.pageSize, 'LETTER');
    assert.ok(c.order.indexOf('skills') < c.order.length - 1);
    await page.getByRole('tab', { name: 'Preview' }).click();
    await page.getByRole('img', { name: /Page 1 of \d of the PDF/ }).waitFor();
    await shots(page, 'preview');
    await page.goto(`${WEB}/resume-studio?tab=templates`);
    await page.getByRole('tab', { name: /^ATS-first/ }).click();
    assert.equal(await page.getByRole('heading', { level: 3 }).count(), 8);
    const pic = page.getByAltText('Your resume in the template Minimalist');
    await pic.scrollIntoViewIfNeeded();
    await page.waitForFunction((e) => e.complete && e.naturalWidth > 0, await pic.elementHandle());
    await shots(page, 'gallery');
    assert.deepEqual(await problems(page), []);
    await button('Use Minimalist').click();
    await page.waitForURL(/panel=look/);
    assert.equal((await content()).template, 'minimalist');
  });

  test('review leads to the place; approval fixes a version; an earlier version can be opened and restored', async () => {
    await page.goto(`${WEB}/resume-studio/${id}?step=10`);
    await page.getByText(/to look at\. You decide/).waitFor();
    assert.equal(await page.getByText('24 people').count(), 0, 'a figure of a confirmed entry is known');
    await page.getByRole('listitem').filter({ hasText: 'Each role is complete' }).getByRole('button', { name: 'Go to the place' }).first().click();
    await page.getByRole('heading', { name: /Step 4 of 10/ }).waitFor();
    await button('Add a line').click();
    await page.getByLabel('Line 1 of Night medic').fill('Drove the night ambulance.');
    await saved();
    await step('Review');
    await button('Approve').click();
    await page.getByRole('heading', { name: 'This resume is approved' }).waitFor();
    await step('Summary');
    await page.getByLabel(/^Summary/).fill('Another text that is only a try.');
    await saved();
    await page.getByText('Draft', { exact: true }).first().waitFor();
    await page.getByRole('tab', { name: 'Versions' }).click();
    await button('Open version 1').click();
    await dialog().getByRole('img', { name: /Page 1 of/ }).waitFor();
    await button('Restore this', dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    assert.match(await page.getByLabel(/^Summary/).inputValue(), /^Head nurse who keeps/);
    await button('Undo').click();
    assert.equal(await page.getByLabel(/^Summary/).inputValue(), 'Another text that is only a try.');
    await saved();
  });

  test('two windows: the older one is refused, says so, and can load the newest state', async () => {
    await api('PATCH', `/resumes/${id}`, { headline: 'Changed elsewhere' });
    await page.getByLabel(/^Summary/).fill('Typed in the old window.');
    await page.getByRole('alert').filter({ hasText: 'changed in another window' }).waitFor();
    assert.equal((await content()).summary, 'Another text that is only a try.');
    await button('Load the newest state').click();
    await page.getByRole('alert').filter({ hasText: 'changed in another window' }).waitFor({ state: 'detached' });
    assert.equal(await page.getByLabel(/^Summary/).inputValue(), 'Another text that is only a try.');
  });

  test('without an answer of the server nothing typed is lost', async () => {
    await page.route('**/api/v1/resumes/*', (r) => (r.request().method() === 'PATCH' ? r.abort() : r.continue()));
    await page.getByLabel(/^Summary/).fill('Typed while the server was away.');
    await page.getByRole('alert').filter({ hasText: 'What you typed is still here' }).waitFor();
    await page.unroute('**/api/v1/resumes/*');
    await button('Save again').click();
    await saved();
    assert.equal((await content()).summary, 'Typed while the server was away.');
  });

  test('changes of the profile are shown and only taken over when you say so', async () => {
    const role = (await api('GET', '/profile/items?type=experience')).find((i) => i.title === 'Ward nurse');
    await api('PATCH', `/profile/items/${role._id}`, { organization: 'FIXTURE Harbour Hospital' });
    await page.reload();
    await button('Look at the changes').click();
    await dialog().getByText('FIXTURE Harbour Hospital').waitFor();
    assert.match(JSON.stringify((await api('GET', `/resumes/versions/${id}/preview`)).document.experience), /City Hospital/);
    await button('Take this over', dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    assert.match(JSON.stringify((await api('GET', `/resumes/versions/${id}/preview`)).document.experience), /Harbour Hospital/);
  });

  test('photo: only for templates that show it; settings for new resumes', async () => {
    const { createCanvas } = createRequire(join(import.meta.dirname, '../../../packages/document-engine/package.json'))('@napi-rs/canvas');
    const c = createCanvas(300, 300); const g = c.getContext('2d'); g.fillStyle = '#88a'; g.fillRect(0, 0, 300, 300);
    await page.goto(`${WEB}/resume-studio?tab=settings`);
    await page.getByLabel('Photo file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: c.toBuffer('image/png') });
    await page.getByAltText('Your photo').waitFor();
    await page.getByLabel(/^Template/).selectOption('entry-level');
    await button('Save').click();
    await toastOf(page, 'Saved for new resumes').waitFor();
    assert.deepEqual(await problems(page), []);
    assert.equal((await api('POST', '/resumes', { name: 'By settings' })).content.template, 'entry-level');
    await shots(page, 'settings');
  });

  test('start page: rename, copy, archive, delete with a question, download', async () => {
    await page.goto(`${WEB}/resume-studio`);
    await button('Rename By settings').click();
    await dialog().getByLabel('New name').fill('First job');
    await button('Rename', dialog()).click();
    await button('Duplicate First job').click();
    await page.getByRole('listitem', { name: 'First job (copy)' }).waitFor();
    await button('Archive First job (copy)').click();
    await page.getByRole('listitem', { name: 'First job (copy)' }).waitFor({ state: 'detached' });
    await page.getByRole('tab', { name: /^Archive/ }).click();
    await button('Delete First job (copy)').click();
    await button('Delete', dialog()).click();
    await page.getByRole('listitem', { name: 'First job (copy)' }).waitFor({ state: 'detached' });
    await page.getByRole('tab', { name: /^All/ }).click();
    await button('Download Head of nursing').click();
    const [file] = await Promise.all([page.waitForEvent('download'), button('PDF', dialog()).click()]);
    assert.equal(readFileSync(await file.path()).subarray(0, 5).toString(), '%PDF-');
    await page.keyboard.press('Escape');
    await page.getByRole('listitem', { name: 'Head of nursing' }).getByText(/ago, PDF/).waitFor();
    await shots(page, 'start');
    assert.deepEqual(await problems(page), []);
    // The address of an earlier link still leads to the resume.
    await page.goto(`${WEB}/resume-studio?version=${id}`);
    await page.waitForURL(new RegExp(`/resume-studio/${id}`));
  });

  test('import: conflicts wait for you, a doubtful entry is corrected, and the file becomes an editable resume', async () => {
    await page.goto(`${WEB}/resume-studio`);
    await page.getByRole('link', { name: 'Import a file' }).click();
    const cv = `FIXTURE Mira Example\nTeam lead\nmira.example@example.com | +49 30 1111111 | Berlin\nWork Experience\nHead nurse Jun 2019 - Present\nFIXTURE Lake Clinic\n• Wrote the emergency plan.\nSchool nurse 2012 - 2014\nFIXTURE School\n• Looked after 300 pupils.\nSkills\nCare: First aid, Wound care\nLanguages\nTurkish (fluent)\n`;
    await page.getByLabel('Resume file').setInputFiles({ name: 'old_cv.txt', mimeType: 'text/plain', buffer: Buffer.from(cv) });
    await page.getByText('old_cv.txt was read').waitFor();
    // The profile says "Nurse"; the file does not win by itself.
    const clash = page.getByRole('group', { name: /Headline: your profile says something else/ });
    assert.equal(await clash.getByRole('radio').first().isChecked(), true);
    await page.getByText('In your profile already. Tick what to take over').first().waitFor();
    await page.getByLabel(/Lines that are not in your profile/).check();
    await page.getByText('Only the year was found, not the month.').waitFor();
    await button('Correct School nurse').click();
    await page.getByLabel(/^Start/).fill('2012-08');
    await page.getByLabel(/^End/).fill('2014-07');
    await button('Done').click();
    await page.getByText('Only the year was found, not the month.').waitFor({ state: 'detached' });
    await shots(page, 'import');
    assert.deepEqual(await problems(page), []);
    await button('Save and open the resume').click();
    await page.waitForURL(/\/resume-studio\/[a-f0-9]{24}/);
    await page.getByRole('heading', { level: 1, name: 'old cv' }).waitFor();
    await page.getByText('Not in the file yet, because you have not confirmed it').waitFor();
    await step('Experience');
    await button('This is true').click();
    await page.getByText('Not confirmed', { exact: true }).waitFor({ state: 'detached' });
    const p = await api('GET', '/profile');
    assert.equal(p.headline, 'Nurse');
    const items = await api('GET', '/profile/items?type=experience');
    assert.deepEqual(items.find((i) => i.title === 'School nurse').startDate, '2012-08');
    assert.ok(items.find((i) => i.title === 'Head nurse').bullets.includes('Wrote the emergency plan.'));
  });

  test('phone: one of form and preview, nothing wider than the screen, every step can be reached', async () => {
    const phone = await x.browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
    const p = await phone.newPage();
    p.setDefaultTimeout(15000);
    for (const path of ['/resume-studio', '/resume-studio?tab=templates', '/resume-studio?tab=settings', '/resume-studio?tab=import', ...Array.from({ length: 10 }, (_, i) => `/resume-studio/${id}?step=${i + 1}`), ...['preview', 'look', 'versions', 'files'].map((n) => `/resume-studio/${id}?panel=${n}`)]) {
      await p.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      const w = await p.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(w <= 390, `${path} is ${w} wide`);
      assert.deepEqual(await problems(p), [], path);
      await shots(p, `phone${path.replace(/\W+/g, '-').replace(id, '')}`);
    }
    await p.goto(`${WEB}/resume-studio/${id}?step=3`);
    await p.getByLabel(/^Summary/).waitFor();
    assert.equal(await p.getByRole('img', { name: /of the PDF/ }).isVisible(), false);
    await p.getByRole('tab', { name: 'Preview' }).first().click();
    await p.getByRole('img', { name: /of the PDF/ }).waitFor();
    assert.equal(await p.getByLabel(/^Summary/).isVisible(), false);
    await phone.close();
  });
});
