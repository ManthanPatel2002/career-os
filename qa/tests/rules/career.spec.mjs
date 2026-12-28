/** Rules about applications, matching, resumes, messages, goals, the journal and posts. */
import { atOnce, expect, ObjectId, world } from '../fixtures/qa.mjs';
import { rule } from '../fixtures/rule.mjs';
import { day, JOB, profile } from '../fixtures/furnish.mjs';

const id = (r) => String(r._id ?? r.id ?? r.job?._id);
const imported = async (me, more = {}) => id(await me.ok('POST', '/jobs/import', { ...JOB, ...more }));
const match = async (me, job) => (await me.ok('GET', `/job-matches/${job}`)).result;
const RESUME = 'qa_user_001\n\nExperience\nSoftware Developer, qa Example Works, 2021 - Present\n- Built REST APIs with Node.js\n\nSkills\nNode.js, Kubernetes\n';

rule('APP-1', async ({ me }) => {
  const a = id(await me.ok('POST', '/applications', { title: 'Developer', company: 'qa_opportunity_001 Labs' }));
  for (const [path, body] of [['/status', { status: 'applied' }], ['', { appliedAt: day() }], ['', { status: 'applied' }]]) expect((await me.call(path ? 'POST' : 'PATCH', `/applications/${a}${path}`, body)).status, `${JSON.stringify(body)} without your word`).toBe(400);
  await me.call('POST', '/applications/reorder', { status: 'applied', ids: [a] });
  expect((await me.ok('GET', `/applications/${a}`)).status, 'Moving the card is not a confirmation').not.toBe('applied');
  await me.ok('POST', `/applications/${a}/status`, { status: 'applied', confirmSubmittedByUser: true });
  const x = await me.ok('GET', `/applications/${a}`);
  expect(x.appliedAt).toBeTruthy();
  expect(Math.round((+new Date(x.followUpAt) - +new Date(x.appliedAt)) / 86_400_000), 'Days until the follow-up').toBe(7);
});
rule('APP-2', async ({ me }) => {
  const job = await imported(me);
  const all = await atOnce(me, () => me.call('POST', `/applications/from-job/${job}`, {}));
  expect(all.map((r) => r.status).sort(), 'Twelve clicks at the same moment').toEqual([201, ...Array(11).fill(409)]);
  expect((await me.ok('GET', '/applications')).items.length).toBe(1);
  expect((await me.call('POST', `/applications/from-job/${job}?force=true`, {})).status, 'You may say that you want it').toBe(201);
});
rule('APP-3', async ({ me }) => {
  const a = id(await me.ok('POST', '/applications', { title: 'Developer', company: 'qa_opportunity_001 Labs' }));
  expect((await me.call('POST', `/applications/${a}/status`, { status: 'applied', confirmSubmittedByUser: true, submittedAt: day(3) })).status).toBe(400);
  expect((await me.ok('GET', `/applications/${a}`)).appliedAt ?? null).toBeNull();
});
rule('MAT-1', async ({ me }) => {
  await profile(me); await me.ok('PUT', '/profile', { preferences: { expectedSalaryMin: 1_000_000, salaryCurrency: 'INR' } }).catch(() => null);
  const r = await match(me, await imported(me, { description: `${JOB.description} Salary: INR 12,00,000 - 18,00,000 per year. A degree in computer science is required.` }));
  const w = Object.fromEntries(r.factors.map((f) => [f.key, f.weight]));
  const DOC = { skills: 25, experience: 20, projects: 15, responsibilities: 15, seniority: 10, location: 5, compensation: 5, other: 5 };
  const named = Object.keys(DOC).filter((k) => w[k] > 0); const all = named.reduce((n, k) => n + DOC[k], 0);
  for (const k of named) expect(w[k], `The weight of ${k}, as a share of what the listing names`).toBeCloseTo((DOC[k] / all) * 100, 0);
  for (const f of r.factors) { expect(f.score).toBeGreaterThanOrEqual(0); expect(f.score).toBeLessThanOrEqual(1); expect(f.points, `Points of ${f.key}`).toBeCloseTo(f.score * f.weight, 0); }
  expect(Math.abs(r.score - r.factors.reduce((n, f) => n + f.points, 0)), 'The number is the sum of the parts').toBeLessThanOrEqual(0.51);
});
rule('MAT-2', async ({ me }) => {
  await profile(me);
  const pay = (await match(me, await imported(me))).factors.find((f) => f.key === 'compensation');
  expect([pay.weight, pay.points]).toEqual([0, 0]);
});
rule('MAT-3', async ({ me }) => {
  await profile(me);
  const skills = (await me.ok('GET', '/profile/items')).filter((i) => i.type === 'skill').map(id);
  const job = await imported(me, { description: 'Requirements:\n- React, Node.js, TypeScript and MongoDB\n- 3+ years of experience' });
  const at = async (state) => { await me.ok('POST', '/profile/items/verify', { ids: skills, state }); await me.ok('POST', '/job-matches/recompute', { force: true }); return (await match(me, job)).factors.find((f) => f.key === 'skills').score; };
  const [full, read] = [await at('verified'), await at('extracted')];
  expect(full, 'All four confirmed').toBeCloseTo(1, 2);
  expect(read / full, 'The same four, only read from a file').toBeCloseTo(0.6, 2);
});
rule('MAT-4', async ({ me }) => {
  await profile(me); await me.ok('PUT', '/profile', { targetTitles: ['Full Stack Developer'] });
  const fit = await match(me, await imported(me));
  const off = await match(me, await imported(me, { title: 'Customer Service Agent', company: 'qa_opportunity_004 Shop', description: 'Answer the phone and help customers with their orders. You write letters and plan the shifts. 3+ years of experience in customer service. Excel is needed.' }));
  expect(off.score ?? 0, `Fitting job ${fit.score}, job outside the field ${off.score}`).toBeLessThan(Math.min(50, fit.score));
});
rule('MAT-5', async ({ me }) => {
  await profile(me); const job = await imported(me);
  const seen = [];
  for (let n = 0; n < 3; n++) { await me.ok('POST', '/job-matches/recompute', { force: true }); const r = await match(me, job); seen.push(JSON.stringify([r.score, r.factors.map((f) => f.points)])); }
  expect(new Set(seen).size, seen.join(' ')).toBe(1);
});
rule('RES-1', async ({ me }) => {
  await profile(me); const r = id(await me.ok('POST', '/resumes/versions/from-profile', {}));
  const { rev = 0 } = await me.ok('GET', `/resumes/${r}`);
  const both = await Promise.all(['First window', 'Second window'].map((summary) => me.call('PATCH', `/resumes/${r}`, { summary, rev })));
  expect(both.map((x) => x.status).sort(), 'Two windows save the same state').toEqual([200, 409]);
  const won = both.findIndex((x) => x.status === 200);
  expect((await me.ok('GET', `/resumes/${r}`)).content.summary).toBe(['First window', 'Second window'][won]);
});
rule('RES-2', async ({ me, db }) => {
  await profile(me); const r = id(await me.ok('POST', '/resumes/versions/from-profile', {}));
  await me.ok('POST', `/resumes/${r}/approve`);
  const read = () => db.collection('resume_versions').find({ resumeId: new ObjectId(r) }).sort({ number: 1 }).toArray();
  const [first] = await read(); expect(first, 'The approval wrote a version').toBeTruthy();
  await me.ok('PATCH', `/resumes/${r}`, { summary: 'A later text.' });
  await me.ok('PUT', '/profile', { headline: 'Another headline' });
  await me.ok('POST', `/resumes/${r}/approve`);
  const later = await read();
  expect(later.length, 'The second approval wrote its own version').toBe(2);
  expect(JSON.stringify(later[0]), 'The first one is as it was').toBe(JSON.stringify(first));
});
rule('MSG-1', async ({ me }) => {
  await profile(me); const job = await imported(me); const recruiterId = id(await me.ok('POST', '/recruiters', { name: 'qa_recruiter_001', company: JOB.company }));
  const texts = async () => (await me.ok('POST', '/messages/compose', { type: 'hiring_manager', jobId: job, recruiterId })).variants.map((v) => v.body).join('\n');
  const SAYS = /\b(I(’|'|)ve|I have|I) (just |recently )?applied\b/i;
  const a = id(await me.ok('POST', `/applications/from-job/${job}`, {}));
  expect(await texts(), 'Only saved, not sent').not.toMatch(SAYS);
  await me.ok('POST', `/applications/${a}/status`, { status: 'applied', confirmSubmittedByUser: true });
  expect(await texts(), 'After the application was sent').toMatch(SAYS);
});
rule('MSG-2', async ({ me }) => {
  await profile(me); const job = await imported(me, { title: 'Senior Full Stack Developer for Booking Platforms and Internal Tools', company: 'qa_opportunity_001 Laboratories for Medical Booking Systems' });
  const recruiterId = id(await me.ok('POST', '/recruiters', { name: 'qa_recruiter_001', company: 'qa_opportunity_001 Laboratories for Medical Booking Systems' }));
  const m = await me.ok('POST', '/messages/compose', { type: 'connection_note', jobId: job, recruiterId });
  for (const v of m.variants) expect(v.body.length, `Length of “${v.variant}”`).toBeLessThanOrEqual(v.variant === 'concise' ? 200 : 300);
  const long = await me.ok('POST', '/messages/check', { type: 'connection_note', jobId: job, recruiterId, body: 'x'.repeat(301) });
  expect(JSON.stringify(long), 'A longer text is named').toMatch(/300/);
});
rule('MSG-3', async ({ me, world: w }) => {
  await profile(me); const job = await imported(me); const recruiterId = id(await me.ok('POST', '/recruiters', { name: 'qa_recruiter_001', company: JOB.company, linkedinUrl: 'https://www.linkedin.com/in/qa-recruiter-001' }));
  const v = (await me.ok('POST', '/messages/compose', { type: 'linkedin_recruiter', jobId: job, recruiterId })).variants[0];
  const d = await me.ok('POST', '/messages/drafts', { type: 'linkedin_recruiter', channel: 'linkedin_message', jobId: job, recruiterId, body: v.body });
  expect((await me.call('POST', `/messages/drafts/${id(d)}/send-email`, {})).status).toBe(400);
  expect((await me.call('PATCH', `/outreach/${id(d)}`, { status: 'sent' })).status, 'It cannot be set to sent by the way').toBe(400);
  const state = await w.get();
  expect(state.sent, 'Nothing went out').toEqual([]);
  expect(JSON.stringify(state.asked), 'LinkedIn was not asked').not.toMatch(/linkedin/i);
});
rule('MSG-4', async ({ me }) => {
  const up = await me.upload('/resumes/upload', 'qa_resume_001.txt', 'text/plain', Buffer.from(RESUME));
  expect(up.status).toBeLessThan(300);
  await me.ok('POST', `/resumes/${id(up.body)}/import`, { experiences: [0], skills: ['Kubernetes'] });
  const recruiterId = id(await me.ok('POST', '/recruiters', { name: 'qa_recruiter_001', company: 'qa_opportunity_001 Labs' }));
  const say = async () => { const r = await me.call('POST', '/messages/compose', { type: 'recruiter_email', recruiterId }); return JSON.stringify(r.body?.variants ?? r.body); };
  expect(await say(), 'Read from the file, not confirmed').not.toContain('Kubernetes');
  const skill = (await me.ok('GET', '/profile/items')).find((i) => i.title === 'Kubernetes');
  await me.ok('POST', '/profile/items/verify', { ids: [id(skill)], state: 'verified' });
  expect(await say(), 'After the confirmation').toContain('Kubernetes');
});
rule('MSG-5', async ({ me }) => {
  await profile(me); const recruiterId = id(await me.ok('POST', '/recruiters', { name: 'qa_recruiter_001', company: JOB.company, email: 'qa_recruiter_001@example.com' }));
  await me.ok('PATCH', `/contacts/${recruiterId}`, { status: 'do_not_contact' });
  for (const type of ['recruiter_email', 'connection_note', 'linkedin_recruiter']) expect((await me.call('POST', '/messages/compose', { type, recruiterId })).status, type).toBe(400);
});
rule('GRO-1', async ({ me }) => {
  const g = await me.ok('POST', '/growth/goals', { title: 'qa Show Redis', criteria: [{ kind: 'skill', text: 'Redis is shown by work', skill: 'Redis' }] });
  const c = (await me.ok('GET', `/growth/goals/${id(g)}`)).criteria[0];
  expect((await me.call('POST', `/growth/goals/${id(g)}/tick`, { criterionId: c._id, done: true })).status).toBe(400);
  await me.ok('POST', '/profile/items', { type: 'skill', title: 'Redis' });
  expect((await me.ok('GET', `/growth/goals/${id(g)}`)).progress.met, 'Only naming the skill is not enough').toBe(0);
  await me.ok('POST', '/profile/items', { type: 'experience', title: 'Developer', organization: 'qa Example Works', startDate: '2022-01', current: true, bullets: ['Built a cache with Redis'], skills: ['Redis'] });
  expect((await me.ok('GET', `/growth/goals/${id(g)}`)).progress.met, 'Work that shows it reaches the goal').toBe(1);
});
rule('GRO-2', async ({ me }) => {
  const l = id(await me.ok('POST', '/growth/learning', { title: 'qa Course about Redis', type: 'course', skills: ['Redis'] }));
  await me.ok('PATCH', `/growth/learning/${l}`, { status: 'done' });
  await me.ok('POST', `/growth/learning/${l}/skills`, { skill: 'Redis' });
  const s = (await me.ok('GET', '/evidence/skills')).skills.find((x) => x.name === 'Redis');
  expect(s.strength).toBe('self_reported');
});
rule('GRO-3', async ({ me }) => {
  const g = id(await me.ok('POST', '/growth/goals', { title: 'qa Read more' }));
  expect((await me.ok('GET', `/growth/goals/${g}`)).progress.pct, 'No criteria and no steps').toBeNull();
  await me.ok('PATCH', `/growth/goals/${g}`, { tasks: [{ text: 'One' }, { text: 'Two' }, { text: 'Three' }, { text: 'Four' }] });
  const t = (await me.ok('GET', `/growth/goals/${g}`)).tasks;
  await me.ok('POST', `/growth/goals/${g}/tick`, { taskId: t[0]._id, done: true });
  expect((await me.ok('GET', `/growth/goals/${g}`)).progress.pct, 'One of four steps').toBe(25);
});
rule('JOU-1', async ({ me }) => {
  await me.ok('POST', '/journal', { text: 'qa Repaired the export of the booking list', result: 'Exports work again', date: day(-2) });
  await me.ok('POST', '/journal', { text: 'qa SECRETWORD conflict with a colleague', date: day(-2), sensitive: true });
  await me.ok('POST', '/journal/meetings', { title: 'qa SECRETWORD talk', date: day(-2), decisions: ['SECRETWORD decision'], sensitive: true });
  for (const type of ['self_assessment', 'annual', 'promotion']) {
    const r = await me.ok('POST', '/journal/reviews', { type, from: day(-30), to: day() });
    const text = JSON.stringify(await me.ok('GET', `/journal/reviews/${id(r)}`));
    expect(text, type).not.toContain('SECRETWORD');
    if (type === 'self_assessment') expect(text, 'The other entry is there').toContain('booking list');
  }
});
rule('JOU-2', async ({ me }) => {
  await me.ok('POST', '/growth/goals', { title: 'qa Find JOBWORD elsewhere', kind: 'role' });
  await me.ok('POST', '/growth/goals', { title: 'qa Earn PAYWORD more', kind: 'income' });
  await me.ok('POST', '/growth/goals', { title: 'qa Win FREEWORD clients', kind: 'freelance' });
  await me.ok('POST', '/journal', { text: 'qa Repaired the export of the booking list', date: day(-2) });
  for (const type of ['self_assessment', 'quarterly', 'annual', 'growth_plan']) {
    const r = await me.ok('POST', '/journal/reviews', { type, from: day(-30), to: day() });
    expect(JSON.stringify(await me.ok('GET', `/journal/reviews/${id(r)}`)), type).not.toMatch(/JOBWORD|PAYWORD|FREEWORD/);
  }
});
rule('POS-1', async ({ me }) => {
  for (const text of ['I am looking for a job as a React developer. I have 5 years of experience and can start at once.', 'Update: the position of React developer is closed. Thank you for all applications.', '5 tips for your next interview as a React developer. Tip 1: listen.']) {
    const p = await me.ok('POST', '/posts', { text });
    expect(p.jobs, text).toEqual([]);
    expect(p.kind, text).not.toBe('opening');
  }
  expect((await me.ok('GET', '/jobs')).items.length).toBe(0);
});
rule('POS-2', async ({ me }) => {
  const text = 'We are hiring a React developer in Pune. 3+ years of experience. Send your CV to jobs@example.com';
  const p = await me.ok('POST', '/posts', { text });
  await me.ok('PATCH', `/posts/${p.id}`, { kind: 'referral', authorName: 'qa_recruiter_001' });
  expect((await me.ok('GET', `/posts/${p.id}`)).text).toBe(text);
});
rule('POS-3', async ({ me }) => {
  for (const url of ['https://www.linkedin.com/posts/qa-1', 'https://www.naukri.com/job-listings-qa-1', 'https://in.indeed.com/viewjob?jk=qa1', 'https://wellfound.com/jobs/qa-1']) {
    const p = await me.ok('POST', '/posts', { url });
    expect(p.hasText, url).toBe(false);
    const r = await me.call('POST', '/jobs/import-url/preview', { url });
    expect(JSON.stringify(r.body), `The person is told what to do: ${url}`).toMatch(/paste|copy/i);
  }
  expect(JSON.stringify((await world.get()).asked)).not.toMatch(/linkedin|naukri|indeed|wellfound/i);
});
rule('ANA-1', async ({ me }) => {
  const make = async (n) => { const a = id(await me.ok('POST', '/applications', { title: `Developer ${n}`, company: `qa_opportunity_${n} Labs` })); await me.ok('POST', `/applications/${a}/status`, { status: 'applied', confirmSubmittedByUser: true }); if (n < 3) await me.ok('POST', `/applications/${a}/status`, { status: 'interview' }); };
  for (let n = 0; n < 9; n++) await make(n);
  expect((await me.ok('GET', '/analytics')).rates.interviewRate, 'Nine applications').toMatchObject({ k: 3, n: 9, pct: null });
  await make(9);
  expect((await me.ok('GET', '/analytics')).rates.interviewRate, 'Ten applications').toMatchObject({ k: 3, n: 10, pct: 30 });
});
