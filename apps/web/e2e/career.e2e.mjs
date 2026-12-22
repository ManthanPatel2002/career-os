// Browser end-to-end tests for the career part: timeline, skills, evidence, day form, reviews and promotion.
// All people, employers and records are FIXTURES. There is no AI model and no request leaves this machine.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { call, register, toastOf, useStack } from './harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'careeros-career-'));
const x = useStack('career', 5);
const { WEB } = x;
let page;
const toast = (text) => toastOf(page, text);
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const entry = (title) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const day = (n) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const file = async (click) => { const [d] = await Promise.all([page.waitForEvent('download'), click()]); const p = join(dir, d.suggestedFilename()); await d.saveAs(p); return { name: d.suggestedFilename(), data: readFileSync(p) }; };

describe('Career: timeline, skills, evidence, journal and reviews', () => {
  before(async () => { ({ page } = x); await register(page, WEB, x.OWNER, true); });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('empty pages say what to do and invent nothing', async () => {
    for (const [path, text] of [['/timeline', 'Nothing on your timeline yet'], ['/skills', 'No skills yet'], ['/evidence', 'No achievements yet'], ['/journal', 'Your journal is empty'], ['/reviews', 'No drafts yet']]) {
      await page.goto(`${WEB}${path}`);
      await page.getByText(text).first().waitFor();
      assert.equal(await page.getByText(/\d+\s?%/).count(), 0, `${path} shows a percentage without data`);
    }
  });

  test('timeline: a role counts as your own word until something shows it', async () => {
    await page.goto(`${WEB}/timeline`);
    await button('Add entry').click();
    await button('Role', dialog()).click();
    await dialog().getByLabel('Title').fill('FIXTURE Ward Coordinator');
    await dialog().getByLabel('Organization').fill('FIXTURE Clinic');
    await dialog().getByLabel(/^Start/).fill('2023-02');
    await dialog().getByLabel(/^Employment/).selectOption({ label: 'Full-time' });
    await dialog().getByLabel(/^Skills used/).fill('Scheduling, Excel');
    await button('Save', dialog()).click();
    const role = entry('FIXTURE Ward Coordinator');
    await role.getByText('Self-reported').waitFor();
    await role.getByText('Work · Full-time').waitFor();
    await role.getByText('Source: Added by you').waitFor();

    await button('Edit FIXTURE Ward Coordinator').click();
    await button('Link page, PR or commit', dialog()).click();
    await dialog().getByLabel('Link a page').fill('https://clinic.example/letter');
    await button('Add', dialog()).click();
    await button('Save', dialog()).click();
    await role.getByText('Verified', { exact: true }).waitFor();
    assert.equal(await role.getByText('Self-reported').count(), 0);
  });

  test('timeline: a promotion, a filter, a warning that goes away, and an entry without a date', async () => {
    await button('Add entry').click();
    await button('Promotion or other milestone', dialog()).click();
    await dialog().getByLabel('Kind').selectOption('promotion');
    await dialog().getByLabel('What happened').fill('FIXTURE Became team lead');
    await dialog().getByLabel(/^When/).fill('2024-05');
    await button('Save', dialog()).click();
    await entry('FIXTURE Became team lead').getByText('Promotion', { exact: true }).waitFor();
    await page.getByText(/Your promotion in May 2024 has no document attached/).waitFor();
    await button('Edit FIXTURE Became team lead').click();
    await button('Link page, PR or commit', dialog()).click();
    await dialog().getByLabel('Link a page').fill('https://clinic.example/promotion');
    await button('Add', dialog()).click();
    await button('Save', dialog()).click();
    await page.getByText(/Your promotion in May 2024 has no document attached/).waitFor({ state: 'detached' });

    await api('POST', '/profile/items', { type: 'project', title: 'FIXTURE Rota planner', skills: ['Excel'], url: 'https://rota.example' });
    await page.reload();
    await page.getByText('Without dates').waitFor();
    await entry('FIXTURE Rota planner').getByText('No date').first().waitFor();
    await page.getByRole('tab', { name: 'Promotions & transitions' }).click();
    await entry('FIXTURE Ward Coordinator').waitFor({ state: 'detached' });
    await entry('FIXTURE Became team lead').waitFor();
    await page.getByRole('tab', { name: 'Education' }).click();
    await page.getByText('Nothing here yet').waitFor();
  });

  test('timeline: the profile goes out as JSON, Word and PDF, and the JSON file can be read back in', async () => {
    await button('Import / export profile').click();
    await dialog().getByRole('tab', { name: 'Export' }).click();
    const get = (what) => file(() => dialog().getByRole('listitem').filter({ hasText: what }).getByRole('button', { name: 'Download' }).click());
    const json = await get('JSON Resume');
    const doc = JSON.parse(json.data.toString());
    assert.equal(doc.work[0].position, 'FIXTURE Ward Coordinator');
    assert.equal((await get('Word document')).data.subarray(0, 2).toString(), 'PK');
    assert.equal((await get('PDF')).data.subarray(0, 5).toString(), '%PDF-');
    writeFileSync(join(dir, 'again.json'), JSON.stringify({ ...doc, education: [{ institution: 'FIXTURE College', area: 'Nursing', studyType: 'Diploma', startDate: '2019-09', endDate: '2021-06' }] }));
    await dialog().getByRole('tab', { name: 'Import' }).click();
    await dialog().getByLabel('Resume file').setInputFiles(join(dir, 'again.json'));
    await dialog().getByText(/again\.json was read/).waitFor();
    await dialog().getByText(/FIXTURE College/).first().waitFor();
  });

  test('evidence: a figure without proof is kept out, words stay, and a linked page is enough', async () => {
    await page.goto(`${WEB}/evidence/new`);
    await page.getByLabel('Your raw note').fill('The rota took a day each month. I was asked to simplify it. I built a shared sheet in Excel. Planning time fell by 60%.');
    await button('Sort into the boxes').click();
    await page.getByRole('heading', { name: 'No numbers until there is proof' }).waitFor();
    // Reloading keeps what was typed.
    await page.reload();
    await page.getByRole('heading', { name: 'No numbers until there is proof' }).waitFor();
    assert.equal(await page.getByLabel('Action').inputValue(), 'I built a shared sheet in Excel.');
    await button('Leave it out').click();
    await page.getByRole('heading', { name: 'No numbers until there is proof' }).waitFor({ state: 'detached' });
    assert.equal(await page.getByLabel('Result').inputValue(), 'Planning time fell.');
    const role = page.getByLabel(/^Role/);
    await role.selectOption(await role.locator('option', { hasText: 'FIXTURE Ward Coordinator' }).getAttribute('value'));
    await button('Link page, PR or commit').click();
    await page.getByLabel('Link a page').fill('https://clinic.example/rota');
    await button('Add').last().click();
    await page.getByPlaceholder('Add a skill').fill('Excel');
    await button('Add').first().click();
    await button('Write it again').click();
    assert.doesNotMatch(await page.getByLabel('Resume line (draft)').inputValue(), /60/);
    await button('Save to vault').click();
    await toast('Saved in your vault').waitFor();
    await page.waitForURL(/\/evidence$/);
    const card = page.getByRole('article').first();
    await card.getByText('Evidence attached').waitFor();
    await card.getByText('Not used yet').waitFor();
    // The skill it shows is backed by the role, the project and the achievement now.
    await page.goto(`${WEB}/skills`);
    await page.getByText(/Your resume and records also name .*Microsoft Excel/).waitFor();
    await button('Look and add').click();
    await dialog().getByRole('checkbox', { name: /Microsoft Excel/ }).check();
    await button(/^Add \d+ skill/, dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    await page.getByRole('row', { name: /Excel.*1 role · 1 project · 1 achievement/ }).waitFor();
  });

  test('skills: a mention alone is not strength, and a skill you add stays your own word', async () => {
    await button('Add skill').first().click();
    await dialog().getByLabel('Skill', { exact: true }).fill('Negotiation');
    await button('Save', dialog()).click();
    const row = page.getByRole('row').filter({ hasText: 'Negotiation' });
    await row.getByText('Self-reported').waitFor();
    await page.getByLabel('Your rating of Negotiation').selectOption('5');
    await toast('Rating saved').waitFor();
    // The highest rating changes nothing about the evidence.
    await page.reload();
    await row.getByText('Self-reported').waitFor();
    assert.equal(await page.getByLabel('Your rating of Negotiation').inputValue(), '5');
    await page.getByLabel('Show', { exact: true }).selectOption('self');
    await page.getByRole('row').filter({ hasText: 'Excel' }).waitFor({ state: 'detached' });
    await row.waitFor();
  });

  test('journal: the day is saved while typing, survives a reload, and a double click adds it once', async () => {
    await page.goto(`${WEB}/journal`);
    await page.getByLabel('What I did').fill('FIXTURE Moved the store room');
    await page.getByLabel('Decisions & problems solved').fill('We chose one supplier');
    await page.getByLabel('What changed because of it').fill('Supplies are found faster');
    await page.getByText('Auto-saved').waitFor();
    await page.reload();
    await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some((t) => t.value === 'FIXTURE Moved the store room'));
    await button('Save + suggest achievement').dblclick();
    await page.waitForURL(/\/evidence\/[0-9a-f]{24}$/);
    assert.equal(await page.getByLabel('Result').inputValue(), 'Supplies are found faster');
    const all = await api('GET', '/journal');
    const items = all.items ?? all;
    assert.equal(items.filter((i) => i.text.startsWith('FIXTURE Moved')).length, 1);
    assert.equal(items.find((i) => i.text === 'We chose one supplier').kind, 'decision');
    await page.goto(`${WEB}/journal`);
    await page.getByText('Became an achievement').waitFor();
    assert.equal(await page.getByLabel('What I did').inputValue(), '');
  });

  test('journal: two tabs, an old day and a sensitive entry', async () => {
    const other = await page.context().newPage();
    await other.goto(`${WEB}/journal`);
    await other.getByLabel('What I did').fill('FIXTURE Written in the second tab');
    await other.getByText('Auto-saved').waitFor();
    await page.goto(`${WEB}/journal`);
    await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some((t) => t.value === 'FIXTURE Written in the second tab'));
    await other.close();
    await page.getByText('Another day, project, goal, sensitive').click();
    await page.getByLabel('Day', { exact: true }).fill(day(-3));
    await page.getByLabel(/^Sensitive/).check();
    await button('Save entry').click();
    await toast('Added to your journal').waitFor();
    const card = page.getByRole('region').filter({ hasText: 'FIXTURE Written in the second tab' });
    await card.getByText('Sensitive').waitFor();
    assert.equal(await card.getByRole('button', { name: 'Turn into achievement' }).count(), 0);
  });

  test('evidence: the weekly reminder is off until it is switched on, and names journal entries only', async () => {
    await page.goto(`${WEB}/evidence`);
    const tick = page.getByLabel('Weekly reminder on');
    assert.equal(await tick.isChecked(), false);
    await tick.check();
    await toast('Reminder saved').waitFor();
    await page.getByText(/Every \w+ at \d\d:\d\d CareerOS asks/).waitFor();
    assert.equal(await page.getByText('FIXTURE Written in the second tab').count(), 0); // sensitive
    await page.reload();
    await page.getByText(/Every \w+ at \d\d:\d\d CareerOS asks/).waitFor();
    assert.equal(await tick.isChecked(), true);
  });

  test('reviews: a draft with sources, shorter wording, versions that can come back, and a file', async () => {
    await page.goto(`${WEB}/reviews`);
    await button('New draft').first().click();
    await button('Make draft').click();
    await toast('Draft ready').waitFor();
    await page.getByRole('region', { name: 'What I delivered' }).getByText(/FIXTURE Moved the store room/).first().waitFor();
    assert.equal(await page.getByText('FIXTURE Written in the second tab').count(), 0);
    await button('Edit text').click();
    const text = page.getByLabel('Draft text');
    const before = await text.inputValue();
    await text.fill(before.replace('FIXTURE Moved the store room', 'FIXTURE Rearranged the store room'));
    await button('Save version').click();
    await toast('Version saved').waitFor();
    await page.getByText('Earlier versions (1)').click();
    await button('Bring back').first().click();
    await button('Save version').click();
    await page.getByText('Earlier versions (2)').waitFor();
    await page.getByRole('region', { name: 'What I delivered' }).getByText(/FIXTURE Rearranged/).waitFor({ state: 'detached' });
    await button('Export').click();
    const md = await file(() => dialog().getByRole('button', { name: /Plain text/ }).click());
    assert.match(md.data.toString(), /FIXTURE Moved the store room/);
    assert.doesNotMatch(md.data.toString(), /\[\d+\]/);
    // Every source leads to its record.
    await page.getByRole('link', { name: /· Journal: FIXTURE Moved the store room/ }).first().click();
    await page.waitForURL(/\/journal\?open=/);
    await page.getByText('FIXTURE Moved the store room').first().waitFor();
  });

  test('promotion: counts of records, no score and no forecast; the older addresses still work', async () => {
    await page.goto(`${WEB}/journal?tab=promotion`);
    await page.waitForURL(/\/reviews\?tab=promotion$/);
    await page.getByText(/so there is no score here/).waitFor();
    await page.goto(`${WEB}/reviews`);
    const box = page.getByText('Promotion readiness').locator('xpath=ancestor::section[1] | ancestor::div[1]').first();
    await page.getByText('None yet').first().waitFor();
    assert.doesNotMatch(await box.textContent(), /%/);
    await page.getByText(/can’t predict your employer’s decision/).waitFor();
  });

  test('another account sees none of it', async () => {
    const ctx = await x.browser.newContext();
    const other = await ctx.newPage();
    other.setDefaultTimeout(15000);
    await register(other, WEB, { name: 'E2E Other', email: 'other@e2e.local', password: 'E2e-Passw0rd-2026' });
    for (const [path, text] of [['/timeline', 'Nothing on your timeline yet'], ['/evidence', 'No achievements yet'], ['/journal', 'Your journal is empty'], ['/reviews', 'No drafts yet']]) {
      await other.goto(`${WEB}${path}`);
      await other.getByText(text).first().waitFor();
      assert.equal(await other.getByText(/FIXTURE/).count(), 0, path);
    }
    const mine = await api('GET', '/evidence/achievements');
    const id = (mine.items ?? mine)[0]._id;
    assert.equal((await call(other, WEB, 'GET', `/evidence/achievements/${id}`)).status, 404);
    await ctx.close();
  });
});
