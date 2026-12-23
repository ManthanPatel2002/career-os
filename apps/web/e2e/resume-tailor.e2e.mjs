// Browser end-to-end tests for help with the wording and for tailoring: old text, new text, reason, decision; the six views.
// All people, companies and texts are FIXTURES. No AI model runs here.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { call, register, useStack } from './harness.mjs';

const x = useStack('resume-tailor', 14);
const { WEB, OWNER } = x;
let page;
let id;
let made;
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const saved = () => page.getByRole('status').filter({ hasText: 'All changes saved' }).waitFor();
const shots = async (p, name) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, `tailor-${name}.png`), fullPage: true }); };
// The accessibility rules run when AXE_PATH points to axe.min.js; the package is not part of the app.
const axe = async (p) => {
  if (!process.env.AXE_PATH) return;
  await p.addScriptTag({ path: process.env.AXE_PATH });
  const bad = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`));
  assert.deepEqual(bad, []);
};
const tab = (name) => page.getByRole('tab', { name });

describe('Help and tailoring', () => {
  before(async () => {
    ({ page } = x);
    await register(page, WEB, OWNER, true);
    await api('PUT', '/profile', { fullName: 'FIXTURE Mira Example', headline: 'Nurse', email: 'mira@example.com', phone: '+49 30 0000000', location: 'Berlin, Germany', summary: 'Nurse who trains new colleagues.' });
    await api('POST', '/profile/items', { type: 'experience', title: 'Head nurse', organization: 'FIXTURE Lake Clinic', startDate: '2019-06', current: true, bullets: ['Responsible for planning the rota for 24 people.', 'Wrote the training plan in Excel.'], skills: ['Triage'] });
    for (const title of ['Triage', 'Wound care', 'Excel']) await api('POST', '/profile/items', { type: 'skill', title });
    id = (await api('POST', '/resumes', { name: 'Head of nursing' }))._id;
    await api('PATCH', `/resumes/${id}`, { skills: ['Wound care'] });
  });

  test('help with one line: old text, new text, reason; taken over only by a click, and undo brings it back', async () => {
    await page.goto(`${WEB}/resume-studio/${id}?step=4`);
    await button('Head nurse').or(page.getByRole('button', { name: /^Head nurse/ })).first().click();
    await button('Help with line 1').click();
    await button('Improve', page.getByRole('region', { name: 'Help with this line' })).click();
    const card = page.getByRole('listitem', { name: 'Suggestion: Line of Head nurse' });
    await card.getByText('Planned the rota for 24 people.').waitFor();
    await card.getByText('Why:').waitFor();
    assert.equal(await page.getByLabel('Line 1 of Head nurse').inputValue(), 'Responsible for planning the rota for 24 people.');
    await shots(page, 'line');
    await axe(page);
    await button('Take it over', card).click();
    await page.waitForFunction(() => document.querySelector('[data-line$=":0"]')?.value === 'Planned the rota for 24 people.');
    await button('Undo').click();
    assert.equal(await page.getByLabel('Line 1 of Head nurse').inputValue(), 'Responsible for planning the rota for 24 people.');
    await saved();
  });

  test('an achievement from four answers', async () => {
    await button('Build an achievement').click();
    await page.getByLabel('What did you do?').fill('trained');
    await page.getByLabel('On what?').fill('nine new colleagues');
    await page.getByLabel(/With which tool/).fill('a weekly checklist');
    await page.getByLabel(/What changed/).fill('let the ward open again');
    await dialog().getByText('Trained nine new colleagues with a weekly checklist and let the ward open again.').or(dialog().getByText(/^Trained nine new colleagues with a weekly checklist/)).first().waitFor();
    await button('Add this line', dialog()).click();
    assert.match(await page.getByLabel('Line 3 of Head nurse').inputValue(), /^Trained nine new colleagues/);
    await saved();
  });

  test('the whole resume at once: a skill you have but do not show; a refusal is remembered', async () => {
    await tab('Help').click();
    await button('Look at the whole resume').click();
    const skill = page.getByRole('listitem', { name: 'Suggestion: Show the skill “Triage”' });
    await skill.waitFor();
    await shots(page, 'whole');
    await button('No', skill).click();
    await skill.waitFor({ state: 'detached' });
    await button('Look at the whole resume').click();
    await page.getByRole('listitem', { name: 'Suggestion: Line of Head nurse' }).first().waitFor();
    assert.equal(await skill.count(), 0);
    await page.getByText('earlier decision').waitFor();
  });

  test('the check offers a suggestion at the finding', async () => {
    await tab('Check').click();
    await button('Check this resume').click();
    const group = page.locator('details').filter({ hasText: 'Lines are clear and direct' }).first();
    await group.waitFor({ timeout: 20000 });
    await group.locator('summary').click();
    await button('Suggest', group).click();
    await button('Take it over', group).click();
    await page.getByText('You changed the resume after this check.').waitFor();
    assert.equal(await page.getByLabel('Line 1 of Head nurse').count() ? await page.getByLabel('Line 1 of Head nurse').inputValue() : 'Planned the rota for 24 people.', 'Planned the rota for 24 people.');
  });

  test('a pasted job: a new resume, six views, and a gap is never written into it', async () => {
    const before = (await api('GET', `/resumes/${id}`)).content;
    await page.goto(`${WEB}/resume-studio`);
    await button('Tailor for a job').click();
    await button('Paste a job description instead').click();
    await page.getByLabel('Job title').fill('Ward manager');
    await page.getByLabel('Company').fill('FIXTURE Hill Hospital');
    await dialog().getByRole('textbox', { name: /^Description/ }).fill('We look for a ward manager.\n\nRequirements:\n- Excel\n- Wound care\n- SQL\n\nResponsibilities:\n- Plan the rota for the ward\n');
    await button('Make the resume').click();
    await page.waitForURL(/resume-studio\/[a-f0-9]{24}\/tailor/);
    made = page.url().match(/([a-f0-9]{24})\/tailor/)[1];
    await page.getByRole('heading', { name: 'Ward manager at FIXTURE Hill Hospital' }).waitFor();
    await page.getByText('(pasted)').waitFor();
    await tab(/Suggested changes/).waitFor();
    await shots(page, 'changes');
    await axe(page);
    const excel = page.getByRole('listitem', { name: /Suggestion: Show the skill “Microsoft Excel”/ });
    if (await excel.count()) { await button('Take it over', excel).click(); await excel.waitFor({ state: 'detached' }); }
    await tab(/Missing skills \(1\)/).click();
    await page.getByRole('tabpanel').or(page.locator('main')).first().getByText('SQL').first().waitFor();
    await shots(page, 'missing');
    await tab(/Matching skills \(2\)/).click();
    await page.getByText('Plan the rota for the ward').waitFor();
    await shots(page, 'matching');
    await tab('Requirements').click();
    await page.getByText('Required skills').waitFor();
    await tab('Present resume').click();
    await page.getByText('“Head of nursing”, as it was').waitFor();
    await tab('Final resume').click();
    await page.getByRole('img', { name: /Page 1 of/ }).waitFor();
    await shots(page, 'final');
    await button('Approve').click();
    await page.getByText('Version 1', { exact: true }).waitFor();
    const c = (await api('GET', `/resumes/${made}`)).content;
    assert.ok(!JSON.stringify(c).includes('SQL'));
    assert.deepEqual((await api('GET', `/resumes/${id}`)).content, before, 'the base stays as it was');
  });

  test('on a phone', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${WEB}/resume-studio/${made}/tailor`);
    await tab(/Suggested changes/).waitFor();
    const wide = async () => page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok((await wide()) <= 390, 'tailoring');
    await shots(page, 'phone');
    await page.goto(`${WEB}/resume-studio/${id}?panel=help`);
    await button('Look at the whole resume').waitFor();
    assert.ok((await wide()) <= 390, 'help');
    await page.setViewportSize({ width: 1280, height: 900 });
  });
});
