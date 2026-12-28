/** Counts what the recorder wrote down: which routes answered with success, which refused, which were never called. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { moduleOfRoute } from '../map/modules.mjs';
import { median } from './numbers.mjs';

/** Finds the route of an address. The one with the fewest filled-in parts first, as the server does it. */
export function router(routes) {
  const by = Map.groupBy(routes, (r) => `${r.method} ${r.path.split('/').length}`);
  for (const l of by.values()) l.sort((a, b) => (a.path.match(/:/g)?.length ?? 0) - (b.path.match(/:/g)?.length ?? 0));
  const cache = new Map();
  return (method, path) => {
    const k = `${method} ${path}`;
    if (cache.has(k)) return cache.get(k);
    const p = path.replace(/^\/api\/v1/, '').replace(/\/$/, '').split('/');
    const hit = (by.get(`${method} ${p.length}`) ?? []).find((r) => r.path.split('/').every((x, i) => x.startsWith(':') || x === p[i])) ?? null;
    cache.set(k, hit);
    return hit;
  };
}
export function readRequests(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => { const suite = f.replace(/-\d+\.jsonl$/, ''); return readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [{ ...JSON.parse(l), suite }]; } catch { return []; } }); });
}
/** `outages`: an internal error while a test had switched the database off is not a finding; what the person sees then has its own test. */
export function countRequests(routes, requests, outages = []) {
  const away = (q) => outages.some(([from, to]) => q.t >= from && q.t - q.ms <= to);
  const find = router(routes);
  const seen = new Map(routes.map((r) => [r.key ?? `${r.method} ${r.path}`, { key: r.key ?? `${r.method} ${r.path}`, module: r.module ?? moduleOfRoute(r.path), file: r.file, ok: 0, refused: 0, error: 0, browser: 0, suites: new Set(), okBy: new Set(), ms: [] }]));
  const strange = new Map(); const crashes = new Map();
  for (const q of requests) {
    const r = find(q.m, q.p);
    if (!r) { const k = `${q.m} ${q.p.replace(/[0-9a-f]{24}/g, ':id')}`; strange.set(k, (strange.get(k) ?? 0) + 1); continue; }
    const s = seen.get(r.key ?? `${r.method} ${r.path}`);
    s.suites.add(q.suite);
    if (q.b || q.suite === 'browser') s.browser++;
    // The browser follows a move by itself; 3xx is an answer with success.
    if (q.s < 400) { s.ok++; s.okBy.add(q.suite); if (q.suite === 'copy') s.ms.push(q.ms); } else if (q.s < 500) s.refused++; else { s.error++; if (q.suite === 'copy' && q.s === 500 && !away(q)) { const c = crashes.get(s.key) ?? { key: s.key, module: s.module, file: s.file, status: q.s, times: 0 }; c.times++; crashes.set(s.key, c); } }
  }
  const list = [...seen.values()].map((s) => ({ ...s, suites: [...s.suites].sort(), okBy: [...s.okBy].sort(), ms: median(s.ms), calls: s.ok + s.refused + s.error }));
  const n = (f) => list.filter(f).length;
  const writes = (s) => !s.key.startsWith('GET ');
  return {
    total: requests.length, routes: list.length, called: n((s) => s.calls), ok: n((s) => s.ok), refused: n((s) => s.refused), never: list.filter((s) => !s.calls).map((s) => s.key),
    neverOk: list.filter((s) => s.calls && !s.ok).map((s) => s.key), writesWithoutRefusal: list.filter((s) => writes(s) && !s.refused).map((s) => s.key), browser: n((s) => s.browser),
    crashes: [...crashes.values()], strange: [...strange].map(([key, times]) => ({ key, times })), list,
  };
}
