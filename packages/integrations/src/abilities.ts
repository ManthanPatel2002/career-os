/** What each source can do, and what it cannot. The page shows both, so a search is never called complete when it is not. */
import type { SourceInfo } from './adapters';

export interface SourceAbilities {
  group: 'Open job sites' | 'Posts by people' | 'Company job boards' | 'With your own key' | 'Web search' | 'Links only';
  /** Looks for your words itself. Without it, CareerOS reads the newest listings and keeps the ones that fit. */
  words: boolean;
  /** Takes a place. */
  place: boolean;
  /** Reads more than one page of the answer in a research. */
  pages: boolean;
  /** Gives the whole text, or only a short part of it. */
  text: 'full' | 'short';
  /** Says when a listing was published. */
  dates: boolean;
  /** What to know before you trust a missing result. */
  limits: string[];
}

const OPEN = { words: false, place: false, pages: false, text: 'full', dates: true, limits: [] as string[] } as const;
const board = { ...OPEN, group: 'Company job boards', limits: ['Only the companies you follow'] } as const;
const keyed = { ...OPEN, group: 'With your own key', words: true, place: true, pages: true, text: 'short' } as const;
const open = { ...OPEN, group: 'Open job sites' } as const;
const posts = { ...OPEN, group: 'Posts by people', pages: true, limits: ['Only the hashtags you choose', 'The newest posts only'] } as const;

const TABLE: Record<string, Omit<SourceAbilities, 'limits'> & { limits: readonly string[] }> = {
  remotive: { ...open, words: true, limits: ['Remote jobs only', 'Listings arrive a day late'] },
  arbeitnow: { ...open, pages: true, limits: ['Only its newest pages', 'Remote jobs only'] },
  remoteok: { ...open, limits: ['Its newest jobs only', 'Remote jobs only'] },
  himalayas: { ...open, words: true, pages: true, limits: ['Remote jobs only', 'At most 60 for each word'] },
  jobicy: { ...open, limits: ['Remote jobs only', 'At most 50, for one region'] },
  themuse: { ...open, pages: true, limits: ['Remote and flexible jobs only', 'Mostly the United States'] },
  workingnomads: { ...open, limits: ['Its newest jobs only', 'Remote jobs only'] },
  weworkremotely: { ...open, limits: ['Its newest jobs only', 'Remote jobs only'] },
  bundesagentur: { ...open, words: true, pages: true, text: 'short', limits: ['Germany only'] },
  hackernews: { ...posts, limits: ['The threads of this month only', 'Mostly technology companies'] },
  mastodon: posts,
  bluesky: posts,
  rss: { ...open, limits: ['Only the feeds you add', 'What a feed shows today'] },
  adzuna: { ...keyed, limits: ['Shows the start of a text only', 'Listings of the last 30 days'] },
  jooble: { ...keyed, limits: ['Shows a short part of a text only'] },
  findwork: { ...keyed, place: false, text: 'full', limits: ['Remote jobs only', 'Developer jobs only'] },
  reed: { ...keyed, place: false, limits: ['United Kingdom only', 'Shows the start of a text only'] },
  brave_search: { ...keyed, group: 'Web search', pages: false, text: 'full', limits: ['At most 6 searches in one research', 'Only pages that allow reading and give job details for machines', 'Other pages come as links'] },
  freelancer: { ...keyed, place: false, text: 'full', limits: ['Freelance projects only', 'Projects in English, unless you choose other languages', 'Removed after a day without a new look'] },
  usajobs: { ...keyed, place: false, text: 'full', limits: ['US government only'] },
};

export function abilitiesOf(info: Pick<SourceInfo, 'key' | 'access'>): SourceAbilities {
  const t = TABLE[info.key] ?? (info.access === 'company_board' ? board : info.access === 'manual' ? { ...OPEN, group: 'Links only' as const, dates: false, limits: ['This site does not allow automatic reading. CareerOS opens its own search for you'] } : { ...open, limits: ['Only what this address shows'] });
  return { ...t, limits: [...t.limits] };
}
