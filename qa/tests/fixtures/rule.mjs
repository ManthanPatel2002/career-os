/** A business rule and its test. The words, the severity and the source stand in scenarios/rules.json, so that report and test never differ. */
import { readFileSync } from 'node:fs';
import { about, test } from './qa.mjs';

const RULES = new Map(JSON.parse(readFileSync(new URL('../../scenarios/rules.json', import.meta.url), 'utf8')).map((r) => [r.id, r]));
export function rule(id, fn) {
  const r = RULES.get(id);
  if (!r) throw new Error(`The rule ${id} is not in scenarios/rules.json.`);
  // Playwright gives a test only what its function names, so the function itself is handed over.
  test(`${id} ${r.rule}`, { tag: [`@${r.module}`, `@sev-${r.severity.toLowerCase()}`, ...(r.quick ? ['@quick'] : [])], annotation: [{ type: 'qa:expected', description: JSON.stringify(`${r.rule} (${r.source.file}: “${r.source.quote}”)`) }] }, fn);
}
export { about };
