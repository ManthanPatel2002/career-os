/** Speed, only with --full, alone and three times. The middle value counts, so one slow moment is not a fault. The limits are in config/settings.json. */
import { about, control, expect, run, test, until } from '../fixtures/qa.mjs';
import { opening, sites } from '../fixtures/steps.mjs';

const L = run.limits;
const middle = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
const three = async (f) => { const l = []; for (let n = 0; n < 3; n++) { const t = performance.now(); await f(n); l.push(Math.round(performance.now() - t)); } return middle(l); };
function judge(list) { about({ speed: list, severity: 'LOW' }); const late = list.filter((x) => !x.ok); expect(late.map((x) => `${x.what}: ${x.ms} ms, allowed ${x.limit} ms`), 'Slower than its limit in the middle of three tries').toEqual([]); }

test('the main pages open within their limit', { tag: ['@dashboard'] }, async ({ rich, context, page }) => {
  const { stateOf } = await import('../fixtures/qa.mjs'); test.setTimeout(240_000);
  await context.addCookies((await stateOf(rich.me)).cookies); await context.setExtraHTTPHeaders({ 'x-forwarded-for': rich.me.ip });
  const list = [];
  for (const p of ['/dashboard', '/jobs', '/applications', '/contacts', '/researcher', '/resume-studio', '/hiring-feed', '/analytics']) {
    const ms = await three(async () => { await page.goto(p); await page.getByRole('heading', { level: 1 }).first().waitFor(); await page.waitForLoadState('networkidle'); });
    list.push({ what: `Page ${p}`, ms, limit: L.pageLoadMs, ok: ms <= L.pageLoadMs });
  }
  judge(list);
});
test('the most used routes answer within their limit', { tag: ['@dashboard'] }, async ({ rich }) => {
  const list = [];
  for (const p of ['/dashboard', '/jobs', '/applications', '/contacts', '/resumes', '/profile', '/analytics/overview', '/audit-logs', '/inbox', '/notifications']) {
    if ((await rich.me.get(p)).status !== 200) continue;
    const ms = await three(() => rich.me.get(p)); list.push({ what: `Route ${p}`, ms, limit: L.apiMs, ok: ms <= L.apiMs });
  }
  expect(list.length).toBeGreaterThan(6); judge(list);
});
test('a research with 300 openings ends within its limit', { tag: ['@researcher'] }, async ({ me, world }) => {
  test.setTimeout(240_000);
  await sites(me, world, { remotive: { jobs: Array.from({ length: 150 }, (_, n) => opening(String(1000 + n))) }, jobicy: { jobs: Array.from({ length: 150 }, (_, n) => opening(String(5000 + n))) } });
  const ms = await three(async () => { const r = await me.ok('POST', '/research', { sentence: 'React developer jobs' }); await until('The end', async () => (/running|queued/.test((await me.ok('GET', `/research/${r._id ?? r.id}`)).status) ? null : true), { ms: 75_000, every: 200 }); });
  judge([{ what: 'Research with 300 openings', ms, limit: L.researchMs, ok: ms <= L.researchMs }]);
});
test('a page does not ask the server for the same thing again and again', { tag: ['@dashboard'] }, async ({ rich, context, page }) => {
  const { stateOf } = await import('../fixtures/qa.mjs'); await context.addCookies((await stateOf(rich.me)).cookies);
  const bad = [];
  for (const p of ['/dashboard', '/jobs', '/applications', '/contacts', '/resume-studio']) {
    const seen = new Map(); const on = (r) => { if (r.method() === 'GET' && r.url().includes('/api/v1/')) seen.set(r.url(), (seen.get(r.url()) ?? 0) + 1); };
    page.on('request', on); await page.goto(p); await page.waitForLoadState('networkidle'); page.off('request', on);
    for (const [u, n] of seen) if (n >= L.sameRequestTwice) bad.push(`${p}: ${new URL(u).pathname} ${n} times`);
  }
  expect(bad).toEqual([]);
});
test('the memory of the server does not keep growing (a warning sign, not a proof)', { tag: ['@dashboard'] }, async ({ rich }) => {
  test.setTimeout(240_000); about({ kind: 'suspected_bug', severity: 'LOW' });
  const round = async () => { for (let n = 0; n < 25; n++) await Promise.all(['/dashboard', '/jobs', '/applications', '/contacts', '/resumes', '/profile', '/inbox', '/analytics/overview'].map((p) => rich.me.get(p, { headers: { 'x-forwarded-for': `10.8.${n}.7` } }))); };
  const mb = async () => { await new Promise((r) => setTimeout(r, 2000)); const m = await control('memory'); return m.server ?? m.api; };
  await round(); await round(); const a = await mb(); await round(); await round(); await round(); const b = await mb();
  about({ speed: [{ what: `Memory of the server after 600 more requests (${a} → ${b} MB)`, ms: Math.max(0, b - a), limit: L.memoryGrowthMb, ok: b - a <= L.memoryGrowthMb }] });
  expect(b - a, 'MB more after the same work').toBeLessThanOrEqual(L.memoryGrowthMb);
});
