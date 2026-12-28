/** Researches that run by themselves (e2e). Real MongoDB (careeros_research_schedule_e2e). The job sites and the model are FAKES, and all companies are invented. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { fakeModel, startApp, type Me } from './helpers';

const load = createRequire(import.meta.url);
const HOUR = 3600_000;

describe('Researches on a schedule (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let ai: Awaited<ReturnType<typeof fakeModel>>;
  let me: Me;
  let runner: any;
  let scheduler: any;
  let svc: any;
  const real = globalThis.fetch;
  let jobs: string[] = [];
  let down = false;
  let calls = 0;

  beforeAll(async () => {
    ai = await fakeModel();
    t = await startApp('research_schedule');
    const m = load('../dist/modules/automation/automation.js');
    runner = t.app.get(m.AutomationRunner);
    scheduler = t.app.get(m.AutomationScheduler);
    svc = t.app.get(load('../dist/modules/research/research.service.js').ResearchService);
    globalThis.fetch = (async (u: any, init: any) => {
      const url = new URL(String(u));
      if (url.hostname === '127.0.0.1') return real(u, init);
      if (url.hostname !== 'remotive.com') throw new TypeError('fetch failed');
      calls++;
      if (down) return new Response('no', { status: 404 });
      return Response.json({ jobs: jobs.map((id) => ({ id, url: `https://remotive.com/remote-jobs/${id}`, title: 'React Developer', company_name: `Example ${id}`, candidate_required_location: 'Worldwide', job_type: 'full_time', publication_date: new Date().toISOString().slice(0, 19), description: `<p>Requirements: 2+ years of experience with React.js for team ${id}. You build pages and talk to users every day.</p>` })) });
    }) as typeof fetch;
  });
  beforeEach(async () => {
    me = await t.person(`rs${Math.random().toString(36).slice(2, 8)}`);
    jobs = ['1', '2']; down = false; calls = 0; ai.or.reset();
    await me.put('/job-sources/remotive', { enabled: true }).expect(200);
    await me.put('/profile', { fullName: 'Example Seeker', preferences: { jobTitles: ['React Developer'] } }).expect(200);
    await me.post('/profile/items', { type: 'skill', name: 'React.js' });
  });
  afterAll(async () => { globalThis.fetch = real; ai?.stop(); await t?.stop(); });

  const until = async (id: string) => { for (let i = 0; i < 400; i++) { const r = (await me.get(`/research/${id}`).expect(200)).body; if (r.status !== 'running') return r; await new Promise((x) => setTimeout(x, 25)); } throw new Error('still running'); };
  const saved = async (name = 'React', on = true) => {
    const r = await until((await me.post('/research', { sentence: 'React developer', sources: ['remotive'] }).expect(202)).body.id);
    const { id } = (await me.post(`/research/${r.id}/save`, { name }).expect(201)).body;
    if (on) await me.patch(`/research/saved/${id}`, { scheduled: true }).expect(200);
    return id as string;
  };
  const rule = (task: string) => t.db.rules.findOne({ userId: me.id, task }).lean() as Promise<any>;
  const go = async (task: string, at: Date, attempt = 1) => runner.execute({ ruleId: String((await rule(task))._id), userId: me.id, trigger: 'schedule', scheduledFor: at.toISOString() }, attempt);
  /** The source may be asked again. */
  const rested = () => t.db.sources.updateMany({ userId: me.id }, { $set: { lastFetchAt: new Date(Date.now() - 30 * HOUR) } });
  const notices = async () => ((await me.get('/notifications?limit=100').expect(200)).body.items ?? []).filter((n: any) => n.link?.startsWith('/researcher/'));

  it('a new account has both times, 08:00 and 15:00, on the clock of the person; both can be changed or switched off', async () => {
    const r = (await me.get('/automation/research').expect(200)).body;
    expect(r).toMatchObject({ timeZone: 'Asia/Kolkata', automatic: false, scheduled: 0, full: { on: true, time: '08:00', last: null }, fresh: { on: true, time: '15:00', last: null } });
    const after = (await me.put('/automation/research', { full: { on: true, time: '07:20' }, fresh: { on: false, time: '15:00' } }).expect(200)).body;
    expect(after).toMatchObject({ full: { on: true, time: '07:20' }, fresh: { on: false, nextRunAt: null } });
    expect(await rule('research_full')).toMatchObject({ cron: '20 7 * * *', enabled: true });
    for (const bad of [{ full: { on: true, time: '25:00' } }, { full: { on: true, time: '08:00', cron: '* * * * *' } }, { other: 1 }]) await me.put('/automation/research', bad).expect(400);
    const other = await t.person(`rso${Date.now()}`);
    expect((await other.get('/automation/research').expect(200)).body.full.time).toBe('08:00');
  });

  it('nothing is set to run: no source is asked and the run says so', async () => {
    await saved('React', false);
    calls = 0;
    expect((await go('research_full', new Date())).result).toEqual({ skipped: 'No saved research is set to run every day' });
    expect(calls).toBe(0);
  });

  it('"only new" shows only what came since, tells you once, and a repeated try makes no second run', async () => {
    const id = await saved();
    await rested();
    jobs = ['1', '2', '3'];
    const at = new Date();
    const { result } = await go('research_new', at);
    expect(result).toMatchObject({ researches: 1, newOpenings: 1, failedSources: [] });
    const run: any = await t.db.researchRuns.findOne({ userId: me.id, trigger: 'automation' }).lean();
    expect(run).toMatchObject({ mode: 'new', status: 'completed' });
    expect(String(run.savedSearchId)).toBe(id);
    expect(run.results).toHaveLength(1);
    expect(await notices()).toMatchObject([{ title: 'React: 1 new opening', link: `/researcher/${run._id}` }]);
    await go('research_new', at, 2);
    expect(await t.db.researchRuns.countDocuments({ userId: me.id, trigger: 'automation' })).toBe(1);
    expect(await notices()).toHaveLength(1);
    // Nothing came since: no run result and no notice.
    await rested();
    expect((await go('research_new', new Date(+at + HOUR))).result).toMatchObject({ newOpenings: 0 });
    expect(await notices()).toHaveLength(1);
    expect((await me.get('/automation/research').expect(200)).body.fresh.last).toMatchObject({ status: 'succeeded', trigger: 'schedule' });
  });

  it('a source that a scan asked a moment ago is not asked again; its openings are compared and the report says so', async () => {
    await saved();
    await rested();
    jobs = ['1', '2', '3'];
    await me.post('/job-search/run', { sources: ['remotive'] }).expect(201);
    expect(await t.db.jobs.countDocuments({ userId: me.id })).toBe(3);
    calls = 0;
    await go('research_new', new Date());
    expect(calls).toBe(0);
    const run: any = await t.db.researchRuns.findOne({ userId: me.id, trigger: 'automation' }).lean();
    expect(run.sources[0]).toMatchObject({ state: 'skipped', note: expect.stringContaining('asked a short time ago') });
    expect(run.results).toHaveLength(1);
    expect(run.report.limits.join(' ')).toContain('asked a short time ago');
  });

  it('a source that is down: the run fails with the reason, nothing found before is lost, and the next try asks again', async () => {
    await saved();
    await rested();
    down = true;
    const at = new Date();
    await expect(go('research_full', at)).rejects.toThrow(/No job source answered for React/);
    expect(await t.db.jobs.countDocuments({ userId: me.id })).toBe(2);
    expect((await me.get('/automation/research').expect(200)).body.full.last).toMatchObject({ status: 'failed', error: expect.stringContaining('No job source answered') });
    down = false;
    await rested();
    expect((await go('research_full', at, 2)).result).toMatchObject({ researches: 1 });
    expect(await t.db.researchRuns.countDocuments({ userId: me.id, trigger: 'automation' })).toBe(1);
  });

  it('a run that was missed while the computer was off is shown as missed, never as done', async () => {
    await saved();
    // Also the rules of the people in the other tests: before 15:00 their next run would be due within these 23 hours.
    await t.db.rules.updateMany({ $or: [{ userId: { $ne: me.id } }, { task: { $ne: 'research_full' } }] }, { $set: { enabled: false } });
    await t.db.rules.updateOne({ userId: me.id, task: 'research_full' }, { $set: { lastScheduledFor: new Date(Date.now() - 5 * 24 * HOUR), createdAt: new Date(Date.now() - 9 * 24 * HOUR) } });
    const prev = load('../dist/common/cron.js').previousOccurrence('0 8 * * *', 'Asia/Kolkata', new Date());
    // 23 hours later: too old to catch up.
    await scheduler.catchUp(new Date(+prev + 23 * HOUR));
    expect((await me.get('/automation/research').expect(200)).body.full.last).toMatchObject({ status: 'missed', trigger: 'catch_up' });
  });

  it('at most three run each day, and nobody can switch on the research of another person', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push(String((await t.db.savedSearches.create({ userId: me.id, name: `S${i}`, params: {}, research: { sentence: 'x', input: {}, plan: {}, sources: [], mode: 'all' } }))._id));
    for (const id of ids.slice(0, 3)) await me.patch(`/research/saved/${id}`, { scheduled: true }).expect(200);
    expect((await me.patch(`/research/saved/${ids[3]}`, { scheduled: true }).expect(400)).body.message).toContain('At most 3');
    const other = await t.person(`rsp${Date.now()}`);
    await other.patch(`/research/saved/${ids[0]}`, { scheduled: false }).expect(404);
    expect(await t.db.savedSearches.countDocuments({ userId: me.id, 'research.scheduled': true })).toBe(3);
  });

  it('AI work that waited goes on when its time has come, once, and is given up after three days', async () => {
    await saved('React', false);
    const run: any = await t.db.researchRuns.findOne({ userId: me.id }).lean();
    const wait = (at: Date, more = {}) => t.db.researchRuns.updateOne({ _id: run._id }, { $set: { 'ai.waiting': { left: 2, at, why: 'The free AI requests of today are used up.', tries: 1 }, ...more } });
    await t.db.researchRuns.updateMany({ _id: { $ne: run._id } }, { $set: { 'ai.waiting': null } });
    await wait(new Date(Date.now() + HOUR));
    expect(await svc.resumeAi()).toBe(0);
    await wait(new Date(Date.now() - 1000));
    const n = await Promise.all([svc.resumeAi(), svc.resumeAi()]);
    expect(n[0] + n[1]).toBe(1);
    await wait(new Date(Date.now() - 1000), { startedAt: new Date(Date.now() - 4 * 24 * HOUR) });
    expect(await svc.resumeAi()).toBe(0);
    expect((await t.db.researchRuns.findOne({ _id: run._id }).lean()).ai).toMatchObject({ waiting: null, note: expect.stringContaining('given up after three days') });
  });

  it('people who were here before get both times once; a deleted one stays deleted', async () => {
    await t.db.rules.deleteMany({ userId: me.id, task: /^research_/ });
    await t.db.settings.updateOne({ userId: me.id }, { $set: { scheduleVersion: 5 } });
    await scheduler.migrateV2Rules();
    expect(await t.db.rules.countDocuments({ userId: me.id, task: /^research_/ })).toBe(2);
    await t.db.rules.deleteOne({ userId: me.id, task: 'research_new' });
    await scheduler.migrateV2Rules();
    expect(await t.db.rules.countDocuments({ userId: me.id, task: /^research_/ })).toBe(1);
  });
});
