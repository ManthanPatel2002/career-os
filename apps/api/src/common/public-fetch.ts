/**
 * Reading public web pages: an address guard for every hop, sites CareerOS never reads, and robots.txt.
 */
import * as dns from 'node:dns';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Agent, buildConnector } from 'undici';
import { config } from '../config';

/** Hosts whose pages CareerOS will not fetch (login walls / ToS forbid automated access). */
export const NO_FETCH_HOSTS = /(^|\.)(linkedin\.com|indeed\.(com|co\.in)|naukri\.com|glassdoor\.(com|co\.in)|foundit\.in|monsterindia\.com|instahyre\.com|cutshort\.io|hirist\.(tech|com)|internshala\.com|wellfound\.com|angel\.co|upwork\.com|fiverr\.com|freelancer\.com)$/i;

/** Addresses that are not on the public internet: own network, link-local, shared, reserved and multicast. */
const CLOSED_V4 = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) CLOSED_V4.addSubnet(net, bits);

/** The eight groups of an IPv6 address, however it is written. */
function groupsOf(ip: string): number[] {
  const v4 = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  const text = v4 ? `${v4[1]}${((Number(v4[2]) << 8) | Number(v4[3])).toString(16)}:${((Number(v4[4]) << 8) | Number(v4[5])).toString(16)}` : ip;
  const [head, tail] = text.split('::').map((x) => (x ? x.split(':').map((g) => parseInt(g, 16)) : []));
  return tail ? [...head!, ...Array<number>(8 - head!.length - tail.length).fill(0), ...tail] : head!;
}

/** Everything that is not surely public counts as private. An IPv4 address inside an IPv6 one is judged as what it is. */
function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return CLOSED_V4.check(ip);
  if (kind !== 6 || ip.includes('%')) return true;
  const g = groupsOf(ip);
  const inside = (at: number) => CLOSED_V4.check([g[at]! >> 8, g[at]! & 255, g[at + 1]! >> 8, g[at + 1]! & 255].join('.'));
  const starts = (...first: number[]) => first.every((x, i) => g[i] === x);
  if (starts(0, 0, 0, 0, 0, 0xffff) || starts(0x64, 0xff9b, 0, 0, 0, 0)) return inside(6); // mapped, and NAT64
  if (starts(0x2002)) return inside(1); // 6to4
  if (starts(0x2001, 0) || starts(0x2001, 0xdb8)) return true; // Teredo, documentation
  return g[0]! >> 13 !== 1; // public addresses are in 2000::/3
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

/**
 * The same rule once more at the moment of connecting, with the very address that is used. So a name that points somewhere
 * else between the check and the request gets nowhere, and neither does a redirect that fetch() follows by itself.
 */
export function publicAgent(resolve: LookupFunction = (h, o, cb) => dns.lookup(h, o, cb), closed = isPrivateIp): Agent {
  const refused = () => Object.assign(new Error('This address is not public'), { code: 'EADDRNOTPUBLIC' });
  const checked: LookupFunction = (host, options, cb) =>
    resolve(host, options, (err, address, family) => {
      const all = Array.isArray(address) ? address.map((a) => a.address) : [address];
      if (!err && (!all.length || all.some(closed))) return cb(refused(), '');
      cb(err, address, family);
    });
  const connect = buildConnector({ lookup: checked } as buildConnector.BuildOptions);
  return new Agent({
    connect: (o, cb) => {
      const host = o.hostname.replace(/^\[|\]$/g, '');
      if (isIP(host) && closed(host)) return cb(refused(), null);
      connect(o, cb);
    },
  });
}
let agent: Agent | undefined;
/** fetch() that can only connect to public addresses, on every hop. */
export const publicOnlyFetch: typeof fetch = (input, init) => fetch(input, { ...init, dispatcher: (agent ??= publicAgent()) } as unknown as RequestInit);

/** fetch() that re-checks every redirect hop against the SSRF guard (max 4 hops). */
export async function fetchPublic(url: string, headers: Record<string, string>, timeoutMs = 15000): Promise<Response> {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    const res = await publicOnlyFetch(current, { headers, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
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
    const res = await publicOnlyFetch(current, { ...init, redirect: 'manual' });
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
