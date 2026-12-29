/**
 * Writes the four documents in qa/docs out of the project map, the rule list and the tests. `--check` only compares.
 * They hold counted facts from the code. They name no finding: open bugs stay on your computer.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectMap } from '../src/map/build.mjs';
import { MODULES, moduleOf } from '../src/map/modules.mjs';
import { AGENTS } from '../src/agents/agent.mjs';
import '../src/agents/orchestrator.mjs';
import '../src/agents/developer.mjs';
import { QA, ROOT } from '../src/paths.mjs';

const read = (f) => readFileSync(f, 'utf8');
const cell = (v) => String(v ?? '').replaceAll('|', '\\|').replace(/\s+/g, ' ');
const table = (head, rows) => `| ${head.join(' | ')} |\n|${head.map(() => ' --- |').join('')}\n${rows.map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n')}`;
const TOP = '<!-- Written by "pnpm --filter @careeros/qa run docs". Do not change it by hand. -->';
const uniq = (l) => [...new Set(l)];

export async function documents() {
  const map = await projectMap(); const rules = JSON.parse(read(join(QA, 'scenarios/rules.json'))); const questions = JSON.parse(read(join(QA, 'scenarios/questions.json'))); const noPage = JSON.parse(read(join(QA, 'src/map/routes-without-page.json')));
  const of = (list, key) => list.filter((x) => x.module === key);
  const collectionsOf = (key) => { const used = (k) => uniq(of(map.routes, key).flatMap((r) => map.files[r.file]?.[k] ?? [])); return { writes: used('writes'), reads: used('reads') }; };
  const uses = (key) => uniq(of(map.routes, key).flatMap((r) => map.files[r.file]?.uses ?? [])).filter((x) => x !== 'database').sort();
  // Another area depends on this one when it reads what this one writes.
  const dependents = (key) => { const w = new Set(collectionsOf(key).writes); return MODULES.filter((m) => m.key !== key && collectionsOf(m.key).reads.some((c) => w.has(c))).map((m) => m.name); };
  const newTests = uniq(readdirSync(join(QA, 'tests'), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'fixtures').map((d) => d.name)).sort();
  const inRepo = map.tests.reduce((n, t) => n + t.cases, 0);
  const versions = (dir, names) => { const p = JSON.parse(read(join(ROOT, dir, 'package.json'))); const all = { ...p.dependencies, ...p.devDependencies }; return names.filter((n) => all[n]).map((n) => `${n} ${all[n].replace(/^[\^~]/, '')}`).join(', '); };

  const architecture = `${TOP}
# Project architecture, as the QA agent sees it

Everything here is read from the code. The longer story is in [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md).

## Parts

${table(['Part', 'What it is', 'Main packages'], [
    ['`apps/web`', 'The website. Its pages ask only its own address; `/api/v1` is passed on to the server', versions('apps/web', ['next', 'react', '@tanstack/react-query', 'tailwindcss'])],
    ['`apps/api`', 'The server, and the worker for planned work (`dist/worker.js`)', versions('apps/api', ['@nestjs/core', 'mongoose', 'bullmq', 'zod'])],
    ...readdirSync(join(ROOT, 'packages')).filter((d) => existsSync(join(ROOT, 'packages', d, 'package.json'))).map((d) => [`\`packages/${d}\``, JSON.parse(read(join(ROOT, 'packages', d, 'package.json'))).description ?? ({ ai: 'The only door to AI: OpenRouter', shared: 'Rules and forms that server and website share', config: 'Common settings', 'document-engine': 'PDF, Word and pictures of documents', integrations: 'Job sites', 'mcp-client': 'Calls outside MCP servers', 'mcp-servers': 'Own MCP servers' }[d] ?? ''), '']),
    ['`qa`', 'This QA system. The app does not know it', versions('qa', ['@playwright/test', '@axe-core/playwright'])],
  ])}

Data: MongoDB. Queue and planned work: Redis. Both run with Docker (\`docker-compose.yml\`).

## In numbers

${table(['What', 'Number'], [['Routes of the server', map.routes.length], ['Routes that are open without login', map.routes.filter((r) => r.public).length], ['Program parts that answer them (handlers)', map.handlers], ['Handlers with an input rule', map.ruled], ['Pages', map.pages.length], ['Collections in the database', map.collections.length], ['Agents of the app', map.agents.length], ['Kinds of planned work', map.schedule.length], ['Job sources, of these links only', `${map.sources.length}, ${map.sources.filter((s) => s.manual).length}`], ['Settings from the surroundings', map.config.length], ['Open markers (TODO, FIXME) in the code', map.markers.length], ['Existing test files', map.tests.length]])}

A route can have several addresses for one handler, so there are more routes than handlers.

## Open without login

${map.routes.filter((r) => r.public).map((r) => `- \`${r.key}\``).join('\n')}

## Agents and planned work of the app

- Agents: ${map.agents.map((a) => `\`${a}\``).join(', ')}
- Planned work: ${map.schedule.map((a) => `\`${a}\``).join(', ')}

## Collections

${table(['Collection', 'Belongs to a person', 'Points to', 'Never twice'], [...map.collections].sort((a, b) => (a.collection < b.collection ? -1 : 1)).map((c) => [`\`${c.collection}\``, c.perPerson ? 'yes' : 'no', uniq((c.refs ?? []).map((r) => r.to ?? r.ref ?? r.model ?? r)).join(', '), (c.unique ?? []).map((u) => u.join(' + ')).join('; ')]))}

## Outside services

${table(['Service', 'Areas that use it'], uniq(MODULES.flatMap((m) => uses(m.key))).sort().map((u) => [u, MODULES.filter((m) => uses(m.key).includes(u)).map((m) => m.name).join(', ')]))}
`;

  const inventory = `${TOP}
# Feature inventory

The app has ${MODULES.length} areas. Your list has the letters A to O; the areas with "+" are additional.

${table(['', 'Area', 'For --module', 'Pages', 'Routes', 'Input fields'], MODULES.map((m) => [m.letter, m.name, `\`${m.key}\``, of(map.pages, m.key).length, of(map.routes, m.key).length, of(map.routes, m.key).reduce((n, r) => n + r.fields, 0)]))}

${MODULES.filter((m) => m.key !== 'security').map((m) => {
    const c = collectionsOf(m.key); const routes = of(map.routes, m.key); const by = Map.groupBy(routes, (r) => r.path);
    return `## ${m.letter} ${m.name}

${m.what}.

- Who may use it: ${routes.some((r) => r.public) ? `everybody for ${routes.filter((r) => r.public).map((r) => `\`${r.key}\``).join(', ')}; the rest only after login, each person only their own records` : 'only after login, each person only their own records'}
- Pages: ${of(map.pages, m.key).map((p) => `\`${p.path}\``).join(', ') || 'none'}
- Changes: ${c.writes.join(', ') || 'nothing'}
- Outside services: ${uses(m.key).join(', ') || 'none'}
- Used by: ${dependents(m.key).join(', ') || 'no other area'}

<details><summary>${routes.length} routes</summary>

${[...by].map(([p, l]) => `- \`${p}\` ${l.map((r) => r.method).join(', ')}`).join('\n')}

</details>`;
  }).join('\n\n')}

## Routes that no page calls by its written address

A search in the text finds no page for these ${Object.keys(noPage).length} routes. Each was looked at.

${table(['Route', 'Decision', 'Why'], Object.entries(noPage).map(([k, v]) => [`\`${k}\``, v.decision, v.why]))}
`;

  const logic = `${TOP}
# Business logic map

${rules.length} rules. Each names the document or code it comes from, and has a test in \`qa/tests/rules/\` that carries its number. A unit test fails when the quoted words are no longer there.

${MODULES.filter((m) => of(rules, m.key).length).map((m) => `## ${m.name}\n\n${table(['Rule', 'What must be true', 'Source'], of(rules, m.key).map((r) => [r.id, r.rule, `${r.source.file}: “${r.source.quote}”`]))}`).join('\n\n')}

## Areas without a rule of their own here

${MODULES.filter((m) => m.key !== 'security' && !of(rules, m.key).length).map((m) => `- ${m.name}: tested by routes, pages, journeys and the existing tests`).join('\n')}

## The main way of the data

\`\`\`
Research run → opening → match → application → fixed resume version → message or email → answer → interview → offer
Freelance post → lead → proposal → client project → hours and costs → invoice → payment
\`\`\`

Both ways are followed in Chrome and looked up in the database (\`qa/tests/journeys/\`).

## Questions for the owner

${questions.map((q) => `- ${q.question}`).join('\n') || 'None is open.'}
`;

  const strategy = `${TOP}
# Test strategy

## Three layers in one report

1. **The tests that the project had already**: ${map.tests.length} files with ${inRepo} written cases. They run unchanged against a database of their own.
2. **Journeys** in Chrome: eleven complete workflows. The twelfth, a daily run, is this system itself.
3. **Checks made from the code**: every route, every page, every input rule. A new page or route is in the next run by itself.

## Folders of the new tests

${table(['Folder', 'What', 'Files'], newTests.map((d) => [`\`qa/tests/${d}\``, { api: 'Every route: without login, own record, record of another person, wrong input; the record in the database', integrations: 'Gmail, GitHub, MCP, web search, OpenRouter and every job site against stand-ins', journeys: 'Complete workflows in Chrome', last: 'Computer off, database away, queue away, restart. They run alone', pages: 'Every page on desktop and phone: errors, failed requests, width, accessibility, keyboard', real: 'Real services, only when you switch them on', regression: 'One test for each repaired bug', rules: 'The rules of BUSINESS_LOGIC_MAP.md', scenarios: 'Unusual situations: double click, slow network, long text, two tabs', security: 'Login, sessions, separation of persons, files, addresses, hidden orders, keys', speed: 'Pages, routes, a large research, memory. Only with --full' }[d] ?? '', readdirSync(join(QA, 'tests', d)).filter((f) => f.endsWith('.spec.mjs')).length]))}

## How a result is judged

- Passed or failed comes only from checks. AI never decides it.
- A failed test runs once more. Failed twice: confirmed bug. Failed, then passed: unreliable test. Exception: requests at the same moment. There one failure is enough, because such a fault shows only now and then. The copy or Chrome was gone: failure of the test system.
- Another person's data, a hole in the login, lost data and a shown key are always CRITICAL.
- Where the right behaviour is not clear, the test system asks you instead of inventing a rule.
- A service that was tested only with a stand-in is NOT VERIFIED.

## The private copy

Own ports, own database, own queue, own files, made-up keys. Four locks refuse your real database, your ports, a foreign database name and real keys. An internet guard under the server, the worker, the website and Chrome refuses every outside address and writes the attempt down.

## The ten agents

${table(['Agent', 'Duty', 'May use only'], AGENTS.map((a) => [a.name, a.duty, a.tools.join(', ')]))}

## How the QA system itself is tested

- Unit tests in \`qa/unit\`.
- \`node qa/scripts/self-test.mjs\` builds ten faults into the private copy. Each must be found with the right area and severity. In the healthy app nothing may be found.

## Security: the OWASP testing guide as a checklist

Only against the private copy, never against an outside service. "Done" means that there is a check, not that the app is free of faults.

${table(['Part of the guide', 'State', 'What is checked, or why not'], [
    ['Information gathering', 'done', 'The app is known: every route and page comes from the code. Errors say nothing about the inside'],
    ['Configuration', 'done', 'Protective headers, no program text or stack in an answer, no path out of the folders'],
    ['Transport (TLS)', 'not possible', 'The app runs at 127.0.0.1 without a certificate. A server on the internet needs its own check'],
    ['Identity: sign-up, roles', 'done', 'Second account with the same address, more rights through a form. The app has no roles between persons'],
    ['Login', 'done', 'Weak password, lock after wrong passwords, no hint which part was wrong, the lock screen'],
    ['Access to records', 'done', 'Every route with a record: asked by another person and without login'],
    ['Session', 'done', 'Cookie that a page cannot read, fingerprint only in the database, logout, expiry, made-up cookies, requests from another page (CSRF)'],
    ['Input: script in text (XSS)', 'done', 'Names, jobs, notes, messages'],
    ['Input: orders for the database', 'done', 'Mongo operators in body and address, slow search patterns'],
    ['Input: SQL, LDAP, XML', 'not needed', 'The app uses none of them. Word files are XML inside; they are read by a library, which was not attacked'],
    ['Input: programs and paths', 'done', 'MCP servers cannot start a program, names of files and backups lead nowhere else'],
    ['Requests to inside addresses (SSRF)', 'done', 'Private and local addresses, also after a redirect'],
    ['Files', 'done', 'Judged by content, too large, photo written anew'],
    ['Error handling', 'done', 'Database away, queue away, too large, wrong form'],
    ['Weak cryptography', 'partly', 'Saved keys never come back in an answer, export or log. The methods themselves were read, not attacked'],
    ['Business rules', 'done', 'Rules with sources, two requests at the same moment, a yes that counts once'],
    ['In the browser', 'done', 'Errors, foreign addresses, headers. Clickjacking through the headers'],
    ['Orders hidden in foreign text (prompt injection)', 'done', 'Posts, jobs and AI answers from a stand-in. A real model can behave differently'],
    ['Known weaknesses of packages', 'not possible', 'The private copy has no internet. By hand: pnpm audit'],
    ['Load and denial of service', 'partly', 'The limit of 300 requests a minute. No load test, because it could stop your computer'],
  ])}

## Not covered

- Safari and Firefox.
- Whether a text is well written.
- Unnecessary redraws inside React.
- Real accounts of Gmail, paid job sites and other services.
`;
  return { 'PROJECT_ARCHITECTURE.md': architecture, 'FEATURE_INVENTORY.md': inventory, 'BUSINESS_LOGIC_MAP.md': logic, 'TEST_STRATEGY.md': strategy };
}
if (import.meta.main ?? process.argv[1]?.endsWith('scripts/docs.mjs')) {
  const docs = await documents(); const dir = join(QA, 'docs'); mkdirSync(dir, { recursive: true }); let old = 0; void moduleOf;
  for (const [n, t] of Object.entries(docs)) { const f = join(dir, n); if (existsSync(f) && read(f) === t) continue; old++; if (process.argv.includes('--check')) console.log(`${n} is not up to date.`); else { writeFileSync(f, t); console.log(`Written: qa/docs/${n}`); } }
  if (process.argv.includes('--check') && old) { console.log('Write them again: pnpm --filter @careeros/qa run docs'); process.exitCode = 1; } else if (!old) console.log('The four documents are up to date.');
}
