// Browser end-to-end tests for hiring posts: adding, checking, the one list for jobs and posts, risk, sources and contacts.
// All posts, names and addresses are FIXTURES written for this test.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, register, toastOf, useStack } from './harness.mjs';

const x = useStack('hiring', 10);
const { WEB, OWNER } = x;
let page;
const toast = (text) => toastOf(page, text);
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const REACT = `We are hiring!
Senior React Developer at Fogwich Labs
Location: Ahmedabad (Hybrid)
Experience: 4-6 years
Skills: React, TypeScript, Node.js
Salary: 12-18 LPA
Send your resume to careers@fogwich.example.com`;
const FEE = `Hiring: Data Entry Operator at Quillmarsh Services
Work from home. Pay a registration fee of Rs 1500 to confirm your seat.
Send your Aadhaar and bank details to hr@quillmarsh.example.com`;
const fits = async (p, path) => assert.ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, `${path} is wider than the screen`);
/** Every control and field has a name a screen reader can say, and no id is used twice. */
const nameless = () => page.evaluate(() => {
  const shown = (e) => e.checkVisibility() && !e.closest('[aria-hidden="true"]');
  const name = (e) => e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') ?? '').split(' ').map((i) => document.getElementById(i)?.textContent).join('') || [...(e.labels ?? [])].map((l) => l.textContent).join('') || e.textContent.trim() || e.title;
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  return [...[...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea')].filter((e) => shown(e) && !name(e)).map((e) => e.outerHTML.slice(0, 120)), ...ids.filter((v, i) => ids.indexOf(v) !== i).map((v) => `id twice: ${v}`)];
});

describe('Hiring posts', () => {
  before(async () => {
    ({ page } = x);
    await register(page, WEB, OWNER, true);
    for (const title of ['React.js', 'Node.js']) await api('POST', '/profile/items', { type: 'skill', title });
  });

  test('a pasted post is read, corrected, checked and added, and the menu counts what waits', async () => {
    await page.goto(`${WEB}/hiring-posts`);
    await page.waitForURL(/\/hiring-feed\?add=1/);
    const form = page.getByRole('dialog', { name: 'Add a post' });
    await form.getByLabel('Text of the post').fill(REACT);
    await form.getByText('Who wrote it and when').click();
    await form.getByLabel('Name', { exact: true }).fill('Tobin Fixture');
    await form.getByRole('button', { name: 'Read the post' }).click();
    await page.getByRole('heading', { name: 'Senior React Developer' }).waitFor();
    assert.equal((await api('GET', '/home/nav')).posts, 1);
    await page.getByText('Based on', { exact: false }).first().waitFor();
    assert.deepEqual(await nameless(), []);
    await page.getByRole('button', { name: 'Correct', exact: true }).click();
    const edit = page.getByRole('form', { name: /^Correct Senior React Developer/ });
    await edit.getByLabel('Joining').fill('Within 30 days');
    await edit.getByRole('button', { name: 'Save' }).click();
    await page.getByText('entered by you').waitFor();
    await page.getByRole('button', { name: 'Add to my list' }).click();
    await toast(/1 added to your list/).waitFor();
    assert.equal((await api('GET', '/home/nav')).posts, 0);
  });

  test('a post that announces no work never becomes an opening', async () => {
    const p = await api('POST', '/posts', { text: 'I am looking for a new job as a React developer. Please like and share so that recruiters see this.' });
    await page.goto(`${WEB}/hiring-feed?open=${p.id}`);
    await page.getByRole('heading', { name: /^Not an opening/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add to my list' }).count(), 0);
    assert.equal((await api('GET', '/jobs?origin=post')).total, 1);
  });

  test('one list: jobs and posts, a switch with counts, more filters, and cards with every action', async () => {
    await api('POST', '/jobs/import', { title: 'FIXTURE Node.js engineer', company: 'Example Labs', location: 'Remote', description: 'We need Node.js, React and MongoDB. Build REST APIs.' });
    await page.goto(`${WEB}/jobs?minScore=0`);
    await page.getByRole('link', { name: 'FIXTURE Node.js engineer', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Senior React Developer', exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Hiring posts 1' }).click();
    await page.waitForURL(/origin=post/);
    await page.getByRole('link', { name: 'FIXTURE Node.js engineer', exact: true }).waitFor({ state: 'detached' });
    await page.getByRole('tab', { name: 'All 2' }).click();
    await page.getByRole('button', { name: 'More filters' }).click();
    const more = page.getByRole('form', { name: 'More filters' });
    await more.getByLabel('Company').fill('fogwich');
    await more.getByLabel('Lowest pay in a year').fill('1500000');
    await more.getByRole('button', { name: 'Apply filters' }).click();
    await page.waitForURL(/company=fogwich/);
    await page.getByRole('link', { name: 'FIXTURE Node.js engineer', exact: true }).waitFor({ state: 'detached' });
    await page.getByRole('link', { name: 'Senior React Developer', exact: true }).waitFor();
    assert.deepEqual(await nameless(), []);
    await more.getByRole('button', { name: 'Clear these' }).click();
    await page.getByRole('tab', { name: 'Cards' }).click();
    const card = page.getByRole('article').filter({ hasText: 'Senior React Developer' });
    await card.getByText('Hiring post', { exact: true }).waitFor();
    await card.getByText('Posted by Tobin Fixture', { exact: false }).waitFor();
    await card.getByText('12-18 LPA', { exact: false }).waitFor();
    await page.getByRole('article').filter({ hasText: 'FIXTURE Node.js engineer' }).getByText('Formal job', { exact: true }).waitFor();
    await card.getByRole('button', { name: 'More' }).click();
    await card.getByRole('button', { name: 'Track application' }).waitFor();
    assert.deepEqual(await nameless(), []);
  });

  test('the job page: risk with reasons and your report, original text, a possible twin that is joined and taken apart', async () => {
    const p = await api('POST', '/posts', { text: FEE, authorName: 'Rusk Fixture' });
    const id = (await api('POST', `/posts/${p.id}/accept`, {})).created[0];
    await page.goto(`${WEB}/job/${id}`);
    const risk = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Worth checking' }) }).last();
    await risk.getByText(/registration fee/i).first().waitFor();
    // All cards are there before the words are counted.
    await page.getByText('Nobody is called dishonest here').nth(1).waitFor();
    assert.equal(await page.getByText(/fraud|scam/i).count(), 0);
    await risk.getByRole('button', { name: 'Report as suspicious' }).click();
    await risk.getByText(/You reported this opening/).waitFor();
    await risk.getByRole('button', { name: 'Take back' }).click();
    await risk.getByRole('button', { name: 'Report as suspicious' }).waitFor();
    await page.getByRole('button', { name: 'Original text' }).click();
    await page.getByRole('region', { name: 'Original text' }).getByText('Aadhaar', { exact: false }).waitFor();
    const react = (await api('GET', '/jobs?origin=post&company=fogwich')).items[0]._id;
    const other = (await api('GET', '/jobs?origin=listing')).items[0]._id;
    await api('POST', `/jobs/${react}/merge`, { otherId: other });
    await page.goto(`${WEB}/job/${other}`);
    await page.getByRole('link', { name: 'Open the one that stayed' }).click();
    await page.getByRole('heading', { level: 1, name: 'Senior React Developer' }).waitFor();
    await page.getByText(/joined by you/).waitFor();
    await page.getByRole('button', { name: 'Undo' }).click();
    await toast('Two openings again').waitFor();
    assert.deepEqual(await nameless(), []);
  });

  test('the person behind a post: contact, "I wrote to them", status and relationship from the records', async () => {
    const id = (await api('GET', '/jobs?origin=post&company=fogwich')).items[0]._id;
    await page.goto(`${WEB}/job/${id}`);
    await page.getByRole('button', { name: 'I wrote to them' }).click();
    await page.getByLabel('How you wrote').selectOption('whatsapp');
    await page.getByRole('button', { name: 'Write it down' }).click();
    await toast('Written down for Tobin Fixture').waitFor();
    const c = (await api('GET', '/contacts?q=Tobin')).items[0];
    assert.equal(c.status, 'contacted');
    await page.goto(`${WEB}/contacts/${c._id}`);
    await page.getByText('One-sided').waitFor();
    assert.equal(await page.getByLabel('Status').locator('option:checked').textContent(), 'Message sent');
    assert.deepEqual(await nameless(), []);
  });

  test('works with the keyboard alone', async () => {
    await page.goto(`${WEB}/hiring-feed`);
    const open = page.getByRole('button', { name: 'Add a post' }).first();
    await open.focus();
    await page.keyboard.press('Enter');
    const form = page.getByRole('dialog', { name: 'Add a post' });
    await form.waitFor();
    assert.ok(await page.evaluate(() => !!document.activeElement.closest('[role=dialog]')), 'focus moves into the dialog');
    await page.keyboard.press('Escape');
    await form.waitFor({ state: 'detached' });
    const seen = new Set();
    await page.goto(`${WEB}/jobs?view=cards&minScore=0`);
    await page.getByRole('article').first().waitFor();
    for (let i = 0; i < 90 && !seen.has('More'); i++) {
      await page.keyboard.press('Tab');
      seen.add(await page.evaluate(() => document.activeElement.textContent.trim()));
    }
    assert.ok(seen.has('More filters') && seen.has('More'), `reached: ${[...seen].slice(0, 60).join(' | ')}`);
  });

  test('fits a phone', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    const post = (await api('GET', '/posts?state=listed')).items[0].id;
    const id = (await api('GET', '/jobs?origin=post&company=fogwich')).items[0]._id;
    const who = (await api('GET', '/contacts')).items[0]._id;
    for (const path of ['/hiring-feed', '/hiring-feed?add=1', `/hiring-feed?view=listed&open=${post}`, '/jobs?minScore=0', '/jobs?minScore=0&view=cards&company=fogwich', `/job/${id}`, `/contacts/${who}`]) {
      await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      await page.locator('h1, [role=dialog]').first().waitFor();
      await fits(page, path);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
