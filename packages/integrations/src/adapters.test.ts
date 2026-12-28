/**
 * Adapter tests use SYNTHETIC FIXTURES (clearly fake companies on example.com) and a mocked fetch.
 * They verify parsing/normalisation only; live connectivity is reported separately (docs/TEST_REPORT.md).
 */
import { describe, expect, it } from 'vitest';
import { HttpError, MANUAL_SOURCES, parseHnComment, parseRss, remotive } from './adapters';
import { ADAPTER_MAP } from './registry';

const ctx = (body: unknown, status = 200) => ({
  credentials: {},
  options: {},
  fetch: (async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch,
});

describe('job source adapters (fixtures)', () => {
  it('normalises a Remotive payload without inventing fields', async () => {
    const fixture = { jobs: [{ id: 1, url: 'https://example.com/job/1', title: 'FIXTURE Full Stack Developer', company_name: 'Fixture Co', candidate_required_location: 'India', description: '<p>React and <b>Node.js</b></p>', job_type: 'full_time', salary: '', tags: ['react'], publication_date: '2026-12-01T00:00:00' }] };
    const jobs = await remotive.search({ titles: ['Full Stack Developer'], locations: [], remote: true, limit: 10, includeFreelance: false }, ctx(fixture));
    expect(jobs[0]).toMatchObject({ externalId: '1', title: 'FIXTURE Full Stack Developer', company: 'Fixture Co', location: 'India', remote: true, description: 'React and Node.js', salaryText: null });
    expect(jobs[0].postedAt).toBeInstanceOf(Date);
  });

  it('reads the job text also where a company wrote it into the pay field of Lever', async () => {
    const posting = { id: 'a1', text: 'FIXTURE React Developer', hostedUrl: 'https://example.com/a1', categories: { location: 'India' }, descriptionPlain: 'Min Experience: 2+ years', lists: [], salaryDescriptionPlain: 'You build interfaces with React and TypeScript.', additionalPlain: '' };
    const [j] = await ADAPTER_MAP.get('lever')!.search({ titles: ['React Developer'], locations: [], remote: true, limit: 10, includeFreelance: false }, { ...ctx([posting]), options: { companies: 'fixtureco' } });
    expect(j!.description).toBe('Min Experience: 2+ years\n\nYou build interfaces with React and TypeScript.');
  });

  it('asks Jooble at the address of the country that the key is for', async () => {
    const asked: string[] = [];
    const c = (options: object) => ({ credentials: { apiKey: 'fixture' }, options: options as never, fetch: (async (u: any) => { asked.push(String(u)); return new Response('{"jobs":[]}', { status: 200 }); }) as typeof fetch });
    const jooble = ADAPTER_MAP.get('jooble')!;
    const q = { titles: ['React Developer'], locations: ['Fixture City'], remote: true, limit: 10, includeFreelance: false };
    await jooble.search(q, c({}));
    await jooble.search({ ...q, homeCountry: { name: 'United States', code: 'us' } }, c({}));
    await jooble.search(q, c({ country: 'GB' }));
    expect((await jooble.healthCheck(c({ country: 'evil.example/' }))).detail).toBe('Key accepted by in.jooble.org');
    expect(asked).toEqual(['https://in.jooble.org/api/fixture', 'https://jooble.org/api/fixture', 'https://uk.jooble.org/api/fixture', 'https://in.jooble.org/api/fixture']);
  });

  it('surfaces HTTP failures as HttpError (e.g. proxy/403) instead of returning empty results', async () => {
    await expect(remotive.search({ titles: ['x'], locations: [], remote: true, limit: 1, includeFreelance: false }, ctx('blocked', 403))).rejects.toBeInstanceOf(HttpError);
  });

  it('parses RSS and Atom items', () => {
    const rss = '<rss><channel><item><title><![CDATA[Fixture Co: Backend Engineer]]></title><link>https://example.com/a</link><description>&lt;p&gt;Node&lt;/p&gt;</description><pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate><guid>a1</guid></item></channel></rss>';
    const atom = '<feed><entry><title>Role B</title><link href="https://example.com/b"/><summary>Text</summary><id>b1</id></entry></feed>';
    expect(parseRss(rss)[0]).toMatchObject({ title: 'Fixture Co: Backend Engineer', link: 'https://example.com/a', guid: 'a1' });
    expect(parseRss(atom)[0]).toMatchObject({ title: 'Role B', link: 'https://example.com/b', guid: 'b1' });
    // An address with several parameters is escaped in XML; the stored link is the real one.
    expect(parseRss('<item><title>C</title><link>https://example.com/c?id=1&amp;ref=rss</link></item>')[0]!.link).toBe('https://example.com/c?id=1&ref=rss');
  });

  it('parses a "Who is hiring" style comment', () => {
    const r = parseHnComment('FixtureCo | Senior Full Stack Engineer | Remote (India OK) | https://example.com');
    expect(r).toMatchObject({ company: 'FixtureCo', title: 'Senior Full Stack Engineer', remote: true });
  });

  it('marks login-walled platforms as manual-only with deep links', () => {
    const li = MANUAL_SOURCES.find((s) => s.info.key === 'linkedin')!;
    expect(li.info.access).toBe('manual');
    expect(li.info.searchUrl!('Full Stack Developer', 'Ahmedabad')).toContain('linkedin.com');
    expect(ADAPTER_MAP.get('naukri')?.info.access).toBe('manual');
  });
});
