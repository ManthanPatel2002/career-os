/**
 * Reading public web pages: an address guard for every hop, sites CareerOS never reads, and robots.txt.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { config } from '../config';

/** Hosts whose pages CareerOS will not fetch (login walls / ToS forbid automated access). */
export const NO_FETCH_HOSTS = /(^|\.)(linkedin\.com|indeed\.(com|co\.in)|naukri\.com|glassdoor\.(com|co\.in)|foundit\.in|monsterindia\.com|instahyre\.com|cutshort\.io|hirist\.(tech|com)|internshala\.com|wellfound\.com|angel\.co|upwork\.com|fiverr\.com|freelancer\.com)$/i;

const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^(22[4-9]|2[3-5]\d)\./];
function isPrivateIp(ip: string): boolean {
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (isIP(ip) === 4) return PRIVATE_V4.some((r) => r.test(ip));
  const v6 = ip.toLowerCase();
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff');
}

/** SSRF guard: the host must resolve only to public addresses. */
export async function isPublicHost(hostname: string): Promise<boolean> {
  const h = hostname.replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return false;
  if (isIP(h)) return !isPrivateIp(h);
  try {
    const addrs = await lookup(h, { all: true, verbatim: true });
    return addrs.length > 0 && addrs.every((a) => !isPrivateIp(a.address));
  } catch {
    return false;
  }
}

/** fetch() that re-checks every redirect hop against the SSRF guard (max 4 hops). */
export async function fetchPublic(url: string, headers: Record<string, string>): Promise<Response> {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(current, { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const loc = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !loc) return res;
    const next = new URL(loc, current);
    if ((next.protocol !== 'https:' && next.protocol !== 'http:') || !(await isPublicHost(next.hostname)) || NO_FETCH_HOSTS.test(next.hostname)) throw new Error('redirected to a disallowed address');
    current = next.toString();
  }
  throw new Error('too many redirects');
}

/**
 * fetch() for URLs the user typed (custom feeds, careers pages): refuses private/internal
 * addresses on the first request and on every redirect hop.
 */
export const guardedFetch: typeof fetch = async (input, init = {}) => {
  let current = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'https:' || !(await isPublicHost(u.hostname))) throw new Error('This address is not a public https:// URL');
    const res = await fetch(current, { ...init, redirect: 'manual' });
    const loc = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !loc) return res;
    current = new URL(loc, current).toString();
  }
  throw new Error('too many redirects');
};

interface RobotsRule {
  allow: boolean;
  path: string;
}

/** Does this robots.txt forbid the path? The longest matching rule wins and a tie allows, as RFC 9309 says. */
export function robotsDisallows(txt: string, path: string): boolean {
  const own: RobotsRule[] = [];
  const everyone: RobotsRule[] = [];
  let ownGroup = false;
  let named: RobotsRule[][] = [];
  let inRules = true;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '');
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    const val = line.slice(i + 1).trim();
    if (key === 'user-agent') {
      if (inRules) named = [];
      inRules = false;
      if (val === '*') named.push(everyone);
      else if (/^careeros\b/i.test(val)) {
        named.push(own);
        ownGroup = true;
      }
    } else if (key === 'allow' || key === 'disallow') {
      inRules = true;
      if (val) for (const g of named) g.push({ allow: key === 'allow', path: val });
    }
  }
  const matches = (rule: string) => {
    const end = rule.endsWith('$');
    const re = (end ? rule.slice(0, -1) : rule).split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp(`^${re}${end ? '$' : ''}`).test(path);
  };
  const best = (ownGroup ? own : everyone).filter((r) => matches(r.path)).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
  return !!best && !best.allow;
}

/** Documented public APIs company research may call. Their own API terms apply instead of robots.txt. */
const PUBLIC_APIS = /^(api\.github\.com|www\.wikidata\.org|en\.wikipedia\.org|boards-api\.greenhouse\.io|api\.ashbyhq\.com|api\.lever\.co)$/;
const MAX_BYTES = 3_000_000;

/** A reader for one research run. Pages follow robots.txt; data comes only from the APIs above. Errors are written to be shown. */
export function publicReader(): (url: string, accept: 'html' | 'json') => Promise<string> {
  const headers = { 'user-agent': config().HTTP_USER_AGENT };
  const robots = new Map<string, Promise<string | null>>();
  const rules = (origin: string) => {
    if (!robots.has(origin))
      robots.set(
        origin,
        guardedFetch(`${origin}/robots.txt`, { headers, signal: AbortSignal.timeout(8000) })
          // No robots.txt means no rules. A server error means the rules are unknown, so nothing is read.
          .then(async (r) => (r.ok ? r.text() : r.status >= 500 ? null : ''))
          .catch(() => null),
      );
    return robots.get(origin)!;
  };
  return async (url, accept) => {
    const u = new URL(url);
    if (accept === 'json') {
      if (!PUBLIC_APIS.test(u.hostname)) throw new Error(`${u.hostname} is not a source CareerOS may query.`);
    } else {
      if (u.protocol !== 'https:') throw new Error('Only https:// pages are read.');
      if (NO_FETCH_HOSTS.test(u.hostname)) throw new Error(`${u.hostname} does not allow automated reading.`);
      const txt = await rules(u.origin);
      if (txt === null) throw new Error(`${u.hostname} could not be reached.`);
      if (robotsDisallows(txt, `${u.pathname}${u.search}`)) throw new Error('Its robots.txt does not allow reading this page.');
    }
    let res: Response;
    try {
      res = await guardedFetch(url, { headers: { ...headers, accept: accept === 'json' ? 'application/json' : 'text/html' }, signal: AbortSignal.timeout(15000) });
    } catch (e) {
      throw new Error((e as Error).name === 'TimeoutError' ? `${u.hostname} did not answer in time.` : `${u.hostname} could not be read.`);
    }
    if (res.status === 429) throw new Error(`${u.hostname} is limiting requests just now. Try again later.`);
    if (!res.ok) throw new Error(`${u.hostname} answered with HTTP ${res.status}.`);
    if (res.url && NO_FETCH_HOSTS.test(new URL(res.url).hostname)) throw new Error('It redirected to a site that does not allow automated reading.');
    if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES * 2) throw new Error(`${u.hostname} sent a page that is too large to read.`);
    return (await res.text()).slice(0, accept === 'json' ? undefined : MAX_BYTES);
  };
}
