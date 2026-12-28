/** Agent 2 builds the project map with this: read from the code, never typed by hand. Kept until the code changes. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPORTS, ROOT, inLocal } from '../paths.mjs';
import { emptyKeys, bareEnv, configNames, GUARD } from '../stack/env.mjs';
import { run } from '../stack/processes.mjs';
import { moduleOfPage, moduleOfRoute, modulesOfTest } from './modules.mjs';

export const files = (dir, keep, out = []) => {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (['node_modules', 'dist', '.next', '.local'].includes(e.name) || join(dir, e.name) === REPORTS || e.name.startsWith('.e2e-storage')) continue;
    const f = join(dir, e.name);
    if (e.isDirectory()) files(f, keep, out); else if (keep(e.name)) out.push(f);
  }
  return out;
};
const code = (n) => /\.(tsx?|mjs|cjs|js)$/.test(n);
const isTest = (f) => /\.(test|spec|e2e-spec|e2e)\.(tsx?|mjs)$/.test(f) || /\/(test|e2e|testing)\//.test(f);
const rel = (f) => relative(ROOT, f);

/** Changes when any line of the app changes. */
export function codeHash() {
  const h = createHash('sha256');
  for (const d of ['apps', 'packages', 'qa/src/map']) for (const f of files(join(ROOT, d), (n) => code(n) || n === 'package.json')) h.update(rel(f)).update(readFileSync(f));
  return h.digest('hex').slice(0, 16);
}

/** Text of a call such as api(`/jobs/${id}/merge`, { method: 'POST' }) as an address with :x for each part that is filled in. */
export function addressOf(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '$' && raw[i + 1] === '{') {
      let depth = 1; let j = i + 2;
      while (j < raw.length && depth) { if (raw[j] === '{') depth++; if (raw[j] === '}') depth--; j++; }
      const inner = raw.slice(i + 2, j - 1);
      // A part that adds only a question (?x=y) or nothing is no part of the address.
      if (/^(qs|q|query|params|search)\b|\?.*:\s*(''|""|``)$|[?`'"]\?/.test(inner.trim())) { i = j - 1; out += '§'; continue; }
      out += ':x'; i = j - 1; continue;
    }
    out += raw[i];
  }
  return out.split('?')[0].replace(/§.*$/, '').replace(/\/$/, '') || '/';
}

/** Every address that the website asks for; or the tools for other AI programs and the browser button. */
export function webCalls(...dirs) {
  const out = [];
  for (const f of (dirs.length ? dirs : ['apps/web/src']).flatMap((d) => files(join(ROOT, d), code))) {
    if (isTest(f)) continue;
    let t = readFileSync(f, 'utf8');
    // const base = `/apply/sessions/${id}`; … api(`${base}/sent`): put the first part in, on the same line.
    for (const [, name, , value] of t.matchAll(/const (\w+) = (["'`])(\/[^"'`\n]*)\2;/g)) t = t.replaceAll(`\`\${${name}}`, `\`${value}`);
    for (const m of t.matchAll(/(["'`])((?:\/api\/v1)?\/(?:(?!\1)[^\\\n]|\\.)*?)\1/g)) {
      // A template may hold quotes and templates of its own; take it whole.
      let raw = m[2];
      if (m[1] === '`') { let i = m.index + 1; let depth = 0; raw = ''; for (; i < t.length; i++) { if (t[i] === '$' && t[i + 1] === '{') { depth++; raw += '${'; i++; continue; } if (t[i] === '}' && depth) depth--; if (t[i] === '`' && !depth) break; raw += t[i]; } }
      const line = t.slice(0, m.index).split('\n').length;
      const after = t.slice(m.index + raw.length, m.index + raw.length + 260);
      const before = t.slice(Math.max(0, m.index - 100), m.index);
      const method = after.match(/^[^;]*?method:\s*'(GET|POST|PUT|PATCH|DELETE)'/s)?.[1] ?? before.match(/\bc\.(get|post|put|patch|delete)(?:<[^(]*>)?\(\s*$/)?.[1].toUpperCase() ?? null;
      out.push({ file: rel(f), line, address: addressOf(raw.replace(/^\/api\/v1/, '')), method, call: /\b(api|download|fetch|fetchFile|useGet|useApi|save|send|post|put|act|run)\w*(<[^(]*>)?\(\s*$/.test(before) });
    }
  }
  return out;
}
const same = (route, address) => {
  const a = route.split('/'); const b = address.split('/');
  return a.length === b.length && a.every((x, i) => x === b[i] || (x.startsWith(':') && b[i] !== '') || b[i].includes(':x'));
};

const read = (f) => readFileSync(join(ROOT, f), 'utf8');
function pages() {
  const base = join(ROOT, 'apps/web/src/app');
  return files(base, (n) => n === 'page.tsx').map((f) => {
    const path = `/${relative(base, f).replace(/\(app\)\//, '').replace(/\/?page\.tsx$/, '')}`;
    return { path, file: rel(f), private: rel(f).includes('(app)') || path === '/onboarding', module: moduleOfPage(path) };
  });
}
function menu() {
  const t = read('apps/web/src/components/shell.tsx');
  return [...t.matchAll(/\{ href: '([^']+)', label: '([^']+)'/g)].map(([, href, label]) => ({ href, label }));
}
/** Which files a page is made of, following its imports. */
function partsOf(page, seen = new Set()) {
  if (seen.has(page) || !existsSync(join(ROOT, page))) return seen;
  seen.add(page);
  for (const [, from] of read(page).matchAll(/from '((?:@\/|\.)[^']+)'/g)) {
    const base = from.startsWith('@/') ? join(ROOT, 'apps/web/src', from.slice(2)) : join(ROOT, page, '..', from);
    const hit = [`${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')].find((f) => existsSync(f));
    if (hit) partsOf(rel(hit), seen);
  }
  return seen;
}
/** Collections a server file reads or writes: this.db.jobs.updateOne( … */
const WRITES = /^(create|insert|update|findOneAndUpdate|findByIdAndUpdate|delete|replace|bulkWrite|findOneAndDelete|save)/;
function serverFiles(names) {
  const out = {};
  for (const f of files(join(ROOT, 'apps/api/src'), code)) {
    if (isTest(f)) continue;
    const t = readFileSync(f, 'utf8');
    const reads = new Set(); const writes = new Set();
    for (const [, name, how] of t.matchAll(/\bdb\.(\w+)\s*\.(\w+)/g)) if (names[name]) (WRITES.test(how) ? writes : reads).add(names[name]);
    out[rel(f)] = { reads: [...reads].sort(), writes: [...writes].sort(), uses: [...t.matchAll(/from '\.\.\/([\w-]+)\//g)].map((m) => m[1]).filter((x, i, a) => a.indexOf(x) === i) };
  }
  return out;
}

export async function buildMap({ api = join(ROOT, 'apps/api') } = {}) {
  const r = await run(process.execPath, ['--require', GUARD, join(import.meta.dirname, 'read-server.cjs'), api], { env: { ...bareEnv(), ...emptyKeys(), NODE_ENV: 'test' }, timeout: 90_000 });
  if (r.code) throw new Error(`The server could not be read: ${r.err.slice(-600)}`);
  const server = JSON.parse(r.out);
  const calls = webCalls();
  const otherCalls = webCalls('packages/mcp-servers/src', 'apps/browser-button');
  const decided = JSON.parse(readFileSync(join(import.meta.dirname, 'routes-without-page.json'), 'utf8'));
  const getters = Object.fromEntries([...read('apps/api/src/database/database.module.ts').matchAll(/get (\w+)\(\) \{ return this\.m\('(\w+)'\)/g)].map(([, g, m]) => [g, m]));
  const src = serverFiles(getters);
  const used = (x, list = calls) => list.filter((c) => same(x.path, c.address) && (c.method ? c.method === x.method : true));
  const routes = server.routes.map((x) => {
    const u = used(x);
    const sure = u.filter((c) => c.method === x.method || (x.method === 'GET' && !c.method));
    const from = [...new Set((sure.length ? sure : u).map((c) => `${c.file}:${c.line}`))];
    const key = `${x.method} ${x.path}`;
    return { ...x, key, module: moduleOfRoute(x.path), fields: x.inputs.reduce((n, i) => n + Object.keys(i.schema?.properties ?? {}).length, 0), web: from.slice(0, 6), others: [...new Set(used(x, otherCalls).map((c) => `${c.file}:${c.line}`))].slice(0, 4), without: from.length ? null : (decided[key] ?? null), touches: src[x.file] ? { reads: src[x.file].reads, writes: x.method === 'GET' ? [] : src[x.file].writes } : null };
  });
  const pg = pages().map((p) => { const parts = [...partsOf(p.file)]; return { ...p, parts: parts.length, routes: routes.filter((x) => x.web.some((w) => parts.includes(w.split(':')[0]))).map((x) => x.key) }; });
  // An address the website asks for that the server does not know: a control without a server part.
  const lost = calls.filter((c) => c.call && !/^\/(login|onboarding)?$/.test(c.address) && !routes.some((x) => same(x.path, c.address)) && !pg.some((p) => same(p.path.replace(/\[(\w+)\]/g, ':$1'), c.address)));
  const markers = files(join(ROOT, 'apps'), code).concat(files(join(ROOT, 'packages'), code)).filter((f) => !isTest(f)).flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (/\b(TODO|FIXME|HACK|XXX)\b(?!:?\s*['"`])/.test(l) && /\/\/|\/\*|^\s*\*/.test(l) ? [{ file: rel(f), line: i + 1, text: l.trim().slice(0, 160) }] : [])));
  const tests = ['apps', 'packages'].flatMap((d) => files(join(ROOT, d), code)).map(rel).filter((f) => /\.(test|spec|e2e-spec|e2e)\.(tsx?|mjs)$/.test(f)).map((f) => ({ file: f, cases: (read(f).match(/^\s*(it|test)(\.each\([^)]*\))?\(/gm) ?? []).length, modules: modulesOfTest(f) }));
  const agents = [...read('packages/ai/src/agents.ts').matchAll(/key: '([\w-]+)'/g)].map((m) => m[1]);
  const rules = [...read('apps/api/src/modules/automation/automation.ts').matchAll(/\b(full_scan|incremental_scan|research_full|research_new|daily_report|growth_reminders|journal_weekly|monthly_report|portfolio_review|follow_up_reminders|expiry_check|weekly_report)\b/g)].map((m) => m[1]);
  const adapters = ['adapters', 'worldwide', 'web-search', 'custom'].flatMap((n) => { const f = `packages/integrations/src/${n}.ts`; return existsSync(join(ROOT, f)) ? [...read(f).matchAll(/key: '([\w-]+)',\s*\n?\s*(?:guarded: true,\s*\n?\s*)?label: '([^']+)'/g)].map((m) => ({ key: m[1], label: m[2], manual: false })) : []; })
    .concat([...read('packages/integrations/src/adapters.ts').matchAll(/manual\('([\w-]+)', '([^']+)'/g)].map((m) => ({ key: m[1], label: m[2], manual: true })));
  return {
    hash: codeHash(), at: new Date().toISOString(), controllers: server.controllers, handlers: server.handlers,
    ruled: new Set(routes.filter((x) => x.inputs.some((i) => i.schema)).map((x) => x.handler)).size,
    routes, pages: pg, menu: menu(), collections: server.collections, files: src, calls: calls.length, lost, markers, tests, agents: [...new Set(agents)], schedule: [...new Set(rules)], sources: adapters, config: configNames(),
  };
}

/** The map of the last run when nothing changed, otherwise a new one. */
export async function projectMap(/** @type {any} */ { fresh = false, api } = {}) {
  const f = inLocal('project-map.json');
  if (!fresh && existsSync(f)) {
    const old = JSON.parse(readFileSync(f, 'utf8'));
    if (old.hash === codeHash()) return { ...old, reused: true };
  }
  const map = await buildMap({ api });
  writeFileSync(f, JSON.stringify(map));
  return { ...map, reused: false };
}
export const mapFile = () => inLocal('project-map.json');
export const mapAge = () => (existsSync(mapFile()) ? statSync(mapFile()).mtime : null);
