/** The bug list. It stays on this computer. Each fault has a fixed number and a history of its states. */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { inLocal } from '../paths.mjs';
import { NUMBERED, SEVERITIES } from './findings.mjs';

export const STATES = ['NEW', 'TRIAGED', 'APPROVED', 'IN_PROGRESS', 'FIXED', 'VERIFIED', 'REOPENED', 'BLOCKED'];
/** Which state may follow which. Everything else is refused, so no bug can jump to "fixed". */
const NEXT = { NEW: ['TRIAGED', 'VERIFIED'], TRIAGED: ['APPROVED', 'VERIFIED', 'BLOCKED'], APPROVED: ['IN_PROGRESS', 'VERIFIED', 'BLOCKED'], IN_PROGRESS: ['FIXED', 'BLOCKED', 'APPROVED', 'TRIAGED'], FIXED: ['VERIFIED', 'REOPENED', 'BLOCKED'], VERIFIED: ['REOPENED'], REOPENED: ['TRIAGED', 'APPROVED', 'VERIFIED', 'BLOCKED'], BLOCKED: ['APPROVED', 'TRIAGED', 'VERIFIED', 'REOPENED'] };
export const isOpen = (b) => !['VERIFIED'].includes(b.status);

const file = () => inLocal('bugs.json');
export function loadBugs() {
  if (!existsSync(file())) return { next: 1, bugs: {} };
  try { return JSON.parse(readFileSync(file(), 'utf8')); } catch (e) { throw new Error(`The bug list ${file()} cannot be read (${e.message}). It was not changed.`); }
}
export function saveBugs(list) {
  const f = file();
  writeFileSync(`${f}.new`, JSON.stringify(list, null, 1), { mode: 0o600 });
  renameSync(`${f}.new`, f);
}
export function move(bug, to, { by, why = null, run = null, at = new Date().toISOString() }) {
  if (bug.status === to) return bug;
  if (!NEXT[bug.status]?.includes(to)) throw new Error(`${bug.bug_id} is ${bug.status}. It cannot become ${to}.`);
  bug.history.push({ at, from: bug.status, to, by, why, run });
  bug.status = to;
  return bug;
}
export const isSecurity = (b) => b.severity === 'CRITICAL' || b.module === 'security' || b.modules?.includes('security') || !!b.security;

/**
 * Brings the findings of a run into the list. `ran(test)` says how the test of an older bug ended in this run: passed, failed or null.
 * Returns the findings with their numbers, and what is new, came back or is gone.
 */
export function record(list, findings, /** @type {any} */ { run, ran, commit, merged = () => true }) {
  const at = new Date().toISOString();
  const by = new Map(Object.values(list.bugs).map((b) => [b.fingerprint, b]));
  const out = { fresh: [], back: [], gone: [], still: [], waiting: [] }; const seen = new Set();
  const numbered = findings.map((f) => {
    if (!NUMBERED.includes(f.kind)) return f;
    let b = by.get(f.fingerprint);
    if (!b) {
      const id = `QA-${String(list.next++).padStart(4, '0')}`;
      b = { bug_id: id, status: 'NEW', first_seen: at, first_run: run, times: 0, history: [{ at, from: null, to: 'NEW', by: 'QA', why: 'found', run }], verified_root_cause: null, fingerprint: f.fingerprint };
      list.bugs[id] = b; by.set(f.fingerprint, b); out.fresh.push(id);
    } else if (b.status === 'VERIFIED' && b.fix && !merged(b)) { out.waiting.push(b.bug_id); // repaired on its branch, which is not in this code yet
    } else if (b.status === 'VERIFIED' || b.status === 'FIXED') { move(b, 'REOPENED', { by: 'QA', why: 'the fault is there again', run }); out.back.push(b.bug_id); } else out.still.push(b.bug_id);
    const { fingerprint: _f, ...rest } = f;
    Object.assign(b, rest, { suggested_fix: f.suggested_fix ?? b.suggested_fix ?? null, last_seen: at, last_run: run, commit, times: b.times + 1, regression_test_required: f.severity !== 'INFORMATIONAL' });
    // Seen twice in the same run and sorted by the rules: it is no longer only "new".
    if (b.status === 'NEW' && f.kind !== 'suspected_bug') move(b, 'TRIAGED', { by: 'QA', why: `${f.kind.replace('_', ' ')}, ${f.severity}`, run });
    seen.add(b.bug_id);
    return { ...f, bug_id: b.bug_id, status: b.status };
  });
  for (const b of Object.values(list.bugs)) {
    if (seen.has(b.bug_id) || !isOpen(b)) continue;
    if (['IN_PROGRESS', 'FIXED'].includes(b.status)) continue; // the Developer Agent and its check decide here
    if (ran(b) === 'passed') { move(b, 'VERIFIED', { by: 'QA', why: `${b.test ? 'its test passes now' : 'a complete run called the route and did not see it again'} (${String(commit).slice(0, 7)})`, run }); out.gone.push(b.bug_id); }
  }
  return { findings: numbered, ...out };
}
export const sorted = (list) => Object.values(list.bugs).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (a.bug_id < b.bug_id ? -1 : 1));
