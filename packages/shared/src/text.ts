const TRACKING_PARAMS = /^(utm_|ref$|refid$|trk|trackingid|src$|source$|gh_src$|lever-source|fbclid$|gclid$|mc_|_hs)/i;

/**
 * Repair text that was encoded twice, as in "whatâ\u0080\u0099s" for "what's". Some job feeds publish it that way.
 * Only runs that decode cleanly are changed, so correct accents stay as they are.
 */
export function fixEncoding(s: string): string {
  return s.replace(/[\u00c2-\u00f4][\u0080-\u00bf]{1,3}/g, (run) => {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(run, (c) => c.charCodeAt(0)));
    } catch {
      return run;
    }
  });
}

/** Remove HTML tags and decode the common entities. */
const ENTITIES: Record<string, string> = { middot: '·', bull: '•', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', euro: '€', pound: '£', reg: '®', trade: '™', copy: '©', zwnj: '', shy: '' };
export function stripHtml(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|ul|ol|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&(middot|bull|ndash|mdash|hellip|rsquo|lsquo|rdquo|ldquo|euro|pound|reg|trade|copy|zwnj|shy);/g, (_, n: string) => ENTITIES[n]!)
    .replace(/&#(\d+);/g, (_, n: string) => (Number(n) > 0x10ffff ? '' : String.fromCodePoint(Number(n))))
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, n: string) => (parseInt(n, 16) > 0x10ffff ? '' : String.fromCodePoint(parseInt(n, 16))))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

export function normalizeWhitespace(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Lowercase, drop punctuation and seniority noise so similar titles compare equal. */
export function normalizeTitle(title: string): string {
  return normalizeWhitespace(
    title
      .toLowerCase()
      .replace(/\(.*?\)/g, ' ')
      .replace(/react\.js|reactjs/g, 'react')
      .replace(/node\.js|nodejs/g, 'node')
      .replace(/next\.js|nextjs/g, 'next')
      .replace(/nest\.js|nestjs/g, 'nest')
      .replace(/full[\s-]?stack/g, 'fullstack')
      .replace(/back[\s-]?end/g, 'backend')
      .replace(/front[\s-]?end/g, 'frontend')
      .replace(/[^a-z0-9+# ]/g, ' '),
  );
}

export function normalizeCompany(company: string | null | undefined): string {
  if (!company) return '';
  return normalizeWhitespace(
    company
      .toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/\b(private|pvt|limited|ltd|llp|inc|llc|corp|corporation|technologies|technology|tech|solutions|software|labs|co)\b/g, ' ')
      .replace(/[^a-z0-9 ]/g, ' '),
  );
}

/** Canonical form of a URL: https, no tracking params, no fragment, no trailing slash. */
export function canonicalizeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    u.protocol = 'https:';
    u.hash = '';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    const keep = new URLSearchParams();
    [...u.searchParams.entries()]
      .filter(([k]) => !TRACKING_PARAMS.test(k))
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([k, v]) => keep.append(k, v));
    u.search = keep.toString() ? `?${keep.toString()}` : '';
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString();
  } catch {
    return null;
  }
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length > 1);
}

export function shingles(text: string, size = 3): Set<string> {
  const toks = tokenize(text);
  const out = new Set<string>();
  if (toks.length < size) {
    if (toks.length) out.add(toks.join(' '));
    return out;
  }
  for (let i = 0; i <= toks.length - size; i++) out.add(toks.slice(i, i + size).join(' '));
  return out;
}

export function jaccard<T>(a: Set<T>, b: Set<T>): number {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export function textSimilarity(a: string, b: string): number {
  return jaccard(shingles(a), shingles(b));
}

const STOP = new Set(
  'a an the and or of to in for on with at by from as is are be will we you our your this that it its their they us who what have has can able must should would about into across within using use work working strong good excellent experience years year team role job'.split(
    ' ',
  ),
);

/** TF-IDF-free bag-of-words cosine: deterministic fallback when no embeddings are configured. */
export function cosineBow(a: string, b: string): number {
  const va = new Map<string, number>();
  const vb = new Map<string, number>();
  for (const t of tokenize(a)) if (!STOP.has(t)) va.set(t, (va.get(t) ?? 0) + 1);
  for (const t of tokenize(b)) if (!STOP.has(t)) vb.set(t, (vb.get(t) ?? 0) + 1);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [, v] of va) na += v * v;
  for (const [, v] of vb) nb += v * v;
  for (const [k, v] of va) dot += v * (vb.get(k) ?? 0);
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

export function clamp(n: number, lo = 0, hi = 1): number {
  return Math.min(hi, Math.max(lo, n));
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Split long text into overlapping chunks on paragraph boundaries. */
export function chunkText(text: string, maxChars = 1200, overlap = 150): string[] {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  for (const p of paras) {
    if ((cur + '\n\n' + p).length > maxChars && cur) {
      chunks.push(cur);
      cur = cur.slice(Math.max(0, cur.length - overlap)) + '\n\n' + p;
    } else {
      cur = cur ? cur + '\n\n' + p : p;
    }
    while (cur.length > maxChars * 1.5) {
      chunks.push(cur.slice(0, maxChars));
      cur = cur.slice(maxChars - overlap);
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

/**
 * Names out of a free-text "interviewers" field: "Priya Shah (CTO), Ravi Kumar" → two names. Entries that do not look like
 * a person's name ("the hiring panel") are left out, so nobody is greeted as "Hi the".
 */
export function interviewerNames(text?: string | null): string[] {
  return (text ?? '')
    .split(/[,;\n]|\s+(?:and|&)\s+/i)
    .map((x) => x.replace(/\(.*?\)|\s[-–|].*$/g, '').trim())
    .filter((x) => /^\p{Lu}[\p{L}'’.-]*(?:\s\p{Lu}[\p{L}'’.-]*){0,3}$/u.test(x) && !/\b(?:Team|Panel|HR|Manager|Lead|Recruiter|Engineer|Interviewer|Department|CTO|CEO)\b/.test(x));
}

const IDS = /https?:\/\/\S+|\b[0-9a-f]{24}\b|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;
const ISO_DATE = /\b((?:19|20)\d\d)-(\d\d)(?:-(\d\d))?(?:T[\d:.]+(?:Z|[+-]\d\d:?\d\d)?)?/g;
/**
 * Figures a text really states, without thousands separators or leading zeros: "1,200" is 1200. Digits inside a record id,
 * a link, a clock time or a name such as "sha256" are not figures. The month and day of a date such as 2026-03-22 do not
 * back a claim like "22%", so they count only with `days`.
 */
export function figuresIn(text: string, opts: { days?: boolean } = {}): string[] {
  const plain = text.replace(IDS, ' ').replace(ISO_DATE, (_m, y: string, m: string, d?: string) => (opts.days ? ` ${y} ${m} ${d ?? ''} ` : ` ${y} `));
  return (plain.match(/(?<![\p{L}\p{N}_]|\d\.)\d[\d,]*(?:\.\d+)?(?!\d|\p{L}+\d)/gu) ?? []).map((n) => n.replace(/,/g, '').replace(/^0+(?=\d)/, ''));
}

/** An address from outside, if it is a real web address. `javascript:`, `data:` and the like never become a link. */
export function webAddress(u: string | null | undefined): string | null {
  const x = (u ?? '').trim();
  if (!/^https?:\/\//i.test(x) || x.length > 2000) return null;
  try { return new URL(x).hostname ? x : null; } catch { return null; }
}
