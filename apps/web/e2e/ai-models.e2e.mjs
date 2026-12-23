// The AI models page against a FAKE OpenRouter on this computer. No real key, no real model.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';
import { call, register, toastOf, useStack } from './harness.mjs';

const { fakeOpenRouter } = createRequire(import.meta.url)('../../../packages/ai/testing/fake-openrouter.cjs');
const PORT = 4300;
const or = fakeOpenRouter();
before(() => or.listen(PORT));
after(() => or.stop());
const s = useStack('aimodels', 23, { env: { OPENROUTER_BASE_URL: `http://127.0.0.1:${PORT}/api/v1` } });

const axe = async (p) => {
  if (!process.env.AXE_PATH) return;
  await p.waitForTimeout(600); // a message that is still fading in
  await p.addScriptTag({ path: process.env.AXE_PATH });
  const bad = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`));
  assert.deepEqual(bad, []);
};

describe('AI models', { concurrency: false }, () => {
  test('a key is checked, shown with four characters, and the test asks real questions', async () => {
    const { page, WEB } = s;
    await register(page, WEB, s.OWNER, true);
    await page.goto(`${WEB}/ai-models`);
    await page.getByRole('button', { name: 'Add key' }).click();
    await page.getByRole('dialog').getByLabel(/^Key/).fill(or.KEY);
    await page.getByRole('button', { name: 'Save and check' }).click();
    await page.getByText('Connected', { exact: true }).waitFor();
    assert.ok(await page.getByText('sk-or-…abcd').isVisible());
    assert.ok(!(await page.content()).includes('fixture-0000'));
    assert.equal(or.asked.length, 0);
    await page.getByRole('button', { name: 'Test connection and models' }).click();
    await toastOf(page, /(\d) of \1 models passed/).waitFor();
    assert.ok(or.asked.length > 2);
    await page.getByText(`${or.used} of 50 free requests used today`).waitFor();
  });

  test('work: the model in use is named, and your own order is kept', async () => {
    const { page, WEB } = s;
    await page.goto(`${WEB}/ai-models?tab=work`);
    await page.getByText('In use').first().waitFor();
    await page.getByRole('button', { name: 'Change the models for: Read listings and posts' }).click();
    const box = page.getByRole('dialog');
    const first = await box.locator('li').first().innerText();
    await box.getByRole('button', { name: /^Move .* down$/ }).first().click();
    assert.notEqual(await box.locator('li').first().innerText(), first);
    await box.getByRole('button', { name: 'Save order' }).click();
    await page.getByText('This is your own order.').waitFor();
    // Only models that keep nothing can be chosen for your own texts.
    await page.getByRole('button', { name: 'Change the models for: Write for you' }).click();
    assert.ok(!(await box.innerText()).includes('super'));
    await page.keyboard.press('Escape');
  });

  test('models: list, search, switch and a single test', async () => {
    const { page, WEB } = s;
    await page.goto(`${WEB}/ai-models?tab=models`);
    await page.getByLabel('Search').fill('particle');
    const row = page.locator('tbody tr');
    await row.first().waitFor();
    assert.equal(await row.count(), 1);
    await page.getByRole('button', { name: /^Test / }).click();
    await toastOf(page, 'It passed').waitFor();
    await row.getByText('Passed').waitFor();
    await page.getByRole('checkbox').first().click();
    await toastOf(page, 'Saved').waitFor();
    assert.ok((await call(page, WEB, 'GET', '/ai/models')).body.items.find((m) => m.id.startsWith('particle')).on === false);
  });

  test('paid models need a limit, and a used up day is said with its time', async () => {
    const { page, WEB } = s;
    await page.goto(`${WEB}/ai-models`);
    const free = page.getByRole('checkbox', { name: 'Free models only' });
    await free.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Keep free only' }).click();
    assert.equal(await free.isChecked(), true);
    await s.db.collection('settings').updateOne({}, { $set: { 'ai.openrouter.quota': { used: 50, limit: 50, at: new Date(), until: new Date(Date.now() + 3600_000) } } });
    await page.reload();
    await page.getByText('OpenRouter refuses more until', { exact: false }).waitFor();
    await page.getByText('The free AI requests of today are used up.').first().waitFor();
    await page.goto(`${WEB}/ai-models?tab=use`);
    await page.getByText('By work, 30 days').waitFor();
  });

  test('on a phone nothing is cut off on any of the four tabs', async () => {
    const { page, WEB } = s;
    await page.setViewportSize({ width: 390, height: 844 });
    for (const tab of ['connection', 'work', 'models', 'use']) {
      await page.goto(`${WEB}/ai-models?tab=${tab}`);
      await page.waitForLoadState('networkidle');
      assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390, tab);
      await axe(page);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/ai-${tab}-phone.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const tab of ['connection', 'work', 'models', 'use']) {
      await page.goto(`${WEB}/ai-models?tab=${tab}`);
      await page.waitForLoadState('networkidle');
      await axe(page);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/ai-${tab}.png`, fullPage: true });
    }
  });
});
