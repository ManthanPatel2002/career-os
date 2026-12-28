/**
 * From results to findings. Kind and severity follow fixed rules; nobody guesses them and no AI decides them.
 * Kinds: confirmed_bug, suspected_bug, incomplete_functionality, requirement_ambiguity, test_infrastructure_failure, flaky_test.
 */
export const KINDS = { confirmed_bug: 'Confirmed bug', suspected_bug: 'Suspected bug', incomplete_functionality: 'Incomplete functionality', requirement_ambiguity: 'Requirement ambiguity', test_infrastructure_failure: 'Test system failure', flaky_test: 'Unreliable test' };
export const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL'];
/** Kinds that get a bug number. */
export const NUMBERED = ['confirmed_bug', 'suspected_bug', 'incomplete_functionality'];
/** Without a word from the test itself: what a failed test of this folder means. */
const FOLDER = { journeys: 'HIGH', security: 'HIGH', integrations: 'HIGH', last: 'HIGH', rules: 'MEDIUM', api: 'MEDIUM', pages: 'MEDIUM', scenarios: 'MEDIUM', speed: 'LOW', regression: 'MEDIUM', real: 'MEDIUM' };
const CORE = ['auth', 'security'];

/** The test system itself, not the app: the copy or the browser was gone. */
const SYSTEM = /ECONNREFUSED 127\.0\.0\.1|ERR_CONNECTION_REFUSED|browser has been closed|browserType\.launch|Failed to launch|ENOSPC|Cannot find (module|package) .[@\w]|heap out of memory|MongoServerSelectionError|Timed out waiting for http/;

export const plainError = (e) => String(e ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
const signature = (e) => plainError(e).slice(0, 3).join(' ').replace(/[0-9a-f]{24}/g, ':id').replace(/\d+/g, '#').slice(0, 200);

export function severityOf(r) {
  const tag = r.tags?.find((t) => t.startsWith('@sev-'));
  if (r.notes?.severity) return r.notes.severity;
  if (tag) return tag.slice(5).toUpperCase();
  const folder = r.file.match(/^qa\/tests\/(\w+)\//)?.[1];
  if (folder) return FOLDER[folder] ?? 'MEDIUM';
  // An existing test: login and attacks are more serious than the rest.
  return r.modules.some((m) => CORE.includes(m)) ? 'HIGH' : 'MEDIUM';
}

/** What was expected and what happened, out of the words of the failed check. */
export function readError(error) {
  const l = plainError(error);
  const clean = (s) => s?.replace(/^(\w*Error|AssertionError[^:]*):\s*/, '');
  const pick = (re) => l.find((x) => re.test(x))?.replace(re, '').trim();
  const expected = pick(/^Expected[^:]*:\s*/); const got = pick(/^Received[^:]*:\s*/);
  return { sentence: clean(l[0]) ?? 'The test failed.', expected, got, where: String(error ?? '').match(/((?:apps|packages|qa)\/[\w./()[\]-]+\.(?:tsx?|mjs|cjs)):(\d+)/)?.slice(1, 3).join(':') ?? null };
}

/** A sentence of a check is a good title. A bare message of the test program is not: then the test speaks. */
const titleOf = (r, e) => (/^expect\(/.test(e.sentence) ? r.title : /^(locator|page|Timeout|Test timeout|Failed request|Request failed|browserContext)\b|[{}]/.test(e.sentence) ? `${r.title}: ${e.sentence.split(/[{\n]/)[0]}` : e.sentence).slice(0, 160);
export function findingsOf(results, /** @type {any} */ { broken = [], source, map } = {}) {
  const out = [];
  for (const b of broken) out.push({ kind: 'test_infrastructure_failure', severity: 'INFORMATIONAL', module: null, title: `${b.suite} did not finish`, expected: 'The test program runs to its end.', actual: b.why, steps: [], evidence: { log: b.tail }, suspected_files: [], fingerprint: `broken:${b.suite}` });
  for (const r of results) {
    if (r.status !== 'failed' && r.status !== 'flaky') continue;
    const e = readError(r.error);
    const base = {
      module: r.modules[0] ?? null, modules: r.modules, steps: r.steps ?? [], evidence: evidenceOf(r), endpoint: r.notes?.endpoint ?? null, preconditions: r.notes?.before ?? 'A new test account in the private copy.',
      suspected_files: filesOf(r, map), test: { suite: r.suite, file: r.file, title: r.title, project: r.project ?? null }, tries: r.tries ?? 1, environment: source?.label,
    };
    if (r.status === 'flaky') { out.push({ ...base, kind: 'flaky_test', severity: 'INFORMATIONAL', title: `Unreliable: ${r.title}`, expected: 'The same result each time.', actual: `Failed once, then passed. First: ${e.sentence}`, fingerprint: `flaky:${r.file}:${r.title}` }); continue; }
    if (SYSTEM.test(r.error ?? '')) { out.push({ ...base, kind: 'test_infrastructure_failure', severity: 'INFORMATIONAL', title: `Could not run: ${r.title}`, expected: 'The private copy and the browser answer.', actual: e.sentence, fingerprint: `system:${r.file}` }); continue; }
    out.push({
      ...base, kind: r.notes?.kind ?? ((r.tries ?? 1) > 1 ? 'confirmed_bug' : 'suspected_bug'), severity: severityOf(r), title: r.notes?.problem ?? titleOf(r, e),
      expected: r.notes?.expected ?? r.title + (e.expected ? ` (expected ${e.expected})` : ''), actual: r.notes?.actual ?? `${e.sentence}${e.got ? ` Received: ${e.got}` : ''}`, suggested_fix: null,
      fingerprint: r.notes?.fault ? `fault:${r.notes.fault}` : `test:${r.file}:${r.title.replace(/^(desktop|phone) (?=\/)/, 'page ')}`, signature: signature(r.error),
    });
  }
  return group(out);
}
/** The same fault seen by several tests is one finding. The most serious one speaks, the others are listed under it. */
export function group(list) {
  const by = new Map();
  for (const f of list) {
    const same = by.get(f.fingerprint) ?? [...by.values()].find((x) => f.signature && x.signature === f.signature && f.endpoint && x.endpoint === f.endpoint && x.kind === f.kind);
    if (!same) { by.set(f.fingerprint, { ...f, also: [] }); continue; }
    const rank = (x) => SEVERITIES.indexOf(x.severity);
    const [top, less] = rank(f) < rank(same) ? [f, same] : [same, f];
    by.set(same.fingerprint, { ...top, fingerprint: same.fingerprint, also: [...new Set([...(same.also ?? []), less.test?.title ?? less.title])] });
  }
  // A route that broke during the run is worth a line of its own only when no test has said so already.
  const told = new Set([...by.values()].filter((f) => f.kind === 'confirmed_bug' && f.endpoint).map((f) => f.endpoint));
  return [...by.values()].filter((f) => !(f.crash && told.has(f.endpoint))).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (a.title < b.title ? -1 : 1));
}
function evidenceOf(r) {
  const f = (re) => r.files?.find((x) => re.test(x.name) || re.test(x.path))?.path ?? null;
  return { screenshot: f(/screenshot|\.png$/), trace: f(/trace|\.zip$/), video: f(/video|\.webm$/), console: r.notes?.console ?? [], network: r.notes?.network ?? [], error: r.error ?? null };
}
/** Files that have to do with it: from the error itself, from the route, from the page. Only places to look, not a cause. */
function filesOf(r, map) {
  const out = new Set();
  for (const m of String(r.error ?? '').matchAll(/((?:apps|packages)\/[\w./()[\]-]+\.(?:tsx?|mjs|cjs))/g)) if (!/\.(test|spec|e2e)/.test(m[1]) && !/-spec|\.e2e/.test(m[1])) out.add(m[1].replace(/^(apps\/api|packages\/[\w-]+)\/dist\/(.*)\.js$/, '$1/src/$2.ts'));
  const route = r.notes?.endpoint && map?.routes.find((x) => x.key === r.notes.endpoint);
  if (route) out.add(route.file);
  for (const p of r.notes?.pages ?? []) { const page = map?.pages.find((x) => x.path === p.route); if (page && out.size < 4) out.add(page.file); }
  return [...out].slice(0, 6);
}
