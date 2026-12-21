/**
 * User-defined sources: sources are data, not code.
 *
 * A custom source is a stored definition (RSS/Atom feed, JSON feed, company careers page, or an
 * MCP tool) that this module turns into a normal JobSourceAdapter at run time. Nothing here logs in,
 * bypasses access controls or scrapes beyond the single public URL the user added.
 */
import { stripHtml } from '@careeros/shared';
import { z } from 'zod';
import { dateOrNull, getJson, getText, parseRss, type AdapterContext, type JobSourceAdapter, type RawJob } from './adapters';

const fieldMap = z.object({
  id: z.string().max(100).optional(),
  title: z.string().max(100),
  url: z.string().max(100),
  company: z.string().max(100).optional(),
  location: z.string().max(100).optional(),
  description: z.string().max(100).optional(),
  postedAt: z.string().max(100).optional(),
  remote: z.string().max(100).optional(),
  salary: z.string().max(100).optional(),
});
export type FieldMap = z.infer<typeof fieldMap>;

const httpsUrl = z.string().url().max(2000).refine((u) => u.startsWith('https://'), 'Must be an https:// URL');
const base = {
  label: z.string().min(2).max(80),
  /** Only an explicit statement makes a job remote; this default applies when the source is remote-only. */
  remoteOnly: z.boolean().default(false),
  defaultLocation: z.string().max(120).nullable().default(null),
  kind: z.enum(['job', 'freelance', 'contract']).default('job'),
};

export const customSourceDefSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rss'), url: httpsUrl, ...base }),
  z.object({ type: z.literal('json_feed'), url: httpsUrl, itemsPath: z.string().max(100).default(''), fields: fieldMap, ...base }),
  z.object({ type: z.literal('career_page'), url: httpsUrl, company: z.string().max(120).nullable().default(null), ...base }),
  z.object({ type: z.literal('mcp_tool'), serverId: z.string().min(1).max(64), tool: z.string().min(1).max(128), args: z.record(z.string(), z.unknown()).default({}), itemsPath: z.string().max(100).default(''), fields: fieldMap, ...base }),
]);
export type CustomSourceDef = z.infer<typeof customSourceDefSchema>;

/** Read "a.b.0.c" from an object. Returns undefined when any segment is missing. */
export function pick(obj: unknown, path: string | undefined): unknown {
  if (!path) return obj;
  let cur: any = obj;
  for (const seg of path.split('.').filter(Boolean)) {
    if (cur === null || cur === undefined) return undefined;
    cur = Array.isArray(cur) && /^\d+$/.test(seg) ? cur[Number(seg)] : cur[seg];
  }
  return cur;
}

const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null);

/** Map arbitrary JSON items with a user-provided field map. Items without a title or URL are dropped. */
export function mapItems(items: unknown, fields: FieldMap, def: { remoteOnly: boolean; defaultLocation: string | null; kind: RawJob['kind'] }): RawJob[] {
  if (!Array.isArray(items)) return [];
  const out: RawJob[] = [];
  for (const it of items.slice(0, 500)) {
    const title = str(pick(it, fields.title));
    const url = str(pick(it, fields.url));
    if (!title || !url || !/^https?:\/\//.test(url)) continue;
    const remoteRaw = fields.remote ? pick(it, fields.remote) : undefined;
    const location = str(pick(it, fields.location)) ?? def.defaultLocation;
    const remote = remoteRaw === true || (typeof remoteRaw === 'string' && /remote|true|yes/i.test(remoteRaw)) || def.remoteOnly || /\bremote\b/i.test(location ?? '') ? true : null;
    out.push({
      externalId: str(pick(it, fields.id)) ?? url,
      url,
      title: stripHtml(title).slice(0, 300),
      company: str(pick(it, fields.company)),
      location,
      remote,
      description: stripHtml(str(pick(it, fields.description)) ?? '').slice(0, 20000),
      salaryText: str(pick(it, fields.salary)),
      postedAt: dateOrNull(pick(it, fields.postedAt)),
      kind: def.kind,
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------
// schema.org JobPosting (career pages)
// ------------------------------------------------------------------------------------------

function* walkJsonLd(node: any): Generator<any> {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) yield* walkJsonLd(n);
    return;
  }
  const t = node['@type'];
  if (t === 'JobPosting' || (Array.isArray(t) && t.includes('JobPosting'))) yield node;
  if (node['@graph']) yield* walkJsonLd(node['@graph']);
  if (node.itemListElement) yield* walkJsonLd(node.itemListElement.map?.((e: any) => e.item ?? e));
}

/** Extract schema.org JobPosting objects that the employer itself published in JSON-LD. */
export function parseJobPostingJsonLd(html: string, pageUrl: string, fallbackCompany: string | null = null): RawJob[] {
  const out: RawJob[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    for (const jp of walkJsonLd(data)) {
      const loc = Array.isArray(jp.jobLocation) ? jp.jobLocation[0] : jp.jobLocation;
      const addr = loc?.address ?? {};
      const locText = [addr.addressLocality, addr.addressRegion, typeof addr.addressCountry === 'string' ? addr.addressCountry : addr.addressCountry?.name].filter(Boolean).join(', ') || null;
      const remote = jp.jobLocationType === 'TELECOMMUTE' ? true : null;
      const url = str(jp.url) ?? pageUrl;
      const sal = jp.baseSalary?.value;
      out.push({
        externalId: str(jp.identifier?.value ?? jp.identifier) ?? `${url}#${jp.title}`,
        url,
        title: stripHtml(String(jp.title ?? '')).slice(0, 300),
        company: str(jp.hiringOrganization?.name) ?? fallbackCompany,
        location: locText ?? (remote ? 'Remote' : null),
        remote,
        country: typeof addr.addressCountry === 'string' ? addr.addressCountry : (addr.addressCountry?.name ?? null),
        description: stripHtml(String(jp.description ?? '')).slice(0, 20000),
        employmentType: Array.isArray(jp.employmentType) ? jp.employmentType.join(', ') : str(jp.employmentType),
        salaryText: sal ? [jp.baseSalary.currency, sal.minValue ?? sal.value, sal.maxValue, sal.unitText].filter(Boolean).join(' ') : null,
        postedAt: dateOrNull(jp.datePosted),
        expiresAt: dateOrNull(jp.validThrough),
      });
    }
  }
  return out.filter((j) => j.title);
}

// ------------------------------------------------------------------------------------------
// ATS board detection (for auto-discovery of company boards)
// ------------------------------------------------------------------------------------------

export type AtsProvider = 'greenhouse' | 'lever' | 'ashby' | 'workable' | 'smartrecruiters' | 'recruitee' | 'personio';

const ATS_PATTERNS: Array<[AtsProvider, RegExp]> = [
  ['greenhouse', /^https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i],
  ['lever', /^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([a-z0-9_.-]+)/i],
  ['ashby', /^https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i],
  ['workable', /^https?:\/\/apply\.workable\.com\/([a-z0-9_-]+)/i],
  ['smartrecruiters', /^https?:\/\/(?:jobs|careers)\.smartrecruiters\.com\/([a-z0-9_-]+)/i],
  ['recruitee', /^https?:\/\/([a-z0-9-]+)\.recruitee\.com/i],
  ['personio', /^https?:\/\/([a-z0-9-]+)\.jobs\.personio\.(?:de|com)/i],
];

export function detectAtsBoard(url: string | null | undefined): { provider: AtsProvider; slug: string } | null {
  if (!url) return null;
  for (const [provider, re] of ATS_PATTERNS) {
    const m = url.match(re);
    if (m && m[1] && !['embed', 'jobs', 'api', 'v1'].includes(m[1].toLowerCase())) return { provider, slug: decodeURIComponent(m[1]).toLowerCase() };
  }
  return null;
}

// ------------------------------------------------------------------------------------------
// Factory
// ------------------------------------------------------------------------------------------

export interface CustomAdapterDeps {
  /** Calls an MCP tool through the MCP manager (which applies permissions and logging). Returns parsed JSON or text. */
  callMcpTool?: (serverId: string, tool: string, args: Record<string, unknown>) => Promise<{ structured: unknown; text: string }>;
}

export function buildCustomAdapter(key: string, def: CustomSourceDef, deps: CustomAdapterDeps = {}): JobSourceAdapter {
  const common = {
    key,
    label: def.label,
    website: def.type === 'mcp_tool' ? `mcp://${def.serverId}/${def.tool}` : def.url,
    authentication: 'None (public URL you added)',
    credentials: [],
    rateLimit: 'One request per run; incremental scans respect the per-source interval.',
    freeTier: 'Free.',
    terms: 'You added this source. Use it only where its owner allows automated reading.',
    coverage: def.defaultLocation ?? (def.remoteOnly ? 'Remote' : 'As listed'),
  };
  const meta = { remoteOnly: def.remoteOnly, defaultLocation: def.defaultLocation, kind: def.kind };

  const fetchItems = async (ctx: AdapterContext): Promise<RawJob[]> => {
    switch (def.type) {
      case 'rss':
        return parseRss(await getText(ctx, def.url)).map((it) => ({
          externalId: it.guid ?? it.link,
          url: it.link,
          title: it.title,
          company: null,
          location: def.defaultLocation,
          remote: def.remoteOnly || /\bremote\b/i.test(it.title) ? true : null,
          description: it.description,
          postedAt: dateOrNull(it.pubDate),
          kind: def.kind,
          authorName: it.author,
        }));
      case 'json_feed':
        return mapItems(pick(await getJson(ctx, def.url), def.itemsPath), def.fields, meta);
      case 'career_page': {
        const jobs = parseJobPostingJsonLd(await getText(ctx, def.url), def.url, def.company);
        if (!jobs.length) throw new Error('No schema.org JobPosting data on this page. Add the company’s ATS board or a feed instead.');
        return jobs.map((j) => ({ ...j, location: j.location ?? def.defaultLocation, remote: j.remote ?? (def.remoteOnly ? true : null), kind: def.kind }));
      }
      case 'mcp_tool': {
        if (!deps.callMcpTool) throw new Error('MCP manager is not available');
        const r = await deps.callMcpTool(def.serverId, def.tool, def.args);
        let data = r.structured;
        if (!data) {
          try {
            data = JSON.parse(r.text);
          } catch {
            throw new Error('The MCP tool did not return structured JSON that CareerOS can map');
          }
        }
        return mapItems(pick(data, def.itemsPath), def.fields, meta);
      }
    }
  };

  return {
    info: {
      ...common,
      access: def.type === 'mcp_tool' ? 'mcp' : def.type === 'career_page' ? 'company_board' : 'feed',
      description: `Custom ${def.type.replace('_', ' ')} source`,
    },
    async search(q, ctx) {
      return (await fetchItems(ctx)).slice(0, Math.max(q.limit * 4, 50));
    },
    async healthCheck(ctx) {
      const items = await fetchItems(ctx);
      return { ok: items.length > 0, detail: items.length ? `${items.length} listings readable` : 'Reachable, but no listings could be mapped' };
    },
  };
}
