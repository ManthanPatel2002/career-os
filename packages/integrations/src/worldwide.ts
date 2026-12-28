/**
 * Worldwide sources (v2). Each adapter uses a documented public API or feed, sends an honest
 * user agent, and keeps missing data null. Keyed sources stay "needs credentials" until you add
 * your own free key. Terms notes are shown in the UI next to each source.
 */
import { stripHtml } from '@careeros/shared';
import { HttpError, companyList, dateOrNull, getJson, getText, isSoftware, keywords, pagesOf, parseRss, phrase, titleRelevant, type AdapterContext, type JobSourceAdapter, type RawJob } from './adapters';

const enc = encodeURIComponent;
const clip = (s: string, n = 20000) => s.slice(0, n);

// ---------------------------------------------------------------------------------------------
// Public, no key
// ---------------------------------------------------------------------------------------------

export const theMuse: JobSourceAdapter = {
  info: {
    key: 'themuse',
    label: 'The Muse',
    access: 'public_api',
    website: 'https://www.themuse.com/developers/api/v2',
    description: 'Public jobs API (US-heavy, many "Flexible / Remote" roles).',
    authentication: 'None (an optional free API key raises the rate limit)',
    credentials: [{ key: 'apiKey', label: 'API key (optional)', secret: true, optional: true }],
    rateLimit: '500 requests/hour without a key, 3600/hour with one.',
    freeTier: 'Free.',
    terms: 'Link back to the job on The Muse.',
    coverage: 'International remote (tier 6) and international onsite (tier 8).',
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    const key = ctx.credentials.apiKey ? `&api_key=${enc(ctx.credentials.apiKey)}` : '';
    for (let page = 0; page < pagesOf(q, 3, 8); page++) {
      const data = await getJson(ctx, `https://www.themuse.com/api/public/jobs?${isSoftware(q.titles) ? `category=${enc('Software Engineering')}&` : ''}location=${enc('Flexible / Remote')}&page=${page}&descending=true${key}`);
      for (const j of data.results ?? []) {
        const locs: string[] = (j.locations ?? []).map((l: any) => l.name).filter(Boolean);
        const remote = locs.some((l) => /remote|flexible/i.test(l)) ? true : null;
        out.push({ externalId: String(j.id), url: j.refs?.landing_page ?? null, title: j.name, company: j.company?.name ?? null, location: locs.join('; ') || null, remote, description: clip(stripHtml(j.contents ?? '')), employmentType: j.type ?? null, postedAt: dateOrNull(j.publication_date) });
      }
      if (page + 1 >= (data.page_count ?? 0)) break;
    }
    return out.filter((j) => titleRelevant(j.title, q.titles)).slice(0, q.limit * 3);
  },
  async healthCheck(ctx) {
    const d = await getJson(ctx, `https://www.themuse.com/api/public/jobs?category=${enc('Software Engineering')}&page=0`);
    return { ok: Array.isArray(d.results), detail: `${d.total ?? d.results?.length ?? 0} software jobs listed` };
  },
};

export const workingNomads: JobSourceAdapter = {
  info: {
    key: 'workingnomads',
    label: 'Working Nomads',
    access: 'public_api',
    website: 'https://www.workingnomads.com/api/exposed_jobs/',
    description: 'Curated remote jobs, public JSON export.',
    authentication: 'None',
    credentials: [],
    rateLimit: 'One request per run.',
    freeTier: 'Free.',
    terms: 'Link to the original job; credit Working Nomads.',
    coverage: 'International remote (tier 6); Remote India when the listing says so.',
  },
  async search(q, ctx) {
    const data = await getJson(ctx, 'https://www.workingnomads.com/api/exposed_jobs/');
    const out: RawJob[] = [];
    for (const j of Array.isArray(data) ? data : []) {
      if (isSoftware(q.titles) && !/develop|engineer|program/i.test(`${j.category_name} ${j.title}`)) continue;
      out.push({ externalId: j.url, url: j.url, title: j.title, company: j.company_name ?? null, location: j.location ? `Remote - ${j.location}` : 'Remote', remote: true, description: clip(stripHtml(j.description ?? '')), tags: String(j.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean), postedAt: dateOrNull(j.pub_date) });
    }
    return out.filter((j) => titleRelevant(j.title, q.titles)).slice(0, q.limit * 3);
  },
  async healthCheck(ctx) {
    const d = await getJson(ctx, 'https://www.workingnomads.com/api/exposed_jobs/');
    return { ok: Array.isArray(d), detail: `${Array.isArray(d) ? d.length : 0} listings` };
  },
};

const WWR_FEEDS = ['https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss', 'https://weworkremotely.com/categories/remote-back-end-programming-jobs.rss', 'https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss'];

export const weWorkRemotely: JobSourceAdapter = {
  info: {
    key: 'weworkremotely',
    label: 'We Work Remotely',
    access: 'feed',
    website: 'https://weworkremotely.com/remote-job-rss-feed',
    description: 'Official RSS feeds of remote jobs: three for developers, or the feed of all jobs for other professions.',
    authentication: 'None',
    credentials: [],
    rateLimit: 'One request per feed per run.',
    freeTier: 'Free.',
    terms: 'RSS is offered for reading; CareerOS stores the link and summary and links back.',
    coverage: 'International remote (tier 6); Remote India when the region says so.',
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    for (const f of isSoftware(q.titles) ? WWR_FEEDS : ['https://weworkremotely.com/remote-jobs.rss']) {
      for (const it of parseRss(await getText(ctx, f))) {
        const [company, ...rest] = it.title.split(':');
        const region = it.description.match(/Headquarters:\s*([^\n]+)/i)?.[1] ?? null;
        out.push({ externalId: it.guid ?? it.link, url: it.link, title: (rest.length ? rest.join(':') : it.title).trim(), company: rest.length ? company.trim() : null, location: region ? `Remote (HQ ${region.trim().slice(0, 80)})` : 'Remote', remote: true, description: it.description, postedAt: dateOrNull(it.pubDate) });
      }
    }
    return out.filter((j) => titleRelevant(j.title, q.titles)).slice(0, q.limit * 3);
  },
  async healthCheck(ctx) {
    const n = parseRss(await getText(ctx, WWR_FEEDS[0])).length;
    return { ok: n > 0, detail: `${n} items in the full-stack feed` };
  },
};

export const bundesagentur: JobSourceAdapter = {
  info: {
    key: 'bundesagentur',
    label: 'Bundesagentur für Arbeit (Germany)',
    access: 'public_api',
    website: 'https://jobsuche.api.bund.dev',
    description: 'Germany’s federal employment agency job search. Read-only public API.',
    authentication: 'Public client key published in the API documentation',
    credentials: [],
    rateLimit: 'Unpublished; CareerOS makes at most 2 requests in a scan, 4 in a research.',
    freeTier: 'Free.',
    terms: 'Public data of the Bundesagentur für Arbeit. Link to the original listing; many roles require German and EU work authorisation.',
    coverage: 'International onsite (tier 8, opt-in) and remote roles in Germany.',
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    for (const was of keywords(q.titles).slice(0, 2)) {
      for (let page = 1; page <= pagesOf(q, 1, 2); page++) {
      const d = await getJson(ctx, `https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobs?was=${enc(phrase(was))}&size=50&page=${page}&angebotsart=1`, { headers: { 'X-API-Key': 'jobboerse-jobsuche' } });
      for (const j of d.stellenangebote ?? []) {
        const loc = [j.arbeitsort?.ort, j.arbeitsort?.region, j.arbeitsort?.land].filter(Boolean).join(', ');
        out.push({ externalId: j.refnr, url: j.externeUrl ?? `https://www.arbeitsagentur.de/jobsuche/jobdetail/${enc(j.refnr)}`, title: j.titel ?? j.beruf, company: j.arbeitgeber ?? null, location: loc || null, remote: /homeoffice|remote/i.test(j.titel ?? '') ? true : null, country: 'de', description: [j.beruf, j.titel].filter(Boolean).join(' — '), postedAt: dateOrNull(j.aktuelleVeroeffentlichungsdatum ?? j.eintrittsdatum) });
      }
      if ((d.stellenangebote ?? []).length < 50) break;
      }
    }
    return out.slice(0, q.limit * 3);
  },
  async healthCheck(ctx) {
    const d = await getJson(ctx, 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobs?was=developer&size=1', { headers: { 'X-API-Key': 'jobboerse-jobsuche' } });
    return { ok: d.maxErgebnisse !== undefined || Array.isArray(d.stellenangebote), detail: `${d.maxErgebnisse ?? '?'} developer listings` };
  },
};

// ---------------------------------------------------------------------------------------------
// Free key
// ---------------------------------------------------------------------------------------------

export const findwork: JobSourceAdapter = {
  info: {
    key: 'findwork',
    label: 'Findwork.dev',
    access: 'api_key',
    website: 'https://findwork.dev/developers/',
    description: 'Developer jobs aggregated from many boards, with a remote filter.',
    authentication: 'Authorization: Token <key>',
    credentials: [{ key: 'apiKey', label: 'API token', secret: true }],
    rateLimit: 'Free tier rate-limited; CareerOS makes at most 3 requests in a scan, 9 in a research.',
    freeTier: 'Free token after sign-up.',
    terms: 'Link to the original listing.',
    coverage: 'International remote (tier 6) and onsite worldwide.',
  },
  async search(q, ctx) {
    if (!ctx.credentials.apiKey) throw new HttpError(401, 'Findwork token missing');
    const out: RawJob[] = [];
    for (const kw of keywords(q.titles).slice(0, 3)) {
      for (let page = 1; page <= pagesOf(q, 1, 3); page++) {
      const d = await getJson(ctx, `https://findwork.dev/api/jobs/?search=${enc(kw)}&remote=true&sort_by=date&page=${page}`, { headers: { authorization: `Token ${ctx.credentials.apiKey}` } });
      for (const j of d.results ?? []) {
        out.push({ externalId: String(j.id), url: j.url, title: j.role, company: j.company_name ?? null, location: j.location || (j.remote ? 'Remote' : null), remote: j.remote === true ? true : null, description: clip(stripHtml(j.text ?? '')), employmentType: j.employment_type ?? null, tags: j.keywords ?? [], postedAt: dateOrNull(j.date_posted) });
      }
      if (!d.next) break;
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    if (!ctx.credentials.apiKey) return { ok: false, detail: 'Needs API token' };
    await getJson(ctx, 'https://findwork.dev/api/jobs/?search=react', { headers: { authorization: `Token ${ctx.credentials.apiKey}` } });
    return { ok: true, detail: 'Token accepted' };
  },
};

export const reed: JobSourceAdapter = {
  info: {
    key: 'reed',
    label: 'Reed (UK)',
    access: 'api_key',
    website: 'https://www.reed.co.uk/developers/jobseeker',
    description: 'UK job search API.',
    authentication: 'HTTP Basic with your API key as the username',
    credentials: [{ key: 'apiKey', label: 'API key', secret: true }],
    rateLimit: 'Per Reed’s developer terms; CareerOS makes at most 3 requests in a scan, 9 in a research.',
    freeTier: 'Free key after registration.',
    terms: 'Reed jobseeker API terms: link to the job on Reed.',
    coverage: 'UK onsite (tier 8, opt-in) and UK-based remote roles.',
  },
  async search(q, ctx) {
    if (!ctx.credentials.apiKey) throw new HttpError(401, 'Reed key missing');
    const auth = `Basic ${Buffer.from(`${ctx.credentials.apiKey}:`).toString('base64')}`;
    const out: RawJob[] = [];
    for (const kw of keywords(q.titles).slice(0, 3)) {
      for (let page = 0; page < pagesOf(q, 1, 3); page++) {
      const d = await getJson(ctx, `https://www.reed.co.uk/api/1.0/search?keywords=${enc(phrase(kw))}&resultsToTake=50&resultsToSkip=${page * 50}`, { headers: { authorization: auth } });
      for (const j of d.results ?? []) {
        const [dd, mm, yy] = String(j.date ?? '').split('/');
        out.push({ externalId: String(j.jobId), url: j.jobUrl, title: j.jobTitle, company: j.employerName ?? null, location: j.locationName ? `${j.locationName}, UK` : null, remote: /remote/i.test(`${j.jobTitle} ${j.locationName}`) ? true : null, country: 'gb', description: clip(stripHtml(j.jobDescription ?? '')), salaryText: j.minimumSalary ? `GBP ${j.minimumSalary}-${j.maximumSalary ?? ''}` : null, postedAt: yy ? dateOrNull(`${yy}-${mm}-${dd}`) : null, expiresAt: null });
      }
      if ((d.results ?? []).length < 50) break;
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    if (!ctx.credentials.apiKey) return { ok: false, detail: 'Needs API key' };
    await getJson(ctx, 'https://www.reed.co.uk/api/1.0/search?keywords=developer&resultsToTake=1', { headers: { authorization: `Basic ${Buffer.from(`${ctx.credentials.apiKey}:`).toString('base64')}` } });
    return { ok: true, detail: 'Key accepted' };
  },
};

export const usajobs: JobSourceAdapter = {
  info: {
    key: 'usajobs',
    label: 'USAJobs (US federal)',
    access: 'api_key',
    website: 'https://developer.usajobs.gov',
    description: 'US federal government jobs. Most require US citizenship; enable only if that applies to you.',
    authentication: 'Authorization-Key header; User-Agent must be the email you registered (you enter it; it is sent only to USAJobs)',
    credentials: [
      { key: 'apiKey', label: 'API key', secret: true },
      { key: 'email', label: 'Registered email', secret: false },
    ],
    rateLimit: 'Per USAJobs terms; CareerOS makes at most 2 requests in a scan, 6 in a research.',
    freeTier: 'Free key after registration.',
    terms: 'USAJobs API terms of service.',
    coverage: 'US onsite (tier 8) and US federal remote roles.',
  },
  async search(q, ctx) {
    const { apiKey, email } = ctx.credentials;
    if (!apiKey || !email) throw new HttpError(401, 'USAJobs key and email missing');
    const out: RawJob[] = [];
    for (const kw of keywords(q.titles).slice(0, 2)) {
      for (let page = 1; page <= pagesOf(q, 1, 3); page++) {
      const d = await getJson(ctx, `https://data.usajobs.gov/api/search?Keyword=${enc(phrase(kw))}&ResultsPerPage=50&Page=${page}`, { headers: { 'Authorization-Key': apiKey, 'User-Agent': email, Host: 'data.usajobs.gov' } });
      for (const item of d.SearchResult?.SearchResultItems ?? []) {
        const j = item.MatchedObjectDescriptor ?? {};
        const pay = j.PositionRemuneration?.[0];
        out.push({ externalId: String(j.PositionID ?? item.MatchedObjectId), url: j.PositionURI ?? null, applyUrl: j.ApplyURI?.[0] ?? null, title: j.PositionTitle, company: j.OrganizationName ?? null, location: j.PositionLocationDisplay ?? null, remote: /remote/i.test(j.PositionLocationDisplay ?? '') ? true : null, country: 'us', description: clip(stripHtml(j.UserArea?.Details?.JobSummary ?? j.QualificationSummary ?? '')), salaryText: pay ? `USD ${pay.MinimumRange}-${pay.MaximumRange} ${pay.Description ?? ''}`.trim() : null, postedAt: dateOrNull(j.PublicationStartDate), expiresAt: dateOrNull(j.ApplicationCloseDate) });
      }
      if ((d.SearchResult?.SearchResultItems ?? []).length < 50) break;
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    const { apiKey, email } = ctx.credentials;
    if (!apiKey || !email) return { ok: false, detail: 'Needs API key and registered email' };
    await getJson(ctx, 'https://data.usajobs.gov/api/search?Keyword=developer&ResultsPerPage=1', { headers: { 'Authorization-Key': apiKey, 'User-Agent': email, Host: 'data.usajobs.gov' } });
    return { ok: true, detail: 'Key accepted' };
  },
};

// ---------------------------------------------------------------------------------------------
// More company boards (public per-company APIs). Companies are added by you or auto-discovered.
// ---------------------------------------------------------------------------------------------

function board(info: Omit<JobSourceAdapter['info'], 'access' | 'credentials' | 'freeTier' | 'authentication'> & { help: string }, fetchBoard: (slug: string, ctx: AdapterContext) => Promise<RawJob[]>, probe: (slug: string, ctx: AdapterContext) => Promise<unknown>): JobSourceAdapter {
  const { help, ...rest } = info;
  return {
    info: { ...rest, access: 'company_board', credentials: [], freeTier: 'Free.', authentication: 'None for public job listings', options: [{ key: 'companies', label: 'Companies', help }] },
    async search(q, ctx) {
      const out: RawJob[] = [];
      for (const c of companyList(ctx)) out.push(...(await fetchBoard(c, ctx)));
      return out.filter((j) => titleRelevant(j.title, q.titles));
    },
    async healthCheck(ctx) {
      const list = companyList(ctx);
      if (!list.length) return { ok: false, detail: 'Add at least one company' };
      await probe(list[0], ctx);
      return { ok: true, detail: `"${list[0]}" reachable` };
    },
  };
}

export const workable = board(
  { key: 'workable', label: 'Workable job boards', website: 'https://apply.workable.com', description: 'Public job widget API for companies on Workable.', rateLimit: 'One request per company per run.', terms: 'Public listings; link to the company’s Workable page.', coverage: 'Companies you follow (any tier).', help: 'Comma-separated account slugs (the part after apply.workable.com/)' },
  async (c, ctx) => {
    const d = await getJson(ctx, `https://apply.workable.com/api/v1/widget/accounts/${enc(c)}?details=true`);
    return (d.jobs ?? []).map((j: any): RawJob => ({ externalId: `${c}:${j.shortcode}`, url: j.url ?? j.shortlink, applyUrl: j.application_url ?? null, title: j.title, company: d.name ?? c, location: [j.city, j.state, j.country].filter(Boolean).join(', ') || null, remote: j.telecommuting === true ? true : null, country: j.country_code ?? null, description: clip(stripHtml(j.description ?? '')), employmentType: j.employment_type ?? null, postedAt: dateOrNull(j.published_on ?? j.created_at) }));
  },
  (c, ctx) => getJson(ctx, `https://apply.workable.com/api/v1/widget/accounts/${enc(c)}`),
);

export const smartRecruiters = board(
  { key: 'smartrecruiters', label: 'SmartRecruiters job boards', website: 'https://developers.smartrecruiters.com/docs/posting-api', description: 'Public Posting API for companies on SmartRecruiters.', rateLimit: 'One request per company per run.', terms: 'Public Posting API; link to the posting.', coverage: 'Companies you follow (any tier).', help: 'Comma-separated company identifiers (the part after jobs.smartrecruiters.com/)' },
  async (c, ctx) => {
    const content: any[] = [];
    for (let page = 0; page < 3; page++) {
      const d = await getJson(ctx, `https://api.smartrecruiters.com/v1/companies/${enc(c)}/postings?limit=100&offset=${page * 100}`);
      content.push(...(d.content ?? []));
      if ((d.content ?? []).length < 100) break;
    }
    return content.map((j: any): RawJob => ({ externalId: `${c}:${j.id}`, url: `https://jobs.smartrecruiters.com/${enc(c)}/${enc(j.id)}`, title: j.name, company: j.company?.name ?? c, location: [j.location?.city, j.location?.region, j.location?.country?.toUpperCase?.()].filter(Boolean).join(', ') || null, remote: j.location?.remote === true ? true : null, country: j.location?.country ?? null, description: [j.function?.label, j.experienceLevel?.label, j.department?.label].filter(Boolean).join(' · '), employmentType: j.typeOfEmployment?.label ?? null, postedAt: dateOrNull(j.releasedDate) }));
  },
  (c, ctx) => getJson(ctx, `https://api.smartrecruiters.com/v1/companies/${enc(c)}/postings?limit=1`),
);

export const recruitee = board(
  { key: 'recruitee', label: 'Recruitee job boards', website: 'https://docs.recruitee.com/reference/offers', description: 'Public careers-site API for companies on Recruitee.', rateLimit: 'One request per company per run.', terms: 'Public careers-site data; link to the company page.', coverage: 'Companies you follow (any tier).', help: 'Comma-separated subdomains (the part before .recruitee.com)' },
  async (c, ctx) => {
    const d = await getJson(ctx, `https://${enc(c)}.recruitee.com/api/offers/`);
    return (d.offers ?? []).map((j: any): RawJob => ({ externalId: `${c}:${j.id}`, url: j.careers_url, applyUrl: j.careers_apply_url ?? null, title: j.title, company: j.company_name ?? c, location: j.location || [j.city, j.country].filter(Boolean).join(', ') || null, remote: j.remote === true ? true : null, country: j.country_code ?? null, description: clip(stripHtml(`${j.description ?? ''}\n${j.requirements ?? ''}`)), employmentType: j.employment_type_code ?? null, postedAt: dateOrNull(j.published_at ?? j.created_at) }));
  },
  (c, ctx) => getJson(ctx, `https://${enc(c)}.recruitee.com/api/offers/`),
);

/** Parse Personio's public XML feed (positions). */
export function parsePersonioXml(xml: string, slug: string): RawJob[] {
  const tag = (b: string, n: string) => b.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`))?.[1]?.replace(/^<!\[CDATA\[|\]\]>$/g, '').trim() ?? null;
  return [...xml.matchAll(/<position>([\s\S]*?)<\/position>/g)].map((m) => {
    const b = m[1];
    const id = tag(b, 'id');
    const descs = [...b.matchAll(/<jobDescription>([\s\S]*?)<\/jobDescription>/g)].map((d) => stripHtml(tag(d[1], 'value') ?? '')).join('\n');
    return { externalId: `${slug}:${id}`, url: `https://${slug}.jobs.personio.de/job/${id}`, title: stripHtml(tag(b, 'name') ?? ''), company: tag(b, 'subcompany') ?? slug, location: tag(b, 'office'), remote: /remote/i.test(tag(b, 'office') ?? '') ? true : null, description: clip(descs), employmentType: tag(b, 'employmentType'), postedAt: dateOrNull(tag(b, 'createdAt')) };
  });
}

export const personio = board(
  { key: 'personio', label: 'Personio job boards', website: 'https://developer.personio.de/docs/retrieving-open-job-positions', description: 'Public XML feed of open positions for companies on Personio.', rateLimit: 'One request per company per run.', terms: 'Public careers-page data; link to the company page.', coverage: 'Companies you follow (often Germany/EU).', help: 'Comma-separated subdomains (the part before .jobs.personio.de)' },
  async (c, ctx) => parsePersonioXml(await getText(ctx, `https://${enc(c)}.jobs.personio.de/xml`), c),
  (c, ctx) => getText(ctx, `https://${enc(c)}.jobs.personio.de/xml`),
);

/** Projects of Freelancer.com through its official API, with a token of your own account. */
const FREELANCER = 'https://www.freelancer.com/api';
const freelancerJson = (ctx: AdapterContext, path: string) => {
  if (!ctx.credentials.token) throw new HttpError(401, 'Freelancer.com access token missing');
  return getJson(ctx, `${FREELANCER}/${path}`, { headers: { 'freelancer-oauth-v1': ctx.credentials.token } });
};

/** One project as a listing, or null when it takes no bids any more. */
export function freelancerProject(p: any): RawJob | null {
  if (!p?.id || !p.title || !p.seo_url || p.status !== 'active' || (p.frontend_project_status && p.frontend_project_status !== 'open') || p.deleted) return null;
  const skills = (p.jobs ?? []).map((j: any) => String(j?.name ?? '')).filter(Boolean).slice(0, 20);
  const [min, max, code] = [p.budget?.minimum, p.budget?.maximum, p.currency?.code];
  const hourly = p.type === 'hourly';
  const amount = code && min != null ? `${code} ${min}${max != null && max !== min ? ` - ${max}` : max == null ? '+' : ''}` : null;
  const start = p.time_submitted ? new Date(p.time_submitted * 1000) : null;
  const place = p.local ? [p.location?.city, p.location?.country?.name].filter(Boolean).join(', ') || null : null;
  return {
    externalId: String(p.id), url: `https://www.freelancer.com/projects/${p.seo_url}`, title: stripHtml(p.title), company: null, location: place, remote: p.local ? null : true, country: null,
    description: [p.description || p.preview_description || '', skills.length ? `Skills named by the client: ${skills.join(', ')}` : ''].filter(Boolean).join('\n\n'),
    postedAt: start, expiresAt: start && p.bidperiod ? new Date(+start + p.bidperiod * 86400_000) : null, kind: 'freelance', tags: skills,
    // Only an hourly rate can be compared with other pay. A fixed price is for the whole project.
    salaryText: amount && hourly ? `${amount} per hour` : null, budget: amount ? `${amount} ${hourly ? 'per hour' : 'fixed price'}` : null,
  };
}

export const freelancer: JobSourceAdapter = {
  info: {
    key: 'freelancer', label: 'Freelancer.com', access: 'api_key', website: 'https://www.freelancer.com',
    description: 'Open projects that name your skills, through the official Freelancer.com API. You bid on Freelancer.com yourself.',
    authentication: 'Access token of your own Freelancer.com account (accounts.freelancer.com/settings/develop)',
    credentials: [{ key: 'token', label: 'Access token', secret: true }],
    rateLimit: '200 requests a minute and 1,000 an hour. CareerOS makes at most 4 in a scan, 7 in a research.', freeTier: 'Free with a Freelancer.com account.',
    terms: 'The Freelancer.com API terms apply to your token: only for your own use, no passing on, and a copy is refreshed or removed within 24 hours. CareerOS asks about each project again and removes what it could not confirm for a day.',
    coverage: 'Freelance projects worldwide, remote and local.',
    optIn: true, keepHours: 24, searchUrl: (t) => `https://www.freelancer.com/jobs/?keyword=${enc(t)}`,
    options: [{ key: 'languages', label: 'Languages', help: 'Two letters each, separated by commas. Default: en' }],
  },
  async search(q, ctx) {
    if (!q.includeFreelance) return [];
    const languages = String(ctx.options.languages ?? '').toLowerCase().match(/\b[a-z]{2}\b/g) ?? ['en'];
    const found = new Map<string, RawJob>();
    const take = (d: any) => { for (const p of d?.result?.projects ?? []) { const j = freelancerProject(p); if (j) found.set(j.externalId!, j); } };
    const size = 50;
    for (const kw of keywords(q.titles).slice(0, 3)) {
      for (let page = 0; page < pagesOf(q, 1, 2); page++) {
        const d = await freelancerJson(ctx, `projects/0.1/projects/active/?${new URLSearchParams([['query', kw === 'node' ? 'node.js' : kw], ['limit', String(size)], ['offset', String(page * size)], ['sort_field', 'time_submitted'], ['full_description', 'true'], ['job_details', 'true'], ...languages.slice(0, 5).map((l): [string, string] => ['languages[]', l])])}`);
        take(d);
        if ((d?.result?.projects ?? []).length < size) break;
      }
    }
    const again = (q.known ?? []).filter((id) => /^\d+$/.test(id) && !found.has(id)).slice(0, 100);
    if (again.length) take(await freelancerJson(ctx, `projects/0.1/projects/?${new URLSearchParams([...again.map((id): [string, string] => ['projects[]', id]), ['full_description', 'true'], ['job_details', 'true']])}`));
    return [...found.values()];
  },
  async healthCheck(ctx) {
    if (!ctx.credentials.token) return { ok: false, detail: 'Needs your access token' };
    // The list of projects also answers without a valid token, so it proves nothing. Your own account does.
    const d = await freelancerJson(ctx, 'users/0.1/self/');
    return d?.result?.id ? { ok: true, detail: 'Token accepted by Freelancer.com' } : { ok: false, detail: 'Freelancer.com did not say whose token this is' };
  },
};

export const WORLDWIDE_ADAPTERS: JobSourceAdapter[] = [theMuse, workingNomads, weWorkRemotely, bundesagentur, findwork, reed, usajobs, freelancer, workable, smartRecruiters, recruitee, personio];
