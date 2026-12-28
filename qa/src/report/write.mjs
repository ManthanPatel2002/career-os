/** Agent 9 writes all files of a report with this. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import { REPORTS } from '../paths.mjs';
import { time } from '../cli/screen.mjs';
import { KINDS, NUMBERED, SEVERITIES } from './findings.mjs';
import { isOpen, isSecurity } from './bugs.mjs';
import { html } from './html.mjs';

const list = (a, or = 'None.') => (a.length ? a.map((x) => `- ${x}`).join('\n') : or);
const table = (head, rows) => `| ${head.join(' | ')} |\n| ${head.map(() => '---').join(' | ')} |\n${rows.map((r) => `| ${r.map((c) => String(c ?? '–').replaceAll('|', '\\|').replaceAll('\n', ' ')).join(' | ')} |`).join('\n')}`;
/** Session values and keys never stand in a report, whatever a test printed. */
export const clean = (s) => String(s)
  .replace(/\b(bearer\s+|basic\s+(?=[A-Za-z0-9+/=]{20}))[A-Za-z0-9._~+/=-]{8,}/gi, '$1[hidden]')
  .replace(/\b((?:set-)?cookie["']?\s*[:=]\s*["']?)[^\n"'\\]{6,}/gi, '$1[hidden]')
  .replace(/(cos_session|cos_csrf|x-csrf-token|authorization|cookie|set-cookie|password|newPassword|currentPassword|apiKey|token)(["']?\s*[:=]\s*["']?)(?!\[)[^\s"',;}]{6,}/gi, '$1$2[hidden]')
  .replace(/\b(cos_pat_|sk-or-v1-|sk-|gh[pousr]_|github_pat_|AIza)[A-Za-z0-9_-]{8,}/g, '$1[hidden]');
const save = (dir, name, content) => { const f = join(dir, name); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, clean(typeof content === 'string' ? content : JSON.stringify(content, null, 1)), { mode: 0o600 }); };

/** Puts pictures, traces and videos of the findings into their folders and keeps only those. */
export function collectEvidence(dir, findings) {
  const move = (path, folder, name) => { if (!path || !existsSync(path)) return null; mkdirSync(join(dir, folder), { recursive: true }); const to = join(dir, folder, `${name}${extname(path)}`); copyFileSync(path, to); return relative(dir, to); };
  for (const [i, f] of findings.entries()) {
    if (!f.evidence) continue;
    const name = f.bug_id ?? `${f.kind === 'flaky_test' ? 'unreliable' : 'finding'}-${i + 1}`;
    f.evidence = { ...f.evidence, screenshot: move(f.evidence.screenshot, 'screenshots', name), trace: move(f.evidence.trace, 'traces', name), video: move(f.evidence.video, 'videos', name) };
  }
  for (const d of ['screenshots', 'traces', 'videos']) mkdirSync(join(dir, d), { recursive: true });
  rmSync(join(dir, 'evidence'), { recursive: true, force: true });
}

export function statusOf(r) {
  const open = r.findings.filter((f) => NUMBERED.includes(f.kind) && f.severity !== 'INFORMATIONAL');
  if (r.stopped) return { word: 'STOPPED', text: 'You stopped the run. The numbers below are not complete.' };
  if (r.blocked.length && !r.totals.total) return { word: 'BLOCKED', text: 'The tests could not run. The reasons are below.' };
  if (r.findings.some((f) => f.kind === 'test_infrastructure_failure')) return { word: 'INCOMPLETE', text: 'A part of the test system failed. What it should have tested is not known.' };
  if (open.length) return { word: 'FINDINGS', text: `${open.length} open finding(s) need a look.` };
  return { word: r.blocked.length ? 'PARTLY TESTED' : 'PASSED', text: r.blocked.length ? 'What ran has passed. Some parts could not run.' : 'Every test of this run passed. That is not a proof that there is no bug: see "Not tested".' };
}
export function notTested(r) {
  const c = r.coverage; const out = [...r.blocked.map((b) => `${b.what}: ${b.why}`)];
  if (!c) return out;
  if (r.scope) out.push(`This run looked only at: ${r.scopeNames.join(', ')}.`);
  if (c.routes.neverWithSuccess.length || c.routes.neverCalled.length) out.push(`${c.routes.all - c.routes.withSuccess} of ${c.routes.all} routes had no call with success in this run.`);
  if (c.routes.writesWithoutRefusal.length) out.push(`${c.routes.writesWithoutRefusal.length} writing routes had no refused call.`);
  if (c.pages.notOpened.length) out.push(`${c.pages.notOpened.length} of ${c.pages.all} pages were not opened.`);
  for (const x of r.facts.connections ?? []) if (x.real === 'NOT VERIFIED') out.push(`${x.name}: tested ${x.state === 'NOT TESTED' ? 'not at all' : 'with a stand-in only'}. The real service is NOT VERIFIED.`);
  if (r.totals.skipped) out.push(`${r.totals.skipped} test(s) were skipped. Reasons are in detailed-report.md.`);
  out.push('Only Chrome was used. Safari and Firefox are not tested. Whether a text is well written is not judged.');
  return out;
}

export function writeReport(dir, r) {
  collectEvidence(dir, r.findings);
  const s = statusOf(r); const bugs = r.findings.filter((f) => f.bug_id); const gaps = notTested(r);
  const bySeverity = Object.fromEntries(SEVERITIES.map((x) => [x, bugs.filter((b) => b.severity === x).length]));
  Object.assign(r, { status: s, notTested: gaps, bySeverity });
  const T = r.totals; const cmp = r.compared;
  const line = (b) => `**${b.bug_id}** ${b.severity} · ${b.module ?? 'general'} · ${b.title} (${b.status})`;
  const versionText = [`Tested: ${r.source?.label ?? 'nothing'}`, r.source && !r.source.same ? '**Warning: the tested program and the code in this folder are not the same version.** Tests of the server run the code of this folder, page tests run the tested program.' : null, `Commit of the folder: ${r.commit?.slice(0, 10) ?? 'unknown'}${r.computer?.changed ? ` with ${r.computer.changed} changed file(s)` : ''}`].filter(Boolean);
  save(dir, 'summary.md', `# CareerWays QA: ${s.word}

${s.text}

${list(versionText)}
- Run: ${r.id}, ${r.profileName}, ${time(r.ms)}

## Tests

${table(['Total', 'Passed', 'Failed', 'Skipped', 'Unreliable'], [[T.total, T.passed, T.failed, T.skipped, T.flaky]])}

"Unreliable" tests failed once and then passed. They are counted under "Passed" too.

## Bugs by severity

${table(SEVERITIES, [SEVERITIES.map((x) => bySeverity[x])])}

${list(bugs.map(line), 'No bug was found in this run.')}

## Not tested

${list(gaps)}

## Incomplete features

${list(r.findings.filter((f) => f.kind === 'incomplete_functionality').map((f) => f.title))}

## Questions for you

${list(r.questions.map((q) => q.question))}

## Areas

${r.coverage ? table(['Area', 'Tests', 'Failed', 'Skipped', 'State'], r.coverage.modules.map((m) => [`${m.letter} ${m.name}`, m.tests, m.failed, m.skipped, m.status])) : 'Nothing ran.'}

## Connections

${r.facts.connections ? table(['Connection', 'Tests', 'Tested with', 'Result', 'Real service'], r.facts.connections.map((c) => [c.name, c.tests, c.with, c.state, c.real])) : 'Not tested in this run.'}

## Compared with the last run

${cmp?.with ? list([`Last run of this kind: ${cmp.with}`, `Failed now, passed then: ${cmp.newlyFailed.length}`, `Passes now, failed then: ${cmp.repaired.length}`, `Failed both times: ${cmp.stillFailed.length}`, `New tests: ${cmp.newTests}, tests that did not run this time: ${cmp.missingTests}`]) : cmp?.note ?? 'Nothing to compare.'}
`);
  save(dir, 'detailed-report.md', detailed(r));
  save(dir, 'findings.json', r.findings.map(({ evidence: _e, ...f }) => f));
  save(dir, 'bugs.json', { run: r.id, commit: r.commit, tested: r.source?.label ?? null, bugs: bugs.map(bugRecord), other_findings: r.findings.filter((f) => !f.bug_id) });
  save(dir, 'test-results.json', { run: r.id, profile: r.profile, totals: T, results: r.results.map(({ files: _f, notes, ...x }) => ({ ...x, notes: notes && { ...notes, console: undefined, network: undefined } })) });
  if (r.coverage) save(dir, 'coverage-report.json', r.coverage);
  save(dir, 'fix-plan.md', fixPlan(r, bugs));
  save(dir, 'api-logs/requests.json', r.facts.requests ? { ...r.facts.requests, list: r.facts.requests.list } : {});
  save(dir, 'run.json', { id: r.id, at: r.at, profile: r.profile, scope: r.scope, ms: r.ms, status: s, totals: T, bySeverity, commit: r.commit, source: r.source && { kind: r.source.kind, label: r.source.label, version: r.source.version, same: r.source.same }, computer: r.computer, steps: r.steps, facts: { ...r.facts, requests: undefined }, compared: cmp, blocked: r.blocked, bugs: bugs.map((b) => b.bug_id), jobs: r.jobs });
  save(dir, 'index.html', html(r));
  return dir;
}
/** One bug in bugs.json. The shorter fixed form that the Developer Agent gets is in agents/developer.mjs and schemas/handoff.json. */
export function bugRecord(b) {
  return {
    bug_id: b.bug_id, status: b.status, severity: b.severity, kind: b.kind, module: b.module, title: b.title, description: `${b.title}. ${b.actual}`, environment: b.environment ?? null, preconditions: b.preconditions ?? null, reproduction_steps: b.steps ?? [], expected: b.expected, actual: b.actual,
    endpoint: b.endpoint ?? null, evidence: b.evidence ?? {}, suspected_files: b.suspected_files ?? [], suspected_cause: b.suspected_cause ?? null, verified_root_cause: b.verified_root_cause ?? null, suggested_fix: b.suggested_fix ?? null, regression_test_required: b.severity !== 'INFORMATIONAL', test: b.test ?? null, also_seen_in: b.also ?? [],
  };
}
const block = (t) => (t ? `\n\`\`\`text\n${String(t).slice(0, 2500)}\n\`\`\`\n` : '');
function one(f) {
  const e = f.evidence ?? {};
  return `### ${f.bug_id ? `${f.bug_id}: ` : ''}${f.title}

${table(['Kind', 'Severity', 'Area', 'State', 'Route'], [[KINDS[f.kind], f.severity, f.module ?? 'general', f.status ?? '–', f.endpoint ?? '–']])}

- **Before:** ${f.preconditions ?? '–'}
- **Expected:** ${f.expected}
- **Happened:** ${f.actual}
- **Steps:**
${f.steps?.length ? f.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n') : '  See the test.'}
- **Test:** ${f.test ? `${f.test.file}: ${f.test.title}` : '–'}
- **Files to look at (suspected, not proven):** ${f.suspected_files?.join(', ') || 'none named'}
- **Cause:** ${f.verified_root_cause ?? (f.suspected_cause ? `suspected: ${f.suspected_cause}` : 'not known yet')}
${e.screenshot ? `- [Picture](${e.screenshot})\n` : ''}${e.trace ? `- [Trace](${e.trace}) (open with: npx playwright show-trace ${e.trace})\n` : ''}${e.video ? `- [Video](${e.video})\n` : ''}${e.console?.length ? `- **Page console:** ${e.console.slice(0, 5).join(' · ')}\n` : ''}${e.network?.length ? `- **Failed requests:** ${e.network.slice(0, 5).join(' · ')}\n` : ''}${f.also?.length ? `- Seen in ${f.also.length} more test(s): ${f.also.slice(0, 5).join('; ')}\n` : ''}${block(e.error ?? e.log)}`;
}
function detailed(r) {
  const skipped = r.results.filter((x) => x.status === 'skipped');
  const f = r.facts;
  return `# CareerWays QA, details of ${r.id}

## Steps

${table(['Step', 'State', 'Done', 'Passed', 'Failed', 'Skipped', 'Time', 'Remark'], r.steps.map((s, i) => [`${i + 1} ${s.name}`, s.state, `${s.done}/${s.planned}`, s.passed, s.failed, s.skipped, s.to ? time(s.to - s.from) : '–', s.note]))}

## Computer

${list([`System: ${r.computer?.system}, ${r.computer?.cpus} processors`, `Memory: ${r.computer?.memory.freeMb} MB free of ${r.computer?.memory.totalMb} MB at the start`, `Node ${r.computer?.node}, Docker ${r.computer?.docker ?? 'missing'}, browser ${r.computer?.browser?.version ?? 'missing'}`, `Your own app: website ${r.yours?.web ? 'answers' : 'does not answer'}, server ${r.yours?.api ? 'answers' : 'does not answer'} (asked only once each)`])}

## Findings

${r.findings.length ? r.findings.map(one).join('\n') : 'None.'}

## Rules

${f.rules?.length ? table(['Rule', 'Area', 'What', 'Source', 'State'], f.rules.map((x) => [x.id, x.module, x.rule, x.source, x.state])) : 'Not checked in this run.'}

## Routes without a call with success

${r.coverage ? list([...r.coverage.routes.neverCalled.map((x) => `${x} (never called)`), ...r.coverage.routes.neverWithSuccess.map((x) => `${x} (called, never with success)`)]) : 'Not counted.'}

## Speed

${f.speed?.length ? table(['What', 'Middle value', 'Limit', 'Result'], f.speed.map((x) => [x.what, `${x.ms} ms`, `${x.limit} ms`, x.ok ? 'ok' : 'too slow'])) : 'Speed is measured only with --full, when nothing else runs at the same time.'}

Slowest pages in this run (measured while other tests were running): ${f.slowPages?.map((p) => `${p.path} ${p.ms} ms`).join(', ') || '–'}

Slow database questions: ${f.slowQueries?.length ? f.slowQueries.map((q) => `${q.collection} ${q.ms} ms (${q.times}×)`).join(', ') : 'none over the limit'}

Memory of the copy in MB, start and end: ${f.memory ? JSON.stringify(f.memory) : '–'}

## Skipped tests

${list(skipped.map((x) => `${x.file}: ${x.title}${x.why ? ` (${x.why})` : ''}`))}

## Unreliable tests over time

${list((f.unreliable ?? []).map((x) => `${x.file}: ${x.test} (${x.runs} runs, unreliable ${x.unreliable}×)`))}

## Agents

${table(['Agent', 'Duty', 'Said'], (r.agents ?? []).map((a) => [a.name, a.duty, a.said]))}
${f.ai ? `\n## Ideas from AI (suspected, not proven)\n\n${f.ai.note}\n\n${list(f.ai.ideas ?? [])}\n` : ''}`;
}
function fixPlan(r, bugs) {
  const open = bugs.filter((b) => isOpen(b) && b.severity !== 'INFORMATIONAL');
  return `# Repair plan of ${r.id}

Nothing is repaired without your approval. Allow a bug with \`careerways qa approve QA-0001\`, then start \`careerways qa --fix\`.

${open.length ? open.map((b) => `## ${b.bug_id} ${b.title}

- Severity ${b.severity}, area ${b.module ?? 'general'}, state ${b.status}
- Way: ${isSecurity(b) ? 'security or CRITICAL: a plan first; the repair starts only after `careerways qa approve ' + b.bug_id + ' --confirm`' : b.severity === 'HIGH' ? 'needs your approval for this one bug' : 'can be repaired after your approval'}
- See it again: ${b.steps?.length ? b.steps.join(' → ') : `run the test "${b.test?.title ?? b.title}"`}
- Look at: ${b.suspected_files?.join(', ') || 'the files named by the test'}
- Done when: a new test fails on the old code and passes on the new code, then the area ${b.module ?? ''} and all earlier bugs pass
`).join('\n') : 'There is nothing to repair.'}
`;
}

/** qa/reports/latest always shows the last one. Old reports are removed, at most `keep` stay. */
export function publish(dir, keep) {
  const latest = join(REPORTS, 'latest');
  try { rmSync(`${latest}.new`, { force: true }); symlinkSync(basename(dir), `${latest}.new`); renameSync(`${latest}.new`, latest); } catch { writeFileSync(join(REPORTS, 'latest.txt'), dir); }
  const old = readdirSync(REPORTS).filter((n) => /^\d{4}-\d\d-\d\d_\d{6}/.test(n)).sort().slice(0, -keep);
  for (const n of old) rmSync(join(REPORTS, n), { recursive: true, force: true });
}
export const latestReport = () => { const f = join(REPORTS, 'latest', 'index.html'); return existsSync(f) ? f : existsSync(join(REPORTS, 'latest.txt')) ? join(readFileSync(join(REPORTS, 'latest.txt'), 'utf8'), 'index.html') : null; };
