/** Every business rule names a source, the quoted words are still there, and each rule has a test. Every built-in fault still fits. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { MODULE_KEYS } from '../src/map/modules.mjs';
import { QA, ROOT } from '../src/paths.mjs';

const read = (f) => readFileSync(f, 'utf8');
const rules = JSON.parse(read(join(QA, 'scenarios/rules.json')));
const flat = (t) => t.replace(/\s+/g, ' ');
test('each rule names a file and words that are really in it', () => {
  for (const r of rules) { assert.ok(MODULE_KEYS.includes(r.module), r.id); const f = join(ROOT, r.source.file); assert.ok(existsSync(f), `${r.id}: ${r.source.file} is gone`); assert.ok(flat(read(f)).includes(flat(r.source.quote)), `${r.id}: "${r.source.quote}" is not in ${r.source.file} any more. Is the rule still right?`); }
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
});
test('each rule has exactly one test, and no test invents a rule', () => {
  const used = readdirSync(join(QA, 'tests/rules')).flatMap((f) => [...read(join(QA, 'tests/rules', f)).matchAll(/^rule\('([\w-]+)'/gm)].map((m) => m[1])).sort();
  assert.deepEqual(used, rules.map((r) => r.id).sort());
});
test('each built-in fault still fits its place in the program files', (t) => {
  const faults = JSON.parse(read(join(QA, 'src/stack/faults.json'))); assert.equal(Object.keys(faults).length, 10);
  if (!existsSync(join(ROOT, 'apps/api/dist/main.js'))) return t.skip('The server is not built.');
  for (const [name, f] of Object.entries(faults)) if (f.file) { const file = f.file.startsWith('shared/') ? join(ROOT, 'packages', f.file) : join(ROOT, 'apps/api/dist', f.file); assert.equal(read(file).split(f.from).length, 2, name); }
});
test('each tag of a new test is a known area, connection or level, so that --module finds it', () => {
  const words = new Set([...MODULE_KEYS, 'quick', 'db', ...['critical', 'high', 'medium', 'low'].map((s) => `sev-${s}`)]); const strange = [];
  for (const dir of ['journeys', 'security', 'integrations', 'scenarios', 'regression', 'speed', 'last', 'real', 'api', 'pages']) for (const f of readdirSync(join(QA, 'tests', dir)).filter((n) => n.endsWith('.spec.mjs'))) for (const m of read(join(QA, 'tests', dir, f)).matchAll(/(?<=(?:tag: \[|T\()[^\])]*)'@?([\w-]+)'/g)) if (!words.has(m[1]) && !/^(con-)?(openrouter|jobsites|gmail|oauth|github|mcp|websearch|files|redis|database|worker)$/.test(m[1]) && !m[1].endsWith('-')) strange.push(`${dir}/${f}: ${m[1]}`);
  assert.deepEqual([...new Set(strange)], []);
});
test('the four documents are up to date with the code', async (t) => {
  if (!existsSync(join(ROOT, 'apps/api/dist/main.js'))) return t.skip('The server is not built.');
  const { documents } = await import('../scripts/docs.mjs');
  for (const [n, text] of Object.entries(await documents())) assert.ok(read(join(QA, 'docs', n)) === text, `qa/docs/${n} is old. Write it again: pnpm --filter @careeros/qa run docs`);
});
test('a route that is left out of the general test names a file that exists', () => {
  for (const [, f] of read(join(QA, 'tests/api/exceptions.mjs')).matchAll(/at\('([\w/.-]+)'\)/g)) assert.ok(existsSync(join(QA, 'tests', f)), f);
});
