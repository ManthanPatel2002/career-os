// What AI adds to a research, in the browser. The job sites and OpenRouter are FAKES on this computer.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { call, register, useStack } from './harness.mjs';

const { fakeOpenRouter } = createRequire(import.meta.url)('../../../packages/ai/testing/fake-openrouter.cjs');
const PORT = 4301;
const or = fakeOpenRouter();
before(() => or.listen(PORT));
after(() => or.stop());
const dir = mkdtempSync(join(tmpdir(), 'careeros-sites-'));
const FILE = join(dir, 'sites.json');
const sites = (x) => writeFileSync(FILE, JSON.stringify(x));
sites({});
after(() => rmSync(dir, { recursive: true, force: true }));
const s = useStack('researcherai', 25, { env: { FAKE_SITES: FILE, NODE_OPTIONS: `--require ${resolve(import.meta.dirname, 'fake-sites.cjs')}`, OPENROUTER_BASE_URL: `http://127.0.0.1:${PORT}/api/v1` } });

const TEXT = 'You answer questions of customers by phone and email, write down what they need and help them kindly. You need 2+ years of experience in customer support and good English. This position means forty hours each week. We work in small teams and plan our shifts together.';
const job = (id, title, company) => ({ id, title, company, place: 'India', hours: 5, text: TEXT });
const look = async (p, name) => {
  await p.waitForTimeout(400);
  for (const [size, width] of [['desktop', 1440], ['phone', 390]]) {
    await p.setViewportSize({ width, height: 900 });
    await p.waitForTimeout(200);
    if (process.env.E2E_SHOTS) await p.screenshot({ path: join(process.env.E2E_SHOTS, `researcher-ai-${name}-${size}.png`), fullPage: true });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${name} is wider than the screen`);
    if (process.env.AXE_PATH) {
      await p.addScriptTag({ path: process.env.AXE_PATH });
      assert.deepEqual(await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`)), [], name);
    }
  }
  await p.setViewportSize({ width: 1440, height: 900 });
};
const start = async (page, WEB, text) => {
  await page.goto(`${WEB}/researcher`);
  await page.getByLabel('What are you looking for?').fill(text);
  await page.getByRole('button', { name: 'Start research' }).click();
  await page.waitForURL(/\/researcher\/[a-f0-9]{24}/);
  await page.getByText('Finished', { exact: true }).waitFor();
};

describe('AI in a research', { concurrency: false }, () => {
  test('details read by AI are marked, and the page of the opening shows their words', async () => {
    const { page, WEB } = s;
    await register(page, WEB, s.OWNER, true);
    await call(page, WEB, 'PUT', '/job-sources/remotive', { enabled: true });
    await call(page, WEB, 'PUT', '/ai/key', { key: or.KEY });
    await call(page, WEB, 'POST', '/ai/test');
    or.reply = (text) => (text.includes('UNTRUSTED_LISTING_') ? { items: [...text.matchAll(/<UNTRUSTED_LISTING_(\d+)>/g)].map((m) => ({ n: Number(m[1]), employment: { value: 'full_time', quote: 'forty hours each week' }, pay: { value: '$90,000', quote: '$90,000 a year' } })) }
      : text.includes('UNTRUSTED_TITLES') ? { text: 'The openings that fit are for customer support. Other sites were not searched.' } : {});
    sites({ remotive: { jobs: [job('1', 'Customer Support Associate', 'Tidewell'), job('2', 'Customer Support Specialist', 'Marlowe & Finch')] } });
    await start(page, WEB, 'customer support jobs');
    await page.getByText('Read with AI').first().waitFor();
    await page.getByText('The openings that fit are for customer support.').waitFor();
    assert.ok(await page.getByText(/^\d+ requests? with /).isVisible());
    await look(page, 'read');
    await page.getByRole('link', { name: 'Customer Support Associate' }).first().click();
    await page.getByRole('heading', { name: 'Read by AI' }).waitFor();
    await page.getByText('“forty hours each week”').waitFor();
    // A figure that the listing does not name is not shown, only counted.
    assert.ok(!(await page.getByRole('main').innerText()).includes('90,000'));
    await page.getByText('1 detail was not used').waitFor();
    await look(page, 'job');
  });

  test('no free request left: everything is there, and the page says what waits and until when', async () => {
    const { page, WEB } = s;
    or.used = or.limit;
    sites({ remotive: { jobs: [job('3', 'Customer Support Lead', 'Fogwich'), job('4', 'Customer Support Agent', 'Harbour Lane')] } });
    await start(page, WEB, 'customer support jobs in India');
    await page.getByRole('heading', { name: 'Customer Support Lead' }).waitFor();
    await page.getByText(/\d openings still wait to be read\. The free AI requests of today are used up\. It goes on by itself from/).waitFor();
    await look(page, 'no-quota');
    await page.goto(`${WEB}/researcher`);
    await page.getByText('The free AI requests of today are used up.').first().waitFor();
    await look(page, 'start-no-quota');
  });
});
