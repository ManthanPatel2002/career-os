/** Every job site, each with its own form of answer, and what happens when one is away, slow, broken or refuses. */
import { SITES } from '../../src/world/server.mjs';
import { expect, test, until } from '../fixtures/qa.mjs';
import { opening, sites } from '../fixtures/steps.mjs';

const T = (...t) => ({ tag: ['@sources', '@con-jobsites', ...t] });
const KEYS = { adzuna: { appId: 'qa', appKey: 'qa-key' }, jooble: { apiKey: 'qa-key' }, findwork: { apiKey: 'qa-key' }, reed: { apiKey: 'qa-key' }, usajobs: { apiKey: 'qa-key', email: 'qa_user_001@example.com' }, freelancer: { token: 'qa-key' } };
const BOARDS = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio'];
const options = (k) => (BOARDS.includes(k) ? { companies: 'qa' } : k === 'rss' ? { feeds: 'https://feeds.example.com/qa' } : {});
const done = async (me, id) => until('The research ends', async () => { const r = await me.ok('GET', `/research/${id}`); return /running|queued|waiting/.test(r.status ?? r.run?.status) ? null : r; }, { ms: 75_000 });
const start = async (me, sentence = 'React developer jobs') => { const r = await me.ok('POST', '/research', { sentence }); return done(me, r._id ?? r.id ?? r.run?._id); };

for (const key of Object.keys(SITES)) {
  test(`${key}: an opening of this site is read with title, company and link, and only once`, T('@sev-medium'), async ({ me, world }) => {
    const text = 'We are hiring a React developer. Company: Fogwich Labs. Remote. Skills: React, TypeScript and Node.js. Apply at https://fogwich.example.com/jobs/77 #hiring';
    await world.set({ sites: { [key]: { jobs: [{ ...opening('77'), text: key === 'hackernews' ? `Fogwich Labs | React Developer | Remote | Full-time<p>${text}` : text }] } } });
    await me.ok('PUT', `/job-sources/${key}`, { enabled: true, ...(KEYS[key] ? { credentials: KEYS[key] } : {}), options: options(key) });
    await start(me); await start(me);
    const jobs = (await me.ok('GET', '/jobs?limit=50')).items; const mine = jobs.filter((j) => /react/i.test(j.title));
    expect((await world.get()).asked.length, 'The site was asked').toBeGreaterThan(0);
    expect(mine.length, `One opening, not ${jobs.map((j) => j.title).join(' | ') || 'none'}`).toBe(1);
    const full = await me.ok('GET', `/jobs/${mine[0]._id}`); const s = JSON.stringify(full);
    expect(s).toMatch(/https?:\/\//); expect(mine[0].company, 'A company, or openly none').not.toBe('undefined');
  });
}
test('one site away, one broken, one slow: the others still deliver, and the page of the research names each', T('@researcher', '@sev-high'), async ({ me, world }) => {
  await sites(me, world, { remotive: { jobs: [opening('1')] }, jobicy: { status: 500 }, arbeitnow: { garbage: true }, remoteok: { unreachable: true }, himalayas: { jobs: [opening('2')], waitMs: 1500 } });
  const r = await start(me); const s = JSON.stringify(r);
  expect((await me.ok('GET', '/jobs')).items.length).toBeGreaterThanOrEqual(2);
  for (const k of ['jobicy', 'arbeitnow', 'remoteok']) expect(s, `${k} is named`).toContain(k);
});
test('a site that fails three times is left alone, a passed test brings it back', T('@sev-medium', '@db'), async ({ me, world, db }) => {
  await sites(me, world, { remotive: { status: 500 }, jobicy: { jobs: [opening('1')] } });
  for (let n = 0; n < 3; n++) await start(me);
  const count = async () => (await world.get()).asked.filter((a) => a.host === 'remotive.com').length;
  const before = await count(); await start(me); expect(await count(), 'Not asked during the pause').toBe(before);
  const { ObjectId } = await import('../fixtures/qa.mjs'); void ObjectId; void db;
  await world.set({ sites: { remotive: { jobs: [opening('5')] } } }); expect((await me.ok('POST', '/job-sources/remotive/health')).ok).toBe(true);
  const mid = await count(); await start(me); expect(await count(), 'Asked again').toBeGreaterThan(mid);
});
test('a site that asks for a sign-in is left alone at the first refusal', T('@security', '@sev-high'), async ({ me, world }) => {
  await sites(me, world, { remotive: { status: 403 }, jobicy: { jobs: [opening('1')] } });
  await start(me); const n = (await world.get()).asked.filter((a) => a.host === 'remotive.com').length;
  await start(me); expect((await world.get()).asked.filter((a) => a.host === 'remotive.com').length).toBe(n);
});
test('a wrong key is told in plain words and never shown', T('@sev-medium'), async ({ me, world }) => {
  await world.set({ sites: { jooble: { key: 'qa-right', jobs: [opening('1')] } } });
  await me.ok('PUT', '/job-sources/jooble', { enabled: true, credentials: { apiKey: 'qa-wrong-0000001' } });
  const r = await me.call('POST', '/job-sources/jooble/health'); expect(r.body.ok).toBe(false); expect(r.bytes.toString()).not.toContain('qa-wrong-0000001'); expect(r.body.detail.length).toBeGreaterThan(5);
});
test('sites without a permitted way are never asked', T('@security', '@sev-critical'), async ({ me, world }) => {
  for (const k of ['linkedin', 'indeed', 'naukri', 'glassdoor', 'upwork']) expect((await me.call('PUT', `/job-sources/${k}`, { enabled: true })).status, k).toBeGreaterThanOrEqual(400);
  await sites(me, world, { remotive: { jobs: [opening('1')] } }); await start(me);
  expect((await world.get()).asked.filter((a) => /linkedin|indeed|naukri|glassdoor|upwork/.test(a.host))).toEqual([]);
});
