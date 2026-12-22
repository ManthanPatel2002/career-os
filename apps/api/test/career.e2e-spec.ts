/**
 * CareerOS v3 (e2e): one view over the whole career. Time zones, the daily list, dashboard areas, charts, monthly report, scheduled checks.
 * Real MongoDB (database careeros_career_e2e). No AI provider. All records are FIXTURES.
 */
import { dayIn, monthBefore, shiftDay, zonedTime } from '@careeros/shared';
import type { INestApplication } from '@nestjs/common';
import mongoose, { Types } from 'mongoose';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import request from 'supertest';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_career_e2e');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-career`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');
const { AutomationScheduler, nextOccurrence } = load('../dist/modules/automation/automation.js');

const TZ = 'America/New_York';
const DAY = 86400_000;

describe('one view over a career (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let userId = '';
  let db: any;
  let token = '';
  const send = (m: 'post' | 'patch' | 'put' | 'delete', url: string, body: object = {}) => agent[m](`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const get = (url: string) => agent.get(`/api/v1${url}`);
  const asToken = (url: string) => request(app.getHttpServer()).get(`/api/v1${url}`).set('authorization', `Bearer ${token}`);
  const today = () => dayIn(TZ);
  const rule = async (task: string) => (await get('/automation/rules').expect(200)).body.find((r: any) => r.task === task);

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    app = await createApp();
    await app.init();
    db = app.get(DbService);
    agent = request.agent(app.getHttpServer());
    csrf = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Teacher', email: 'career@example.com', password: 'Correct-Horse-9-Battery', timeZone: TZ }).expect(201)).body.csrfToken;
    userId = String((await db.users.findOne({ email: 'career@example.com' }).lean())._id);
    token = (await send('post', '/mcp-tokens', { name: 'FIXTURE reader', scopes: ['read'], expiresInDays: 7 }).expect(201)).body.token;
  });
  afterAll(async () => {
    await app?.close();
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true });
  });

  describe('time zone', () => {
    it('starts with the zone of the browser, for the person and for every schedule', async () => {
      expect((await get('/auth/me').expect(200)).body.timeZone).toBe(TZ);
      const rules = (await get('/automation/rules').expect(200)).body;
      expect(new Set(rules.map((r: any) => r.timezone))).toEqual(new Set([TZ]));
    });

    it('a zone the server does not know does not stop someone from signing up', async () => {
      const other = request.agent(app.getHttpServer());
      await other.post('/api/v1/auth/register').send({ name: 'Mars', email: 'mars-career@example.com', password: 'Another-Strong-Pass-7', timeZone: 'Mars/Olympus' }).expect(201);
      expect((await other.get('/api/v1/auth/me').expect(200)).body.timeZone).toBe('Asia/Kolkata');
    });

    it('moving it keeps the clock time of schedules, and leaves a rule with a zone of its own alone', async () => {
      const own = (await send('post', '/automation/rules', { name: 'FIXTURE Tokyo', task: 'expiry_check', cron: '0 7 * * *', timezone: 'Asia/Tokyo' }).expect(201)).body;
      await send('put', '/automation/time-zone', { timeZone: 'Nowhere/Land' }).expect(400);
      const r = (await send('put', '/automation/time-zone', { timeZone: 'Europe/Berlin' }).expect(200)).body;
      expect(r).toMatchObject({ timeZone: 'Europe/Berlin' });
      expect(r.rulesMoved).toBeGreaterThan(5);
      const scan = await rule('full_scan');
      expect(scan.timezone).toBe('Europe/Berlin');
      expect(new Date(scan.nextRunAt).toLocaleTimeString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })).toBe('08:00');
      expect((await get('/automation/rules').expect(200)).body.find((x: any) => x._id === own._id).timezone).toBe('Asia/Tokyo');
      await send('delete', `/automation/rules/${own._id}`).expect(200);
      await send('put', '/automation/time-zone', { timeZone: TZ }).expect(200);
      const z = (await get('/automation/time-zone').expect(200)).body;
      expect(z.timeZone).toBe(TZ);
      expect(z.choices).toContain('Asia/Kolkata');
    });

    it('a follow-up on a plain date is due at nine in the morning there', async () => {
      const a = (await send('post', '/applications', { title: 'FIXTURE Dated', company: 'FIXTURE Dates Ltd' }).expect(201)).body;
      const saved = (await send('patch', `/applications/${a._id}`, { followUpAt: '2027-07-01' }).expect(200)).body;
      expect(saved.followUpAt).toBe('2027-07-01T13:00:00.000Z');
      await send('delete', `/applications/${a._id}`).expect(200);
    });
  });

  describe('daily list', () => {
    let project = '';
    it('starts empty', async () => {
      expect((await get('/dashboard/briefing').expect(200)).body).toMatchObject({ date: today(), timeZone: TZ, items: [], total: 0 });
    });

    it('gathers what is due from every part, most pressing first, each with a working link', async () => {
      const app1 = (await send('post', '/applications', { title: 'FIXTURE Head of Year', company: 'FIXTURE School', status: 'shortlisted' }).expect(201)).body;
      await db.applications.updateOne({ _id: app1._id }, { $set: { status: 'applied', appliedAt: new Date(Date.now() - 20 * DAY), followUpAt: new Date(Date.now() - 3 * DAY) } });
      await send('post', '/contacts', { name: 'FIXTURE Principal', company: 'FIXTURE School', nextFollowUpAt: shiftDay(today(), 1) }).expect(201);
      // At noon there, so the test does not depend on the hour it runs at.
      const noon = zonedTime(today(), '12:00', TZ);
      const held = await db.interviews.create({ userId, company: 'FIXTURE College', type: 'hr', scheduledAt: new Date(+noon - 4 * DAY), outcome: 'pending' });
      const next = await db.interviews.create({ userId, company: 'FIXTURE Academy', type: 'technical', scheduledAt: noon, outcome: 'pending' });
      await db.interviews.create({ userId, company: 'FIXTURE Later', type: 'hr', scheduledAt: new Date(+noon + 20 * DAY), outcome: 'pending' });
      await db.approvals.create({ userId, tier: 'external', action: 'send_email', summary: 'FIXTURE send one email', status: 'pending', expiresAt: new Date(Date.now() + 3600_000), payload: {}, payloadHash: 'x', requestedBy: 'user' });
      const goal = (await send('post', '/growth/goals', { title: 'FIXTURE Lead a department', tasks: [{ text: 'FIXTURE Ask for a mentor', dueAt: today() }, { text: 'FIXTURE Someday' }] }).expect(201)).body;
      await send('post', '/journal/meetings', { title: 'FIXTURE One to one', date: today(), actions: [{ text: 'FIXTURE Send the plan', owner: null, dueAt: today() }, { text: 'FIXTURE no date' }] }).expect(201);
      project = (await send('post', '/freelance/projects', { title: 'FIXTURE Tutoring site', currency: 'USD', status: 'active', milestones: [{ title: 'FIXTURE Draft', dueDate: shiftDay(today(), 3) }, { title: 'FIXTURE Far', dueDate: shiftDay(today(), 40) }] }).expect(201)).body._id;
      const inv = (await send('post', '/freelance/invoices', { projectId: project, issueDate: shiftDay(today(), -20), dueDate: shiftDay(today(), -2), lines: [{ label: 'x', qty: 1, unitPrice: 100 }] }).expect(201)).body;
      await send('post', `/freelance/invoices/${inv._id}/sent`, { on: shiftDay(today(), -20), confirmSentByUser: true }).expect(201);

      const b = (await get('/dashboard/briefing').expect(200)).body;
      const line = (x: any) => `${x.when}: ${x.title}`;
      expect(b.items.map(line)).toEqual([
        'now: Technical interview with FIXTURE Academy',
        `overdue: Invoice ${inv.number} is overdue`,
        'overdue: Follow up: FIXTURE Head of Year',
        'today: FIXTURE Send the plan',
        'today: FIXTURE Ask for a mentor',
        'tomorrow: Contact FIXTURE Principal',
        'open: Waiting for your approval: FIXTURE send one email',
        'open: How did your interview with FIXTURE College go?',
        'soon: Milestone: FIXTURE Draft',
      ]);
      expect(b.items[0]).toMatchObject({ detail: '12:00', link: `/interviews/${next._id}` });
      expect(b.items.find((x: any) => x.kind === 'outcome').link).toBe(`/interviews/${held._id}`);
      expect(b.items.find((x: any) => x.kind === 'goal').link).toBe(`/goals?open=${goal._id}`);
    });

    it('leaves the journal and client work out for a token, and is empty for someone else', async () => {
      const t = (await asToken('/dashboard/briefing').expect(200)).body;
      expect(t.items).toHaveLength(6);
      expect(JSON.stringify(t)).not.toMatch(/Send the plan|Invoice|Milestone/);
      const other = request.agent(app.getHttpServer());
      await other.post('/api/v1/auth/register').send({ name: 'Other', email: 'other-career@example.com', password: 'Another-Strong-Pass-7' }).expect(201);
      expect((await other.get('/api/v1/dashboard/briefing').expect(200)).body.items).toEqual([]);
      expect((await other.get('/api/v1/analytics/freelance').expect(200)).body).toMatchObject({ leads: 0, totals: [] });
    });

    it('the assistant answers "where should I start today" from the same list, without the private parts', async () => {
      const r = (await send('post', '/agents/chat', { message: 'Where should I focus today?' }).expect(201)).body;
      expect(JSON.stringify(r)).toMatch(/Technical interview with FIXTURE Academy/);
      expect(JSON.stringify(r)).not.toMatch(/FIXTURE Send the plan|is overdue"/);
    });
  });

  describe('numbers and charts', () => {
    it('counts strong matches among open listings only, and keeps the older fields', async () => {
      const job = async (title: string, over: object, score: number) => {
        const j = (await send('post', '/jobs/import', { title, company: 'FIXTURE Jobs Ltd', location: 'Remote', description: 'FIXTURE text about teaching and planning lessons.' }).expect(201)).body;
        const id = String(j.job?._id ?? j._id ?? j.id);
        await db.jobs.updateOne({ _id: id }, { $set: over });
        await db.matches.updateOne({ userId: new Types.ObjectId(userId), jobId: new Types.ObjectId(id) }, { $set: { score } }, { upsert: true });
        return id;
      };
      const open = await job('FIXTURE Math Teacher', { locationTier: 4 }, 88);
      await job('FIXTURE Closed Teacher', { status: 'closed' }, 91);
      await job('FIXTURE Hidden Teacher', { hidden: true }, 90);
      await job('FIXTURE Other Clerk', {}, 20);
      const d = (await get('/dashboard').expect(200)).body;
      expect(d.startingPreferences).toBe(true);
      expect(d.highMatches).toBe(1);
      expect(d.areas).toMatchObject({ contacts: { total: 1, recruiters: expect.any(Number) }, freelance: { projects: 1, overdueInvoices: 1 }, goals: { active: 1, onTrack: 1, notMeasured: 0 }, resume: { state: 'none' } });
      expect(d.year).toMatchObject({ applied: 1, waiting: 1, response: { k: 0, n: 1, pct: null } });
      for (const k of ['jobsTotal', 'jobsNew24h', 'freelance', 'applicationsByStatus', 'followUps', 'interviews', 'recruitersDue', 'topMatches', 'profileCompleteness']) expect(d).toHaveProperty(k);
      await db.applications.updateOne({ userId, title: 'FIXTURE Head of Year' }, { $set: { jobId: open } });
      await send('put', '/profile', { preferences: { jobTitles: ['Math Teacher', 'Librarian'] } }).expect(200);
      expect((await get('/dashboard').expect(200)).body.startingPreferences).toBe(false);
    });

    it('applications: empty weeks stay visible, places are named, gaps in the data are told', async () => {
      const o = (await get('/analytics?days=30').expect(200)).body;
      expect(o.applicationsPerWeek.length).toBeGreaterThanOrEqual(5);
      expect(o.applicationsPerWeek.reduce((n: number, w: any) => n + w.value, 0)).toBe(1);
      expect(o.applicationsPerWeek.filter((w: any) => w.value === 0).length).toBeGreaterThanOrEqual(4);
      expect(o.byLocation.groups).toMatchObject([{ name: expect.stringMatching(/^Remote/), applied: 1 }]);
      expect(o.jobsFound).toMatchObject({ unit: 'day' });
      expect(o.jobsFound.points).toHaveLength(30);
      expect(o.jobsFound.points.at(-1)).toMatchObject({ key: today(), value: 4 });
      expect((await get('/analytics?days=90').expect(200)).body.jobsFound.unit).toBe('week');
      expect(o.quality).toContainEqual({ n: 1, text: 'without a named resume' });
      expect(o.byRole).toEqual({ minScore: 75, roles: [{ role: 'Math Teacher', open: 1, strong: 1 }, { role: 'Librarian', open: 0, strong: 0 }] });
    });

    it('growth: skills by month, learning by week, goals, interviews and practice', async () => {
      for (const title of ['FIXTURE Planning', 'FIXTURE Coaching']) await send('post', '/profile/items', { type: 'skill', title }).expect(201);
      await send('post', '/profile/items', { type: 'skill', title: 'FIXTURE Unchecked', verification: 'extracted' }).expect(201);
      const course = (await send('post', '/growth/learning', { title: 'FIXTURE Course', type: 'course' }).expect(201)).body;
      await send('post', `/growth/learning/${course._id}/sessions`, { minutes: 40 }).expect(201);
      await db.preps.create({ userId, mode: 'mock', title: 'FIXTURE Round', finishedAt: new Date(), questions: [{ question: 'a' }, { question: 'b' }], answers: [{ questionIndex: 0, answer: 'x', score: 4 }, { questionIndex: 0, answer: 'y', score: 8 }, { questionIndex: 1, answer: 'z', score: 6 }] });
      const g = (await get('/analytics/growth?days=90').expect(200)).body;
      expect(g.skills).toMatchObject({ total: 2, added: 2, undated: 0 });
      expect(g.skills.points.at(-1).value).toBe(2);
      expect(g.learning).toMatchObject({ minutes: 40, sessions: 1 });
      expect(g.learning.weeks.at(-1).value).toBe(40);
      expect(g.goals).toMatchObject([{ title: 'FIXTURE Lead a department', pct: 0, state: 'on_track' }]);
      expect(g.interviews).toMatchObject({ total: 3, passed: 0, waiting: expect.any(Number) });
      expect(g.practice).toMatchObject([{ answered: 2, score: 7 }]); // the last answer to each question
    });

    it('freelance: stages in order, answers to proposals and hours per week; not for tokens', async () => {
      const lead = (await send('post', '/freelance', { title: 'FIXTURE Lead', client: 'FIXTURE Client' }).expect(201)).body._id;
      await db.freelance.updateOne({ _id: lead }, { $set: { status: 'discussion', sentAt: new Date(Date.now() - 5 * DAY) } });
      await send('post', `/freelance/projects/${(await get('/freelance/business').expect(200)).body.projects[0]._id}/log`, { kind: 'time', date: today(), hours: 2.5 }).expect(201);
      const f = (await get('/analytics/freelance?days=30').expect(200)).body;
      expect(f.stages.map((s: any) => s.label)).toEqual(['New', 'Writing proposal', 'Proposal sent', 'Talking', 'Won', 'Lost']);
      expect(f.stages.find((s: any) => s.label === 'Talking').value).toBe(1);
      expect(f.proposals).toMatchObject({ sent: 1, answered: { k: 1, n: 1, pct: null } });
      expect(f.hours.total).toBe(2.5);
      expect(f.totals).toMatchObject([{ currency: 'USD', invoiced: 100, overdue: 100 }]);
      await asToken('/analytics/freelance').expect(403);
      await asToken('/analytics/growth').expect(403);
    });
  });

  describe('monthly report and checks', () => {
    const month = () => monthBefore(today());
    const inMonth = (d: number, h = '10:00') => zonedTime(shiftDay(month().from, d), h, TZ);
    it('covers the last complete month where the person lives, compared with the month before', async () => {
      const before = monthBefore(month().from);
      const make = (title: string, appliedAt: Date, status = 'applied') => db.applications.create({ userId, title, company: `FIXTURE ${title}`, status, appliedAt, dedupeKey: title });
      await make('m1', inMonth(0, '00:30')); // the first half hour of the month, still the month before in UTC-ahead zones
      await make('m2', inMonth(9), 'rejected');
      await make('m3', new Date(+zonedTime(month().until, '00:00', TZ) - 60_000));
      await make('old', zonedTime(shiftDay(before.from, 4), '10:00', TZ));
      await make('next', new Date(+zonedTime(month().until, '00:00', TZ)));
      await db.journal.create({ userId, date: shiftDay(month().from, 3), kind: 'accomplishment', text: 'FIXTURE private entry' });
      const r = (await get('/reports/preview?type=monthly').expect(200)).body;
      const old = before.label.split(' ')[0];
      expect(r).toMatchObject({ type: 'monthly', label: month().label, applied: 3, activity: { applied: 3, private: { journalEntries: 1 } }, compare: { applied: `2 more than in ${old}`, goalsAchieved: `the same as in ${old}` }, funnel: { applied: 3, rejected: 1 } });
      const t = (await asToken('/reports/preview?type=monthly').expect(200)).body;
      expect(t.activity).toMatchObject({ applied: 3 });
      expect(t.activity).not.toHaveProperty('private');
    });

    it('is saved once per month and told once, however often it runs', async () => {
      const r = await rule('monthly_report');
      expect(new Date(r.nextRunAt).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric' })).toBe('1');
      await send('post', `/automation/rules/${r._id}/run`).expect(201);
      await db.applications.updateOne({ userId, title: 'm1' }, { $set: { deletedAt: new Date() } });
      await send('post', `/automation/rules/${r._id}/run`).expect(201);
      const saved = (await get('/reports').expect(200)).body.filter((x: any) => x.type === 'monthly');
      expect(saved).toMatchObject([{ data: { label: month().label, applied: 2 } }]);
      expect(await db.notifications.countDocuments({ userId, title: `Your report for ${month().label} is ready` })).toBe(1);
      expect(JSON.stringify((await asToken('/reports').expect(200)).body)).not.toMatch(/journalEntries|"money"/);
      const run = (await get('/automation/runs').expect(200)).body.items[0];
      expect(run).toMatchObject({ ruleName: 'Monthly career report', status: 'succeeded', attempts: 1, trigger: 'manual', result: { month: month().label, applied: 2 } });
      for (const k of ['_id', 'scheduledFor', 'startedAt', 'finishedAt', 'nextRunAt']) expect(run[k]).toBeTruthy();
    });

    it('the resume and portfolio check speaks up once while nothing changes', async () => {
      const r = await rule('portfolio_review');
      const go = async () => (await send('post', `/automation/rules/${r._id}/run`).expect(201)).body.result;
      expect(await go()).toMatchObject({ points: expect.any(Number), told: true, resume: 'none' });
      expect(await go()).toMatchObject({ told: false });
      expect(await db.notifications.countDocuments({ userId, dedupeKey: /^presence:/ })).toBe(1);
      // A rule that was switched off has no next run.
      await send('patch', `/automation/rules/${r._id}`, { enabled: false }).expect(200);
      expect((await get('/automation/runs').expect(200)).body.items[0].nextRunAt).toBeNull();
    });

    it('people who were here before get both rules once; a deleted rule stays deleted', async () => {
      const s = app.get(AutomationScheduler);
      const monthly = () => db.rules.countDocuments({ userId, task: { $in: ['monthly_report', 'portfolio_review'] } });
      await db.rules.deleteMany({ userId, task: { $in: ['monthly_report', 'portfolio_review'] } });
      await db.settings.updateOne({ userId }, { $set: { scheduleVersion: 4 } });
      await s.migrateV2Rules();
      expect(await monthly()).toBe(2);
      await db.rules.deleteOne({ userId, task: 'portfolio_review' });
      await s.migrateV2Rules();
      expect(await monthly()).toBe(1);
      expect((await rule('monthly_report')).timezone).toBe(TZ);
      expect(nextOccurrence('not a cron', TZ)).toBeNull();
    });
  });
});
