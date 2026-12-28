/** Help from AI: only with a key in the terminal, few requests, fixed answers, nothing asked twice. With the stand-in for OpenRouter. */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'qa-ideas-')); process.env.QA_LOCAL_DIR = join(home, 'local');
const { ROOT } = await import('../src/paths.mjs'); // after the folder is set
const { ideas } = await import('../src/agents/ideas.mjs');
const { fakeOpenRouter } = createRequire(import.meta.url)(join(ROOT, 'packages/ai/testing/fake-openrouter.cjs'));
const settings = /** @type {any} */ ({ ai: { maxRequests: 5 } });
const map = { routes: [{ key: 'POST /contacts', method: 'POST', path: '/contacts', module: 'recruiters', inputs: [{ kind: 'body', schema: { type: 'object', required: ['name'], properties: { name: { type: 'string', minLength: 1, maxLength: 100 } } } }] }] };
const findings = [{ bug_id: 'QA-0001', title: 'The sum is wrong', expected: '100', module: 'freelance', endpoint: null, suspected_files: ['a.ts'], evidence: { error: 'cookie=SECRET-VALUE' } }];
const good = { module: 'recruiters', route: 'POST /contacts', title: 'A name that is too long', field: 'name', value: 'x'.repeat(101), expect: 'refused' };
let fake; before(async () => { fake = await fakeOpenRouter({ limit: 100 }).listen(); }); after(async () => { fake.stop(); rmSync(home, { recursive: true, force: true }); });
const on = (reply) => { process.env.OPENROUTER_API_KEY = fake.KEY; process.env.QA_AI_STAND_IN = fake.url; fake.reply = reply; };

test('without a key in the terminal nothing is asked', async () => { delete process.env.OPENROUTER_API_KEY; assert.match((await ideas({ findings, settings, map, log() {} })).note, /not used/); });
test('a stand-in on another computer is refused', async () => { process.env.OPENROUTER_API_KEY = 'x'; process.env.QA_AI_STAND_IN = 'http://evil.example.com/api/v1'; await assert.rejects(ideas({ findings, settings, map, log() {} }), /must be on this computer/); });
test('an answer in a wrong form is thrown away, and the limit holds', async () => {
  on({ hello: 1 }); const r = await ideas({ findings, settings: { ai: { maxRequests: 3 } }, map, log() {} }); assert.equal(r.used, 3); assert.deepEqual(r.ideas, []); assert.ok(!existsSync(join(home, 'local/ideas.json')));
});
test('causes and scenarios are taken over, bad proposals are not, and the second time nothing is asked', async () => {
  on((q) => (q.includes('Propose') ? { ideas: [good, { ...good, route: 'POST /email/send' }] } : { summary: 'One sum is wrong.', causes: [{ number: 1, cause: 'The costs are missing.' }, { number: 9, cause: 'nobody' }] }));
  const r = await ideas({ findings, settings, map, log() {} });
  assert.equal(r.used, 2); assert.ok(r.ideas.includes('QA-0001: The costs are missing.')); assert.equal(r.ideas.length, 2); assert.match(r.note, /stand-in/); assert.match(r.note, /1 proposal\(s\) were thrown away/);
  assert.equal(JSON.parse(readFileSync(join(home, 'local/ideas.json'), 'utf8')).length, 1);
  assert.equal(JSON.stringify(fake.asked).includes('SECRET-VALUE'), false, 'No evidence leaves the computer');
  assert.equal((await ideas({ findings, settings, map, log() {} })).used, 0);
});
