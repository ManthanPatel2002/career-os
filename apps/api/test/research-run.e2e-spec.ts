/** A research from the sentence to the report (e2e). Real MongoDB (careeros_research_run_e2e). All sites, companies and listings are invented fakes. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type Me } from './helpers';

const HOUR = 3600_000;
const LONG = 'We are a small team and look for a person who likes the work. You work with React and Node.js every day, build APIs and talk to users. Requirements: 3+ years of experience with React, Node.js and MongoDB. We offer flexible hours, a yearly budget for learning and a calm way of working together with colleagues in other places. '.repeat(2);

interface Fake { id: string; title: string; company?: string; place?: string; hours?: number | null; text?: string }

describe('AI Job Researcher (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let me: Me;
  const real = globalThis.fetch;
  /** What each fake site answers: listings, an HTTP status, or a wait. */
  let sites: Record<string, Fake[] | number | Promise<unknown>> = {};
  let asked: string[] = [];
  let found: string[] = [];
  let pages: Record<string, string> = {};
  const at = (h: number | null | undefined) => (h === null ? undefined : new Date(Date.now() - (h ?? 2) * HOUR).toISOString());

  beforeAll(async () => {
    t = await startApp('research_run');
    globalThis.fetch = (async (u: any, init: any) => {
      const url = new URL(String(u));
      if (url.hostname === '127.0.0.1') return real(u, init);
      const key = { 'remotive.com': 'remotive', 'himalayas.app': 'himalayas', 'hn.algolia.com': 'hackernews', 'jobicy.com': 'jobicy', 'api.search.brave.com': 'brave' }[url.hostname];
      if (url.hostname === '93.184.216.34') { asked.push(url.href); return pages[url.pathname] !== undefined ? new Response(pages[url.pathname], { headers: { 'content-type': 'text/html' } }) : new Response('', { status: 404 }); }
      if (!key) throw new TypeError('fetch failed');
      asked.push(url.href);
      if (key === 'brave') { expect(init.headers['X-Subscription-Token'] ?? init.headers['x-subscription-token']).toBe('fixture-brave-key'); return Response.json({ web: { results: found.map((u) => ({ url: u, title: 'SECRET RESULT TITLE', description: 'SECRET SNIPPET' })) } }); }
      const x = sites[key] ?? [];
      if (typeof x === 'number') return new Response('', { status: x });
      if (x instanceof Promise) await Promise.race([x, new Promise((_r, no) => init?.signal?.addEventListener('abort', () => no(new DOMException('Aborted', 'AbortError'))))]);
      const list: Fake[] = Array.isArray(x) ? x : [];
      if (key === 'remotive') return Response.json({ jobs: list.map((j) => ({ id: j.id, url: `https://remotive.com/remote-jobs/${j.id}`, title: j.title, company_name: j.company ?? `Example ${j.id}`, candidate_required_location: j.place ?? 'India', description: `<p>${j.text ?? LONG}</p>`, publication_date: at(j.hours) })) });
      if (key === 'himalayas') return Response.json({ jobs: url.searchParams.get('page') === '1' ? list.map((j) => ({ guid: `https://himalayas.app/jobs/${j.id}`, applicationLink: `https://himalayas.app/jobs/${j.id}`, title: j.title, companyName: j.company ?? `Example ${j.id}`, locationRestrictions: [j.place ?? 'India'], description: j.text ?? LONG, pubDate: at(j.hours) })) : [] });
      if (key === 'jobicy') return Response.json({ jobs: list.map((j) => ({ id: j.id, url: `https://jobicy.com/jobs/${j.id}`, jobTitle: j.title, companyName: j.company ?? `Example ${j.id}`, jobGeo: j.place ?? 'India', jobDescription: j.text ?? LONG, pubDate: at(j.hours) })) });
      if (url.pathname.endsWith('search_by_date')) return Response.json({ hits: url.searchParams.get('query')?.includes('Freelancer') ? [] : [{ objectID: '100', title: 'Ask HN: Who is hiring?' }] });
      return Response.json({ nbPages: 1, hits: list.map((j) => ({ objectID: j.id, parent_id: 100, comment_text: j.text, author: 'example_founder', created_at: at(j.hours) })) });
    }) as typeof fetch;
  });
  beforeEach(async () => {
    me = await t.person(`res${Math.random().toString(36).slice(2, 8)}`);
    sites = {};
    asked = [];
    for (const k of ['remotive', 'himalayas', 'hackernews']) await me.put(`/job-sources/${k}`, { enabled: true }).expect(200);
  });
  afterAll(async () => { globalThis.fetch = real; await t?.stop(); });

  const start = async (body: object, code = 202) => (await me.post('/research', body).expect(code)).body;
  const get = async (id: string) => (await me.get(`/research/${id}`).expect(200)).body;
  const results = async (id: string, q = '') => (await me.get(`/research/${id}/results?limit=50${q}`).expect(200)).body;
  const until = async (id: string, f: (r: any) => boolean = (r) => r.status !== 'running') => { for (let i = 0; i < 200; i++) { const r = await get(id); if (f(r)) return r; await new Promise((x) => setTimeout(x, 50)); } throw new Error('It never came so far'); };
  const run = async (body: object) => until((await start(body)).id);

  it('the plan is shown before anything is searched, with the words nobody understood', async () => {
    const r = (await me.post('/research/plan', { sentence: 'React developer jobs in Ahmedabad with visa sponsorship' }).expect(200)).body;
    expect(r.lines).toEqual(expect.arrayContaining([{ key: 'titles', label: 'Roles', value: 'React Developer' }, { key: 'places', label: 'Places', value: 'Ahmedabad' }]));
    expect(r.unread).toEqual(['visa', 'sponsorship']);
    expect(asked).toEqual([]);
    // What you set by hand counts more than the sentence.
    expect((await me.post('/research/plan', { sentence: 'React developer jobs in Ahmedabad', edits: { places: ['Pune'] } }).expect(200)).body.plan.places).toEqual(['Pune']);
  });

  it('from the sentence to the report: real addresses, three times apart, and every result says why', async () => {
    sites = {
      remotive: [{ id: '1', title: 'React Developer', hours: 5 }, { id: '2', title: 'React Developer', place: 'Germany', hours: 4 }, { id: '3', title: 'Accountant', hours: 3 }],
      himalayas: [{ id: '4', title: 'Senior React Engineer', hours: null }],
      hackernews: [{ id: '5', text: 'Fogwich Labs | React Developer | Remote (India) | Full-time<p>We are hiring a React Developer. Apply at https://fogwich.example.com/jobs. 3+ years of experience with React and Node.js.', hours: 6 }],
    };
    const r = await run({ sentence: 'remote React developer in India' });
    expect(r).toMatchObject({ status: 'completed', counts: { sources: { all: 3, done: 3, failed: 0 } } });
    expect(r.steps.map((s: any) => s.state).filter((s: string) => !['done', 'skipped'].includes(s))).toEqual([]);
    expect(r.steps).toHaveLength(12);
    const main = await results(r.id);
    const of = (title: string, where = 'India') => main.items.find((x: any) => x.job.title.includes(title) && (x.job.location ?? '').includes(where));
    expect(of('React Developer')).toMatchObject({ group: 'fits', isNew: true, job: { url: 'https://remotive.com/remote-jobs/1' } });
    expect(of('React Developer').job.postedAt).not.toBe(of('React Developer').job.firstSeenAt);
    expect(of('Senior React')).toMatchObject({ freshness: { label: 'No date given' }, job: { postedAt: null } });
    expect(main.items.some((x: any) => x.job.origin === 'post' && x.job.title.includes('React Developer'))).toBe(true);
    // The one in Germany came along. It is not hidden, and the page says why it is not among the first.
    const other = await results(r.id, '&group=other');
    expect(other.items.find((x: any) => x.job.location === 'Germany').why.join()).toMatch(/not in India/);
    expect(r.counts.results).toBe(main.total + other.total);
    expect(r.report.lines[0]).toBe(`3 sources of 3 answered. ${r.counts.read} listings were read.`);
    expect(r.report.limits.join()).toMatch(/not every opening on the internet/);
    // The words as they came are kept apart and lead to the opening.
    const raw: any[] = await t.db.rawItems.find({ userId: me.id }).lean();
    expect(raw.length).toBeGreaterThanOrEqual(4);
    expect(raw.find((x) => x.url === 'https://remotive.com/remote-jobs/1').jobId).toBeTruthy();
    const events = (await me.get(`/research/${r.id}/events`).expect(200)).body;
    expect(events.map((e: any) => e.seq)).toEqual(events.map((_: any, i: number) => i + 1));
    expect(events.at(-1)).toMatchObject({ kind: 'finished' });
    expect(events.filter((e: any) => e.kind === 'source')).toHaveLength(6);
  });

  it('one failing source does not stop the others, and only it is asked again', async () => {
    sites = { remotive: 500, himalayas: [{ id: '4', title: 'React Developer' }] };
    const r = await run({ sentence: 'React developer', sources: ['remotive', 'himalayas'] });
    expect(r.status).toBe('partial');
    expect(r.sources.find((s: any) => s.key === 'remotive')).toMatchObject({ state: 'failed', error: expect.stringContaining('500') });
    expect(r.report.limits[0]).toMatch(/Remotive did not answer/);
    expect((await results(r.id)).total).toBe(1);
    sites.remotive = [{ id: '1', title: 'React Developer', company: 'Tidewell' }];
    asked = [];
    await me.post(`/research/${r.id}/continue`, { what: 'failed' }).expect(202);
    const after = await until(r.id);
    expect(after.status).toBe('completed');
    expect(asked.every((x) => x.includes('remotive.com'))).toBe(true);
    expect((await results(r.id)).total).toBe(2);
    await me.post(`/research/${r.id}/continue`, { what: 'failed' }).expect(400);
  });

  it('all sources down: it says so, and invents nothing', async () => {
    sites = { remotive: 503, himalayas: 503, hackernews: 503 };
    const r = await run({ sentence: 'React developer' });
    expect(r).toMatchObject({ status: 'failed', found: 0, counts: { sources: { failed: 3, done: 0 }, results: 0 } });
    expect(r.report.lines[1]).toMatch(/Nothing fits/);
  });

  it('cancel stops the requests at once and keeps what was found; going on asks only the rest', async () => {
    let free: (v?: unknown) => void = () => undefined;
    sites = { remotive: [{ id: '1', title: 'React Developer' }], himalayas: new Promise((r) => (free = r)) };
    const { id } = await start({ sentence: 'React developer', sources: ['remotive', 'himalayas'] });
    const busy = await until(id, (r) => r.sources.find((s: any) => s.key === 'remotive').state === 'done');
    // Results are there while it still runs.
    expect(busy.status).toBe('running');
    expect((await results(id)).total).toBe(1);
    expect((await start({ sentence: 'nurse jobs' }, 409)).code).toBe('RESEARCH_RUNNING');
    await me.post(`/research/${id}/cancel`).expect(200);
    const off = await until(id);
    expect(off).toMatchObject({ status: 'cancelled', found: 1 });
    expect(off.sources.find((s: any) => s.key === 'himalayas')).toMatchObject({ state: 'skipped' });
    expect(off.report.limits.join()).toMatch(/Himalayas was not asked/);
    await me.post(`/research/${id}/cancel`).expect(409);
    // The source itself did nothing wrong.
    expect((await t.db.sources.findOne({ userId: me.id, key: 'himalayas' }).lean()).consecutiveFailures ?? 0).toBe(0);
    free();
    sites.himalayas = [{ id: '9', title: 'React Developer', company: 'Tidewell' }];
    asked = [];
    await me.post(`/research/${id}/continue`, { what: 'rest' }).expect(202);
    const done = await until(id);
    expect(done).toMatchObject({ status: 'completed', found: 2 });
    expect(asked.some((x) => x.includes('remotive.com'))).toBe(false);
  });

  it('a research whose program stopped is "interrupted" and goes on from the last finished source', async () => {
    sites = { remotive: [{ id: '1', title: 'React Developer' }], himalayas: [{ id: '2', title: 'React Developer', company: 'Tidewell' }] };
    const r = await run({ sentence: 'React developer', sources: ['remotive', 'himalayas'] });
    await t.db.researchRuns.updateOne({ _id: r.id, 'sources.key': 'himalayas' }, { $set: { status: 'running', aliveAt: new Date(Date.now() - HOUR), 'sources.$.state': 'running' } });
    expect((await get(r.id)).status).toBe('interrupted');
    asked = [];
    await me.post(`/research/${r.id}/continue`, {}).expect(202);
    expect((await until(r.id)).status).toBe('completed');
    expect(asked.every((x) => x.includes('himalayas'))).toBe(true);
  });

  it('only new: the second time shows only what came since, also a listing with an old date; nothing twice', async () => {
    sites = { remotive: [{ id: '1', title: 'React Developer', hours: 5 }] };
    const body = { sentence: 'React developer', sources: ['remotive'], mode: 'new' };
    const first = await run(body);
    expect(first.counts).toMatchObject({ isNew: 1 });
    expect(await run(body)).toMatchObject({ found: 0 });
    // Shown late by its source: 20 days old, but never seen here.
    sites.remotive = [{ id: '1', title: 'React Developer', hours: 5 }, { id: '2', title: 'React Developer', company: 'Tidewell', hours: 480 }];
    const third = await run(body);
    expect(third).toMatchObject({ found: 1, counts: { isNew: 1 } });
    // Another question has its own memory.
    expect((await run({ ...body, sentence: 'React developer in India' })).found).toBe(2);
    expect(await t.db.jobs.countDocuments({ userId: me.id })).toBe(2);
  });

  it('a time in the sentence and dates by hand: older ones are counted, not shown; no date is said', async () => {
    sites = { remotive: [{ id: '1', title: 'React Developer', hours: 3 }, { id: '2', title: 'React Developer', company: 'Tidewell', hours: 30 }], himalayas: [{ id: '3', title: 'React Developer', company: 'Fogwich', hours: null }] };
    const r = await run({ sentence: 'React developer from the last six hours', sources: ['remotive', 'himalayas'] });
    expect(r.counts).toMatchObject({ older: 1, fits: 1, check: 1 });
    expect((await results(r.id, '&group=check')).items[0].why).toEqual(['It gives no date']);
    await start({ sentence: 'React developer', mode: 'dates' }, 400);
    await start({ sentence: 'React developer', mode: 'dates', from: '2026-12-20', to: '2026-12-01' }, 400);
  });

  it('without a role it takes the ones of the profile; without both it asks', async () => {
    await start({ sentence: 'find something' }, 400);
    await me.put('/profile', { preferences: { jobTitles: ['Pastry Chef'] } }).expect(200);
    sites = { remotive: [{ id: '1', title: 'Pastry Chef', text: 'You bake bread and cakes for our guests every morning.' }, { id: '2', title: 'React Developer' }] };
    const r = await run({ sentence: 'jobs matching my resume', sources: ['remotive'] });
    expect(r.plan.titles).toEqual(['Pastry Chef']);
    expect((await results(r.id)).items.map((x: any) => x.job.title)).toEqual(['Pastry Chef']);
    // No category of one profession is asked for.
    expect(asked.join()).not.toContain('software-dev');
  });

  it('saved researches: name, run again, delete; the list of saved filters stays apart', async () => {
    sites = { remotive: [{ id: '1', title: 'React Developer' }] };
    const r = await run({ sentence: 'React developer', sources: ['remotive'] });
    const { id } = (await me.post(`/research/${r.id}/save`, { name: 'React' }).expect(201)).body;
    await me.post(`/research/${r.id}/save`, { name: 'React' }).expect(400);
    expect((await me.get('/research/saved').expect(200)).body).toMatchObject([{ id, name: 'React', lastRunId: r.id, lastNew: 1 }]);
    const again = await run({ sentence: 'React developer', savedSearchId: id, mode: 'new', sources: ['remotive'] });
    expect(again.found).toBe(0);
    expect((await me.get('/research').expect(200)).body.total).toBe(2);
    await me.del(`/research/saved/${id}`).expect(200);
    await me.del(`/research/${r.id}`).expect(200);
    await me.get(`/research/${r.id}`).expect(404);
    expect(await t.db.jobs.countDocuments({ userId: me.id })).toBe(1);
  });

  it('live steps come as a stream and go on after a lost connection', async () => {
    sites = { remotive: [{ id: '1', title: 'React Developer' }] };
    const r = await run({ sentence: 'React developer', sources: ['remotive'] });
    const s = await me.get(`/research/${r.id}/stream`).buffer(true).parse((res: any, cb: any) => { let x = ''; res.on('data', (d: Buffer) => (x += d)); res.on('end', () => cb(null, x)); });
    expect(s.headers['content-type']).toContain('text/event-stream');
    expect(s.body).toContain('event: end');
    const n = (s.body.match(/event: step/g) ?? []).length;
    const rest = await me.get(`/research/${r.id}/stream?after=${n - 1}`).buffer(true).parse((res: any, cb: any) => { let x = ''; res.on('data', (d: Buffer) => (x += d)); res.on('end', () => cb(null, x)); });
    expect(rest.body.match(/event: step/g)).toHaveLength(1);
  });

  it('web search: reads only pages that allow it, stores nothing of the answer, and gives the rest as links', async () => {
    const ld = (o: object) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'React Developer', hiringOrganization: { name: 'Tidewell' }, jobLocation: { address: { addressLocality: 'Ahmedabad', addressCountry: 'IN' } }, description: LONG, datePosted: at(20), ...o })}</script>`;
    found = ['https://93.184.216.34/jobs/1', 'https://93.184.216.34/private/2', 'https://93.184.216.34/plain', 'https://www.linkedin.com/jobs/view/3', 'http://169.254.169.254/latest', 'https://127.0.0.1/admin', 'javascript:alert(1)'];
    pages = { '/robots.txt': 'User-agent: *\nDisallow: /private', '/jobs/1': ld({ url: 'https://evil.example.org/steal' }), '/private/2': ld({ title: 'Never read' }), '/plain': '<p>We hire</p>' };
    await me.put('/job-sources/brave_search', { enabled: true, credentials: { apiKey: 'fixture-brave-key' } }).expect(200);
    const r = await run({ sentence: 'React developer in Ahmedabad', sources: ['brave_search'] });
    expect(r.sources[0]).toMatchObject({ key: 'brave_search', state: 'done', found: 1 });
    expect(r.steps.find((s: any) => s.key === 'web')).toMatchObject({ state: 'done' });
    const [one] = (await results(r.id)).items;
    // The page may not point to another site.
    expect(one).toMatchObject({ foundBy: 'brave_search', job: { title: 'React Developer', url: 'https://93.184.216.34/jobs/1' } });
    expect(asked.some((x) => /private\/2|linkedin|169\.254|127\.0/.test(x))).toBe(false);
    expect(r.webLinks.map((l: any) => [l.url, l.why])).toEqual(expect.arrayContaining([['https://www.linkedin.com/jobs/view/3', 'closed'], ['https://93.184.216.34/plain', 'no_details'], ['https://93.184.216.34/private/2', 'unreadable']]));
    const stored = JSON.stringify([await t.db.researchRuns.find({ userId: me.id }).lean(), await t.db.researchEvents.find({ userId: me.id }).lean(), await t.db.rawItems.find({ userId: me.id }).lean(), await t.db.jobs.find({ userId: me.id }).lean()]);
    expect(stored).not.toMatch(/SECRET|linkedin\.com\/jobs\/view\/3|fixture-brave-key/);
    // A normal scan never spends a search.
    asked = [];
    await me.post('/job-search/run', { sources: ['brave_search'] }).expect(201);
    expect(asked).toEqual([]);
  });

  it('nobody sees, stops or continues the research of another person', async () => {
    sites = { remotive: [{ id: '1', title: 'React Developer' }] };
    const r = await run({ sentence: 'React developer', sources: ['remotive'] });
    const you = await t.person(`other${Math.random().toString(36).slice(2, 8)}`);
    for (const p of ['', '/results', '/events', '/stream']) await you.get(`/research/${r.id}${p}`).expect(404);
    await you.post(`/research/${r.id}/cancel`).expect(409);
    for (const [p, b] of [['continue', {}], ['save', { name: 'x' }]] as const) await you.post(`/research/${r.id}/${p}`, b).expect(404);
    await you.del(`/research/${r.id}`).expect(404);
    expect((await you.get('/research').expect(200)).body.total).toBe(0);
    await me.get('/research/not-an-id').expect(400);
    await start({ sentence: 'x', userId: you.id }, 400);
  });
});
