/**
 * Worldwide adapter tests use SYNTHETIC FIXTURES shaped like each documented API response
 * (example.com URLs, "FIXTURE" names) and a mocked fetch. Live checks are reported separately.
 */
import { describe, expect, it } from 'vitest';
import { ADAPTER_MAP, ADAPTERS, discoverBoards } from './registry';
import { abilitiesOf } from './abilities';
import { parsePersonioXml } from './worldwide';

const q = { titles: ['Full Stack Developer'], locations: [], remote: true, limit: 20, includeFreelance: false };
const ctxFor = (body: unknown, opts: Record<string, any> = {}, credentials: Record<string, string> = {}) => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { ctx: { credentials, options: opts, fetch }, calls };
};

describe('worldwide adapters (fixtures)', () => {
  it('registry has unique keys and includes the new sources', () => {
    const keys = ADAPTERS.map((a) => a.info.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of ['themuse', 'workingnomads', 'weworkremotely', 'bundesagentur', 'findwork', 'reed', 'usajobs', 'workable', 'smartrecruiters', 'recruitee', 'personio']) expect(ADAPTER_MAP.has(k)).toBe(true);
  });

  it('The Muse: maps remote flag only from its location names', async () => {
    const { ctx } = ctxFor({ page_count: 1, results: [{ id: 1, name: 'FIXTURE Software Engineer', contents: '<p>Node</p>', publication_date: '2026-12-01T00:00:00Z', locations: [{ name: 'Flexible / Remote' }], refs: { landing_page: 'https://example.com/m/1' }, company: { name: 'Fixture Inc' } }, { id: 2, name: 'FIXTURE Backend Engineer', contents: '', locations: [{ name: 'New York, NY' }], refs: { landing_page: 'https://example.com/m/2' }, company: { name: 'F2' } }] });
    const jobs = await ADAPTER_MAP.get('themuse')!.search(q, ctx);
    expect(jobs.map((j) => j.remote)).toEqual([true, null]);
  });

  it('Findwork and Reed refuse to run without keys and send auth headers when set', async () => {
    await expect(ADAPTER_MAP.get('findwork')!.search(q, ctxFor({}).ctx)).rejects.toThrow(/missing/);
    const { ctx, calls } = ctxFor({ results: [{ jobId: 7, jobTitle: 'FIXTURE Developer', employerName: 'F', locationName: 'London', date: '05/12/2026', jobUrl: 'https://example.com/r/7' }] }, {}, { apiKey: 'k' });
    const jobs = await ADAPTER_MAP.get('reed')!.search(q, ctx);
    expect((calls[0].init?.headers as any).authorization).toMatch(/^Basic /);
    expect(jobs[0]).toMatchObject({ location: 'London, UK', country: 'gb', remote: null });
    expect(jobs[0].postedAt?.toISOString().slice(0, 10)).toBe('2026-12-05');
  });

  it('Workable board maps telecommuting to remote and keeps apply URL', async () => {
    const { ctx } = ctxFor({ name: 'Fixture Co', jobs: [{ title: 'FIXTURE Full Stack Engineer', shortcode: 'AB1', url: 'https://example.com/w/AB1', application_url: 'https://example.com/w/AB1/apply', city: 'Ahmedabad', country: 'India', telecommuting: false, description: '<p>x</p>' }] }, { companies: 'fixture' });
    const [j] = await ADAPTER_MAP.get('workable')!.search(q, ctx);
    expect(j).toMatchObject({ company: 'Fixture Co', location: 'Ahmedabad, India', remote: null, applyUrl: 'https://example.com/w/AB1/apply' });
  });

  it('parses Personio XML', () => {
    const xml = '<workzag-jobs><position><id>42</id><office>Berlin</office><name>FIXTURE Node.js Developer</name><employmentType>permanent</employmentType><createdAt>2026-12-01T10:00:00+00:00</createdAt><jobDescriptions><jobDescription><name>Tasks</name><value><![CDATA[<p>Build APIs</p>]]></value></jobDescription></jobDescriptions></position></workzag-jobs>';
    const [j] = parsePersonioXml(xml, 'fixture');
    expect(j).toMatchObject({ externalId: 'fixture:42', title: 'FIXTURE Node.js Developer', location: 'Berlin', description: 'Build APIs', url: 'https://fixture.jobs.personio.de/job/42' });
  });

  it('Adzuna uses only valid country codes', async () => {
    const { ctx, calls } = ctxFor({ results: [] }, { countries: 'in, gb, xx' }, { appId: 'a', appKey: 'b' });
    await ADAPTER_MAP.get('adzuna')!.search({ ...q, locations: ['Ahmedabad'] }, ctx);
    const hosts = calls.map((c) => c.url.match(/jobs\/(\w+)\/search/)?.[1]);
    expect(new Set(hosts)).toEqual(new Set(['in', 'gb']));
  });

  it('discovers company boards from listings', () => {
    const b = discoverBoards([
      { url: 'https://boards.greenhouse.io/fixtureco/jobs/1', applyUrl: null, description: '', company: 'Fixture Co' },
      { url: 'https://example.com/x', applyUrl: null, description: 'Apply at https://jobs.lever.co/fixturelabs/abc today', company: 'Fixture Labs' },
      { url: 'https://boards.greenhouse.io/fixtureco/jobs/2', applyUrl: null, description: '', company: 'Fixture Co' },
    ]);
    expect(b[0]).toMatchObject({ provider: 'greenhouse', slug: 'fixtureco', seen: 2 });
    expect(b[1]).toMatchObject({ provider: 'lever', slug: 'fixturelabs' });
  });
});

describe('requests for a research (fixtures)', () => {
  const pages = (of: (url: URL) => unknown) => {
    const calls: URL[] = [];
    const fetch = (async (u: string, init?: RequestInit) => {
      if (init?.signal?.aborted) throw init.signal.reason;
      calls.push(new URL(u));
      return Response.json(of(new URL(u)));
    }) as unknown as typeof globalThis.fetch;
    return { ctx: { credentials: { app_id: 'x', app_key: 'y', key: 'z', api_key: 'z' }, options: {}, fetch }, calls };
  };
  const row = (i: number) => ({ guid: `https://example.com/${i}`, applicationLink: `https://example.com/${i}`, title: 'FIXTURE Nurse', companyName: 'FIXTURE', description: 'x', pubDate: '2026-12-01T00:00:00Z' });

  it('reads the next pages only when a research asks for them, and stops at a short page', async () => {
    const full = () => pages((u) => ({ jobs: Array.from({ length: Number(u.searchParams.get('page')) < 3 ? 20 : 4 }, (_, i) => row(Number(u.searchParams.get('page')) * 100 + i)) }));
    const normal = full();
    await ADAPTER_MAP.get('himalayas')!.search({ ...q, titles: ['Nurse'] }, normal.ctx);
    const research = full();
    const jobs = await ADAPTER_MAP.get('himalayas')!.search({ ...q, titles: ['Nurse'], pages: 3 }, research.ctx);
    expect(research.calls.length).toBeGreaterThan(normal.calls.length);
    expect(research.calls.map((c) => c.searchParams.get('page'))).toEqual(['1', '2', '3']);
    expect(new Set(jobs.map((j) => j.url)).size).toBe(44);
  });

  it('asks for a developer category only when a software role is wanted', async () => {
    for (const key of ['remotive', 'jobicy', 'themuse']) {
      const soft = pages(() => ({ jobs: [], results: [], page_count: 1 }));
      const other = pages(() => ({ jobs: [], results: [], page_count: 1 }));
      await ADAPTER_MAP.get(key)!.search(q, soft.ctx);
      await ADAPTER_MAP.get(key)!.search({ ...q, titles: ['Pastry Chef'] }, other.ctx);
      expect(other.calls.join(), key).not.toMatch(/software|dev\b|engineering/i);
      expect(other.calls.join(), key).not.toBe(soft.calls.join());
    }
  });

  it('a cancelled research sends nothing more', async () => {
    const { ctx, calls } = pages(() => ({ jobs: [row(1)] }));
    const stop = new AbortController();
    stop.abort();
    await expect(ADAPTER_MAP.get('himalayas')!.search(q, { ...ctx, signal: stop.signal })).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it('every source says what it can do and where it ends', () => {
    for (const a of ADAPTERS) {
      const x = abilitiesOf(a.info);
      expect(x.limits.length, a.info.key).toBeGreaterThan(0);
      if (a.info.access === 'manual') expect(x.group).toBe('Links only');
    }
  });
});
