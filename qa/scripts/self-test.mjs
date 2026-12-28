/**
 * The test of the QA system itself: ten faults are built into the private copy, never into your code. Each one must be found, in the
 * right area and with the right severity. With --healthy nothing is built in, and nothing may be found.
 * Own bug list and reports in a temporary folder: your own list stays as it is.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QA } from '../src/paths.mjs';

const faults = JSON.parse(readFileSync(join(QA, 'src/stack/faults.json'), 'utf8'));
const healthy = process.argv.includes('--healthy'); const keep = process.argv.includes('--keep');
const only = process.argv.find((a) => a.startsWith('--fault='))?.slice(8);
const names = only ? only.split(',') : Object.keys(faults);
for (const n of names) if (!faults[n]) { console.error(`There is no fault "${n}". There are: ${Object.keys(faults).join(', ')}`); process.exit(2); }
const dir = mkdtempSync(join(tmpdir(), 'careerways-qa-self-'));

/** Which findings belong to which fault, what was missed, and what nobody can explain. */
export function compare(findings, wanted) {
  const text = (f) => `${f.title} ${f.endpoint ?? ''} ${f.test?.title ?? ''} ${f.test?.file ?? ''}`;
  const rows = wanted.map(([name, f]) => {
    const all = findings.filter((x) => new RegExp(f.found, 'i').test(text(x)));
    const good = all.find((x) => (x.modules ?? [x.module]).includes(f.module) && f.severity.includes(x.severity) && x.kind === 'confirmed_bug');
    return { name, what: f.what, found: !!good, by: good ? `${good.severity}, ${good.module}: ${good.title}` : all[0] ? `only as ${all[0].kind}, ${all[0].severity}, ${all[0].module}: ${all[0].title}` : 'NOT FOUND', all };
  });
  const known = new Set(rows.flatMap((r) => r.all)); const also = wanted.flatMap(([, f]) => (f.also ? [new RegExp(f.also, 'i')] : []));
  return { rows, strange: findings.filter((x) => x.kind !== 'requirement_ambiguity' && !known.has(x) && !also.some((r) => r.test(text(x)))) };
}

if (process.argv[1]?.endsWith('self-test.mjs')) {
  const child = spawn(process.execPath, [join(QA, 'bin/careerways.mjs'), 'qa', '--only=new', ...(healthy ? [] : [`--fault=${names.join(',')}`])], { stdio: 'inherit', env: { ...process.env, QA_LOCAL_DIR: join(dir, 'local'), QA_REPORTS_DIR: join(dir, 'reports') } });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill('SIGINT'));
  const code = await new Promise((r) => child.on('close', r));
  let bad = 0;
  try {
    const run = readdirSync(join(dir, 'reports')).filter((n) => /^\d{4}/.test(n)).sort().at(-1); const data = JSON.parse(readFileSync(join(dir, 'reports', run, 'findings.json'), 'utf8'));
    const { rows, strange } = compare(data, healthy ? [] : names.map((n) => [n, faults[n]]));
    console.log(`\nTEST OF THE QA SYSTEM ITSELF: ${healthy ? 'healthy app' : `${rows.filter((r) => r.found).length} of ${rows.length} built-in faults were found`}`);
    for (const r of rows) { if (!r.found) bad++; console.log(`  ${r.found ? 'found ' : 'MISSED'}  ${r.name}: ${r.what}\n          ${r.by}`); }
    for (const x of strange) { bad++; console.log(`  UNEXPECTED  ${x.kind}, ${x.severity}, ${x.module}: ${x.title}`); }
    if (healthy && !strange.length) console.log('  Nothing was reported.');
  } catch (e) { bad++; console.log(`The run gave no usable result (exit code ${code}): ${e.message}`); }
  if (keep) console.log(`Reports: ${join(dir, 'reports')}`); else rmSync(dir, { recursive: true, force: true });
  process.exitCode = bad ? 1 : 0;
}
