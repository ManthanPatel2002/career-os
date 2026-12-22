/**
 * Portfolio entries: generated only from facts (a synced GitHub repository or a verified profile
 * project), checked before review, and rendered into a file in the user's own portfolio
 * repository. Publishing happens through a pull request the user approves; CareerOS never merges.
 */
import { METRIC_RE } from './messages';

export const PORTFOLIO_FORMATS = ['json', 'markdown'] as const;
export type PortfolioFormat = (typeof PORTFOLIO_FORMATS)[number];

export interface PortfolioEntry {
  slug: string;
  title: string;
  summary: string;
  highlights: string[];
  techStack: string[];
  links: { label: string; url: string }[];
  repo?: string | null;
}

export interface RepoFacts {
  name: string;
  fullName: string;
  description?: string | null;
  htmlUrl?: string | null;
  homepage?: string | null;
  private?: boolean;
  fork?: boolean;
  archived?: boolean;
  languages?: Record<string, number> | null;
  topics?: string[];
  readmeExcerpt?: string | null;
  detectedSkills?: string[];
}

export interface PortfolioIssue {
  level: 'error' | 'warning';
  code: 'title' | 'summary' | 'placeholder' | 'unknown_link' | 'insecure_link' | 'unsupported_number' | 'private_repo' | 'empty_stack';
  message: string;
}

export const portfolioSlug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'project';

/** "hospital-management_system" -> "Hospital Management System". Only the repo's own name is used. */
export const humanizeRepoName = (n: string) =>
  n
    .replace(/[-_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase());

/** The first README sentence that reads like a description (not a heading, badge or command). */
export function readmeSentence(readme: string | null | undefined): string | null {
  if (!readme) return null;
  const sentences = readme.split(/(?<=[.!?])\s+/);
  const s = sentences.find((x) => x.length >= 40 && x.length <= 280 && /[a-z]{3,}/.test(x) && !/https?:|\$ |npm |pnpm |yarn |pip |docker |shields\.io|badge/i.test(x));
  return s ? s.trim() : null;
}

/** Text everything in an entry must be supported by. */
export function repoEvidenceText(r: RepoFacts): string {
  return [r.name, r.fullName, r.description, r.homepage, (r.topics ?? []).join(' '), r.readmeExcerpt, (r.detectedSkills ?? []).join(' '), Object.keys(r.languages ?? {}).join(' ')].filter(Boolean).join('\n');
}

/**
 * A draft entry built only from repository facts. No outcome, metric or user count is added:
 * highlights state what the repository shows (languages, topics), nothing more.
 */
export function entryFromRepo(r: RepoFacts): PortfolioEntry & { evidence: string[] } {
  const evidence: string[] = [`github:${r.fullName}`];
  const fromReadme = r.description ? null : readmeSentence(r.readmeExcerpt);
  if (r.description) evidence.push('repository description');
  if (fromReadme) evidence.push('README');
  const stack = [...new Set(r.detectedSkills ?? [])].slice(0, 12);
  const summary = (r.description?.trim() || fromReadme || `${humanizeRepoName(r.name)}: a project in ${stack.slice(0, 3).join(', ') || 'my GitHub'}.`).replace(/\s+/g, ' ');
  const langs = Object.entries(r.languages ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k]) => k);
  const highlights: string[] = [];
  if (langs.length) highlights.push(`Written mainly in ${langs.join(', ')}.`);
  if (stack.length) highlights.push(`Uses ${stack.slice(0, 8).join(', ')}.`);
  const topics = (r.topics ?? []).slice(0, 6);
  if (topics.length) highlights.push(`Topics: ${topics.join(', ')}.`);
  const links: PortfolioEntry['links'] = [];
  if (!r.private && r.htmlUrl) links.push({ label: 'Source code', url: r.htmlUrl });
  if (r.homepage && /^https:\/\//.test(r.homepage)) links.push({ label: 'Live site', url: r.homepage });
  return { slug: portfolioSlug(r.name), title: humanizeRepoName(r.name), summary, highlights, techStack: stack, links, repo: r.private ? null : r.fullName, evidence };
}

const normUrl = (u: string) => u.trim().replace(/[.,;:!?)]+$/, '').replace(/\/+$/, '').toLowerCase();

/**
 * Checks before an entry may be reviewed or published. Errors block; warnings are shown.
 * `allowedLinks`: the repository URL and homepage plus the links in the user's profile.
 * `evidenceText`: repository facts / the verified profile item the entry was built from.
 */
export function checkPortfolioEntry(e: Pick<PortfolioEntry, 'title' | 'summary' | 'highlights' | 'techStack' | 'links'>, ctx: { allowedLinks: string[]; evidenceText: string; privateRepo?: boolean }): PortfolioIssue[] {
  const out: PortfolioIssue[] = [];
  if (!e.title || e.title.trim().length < 2 || e.title.length > 100) out.push({ level: 'error', code: 'title', message: 'Title must be 2–100 characters.' });
  if (!e.summary || e.summary.trim().length < 20 || e.summary.length > 600) out.push({ level: 'error', code: 'summary', message: 'Summary must be 20–600 characters.' });
  const text = [e.title, e.summary, ...e.highlights].join('\n');
  if (/\[[A-Z][^\]]{1,40}\]|\{\{[^}]+\}\}|<[A-Z][A-Za-z ]{1,30}>|\bTODO\b|lorem ipsum/i.test(text)) out.push({ level: 'error', code: 'placeholder', message: 'Fill in or remove the placeholder text.' });
  const allowed = new Set(ctx.allowedLinks.filter(Boolean).map(normUrl));
  for (const l of e.links) {
    if (!/^https:\/\//i.test(l.url)) out.push({ level: 'error', code: 'insecure_link', message: `Use an https:// link: ${l.url}` });
    else if (!allowed.has(normUrl(l.url))) out.push({ level: 'error', code: 'unknown_link', message: `Link is not this repository, its homepage or a link in your profile: ${l.url}` });
  }
  for (const u of text.match(/https?:\/\/[^\s)>\]]+/g) ?? []) if (!allowed.has(normUrl(u))) out.push({ level: 'error', code: 'unknown_link', message: `Link in the text is not from this repository or your profile: ${u}` });
  const ev = ctx.evidenceText.toLowerCase();
  const flagged = new Set<string>();
  for (const m of new Set(text.match(METRIC_RE) ?? [])) {
    const core = m.replace(/\s+/g, ' ').trim().toLowerCase();
    const digits = core.match(/\d[\d,.]*/)?.[0]?.replace(/[.,]+$/, '') ?? '';
    if (digits && !ev.includes(core) && !ev.includes(digits)) {
      flagged.add(digits);
      out.push({ level: 'error', code: 'unsupported_number', message: `“${m.trim()}” is not in the repository or your profile. Remove it or add the evidence first.` });
    }
  }
  // Stricter than messages: any number of 3+ characters (counts, years, amounts) must be in the evidence.
  const prose = text.replace(/https?:\/\/\S+/g, '');
  for (const raw of new Set(prose.match(/\d[\d,.]*\d|\d/g) ?? [])) {
    const n = raw.replace(/[.,]+$/, '');
    if (n.length < 3 || flagged.has(n) || ev.includes(n)) continue;
    const words = prose.slice(prose.indexOf(raw)).match(/^[\d,.]+\s*[%+xk]?\s*[\p{L}-]*/u)?.[0]?.trim() ?? n;
    out.push({ level: 'error', code: 'unsupported_number', message: `“${words}” is not in the repository or your profile. Remove it or add the evidence first.` });
  }
  if (ctx.privateRepo) out.push({ level: 'warning', code: 'private_repo', message: 'This repository is private. The portfolio entry will not link to it.' });
  if (!e.techStack.length) out.push({ level: 'warning', code: 'empty_stack', message: 'No technologies listed.' });
  return out;
}

export const MD_START = '<!-- careeros:projects:start -->';
export const MD_END = '<!-- careeros:projects:end -->';

function mdEntry(e: PortfolioEntry) {
  const lines = [`### ${e.title.replace(/\n/g, ' ')}`, `<!-- careeros:slug ${e.slug} -->`, '', e.summary.trim()];
  if (e.highlights.length) lines.push('', ...e.highlights.map((h) => `- ${h.replace(/\n/g, ' ')}`));
  if (e.techStack.length) lines.push('', `**Tech:** ${e.techStack.join(', ')}`);
  if (e.links.length) lines.push('', e.links.map((l) => `[${l.label.replace(/[[\]]/g, '')}](${l.url})`).join(' · '));
  return lines.join('\n');
}

/** Parse the entries CareerOS wrote in a previous markdown block, keyed by slug. */
function mdBlockEntries(block: string): Map<string, string> {
  const map = new Map<string, string>();
  const parts = block.split(/\n(?=### )/);
  for (const p of parts) {
    const slug = p.match(/<!-- careeros:slug ([a-z0-9-]+) -->/)?.[1];
    if (slug) map.set(slug, p.trim());
  }
  return map;
}

export interface RenderResult {
  content: string;
  added: string[];
  updated: string[];
}

/**
 * Merge entries into the existing file. Entries are matched by slug: existing ones are updated,
 * new ones appended, and nothing else in the file is removed or reordered.
 *  - json: the file is a JSON array of objects, or an object with a "projects" array.
 *  - markdown: only the block between the CareerOS markers is changed (it is appended if absent).
 * Throws when the existing file is not in a shape CareerOS can safely edit.
 */
/** Keys and conventions of the entries already in a JSON projects list, so CareerOS writes the same shape (sites often validate it strictly). */
interface JsonShape {
  keys: Set<string>;
  required: Set<string>;
  stackKey: 'stack' | 'techStack' | null;
  objectHighlights: boolean;
}

/**
 * Only files whose entries follow a different convention (a `stack` list, or highlights as objects) are written in their own shape;
 * any other list keeps CareerOS's native fields, plus whatever extra fields its entries already have.
 */
function jsonShape(list: any[]): JsonShape | null {
  const objs = list.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
  const objectHighlights = objs.some((o) => Array.isArray(o.highlights) && o.highlights.some((h: unknown) => h && typeof h === 'object'));
  const usesStack = objs.some((o) => 'stack' in o);
  if (!objs.length || (!objectHighlights && !usesStack)) return null;
  const keys = new Set<string>();
  for (const o of objs) for (const k of Object.keys(o)) keys.add(k);
  const required = new Set([...keys].filter((k) => objs.every((o) => k in o)));
  return { keys, required, stackKey: usesStack ? 'stack' : keys.has('techStack') ? 'techStack' : null, objectHighlights };
}

function shapedEntry(e: PortfolioEntry, shape: JsonShape, isNew: boolean) {
  const obj: Record<string, unknown> = {};
  if (shape.keys.has('slug')) obj.slug = e.slug;
  if (shape.keys.has('title')) obj.title = e.title;
  if (shape.keys.has('summary')) obj.summary = e.summary;
  if (shape.stackKey) obj[shape.stackKey] = e.techStack;
  if (shape.keys.has('highlights')) {
    if (shape.objectHighlights) {
      obj.highlights = e.highlights.map((h) => {
        const m = /^\s*([^:]{2,80}):\s+(.+)$/.exec(h);
        if (!m) throw new Error(`This file stores highlights as a title and a description. Write each highlight as "Title: description" (for example "Audit logs: Tracked logins and record changes."). Not in that form: "${h.slice(0, 60)}"`);
        return { title: m[1]!.trim(), description: m[2]!.trim() };
      });
    } else obj.highlights = e.highlights;
  }
  if (shape.keys.has('links')) obj.links = e.links;
  if (shape.keys.has('repo') && e.repo) obj.repo = e.repo;
  if (isNew) {
    const missing = [...shape.required].filter((k) => !(k in obj));
    if (missing.length) throw new Error(`"${e.title}" is new in this file, and every entry here also needs: ${missing.join(', ')}. CareerOS does not invent those. Add the project on your site first (with those fields), then CareerOS can update its title, summary, stack and highlights.`);
  }
  return obj;
}

/**
 * JSON.stringify with 2-space indents, except that lists of plain values (and flat objects) stay on one line when the existing file writes them that way
 * (formatters such as Prettier do), so a pull request changes only the lines whose content changed.
 */
export function stringifyLike(existing: string | null, value: unknown): string {
  const inline = (existing ?? '').split('\n').filter((l) => /^\s*(?:"[^"]*":\s*)?\[(?:\s*(?:"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*|true|false|null)\s*,?)+\]\s*,?\s*$/.test(l));
  const inlineObjects = (existing ?? '').split('\n').filter((l) => /^\s*(?:"[^"]*":\s*)?\{\s*"[^"]*":.*\}\s*,?\s*$/.test(l));
  if (!inline.length && !inlineObjects.length) return JSON.stringify(value, null, 2);
  const width = Math.max(80, ...[...inline, ...inlineObjects].map((l) => l.length));
  const walk = (v: unknown, indent: string, prefix: string): string => {
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      if (v.every((x) => x === null || typeof x !== 'object')) {
        const one = `[${v.map((x) => JSON.stringify(x)).join(', ')}]`;
        if (indent.length + prefix.length + one.length + 1 <= width) return one;
      }
      const inner = indent + '  ';
      return `[\n${v.map((x) => inner + walk(x, inner, '')).join(',\n')}\n${indent}]`;
    }
    if (v && typeof v === 'object') {
      const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
      if (!entries.length) return '{}';
      const flat = (x: unknown) => x === null || typeof x !== 'object' || (Array.isArray(x) && x.every((y) => y === null || typeof y !== 'object'));
      if (inlineObjects.length && entries.every(([, x]) => flat(x))) {
        const one = `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${Array.isArray(x) ? `[${x.map((y) => JSON.stringify(y)).join(', ')}]` : JSON.stringify(x)}`).join(', ')} }`;
        if (indent.length + prefix.length + one.length + 1 <= width) return one;
      }
      const inner = indent + '  ';
      return `{\n${entries.map(([k, x]) => { const key = `${JSON.stringify(k)}: `; return inner + key + walk(x, inner, key); }).join(',\n')}\n${indent}}`;
    }
    return JSON.stringify(v);
  };
  return walk(value, '', '');
}

export function renderPortfolioFile(format: PortfolioFormat, existing: string | null, entries: PortfolioEntry[]): RenderResult {
  const added: string[] = [];
  const updated: string[] = [];
  if (format === 'json') {
    let doc: any = null;
    if (existing && existing.trim()) {
      try {
        doc = JSON.parse(existing);
      } catch {
        throw new Error('The existing file is not valid JSON. Choose another path or fix the file first.');
      }
    }
    const list: any[] = doc === null ? [] : Array.isArray(doc) ? doc : Array.isArray(doc?.projects) ? doc.projects : null as any;
    if (!list) throw new Error('The existing JSON file is neither a list nor an object with a "projects" list. Choose another path.');
    const shape = jsonShape(list);
    for (const e of entries) {
      const norm = (t: unknown) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      let i = list.findIndex((x) => x && typeof x === 'object' && x.slug === e.slug);
      // The site may already list this project under its own slug: match the title, and keep the site's slug.
      if (i < 0) i = list.findIndex((x) => x && typeof x === 'object' && norm(x.title) && norm(x.title) === norm(e.title));
      const obj: Record<string, unknown> = shape ? shapedEntry(e, shape, i < 0) : { slug: e.slug, title: e.title, summary: e.summary, highlights: e.highlights, techStack: e.techStack, links: e.links, ...(e.repo ? { repo: e.repo } : {}) };
      if (i >= 0 && typeof list[i].slug === 'string') obj.slug = list[i].slug;
      if (i >= 0) {
        list[i] = { ...list[i], ...obj };
        updated.push(String(obj.slug ?? e.slug));
      } else {
        list.push(obj);
        added.push(e.slug);
      }
    }
    const out = doc === null || Array.isArray(doc) ? list : { ...doc, projects: list };
    return { content: `${stringifyLike(existing, out)}\n`, added, updated };
  }
  const text = existing ?? '';
  const s = text.indexOf(MD_START);
  const en = text.indexOf(MD_END);
  if ((s >= 0) !== (en >= 0) || (s >= 0 && en < s)) throw new Error('The file has a broken CareerOS block (one marker missing). Fix the file or choose another path.');
  const current = s >= 0 ? mdBlockEntries(text.slice(s + MD_START.length, en)) : new Map<string, string>();
  for (const e of entries) {
    (current.has(e.slug) ? updated : added).push(e.slug);
    current.set(e.slug, mdEntry(e));
  }
  const block = `${MD_START}\n${[...current.values()].join('\n\n')}\n${MD_END}`;
  const content = s >= 0 ? text.slice(0, s) + block + text.slice(en + MD_END.length) : `${text}${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : '# Projects\n\n'}${block}\n`;
  return { content, added, updated };
}

export function portfolioPrBody(entries: PortfolioEntry[], r: RenderResult, path: string) {
  return [
    `This pull request was opened by CareerOS after you approved it. It changes only \`${path}\`.`,
    '',
    ...entries.map((e) => `- ${r.added.includes(e.slug) ? 'Add' : 'Update'} **${e.title}**`),
    '',
    'Every entry was built from your repository or verified profile facts and reviewed by you in CareerOS. Review the diff and merge it yourself. CareerOS never merges.',
  ].join('\n');
}
