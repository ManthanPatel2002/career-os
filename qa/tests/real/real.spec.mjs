/**
 * Real services, only with --full and only those that you switched on in config/settings.local.json ("realChecks").
 * They only read public pages of the services. No account, no key, nothing is sent. What is switched off counts as NOT VERIFIED.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ROOT } from '../../src/paths.mjs';
import { expect, run, test } from '../fixtures/qa.mjs';

const need = createRequire(join(ROOT, 'apps/api/package.json'));
const off = (name) => test.skip(!run.real?.[name], `NOT VERIFIED: the real check "${name}" is switched off.`);
test('OpenRouter really answers with its list, and free models are in it', { tag: ['@ai', '@con-openrouter'] }, async () => {
  off('openrouter');
  const ai = need('@careeros/ai'); const models = await new ai.OpenRouterClient({ key: null }).models();
  expect(models.filter((m) => m.free && !m.alias).length).toBeGreaterThan(0);
});
const FREE = ['remotive', 'arbeitnow', 'remoteok', 'himalayas', 'jobicy', 'hackernews', 'workingnomads', 'weworkremotely'];
for (const key of FREE) test(`${key} really answers in the known form`, { tag: ['@sources', '@con-jobsites'] }, async () => {
  off('jobSites');
  const { ADAPTERS } = need('@careeros/integrations'); const a = ADAPTERS.find((x) => x.info.key === key);
  const r = await a.healthCheck({ fetch, credentials: {}, options: {}, log: () => {} }); expect(r.ok, r.detail).toBe(true);
});
test('GitHub really answers', { tag: ['@github', '@con-github'] }, async () => {
  off('github'); const r = await fetch('https://api.github.com/users/octocat/repos?per_page=1', { headers: { accept: 'application/vnd.github+json', 'user-agent': 'careerways-qa' } });
  expect(r.status).toBe(200); expect((await r.json())[0]).toHaveProperty('full_name');
});
