import { describe, expect, it } from 'vitest';
import { buildCustomAdapter, customSourceDefSchema, detectAtsBoard, mapItems, parseJobPostingJsonLd } from './custom';
import { chooseApplyMethod, platformForUrl } from './capabilities';

// Synthetic fixtures only (example.com); they test parsing, not live sources.
const page = `<html><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"JobPosting","title":"FIXTURE Node.js Engineer","url":"https://example.com/jobs/1","datePosted":"2026-12-01","hiringOrganization":{"name":"Fixture Labs"},"jobLocation":{"@type":"Place","address":{"addressLocality":"Ahmedabad","addressRegion":"Gujarat","addressCountry":"IN"}},"description":"<p>Build APIs</p>"},{"@type":"JobPosting","title":"FIXTURE Remote Dev","jobLocationType":"TELECOMMUTE","description":"x"}]}</script></html>`;

describe('custom sources', () => {
  it('parses employer JSON-LD without inventing data', () => {
    const jobs = parseJobPostingJsonLd(page, 'https://example.com/careers');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ title: 'FIXTURE Node.js Engineer', company: 'Fixture Labs', location: 'Ahmedabad, Gujarat, IN', remote: null, description: 'Build APIs' });
    expect(jobs[1]).toMatchObject({ remote: true, url: 'https://example.com/careers', company: null });
  });

  it('maps JSON items with a field map and never treats a missing location as remote', () => {
    const items = [{ t: 'FIXTURE API Dev', link: 'https://example.com/a', where: null }, { t: 'no url' }];
    const out = mapItems(items, { title: 't', url: 'link', location: 'where' }, { remoteOnly: false, defaultLocation: null, kind: 'job' });
    expect(out).toHaveLength(1);
    expect(out[0].remote).toBeNull();
  });

  it('validates definitions (https only) and builds a working adapter', async () => {
    expect(customSourceDefSchema.safeParse({ type: 'rss', url: 'http://example.com/feed', label: 'x feed' }).success).toBe(false);
    const def = customSourceDefSchema.parse({ type: 'json_feed', url: 'https://example.com/jobs.json', label: 'Fixture feed', itemsPath: 'data.jobs', fields: { title: 'name', url: 'href' } });
    const a = buildCustomAdapter('custom:1', def);
    const fetch = (async () => new Response(JSON.stringify({ data: { jobs: [{ name: 'FIXTURE Dev', href: 'https://example.com/1' }] } }), { status: 200 })) as typeof globalThis.fetch;
    const jobs = await a.search({ titles: [], locations: [], remote: false, limit: 10, includeFreelance: false }, { credentials: {}, options: {}, fetch });
    expect(jobs[0].title).toBe('FIXTURE Dev');
  });

  it('detects ATS boards for auto-discovery', () => {
    expect(detectAtsBoard('https://boards.greenhouse.io/gitlab/jobs/123')).toEqual({ provider: 'greenhouse', slug: 'gitlab' });
    expect(detectAtsBoard('https://jobs.lever.co/acme/abc')).toEqual({ provider: 'lever', slug: 'acme' });
    expect(detectAtsBoard('https://acme.recruitee.com/o/dev')).toEqual({ provider: 'recruitee', slug: 'acme' });
    expect(detectAtsBoard('https://example.com/jobs')).toBeNull();
  });
});

describe('capability matrix', () => {
  it('never offers assisted fill on LinkedIn, Naukri or Indeed', () => {
    for (const u of ['https://www.linkedin.com/jobs/view/1', 'https://www.naukri.com/job-listings-x', 'https://in.indeed.com/viewjob?jk=1']) {
      const p = chooseApplyMethod(u, { officialApi: true, mcpToolVerified: true });
      expect(p.letter).toBe('D');
    }
  });
  it('uses assisted fill for company ATS forms and manual otherwise', () => {
    expect(chooseApplyMethod('https://boards.greenhouse.io/x/jobs/1').letter).toBe('C');
    expect(platformForUrl('https://careers.example.com/1')).toBe('company_site');
    expect(chooseApplyMethod(null).letter).toBe('D');
  });
});
