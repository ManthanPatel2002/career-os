/** Every page of the website, also the ones that somebody adds tomorrow: the list comes from the project map. */
import AxeBuilder from '@axe-core/playwright';
import { about, expect, map, note, run, stateOf, test, watch } from '../fixtures/qa.mjs';

const RECORD = { '/evidence/[id]': 'achievement', '/resume-studio/[id]': 'resume', '/resume-studio/[id]/tailor': 'tailored', '/researcher/[id]': 'research', '/job/[id]': 'job', '/companies/[id]': 'company', '/contacts/[id]': 'contact', '/recruiters/[id]': 'recruiter', '/applications/[id]': 'application', '/apply/[id]': 'session', '/interviews/[id]': 'prep' };
/** Pages that send you on to another page, and where to. */
const MOVES = { '/': '/dashboard' };
const MAIN = ['/dashboard', '/profile', '/resume-studio', '/researcher', '/jobs', '/hiring-feed', '/applications', '/contacts', '/inbox', '/settings', '/ai-models', '/automation'];
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const address = (p, ids) => p.replace('[segment]', 'remote').replace('[id]', () => { if (!RECORD[p]) throw new Error(`No record is named for the page ${p} (qa/tests/pages/pages.spec.mjs).`); return ids[RECORD[p]]; });

/** Text that is wider than the window. Areas that scroll by themselves are allowed. */
const tooWide = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth <= w + 1) return [];
  const inside = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') return true; } return false; };
  return [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > w + 1 && !inside(el); }).slice(0, 5).map((el) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 40)}" ends at ${Math.round(el.getBoundingClientRect().right)} of ${w}`);
});
const settled = async (page) => { await page.locator('h1').first().waitFor(); await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {}); await page.locator('[aria-busy="true"], .animate-pulse').first().waitFor({ state: 'detached', timeout: 8000 }).catch(() => {}); };

for (const p of map.pages) {
  const tags = [`@${p.module}`, ...(MAIN.includes(p.path) || p.path === '/login' ? ['@quick'] : [])];
  if (p.private) test(`without login ${p.path}`, { tag: [...tags, '@security', '@sev-high'] }, async ({ page, watcher }) => {
    about({ problem: `The page ${p.path} opens without login`, expected: 'Without login every private page leads to the login page.' });
    watcher.allow('401 ');
    await page.goto(address(p.path, new Proxy({}, { get: () => 'aaaaaaaaaaaaaaaaaaaaaaaa' })));
    await page.waitForURL(/\/login/);
    await expect(page.getByLabel('Password')).toBeVisible();
  });
  for (const [size, viewport] of Object.entries(SIZES)) test(`${size} ${p.path}`, { tag: [...tags, `@${size}`] }, async ({ browser, rich }, info) => {
    const context = await browser.newContext({ viewport, storageState: p.private || p.path === '/' ? await stateOf(rich.me) : undefined, baseURL: run.web, ...(size === 'phone' ? { hasTouch: true, isMobile: true } : {}), extraHTTPHeaders: { 'x-forwarded-for': rich.me.ip.replace(/\d+$/, String(info.workerIndex + 1)) } });
    const w = watch(context); const page = await context.newPage();
    if (!p.private) w.allow('401 GET /api/v1/auth/me');
    try {
      const where = address(p.path, rich.ids);
      const from = Date.now();
      await test.step(`Open ${where} (${size})`, async () => {
        const r = await page.goto(where);
        expect(r?.status(), `The page ${p.path} opens`).toBeLessThan(400);
        await settled(page);
      });
      note(info, 'pages', [{ path: p.path, route: p.path, ms: Date.now() - from, size }]);
      const at = new URL(page.url()).pathname;
      if (p.private) expect(at, `${p.path} opens for the person who is logged in`).not.toBe('/login');
      if (MOVES[p.path]) expect(at).toBe(MOVES[p.path]);
      await test.step('Read what the page shows', async () => {
        await expect(page.locator('h1').first(), 'The page has a heading').toHaveText(/\S/);
        const text = await page.locator('body').innerText();
        for (const bad of [/\bundefined\b/, /\bNaN\b/, /\[object Object\]/, /Something went wrong/i, /Invalid Date/]) expect(text, `The page ${p.path} shows no broken text`).not.toMatch(bad);
        const pictures = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.src && !i.naturalWidth).map((i) => i.src));
        expect(pictures, 'Every picture is there').toEqual([]);
      });
      await test.step('Look for text wider than the screen', async () => expect(await tooWide(page), `Nothing on ${p.path} is wider than the screen (${size})`).toEqual([]));
      await test.step('Look for errors inside the page', async () => { note(info, 'console', [...w.errors, ...w.console]); note(info, 'network', w.network); expect(w.problems(), `The page ${p.path} opens without an error`).toEqual([]); });
      await test.step('Check access for everybody (axe)', async () => {
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        const bad = r.violations.filter((v) => ['critical', 'serious'].includes(v.impact)).map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
        note(info, 'axe', { checked: r.passes.length, violations: r.violations.map((v) => v.id) });
        if (bad.length) { note(info, 'severity', 'LOW'); note(info, 'problem', `${p.path} cannot be used well by everybody: ${bad[0].split(':')[0]}`); }
        expect(bad, `The page ${p.path} can be used with a screen reader and is easy to read`).toEqual([]);
      });
      if (size === 'desktop') await test.step('Go through the page with the Tab key', async () => {
        const seen = new Set(); let hidden = null;
        for (let i = 0; i < 12; i++) {
          await page.keyboard.press('Tab');
          const f = await page.evaluate(() => {
            const e = document.activeElement; if (!e || e === document.body) return null;
            const s = getComputedStyle(e); const r = e.getBoundingClientRect(); const box = getComputedStyle(e.closest('label') ?? e);
            return { name: `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30)}`, key: [...document.querySelectorAll('*')].indexOf(e), shown: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none' || box.boxShadow !== 'none' || (r.width < 2 && r.height < 2) };
          });
          if (!f) continue;
          seen.add(f.key); if (!f.shown) hidden ??= f.name;
        }
        // An open dialog keeps the Tab key inside, so there are fewer controls to reach.
        const dialog = await page.getByRole('dialog').count();
        expect(seen.size, `The Tab key moves through ${p.path}`).toBeGreaterThan(p.path === '/login' || dialog ? 2 : 4);
        expect(hidden, 'Everybody can see which control the Tab key has reached').toBeNull();
      });
    } catch (e) { const path = info.outputPath('page.png'); await page.screenshot({ path }).then(() => info.attach('screenshot', { path, contentType: 'image/png' })).catch(() => {}); throw e; } finally { await context.close(); }
  });
}

test('every entry of the menu leads to a page', { tag: ['@dashboard', '@quick'] }, () => {
  const known = map.pages.map((p) => new RegExp(`^${p.path.replace(/\[\w+\]/g, '[^/]+')}$`));
  expect(map.menu.filter((m) => !known.some((re) => re.test(m.href.split(/[?#]/)[0]))).map((m) => m.href), 'No entry of the menu leads nowhere').toEqual([]);
  expect(map.menu.length).toBeGreaterThan(25);
});
