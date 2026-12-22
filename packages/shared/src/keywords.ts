import { extractSkills, skillKey } from './skills';

/**
 * Keyword match: which skills a post names stand in a document, word for word or under a known other name.
 * It says what is written, not what someone can do, and it is not the score of any employer's software.
 */
export interface KeywordMatch {
  found: string[];
  missing: string[];
  total: number;
  /** Null when the post names no skill. */
  pct: number | null;
}

/** Every text in a nested record, one per line. Ids and links are left out. */
export function textOf(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join('\n');
  if (v && typeof v === 'object') return Object.entries(v).filter(([k]) => !/^(_?id|.*Ids?|url|link)$/.test(k)).map(([, x]) => textOf(x)).filter(Boolean).join('\n');
  return '';
}

export function keywordMatch(document: unknown, wanted: string[]): KeywordMatch {
  const text = textOf(document);
  const lower = text.toLowerCase();
  const own = new Set(extractSkills(text).map(skillKey));
  const names = [...new Map(wanted.map((s) => [skillKey(s), s])).values()];
  const has = (s: string) => own.has(skillKey(s)) || new RegExp(`(?<![\\p{L}\\p{N}])${s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(lower);
  const found = names.filter(has);
  return { found, missing: names.filter((s) => !found.includes(s)), total: names.length, pct: names.length ? Math.round((100 * found.length) / names.length) : null };
}
