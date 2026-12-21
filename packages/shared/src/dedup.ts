import { canonicalizeUrl, normalizeCompany, normalizeTitle, normalizeWhitespace, textSimilarity } from './text';
import { createHash } from 'node:crypto';

export interface DedupCandidate {
  source: string;
  externalId?: string | null;
  url?: string | null;
  canonicalUrl?: string | null;
  title: string;
  company?: string | null;
  location?: string | null;
  description?: string | null;
}

/** Stable hash of company + title + location for fast candidate lookup. */
export function jobFingerprint(j: Pick<DedupCandidate, 'title' | 'company' | 'location'>): string {
  const key = [normalizeCompany(j.company), normalizeTitle(j.title), normalizeWhitespace((j.location ?? '').toLowerCase())].join('|');
  return createHash('sha1').update(key).digest('hex').slice(0, 20);
}

export type DedupReason = 'source_id' | 'canonical_url' | 'content' | null;

/**
 * Decide whether b is the same vacancy as a. Similar titles alone never merge:
 * company + normalized title + location must match AND descriptions must be near-identical.
 */
export function sameVacancy(a: DedupCandidate, b: DedupCandidate, threshold = 0.8): DedupReason {
  if (a.externalId && b.externalId && a.source === b.source && a.externalId === b.externalId) return 'source_id';
  const ua = a.canonicalUrl ?? canonicalizeUrl(a.url);
  const ub = b.canonicalUrl ?? canonicalizeUrl(b.url);
  if (ua && ub && ua === ub) return 'canonical_url';
  const ca = normalizeCompany(a.company);
  if (!ca || ca !== normalizeCompany(b.company)) return null;
  if (normalizeTitle(a.title) !== normalizeTitle(b.title)) return null;
  const la = normalizeWhitespace((a.location ?? '').toLowerCase());
  const lb = normalizeWhitespace((b.location ?? '').toLowerCase());
  if (la !== lb) return null;
  if (!a.description || !b.description) return null;
  return textSimilarity(a.description, b.description) >= threshold ? 'content' : null;
}
