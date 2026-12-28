/**
 * Agents 3 to 7. Each works twice: first it plans its tests, then it looks at what came back and at the logs that only it reads.
 * plan → { folders, existing(file) }, review → { findings, facts }
 */
import { defineAgent } from './agent.mjs';
import { median, slowest } from '../report/numbers.mjs';

const own = (ctx) => ctx.input.results.filter((r) => r.agent === ctx.input.key);

export const browser = defineAgent({
  key: 'browser', name: 'Browser Agent', duty: 'Uses the real pages in Chrome like a person, on desktop and phone, and watches for errors inside the page.',
  tools: ['tests.choose', 'results.read'],
  async run(ctx, { phase }) {
    if (phase === 'plan') return ctx.use('tests.choose')({ folders: ['pages', 'journeys', ...(ctx.options.full ? ['speed'] : [])], existing: (f) => f.startsWith('apps/web/') });
    const mine = own(ctx);
    const pages = new Map();
    for (const r of mine) for (const p of r.notes?.pages ?? []) { const x = pages.get(p.path) ?? { path: p.path, opened: 0, ms: [] }; x.opened++; if (p.ms) x.ms.push(p.ms); pages.set(p.path, x); }
    const list = [...pages.values()].map((p) => ({ ...p, ms: median(p.ms) }));
    return { findings: [], facts: { pages: list, slowPages: slowest(list, 5) }, said: `${mine.length} browser tests, ${list.length} pages opened` };
  },
});

export const api = defineAgent({
  key: 'api', name: 'Server Agent', duty: 'Calls every route: without login, with wrong input, with another person\'s record, with correct input, twice at once; then looks into the database.',
  tools: ['tests.choose', 'results.read', 'requests.read'],
  async run(ctx, { phase }) {
    if (phase === 'plan') return ctx.use('tests.choose')({ folders: ['api'], existing: (f) => f.startsWith('apps/api/') });
    const c = await ctx.use('requests.read')();
    const findings = c.crashes.map((x) => ({ crash: true, kind: 'suspected_bug', severity: 'MEDIUM', module: x.module, title: `${x.key} answered with an internal error (${x.status}) during the run`, expected: 'The server answers with a clear refusal, never with an internal error.', actual: `${x.times} time(s) status ${x.status}.`, steps: ['See api-logs/requests.json for the requests around it.'], endpoint: x.key, suspected_files: x.file ? [x.file] : [], fingerprint: `crash:${x.key}` }));
    return { findings, facts: { requests: c }, said: `${c.total} requests, ${c.ok} of ${c.routes} routes with success, ${c.refused} with a refused case` };
  },
});

export const rules = defineAgent({
  key: 'rules', name: 'Business Rules Agent', duty: 'Checks the rules of BUSINESS_LOGIC_MAP.md. Every rule names the document or the code it comes from.',
  tools: ['tests.choose', 'results.read', 'rules.read'],
  async run(ctx, { phase }) {
    if (phase === 'plan') return ctx.use('tests.choose')({ folders: ['rules', 'scenarios'], existing: (f) => f.startsWith('packages/shared') || f.startsWith('packages/document-engine') || f.startsWith('packages/config') });
    const list = await ctx.use('rules.read')();
    const all = ctx.input.results;
    const seen = list.map((r) => { const t = all.filter((x) => x.title.includes(`${r.id} `) || (r.test && x.file === r.test.file && x.title.includes(r.test.title))); return { id: r.id, module: r.module, rule: r.rule, source: r.source, state: !t.length ? 'NOT RUN' : t.some((x) => x.status === 'failed') ? 'BROKEN' : t.every((x) => x.status === 'skipped') ? 'SKIPPED' : 'KEPT' }; });
    return { findings: [], facts: { rules: seen }, said: `${seen.filter((r) => r.state === 'KEPT').length} of ${seen.length} rules kept, ${seen.filter((r) => r.state === 'BROKEN').length} broken` };
  },
});

/** What each connection was tested with. "Real" is said only when a real check ran in this run. */
const CONNECTIONS = [
  { key: 'openrouter', name: 'OpenRouter (AI)', tag: '@con-openrouter', real: 'openrouter' }, { key: 'jobsites', name: 'Job sites (25 sources)', tag: '@con-jobsites', real: 'jobSites' }, { key: 'gmail', name: 'Gmail', tag: '@con-gmail' }, { key: 'oauth', name: 'Google sign-in (OAuth)', tag: '@con-oauth' },
  { key: 'github', name: 'GitHub', tag: '@con-github', real: 'github' }, { key: 'mcp', name: 'MCP servers', tag: '@con-mcp' }, { key: 'websearch', name: 'Web search (Brave)', tag: '@con-websearch' }, { key: 'files', name: 'File folder', tag: '@con-files', own: true },
  { key: 'redis', name: 'Redis queue', tag: '@con-redis', own: true }, { key: 'database', name: 'MongoDB', tag: '@con-database', own: true }, { key: 'worker', name: 'Background worker and schedule', tag: '@con-worker', own: true },
];
export const connections = defineAgent({
  key: 'connections', name: 'Connections Agent', duty: 'Tests OpenRouter, job sources, Gmail, GitHub, MCP, files, Redis and schedules against stand-ins. Real services only when you switched them on.',
  tools: ['tests.choose', 'results.read'],
  async run(ctx, { phase }) {
    const { realChecks } = ctx.settings;
    if (phase === 'plan') return ctx.use('tests.choose')({ folders: ['integrations', 'last', ...(ctx.options.full && Object.values(realChecks).some(Boolean) ? ['real'] : [])], existing: (f) => /packages\/(ai|integrations|mcp-)/.test(f) });
    const all = ctx.input.results;
    const list = CONNECTIONS.map((c) => {
      const t = all.filter((r) => r.tags?.includes(c.tag) && !r.file.includes('/real/'));
      const real = all.filter((r) => r.tags?.includes(c.tag) && r.file.includes('/real/') && r.status !== 'skipped');
      const bad = t.filter((r) => r.status === 'failed').length;
      return { key: c.key, name: c.name, tests: t.length, failed: bad, with: c.own ? 'the real program in the private copy' : 'stand-in', state: !t.length ? 'NOT TESTED' : bad ? 'FAILED' : 'PASSED', real: c.own ? (t.length && !bad ? 'VERIFIED' : 'NOT VERIFIED') : real.length && real.every((r) => ['passed', 'flaky'].includes(r.status)) ? 'VERIFIED' : 'NOT VERIFIED' };
    });
    return { findings: [], facts: { connections: list }, said: `${list.filter((c) => c.state === 'PASSED').length} of ${list.length} connections passed; really verified: ${list.filter((c) => c.real === 'VERIFIED').length}` };
  },
});

export const security = defineAgent({
  key: 'security', name: 'Security Agent', duty: 'Login, sessions, separation of persons, uploads, inside addresses, hidden keys, orders in foreign text, limits. Only against the private copy.',
  tools: ['tests.choose', 'results.read', 'guard.read'],
  async run(ctx, { phase }) {
    if (phase === 'plan') return ctx.use('tests.choose')({ folders: ['security'], existing: () => false });
    const g = await ctx.use('guard.read')();
    const findings = [];
    const by = Map.groupBy(g.copy, (x) => `${x.part} → ${x.target}`);
    for (const [where, list] of by) findings.push({ kind: 'confirmed_bug', severity: 'HIGH', module: 'security', title: `The private copy tried to reach ${list[0].target}`, expected: 'Every question to the outside goes through the known door, which the QA system answers itself.', actual: `${list.length} attempt(s) by the ${list[0].part}, refused by the internet guard. From: ${list[0].from || 'unknown'}`, steps: ['See api-logs/internet-guard.jsonl.'], suspected_files: [list[0].from.match(/((?:apps|packages)\/[^:)]+)/)?.[1]].filter(Boolean), fingerprint: `guard:${where}` });
    const errors = Map.groupBy(g.errors, (e) => `${e.part}: ${e.message}`);
    for (const [what, list] of errors) findings.push({ kind: 'confirmed_bug', severity: 'HIGH', module: null, title: `An error that nobody caught in the ${list[0].part}`, expected: 'Every error is handled.', actual: `${what} (${list.length} time(s))`, steps: ['See api-logs/process-errors.jsonl.'], suspected_files: [list[0].stack.match(/((?:apps|packages)\/[^:)]+)/)?.[1]].filter(Boolean), fingerprint: `uncaught:${what.slice(0, 120)}` });
    return { findings, facts: { guard: { copy: g.copy.length, tests: g.tests.length, chrome: g.chrome.length }, uncaught: g.errors.length }, said: `${own(ctx).length} security tests; the guard refused ${g.copy.length} connection(s) of the app` };
  },
});
