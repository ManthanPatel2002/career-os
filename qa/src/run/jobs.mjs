/** Runs test programs side by side as far as memory allows, and brings all their results into one form. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, inLocal } from '../paths.mjs';
import { memory } from '../stack/computer.mjs';
import { start, stop } from '../stack/processes.mjs';
import { MARK } from './reporters.mjs';

const DURATIONS = () => inLocal('durations.json');
const known = () => { try { return JSON.parse(readFileSync(DURATIONS(), 'utf8')); } catch { return {}; } };
/** How long a file took last time, so that the parts of a run are even. */
export const expected = (file, or = 10_000) => known()[file] ?? or;

/** Divides files into n parts that take about the same time. */
export function balance(files, n, cost = expected) {
  const parts = Array.from({ length: Math.max(1, Math.min(n, files.length)) }, () => ({ files: [], ms: 0 }));
  for (const f of [...files].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1))) { const p = parts.reduce((x, y) => (y.ms < x.ms ? y : x)); p.files.push(f); p.ms += cost(f); }
  return parts.map((p) => ({ ...p, files: p.files.sort() }));
}

/**
 * A job: { id, step, agent, cmd, args, cwd, env, mb, group, order, modules(file), retry(failedFiles) → job, timeoutMs }.
 * Jobs of the same group run one after another. `order`: smaller first.
 */
export async function runJobs(jobs, { logs, screen, settings, onResult, signal, watch }) {
  const waiting = [...jobs].sort((a, b) => (a.order ?? 5) - (b.order ?? 5) || (b.ms ?? 0) - (a.ms ?? 0));
  const running = new Map(); const results = []; const broken = []; const ran = [];
  // The database or the queue of the copy can end, for example without memory. Then nothing that fails says anything about the app.
  let lost = null; let lastGood = Date.now(); let looking = false;
  const look = async () => { if (looking || lost || !watch) return; looking = true; const at = Date.now(); const why = await watch().catch(() => null); looking = false; if (!why) { lastGood = at; return; } lost = why; await Promise.all([...running.values()].map((r) => stop(r.entry))); };
  const eye = setInterval(look, 3000);
  const usedMb = () => [...running.values()].reduce((n, r) => n + (r.job.mb ?? 400), 0);
  const many = memory().freeMb >= settings.memory.parallelFromMb;
  const most = many ? 4 : 1;
  const startFree = memory().freeMb;
  const busy = (job) => [...running.values()].some((r) => (job.group && r.job.group === job.group) || r.job.alone || job.alone);
  const free = (job) => running.size === 0 || (running.size < most && !busy(job) && usedMb() + (job.mb ?? 400) < startFree * 0.8 && [...running.values()].reduce((n, r) => n + (r.job.cpus ?? 1), 0) + (job.cpus ?? 1) <= (many ? 6 : 2));
  const begin = (job) => {
    const mine = []; let trouble = null; let planned = 0;
    screen.start(job.step);
    const from = Date.now();
    const entry = start(job.id, job.cmd, job.args, {
      cwd: job.cwd, env: { ...job.env, QA_ROOT: ROOT, FORCE_COLOR: '0' }, log: join(logs, 'tests', `${job.id.replace(/[^\w-]+/g, '-')}.log`),
      onLine(l) {
        const i = l.indexOf(MARK);
        if (i < 0) return;
        let m; try { m = JSON.parse(l.slice(i + MARK.length)); } catch { return; }
        if (m.t === 'plan') { planned += m.n; if (!job.again) screen.plan(job.step, m.n); }
        if (m.t === 'now') screen.now(`${job.id} · ${m.title}`);
        if (m.t === 'broken') trouble = m.error;
        if (m.t !== 'result') return;
        const r = { suite: job.id, layer: job.layer, agent: job.agent, step: job.step, modules: job.modules?.(m) ?? [], ...m, t: undefined, at: Date.now() };
        mine.push(r);
        if (!job.again) { screen.count(job.step, r.status); onResult?.(r); }
      },
    });
    const clock = setTimeout(() => { trouble = `stopped after ${Math.round((job.timeoutMs ?? 1_200_000) / 60000)} minutes`; void stop(entry); }, job.timeoutMs ?? 1_200_000);
    const promise = entry.done.then(({ code, signal: sig }) => {
      clearTimeout(clock);
      running.delete(job.id);
      ran.push({ id: job.id, ms: Date.now() - from, code, tests: mine.length });
      const failed = mine.filter((r) => r.status === 'failed');
      if (!signal?.aborted && !lost && (trouble || (code !== 0 && !failed.length) || (code === 0 && planned && mine.length < planned))) broken.push({ suite: job.id, step: job.step, agent: job.agent, why: (trouble ?? (code !== 0 ? `ended with ${sig ?? `code ${code}`} without a failed test` : `${planned} tests were planned, ${mine.length} answered`)), tail: entry.tail.replaceAll(/@@QA .*/g, '').slice(-1500) });
      if (job.again) {
        // Second try of a file: what passes now was unreliable, not wrong.
        for (const r of mine) { const first = results.find((x) => x.file === r.file && x.title === r.title && x.status === 'failed'); if (first && r.status === 'passed') { first.status = 'flaky'; first.tries = 2; const s = screen.steps[job.step - 1]; s.failed--; s.passed++; s.flaky++; } else if (first) first.tries = 2; }
        return;
      }
      results.push(...mine);
      if (failed.length && job.retry && !signal?.aborted && !lost) { const j = job.retry([...new Set(failed.map((r) => r.file))]); if (j) waiting.unshift({ ...j, again: true, step: job.step, agent: job.agent, layer: job.layer }); }
    });
    running.set(job.id, { job, entry, promise });
  };
  while ((waiting.length || running.size) && !signal?.aborted && !lost) {
    const i = waiting.findIndex(free);
    if (i >= 0) { begin(waiting.splice(i, 1)[0]); continue; }
    await Promise.race([...running.values()].map((r) => r.promise));
  }
  await Promise.all([...running.values()].map((r) => r.promise));
  await look();
  clearInterval(eye);
  if (lost) {
    for (let i = results.length - 1; i >= 0; i--) { const r = results[i]; if (r.status !== 'failed' || r.at < lastGood) continue; results.splice(i, 1); const s = screen.steps[r.step - 1]; s.failed--; s.done--; }
    broken.push({ suite: 'QA database and queue', step: 8, agent: 'orchestrator', why: lost, tail: '' });
    return { results, broken, ran, parallel: most, lost };
  }
  // Remember how long each file took.
  const d = known(); const sum = {};
  for (const r of results) if (r.layer === 'existing') sum[r.file] = (sum[r.file] ?? 0) + (r.ms || 0);
  for (const [f, ms] of Object.entries(sum)) d[f] = Math.round(ms) + 3000;
  writeFileSync(DURATIONS(), JSON.stringify(d));
  return { results, broken, ran, parallel: most };
}
export const exists = existsSync;
