/**
 * The stand-in world: job sites, Google, GitHub, web pages, web search and OpenRouter, all on this computer. A test says what they answer.
 * All companies, persons and openings are invented. It proves how CareerWays behaves with such a service, not that the real one works.
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ROOT } from '../paths.mjs';

const { fakeOpenRouter } = createRequire(import.meta.url)(join(ROOT, 'packages/ai/testing/fake-openrouter.cjs'));
const json = (body, status = 200, headers = {}) => ({ status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const text = (body, type = 'text/html; charset=utf-8', status = 200) => ({ status, headers: { 'content-type': type }, body });
const at = (hours) => (hours == null ? undefined : new Date(Date.now() - hours * 3600_000).toISOString());
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const page = (list, u, name, size, first = 1) => { const n = Number(u.searchParams.get(name) ?? first) - first; return list.slice(n * size, (n + 1) * size); };

/** An opening in one form: { id, title, company, place, text, hours, remote, pay }. Each site tells it in its own way. */
const rssFeed = (jobs, site) => `<?xml version="1.0"?><rss><channel>${jobs.map((j) => `<item><title>${esc(`${j.company}: ${j.title}`)}</title><link>https://${site}/jobs/${j.id}</link><guid>https://${site}/jobs/${j.id}</guid><description><![CDATA[Headquarters: ${j.place}\n\n${j.text}]]></description><pubDate>${new Date(Date.now() - (j.hours ?? 1) * 3600_000).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
export const SITES = {
  remotive: { host: /^remotive\.com$/, say: (jobs) => json({ 'job-count': jobs.length, jobs: jobs.map((j) => ({ id: j.id, url: `https://remotive.com/remote-jobs/${j.id}`, title: j.title, company_name: j.company, candidate_required_location: j.place, description: `<p>${j.text}</p>`, publication_date: at(j.hours), salary: j.pay ?? '' })) }) },
  himalayas: { host: /^himalayas\.app$/, say: (jobs, u) => json({ jobs: page(jobs, u, 'page', 20).map((j) => ({ guid: `https://himalayas.app/jobs/${j.id}`, applicationLink: `https://himalayas.app/jobs/${j.id}`, title: j.title, companyName: j.company, locationRestrictions: [j.place], description: j.text, pubDate: at(j.hours) })) }) },
  hackernews: { host: /^hn\.algolia\.com$/, say: (jobs, u) => (u.pathname.endsWith('search_by_date') ? json({ hits: /Freelancer/.test(u.searchParams.get('query') ?? '') ? [] : [{ objectID: '100', title: 'Ask HN: Who is hiring?' }] }) : json({ nbPages: 1, hits: jobs.map((j) => ({ objectID: j.id, parent_id: 100, comment_text: j.text, author: j.author ?? 'qa_recruiter_001', created_at: at(j.hours) })) })) },
  arbeitnow: { host: /^www\.arbeitnow\.com$/, say: (jobs, u) => { const here = page(jobs, u, 'page', 10); return json({ data: here.map((j) => ({ slug: j.id, url: `https://www.arbeitnow.com/jobs/${j.id}`, title: j.title, company_name: j.company, location: j.place, remote: true, description: j.text, tags: [], job_types: [], created_at: Math.round((Date.now() - (j.hours ?? 1) * 3600_000) / 1000) })), links: { next: here.length === 10 ? 'more' : null } }); } },
  remoteok: { host: /^remoteok\.com$/, say: (jobs) => json([{ legal: 'terms' }, ...jobs.map((j) => ({ id: j.id, url: `https://remoteok.com/remote-jobs/${j.id}`, position: j.title, company: j.company, location: j.place, description: j.text, tags: [], date: at(j.hours) }))]) },
  jobicy: { host: /^jobicy\.com$/, say: (jobs) => json({ jobs: jobs.map((j) => ({ id: j.id, url: `https://jobicy.com/jobs/${j.id}`, jobTitle: j.title, companyName: j.company, jobGeo: j.place, jobDescription: j.text, pubDate: at(j.hours) })) }) },
  themuse: { host: /^www\.themuse\.com$/, say: (jobs, u) => json({ total: jobs.length, page_count: Math.ceil(jobs.length / 20), results: page(jobs, u, 'page', 20, 0).map((j) => ({ id: j.id, name: j.title, company: { name: j.company }, locations: [{ name: 'Flexible / Remote' }], contents: j.text, refs: { landing_page: `https://www.themuse.com/jobs/${j.id}` }, publication_date: at(j.hours) })) }) },
  workingnomads: { host: /^www\.workingnomads\.com$/, say: (jobs) => json(jobs.map((j) => ({ url: `https://www.workingnomads.com/jobs/${j.id}`, title: j.title, company_name: j.company, location: j.place, category_name: 'Development', description: j.text, pub_date: at(j.hours) }))) },
  weworkremotely: { host: /^weworkremotely\.com$/, say: (jobs) => text(rssFeed(jobs, 'weworkremotely.com'), 'application/rss+xml') },
  bundesagentur: { host: /^rest\.arbeitsagentur\.de$/, say: (jobs) => json({ maxErgebnisse: jobs.length, stellenangebote: jobs.map((j) => ({ refnr: j.id, titel: j.title, arbeitgeber: j.company, arbeitsort: { ort: j.place, land: 'Deutschland' }, aktuelleVeroeffentlichungsdatum: at(j.hours)?.slice(0, 10) })) }) },
  adzuna: { host: /^api\.adzuna\.com$/, key: (u) => u.searchParams.get('app_key'), say: (jobs) => json({ results: jobs.map((j) => ({ id: j.id, redirect_url: `https://www.adzuna.in/land/ad/${j.id}`, title: j.title, company: { display_name: j.company }, location: { display_name: j.place }, description: j.text, created: at(j.hours) })) }) },
  jooble: { host: /(^|\.)jooble\.org$/, key: (u) => u.pathname.split('/')[2], say: (jobs, u, req) => json({ jobs: JSON.parse(req.body || '{}').page > 1 ? [] : jobs.map((j) => ({ id: j.id, link: `https://in.jooble.org/desc/${j.id}`, title: j.title, company: j.company, location: j.place, snippet: j.text, updated: at(j.hours) })) }) },
  findwork: { host: /^findwork\.dev$/, key: (u, req) => req.headers.authorization?.replace('Token ', ''), say: (jobs) => json({ next: null, results: jobs.map((j) => ({ id: j.id, url: `https://findwork.dev/${j.id}`, role: j.title, company_name: j.company, location: j.place, remote: true, text: j.text, date_posted: at(j.hours) })) }) },
  reed: { host: /^www\.reed\.co\.uk$/, key: (u, req) => Buffer.from(req.headers.authorization?.replace('Basic ', '') ?? '', 'base64').toString().replace(/:$/, ''), say: (jobs) => json({ results: jobs.map((j) => ({ jobId: j.id, jobUrl: `https://www.reed.co.uk/jobs/${j.id}`, jobTitle: j.title, employerName: j.company, locationName: j.place, jobDescription: j.text, date: new Date(Date.now() - (j.hours ?? 1) * 3600_000).toLocaleDateString('en-GB') })) }) },
  usajobs: { host: /^data\.usajobs\.gov$/, key: (u, req) => req.headers['authorization-key'], say: (jobs) => json({ SearchResult: { SearchResultItems: jobs.map((j) => ({ MatchedObjectId: j.id, MatchedObjectDescriptor: { PositionID: j.id, PositionURI: `https://www.usajobs.gov/job/${j.id}`, PositionTitle: j.title, OrganizationName: j.company, PositionLocationDisplay: j.place, UserArea: { Details: { JobSummary: j.text } }, PublicationStartDate: at(j.hours) } })) } }) },
  freelancer: { host: /^www\.freelancer\.com$/, key: (u, req) => req.headers['freelancer-oauth-v1'], say: (jobs, u) => (u.pathname.includes('/self') ? json({ result: { id: 1 } }) : json({ result: { projects: Number(u.searchParams.get('offset') ?? 0) ? [] : jobs.map((j) => ({ id: Number(j.id), title: j.title, seo_url: `qa/${j.id}`, status: 'active', frontend_project_status: 'open', type: 'fixed', description: j.text, preview_description: j.text, budget: { minimum: 100, maximum: 300 }, currency: { code: 'USD' }, language: 'en', jobs: [{ name: 'React.js' }], time_submitted: Math.round(Date.now() / 1000 - (j.hours ?? 1) * 3600), bidperiod: 7 })) } })) },
  greenhouse: { host: /^boards-api\.greenhouse\.io$/, say: (jobs) => json({ name: 'QA Board', jobs: jobs.map((j) => ({ id: j.id, absolute_url: `https://boards.greenhouse.io/qa/jobs/${j.id}`, title: j.title, company_name: j.company, location: { name: j.place }, content: esc(j.text), updated_at: at(j.hours) })) }) },
  lever: { host: /^api\.lever\.co$/, say: (jobs) => json(jobs.map((j) => ({ id: j.id, hostedUrl: `https://jobs.lever.co/qa/${j.id}`, applyUrl: `https://jobs.lever.co/qa/${j.id}/apply`, text: j.title, categories: { location: j.place }, descriptionPlain: j.text, createdAt: Date.now() - (j.hours ?? 1) * 3600_000 }))) },
  ashby: { host: /^api\.ashbyhq\.com$/, say: (jobs) => json({ jobs: jobs.map((j) => ({ id: j.id, jobUrl: `https://jobs.ashbyhq.com/qa/${j.id}`, title: j.title, location: j.place, isRemote: true, descriptionPlain: j.text, publishedAt: at(j.hours) })) }) },
  workable: { host: /^apply\.workable\.com$/, say: (jobs) => json({ name: 'QA Company', jobs: jobs.map((j) => ({ shortcode: j.id, url: `https://apply.workable.com/j/${j.id}`, title: j.title, city: j.place, description: j.text, published_on: at(j.hours)?.slice(0, 10) })) }) },
  smartrecruiters: { host: /^api\.smartrecruiters\.com$/, say: (jobs) => json({ content: jobs.map((j) => ({ id: j.id, name: j.title, company: { name: j.company }, location: { city: j.place }, releasedDate: at(j.hours) })) }) },
  recruitee: { host: /\.recruitee\.com$/, say: (jobs) => json({ offers: jobs.map((j) => ({ id: j.id, careers_url: `https://qa.recruitee.com/o/${j.id}`, title: j.title, company_name: j.company, location: j.place, description: j.text, published_at: at(j.hours) })) }) },
  personio: { host: /\.jobs\.personio\.de$/, say: (jobs) => text(`<workzag-jobs>${jobs.map((j) => `<position><id>${j.id}</id><subcompany>${esc(j.company)}</subcompany><office>${esc(j.place)}</office><name>${esc(j.title)}</name><jobDescriptions><jobDescription><name>Tasks</name><value><![CDATA[${j.text}]]></value></jobDescription></jobDescriptions><createdAt>${at(j.hours)}</createdAt></position>`).join('')}</workzag-jobs>`, 'text/xml') },
  mastodon: { host: /^mastodon\.social$/, say: (jobs) => json(jobs.map((j) => ({ id: j.id, uri: `https://mastodon.social/@qa/${j.id}`, url: `https://mastodon.social/@qa/${j.id}`, visibility: 'public', content: `<p>${esc(j.text)}</p>`, created_at: at(j.hours), account: { username: 'qa_recruiter_001', display_name: j.author ?? 'QA Recruiter', url: 'https://mastodon.social/@qa' } }))) },
  bluesky: { host: /^api\.bsky\.app$/, say: (jobs) => json({ posts: jobs.map((j) => ({ uri: `at://did:plc:qa/app.bsky.feed.post/${j.id}`, author: { did: 'did:plc:qa', handle: 'qa.example.com', displayName: j.author ?? 'QA Recruiter' }, record: { text: j.text, createdAt: at(j.hours) } })) }) },
  rss: { host: /^feeds\.example\.com$/, say: (jobs) => text(rssFeed(jobs, 'feeds.example.com'), 'application/rss+xml') },
};

const SEND = 'https://www.googleapis.com/auth/gmail.send';
const READ = 'https://www.googleapis.com/auth/gmail.readonly';
const MAILBOX = 'qa_user@gmail.example';
const fresh = () => ({
  /** site → { jobs, status, waitMs, unreachable, key } */
  sites: {},
  google: { token: 'ok', gmail: 'ok' }, mailbox: [], labels: [],
  github: { status: 200, repos: [{ id: 7, name: 'qa-shop', description: 'A shop with React and Node.js' }, { id: 8, name: 'qa-copy', fork: true }], readme: '# Hi, QA person here\n\nBuilds web shops.' },
  /** Web pages by whole address: { status, html, type, location } */
  pages: {},
  search: [],
});
const message = (m) => ({ id: m.id, threadId: m.threadId, labelIds: ['INBOX'], internalDate: String(m.at ?? Date.now()), snippet: m.body.slice(0, 60), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject }, { name: 'Message-ID', value: `<${m.id}@mail.example>` }], body: { data: Buffer.from(m.body).toString('base64url') } } });

export async function startWorld(port, /** @type {any} */ { onFinding } = {}) {
  let state = fresh();
  let asked = [];
  let sent = [];
  const openrouter = await fakeOpenRouter({ limit: 5000 }).listen(port + 1);
  const google = (host, u, req) => {
    if (host === 'oauth2.googleapis.com' && u.pathname === '/token') {
      const code = new URLSearchParams(req.body).get('code');
      if (!code && state.google.token === 'ended') return json({ error: 'invalid_grant' }, 400);
      if (state.google.token === 'busy') return json({ error: 'unavailable' }, 503);
      const id = Buffer.from(JSON.stringify({ email: MAILBOX })).toString('base64url');
      return json({ access_token: 'qa-made-up-access', refresh_token: 'qa-made-up-refresh', expires_in: 3600, scope: ['openid', 'email', SEND, ...(code === 'read' ? [READ] : [])].join(' '), id_token: `x.${id}.x` });
    }
    if (host === 'oauth2.googleapis.com') return json({ scope: `openid email ${SEND}` });
    if (state.google.gmail === 'offline') return { status: 503, headers: { 'x-qa-unreachable': '1' }, body: '' };
    if (state.google.gmail === 'refuses') return json({ error: { message: 'Mail service not enabled' } }, 400);
    if (u.pathname.endsWith('/messages/send')) {
      const b = JSON.parse(req.body);
      const threadId = b.threadId ?? `t${sent.length + 1}`;
      sent.push({ at: new Date().toISOString(), threadId, raw: Buffer.from(b.raw, 'base64url').toString() });
      return json({ id: `g${sent.length}`, threadId });
    }
    if (u.pathname.endsWith('/labels')) return json({ labels: state.labels });
    const label = u.searchParams.get('labelIds');
    if (label) return json({ messages: state.mailbox.filter((m) => m.label === label).map((m) => ({ id: m.id })) });
    if (u.pathname.endsWith('/messages')) return json({ messages: state.mailbox.filter((m) => (u.searchParams.get('q') ?? '').includes(m.from.match(/<(.+)>/)?.[1] ?? m.from)).map((m) => ({ id: m.id })) });
    const one = state.mailbox.find((m) => u.pathname.endsWith(`/messages/${m.id}`));
    if (one) return json(message(one));
    if (u.pathname.includes('/threads/')) return json({ messages: state.mailbox.filter((m) => u.pathname.endsWith(`/${m.threadId}`)).map(message) });
    return json({ error: { message: 'not found' } }, 404);
  };
  const github = (u) => {
    if (state.github.status !== 200) return json({ message: state.github.status === 401 ? 'Bad credentials' : 'Forbidden' }, state.github.status);
    const p = u.pathname;
    const repo = (r) => ({ id: r.id, full_name: `qa-person/${r.name}`, name: r.name, description: r.description ?? null, html_url: `https://github.com/qa-person/${r.name}`, private: false, fork: !!r.fork, archived: false, topics: [], stargazers_count: 2, pushed_at: at(72), created_at: '2025-01-01T00:00:00Z', language: 'TypeScript', homepage: null, default_branch: 'main', owner: { login: 'qa-person' } });
    if (p === '/graphql') return json({ data: { user: { contributionsCollection: { contributionCalendar: { totalContributions: 3, weeks: [{ contributionDays: [{ date: '2026-05-01', contributionCount: 3 }] }] } } } } });
    if (p === '/user' || p === '/users/qa-person') return json({ login: 'qa-person', public_repos: state.github.repos.length });
    if (/\/repos$/.test(p)) return json(state.github.repos.map(repo));
    if (/\/languages$/.test(p)) return json({ TypeScript: 900, CSS: 100 });
    if (p === '/repos/qa-person/qa-person') return json({ private: false });
    if (/\/readme$/.test(p)) return text(state.github.readme, 'text/plain');
    return json({ message: 'Not Found' }, 404);
  };
  const answer = async (host, u, req, signal) => {
    const site = Object.entries(SITES).find(([, s]) => s.host.test(host));
    if (site) {
      const [key, s] = site;
      const now = () => state.sites[key] ?? {};
      if (now().unreachable) return { status: 503, headers: { 'x-qa-unreachable': '1' }, body: '' };
      const until = Date.now() + (now().waitMs ?? 0);
      // A slow site: waits its time, or until a test lets it go.
      while ((now().hold || Date.now() < until) && !signal.aborted) await new Promise((r) => setTimeout(r, 50));
      if (now().status) return text(now().body ?? '', 'text/plain', now().status);
      if (now().garbage) return text('<html>maintenance</html>');
      if (s.key && now().key && s.key(u, req) !== now().key) return json({ error: 'invalid key' }, 401);
      return s.say(now().jobs ?? [], u, req);
    }
    if (/(^|\.)googleapis\.com$/.test(host)) return google(host, u, req);
    if (host === 'api.github.com') return github(u);
    if (host === 'api.search.brave.com') return req.headers['x-subscription-token'] === 'qa-made-up-brave' ? json({ web: { results: state.search.map((url) => ({ url })) } }) : json({ message: 'invalid token' }, 401);
    const p = state.pages[`https://${host}${u.pathname}`];
    if (p) return p.location ? { status: 302, headers: { location: p.location }, body: '' } : text(p.html ?? '', p.type ?? 'text/html; charset=utf-8', p.status ?? 200);
    return u.pathname === '/robots.txt' ? text('', 'text/plain', 404) : text('not found', 'text/plain', 404);
  };
  const control = (u, req) => {
    const b = req.body ? JSON.parse(req.body) : {};
    switch (`${req.method} ${u.pathname}`) {
      case 'GET /__world': return json({ ok: true, state, asked, sent, openrouter: { used: openrouter.used, limit: openrouter.limit, asked: openrouter.asked.map((a) => ({ model: a.model, path: a.path, text: a.text })) } });
      case 'PUT /__world': for (const [k, v] of Object.entries(b)) state[k] = Array.isArray(v) || k === 'pages' ? v : { ...state[k], ...v }; return json({ ok: true });
      case 'POST /__world/reset': state = fresh(); asked = []; sent = []; openrouter.reset(); openrouter.limit = 5000; return json({ ok: true });
      case 'PUT /__world/openrouter': {
        if (b.reply !== undefined) openrouter.reply = typeof b.reply === 'object' && b.reply?.$when ? (q) => (b.reply.$when.find((w) => q.includes(w.has)) ?? { say: b.reply.$else ?? {} }).say : b.reply;
        if (b.used !== undefined) openrouter.used = b.used;
        if (b.limit !== undefined) openrouter.limit = b.limit;
        if (b.delayMs !== undefined) openrouter.delayMs = b.delayMs;
        if (b.faults) openrouter.faults.push(...b.faults.map((f) => openrouter.FAULTS[f]));
        if (b.allDown) for (const m of [...openrouter.models, ...openrouter.deciders]) openrouter.down.set(m.id, openrouter.FAULTS[b.allDown]);
        if (b.up) openrouter.down.clear();
        return json({ ok: true, key: openrouter.KEY });
      }
      default: return json({ message: 'unknown' }, 404);
    }
  };
  const server = createServer((req, res) => {
    const parts = [];
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    req.on('data', (d) => parts.push(d));
    req.on('end', async () => {
      const u = new URL(req.url, 'http://world');
      const q = { method: req.method, headers: req.headers, body: Buffer.concat(parts).toString() };
      let r;
      try {
        if (u.pathname.startsWith('/__world')) r = control(u, q);
        else {
          const host = String(req.headers['x-qa-host'] ?? '');
          // Kept for the tests: who was asked and how. Never the key that came with it.
          asked.push({ at: Date.now(), host, method: req.method, path: u.pathname, query: Object.fromEntries([...u.searchParams].filter(([k]) => !/key|id|token/i.test(k))) });
          r = await answer(host, u, q, gone.signal);
        }
      } catch (e) { onFinding?.(e); r = json({ message: `stand-in world: ${e.message}` }, 500); }
      if (!res.destroyed) res.writeHead(r.status, r.headers).end(r.body);
    });
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => ok(null)); });
  return { port, key: openrouter.KEY, stop: () => { openrouter.stop(); server.closeAllConnections(); server.close(); } };
}

/** Names that the copy may look up. They get an invented public address; the connection still goes to this stand-in. */
export const WORLD_NAMES = ['weworkremotely.com', 'feeds.example.com', 'mastodon.social', 'jobs.example.com', 'www.example.com', 'example.com', 'careers.example.com', 'www.wikidata.org', 'en.wikipedia.org', 'boards-api.greenhouse.io', 'api.lever.co', 'api.ashbyhq.com', 'api.github.com', 'github.com', 'jobs.lever.co', 'job-boards.greenhouse.io', 'jobs.ashbyhq.com', 'remotive.com', 'himalayas.app', 'evil.example.com', 'redirect.example.com'];
