// Browser end-to-end tests for where posts come from: the services page, job alerts from Gmail and the browser button.
// Google is a FAKE (fake-google.cjs); all posts, people and addresses are FIXTURES. The extension is the real one, loaded into Chromium.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { call, register, toastOf, useStack } from './harness.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.E2E_PLAYWRIGHT ?? 'playwright');
const google = mkdtempSync(join(tmpdir(), 'careeros-fake-google-'));
const profile = mkdtempSync(join(tmpdir(), 'careeros-button-'));
const x = useStack('sources', 11, { env: { NODE_OPTIONS: `--require ${join(import.meta.dirname, 'fake-google.cjs')}`, FAKE_GOOGLE_DIR: google, GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture', FAKE_CLOSED: '1' } });
const { WEB, OWNER } = x;
const button$ = resolve(import.meta.dirname, '../../browser-button');
const POST = 'We are hiring a Senior React Developer at Fogwich Labs in Pune. 4-6 years of experience. Send your CV to careers@fogwich.example.com';
let page;
const toast = (text) => toastOf(page, text);
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const card = (id) => page.getByTestId(`account-${id}`);
const api = async (method, path, data) => (await call(page, WEB, method, path, data)).body;

describe('Where posts come from', () => {
  before(async () => {
    ({ page } = x);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: WEB });
    await page.context().route('https://accounts.google.com/**', (r) => {
      const u = new URL(r.request().url());
      return r.fulfill({ status: 302, headers: { location: `${WEB}/api/v1/email/gmail/callback?code=${u.searchParams.get('scope').includes('gmail.readonly') ? 'read' : 'send'}&state=${u.searchParams.get('state')}` } });
    });
    await register(page, WEB, OWNER, true);
  });
  after(() => { rmSync(google, { recursive: true, force: true }); rmSync(profile, { recursive: true, force: true }); });

  test('the services page says what each one is for you now', async () => {
    await page.goto(`${WEB}/accounts`);
    const part = page.getByRole('heading', { name: 'Where hiring posts come from' }).locator('xpath=ancestor::section[1]');
    for (const [id, state] of [['source:mastodon', 'Available'], ['source:hackernews', 'Available'], ['browser_button', 'Available'], ['reddit', 'Not supported'], ['chat_groups', 'Not supported']]) await part.getByTestId(`account-${id}`).getByText(state, { exact: true }).waitFor();
    await card('linkedin').getByText('By hand', { exact: true }).waitFor();
    await button('Details', card('source:mastodon')).click();
    await dialog().getByText('300 requests in 5 minutes', { exact: false }).waitFor();
    await dialog().getByText(/Authors who asked not to be indexed/).waitFor();
    await page.keyboard.press('Escape');
    // A failed test is said as it is.
    await button('Test now', card('source:mastodon')).click();
    await card('source:mastodon').getByText('Last test failed').or(card('source:mastodon').getByText(/HTTP 404|not a public/)).first().waitFor();
    assert.equal(await card('source:mastodon').getByText('Connected', { exact: true }).count(), 0);
  });

  test('job alerts: allowed at Google, only the chosen label, read now, and off again', async () => {
    writeFileSync(join(google, 'labels.json'), JSON.stringify([{ id: 'INBOX', name: 'INBOX', type: 'system' }, { id: 'L1', name: 'Job alerts', type: 'user' }, { id: 'L2', name: 'Family', type: 'user' }]));
    writeFileSync(join(google, 'mailbox.json'), JSON.stringify([
      { id: 'a1', threadId: 'a1', label: 'L1', at: Date.now() - 3600_000, from: 'Asha Fixture <asha@tidewell.example>', subject: 'Open position', body: 'We are hiring an Accountant at Tidewell Clinic in Surat. 3 years of experience. Send your CV to jobs@tidewell.example' },
      { id: 'a2', threadId: 'a2', label: 'L2', at: Date.now() - 3600_000, from: 'Aunt <aunt@family.example>', subject: 'Dinner', body: 'We are hiring a clown for the birthday. Call me.' },
    ]));
    await button('Connect', card('gmail')).click();
    await button('Connect Gmail', dialog()).click();
    await toast('Gmail connected').waitFor();
    const part = dialog().getByRole('region', { name: 'Job alerts' });
    await part.getByText('off', { exact: true }).waitFor();
    await button('Allow at Google', part).click();
    await part.getByRole('checkbox', { name: 'Job alerts' }).waitFor();
    assert.equal(await part.getByRole('checkbox', { name: 'INBOX' }).count(), 0);
    assert.equal(await button('Switch on', part).isDisabled(), true);
    await part.getByRole('checkbox', { name: 'Job alerts' }).check();
    await button('Switch on', part).click();
    await part.getByText('on', { exact: true }).waitFor();
    // The permission for alerts did not switch on reading answers.
    assert.equal((await api('GET', '/email/status')).reading.enabled, false);
    await button('Read now', part).click();
    await toast('1 email read').waitFor();
    await part.getByText(/Last read .*1 email/).waitFor();
    const jobs = (await api('GET', '/jobs?unscored=true&limit=50')).items;
    assert.deepEqual(jobs.map((j) => j.title), ['Accountant']);
    await button('Switch off', part).click();
    await part.getByText('off', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
  });

  // Google Chrome no longer loads an extension from a folder. Only the test browser does.
  const noExtension = process.env.E2E_NO_EXTENSION ? 'this browser cannot load an extension from a folder' : false;
  test('the browser button: a key, the settings, one click sends the selected text, a removed key stops', { skip: noExtension }, async () => {
    await page.goto(`${WEB}/accounts?open=browser_button`);
    await button('Make a key', dialog()).click();
    const key = await dialog().getByLabel('New key').inputValue();
    assert.match(key, /^cos_pat_/);
    // A page with a post, on this computer. Its script would notice any code of the extension that changes the page.
    const site = createServer((_q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>FIXTURE community</title><p id="p">${POST}</p>`); });
    await new Promise((done) => site.listen(3199, '127.0.0.1', done));
    const ctx = await chromium.launchPersistentContext(profile, { ...(process.env.E2E_BROWSER ? { executablePath: process.env.E2E_BROWSER } : { channel: 'chromium' }), args: [`--disable-extensions-except=${button$}`, `--load-extension=${button$}`] });
    try {
      const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
      const id = new URL(sw.url()).host;
      const opt = await ctx.newPage();
      await opt.goto(`chrome-extension://${id}/options.html`);
      await opt.getByLabel('Address of CareerOS').fill('https://careeros.example.com');
      await opt.getByLabel('Key', { exact: true }).fill(key);
      await opt.getByRole('button', { name: 'Save and test' }).click();
      await opt.getByText('Use an address on this computer', { exact: false }).waitFor();
      await opt.getByLabel('Address of CareerOS').fill(WEB);
      await opt.getByLabel('Key', { exact: true }).fill('cos_pat_wrong');
      await opt.getByRole('button', { name: 'Save and test' }).click();
      await opt.getByText('CareerOS does not accept this key', { exact: false }).waitFor();
      await opt.getByLabel('Key', { exact: true }).fill(key);
      await opt.getByRole('button', { name: 'Save and test' }).click();
      await opt.getByText('It works.', { exact: false }).waitFor();

      const at = await ctx.newPage();
      await at.goto('http://127.0.0.1:3199/post/1');
      const html = await at.content();
      // The right-click menu belongs to the browser and cannot be clicked by a test. This raises the event it raises.
      const click = async (info) => {
        const before = (await sw.evaluate(() => chrome.storage.local.get('last'))).last?.at ?? 0;
        await sw.evaluate((i) => chrome.contextMenus.onClicked.dispatch(i, {}), info);
        for (let n = 0; n < 100; n++) { const { last } = await sw.evaluate(() => chrome.storage.local.get('last')); if (last && last.at !== before) return last; await new Promise((r) => setTimeout(r, 100)); }
        throw new Error('no answer from the button');
      };
      assert.deepEqual(await click({ menuItemId: 'text', selectionText: POST, pageUrl: 'http://127.0.0.1:3199/post/1' }).then((r) => [r.ok, r.message]), [true, 'Added to your Hiring feed. Check there what was read.']);
      assert.equal((await click({ menuItemId: 'text', selectionText: POST, pageUrl: 'http://127.0.0.1:3199/post/1' })).message, 'CareerOS has this post already.');
      assert.equal((await click({ menuItemId: 'text', selectionText: 'short', pageUrl: 'http://127.0.0.1:3199/post/1' })).ok, false);
      assert.equal(await at.content(), html);
      const can = await sw.evaluate(() => ({ all: chrome.runtime.getManifest(), cookies: typeof chrome.cookies, tabs: typeof chrome.scripting, history: typeof chrome.history }));
      assert.deepEqual([can.all.permissions, can.all.host_permissions, can.all.content_scripts, can.cookies, can.tabs, can.history], [['contextMenus', 'storage', 'notifications'], ['http://localhost/*', 'http://127.0.0.1/*'], undefined, 'undefined', 'undefined', 'undefined']);

      await page.goto(`${WEB}/hiring-feed`);
      await page.getByText('Senior React Developer').first().waitFor();
      await page.goto(`${WEB}/accounts?open=browser_button`);
      await dialog().getByText(/1 post came in this way/).waitFor();
      await button('Remove', dialog().getByRole('list', { name: 'Keys' })).click();
      await toast('Key removed').waitFor();
      const gone = await click({ menuItemId: 'text', selectionText: `${POST} Again.`, pageUrl: 'http://127.0.0.1:3199/post/2' });
      assert.deepEqual([gone.ok, /does not accept this key/.test(gone.message)], [false, true]);
    } finally {
      await ctx.close();
      site.close();
    }
    await page.goto(`${WEB}/settings?tab=mcp`);
    await page.getByText('No tokens yet.').or(page.getByRole('heading', { level: 1 })).first().waitFor();
    assert.equal(await page.getByText('Browser button').count(), 0);
  });

  test('analytics: what came in as posts, by platform', async () => {
    await page.goto(`${WEB}/analytics?tab=jobs`);
    const part = page.getByRole('heading', { name: 'Hiring posts', exact: true }).locator('xpath=ancestor::section[1]');
    await part.getByText(/2 posts: 1 in your list, 1 to check/).waitFor();
    await page.getByText('Appears once you apply to a saved opening.').waitFor();
  });

  test('phone: the services page and both windows are not wider than the screen', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/accounts', '/accounts?open=browser_button', '/accounts?open=gmail', '/analytics?tab=jobs']) {
      await page.goto(`${WEB}${path}`);
      await (path.includes('open') ? dialog().getByRole('heading').first() : page.getByRole('heading', { level: 1 })).waitFor();
      await page.waitForTimeout(300);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), path);
    }
  });
});
