/** The computer was off, the database is away, the server starts again. These tests run alone, because they switch parts of the copy off. */
import { ObjectId, about, control, expect, test, until } from '../fixtures/qa.mjs';
import { opening } from '../fixtures/furnish.mjs';
import { researchInPage, sites } from '../fixtures/steps.mjs';

const runsOf = (db, rule) => db.collection('automation_runs').find({ ruleId: new ObjectId(rule) }).sort({ createdAt: 1 }).toArray();
const HOUR = 3600_000;

test('Workflow 12: a planned task whose time passed while the computer was off is made up once, an old one is listed as missed', { tag: ['@scheduler', '@sev-high', '@db', '@con-redis', '@con-worker'] }, async ({ app: page, me, db }) => {
  const daily = (await me.ok('POST', '/automation/rules', { name: 'qa daily report', cron: '0 * * * *', task: 'daily_report' }));
  const yearly = (await me.ok('POST', '/automation/rules', { name: 'qa old report', cron: '0 0 1 1 *', task: 'daily_report' }));
  const [d, y] = [daily._id, yearly._id].map(String);
  await control('server-off');
  try {
    // While everything is off, the last run is moved into the past, as if the computer had been off for that long.
    expect((await db.collection('automation_rules').updateOne({ _id: new ObjectId(d) }, { $set: { lastScheduledFor: new Date(Date.now() - 5 * HOUR), createdAt: new Date(Date.now() - 48 * HOUR) } })).matchedCount, 'The time of the task was moved').toBe(1);
    expect((await db.collection('automation_rules').updateOne({ _id: new ObjectId(y) }, { $set: { createdAt: new Date(Date.now() - 800 * 24 * HOUR) }, $unset: { lastScheduledFor: '', lastRunAt: '' } })).matchedCount, 'The time of the task was moved').toBe(1);
  } finally { await control('server-on'); }
  const done = await until('The task that was missed a short time ago', async () => (await runsOf(db, d)).find((r) => r.trigger === 'catch_up' && r.status !== 'running'), { ms: 60_000 });
  expect(done.status, 'The task was made up').toBe('succeeded');
  const old = await until('The old task', async () => (await runsOf(db, y))[0], { ms: 30_000 });
  expect(old.status, 'What is too old is listed as missed, not started late').toBe('missed');
  await control('restart');
  await new Promise((r) => setTimeout(r, 3000));
  expect((await runsOf(db, d)).filter((r) => r.trigger === 'catch_up').length, 'Another start does not do it again').toBe(1);
  await page.goto('/automation');
  await expect(page.getByText(/missed/i).first(), 'The page says what was missed').toBeVisible();
});

test('a restart in the middle of a research keeps what was found, and the research does not hang', { tag: ['@researcher', '@scheduler', '@sev-high', '@db', '@con-worker'] }, async ({ app: page, me, world }) => {
  await sites(me, world, { remotive: { jobs: [opening('1')] }, himalayas: { hold: true, jobs: [opening('2')] } });
  const id = await researchInPage(page, 'React developer jobs', null);
  await expect(page.getByRole('heading', { name: 'React Developer' }).first()).toBeVisible();
  page.watcher.allow(/.*/); // The open page loses its connection now, as it does on a real restart.
  await control('restart');
  await world.set({ sites: { himalayas: { hold: false } } });
  const end = await until('The end of the research', async () => { const r = await me.ok('GET', `/research/${id}`); return r.status !== 'running' ? r : null; }, { ms: 140_000 }); // The app waits 90 seconds for a sign of life.
  expect(end.status, 'It has a clear end').toBeTruthy();
  await page.goto(`/researcher/${id}`);
  await expect(page.locator('article').first(), 'What was found before the restart is still there').toBeVisible();
});

test('the login survives a restart of the server', { tag: ['@auth', '@sev-high', '@con-database'] }, async ({ me }) => {
  await control('restart');
  expect((await me.get('/auth/me')).status).toBe(200);
});

test('the database is away: the app says so in plain words, shows nothing from inside, and works again afterwards', { tag: ['@dashboard', '@sev-high', '@con-database'] }, async ({ app: page, me }) => {
  about({ before: 'The database of the private copy is paused.' });
  await me.ok('POST', '/contacts', { name: 'qa_mentor_001', category: 'mentor' });
  page.watcher.allow(/.*/);
  await control('database-off');
  try {
    const from = Date.now();
    const a = await me.get('/contacts').catch((e) => ({ status: 0, bytes: Buffer.from(e.message) }));
    expect(a.status, 'The server gives a clear answer instead of hanging').toBeGreaterThanOrEqual(500);
    expect(Date.now() - from, 'It answers within 45 seconds').toBeLessThan(45_000);
    expect(a.bytes.toString(), 'No address, no file and no program text from inside').not.toMatch(/mongodb:\/\/|27919|\/home\/|node_modules|at \w+ \(|MongoServer/);
    const health = await me.get('/health').catch(() => ({ status: 0 }));
    expect(health.status, 'The health page does not say "fine"').not.toBe(200);
  } finally { await control('database-on'); }
  await until('The server', async () => (await me.get('/contacts').catch(() => ({}))).status === 200, { ms: 60_000 });
  await page.goto('/contacts');
  await expect(page.getByText('qa_mentor_001').first(), 'Nothing is lost').toBeVisible();
});

test('the queue is away: work by hand goes on, and planned work starts again when it is back', { tag: ['@scheduler', '@sev-medium', '@con-redis'] }, async ({ me }) => {
  await control('queue-off');
  try { expect((await me.post('/contacts', { name: 'qa_mentor_001', category: 'mentor' })).status, 'Saving works without the queue').toBe(201); } finally { await control('queue-on'); }
  const rule = await me.ok('POST', '/automation/rules', { name: 'qa rule', cron: '0 3 1 1 *', task: 'daily_report' });
  await until('A task by hand', async () => (await me.post(`/automation/rules/${rule._id}/run`)).status < 400, { ms: 40_000, every: 1500 });
});
