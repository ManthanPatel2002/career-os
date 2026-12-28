/** The full registry of built-in adapters. User-defined sources are added at run time (custom.ts). */
import { CORE_ADAPTERS, MANUAL_SOURCES, type JobSourceAdapter, type RawJob } from './adapters';
import { detectAtsBoard, type AtsProvider } from './custom';
import { braveSearch } from './web-search';
import { WORLDWIDE_ADAPTERS } from './worldwide';

export const ADAPTERS: JobSourceAdapter[] = [...CORE_ADAPTERS, ...WORLDWIDE_ADAPTERS, braveSearch, ...MANUAL_SOURCES];
export const ADAPTER_MAP = new Map(ADAPTERS.map((a) => [a.info.key, a]));

/** Every ATS provider CareerOS can follow maps to the adapter with the same key. */
export const BOARD_PROVIDERS: AtsProvider[] = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio'];

const ATS_URL = /https?:\/\/[^\s"'<>)]*(?:greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|personio\.(?:de|com))[^\s"'<>)]*/gi;

/**
 * Find company job boards mentioned by listings (their URL, apply URL, or links in the text),
 * so CareerOS can offer to follow those companies directly.
 */
export function discoverBoards(jobs: Array<Pick<RawJob, 'url' | 'applyUrl' | 'description' | 'company'>>): Array<{ provider: AtsProvider; slug: string; company: string | null; seen: number }> {
  const found = new Map<string, { provider: AtsProvider; slug: string; company: string | null; seen: number }>();
  for (const j of jobs) {
    const urls = [j.url, j.applyUrl, ...((j.description ?? '').match(ATS_URL) ?? [])];
    for (const u of urls) {
      const b = detectAtsBoard(u ?? null);
      if (!b) continue;
      const k = `${b.provider}:${b.slug}`;
      const prev = found.get(k);
      if (prev) prev.seen++;
      else found.set(k, { ...b, company: j.company ?? null, seen: 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.seen - a.seen);
}

/**
 * Minimum minutes between two automated calls to a source (incremental scans respect it).
 * Remotive asks for a few requests per day; HN threads change slowly. Others: 60 min default.
 */
export const MIN_INTERVAL_MINUTES: Record<string, number> = { remotive: 360, hackernews: 720, mastodon: 120, bluesky: 120, workingnomads: 120, bundesagentur: 180, usajobs: 180, reed: 120, findwork: 120, adzuna: 120, jooble: 120, freelancer: 120 };
