import { fieldsFor, inField, stripHtml } from '@careeros/shared';

/** Normalised result every adapter returns. Missing data stays null; nothing is invented. */
export interface RawJob {
  externalId: string | null;
  url: string | null;
  applyUrl?: string | null;
  title: string;
  company: string | null;
  location: string | null;
  remote: boolean | null;
  country?: string | null;
  description: string;
  employmentType?: string | null;
  salaryText?: string | null;
  tags?: string[];
  postedAt: Date | null;
  expiresAt?: Date | null;
  kind?: 'job' | 'freelance' | 'contract' | 'hiring_post';
  authorName?: string | null;
  budget?: string | null;
  /** Set when this is a post by a person, not a formal listing: its own words and its author. It is read like any other post. */
  post?: { text: string; authorName: string | null; authorUrl: string | null; authorHeadline?: string | null; platform: string };
}

export interface SearchQuery {
  titles: string[];
  locations: string[];
  /** The user's home country (from location preferences); sources with country endpoints search it by city. */
  homeCountry?: { name: string; code: string };
  remote: boolean;
  limit: number;
  includeFreelance: boolean;
  /** How many pages of its answer to read at most, where a source has pages. Without it: what a normal scan reads. */
  pages?: number;
  /** Nothing older is wanted. Only some sources can use it. */
  since?: Date | null;
  /** Numbers of listings that are in the list already, for a source whose listings must be looked at again (`keepHours`). */
  known?: string[];
  /** Aborted when you cancel the search. */
  signal?: AbortSignal;
}

export type SourceAccess = 'public_api' | 'api_key' | 'company_board' | 'feed' | 'mcp' | 'manual';

export interface SourceInfo {
  key: string;
  label: string;
  access: SourceAccess;
  website: string;
  description: string;
  authentication: string;
  credentials: Array<{ key: string; label: string; secret: boolean; /** Works without it, too. */ optional?: boolean }>;
  rateLimit: string;
  freeTier: string;
  terms: string;
  coverage: string;
  /** Switched on by the user only, never together with the open job sites. */
  optIn?: boolean;
  /** Asked only by a research, never by a planned scan of the sources. */
  researchOnly?: boolean;
  /** The terms of the source allow a copy for this many hours only. A listing it did not confirm since then is removed, and its text never goes to an AI service. */
  keepHours?: number;
  /** Has addresses the user typed, so every request is checked against private networks. */
  guarded?: boolean;
  /** Manual sources: how the user can still use the platform. */
  manualWorkflow?: string;
  searchUrl?: (title: string, location: string) => string;
  options?: Array<{ key: string; label: string; help: string }>;
}

export interface AdapterContext {
  credentials: Record<string, string>;
  options: Record<string, any>;
  fetch: typeof fetch;
  /** Honest, identifying user agent configured by the deployment. */
  userAgent?: string;
  /** Aborted when you cancel. Every request of the source ends with it. */
  signal?: AbortSignal;
  /** Web search only: reads a public page under its rules (robots.txt, no private address). */
  readPage?: (url: string) => Promise<string>;
  /** Web search only: sites CareerOS never reads. */
  closedSite?: (host: string) => boolean;
  /** Web search only: addresses to show, not to store. */
  onLinks?: (links: Array<{ url: string; host: string; why: string }>) => void;
}

export const DEFAULT_USER_AGENT = 'CareerOS/0.2 (personal job search assistant)';

export interface JobSourceAdapter {
  info: SourceInfo;
  search(q: SearchQuery, ctx: AdapterContext): Promise<RawJob[]>;
  healthCheck(ctx: AdapterContext): Promise<{ ok: boolean; detail: string }>;
}

class HttpError extends Error {
  constructor(
    public status: number,
    msg: string,
  ) {
    super(msg);
  }
}

/** A readable reason for a failed request. Bot-protection pages are named, never worked around. */
export async function describeFailure(res: Response, url: string): Promise<string> {
  const host = new URL(url).host;
  const body = (await res.text().catch(() => '')).slice(0, 2000);
  if (/just a moment|cf-challenge|captcha|attention required/i.test(body) || res.headers.get('cf-mitigated')) return `HTTP ${res.status} from ${host}: blocked by the site's bot protection. CareerOS does not bypass it; use the site manually or another source.`;
  if (res.status === 429) return `HTTP 429 from ${host}: rate limited. The source will be retried later.`;
  if (res.status === 403 && !body.trim()) return `HTTP 403 from ${host}: access refused (the provider may block this server's network).`;
  return `HTTP ${res.status} from ${host}${((t) => (t ? `: ${t}` : ""))(body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160))}`;
}

/** Twenty seconds for each request, or until you cancel. */
const until = (ctx: AdapterContext) => (ctx.signal ? AbortSignal.any([ctx.signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000));
/** How many pages to read: what a research asks for, but never more than the source is asked to bear. */
export const pagesOf = (q: SearchQuery, normal: number, most: number) => Math.min(most, Math.max(normal, q.pages ?? normal));

export async function getJson(ctx: AdapterContext, url: string, init: RequestInit = {}): Promise<any> {
  const res = await ctx.fetch(url, {
    ...init,
    headers: { 'user-agent': ctx.userAgent ?? DEFAULT_USER_AGENT, accept: 'application/json', ...(init.headers ?? {}) },
    signal: until(ctx),
  });
  if (!res.ok) throw new HttpError(res.status, await describeFailure(res, url));
  return res.json();
}

export async function getText(ctx: AdapterContext, url: string): Promise<string> {
  const res = await ctx.fetch(url, { headers: { 'user-agent': ctx.userAgent ?? DEFAULT_USER_AGENT, accept: 'application/rss+xml, application/xml, text/xml, */*' }, signal: until(ctx) });
  if (!res.ok) throw new HttpError(res.status, await describeFailure(res, url));
  return res.text();
}

export const dateOrNull = (v: unknown): Date | null => {
  if (v === null || v === undefined || v === '') return null;
  const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return isNaN(d.getTime()) ? null : d;
};

const RELEVANT = /(full[\s-]?stack|front[\s-]?end|back[\s-]?end|react|node|javascript|typescript|software|developer|engineer|mern|\bnest(js)?\b|\bapis?\b|\bweb|\b(ai|ml|llms?|saas)\b)/i;
const enc = encodeURIComponent;
const TITLE_STOP = new Set(['senior', 'junior', 'jr', 'sr', 'lead', 'principal', 'staff', 'associate', 'intern', 'head', 'remote', 'the', 'and', 'of', 'for', 'with', 'in', 'mid', 'level', 'ii', 'iii', 'i']);
const titleWords = (t: string) => t.toLowerCase().split(/[^a-z0-9.+#]+/).filter((w) => w.length > 1 && !TITLE_STOP.has(w));
export const isSoftware = (titles: string[]) => !titles.length || fieldsFor(titles).some((f) => f.key === 'software');

/**
 * Is a listing worth keeping for these target titles? Software targets (or none) use the long-standing developer filter;
 * other professions keep listings in the same field as their targets, or sharing a title word with them.
 */
export const titleRelevant = (t: string, titles: string[] = []) => {
  if (isSoftware(titles) && RELEVANT.test(t)) return true;
  const fields = fieldsFor(titles).filter((f) => f.key !== 'software');
  if (fields.some((f) => inField(f, t))) return true;
  const words = new Set(titles.flatMap(titleWords));
  return titles.length > 0 && !isSoftware(titles) && titleWords(t).some((w) => words.has(w));
};

/** Software keywords that sources search better with " developer" appended. */
export const SOFTWARE_KEYWORDS = new Set(['react', 'node', 'full stack', 'backend', 'nestjs', 'typescript', 'javascript', 'ai', 'developer']);

/** The words for a source without a remote or field filter: "react developer", but "nurse" stays "nurse". */
export const phrase = (kw: string) => (SOFTWARE_KEYWORDS.has(kw) && kw !== 'developer' ? `${kw} developer` : kw);

/** Search keywords from target titles: software titles map to stack words; any other title is searched as written. */
export const keywords = (titles: string[]) => {
  const words = new Set<string>();
  for (const t of titles) {
    const l = t.toLowerCase();
    const before = words.size;
    if (/react/.test(l)) words.add('react');
    if (/node/.test(l)) words.add('node');
    if (/full\s?stack|mern/.test(l)) words.add('full stack');
    if (/backend/.test(l)) words.add('backend');
    if (/nest/.test(l)) words.add('nestjs');
    if (/typescript/.test(l)) words.add('typescript');
    if (/javascript/.test(l)) words.add('javascript');
    if (/\bai\b|rag|agent/.test(l)) words.add('ai');
    if (words.size === before && !isSoftware([t])) words.add(titleWords(t).join(' ') || l.trim());
  }
  return words.size ? [...words] : isSoftware(titles) ? ['developer'] : titles.slice(0, 3).map((t) => t.toLowerCase());
};

// ---------------------------------------------------------------------------------------------
// Public APIs
// ---------------------------------------------------------------------------------------------

export const remotive: JobSourceAdapter = {
  info: {
    key: 'remotive',
    label: 'Remotive',
    access: 'public_api',
    website: 'https://remotive.com',
    description: 'Remote tech jobs, worldwide. Public JSON API.',
    authentication: 'None',
    credentials: [],
    rateLimit: 'Remotive asks clients to call the API at most a few times per day (max ~4 requests/day recommended).',
    freeTier: 'Free. Listings are delayed 24h vs. the website.',
    terms: 'Must link back to Remotive and credit it as the source. No redistribution to other job boards.',
    coverage: 'International remote (tier 6), some India-eligible remote (tier 5).',
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    for (const kw of keywords(q.titles).slice(0, 3)) {
      const data = await getJson(ctx, `https://remotive.com/api/remote-jobs?${isSoftware(q.titles) ? 'category=software-dev&' : ''}search=${encodeURIComponent(kw)}&limit=${Math.min(q.limit, 100)}`);
      for (const j of data.jobs ?? []) {
        out.push({
          externalId: String(j.id),
          url: j.url,
          title: j.title,
          company: j.company_name ?? null,
          location: j.candidate_required_location || 'Remote',
          remote: true,
          description: stripHtml(j.description),
          employmentType: j.job_type ?? null,
          salaryText: j.salary || null,
          tags: j.tags ?? [],
          postedAt: dateOrNull(j.publication_date),
        });
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    const d = await getJson(ctx, 'https://remotive.com/api/remote-jobs?limit=1');
    return { ok: Array.isArray(d.jobs), detail: `API reachable (${d['job-count'] ?? d.jobs?.length ?? 0} jobs listed)` };
  },
};

export const arbeitnow: JobSourceAdapter = {
  info: {
    key: 'arbeitnow',
    label: 'Arbeitnow',
    access: 'public_api',
    website: 'https://www.arbeitnow.com',
    description: 'Free job board API (mostly Europe, many remote roles).',
    authentication: 'None',
    credentials: [],
    rateLimit: 'Not published; CareerOS reads 3 pages in a scan and up to 6 in a research.',
    freeTier: 'Free.',
    terms: 'Attribution to Arbeitnow requested.',
    coverage: 'International remote (tier 6) and EU onsite (ignored unless remote).',
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    for (let page = 1; page <= pagesOf(q, 3, 6); page++) {
      const data = await getJson(ctx, `https://www.arbeitnow.com/api/job-board-api?page=${page}`);
      for (const j of data.data ?? []) {
        if (!j.remote || !titleRelevant(j.title, q.titles)) continue;
        out.push({ externalId: j.slug, url: j.url, title: j.title, company: j.company_name, location: j.location || 'Remote', remote: !!j.remote, description: stripHtml(j.description), employmentType: (j.job_types ?? [])[0] ?? null, tags: j.tags ?? [], postedAt: dateOrNull(j.created_at) });
      }
      if (!data.links?.next) break;
    }
    return out.slice(0, q.limit * 2);
  },
  async healthCheck(ctx) {
    const d = await getJson(ctx, 'https://www.arbeitnow.com/api/job-board-api?page=1');
    return { ok: Array.isArray(d.data), detail: `API reachable (${d.data?.length ?? 0} jobs on page 1)` };
  },
};

export const remoteok: JobSourceAdapter = {
  info: {
    key: 'remoteok',
    label: 'Remote OK',
    access: 'public_api',
    website: 'https://remoteok.com',
    description: 'Public JSON feed of remote jobs.',
    authentication: 'None (a descriptive User-Agent is sent).',
    credentials: [],
    rateLimit: 'Not published; CareerOS calls it once per run.',
    freeTier: 'Free.',
    terms: 'Remote OK terms require linking back to the original job URL and mentioning Remote OK as the source.',
    coverage: 'International remote (tier 6).',
  },
  async search(q, ctx) {
    const data: any[] = await getJson(ctx, 'https://remoteok.com/api');
    return data
      .filter((j) => j && j.id && j.position && titleRelevant(`${j.position} ${(j.tags ?? []).join(' ')}`, q.titles))
      .slice(0, q.limit * 2)
      .map((j) => ({
        externalId: String(j.id),
        url: j.url,
        applyUrl: j.apply_url ?? null,
        title: j.position,
        company: j.company ?? null,
        location: j.location || 'Remote',
        remote: true,
        description: stripHtml(j.description),
        salaryText: j.salary_min ? `$${j.salary_min}-${j.salary_max} / year` : null,
        tags: j.tags ?? [],
        postedAt: dateOrNull(j.epoch ?? j.date),
      }));
  },
  async healthCheck(ctx) {
    const d = await getJson(ctx, 'https://remoteok.com/api');
    return { ok: Array.isArray(d), detail: `Feed reachable (${Math.max(0, (d?.length ?? 1) - 1)} jobs)` };
  },
};

export const himalayas: JobSourceAdapter = {
  info: {
    key: 'himalayas',
    label: 'Himalayas',
    access: 'public_api',
    website: 'https://himalayas.app',
    description: 'Remote jobs API with location restrictions (useful to find India-eligible remote roles).',
    authentication: 'None',
    credentials: [],
    rateLimit: 'Max 20 results per request; CareerOS requests a few pages per run.',
    freeTier: 'Free.',
    terms: 'Must link back to Himalayas job pages; no re-hosting of listings on other job boards.',
    coverage: 'Remote India (tier 5) and international remote (tier 6).',
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    for (const kw of keywords(q.titles).slice(0, 3)) {
for (let page = 1; page <= pagesOf(q, 1, 3); page++) {
            const data = await getJson(ctx, `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(kw)}&limit=20&page=${page}`);
      for (const j of data.jobs ?? []) {
        const restrictions: string[] = j.locationRestrictions ?? [];
        out.push({
          externalId: j.guid ?? j.applicationLink,
          url: j.applicationLink ?? j.guid,
          title: j.title,
          company: j.companyName ?? null,
          location: restrictions.length ? `Remote - ${restrictions.join(', ')}` : 'Remote - Worldwide',
          remote: true,
          description: stripHtml(j.description ?? j.excerpt ?? ''),
          employmentType: j.employmentType ?? null,
          salaryText: j.minSalary ? `${j.currency ?? ''} ${j.minSalary}-${j.maxSalary}`.trim() : null,
          tags: j.categories ?? [],
          postedAt: dateOrNull(j.pubDate),
          expiresAt: dateOrNull(j.expiryDate),
        });
      }
      if ((data.jobs ?? []).length < 20) break;
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    const d = await getJson(ctx, 'https://himalayas.app/jobs/api?limit=1');
    return { ok: Array.isArray(d.jobs), detail: 'API reachable' };
  },
};

export const jobicy: JobSourceAdapter = {
  info: {
    key: 'jobicy',
    label: 'Jobicy',
    access: 'public_api',
    website: 'https://jobicy.com',
    description: 'Remote jobs API with geography filter (supports India / APAC).',
    authentication: 'None',
    credentials: [],
    rateLimit: 'Jobicy asks for no more than ~1 request per hour.',
    freeTier: 'Free.',
    terms: 'Attribution and link to the original listing required.',
    coverage: 'Remote India (tier 5), APAC and worldwide remote (tier 6).',
    options: [{ key: 'geo', label: 'Region filter', help: 'e.g. india, apac, anywhere (default: india)' }],
  },
  async search(q, ctx) {
    const geo = String(ctx.options.geo ?? 'india');
    const data = await getJson(ctx, `https://jobicy.com/api/v2/remote-jobs?count=50&geo=${encodeURIComponent(geo)}&${isSoftware(q.titles) ? 'industry=dev' : `tag=${enc(keywords(q.titles)[0]!)}`}`);
    return (data.jobs ?? []).map((j: any) => ({
      externalId: String(j.id),
      url: j.url,
      title: j.jobTitle,
      company: j.companyName ?? null,
      location: `Remote - ${j.jobGeo ?? geo}`,
      remote: true,
      description: stripHtml(j.jobDescription ?? j.jobExcerpt ?? ''),
      employmentType: Array.isArray(j.jobType) ? j.jobType[0] : (j.jobType ?? null),
      salaryText: j.annualSalaryMin ? `${j.salaryCurrency ?? ''} ${j.annualSalaryMin}-${j.annualSalaryMax}`.trim() : null,
      tags: [].concat(j.jobIndustry ?? []),
      postedAt: dateOrNull(j.pubDate),
    }));
  },
  async healthCheck(ctx) {
    const d = await getJson(ctx, 'https://jobicy.com/api/v2/remote-jobs?count=1');
    return { ok: Array.isArray(d.jobs), detail: 'API reachable' };
  },
};

// ---------------------------------------------------------------------------------------------
// Keyed APIs
// ---------------------------------------------------------------------------------------------

const ADZUNA_COUNTRIES = ['in', 'gb', 'us', 'ca', 'au', 'nz', 'sg', 'de', 'nl', 'fr', 'at', 'ch', 'be', 'es', 'it', 'pl', 'br', 'mx', 'za'];
const ADZUNA_CURRENCY: Record<string, string> = { in: 'INR', gb: 'GBP', us: 'USD', ca: 'CAD', au: 'AUD', nz: 'NZD', sg: 'SGD', de: 'EUR', nl: 'EUR', fr: 'EUR', at: 'EUR', be: 'EUR', es: 'EUR', it: 'EUR', ch: 'CHF', pl: 'PLN', br: 'BRL', mx: 'MXN', za: 'ZAR' };

export const adzuna: JobSourceAdapter = {
  info: {
    key: 'adzuna',
    label: 'Adzuna (India + worldwide)',
    access: 'api_key',
    website: 'https://developer.adzuna.com',
    description: 'Job search aggregator with country endpoints and location search (your priority areas in your home country).',
    authentication: 'app_id + app_key query parameters',
    credentials: [
      { key: 'appId', label: 'App ID', secret: false },
      { key: 'appKey', label: 'App key', secret: true },
    ],
    rateLimit: 'Free developer tier: limited calls per day/month (see your Adzuna dashboard).',
    freeTier: 'Free registration at developer.adzuna.com.',
    terms: 'Adzuna terms require attribution ("Jobs by Adzuna") and linking to Adzuna redirect URLs.',
    coverage: 'Your home country by city (tiers 1-5) plus up to 8 other countries you choose.',
    options: [{ key: 'countries', label: 'Countries', help: `Comma-separated Adzuna country codes (default "in"). Available: ${'in, gb, us, ca, au, nz, sg, de, nl, fr, at, ch, be, es, it, pl, br, mx, za'}` }],
  },
  async search(q, ctx) {
    const { appId, appKey } = ctx.credentials;
    if (!appId || !appKey) throw new HttpError(401, 'Adzuna credentials missing');
    const out: RawJob[] = [];
    const home = q.homeCountry?.code ?? 'in';
    const countries = String(ctx.options.countries || home)
      .toLowerCase()
      .split(/[\s,]+/)
      .filter((c) => ADZUNA_COUNTRIES.includes(c))
      .slice(0, 8);
    for (const country of countries) {
      // India: one query per priority location. Elsewhere: remote-friendly keyword search only.
      const locs: Array<string | null> = country === home ? (q.locations.length ? q.locations : [q.homeCountry?.name ?? 'India']).slice(0, 4) : [null];
      for (const where of locs) {
        for (const what of keywords(q.titles).slice(0, country === home ? 3 : 2)) {
          for (let page = 1; page <= pagesOf(q, 1, 3); page++) {
          const url = `https://api.adzuna.com/v1/api/jobs/${country}/search/${page}?app_id=${encodeURIComponent(appId)}&app_key=${encodeURIComponent(appKey)}&results_per_page=${Math.min(q.limit, 50)}&what=${encodeURIComponent(what + (SOFTWARE_KEYWORDS.has(what) ? ' developer' : '') + (country === home ? '' : ' remote'))}${where ? `&where=${encodeURIComponent(where)}` : ''}&content-type=application/json&max_days_old=30`;
          const data = await getJson(ctx, url);
          for (const j of data.results ?? []) {
            const cur = ADZUNA_CURRENCY[country] ?? '';
            out.push({
              externalId: `${country}:${j.id}`,
              url: j.redirect_url,
              title: stripHtml(j.title),
              company: j.company?.display_name ?? null,
              location: j.location?.display_name ?? where,
              remote: /\bremote\b/i.test(`${j.title} ${j.description}`) ? true : null,
              country,
              description: stripHtml(j.description),
              employmentType: j.contract_time ?? j.contract_type ?? null,
              salaryText: j.salary_min ? `${cur} ${Math.round(j.salary_min)}-${Math.round(j.salary_max)} / year${j.salary_is_predicted === '1' ? ' (estimated by Adzuna)' : ''}` : null,
              postedAt: dateOrNull(j.created),
            });
          }
          if ((data.results ?? []).length < Math.min(q.limit, 50)) break;
          }
        }
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    const { appId, appKey } = ctx.credentials;
    if (!appId || !appKey) return { ok: false, detail: 'Needs App ID and App key' };
    await getJson(ctx, `https://api.adzuna.com/v1/api/jobs/in/search/1?app_id=${encodeURIComponent(appId)}&app_key=${encodeURIComponent(appKey)}&results_per_page=1&what=developer`);
    return { ok: true, detail: 'Credentials accepted' };
  },
};

/** Jooble gives a key for one country, and the key works at the address of that country only: jooble.org is the United States, in.jooble.org India. */
export function joobleSite(country: unknown): string {
  const c = String(country ?? '').trim().toLowerCase();
  const code = /^[a-z]{2}$/.test(c) ? c : 'in';
  return code === 'us' ? 'jooble.org' : `${code === 'gb' ? 'uk' : code}.jooble.org`;
}

export const jooble: JobSourceAdapter = {
  info: {
    key: 'jooble',
    label: 'Jooble',
    access: 'api_key',
    website: 'https://in.jooble.org/api/about',
    description: 'Job aggregator API with India coverage and keyword + location search.',
    authentication: 'API key in the URL path (POST https://in.jooble.org/api/{key} for India). Each country has its own address and its own key',
    credentials: [{ key: 'apiKey', label: 'API key', secret: true }],
    rateLimit: '100 requests a day for each key. CareerOS makes at most 4 in a scan, 12 in a research.',
    freeTier: 'Free key by email, after the form on the Jooble site of your country (in.jooble.org/api/about for India).',
    terms: 'Attribution to Jooble; use Jooble links.',
    coverage: 'Cities of your home country and remote (tiers 1-5).',
    options: [{ key: 'country', label: 'Country of your key', help: 'Two letters, for example in, us, gb or de. Default: your home country. A key from one country is not accepted for another.' }],
  },
  async search(q, ctx) {
    const key = ctx.credentials.apiKey;
    if (!key) throw new HttpError(401, 'Jooble API key missing');
    const site = joobleSite(ctx.options.country || q.homeCountry?.code);
    const out: RawJob[] = [];
    for (const location of (q.locations.length ? q.locations : [q.homeCountry?.name ?? 'India']).slice(0, 4)) {
      for (let page = 1; page <= pagesOf(q, 1, 3); page++) {
      const data = await getJson(ctx, `https://${site}/api/${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ keywords: keywords(q.titles).slice(0, 3).join(' '), location, page: String(page) }),
      });
      for (const j of data.jobs ?? []) {
        out.push({ externalId: String(j.id), url: j.link, title: stripHtml(j.title), company: j.company || null, location: j.location || location, remote: /remote/i.test(`${j.title} ${j.location}`) || null, country: q.homeCountry?.code ?? 'in', description: stripHtml(j.snippet ?? ''), employmentType: j.type || null, salaryText: j.salary || null, postedAt: dateOrNull(j.updated) });
      }
      if (!(data.jobs ?? []).length) break;
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    if (!ctx.credentials.apiKey) return { ok: false, detail: 'Needs API key' };
    const site = joobleSite(ctx.options.country);
    await getJson(ctx, `https://${site}/api/${encodeURIComponent(ctx.credentials.apiKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keywords: 'developer', location: 'Remote' }) });
    return { ok: true, detail: `Key accepted by ${site}` };
  },
};

// ---------------------------------------------------------------------------------------------
// Company boards (public per-company APIs)
// ---------------------------------------------------------------------------------------------

export const companyList = (ctx: AdapterContext): string[] =>
  String(ctx.options.companies ?? '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => /^[a-z0-9._-]{1,80}$/i.test(s))
    .slice(0, 50);

export const greenhouse: JobSourceAdapter = {
  info: {
    key: 'greenhouse',
    label: 'Greenhouse job boards',
    access: 'company_board',
    website: 'https://developers.greenhouse.io/job-board.html',
    description: 'Public Job Board API for companies that use Greenhouse. Add the board tokens of companies you want to watch.',
    authentication: 'None for GET endpoints',
    credentials: [],
    rateLimit: 'Not strictly limited for GET; CareerOS fetches each board once per run.',
    freeTier: 'Free.',
    terms: 'Public job board data; link to the company job page.',
    coverage: 'Whatever companies you add (any tier).',
    options: [{ key: 'companies', label: 'Board tokens', help: 'Comma-separated, e.g. "gitlab, postman" (the part after boards.greenhouse.io/)' }],
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    for (const c of companyList(ctx)) {
      const data = await getJson(ctx, `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c)}/jobs?content=true`);
      for (const j of data.jobs ?? []) {
        if (!titleRelevant(j.title, q.titles)) continue;
        out.push({ externalId: `${c}:${j.id}`, url: j.absolute_url, title: j.title, company: j.company_name ?? c, location: j.location?.name ?? null, remote: /remote/i.test(j.location?.name ?? '') || null, description: stripHtml(stripHtml(j.content ?? '')), postedAt: dateOrNull(j.first_published ?? j.updated_at) });
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    const list = companyList(ctx);
    if (!list.length) return { ok: false, detail: 'Add at least one company board token' };
    await getJson(ctx, `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(list[0])}/jobs`);
    return { ok: true, detail: `Board "${list[0]}" reachable` };
  },
};

export const lever: JobSourceAdapter = {
  info: {
    key: 'lever',
    label: 'Lever postings',
    access: 'company_board',
    website: 'https://github.com/lever/postings-api',
    description: 'Public Postings API for companies that use Lever.',
    authentication: 'None',
    credentials: [],
    rateLimit: 'Not strictly limited; once per company per run.',
    freeTier: 'Free.',
    terms: 'Public postings; link to hosted job page.',
    coverage: 'Companies you add.',
    options: [{ key: 'companies', label: 'Company slugs', help: 'Comma-separated (the part after jobs.lever.co/)' }],
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    for (const c of companyList(ctx)) {
      const data: any[] = await getJson(ctx, `https://api.lever.co/v0/postings/${encodeURIComponent(c)}?mode=json`);
      for (const j of data ?? []) {
        if (!titleRelevant(j.text, q.titles)) continue;
        const lists = (j.lists ?? []).map((l: any) => `${l.text}\n${stripHtml(l.content)}`).join('\n\n');
        out.push({ externalId: `${c}:${j.id}`, url: j.hostedUrl, applyUrl: j.applyUrl, title: j.text, company: c, location: j.categories?.location ?? null, remote: j.workplaceType === 'remote' || /remote/i.test(j.categories?.location ?? '') || null, // Some companies write the whole job text into the field that Lever has for the pay.
          description: [j.descriptionPlain, lists, j.salaryDescriptionPlain, j.additionalPlain].filter((x) => x?.trim()).join('\n\n').trim(), employmentType: j.categories?.commitment ?? null, postedAt: dateOrNull(j.createdAt) });
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    const list = companyList(ctx);
    if (!list.length) return { ok: false, detail: 'Add at least one company slug' };
    await getJson(ctx, `https://api.lever.co/v0/postings/${encodeURIComponent(list[0])}?mode=json&limit=1`);
    return { ok: true, detail: `Company "${list[0]}" reachable` };
  },
};

export const ashby: JobSourceAdapter = {
  info: {
    key: 'ashby',
    label: 'Ashby job boards',
    access: 'company_board',
    website: 'https://developers.ashbyhq.com/docs/public-job-posting-api',
    description: 'Public job posting API for companies that use Ashby.',
    authentication: 'None',
    credentials: [],
    rateLimit: 'Once per company per run.',
    freeTier: 'Free.',
    terms: 'Public postings; link to the job page.',
    coverage: 'Companies you add.',
    options: [{ key: 'companies', label: 'Board names', help: 'Comma-separated (the part after jobs.ashbyhq.com/)' }],
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    for (const c of companyList(ctx)) {
      const data = await getJson(ctx, `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(c)}?includeCompensation=true`);
      for (const j of data.jobs ?? []) {
        if (!titleRelevant(j.title, q.titles)) continue;
        out.push({ externalId: `${c}:${j.id}`, url: j.jobUrl, applyUrl: j.applyUrl, title: j.title, company: c, location: j.location ?? null, remote: !!j.isRemote, description: j.descriptionPlain ?? stripHtml(j.descriptionHtml ?? ''), employmentType: j.employmentType ?? null, salaryText: j.compensation?.compensationTierSummary ?? null, postedAt: dateOrNull(j.publishedAt) });
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    const list = companyList(ctx);
    if (!list.length) return { ok: false, detail: 'Add at least one board name' };
    await getJson(ctx, `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(list[0])}`);
    return { ok: true, detail: `Board "${list[0]}" reachable` };
  },
};

// ---------------------------------------------------------------------------------------------
// Feeds / communities (freelance & hiring posts)
// ---------------------------------------------------------------------------------------------

export function parseRss(xml: string): Array<{ title: string; link: string; description: string; pubDate: string | null; guid: string | null; author: string | null }> {
  const items: Array<{ title: string; link: string; description: string; pubDate: string | null; guid: string | null; author: string | null }> = [];
  const tag = (block: string, name: string) => {
    const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'));
    if (!m) return null;
    return m[1].replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim();
  };
  for (const m of xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)) {
    const b = m[0];
    const linkHref = b.match(/<link[^>]*href="([^"]+)"/i)?.[1];
    items.push({
      title: stripHtml(tag(b, 'title') ?? ''),
      // In XML an address writes “&” as “&amp;”.
      link: (tag(b, 'link') || linkHref || '').trim().replace(/&(amp|#38|#x26);/gi, '&'),
      description: stripHtml(tag(b, 'description') ?? tag(b, 'content') ?? tag(b, 'summary') ?? ''),
      pubDate: tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated'),
      guid: tag(b, 'guid') ?? tag(b, 'id'),
      author: tag(b, 'author') ?? tag(b, 'dc:creator'),
    });
  }
  return items;
}

const addresses = (v: unknown) => String(v ?? '').split(/[\s,]+/).filter((u) => /^https:\/\//.test(u)).slice(0, 10);

/** A post in the form every source returns. The title is only a stand-in: the reader decides what the post offers. */
const asPost = (p: { id: string; url: string | null; text: string; at: Date | null; authorName: string | null; authorUrl: string | null; authorHeadline?: string | null; platform: string; title?: string; kind?: RawJob['kind'] }): RawJob => ({
  externalId: p.id, url: p.url, title: p.title ?? p.text.split('\n')[0]!.slice(0, 120), company: null, location: null, remote: null, description: p.text, postedAt: p.at, kind: p.kind ?? 'hiring_post', authorName: p.authorName,
  post: { text: p.text, authorName: p.authorName, authorUrl: p.authorUrl, authorHeadline: p.authorHeadline ?? null, platform: p.platform },
});

export const rss: JobSourceAdapter = {
  info: {
    key: 'rss',
    guarded: true,
    label: 'RSS job feeds',
    access: 'feed',
    website: 'https://weworkremotely.com/remote-job-rss-feed',
    description: 'Any public RSS/Atom job feed (e.g. We Work Remotely full-stack feed).',
    authentication: 'None',
    credentials: [],
    rateLimit: 'One request per feed per run.',
    freeTier: 'Free.',
    terms: 'Respect each feed’s terms; CareerOS stores the link and summary only.',
    coverage: 'Depends on feeds you add.',
    options: [
      { key: 'feeds', label: 'Feed URLs', help: 'Job lists, separated by spaces. Default: We Work Remotely full-stack + back-end feeds.' },
      { key: 'postFeeds', label: 'Feeds with news or posts', help: 'Company news and communities. Each entry is read like a post: only what offers work gets into your list.' },
    ],
  },
  async search(q, ctx) {
    const news = addresses(ctx.options.postFeeds);
    const feeds = !ctx.options.feeds && news.length ? [] : addresses(ctx.options.feeds || 'https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss\nhttps://weworkremotely.com/categories/remote-back-end-programming-jobs.rss');
    const out: RawJob[] = [];
    for (const f of feeds) {
      for (const it of parseRss(await getText(ctx, f))) {
        // WWR titles are "Company: Role"
        const [maybeCompany, ...rest] = it.title.split(':');
        const hasCompany = rest.length > 0;
        out.push({ externalId: it.guid ?? it.link, url: it.link, title: (hasCompany ? rest.join(':') : it.title).trim(), company: hasCompany ? maybeCompany.trim() : null, location: /weworkremotely/.test(f) ? 'Remote' : null, remote: /weworkremotely|remote/i.test(f + it.title) || null, description: it.description, postedAt: dateOrNull(it.pubDate) });
      }
    }
    const posts: RawJob[] = [];
    for (const f of news) for (const it of parseRss(await getText(ctx, f))) {
      const text = `${it.title}\n\n${it.description}`.trim();
      if (titleRelevant(text, q.titles)) posts.push(asPost({ id: it.guid ?? it.link, url: it.link || null, text, at: dateOrNull(it.pubDate), authorName: it.author, authorUrl: null, platform: 'web' }));
    }
    return [...out.filter((j) => titleRelevant(j.title, q.titles)), ...posts].slice(0, q.limit * 3);
  },
  async healthCheck(ctx) {
    const f = addresses(ctx.options.feeds)[0] ?? addresses(ctx.options.postFeeds)[0] ?? 'https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss';
    const items = parseRss(await getText(ctx, f));
    return { ok: items.length > 0, detail: `${items.length} items in first feed` };
  },
};

/** Parse a Hacker News "Who is hiring" / "Freelancer? Seeking Freelancer?" comment. */
export function parseHnComment(text: string): { company: string | null; title: string; location: string | null; remote: boolean } {
  const first = stripHtml(text).split('\n')[0].slice(0, 300);
  const parts = first.split('|').map((p) => p.trim()).filter(Boolean);
  const remote = /remote/i.test(first);
  const loc = parts.find((p) => /remote|onsite|on-site|hybrid|india|usa|europe|uk|[A-Z][a-z]+,\s?[A-Z]{2}/.test(p)) ?? null;
  const role = parts.find((p) => /(engineer|developer|full[\s-]?stack|frontend|backend|freelance|contract|founding)/i.test(p)) ?? parts[1] ?? first.slice(0, 80);
  return { company: parts.length > 1 ? parts[0] : null, title: role, location: loc, remote };
}

export const hackerNews: JobSourceAdapter = {
  info: {
    key: 'hackernews',
    label: 'Hacker News hiring threads',
    access: 'public_api',
    website: 'https://hn.algolia.com/api',
    description: 'Monthly "Who is hiring?" and "Freelancer? Seeking freelancer?" threads via the official Algolia HN API. Good source of founders hiring directly.',
    authentication: 'None',
    credentials: [],
    rateLimit: '10,000 requests/hour per IP (Algolia HN API).',
    freeTier: 'Free.',
    terms: 'Public posts; CareerOS keeps a link to the original comment.',
    coverage: 'Remote/international, founders, freelance (tiers 5-6).',
  },
  async search(q, ctx) {
    const out: RawJob[] = [];
    const threads: Array<{ query: string; kind: RawJob['kind'] }> = [{ query: 'Ask HN: Who is hiring?', kind: 'hiring_post' }];
    if (q.includeFreelance) threads.push({ query: 'Ask HN: Freelancer? Seeking freelancer?', kind: 'freelance' });
    for (const t of threads) {
      const s = await getJson(ctx, `https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&query=${encodeURIComponent(t.query)}&hitsPerPage=1`);
      const story = s.hits?.[0];
      if (!story) continue;
      const hits: any[] = [];
      for (let page = 0; page < pagesOf(q, 1, 3); page++) {
        const d = await getJson(ctx, `https://hn.algolia.com/api/v1/search?tags=comment,story_${story.objectID}&hitsPerPage=300&page=${page}`);
        hits.push(...(d.hits ?? []));
        if (page + 1 >= (d.nbPages ?? 1)) break;
      }
      for (const c of hits) {
        if (c.parent_id !== Number(story.objectID)) continue; // top-level only
        const text = stripHtml(String(c.comment_text ?? '').replace(/<p>/gi, '\n\n'));
        if (!titleRelevant(text, q.titles) || (isSoftware(q.titles) && !/(react|node|typescript|javascript|full[\s-]?stack|backend|nest)/i.test(text))) continue;
        if (t.kind === 'freelance' && !/SEEKING FREELANCER/i.test(text)) continue;
        const p = parseHnComment(c.comment_text ?? '');
        out.push(asPost({ id: String(c.objectID), url: `https://news.ycombinator.com/item?id=${c.objectID}`, text, at: dateOrNull(c.created_at), authorName: c.author ?? null, authorUrl: c.author ? `https://news.ycombinator.com/user?id=${enc(c.author)}` : null, platform: 'hackernews', title: p.title, kind: t.kind }));
      }
    }
    return out;
  },
  async healthCheck(ctx) {
    const s = await getJson(ctx, 'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=1');
    return { ok: !!s.hits?.length, detail: s.hits?.[0]?.title ?? 'No thread found' };
  },
};

/** Hashtags people use for openings. The user can name others. */
const TAGS = ['hiring', 'fedihire', 'getfedihired', 'jobs'];
const hashtags = (v: unknown) => { const t = String(v ?? '').split(/[\s,]+/).map((x) => x.replace(/^#/, '')).filter((x) => /^[\p{L}\p{N}_]{2,60}$/u.test(x)); return (t.length ? t : TAGS).slice(0, 8); };
const serverOf = (v: unknown) => { const h = String(v || 'mastodon.social').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase(); if (!/^(?=.{4,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(h)) throw new Error('The server must be a name such as mastodon.social'); return h; };
/** Mastodon hides parts of links in spans; without spaces between them the address stays whole. */
const mastodonText = (html: string) => stripHtml(html.replace(/<\/?span[^>]*>/gi, '').replace(/<a\b[^>]*>|<\/a>/gi, ''));

export const mastodon: JobSourceAdapter = {
  info: {
    key: 'mastodon',
    label: 'Mastodon',
    access: 'public_api',
    optIn: true,
    guarded: true,
    website: 'https://docs.joinmastodon.org/methods/timelines/',
    description: 'Public posts under hashtags of your choice, through the official public list of a Mastodon server.',
    authentication: 'None. Some servers show this list only to their members; then CareerOS says so.',
    credentials: [],
    rateLimit: '300 requests in 5 minutes per address. CareerOS asks once per hashtag in a scan, up to three times in a research.',
    freeTier: 'Free.',
    terms: 'Only public posts. Authors who asked not to be indexed, answers to others and boosts are left out.',
    coverage: 'Worldwide, all professions. Mostly small companies, open source and public institutions.',
    options: [
      { key: 'server', label: 'Server', help: 'e.g. mastodon.social (default)' },
      { key: 'hashtags', label: 'Hashtags', help: `Separated by commas. Default: ${TAGS.join(', ')}` },
    ],
  },
  async search(q, ctx) {
    const server = serverOf(ctx.options.server);
    const out = new Map<string, RawJob>();
    for (const tag of hashtags(ctx.options.hashtags)) {
      const posts: any[] = [];
      for (let page = 0, last = ''; page < pagesOf(q, 1, 3); page++) {
        const d: any[] = (await getJson(ctx, `https://${server}/api/v1/timelines/tag/${enc(tag)}?limit=40${last ? `&max_id=${enc(last)}` : ''}`)) ?? [];
        posts.push(...d);
        last = String(d.at(-1)?.id ?? '');
        if (d.length < 40 || !last) break;
      }
      for (const p of posts) {
        if (p.visibility !== 'public' || p.reblog || p.in_reply_to_id || p.account?.noindex) continue;
        const text = mastodonText(p.content ?? '');
        if (text.length < 20 || !titleRelevant(text, q.titles)) continue;
        out.set(String(p.uri ?? p.url), asPost({ id: String(p.uri ?? p.url), url: p.url ?? null, text, at: dateOrNull(p.created_at), authorName: p.account.display_name?.replace(/:\w+:/g, '').trim() || p.account.username || null, authorUrl: p.account.url ?? null, platform: 'mastodon' }));
      }
    }
    return [...out.values()].slice(0, q.limit * 3);
  },
  async healthCheck(ctx) {
    const server = serverOf(ctx.options.server);
    const tag = hashtags(ctx.options.hashtags)[0]!;
    const list = await getJson(ctx, `https://${server}/api/v1/timelines/tag/${enc(tag)}?limit=1`);
    return { ok: Array.isArray(list), detail: Array.isArray(list) ? `${server} answers. Newest post under #${tag}: ${list[0]?.created_at?.slice(0, 10) ?? 'none'}` : 'Unexpected answer' };
  },
};

/** Bluesky shortens links in the text and keeps the whole address beside it, counted in bytes. */
const blueskyText = (r: any): string => {
  let b = Buffer.from(String(r?.text ?? ''));
  const links = (r?.facets ?? []).flatMap((f: any) => (f.features ?? []).filter((x: any) => /^https?:\/\//.test(x.uri ?? '')).map((x: any) => ({ from: Number(f.index?.byteStart), to: Number(f.index?.byteEnd), uri: String(x.uri) })));
  for (const l of links.sort((a: any, c: any) => c.from - a.from)) if (l.from >= 0 && l.to <= b.length && l.from < l.to) b = Buffer.concat([b.subarray(0, l.from), Buffer.from(l.uri), b.subarray(l.to)]);
  return b.toString('utf8');
};
const BLUESKY = 'https://api.bsky.app/xrpc/app.bsky.feed.searchPosts';

export const bluesky: JobSourceAdapter = {
  info: {
    key: 'bluesky',
    label: 'Bluesky',
    access: 'public_api',
    optIn: true,
    website: 'https://docs.bsky.app/docs/api/app-bsky-feed-search-posts',
    description: 'Public posts under hashtags of your choice, through the official search of Bluesky.',
    authentication: 'None today. Bluesky may ask for a sign-in at any time; then CareerOS says so.',
    credentials: [],
    rateLimit: 'About 3,000 requests in 5 minutes per address. CareerOS asks once per hashtag in a scan, up to three times in a research.',
    freeTier: 'Free.',
    terms: 'Only public posts. Authors who want to be seen by signed-in people only, and answers to others, are left out.',
    coverage: 'Worldwide, all professions.',
    options: [{ key: 'hashtags', label: 'Hashtags', help: `Separated by commas. Default: ${TAGS.join(', ')}` }],
  },
  async search(q, ctx) {
    const out = new Map<string, RawJob>();
    for (const tag of hashtags(ctx.options.hashtags)) {
      const posts: any[] = [];
      for (let page = 0, cursor = ''; page < pagesOf(q, 1, 3); page++) {
        const d = await getJson(ctx, `${BLUESKY}?q=${enc(`#${tag}`)}&sort=latest&limit=100${cursor ? `&cursor=${enc(cursor)}` : ''}`);
        posts.push(...(d.posts ?? []));
        cursor = String(d.cursor ?? '');
        if (!cursor || (d.posts ?? []).length < 100) break;
      }
      for (const p of posts) {
        const a = p.author ?? {};
        if (p.record?.reply || [...(a.labels ?? []), ...(p.labels ?? [])].some((l: any) => /^!(?:no-unauthenticated|hide|takedown)$/.test(l.val ?? ''))) continue;
        const text = blueskyText(p.record).trim();
        if (text.length < 20 || !titleRelevant(text, q.titles)) continue;
        const id = String(p.uri).split('/').pop();
        out.set(p.uri, asPost({ id: p.uri, url: a.did && id ? `https://bsky.app/profile/${a.did}/post/${id}` : null, text, at: dateOrNull(p.record?.createdAt ?? p.indexedAt), authorName: a.displayName?.trim() || a.handle || null, authorUrl: a.did ? `https://bsky.app/profile/${a.did}` : null, platform: 'bluesky' }));
      }
    }
    return [...out.values()].slice(0, q.limit * 3);
  },
  async healthCheck(ctx) {
    const r = await getJson(ctx, `${BLUESKY}?q=${enc(`#${hashtags(ctx.options.hashtags)[0]}`)}&limit=1`);
    return { ok: Array.isArray(r.posts), detail: Array.isArray(r.posts) ? 'The official search answers without a sign-in' : 'Unexpected answer' };
  },
};

// ---------------------------------------------------------------------------------------------
// Manual-only platforms (no permitted public search API). Deep links + import workflows.
// ---------------------------------------------------------------------------------------------

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function manual(key: string, label: string, website: string, why: string, searchUrl: (t: string, l: string) => string, extra = ''): JobSourceAdapter {
  return {
    info: {
      key,
      label,
      access: 'manual',
      website,
      description: `${label} has no public job-search API that CareerOS may use. ${extra}`.trim(),
      authentication: 'Not applicable',
      credentials: [],
      rateLimit: 'n/a',
      freeTier: 'n/a',
      terms: why,
      coverage: 'Manual: you open the search, then import jobs by URL or by pasting the description.',
      manualWorkflow: 'Click "Open search" to open the site with your titles and city pre-filled, then use "Import job" (URL or pasted description). CareerOS never logs in, scrapes, or bypasses CAPTCHAs on this site.',
      searchUrl,
    },
    async search() {
      return [];
    },
    async healthCheck() {
      return { ok: false, detail: 'Manual-only source (no permitted API)' };
    },
  };
}

export const MANUAL_SOURCES: JobSourceAdapter[] = [
  manual('linkedin', 'LinkedIn Jobs', 'https://www.linkedin.com/jobs', 'LinkedIn prohibits scraping and offers job APIs only to approved partners.', (t, l) => `https://www.linkedin.com/jobs/search/?keywords=${enc(t)}&location=${enc(l)}&f_TPR=r604800`),
  manual('linkedin_posts', 'LinkedIn hiring posts', 'https://www.linkedin.com', 'No API for searching posts. Use the post search, then paste the post into "Import hiring post".', (t, l) => `https://www.linkedin.com/search/results/content/?keywords=${enc(`hiring ${t} ${l}`)}&datePosted=%22past-week%22`, 'Founders and recruiters often post requirements publicly.'),
  manual('indeed', 'Indeed', 'https://in.indeed.com', 'Indeed retired its public Job Search API; scraping is prohibited.', (t, l) => `https://in.indeed.com/jobs?q=${enc(t)}&l=${enc(l)}&fromage=7`),
  manual('naukri', 'Naukri', 'https://www.naukri.com', 'Naukri has no public search API; its terms prohibit automated access.', (t, l) => `https://www.naukri.com/${slug(t)}-jobs-in-${slug(l)}`),
  manual('wellfound', 'Wellfound (AngelList Talent)', 'https://wellfound.com', 'No public job-search API.', (t, l) => `https://wellfound.com/role/l/${slug(t)}/${slug(l)}`),
  manual('foundit', 'Foundit (Monster India)', 'https://www.foundit.in', 'No public job-search API.', (t, l) => `https://www.foundit.in/srp/results?query=${enc(t)}&locations=${enc(l)}`),
  manual('glassdoor', 'Glassdoor', 'https://www.glassdoor.co.in', 'Glassdoor’s partner API is closed to new users.', (t, l) => `https://www.glassdoor.co.in/Job/jobs.htm?sc.keyword=${enc(t)}&locKeyword=${enc(l)}`),
  manual('cutshort', 'Cutshort', 'https://cutshort.io', 'No public job-search API.', (t) => `https://cutshort.io/jobs/${slug(t)}-jobs`),
  manual('instahyre', 'Instahyre', 'https://www.instahyre.com', 'No public job-search API.', (t, l) => `https://www.instahyre.com/${slug(t)}-jobs-in-${slug(l)}/`),
  manual('hirist', 'Hirist', 'https://www.hirist.tech', 'No public job-search API.', (t) => `https://www.hirist.tech/search/${slug(t)}`),
  manual('internshala', 'Internshala', 'https://internshala.com', 'No public job-search API.', (t, l) => `https://internshala.com/jobs/${slug(t)}-jobs-in-${slug(l)}`),
  manual('upwork', 'Upwork', 'https://www.upwork.com', 'Upwork’s API requires an approved application; job scraping is prohibited.', (t) => `https://www.upwork.com/nx/search/jobs/?q=${enc(t)}&sort=recency`, 'If Upwork approves an API key for you later, an adapter can be added.'),
  manual('fiverr', 'Fiverr', 'https://www.fiverr.com', 'Fiverr is a gig marketplace with no public buyer-request API.', (t) => `https://www.fiverr.com/search/gigs?query=${enc(t)}`),
];

/** v1 adapters; the full registry (with worldwide sources) is in registry.ts. */
export const CORE_ADAPTERS: JobSourceAdapter[] = [remotive, arbeitnow, remoteok, himalayas, jobicy, hackerNews, mastodon, bluesky, rss, greenhouse, lever, ashby, adzuna, jooble];
export { HttpError };
