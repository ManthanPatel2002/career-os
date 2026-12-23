/** From a result to a message, a resume, an application and a correction (e2e). Real MongoDB (careeros_research_connect_e2e). The job site is a FAKE; all persons and companies are invented. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type Me } from './helpers';

describe('What you can do with a result (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let me: Me;
  const real = globalThis.fetch;
  let text = '';

  beforeAll(async () => {
    t = await startApp('research_connect');
    globalThis.fetch = (async (u: any, init: any) => {
      const url = new URL(String(u));
      if (url.hostname === '127.0.0.1') return real(u, init);
      if (url.hostname === 'remotive.com') return Response.json({ jobs: [{ id: '1', url: 'https://remotive.com/remote-jobs/1', title: 'React Developer', company_name: 'Example Works', candidate_required_location: 'Worldwide', job_type: 'full_time', publication_date: new Date().toISOString().slice(0, 19), description: `<p>${text}</p>` }] });
      throw new TypeError('fetch failed');
    }) as typeof fetch;
  });
  beforeEach(async () => {
    me = await t.person(`rc${Math.random().toString(36).slice(2, 8)}`);
    text = 'Requirements: 2+ years of experience with React.js and Kubernetes. Pay is $60,000 - $80,000 a year. You build pages and talk to users every day.';
    await me.put('/job-sources/remotive', { enabled: true }).expect(200);
    await me.put('/profile', { fullName: 'Example Seeker', headline: 'React Developer', preferences: { jobTitles: ['React Developer'] } }).expect(200);
    await me.post('/profile/items', { type: 'skill', name: 'React.js' });
  });
  afterAll(async () => { globalThis.fetch = real; await t?.stop(); });

  const run = async () => { const { id } = (await me.post('/research', { sentence: 'React developer', sources: ['remotive'] }).expect(202)).body; for (let i = 0; i < 400; i++) { const r = (await me.get(`/research/${id}`).expect(200)).body; if (r.status !== 'running') return r; await new Promise((x) => setTimeout(x, 25)); } throw new Error('still running'); };
  const first = async (id: string) => (await me.get(`/research/${id}/results?limit=10`).expect(200)).body.items[0];
  const job = async (id: string) => (await me.get(`/jobs/${id}`).expect(200)).body;

  it('a message, a tailored resume, a letter and an application come from one result, and nothing is sent', async () => {
    const r = await run();
    const { job: j } = await first(r.id);
    for (const [type, channel] of [['job_specific', 'linkedin_message'], ['hr_contact', 'email'], ['hr_contact', 'whatsapp'], ['recruiter_email', 'email']]) {
      const c = (await me.post('/messages/compose', { type, channel, jobId: j._id })).body;
      expect(c.message, type).toBeUndefined();
      expect(c.variants.length).toBeGreaterThanOrEqual(3);
      for (const v of c.variants) expect(v.body).toContain('Example Seeker');
      expect(c.variants[0].body).toContain('React Developer');
    }
    await me.post('/profile/items', { type: 'experience', title: 'React Developer', organization: 'Example Bakery', startDate: '2022-01', current: true, confirmed: true, bullets: ['Built the order page with React.js.'] }).expect(201);
    const base = (await me.post('/resumes/versions/from-profile').expect(201)).body;
    const before = JSON.stringify((await t.db.resumes.findOne({ _id: base._id }).lean()));
    const made = (await me.post(`/resumes/${base._id}/tailor`, { jobId: j._id }).expect(201)).body;
    expect(made.id).not.toBe(base._id);
    expect(JSON.stringify((await t.db.resumes.findOne({ _id: base._id }).lean()))).toBe(before);
    expect((await me.post('/application-documents/cover-letter', { jobId: j._id }).expect(201)).body.content).toContain('Example Works');
    const app = (await me.post(`/applications/from-job/${j._id}`).expect(201)).body;
    expect(app).toMatchObject({ title: 'React Developer', company: 'Example Works' });
    expect(app.appliedAt ?? null).toBeNull();
    expect((await first(r.id)).job.application).toBeTruthy();
    // Nothing went out, and nothing waits to be sent without you.
    expect(await t.db.emails.countDocuments({ userId: me.id })).toBe(0);
    expect(await t.db.outreach.countDocuments({ userId: me.id, status: 'sent' })).toBe(0);
  });

  it('a wrong detail: your value stays through a new scan and AI, the match changes, and you can take it back', async () => {
    const r = await run();
    const id = (await first(r.id)).job._id;
    const score = (await job(id)).match.score;
    await me.post(`/jobs/${id}/correct`, { field: 'skill', skill: 'Kubernetes', value: null }).expect(201);
    await me.post(`/jobs/${id}/correct`, { field: 'company', value: 'Example Labs' }).expect(201);
    await me.post(`/jobs/${id}/correct`, { field: 'pay', value: null }).expect(201);
    await me.post(`/jobs/${id}/correct`, { field: 'years', value: { min: 5, max: null } }).expect(201);
    const j = await job(id);
    expect(j).toMatchObject({ company: 'Example Labs', salaryText: null, salary: null, requirements: { minYears: 5 } });
    expect(j.requirements.requiredSkills).not.toContain('Kubernetes');
    expect(j.match.result.missingSkills).not.toContain('Kubernetes');
    expect(j.match.score).not.toBe(score);
    expect(j.corrections.find((c: any) => c.field === 'company')).toMatchObject({ was: 'Example Works', value: 'Example Labs' });
    // The site changes its text: the new text comes in, your values stay.
    text += ' Our team has a new office and a new dog.';
    await me.post('/job-search/run', { sources: ['remotive'] }).expect(201);
    const later = await job(id);
    expect(later.description).toContain('new dog');
    expect(later).toMatchObject({ company: 'Example Labs', salary: null, requirements: { minYears: 5 } });
    expect(later.requirements.requiredSkills).not.toContain('Kubernetes');
    // A second correction of the same detail replaces the first one, and "was" stays what the listing said.
    await me.post(`/jobs/${id}/correct`, { field: 'company', value: 'Example Studio' }).expect(201);
    expect((await job(id)).corrections.filter((c: any) => c.field === 'company')).toMatchObject([{ was: 'Example Works', value: 'Example Studio' }]);
    for (const b of [{ field: 'company' }, { field: 'skill', skill: 'kubernetes' }, { field: 'years' }, { field: 'pay' }]) await me.post(`/jobs/${id}/correct/undo`, b).expect(201);
    const back = await job(id);
    expect(back).toMatchObject({ company: 'Example Works', requirements: { minYears: 2 }, corrections: [] });
    expect(back.requirements.requiredSkills).toContain('Kubernetes');
    expect(back.salary).toBeTruthy();
    expect(back.match.score).toBe(score);
  });

  it('a wrong place or way of working changes the group, also after the places of the profile change', async () => {
    const id = (await first((await run()).id)).job._id;
    await me.post(`/jobs/${id}/correct`, { field: 'work', value: 'onsite' }).expect(201);
    await me.post(`/jobs/${id}/correct`, { field: 'place', value: 'Leeds, United Kingdom' }).expect(201);
    const j = await job(id);
    expect(j).toMatchObject({ workMode: 'onsite', location: 'Leeds, United Kingdom' });
    const settings = (await me.get('/jobs/location-settings').expect(200)).body;
    await me.put('/jobs/location-settings', { locations: settings.locations ?? settings.preferences ?? settings.prefs }).expect(200);
    expect((await job(id)).workMode).toBe('onsite');
    await me.post(`/jobs/${id}/correct/undo`, { field: 'work' }).expect(201);
    await me.post(`/jobs/${id}/correct/undo`, { field: 'place' }).expect(201);
    expect(await job(id)).toMatchObject({ workMode: 'remote', location: 'Worldwide' });
  });

  it('wrong input, a post, and the opening of another person are refused', async () => {
    const id = (await first((await run()).id)).job._id;
    for (const b of [{ field: 'company', value: '' }, { field: 'work', value: 'moon' }, { field: 'years', value: { min: 5, max: 2 } }, { field: 'years', value: { min: { $gt: 0 }, max: null } }, { field: 'userId', value: 'x' }, { field: 'company', value: 'x', hidden: true }, { field: 'skill', skill: 'Juggling', value: null }]) await me.post(`/jobs/${id}/correct`, b).expect(400);
    await me.post(`/jobs/${id}/correct/undo`, { field: 'pay' }).expect(404);
    const other = await t.person(`rco${Date.now()}`);
    await other.post(`/jobs/${id}/correct`, { field: 'company', value: 'Mine' }).expect(404);
    await other.post(`/jobs/${id}/correct/undo`, { field: 'company' }).expect(404);
    expect((await job(id)).company).toBe('Example Works');
    const post = await t.db.jobs.create({ userId: me.id, title: 'React Developer', origin: 'post', source: 'post:other', kind: 'job', description: 'We hire.', locationTier: 1 });
    expect((await me.post(`/jobs/${post._id}/correct`, { field: 'company', value: 'x' }).expect(400)).body.code).toBe('IS_POST');
  });
});
