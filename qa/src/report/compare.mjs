/** Comparison with the run before of the same kind, and tests that are unreliable over time. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { inLocal } from '../paths.mjs';

const file = () => inLocal('history.json');
export const history = () => { if (!existsSync(file())) return { runs: [], tests: {}, features: {} }; try { return JSON.parse(readFileSync(file(), 'utf8')); } catch { return { runs: [], tests: {}, features: {} }; } };
const idOf = (r) => `${r.project ? `${r.project}|` : ''}${r.file}|${r.title}`;
const LETTER = { passed: 'P', failed: 'F', flaky: 'f', skipped: 'S' };

export function compare(h, { profile, scope, results }) {
  const last = [...h.runs].reverse().find((r) => r.profile === profile && r.scope === scope && !r.stopped);
  const now = new Map(results.map((r) => [idOf(r), LETTER[r.status]]));
  if (!last) return { with: null, note: 'There is no earlier run of this kind.' };
  const was = new Map(Object.entries(h.tests).flatMap(([id, t]) => { const x = t.find((e) => e[0] === last.id); return x ? [[id, x[1]]] : []; }));
  const pick = (f) => [...now].filter(([id, s]) => f(s, was.get(id))).map(([id]) => id);
  return {
    with: last.id, at: last.at, commit: last.commit,
    newlyFailed: pick((s, w) => s === 'F' && w && w !== 'F'), repaired: pick((s, w) => s !== 'F' && s !== 'S' && w === 'F'), stillFailed: pick((s, w) => s === 'F' && w === 'F'),
    newTests: pick((_s, w) => w === undefined).length, missingTests: [...was.keys()].filter((id) => !now.has(id)).length,
    totals: { before: last.totals, now: totalsOf(results) }, msBefore: last.ms,
  };
}
export const totalsOf = (results) => ({ total: results.length, passed: results.filter((r) => r.status === 'passed' || r.status === 'flaky').length, failed: results.filter((r) => r.status === 'failed').length, skipped: results.filter((r) => r.status === 'skipped').length, flaky: results.filter((r) => r.status === 'flaky').length });

/** Keeps the last 20 answers of each test. A test that changed its answer on the same version is unreliable. */
export function remember(h, { id, at, profile, scope, commit, version, results, ms, stopped, features }) {
  h.runs.push({ id, at, profile, scope, commit, version, ms, stopped: !!stopped, totals: totalsOf(results) });
  h.runs = h.runs.slice(-60);
  if (!stopped) for (const r of results) { const k = idOf(r); (h.tests[k] ??= []).push([id, LETTER[r.status], version]); h.tests[k] = h.tests[k].slice(-20); }
  h.features = { ...h.features, ...features };
  writeFileSync(file(), JSON.stringify(h), { mode: 0o600 });
}
export function unreliable(h) {
  return Object.entries(h.tests).flatMap(([id, t]) => {
    const flaky = t.filter((x) => x[1] === 'f').length;
    const changed = [...Map.groupBy(t.filter((x) => 'PFf'.includes(x[1])), (x) => x[2]).values()].some((g) => new Set(g.map((x) => (x[1] === 'F' ? 'F' : 'P'))).size > 1);
    return flaky || changed ? [{ test: id.split('|').at(-1), file: id.split('|').at(-2), runs: t.length, unreliable: flaky, changed }] : [];
  });
}
