/** Routes that no page and no other test uses with success: each one does its work, and the record shows it. */
import { about, expect, test } from '../fixtures/qa.mjs';
import { JOB, day, png, profile } from '../fixtures/furnish.mjs';

const id = (r) => String(r?._id ?? r?.id ?? r?.item?._id ?? r?.job?._id ?? r?.doc?._id ?? '');

for (const [path, title] of [['experience', 'qa Developer'], ['skills', 'qa React'], ['education', 'qa Bachelor'], ['certifications', 'qa Certificate'], ['projects', 'qa Booking page'], ['achievements', 'qa Prize']]) {
  test(`/${path}: an entry is made, changed and deleted`, { tag: ['@profile', '@db', '@sev-high'] }, async ({ me, other }) => {
    about({ endpoint: `PATCH /${path}/:id` });
    const e = id(await me.ok('POST', `/${path}`, { title }));
    await me.ok('PATCH', `/${path}/${e}`, { title: `${title} two` });
    const list = async () => { const r = await me.ok('GET', `/${path}`); return (r.items ?? r).map((x) => x.title); };
    expect(await list()).toEqual([`${title} two`]);
    expect((await other.del(`/${path}/${e}`)).status, 'Person 2 cannot delete it').toBe(404);
    await me.ok('DELETE', `/${path}/${e}`);
    expect(await list(), 'It is gone').toEqual([]);
  });
}

test('entries of the profile keep a new order; photo and picture can be taken away', { tag: ['@profile', '@db'] }, async ({ me }) => {
  const a = id(await me.ok('POST', '/projects', { title: 'qa One' })); const b = id(await me.ok('POST', '/projects', { title: 'qa Two' }));
  const names = async () => { const r = await me.ok('GET', '/projects'); return (r.items ?? r).sort((x, y) => x.order - y.order).map((x) => x.title); };
  for (const [ids, want] of [[[b, a], ['qa Two', 'qa One']], [[a, b], ['qa One', 'qa Two']]]) { await me.ok('POST', '/profile/items/reorder', { ids }); expect(await names()).toEqual(want); }
  await me.upload('/profile/photo', 'qa.png', 'image/png', png(200, 200));
  await me.ok('DELETE', '/profile/photo');
  await me.upload(`/profile/items/${a}/picture`, 'qa.png', 'image/png', png(200, 200));
  await me.ok('DELETE', `/profile/items/${a}/picture`);
  const p = JSON.stringify([await me.ok('GET', '/profile'), await me.ok('GET', '/projects')]);
  expect(p, 'No picture is left in the profile').not.toMatch(/"(photo|picture)":\s*("[^"]+"|\{)/);
});

test('sections of a resume are changed and put into another order', { tag: ['@resume', '@db'] }, async ({ me }) => {
  await profile(me); const r = id(await me.ok('POST', '/resumes/versions/from-profile', {}));
  await me.ok('PATCH', `/resumes/${r}/sections`, { summary: 'qa A short summary.' });
  const order = ['skills', 'summary', 'experience', 'projects', 'education', 'certifications'];
  await me.ok('POST', `/resumes/${r}/sections/reorder`, { order });
  const now = await me.ok('GET', `/resumes/${r}`); const text = JSON.stringify(now);
  expect(text).toContain('qa A short summary.');
  expect(text, 'The new order is saved').toContain('"skills","summary","experience"');
});

test('jobs, contacts and companies: check for old jobs, double contacts, a talk, a deleted company', { tag: ['@recruiters', '@matching', '@db'] }, async ({ me, other }) => {
  await profile(me); const j = id(await me.ok('POST', '/jobs/import', JOB));
  await me.ok('POST', '/jobs/expiry-check', {});
  expect((await me.post(`/job-matches/${j}/refine`, {})).status, 'The finer match needs AI. Without a key it says so').toBe(424);
  await me.ok('POST', '/knowledge/reindex', {});
  const c = id(await me.ok('POST', '/recruiters', { name: 'qa_recruiter_001', email: 'qa_recruiter_001@example.com' }));
  for (const p of ['/contacts/check-duplicates', '/recruiters/check-duplicates']) {
    expect(JSON.stringify(await me.ok('POST', p, { email: 'qa_recruiter_001@example.com' })), `${p} finds the contact with the same address`).toContain(c);
    expect(JSON.stringify(await other.ok('POST', p, { email: 'qa_recruiter_001@example.com' })), `${p} tells person 2 nothing`).not.toContain(c);
  }
  await me.ok('POST', `/recruiters/${c}/communications`, { channel: 'email', direction: 'outbound', summary: 'qa Asked about the job' });
  expect(JSON.stringify(await me.ok('GET', `/recruiters/${c}`))).toContain('qa Asked about the job');
  const co = id(await me.ok('POST', '/companies', { name: 'qa Example Works' }));
  expect((await other.del(`/companies/${co}`)).status).toBe(404);
  await me.ok('DELETE', `/companies/${co}`);
  expect((await me.get(`/companies/${co}`)).status).toBe(404);
});

test('an application: answers for the form, the job looked up again, a message', { tag: ['@applications', '@db'] }, async ({ me }) => {
  await profile(me); const j = id(await me.ok('POST', '/jobs/import', JOB));
  await me.ok('POST', '/application-documents/answers', { jobId: j });
  const s = id(await me.ok('POST', '/apply/sessions', { jobId: j }));
  await me.ok('POST', `/apply/sessions/${s}/refresh`, {});
  await me.ok('POST', `/apply/sessions/${s}/message`, { channel: 'linkedin_message' });
  expect((await me.ok('GET', '/applications')).items.length, 'Nothing was applied for without a yes').toBe(0);
});

test('a company board is followed; the AI settings are saved; another AI service than OpenRouter is refused', { tag: ['@sources', '@ai', '@db'] }, async ({ me, other }) => {
  await me.ok('POST', '/job-sources/follow-board', { provider: 'greenhouse', slug: 'qa-example-works' });
  expect(JSON.stringify(await me.ok('GET', '/job-sources')), 'The board is in the list').toContain('qa-example-works');
  expect(JSON.stringify(await other.ok('GET', '/job-sources'))).not.toContain('qa-example-works');
  expect((await me.post('/job-sources/follow-board', { provider: 'greenhouse', slug: '../x' })).status).toBe(400);
  const weights = { skills: 31, experience: 19, projects: 15, responsibilities: 15, seniority: 10, location: 5, compensation: 3, other: 2 };
  const saved = await me.call('PUT', '/settings/ai', { matchWeights: weights });
  expect(saved.status, `The weights are taken: ${saved.bytes}`).toBeLessThan(300);
  expect(JSON.stringify(await me.ok('GET', '/settings')), 'They are saved').toContain('"skills":31');
  expect((await me.call('PUT', '/settings/ai', { matchWeights: { ...weights, skills: 101 } })).status, 'More than 100 is refused').toBe(400);
  expect((await me.post('/settings/ai/providers', { id: 'qa', kind: 'gemini', label: 'qa', model: 'qa' })).status, 'OpenRouter is the only way to AI').toBe(400);
});
