/**
 * Public facts about a company, read from permitted sources only: its own website, its public job board, its public GitHub
 * organisation, and Wikidata/Wikipedia. Every finding keeps the page it came from. Nothing is inferred: a finding repeats
 * what the source states, and a source that cannot be tied to this company is skipped with the reason.
 *
 * People are never looked up. All requests go through the `get` function the caller supplies (address guard, robots.txt).
 */
import { fixEncoding, stripHtml } from '@careeros/shared';

export type FindingField = 'website' | 'careersUrl' | 'industry' | 'headquarters' | 'size' | 'products';
export type FindingTopic = 'overview' | 'product' | 'technology' | 'team' | 'size' | 'other';
export type ResearchSource = 'website' | 'job_board' | 'github' | 'wikidata' | 'wikipedia' | 'job_posts';

export interface Finding {
  /** Stable name of the fact, so running again replaces it instead of adding a copy. */
  key: string;
  source: ResearchSource;
  topic: FindingTopic;
  text: string;
  sourceUrl: string;
  /** Set when the fact belongs in a field of the company record. */
  field?: FindingField;
  value?: string;
}
export interface ResearchResult {
  findings: Finding[];
  skipped: Array<{ source: ResearchSource; reason: string }>;
}
export interface ResearchInput {
  name: string;
  website?: string | null;
  /** Public job boards tied to this company: the ones the user follows, or the ones its saved jobs link to. */
  boards?: Array<{ source: string; slug: string }>;
}
/** Resolves with the body, or throws an Error whose message can be shown. */
export type Get = (url: string, accept: 'html' | 'json') => Promise<string>;

const host = (u?: string | null) => {
  try {
    return new URL(u!).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
};
const clean = (s: unknown, max = 400) => {
  // Twice: descriptions often hold markup that was itself escaped.
  const t = stripHtml(stripHtml(fixEncoding(String(s ?? '')))).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > max * 0.4 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`;
};
const arr = (x: any): any[] => (x == null ? [] : Array.isArray(x) ? x : [x]);
const json = async (get: Get, url: string) => JSON.parse(await get(url, 'json'));

// ---------- The company's own website ----------

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[1] ?? m[2]) : null;
}

/** schema.org Organization data on a page. */
export function organizationData(html: string): any | null {
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1].trim());
      const list = arr(data).flatMap((x) => (x?.['@graph'] ? arr(x['@graph']) : [x]));
      const org = list.find((x) => arr(x?.['@type']).some((t) => /^(Organization|Corporation|LocalBusiness|NGO|EducationalOrganization|CollegeOrUniversity|Hospital|MedicalOrganization|GovernmentOrganization|OnlineBusiness)$/.test(String(t))));
      if (org) return org;
    } catch {
      /* invalid JSON-LD: ignore */
    }
  }
  return null;
}

export function readWebsite(html: string, pageUrl: string): { findings: Finding[]; github: string | null; about: string | null } {
  const findings: Finding[] = [];
  const add = (f: Omit<Finding, 'source' | 'sourceUrl'>) => findings.push({ ...f, source: 'website', sourceUrl: pageUrl });
  const org = organizationData(html);
  const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (n: string) => {
    const tag = metas.find((t) => (attr(t, 'name') ?? attr(t, 'property') ?? '').toLowerCase() === n);
    return tag ? attr(tag, 'content') : null;
  };
  const description = clean(org?.description || meta('description') || meta('og:description'));
  if (description.length >= 25) add({ key: 'website.description', topic: 'overview', text: `In its own words: “${description}”` });
  if (/^\d{4}/.test(String(org?.foundingDate ?? ''))) add({ key: 'website.founded', topic: 'overview', text: `Founded: ${String(org.foundingDate).slice(0, 4)}` });
  const people = org?.numberOfEmployees;
  const size = typeof people === 'object' && people ? (people.value ?? (people.minValue && people.maxValue ? `${people.minValue}–${people.maxValue}` : null)) : people;
  if (size != null && /\d/.test(String(size))) add({ key: 'website.size', topic: 'size', text: `Employees, as its website states: ${clean(size, 40)}`, field: 'size', value: clean(size, 40) });
  const a = arr(org?.address)[0];
  const address = typeof a === 'string' ? clean(a, 160) : [a?.addressLocality, a?.addressRegion, a?.addressCountry?.name ?? a?.addressCountry].filter(Boolean).map((x: unknown) => clean(x, 60)).join(', ');
  if (address) add({ key: 'website.address', topic: 'other', text: `Address on its website: ${address}`, field: 'headquarters', value: address });

  const own = host(pageUrl);
  const links = (html.match(/<a\b[^>]*>/gi) ?? [])
    .map((t) => {
      try {
        return new URL((attr(t, 'href') ?? '').replace(/&amp;/g, '&'), pageUrl);
      } catch {
        return null;
      }
    })
    .filter((u): u is URL => !!u && /^https?:$/.test(u.protocol));
  const mine = links.filter((u) => host(u.href) === own || host(u.href)?.endsWith(`.${own}`));
  const careers = mine.find((u) => /\/(careers?|jobs|work-with-us|join-us)\/?$/i.test(u.pathname) || /^(careers|jobs)\./i.test(u.hostname));
  if (careers) add({ key: 'website.careers', topic: 'other', text: `Careers page: ${careers.origin}${careers.pathname}`, field: 'careersUrl', value: `${careers.origin}${careers.pathname}` });
  const about = mine.find((u) => host(u.href) === own && /\/(about|about-us|company|who-we-are)\/?$/i.test(u.pathname));
  const git = [...arr(org?.sameAs).map(String), ...links.map((u) => u.href)].map((u) => u.match(/^https?:\/\/(?:www\.)?github\.com\/([a-z\d](?:[a-z\d-]{0,38}))\/?(?:[?#].*)?$/i)?.[1]).find((x) => x && !/^(features|pricing|about|login|join|sponsors|marketplace|topics|orgs)$/i.test(x));
  return { findings, github: git ?? null, about: about ? `${about.origin}${about.pathname}` : null };
}

// ---------- Public job boards ----------

const BOARDS: Record<string, { api: (s: string) => string; page: (s: string) => string; teams: (d: any) => string[] }> = {
  greenhouse: {
    api: (s) => `https://boards-api.greenhouse.io/v1/boards/${s}/departments`,
    page: (s) => `https://job-boards.greenhouse.io/${s}`,
    teams: (d) => arr(d?.departments).flatMap((x) => arr(x.jobs).map(() => x.name)),
  },
  ashby: { api: (s) => `https://api.ashbyhq.com/posting-api/job-board/${s}`, page: (s) => `https://jobs.ashbyhq.com/${s}`, teams: (d) => arr(d?.jobs).filter((j) => j.isListed !== false).map((j) => j.department ?? j.team) },
  lever: { api: (s) => `https://api.lever.co/v0/postings/${s}?mode=json`, page: (s) => `https://jobs.lever.co/${s}`, teams: (d) => arr(d).map((j) => j.categories?.department ?? j.categories?.team) },
};
export const RESEARCH_BOARDS = Object.keys(BOARDS);

/** Read the board and slug out of a job link, when the board is one that can be read. */
export function boardOf(url: string): { source: string; slug: string } | null {
  const m = url.match(/^https:\/\/(?:(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_app\?for=)?|jobs\.ashbyhq\.com\/|jobs(?:\.eu)?\.lever\.co\/)([\w.%-]+)/i);
  if (!m) return null;
  return { source: /greenhouse/i.test(url) ? 'greenhouse' : /ashby/i.test(url) ? 'ashby' : 'lever', slug: decodeURIComponent(m[1]) };
}

async function readBoard(get: Get, b: { source: string; slug: string }): Promise<Finding[]> {
  const def = BOARDS[b.source];
  const slug = encodeURIComponent(b.slug);
  const teams = def.teams(await json(get, def.api(slug))).map((t) => clean(t, 60)).filter(Boolean);
  if (!teams.length) return [];
  const n = new Map<string, number>();
  for (const t of teams) n.set(t, (n.get(t) ?? 0) + 1);
  const top = [...n].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  const shown = top.slice(0, 8).map(([t, k]) => `${t} ${k}`).join(', ');
  return [{ key: 'board.teams', source: 'job_board', topic: 'team', text: `Open positions on its job board by team: ${shown}${top.length > 8 ? `, and ${top.length - 8} more teams` : ''}. ${teams.length} in total.`, sourceUrl: def.page(slug) }];
}

// ---------- GitHub ----------

async function readGithub(get: Get, org: string, now: Date): Promise<Finding[]> {
  const repos = arr(await json(get, `https://api.github.com/orgs/${org}/repos?type=sources&sort=pushed&per_page=100`));
  const live = repos.filter((r) => !r.fork && !r.archived && r.language && +now - +new Date(r.pushed_at) < 730 * 86400_000);
  if (!live.length) return [];
  const n = new Map<string, number>();
  for (const r of live) n.set(r.language, (n.get(r.language) ?? 0) + 1);
  const langs = [...n].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 8).map(([l, k]) => `${l} ${k}`).join(', ');
  return [{ key: 'github.languages', source: 'github', topic: 'technology', text: `Main language of its ${live.length}${repos.length === 100 ? ' most recently updated' : ''} public repositories changed in the last two years: ${langs}. Private code may differ.`, sourceUrl: `https://github.com/${org}` }];
}

// ---------- Wikidata and Wikipedia ----------

const WD = 'https://www.wikidata.org/w/api.php?format=json';
const claims = (e: any, p: string) => arr(e?.claims?.[p]).filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue);
const best = (e: any, p: string) => {
  const xs = claims(e, p);
  return xs.filter((c) => c.rank === 'preferred')[0] ?? xs[0] ?? null;
};
const year = (v: any) => String(v?.time ?? '').match(/^\+(\d{4})/)?.[1] ?? null;

/** Wikidata entries are used only when their official website is this company's website: names alone are shared by many. */
async function readWikidata(get: Get, name: string, site: string): Promise<{ findings: Finding[]; wikipedia: string | null; reason?: string }> {
  const found = await json(get, `${WD}&action=wbsearchentities&type=item&limit=7&language=en&search=${encodeURIComponent(name)}`);
  const ids = arr(found?.search).map((x) => x.id).filter((x) => /^Q\d+$/.test(x));
  if (!ids.length) return { findings: [], wikipedia: null, reason: 'Wikidata has no entry with this name.' };
  const data = await json(get, `${WD}&action=wbgetentities&props=claims%7Csitelinks&sitefilter=enwiki&ids=${ids.join('%7C')}`);
  const e = ids.map((id) => data?.entities?.[id]).find((x) => claims(x, 'P856').some((c) => host(c.mainsnak.datavalue.value) === site));
  if (!e) return { findings: [], wikipedia: null, reason: 'No Wikidata entry with this name lists the same website, so none was used.' };
  const refs = { industry: claims(e, 'P452').slice(0, 3), hq: [best(e, 'P159')].filter(Boolean), product: claims(e, 'P1056').slice(0, 5) };
  const wanted = [...new Set(Object.values(refs).flat().map((c: any) => c.mainsnak.datavalue.value?.id).filter(Boolean))] as string[];
  const labels = wanted.length ? await json(get, `${WD}&action=wbgetentities&props=labels&languages=en&ids=${wanted.join('%7C')}`) : null;
  const label = (c: any) => labels?.entities?.[c.mainsnak.datavalue.value?.id]?.labels?.en?.value as string | undefined;
  const sourceUrl = `https://www.wikidata.org/wiki/${e.id}`;
  const out: Finding[] = [];
  const add = (f: Omit<Finding, 'source' | 'sourceUrl'>) => out.push({ ...f, source: 'wikidata', sourceUrl });
  const list = (cs: any[]) => cs.map(label).filter(Boolean).join(', ');
  const industry = list(refs.industry);
  if (industry) add({ key: 'wikidata.industry', topic: 'overview', text: `Industry: ${industry}`, field: 'industry', value: industry });
  const hq = list(refs.hq);
  if (hq) add({ key: 'wikidata.hq', topic: 'other', text: `Headquarters: ${hq}`, field: 'headquarters', value: hq });
  const products = list(refs.product);
  if (products) add({ key: 'wikidata.products', topic: 'product', text: `Products: ${products}`, field: 'products', value: products });
  const since = year(best(e, 'P571')?.mainsnak.datavalue.value);
  if (since) add({ key: 'wikidata.founded', topic: 'overview', text: `Founded: ${since}` });
  // The newest dated head count. One without a date is not used: it could be decades old.
  const staff = claims(e, 'P1128').map((c) => ({ n: Number(c.mainsnak.datavalue.value?.amount), y: year(c.qualifiers?.P585?.[0]?.datavalue?.value) })).filter((x) => x.n > 0 && x.y).sort((a, b) => Number(b.y) - Number(a.y))[0];
  if (staff) {
    const v = `${staff.n.toLocaleString('en-US')} employees (${staff.y})`;
    add({ key: 'wikidata.size', topic: 'size', text: v, field: 'size', value: v });
  }
  return { findings: out, wikipedia: e.sitelinks?.enwiki?.title ?? null };
}

async function readWikipedia(get: Get, title: string): Promise<Finding[]> {
  const page = encodeURIComponent(title.replace(/ /g, '_'));
  const d = await json(get, `https://en.wikipedia.org/api/rest_v1/page/summary/${page}`);
  const text = clean(d?.extract, 400);
  return text.length >= 25 ? [{ key: 'wikipedia.summary', source: 'wikipedia', topic: 'overview', text: `Wikipedia: “${text}”`, sourceUrl: `https://en.wikipedia.org/wiki/${page}` }] : [];
}

// ---------- All together ----------

export async function researchCompany(input: ResearchInput, get: Get, now = new Date()): Promise<ResearchResult> {
  const findings: Finding[] = [];
  const skipped: ResearchResult['skipped'] = [];
  const attempt = async <T>(source: ResearchSource, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      skipped.push({ source, reason: e instanceof SyntaxError ? 'It answered with something that could not be read.' : (e as Error).message.slice(0, 200) });
      return null;
    }
  };
  const site = host(input.website);
  await Promise.all([
    (async () => {
      if (!site) {
        skipped.push({ source: 'website', reason: 'No website is saved. Add it with Edit to read what the company says about itself.' }, { source: 'wikidata', reason: 'Needs the website, to be sure it is the same company.' }, { source: 'github', reason: 'Needs the website, which is where its GitHub link is read from.' });
        return;
      }
      const page = await attempt('website', async () => readWebsite(await get(input.website!, 'html'), input.website!));
      if (page) {
        findings.push(...page.findings);
        if (page.about) {
          const about = await attempt('website', async () => readWebsite(await get(page.about!, 'html'), page.about!));
          for (const f of about?.findings ?? []) if (!findings.some((x) => x.key === f.key)) findings.push(f);
        }
        if (page.github) findings.push(...((await attempt('github', () => readGithub(get, page.github!, now))) ?? []));
        else skipped.push({ source: 'github', reason: 'Its website does not link to a GitHub organisation.' });
      } else skipped.push({ source: 'github', reason: 'The website could not be read, so no GitHub link was found.' });
    })(),
    (async () => {
      if (!site) return;
      const wd = await attempt('wikidata', () => readWikidata(get, input.name, site));
      if (!wd) return;
      findings.push(...wd.findings);
      if (wd.reason) skipped.push({ source: 'wikidata', reason: wd.reason });
      if (wd.wikipedia) findings.push(...((await attempt('wikipedia', () => readWikipedia(get, wd.wikipedia!))) ?? []));
    })(),
    (async () => {
      const board = input.boards?.find((b) => BOARDS[b.source]);
      if (!board) skipped.push({ source: 'job_board', reason: 'No public Greenhouse, Lever or Ashby board is known for this company.' });
      else findings.push(...((await attempt('job_board', () => readBoard(get, board))) ?? []));
    })(),
  ]);
  const order: ResearchSource[] = ['website', 'wikipedia', 'wikidata', 'job_board', 'github', 'job_posts'];
  findings.sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  return { findings, skipped };
}
