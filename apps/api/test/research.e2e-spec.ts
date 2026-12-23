/** Research (e2e): what the scans under it must do right. Real MongoDB (careeros_research_e2e). All listings are invented. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type Me } from './helpers';

const HOUR = 3600_000;

describe('Scans below the research (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let me: Me;
  const real = globalThis.fetch;
  let board: Array<{ id: number; title: string; at: number }> = [];
  const listing = (id: number, title: string, hoursAgo: number) => ({ id, title, at: Date.now() - hoursAgo * HOUR });

  beforeAll(async () => {
    t = await startApp('research');
    globalThis.fetch = (async (u: any, init: any) => {
      const url = new URL(String(u));
      if (url.hostname === '127.0.0.1') return real(u, init);
      if (url.hostname !== 'remotive.com') throw new TypeError('fetch failed');
      return Response.json({ jobs: board.map((j) => ({ id: j.id, url: `https://remotive.com/remote-jobs/${j.id}`, title: j.title, company_name: `Example Company ${j.id}`, candidate_required_location: 'Worldwide', description: `<p>We look for a person who plans the work of a small team and writes clear reports. Number ${j.id}.</p>`, publication_date: new Date(j.at).toISOString() })) });
    }) as typeof fetch;
  });
  beforeEach(async () => {
    me = await t.person(`scan${Math.random().toString(36).slice(2, 8)}`);
    await me.put('/job-sources/remotive', { enabled: true }).expect(200);
    await t.db.sources.updateOne({ userId: me.id, key: 'remotive' }, { $set: { minIntervalMinutes: 0 } });
  });
  afterAll(async () => { globalThis.fetch = real; await t?.stop(); });
  const scan = async (mode: string) => (await me.post(mode === 'full' ? '/job-search/run' : '/job-search/run-incremental', { sources: ['remotive'] }).expect(201)).body;

  it('fault 3: a listing that the source shows late is found, although a newer one was seen before', async () => {
    board = [listing(1, 'Office Manager', 1)];
    await scan('full');
    board = [listing(1, 'Office Manager', 1), listing(2, 'Warehouse Planner', 20)];
    const r = await scan('incremental');
    expect(r.totals.created).toBe(1);
    expect(await t.db.jobs.countDocuments({ userId: me.id, title: 'Warehouse Planner' })).toBe(1);
    // It is known now, so it is not new a second time.
    expect((await scan('incremental')).totals.created).toBe(0);
  });

  it('fault 5: a scan that stopped with the app is not "running" for ever', async () => {
    const at = new Date(Date.now() - 5 * HOUR);
    const old = await t.db.searches.create({ userId: me.id, status: 'running', startedAt: at, perSource: [{ source: 'remotive', created: 2 }] });
    const live = await t.db.searches.create({ userId: me.id, status: 'running', startedAt: at, aliveAt: new Date() });
    const items = (await me.get('/job-search/history').expect(200)).body.items;
    const of = (x: any) => items.find((i: any) => i._id === String(x._id));
    expect(of(old)).toMatchObject({ status: 'interrupted' });
    expect(of(old).finishedAt).toBeTruthy();
    expect(of(old).perSource).toHaveLength(1);
    expect(of(live).status).toBe('running');
  });
});
