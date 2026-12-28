// The AI Job Researcher in the browser. The job sites are FAKES (fake-sites.cjs). No AI key: rules do the work.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { call, register, toastOf, useStack } from './harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'careeros-sites-'));
const FILE = join(dir, 'sites.json');
const sites = (x) => writeFileSync(FILE, JSON.stringify(x));
sites({});
after(() => rmSync(dir, { recursive: true, force: true }));
const s = useStack('researcher', 24, { env: { FAKE_SITES: FILE, NODE_OPTIONS: `--require ${resolve(import.meta.dirname, 'fake-sites.cjs')}` } });

const TEXT = 'You answer questions of customers by phone and email, write down what they need and help them kindly. You need 2+ years of experience in customer support and good English. We work in small teams, plan our shifts together and train every new colleague for four weeks. '.repeat(3);
const job = (id, title, company, more = {}) => ({ id, title, company, place: 'India', hours: 5, text: TEXT, ...more });
const axe = async (p, name) => {
  if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, `researcher-${name}.png`), fullPage: true });
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${name} is wider than the screen`);
  if (!process.env.AXE_PATH) return;
  await p.addScriptTag({ path: process.env.AXE_PATH });
  assert.deepEqual(await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`)), [], name);
};
const both = async (page, name) => {
  await page.waitForTimeout(500);
  await axe(page, `${name}-desktop`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await axe(page, `${name}-phone`);
  await page.setViewportSize({ width: 1440, height: 900 });
};

describe('AI Job Researcher', { concurrency: false }, () => {
  test('the sentence is read while you write, and nothing starts without a role', async () => {
    const { page, WEB } = s;
    await register(page, WEB, s.OWNER, true);
    await page.goto(`${WEB}/researcher`);
    await page.getByText('No job source is switched on, so there is nothing to ask yet.').waitFor();
    assert.ok(await page.getByRole('button', { name: 'Switch on the free job sites' }).isEnabled());
    await both(page, 'no-source');
    for (const k of ['remotive', 'himalayas', 'hackernews']) await call(page, WEB, 'PUT', `/job-sources/${k}`, { enabled: true });
    await page.goto(`${WEB}/dashboard`);
    await page.getByRole('navigation').getByText('Opportunities', { exact: true }).first().click();
    await page.getByRole('link', { name: 'AI Job Researcher' }).first().click();
    await page.waitForURL(/\/researcher$/);
    const go = page.getByRole('button', { name: 'Start research' });
    await page.getByText('Write which work you look for').waitFor();
    assert.ok(await go.isDisabled());
    await page.getByLabel('What are you looking for?').fill('remote customer support jobs with free lunch');
    await page.getByText('Not understood, so not used: free, lunch').waitFor();
    assert.ok(await page.getByText('Way of working').isVisible());
    assert.ok(await go.isEnabled());
    await page.getByRole('button', { name: 'More choices' }).click();
    assert.equal(await page.getByRole('checkbox').count(), 3);
    await both(page, 'start');
  });

  test('live: results come while a source still works; cancel keeps them; going on finds the rest', async () => {
    const { page, WEB } = s;
    sites({ remotive: { jobs: [job('1', 'Customer Support Associate', 'Tidewell'), job('2', 'Accountant', 'Fogwich')] }, himalayas: { wait: true }, hackernews: { jobs: [] } });
    await page.getByLabel('What are you looking for?').fill('remote customer support jobs');
    await page.getByRole('button', { name: 'Start research' }).click();
    await page.waitForURL(/\/researcher\/[a-f0-9]{24}/);
    await page.getByRole('heading', { name: 'Customer Support Associate' }).waitFor();
    await page.getByText(/2 of 3 sources/).first().waitFor();
    assert.ok(await page.getByRole('button', { name: 'Cancel' }).isVisible());
    // No invented percentage anywhere in the progress.
    assert.ok(!/%/.test(await page.getByRole('status').first().innerText()));
    await both(page, 'running');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByText('Cancelled', { exact: true }).waitFor();
    assert.ok(await page.getByRole('heading', { name: 'Customer Support Associate' }).isVisible());
    await both(page, 'cancelled');
    sites({ himalayas: { jobs: [job('9', 'Customer Support Specialist', 'Marlowe & Finch')] } });
    await page.getByRole('button', { name: 'Go on' }).click();
    await page.getByText('Finished', { exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Customer Support Specialist' }).waitFor();
  });

  test('the report, the views, the reason why something does not fit, and hiding one', async () => {
    const { page } = s;
    await page.getByRole('heading', { name: 'Report' }).waitFor();
    assert.ok(await page.getByText('3 sources of 3 answered.', { exact: false }).isVisible());
    await page.getByText(/^What was not covered/).click();
    await page.getByText('This is not every opening on the internet', { exact: false }).waitFor();
    await both(page, 'finished');
    await page.getByRole('button', { name: /^Show 1 that did not fit/ }).click();
    await page.getByText(/Another role: Accountant/).waitFor();
    await page.getByRole('button', { name: 'Back to the results' }).click();
    const card = page.locator('article', { hasText: 'Customer Support Specialist' });
    await card.getByRole('button', { name: 'More', exact: true }).click();
    await card.getByRole('button', { name: 'Not interested' }).click();
    await page.getByText(/1 hidden by you/).waitFor();
    assert.equal(await page.locator('article').count(), 1);
  });

  test('a failing source is named, and only it is asked again', async () => {
    const { page, WEB } = s;
    sites({ remotive: { status: 404 }, himalayas: { jobs: [job('9', 'Customer Support Specialist', 'Marlowe & Finch'), job('10', 'Customer Support Lead', 'Oakmere')] } });
    await page.goto(`${WEB}/researcher`);
    await page.getByRole('button', { name: /^Remote customer support jobs/ }).click();
    await page.getByRole('button', { name: 'Start research' }).click();
    await page.getByText('Partly finished').waitFor();
    await both(page, 'partly-failed');
    sites({ remotive: { jobs: [job('3', 'Customer Support Trainer', 'Tidewell')] } });
    await page.getByRole('button', { name: 'Ask failed sources again' }).click();
    await page.getByText('Finished', { exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Customer Support Trainer' }).waitFor();
  });

  test('save, only new, history and change', async () => {
    const { page, WEB } = s;
    await page.getByRole('button', { name: 'Save', exact: true }).first().click();
    await page.getByRole('dialog').getByLabel('Name').fill('Support, remote');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await toastOf(page, 'Saved').waitFor();
    sites({ himalayas: { jobs: [job('9', 'Customer Support Specialist', 'Marlowe & Finch'), job('10', 'Customer Support Lead', 'Oakmere'), job('11', 'Customer Support Night Team', 'Fogwich')] } });
    await page.goto(`${WEB}/researcher?tab=saved`);
    await page.getByRole('heading', { name: 'Support, remote' }).waitFor();
    // Every day: switched on here, with the time you choose.
    const daily = page.getByLabel('Run every day').first();
    await daily.click();
    await page.getByText('1 research below runs').waitFor();
    const time = page.getByLabel('Time for: Everything');
    await time.fill('07:30');
    await time.blur();
    await toastOf(page, 'Saved').waitFor();
    const times = await call(page, WEB, 'GET', '/automation/research');
    assert.equal((times.body ?? times).full.time, '07:30');
    await page.reload();
    await page.getByText('Automatic runs are switched off on this computer.').first().waitFor();
    assert.ok(await page.getByLabel('Run every day').first().isChecked());
    await both(page, 'saved');
    await page.getByRole('button', { name: 'Show only new' }).click();
    await page.waitForURL(/\/researcher\/[a-f0-9]{24}/);
    await page.getByText('Finished', { exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Customer Support Night Team' }).waitFor();
    assert.equal(await page.locator('article').count(), 1);
    await page.goto(`${WEB}/researcher?tab=history`);
    await page.getByText('Only new', { exact: false }).first().waitFor();
    assert.equal(await page.locator('main li').count(), 3);
    await both(page, 'history');
    await page.getByRole('link', { name: /^Change and run again/ }).last().click();
    await page.waitForFunction(() => document.querySelector('textarea')?.value === 'remote customer support jobs');
  });

  test('from a result: a wrong detail is put right, a letter and an application are made, nothing is sent', async () => {
    const { page, WEB } = s;
    await page.goto(`${WEB}/researcher?tab=history`);
    await page.getByRole('link', { name: /^Open:/ }).first().click();
    const card = page.locator('article').filter({ hasText: 'Customer Support Night Team' });
    await card.getByRole('button', { name: 'More' }).click();
    for (const name of ['Tailored resume', 'Cover letter']) assert.ok(await card.getByRole('button', { name }).isVisible());
    await both(page, 'more-actions');
    await card.getByRole('link', { name: 'Report wrong details' }).click();
    await page.waitForURL(/\/job\/[a-f0-9]{24}#wrong$/);
    const box = page.locator('#wrong');
    await box.getByLabel('What is wrong').selectOption('company');
    assert.ok(await box.getByRole('button', { name: 'Correct it' }).isDisabled());
    await box.getByLabel('Right is').fill('Fogwich Example Ltd');
    await box.getByRole('button', { name: 'Correct it' }).click();
    await box.getByText('(was Fogwich)').waitFor();
    await box.getByLabel('What is wrong').selectOption('years');
    await box.getByLabel('The listing does not say it').check();
    await box.getByRole('button', { name: 'Correct it' }).click();
    await box.getByText('not stated').first().waitFor();
    await both(page, 'corrected');
    await box.getByRole('button', { name: 'Undo' }).last().click();
    await page.waitForFunction(() => document.querySelectorAll('#wrong li').length === 1);
    await page.getByRole('button', { name: 'Cover letter' }).click();
    await page.waitForURL(/\/resume-studio\?doc=/);
    await page.getByText('Fogwich Example Ltd').first().waitFor();
    await page.goBack();
    await page.getByRole('button', { name: 'Track application' }).click();
    await page.waitForURL(/\/applications\/[a-f0-9]{24}/);
    const sent = await call(page, WEB, 'GET', '/approvals');
    assert.equal(((sent.body ?? sent).items ?? sent.body ?? sent).length ?? 0, 0);
  });

  test('ten views on the same list in Job research', async () => {
    const { page, WEB } = s;
    await page.goto(`${WEB}/jobs?minScore=0`);
    const show = page.getByLabel('Show', { exact: true });
    await show.waitFor();
    for (const [value, address] of [['posts', 'origin=post'], ['recruiters', 'author=recruiters'], ['contract', 'kind=contract'], ['check', 'risk=ask'], ['saved', 'saved=true']]) {
      await show.selectOption(value);
      await page.waitForURL(new RegExp(address));
      assert.equal(await show.inputValue(), value);
    }
    assert.equal(await show.locator('option').count(), 10);
    await both(page, 'views');
  });
});
