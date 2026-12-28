/** The report as one page: works without internet, on a phone, in light and dark. */
import { time } from '../cli/screen.mjs';
import { KINDS, SEVERITIES } from './findings.mjs';
import { KIND_NAMES } from './coverage.mjs';
import { clean } from './write.mjs';

const e = (s) => clean(String(s ?? '')).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const WORDS = { COVERED: ['ok', 'covered'], PARTIALLY_COVERED: ['part', 'partly covered'], NOT_COVERED: ['no', 'not covered'], FAILED: ['bad', 'failed'], BLOCKED: ['part', 'blocked'], NOT_APPLICABLE: ['none', 'not in this run'], PASSED: ['ok', 'passed'], 'NOT TESTED': ['no', 'not tested'], VERIFIED: ['ok', 'verified'], 'NOT VERIFIED': ['part', 'NOT VERIFIED'], PASS: ['ok', 'pass'], FAIL: ['bad', 'fail'], SKIPPED: ['none', 'skipped'], KEPT: ['ok', 'kept'], BROKEN: ['bad', 'broken'], 'NOT RUN': ['none', 'not run'] };
const word = (s) => { const [c, t] = WORDS[s] ?? ['none', s]; return `<span class="w ${c}">${e(t)}</span>`; };
const table = (head, rows) => `<div class="scroll" tabindex="0" role="region" aria-label="${e(head[0])}"><table><thead><tr>${head.map((h) => `<th scope="col">${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const ul = (a) => `<ul>${a.map((x) => `<li>${e(x)}</li>`).join('')}</ul>`;
const more = (title, n, body) => `<details><summary>${e(title)}${n == null ? '' : ` <span class="n">${n}</span>`}</summary>${body}</details>`;

function finding(f) {
  const v = f.evidence ?? {};
  return `<details class="bug s-${f.severity.toLowerCase()}"${['CRITICAL', 'HIGH'].includes(f.severity) ? ' open' : ''}><summary><span class="sev">${e(f.severity)}</span> ${f.bug_id ? `<b>${e(f.bug_id)}</b> ` : ''}${e(f.title)}</summary>
<dl><dt>Kind</dt><dd>${e(KINDS[f.kind])}${f.status ? `, ${e(f.status)}` : ''}</dd><dt>Area</dt><dd>${e(f.module ?? 'general')}${f.endpoint ? `, <code>${e(f.endpoint)}</code>` : ''}</dd><dt>Expected</dt><dd>${e(f.expected)}</dd><dt>Happened</dt><dd>${e(f.actual)}</dd>
${f.steps?.length ? `<dt>Steps</dt><dd><ol>${f.steps.map((s) => `<li>${e(s)}</li>`).join('')}</ol></dd>` : ''}${f.test ? `<dt>Test</dt><dd><code>${e(f.test.file)}</code><br>${e(f.test.title)}</dd>` : ''}${f.suspected_files?.length ? `<dt>Look at</dt><dd>${f.suspected_files.map((x) => `<code>${e(x)}</code>`).join('<br>')}<br><small>Suspected places, not a proven cause.</small></dd>` : ''}
${v.console?.length ? `<dt>Page console</dt><dd>${v.console.slice(0, 6).map(e).join('<br>')}</dd>` : ''}${v.network?.length ? `<dt>Failed requests</dt><dd>${v.network.slice(0, 6).map(e).join('<br>')}</dd>` : ''}${v.trace || v.video ? `<dt>Files</dt><dd>${v.trace ? `<a href="${e(v.trace)}">Trace</a> ` : ''}${v.video ? `<a href="${e(v.video)}">Video</a>` : ''}</dd>` : ''}</dl>
${v.screenshot ? `<a href="${e(v.screenshot)}"><img src="${e(v.screenshot)}" alt="The page at the moment of the fault: ${e(f.title)}" loading="lazy"></a>` : ''}${v.error || v.log ? more('What the test said', null, `<pre>${e(String(v.error ?? v.log).slice(0, 2500))}</pre>`) : ''}</details>`;
}

export function html(r) {
  const T = r.totals; const c = r.coverage; const s = r.status;
  const bugs = r.findings.filter((f) => f.bug_id); const other = r.findings.filter((f) => !f.bug_id);
  const tone = { PASSED: 'ok', FINDINGS: 'bad' }[s.word] ?? 'part';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CareerWays QA ${e(r.id)}</title><style>
:root{--bg:#f6f7f9;--card:#fff;--text:#1c2330;--soft:#5a6475;--line:#dfe3ea;--ok:#0b6b3a;--bad:#b3261e;--part:#8a5300;--link:#1f55b5}
@media(prefers-color-scheme:dark){:root{--bg:#12151b;--card:#1b2029;--text:#e8ebf1;--soft:#a5afc0;--line:#2f3744;--ok:#6fd39b;--bad:#ff9d94;--part:#f0be6a;--link:#93b8ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}main{max-width:1080px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:1.7rem;line-height:1.2;margin:0 0 6px}h2{font-size:1.15rem;margin:36px 0 10px}p{margin:6px 0}.soft,small{color:var(--soft)}a{color:var(--link)}code{font-size:.88em;overflow-wrap:anywhere}
.top{background:var(--card);border:1px solid var(--line);border-top:5px solid var(--${tone});border-radius:8px;padding:20px}.warn{border-left:4px solid var(--part);padding:8px 12px;margin:12px 0;background:var(--bg)}
.nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:14px 18px;margin:18px 0 0;padding:0}.nums div{margin:0}.nums dt{color:var(--soft);font-size:.86rem}.nums dd{margin:0;font-size:1.5rem;font-weight:650;font-variant-numeric:tabular-nums}
.scroll{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:8px}table{border-collapse:collapse;width:100%;font-size:.92rem}th,td{text-align:left;padding:8px 12px;border-bottom:1px solid var(--line);vertical-align:top}tr:last-child td{border-bottom:0}th{color:var(--soft);font-weight:600;white-space:nowrap}
.w{white-space:nowrap}.ok{color:var(--ok)}.bad{color:var(--bad);font-weight:650}.part{color:var(--part)}.no{color:var(--bad)}.none{color:var(--soft)}
details{background:var(--card);border:1px solid var(--line);border-radius:8px;margin:8px 0;padding:0 14px}summary{cursor:pointer;padding:11px 0;font-weight:550;overflow-wrap:anywhere}details[open]>summary{border-bottom:1px solid var(--line);margin-bottom:10px}summary:focus-visible,a:focus-visible,.scroll:focus-visible{outline:3px solid var(--link);outline-offset:2px}.n{color:var(--soft);font-weight:400}
.sev{font-size:.78rem;font-weight:700}.s-critical .sev,.s-high .sev{color:var(--bad)}.s-medium .sev{color:var(--part)}.s-low .sev,.s-informational .sev{color:var(--soft)}dl{display:grid;grid-template-columns:minmax(90px,130px) 1fr;gap:6px 14px;margin:0 0 12px}dl.nums{display:grid}dt{color:var(--soft)}dd{margin:0;overflow-wrap:anywhere}ol,ul{margin:4px 0;padding-left:20px}
img{max-width:100%;border:1px solid var(--line);border-radius:6px;margin-bottom:12px}pre{overflow:auto;font-size:.82rem;max-height:340px}@media(max-width:560px){dl:not(.nums){grid-template-columns:1fr;gap:2px}dl:not(.nums) dd{margin-bottom:8px}}
</style></head><body><main>
<header class="top"><h1>CareerWays QA: <span class="${tone}">${e(s.word.toLowerCase())}</span></h1><p>${e(s.text)}</p>
<p class="soft">${e(r.profileName)} · ${e(r.at.slice(0, 16).replace('T', ' '))} UTC · ${e(time(r.ms))} · ${e(r.source?.label ?? 'nothing tested')} · commit ${e(r.commit?.slice(0, 10) ?? 'unknown')}</p>
${r.source && !r.source.same ? '<p class="warn">The tested program and the code in this folder are not the same version. Update your app, or read the results with care.</p>' : ''}
<dl class="nums">${[['Tests', T.total], ['Passed', T.passed], ['Failed', T.failed], ['Skipped', T.skipped], ['Unreliable', T.flaky], ['Bugs', bugs.length], ...(c ? [['Routes with success', `${c.routes.withSuccess}/${c.routes.all}`], ['Pages opened', `${c.pages.opened}/${c.pages.all}`]] : [])].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></header>
<h2>Bugs</h2><p class="soft">${SEVERITIES.map((x) => `${x.toLowerCase()} ${r.bySeverity[x]}`).join(' · ')}</p>${bugs.length ? bugs.map(finding).join('') : '<p>No bug was found in this run.</p>'}
<h2>Not tested</h2>${ul(r.notTested)}
${other.length ? `<h2>Other findings</h2><p class="soft">Unreliable tests, failures of the test system and unclear points. They are not bugs of the app.</p>${other.map(finding).join('')}` : ''}
${r.questions.length ? `<h2>Questions for you</h2>${ul(r.questions.map((q) => q.question))}` : ''}
<h2>The ten steps</h2>${table(['Step', 'State', 'Done', 'Passed', 'Failed', 'Skipped', 'Time'], r.steps.map((x, i) => [`${i + 1}. ${e(x.name)}${x.note ? `<br><small>${e(x.note)}</small>` : ''}`, word(x.state), x.planned ? `${x.done}/${x.planned}` : '–', x.passed, x.failed, x.skipped, x.to ? time(x.to - x.from) : '–']))}
${c ? `<h2>Areas</h2><p class="soft">${e(c.counted)}</p>${table(['Area', 'State', 'Tests', ...Object.values(KIND_NAMES)], c.modules.map((m) => [`${e(m.letter)} ${e(m.name)}`, word(m.status), `${m.tests}${m.failed ? ` <span class="bad">(${m.failed} failed)</span>` : ''}`, ...Object.values(m.kinds).map(word)]))}
${more('Every feature, page and group of routes', c.features.length, table(['Feature', 'Area', 'State', 'Success', 'Refused case'], c.features.map((f) => [`<code>${e(f.name)}</code>${f.kind === 'page' ? ' (page)' : ''}`, e(f.module), word(f.status), f.kind === 'page' ? (f.opened ? 'opened' : '–') : `${f.ok}/${f.routes}`, f.kind === 'page' ? '–' : f.refused])))}
${c.routes.neverCalled.length + c.routes.neverWithSuccess.length ? more('Routes without a call with success', c.routes.neverCalled.length + c.routes.neverWithSuccess.length, ul([...c.routes.neverCalled.map((x) => `${x} (never called)`), ...c.routes.neverWithSuccess])) : ''}` : ''}
${r.facts.connections ? `<h2>Connections</h2>${table(['Connection', 'Result', 'Tests', 'Tested with', 'Real service'], r.facts.connections.map((x) => [e(x.name), word(x.state), x.tests, e(x.with), word(x.real)]))}` : ''}
${r.facts.rules?.length ? `<h2>Business rules</h2>${more('All rules with their source', r.facts.rules.length, table(['Rule', 'State', 'What', 'Source'], r.facts.rules.map((x) => [e(x.id), word(x.state), e(x.rule), `<code>${e(x.source)}</code>`])))}` : ''}
${r.facts.speed?.length ? `<h2>Speed</h2>${table(['What', 'Middle value', 'Limit', 'Result'], r.facts.speed.map((x) => [e(x.what), `${x.ms} ms`, `${x.limit} ms`, x.ok ? word('PASS') : word('FAIL')]))}` : ''}
<h2>Compared with the last run</h2>${r.compared?.with ? table(['Failed now, passed then', 'Passes now, failed then', 'Failed both times', 'New tests'], [[r.compared.newlyFailed.length, r.compared.repaired.length, r.compared.stillFailed.length, r.compared.newTests]]) + `<p class="soft">Run ${e(r.compared.with)}</p>${r.compared.newlyFailed.length ? ul(r.compared.newlyFailed.map((x) => x.split('|').at(-1))) : ''}` : `<p>${e(r.compared?.note ?? 'Nothing to compare.')}</p>`}
<h2>Files</h2><p><a href="summary.md">Summary</a> · <a href="detailed-report.md">Details</a> · <a href="bugs.json">Bugs</a> · <a href="fix-plan.md">Repair plan</a> · <a href="test-results.json">All results</a> · <a href="coverage-report.json">Coverage</a> · <a href="execution-log.txt">Log</a></p>
<p class="soft">This report stays on this computer. Do not put it on the internet: traces can hold sessions of the test accounts.</p></main></body></html>`;
}
