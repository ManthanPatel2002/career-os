/** Scenarios that a free AI model proposed and that the fixed form accepted (src/run/ideas-form.mjs). A failure is a suspicion, not a bug. */
import { existsSync, readFileSync } from 'node:fs';
import { inLocal } from '../../src/paths.mjs';
import { refuseIdea } from '../../src/run/ideas-form.mjs';
import { valid } from '../../src/map/sample.mjs';
import { about, expect, run, test } from '../fixtures/qa.mjs';

const map = JSON.parse(readFileSync(run.map, 'utf8'));
const file = inLocal('ideas.json');
const ideas = (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []).filter((x) => !refuseIdea(x, map));
for (const x of ideas) test(`Proposed: ${x.title} (${x.route}, ${x.field})`, { tag: [`@${x.module}`, '@sev-low'] }, async ({ me }) => {
  about({ kind: 'suspected_bug', endpoint: x.route, expected: x.expect === 'refused' ? 'The server refuses this value.' : 'The server accepts this value.' });
  const r = map.routes.find((m) => m.key === x.route);
  const a = await me.call('POST', r.path, { ...valid(r.inputs.find((i) => i.kind === 'body').schema), [x.field]: x.value });
  expect(a.status, `${x.route} with this ${x.field}`).toBeLessThan(500);
  if (x.expect === 'refused') expect(a.status).toBeGreaterThanOrEqual(400);
});
