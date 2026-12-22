/** FIXTURES shaped like the public APIs. No request leaves the machine. */
import { describe, expect, it } from 'vitest';
import { boardOf, readWebsite, researchCompany, type Get } from './company-research';

const NOW = new Date('2026-12-22T00:00:00Z');
const HOME = `<html><head><title>Acme</title>
<meta content="Acme runs community hospitals &amp; clinics in twelve towns." name="description">
<script type="application/ld+json">{"@graph":[{"@type":"WebSite"},{"@type":["Organization"],"name":"Acme","foundingDate":"1998-04-01","numberOfEmployees":{"@type":"QuantitativeValue","minValue":501,"maxValue":1000},"address":{"addressLocality":"Leeds","addressCountry":{"name":"United Kingdom"}}}]}</script></head>
<body><a href="/about-us">About</a><a href="/careers/">Careers</a><a href="https://github.com/acme-health">Code</a><a href="https://github.com/features">x</a><a href="javascript:alert(1)">x</a><p>Our chief is Jane Doe, jane@acme.example</p></body></html>`;
const wd = (over: Record<string, unknown> = {}) => ({
  'wbsearchentities': { search: [{ id: 'Q1' }, { id: 'Q2' }] },
  'props=claims': {
    entities: {
      Q1: { id: 'Q1', claims: { P856: [{ rank: 'normal', mainsnak: { datavalue: { value: 'https://acme-anvils.example' } } }], P1128: [{ rank: 'normal', mainsnak: { datavalue: { value: { amount: '+7' } } }, qualifiers: { P585: [{ datavalue: { value: { time: '+2020-00-00T00:00:00Z' } } }] } }] } },
      Q2: {
        id: 'Q2',
        sitelinks: { enwiki: { title: 'Acme Health' } },
        claims: {
          P856: [{ rank: 'normal', mainsnak: { datavalue: { value: 'https://www.acme.example/' } } }],
          P452: [{ rank: 'normal', mainsnak: { datavalue: { value: { id: 'Q10' } } } }],
          P159: [{ rank: 'normal', mainsnak: { datavalue: { value: { id: 'Q11' } } } }],
          P1128: [
            { rank: 'normal', mainsnak: { datavalue: { value: { amount: '+9999' } } } },
            { rank: 'normal', mainsnak: { datavalue: { value: { amount: '+640' } } }, qualifiers: { P585: [{ datavalue: { value: { time: '+2019-00-00T00:00:00Z' } } }] } },
            { rank: 'normal', mainsnak: { datavalue: { value: { amount: '+1450' } } }, qualifiers: { P585: [{ datavalue: { value: { time: '+2025-00-00T00:00:00Z' } } }] } },
          ],
          ...over,
        },
      },
    },
  },
  'props=labels': { entities: { Q10: { labels: { en: { value: 'health care' } } }, Q11: { labels: { en: { value: 'Leeds' } } } } },
});

function fake(routes: Record<string, unknown>): Get & { calls: string[] } {
  const calls: string[] = [];
  const get = (async (url: string) => {
    calls.push(url);
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    if (!hit) throw new Error('The page returned HTTP 404.');
    if (hit[1] instanceof Error) throw hit[1];
    return typeof hit[1] === 'string' ? hit[1] : JSON.stringify(hit[1]);
  }) as unknown as Get & { calls: string[] };
  get.calls = calls;
  return get;
}
const all = {
  ...wd(),
  'api/rest_v1/page/summary/Acme_Health': { extract: 'Acme Health is a British hospital group founded in 1998.' },
  'api.github.com/orgs/acme-health/repos': [
    { language: 'Python', pushed_at: '2026-11-01', fork: false },
    { language: 'Python', pushed_at: '2026-10-01', fork: false },
    { language: 'Go', pushed_at: '2026-10-01', fork: false },
    { language: 'C', pushed_at: '2026-10-01', fork: true },
    { language: 'Perl', pushed_at: '2015-01-01', fork: false },
    { language: null, pushed_at: '2026-10-01', fork: false },
  ],
  'boards-api.greenhouse.io/v1/boards/acme/departments': { departments: [{ name: 'Nursing', jobs: [{ id: 1 }, { id: 2 }] }, { name: 'Finance', jobs: [{ id: 3 }] }, { name: 'Empty', jobs: [] }] },
  'https://www.acme.example/about-us': '<meta name="description" content="A different sentence that is long enough to be read here.">',
  'https://www.acme.example': HOME,
};
const INPUT = { name: 'Acme', website: 'https://www.acme.example', boards: [{ source: 'greenhouse', slug: 'acme' }] };

describe('company research', () => {
  it('repeats what each source states and links to it', async () => {
    const { findings, skipped } = await researchCompany(INPUT, fake(all), NOW);
    const by = Object.fromEntries(findings.map((f) => [f.key, f]));
    expect(by['website.description'].text).toBe('In its own words: “Acme runs community hospitals & clinics in twelve towns.”');
    expect(by['website.founded'].text).toBe('Founded: 1998');
    expect(by['website.size']).toMatchObject({ field: 'size', value: '501–1000' });
    expect(by['website.address'].value).toBe('Leeds, United Kingdom');
    expect(by['website.careers']).toMatchObject({ field: 'careersUrl', value: 'https://www.acme.example/careers/' });
    expect(by['wikidata.industry']).toMatchObject({ value: 'health care', sourceUrl: 'https://www.wikidata.org/wiki/Q2' });
    expect(by['wikidata.size'].text).toBe('1,450 employees (2025)');
    expect(by['wikipedia.summary'].sourceUrl).toBe('https://en.wikipedia.org/wiki/Acme_Health');
    expect(by['board.teams'].text).toBe('Open positions on its job board by team: Nursing 2, Finance 1. 3 in total.');
    expect(by['github.languages'].text).toContain('of its 3 public repositories changed in the last two years: Python 2, Go 1.');
    expect(findings.every((f) => /^https:\/\//.test(f.sourceUrl))).toBe(true);
    expect(skipped).toEqual([]);
  });
  it('never reports people', async () => {
    const { findings } = await researchCompany(INPUT, fake(all), NOW);
    expect(JSON.stringify(findings)).not.toMatch(/Jane|jane@/);
  });
  it('a namesake on Wikidata is not used, whatever it says', async () => {
    const { findings, skipped } = await researchCompany(INPUT, fake({ ...all, ...wd({ P856: [{ rank: 'normal', mainsnak: { datavalue: { value: 'https://other.example' } } }] }) }), NOW);
    expect(findings.filter((f) => f.source === 'wikidata' || f.source === 'wikipedia')).toEqual([]);
    expect(skipped).toContainEqual({ source: 'wikidata', reason: expect.stringContaining('same website') });
  });
  it('without a website it looks up nothing that could be another company', async () => {
    const get = fake(all);
    const { findings, skipped } = await researchCompany({ name: 'Acme' }, get, NOW);
    expect(get.calls).toEqual([]);
    expect(findings).toEqual([]);
    expect(skipped.map((s) => s.source).sort()).toEqual(['github', 'job_board', 'website', 'wikidata']);
  });
  it('one failing source does not lose the others, and says why', async () => {
    const { findings, skipped } = await researchCompany(INPUT, fake({ ...all, 'https://www.acme.example': new Error('Its robots.txt does not allow reading this page.'), wbsearchentities: '<html>busy</html>' }), NOW);
    expect(findings.map((f) => f.source)).toEqual(['job_board']);
    expect(skipped).toContainEqual({ source: 'website', reason: 'Its robots.txt does not allow reading this page.' });
    expect(skipped).toContainEqual({ source: 'wikidata', reason: 'It answered with something that could not be read.' });
  });
  it('markup in a description is removed and long text ends at a sentence', () => {
    const { findings } = readWebsite(`<meta name="description" content="&lt;b&gt;First&lt;/b&gt; sentence that says quite enough about the firm. ${'word '.repeat(200)}">`, 'https://a.example');
    expect(findings[0].text.length).toBeLessThan(450);
    expect(findings[0].text).not.toContain('<b>');
  });
  it('reads the board out of a job link', () => {
    expect(boardOf('https://job-boards.greenhouse.io/gitlab/jobs/1')).toEqual({ source: 'greenhouse', slug: 'gitlab' });
    expect(boardOf('https://boards.greenhouse.io/embed/job_app?for=acme&token=1')).toEqual({ source: 'greenhouse', slug: 'acme' });
    expect(boardOf('https://jobs.ashbyhq.com/supabase/abc')).toEqual({ source: 'ashby', slug: 'supabase' });
    expect(boardOf('https://jobs.lever.co/zeta/1')).toEqual({ source: 'lever', slug: 'zeta' });
    expect(boardOf('https://evil.example/?x=https://jobs.lever.co/zeta')).toBeNull();
  });
});
