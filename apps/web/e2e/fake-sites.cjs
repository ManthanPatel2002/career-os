// Loaded into the API of the research test. Job sites answer from a file that the test writes, so nothing goes to the internet.
// All companies, persons and listings are invented.
const { readFileSync } = require('node:fs');
const real = globalThis.fetch;
const KEY = { 'remotive.com': 'remotive', 'himalayas.app': 'himalayas', 'hn.algolia.com': 'hackernews' };
globalThis.fetch = async (u, init) => {
  const url = new URL(String(u?.url ?? u));
  if (['127.0.0.1', 'localhost'].includes(url.hostname)) return real(u, init);
  const key = KEY[url.hostname];
  if (!key) throw new TypeError('fetch failed');
  let site = {};
  const look = () => (site = JSON.parse(readFileSync(process.env.FAKE_SITES, 'utf8'))[key] ?? {});
  look();
  // A slow site: waits until the test lets it go, or until the research is cancelled.
  while (site.wait) {
    if (init?.signal?.aborted) throw init.signal.reason;
    await new Promise((r) => setTimeout(r, 100));
    look();
  }
  if (site.status) return new Response('', { status: site.status });
  const at = (h) => (h == null ? undefined : new Date(Date.now() - h * 3600_000).toISOString());
  const jobs = site.jobs ?? [];
  if (key === 'remotive') return Response.json({ jobs: jobs.map((j) => ({ id: j.id, url: `https://remotive.com/remote-jobs/${j.id}`, title: j.title, company_name: j.company, candidate_required_location: j.place, description: `<p>${j.text}</p>`, publication_date: at(j.hours) })) });
  if (key === 'himalayas') return Response.json({ jobs: url.searchParams.get('page') === '1' ? jobs.map((j) => ({ guid: `https://himalayas.app/jobs/${j.id}`, applicationLink: `https://himalayas.app/jobs/${j.id}`, title: j.title, companyName: j.company, locationRestrictions: [j.place], description: j.text, pubDate: at(j.hours) })) : [] });
  if (url.pathname.endsWith('search_by_date')) return Response.json({ hits: url.searchParams.get('query')?.includes('Freelancer') ? [] : [{ objectID: '100', title: 'Ask HN: Who is hiring?' }] });
  return Response.json({ nbPages: 1, hits: jobs.map((j) => ({ objectID: j.id, parent_id: 100, comment_text: j.text, author: 'example_founder', created_at: at(j.hours) })) });
};
