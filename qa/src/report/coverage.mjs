/** Coverage is counted from what really ran. A feature is a page, or a group of routes with the same beginning. */
import { MODULES } from '../map/modules.mjs';

const KINDS = ['frontend', 'api', 'rules', 'database', 'integration', 'security'];
export const KIND_NAMES = { frontend: 'Page test', api: 'Server test', rules: 'Rule test', database: 'Database test', integration: 'Connection test', security: 'Security test' };
const good = (r) => r.status === 'passed' || r.status === 'flaky';
const folder = (r) => r.file.match(/^qa\/tests\/(\w+)\//)?.[1];

function kindsOf(r) {
  const f = folder(r); const k = new Set();
  if (['pages', 'journeys', 'speed'].includes(f) || r.file.startsWith('apps/web/')) k.add('frontend');
  if (f === 'api' || r.file.startsWith('apps/api/')) k.add('api');
  if (['rules', 'scenarios'].includes(f) || r.file.startsWith('packages/shared')) k.add('rules');
  if (['integrations', 'last', 'real'].includes(f) || /packages\/(ai|integrations|mcp)/.test(r.file)) k.add('integration');
  if (f === 'security') k.add('security');
  if (r.tags?.includes('@db') || r.file.startsWith('apps/api/test/')) k.add('database');
  return k;
}
const group = (path) => { const p = path.split('/').filter(Boolean); return `/${p[0]}${p[1] && !p[1].startsWith(':') && ['settings', 'email', 'growth', 'ai', 'freelance'].includes(p[0]) ? `/${p[1]}` : ''}`; };

export function coverage({ map, requests, results, before = {}, pages = [], run, scope = null }) {
  const opened = new Map(pages.map((p) => [p.route ?? p.path, p]));
  const byRoute = new Map(requests.list.map((r) => [r.key, r]));
  const per = new Map(MODULES.map((m) => [m.key, { kinds: Object.fromEntries(KINDS.map((k) => [k, { passed: 0, failed: 0 }])), tests: 0, failed: 0, skipped: 0 }]));
  for (const r of results) for (const m of r.modules) { const x = per.get(m); if (!x) continue; x.tests++; if (r.status === 'skipped') { x.skipped++; continue; } if (!good(r)) x.failed++; for (const k of kindsOf(r)) x.kinds[k][good(r) ? 'passed' : 'failed']++; }
  /** @type {any[]} */ const features = [];
  for (const [name, routes] of Map.groupBy(map.routes, (r) => `${r.module}|${group(r.path)}`)) {
    const [module, path] = name.split('|');
    const list = routes.map((r) => byRoute.get(r.key));
    const n = (f) => list.filter(f).length;
    const x = per.get(module);
    features.push({ kind: 'routes', name: path, module, routes: routes.length, ok: n((r) => r?.ok), refused: n((r) => r?.refused), byPage: n((r) => r?.browser), missing: list.filter((r) => !r?.ok).map((r) => r?.key), tests: { frontend: n((r) => r?.browser) > 0, api: n((r) => r?.okBy.some((s) => s === 'api' || s === 'copy')) > 0, rules: !!x?.kinds.rules.passed, database: !!x?.kinds.database.passed, integration: !!x?.kinds.integration.passed, security: n((r) => r?.refused) > 0 } });
  }
  for (const p of map.pages) { const o = opened.get(p.path); features.push({ kind: 'page', name: p.path, module: p.module, opened: o?.opened ?? 0, tests: { frontend: !!o, api: null, rules: null, database: null, integration: null, security: p.private ? !!results.find((r) => good(r) && r.title.includes('without login') && r.file.includes('/pages/') && r.title.endsWith(` ${p.path}`)) : null } }); }
  for (const f of features) {
    const outside = scope && !scope.includes(f.module);
    // An area that this run did not want to test says nothing about the area.
    f.status = outside ? 'NOT_APPLICABLE' : f.kind === 'page' ? (f.opened ? 'COVERED' : 'NOT_COVERED') : !f.ok ? (f.refused ? 'PARTIALLY_COVERED' : 'NOT_COVERED') : f.ok === f.routes && f.refused > 0 ? 'COVERED' : 'PARTIALLY_COVERED';
    const key = `${f.kind}:${f.module}:${f.name}`;
    f.last_successful_run = f.status === 'COVERED' ? run : (before[key] ?? null);
  }
  const modules = MODULES.map((m) => {
    const x = per.get(m.key); const mine = features.filter((f) => f.module === m.key);
    const kinds = Object.fromEntries(KINDS.map((k) => [k, x.kinds[k].failed ? 'FAILED' : x.kinds[k].passed ? 'COVERED' : 'NOT_COVERED']));
    const all = mine.length ? mine.every((f) => f.status === 'COVERED') : x.tests > 0;
    return { key: m.key, letter: m.letter, name: m.name, tests: x.tests, failed: x.failed, skipped: x.skipped, kinds, numbers: x.kinds, features: mine.length, covered: mine.filter((f) => f.status === 'COVERED').length, status: scope && !scope.includes(m.key) ? 'NOT_APPLICABLE' : !x.tests ? 'NOT_COVERED' : all ? 'COVERED' : 'PARTIALLY_COVERED' };
  });
  return {
    counted: 'Every number is counted from the requests and tests of this run. Nothing is estimated.',
    routes: { all: requests.routes, called: requests.called, withSuccess: requests.ok, withRefusal: requests.refused, neverCalled: requests.never, neverWithSuccess: requests.neverOk, writesWithoutRefusal: requests.writesWithoutRefusal },
    pages: { all: map.pages.length, opened: map.pages.filter((p) => opened.has(p.path)).length, notOpened: map.pages.filter((p) => !opened.has(p.path)).map((p) => p.path) },
    modules, features,
  };
}
export const featureKeys = (c) => Object.fromEntries(c.features.filter((f) => f.last_successful_run).map((f) => [`${f.kind}:${f.module}:${f.name}`, f.last_successful_run]));
