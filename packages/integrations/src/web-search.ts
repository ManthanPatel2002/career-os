/**
 * Web search with the user's own Brave key. The service does not allow storing its results, so nothing of an answer is stored:
 * CareerOS opens the original page, if that page allows it, and keeps only what the employer wrote there for machines (JobPosting).
 * Addresses that must not or cannot be read are handed on as links and live only as long as the research is in memory.
 */
import { HttpError, getJson, type AdapterContext, type JobSourceAdapter, type RawJob, type SearchQuery } from './adapters';
import { parseJobPostingJsonLd } from './custom';

const API = 'https://api.search.brave.com/res/v1/web/search';
/** One research asks at most this often. The free part of the service is about 1,000 a month. */
export const WEB_QUERIES = 6;
export const WEB_PAGES = 25;

export interface WebLink { url: string; host: string; why: 'closed' | 'no_details' | 'unreadable' }

/** Same words, other order: roles by places first, then posts by people. */
export function webQueries(q: SearchQuery): string[] {
  const clean = (s: string) => s.replace(/["\n\r]+/g, ' ').trim().slice(0, 60);
  const places = q.locations.length ? q.locations.slice(0, 2) : q.remote ? ['remote'] : [''];
  const out = q.titles.slice(0, 3).flatMap((t) => places.map((p) => `"${clean(t)}" job ${clean(p)}`.trim()));
  if (q.titles[0]) out.push(`"hiring" "${clean(q.titles[0])}" ${clean(places[0]!)} apply`.replace(/\s+/g, ' '));
  return [...new Set(out)].slice(0, WEB_QUERIES);
}

const freshness = (since: Date | null | undefined, now = Date.now()): string => {
  const days = since ? (now - since.getTime()) / 86400_000 : 31;
  return days <= 1.05 ? 'pd' : days <= 7.05 ? 'pw' : days <= 31 ? 'pm' : 'py';
};
const headers = (ctx: AdapterContext) => ({ headers: { 'X-Subscription-Token': ctx.credentials.apiKey ?? '', accept: 'application/json' } });

export const braveSearch: JobSourceAdapter = {
  info: {
    key: 'brave_search',
    label: 'Web search (Brave)',
    access: 'api_key',
    researchOnly: true,
    website: 'https://brave.com/search/api/',
    description: 'Finds pages of employers that no other source has. Used only by the AI Job Researcher, not by planned scans of the job sources.',
    authentication: 'Your own Brave Search API key',
    credentials: [{ key: 'apiKey', label: 'API key', secret: true }],
    rateLimit: `At most ${WEB_QUERIES} searches and ${WEB_PAGES} opened pages in one research.`,
    freeTier: 'Brave gives a monthly free part. It asks for a payment card, and above the free part it costs money. Set a limit at Brave.',
    terms: 'Results are not stored. CareerOS opens the original page, if its rules allow that, and stores what is written there.',
    coverage: 'Whatever Brave knows. A model never searches the internet.',
  },
  async search(q, ctx) {
    if (!ctx.credentials.apiKey) throw new HttpError(401, 'Brave Search API key missing');
    if (!ctx.readPage) return [];
    const found = new Map<string, URL>();
    for (const words of webQueries(q)) {
      const country = q.homeCountry && q.locations.length ? `&country=${encodeURIComponent(q.homeCountry.code.toUpperCase())}` : '';
      const d = await getJson(ctx, `${API}?q=${encodeURIComponent(words)}&count=20&freshness=${freshness(q.since)}${country}`, headers(ctx));
      for (const r of Array.isArray(d?.web?.results) ? d.web.results : []) {
        try {
          const u = new URL(String(r?.url));
          u.hash = '';
          if (u.protocol === 'https:' && u.href.length <= 2000 && !found.has(u.href)) found.set(u.href, u);
        } catch { /* not an address */ }
      }
    }
    const links: WebLink[] = [];
    const jobs: RawJob[] = [];
    const open = [...found.values()].filter((u) => { if (!ctx.closedSite?.(u.hostname)) return true; links.push({ url: u.href, host: u.hostname, why: 'closed' }); return false; });
    const todo = open.slice(0, WEB_PAGES);
    const next = async (): Promise<void> => {
      for (let u = todo.shift(); u; u = todo.shift()) {
        ctx.signal?.throwIfAborted();
        const page = u;
        try {
          // What a page says about another site is not taken over.
          const here = parseJobPostingJsonLd(await ctx.readPage!(page.href), page.href).slice(0, 30).map((j) => { let same = false; try { same = new URL(j.url ?? '').hostname === page.hostname; } catch { /* its own address */ } const url = same ? j.url! : page.href; return { ...j, url, externalId: `${url}#${j.title}`.slice(0, 400) }; });
          jobs.push(...here);
          if (!here.length) links.push({ url: page.href, host: page.hostname, why: 'no_details' });
        } catch (e) {
          if (ctx.signal?.aborted) throw e;
          links.push({ url: page.href, host: page.hostname, why: 'unreadable' });
        }
      }
    };
    await Promise.all(Array.from({ length: 5 }, next));
    ctx.onLinks?.(links);
    return jobs;
  },
  async healthCheck(ctx) {
    if (!ctx.credentials.apiKey) return { ok: false, detail: 'Needs an API key' };
    const d = await getJson(ctx, `${API}?q=jobs&count=1`, headers(ctx));
    return Array.isArray(d?.web?.results) ? { ok: true, detail: 'The key works. This test used one search.' } : { ok: false, detail: 'Brave answered in a form CareerOS does not know' };
  },
};
