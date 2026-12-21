import { LOCATION_TIER_SLUGS, type LocationTier, type WorkMode } from './constants';

const AHMEDABAD = ['ahmedabad', 'amdavad', 'ahemdabad', 'ahmadabad', 'sanand', 'bopal', 'sg highway', 'prahlad nagar', 'satellite, ahmedabad'];
const GANDHINAGAR = ['gandhinagar', 'gift city', 'gift-city', 'infocity gandhinagar'];
const GUJARAT_CITIES = [
  'gujarat',
  'surat',
  'vadodara',
  'baroda',
  'rajkot',
  'bhavnagar',
  'jamnagar',
  'junagadh',
  'anand',
  'nadiad',
  'mehsana',
  'bharuch',
  'vapi',
  'navsari',
  'morbi',
  'gandhidham',
  'valsad',
  'kalol',
];
const INDIA_TERMS = [
  'india',
  'bengaluru',
  'bangalore',
  'mumbai',
  'pune',
  'hyderabad',
  'chennai',
  'delhi',
  'new delhi',
  'noida',
  'gurugram',
  'gurgaon',
  'kolkata',
  'jaipur',
  'indore',
  'kochi',
  'chandigarh',
  'coimbatore',
  'nagpur',
  'lucknow',
  'bhubaneswar',
  'thiruvananthapuram',
  'mohali',
  'navi mumbai',
  'thane',
];
const REMOTE_TERMS = ['remote', 'work from home', 'wfh', 'anywhere', 'distributed', 'telecommute'];
const WORLDWIDE_TERMS = ['worldwide', 'anywhere in the world', 'global', 'world', 'international'];
const APAC_TERMS = ['apac', 'asia', 'south asia', 'ist', 'gmt+5:30', 'utc+5:30', 'utc +5:30'];
const RELOCATION = /\b(relocation (support|assistance|package|provided)|visa sponsorship|sponsor(ship)? (a |your )?visa|we (will )?sponsor)\b/i;
const STARTUP = /\b(start-?up|early[- ]stage|seed[- ](stage|funded|round)|pre-seed|series [ab]\b|founding (engineer|developer|team)|yc[- ]backed|y combinator)\b/i;

function hasAny(hay: string, needles: string[]): boolean {
  return needles.some((n) => new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(hay));
}

export interface LocationClassification {
  tier: LocationTier;
  workMode: WorkMode;
  /** True when the job explicitly allows candidates from India. */
  indiaEligible: boolean;
  city: string | null;
  /** International onsite only: relocation or visa sponsorship is mentioned. */
  relocation: boolean;
}

/**
 * Classify a job location into the CareerOS v2 priority tiers.
 * Onsite/hybrid Gujarat jobs keep their city tier (1-3). Remote jobs open to India are tier 4,
 * other Indian jobs tier 5, other remote jobs tier 6. Freelance/contract work with no local tier
 * is 7. A known non-Indian onsite location is 8. Anything else (including a missing location) is 0.
 */
export function classifyLocation(input: {
  location?: string | null;
  remote?: boolean | null;
  country?: string | null;
  description?: string | null;
  kind?: string | null;
}): LocationClassification {
  const loc = (input.location ?? '').toLowerCase();
  const country = (input.country ?? '').toLowerCase();
  const desc = (input.description ?? '').toLowerCase().slice(0, 4000);
  const remoteInLoc = hasAny(loc, REMOTE_TERMS);
  const hybrid = /\bhybrid\b/.test(loc) || /\bhybrid\b/.test(desc.slice(0, 600));
  const remote = input.remote === true || remoteInLoc;
  const freelance = input.kind === 'freelance' || input.kind === 'contract' || input.kind === 'hiring_post';

  let city: string | null = null;
  let localTier: 0 | 1 | 2 | 3 | 5 = 0;
  if (hasAny(loc, AHMEDABAD)) {
    localTier = 1;
    city = 'Ahmedabad';
  } else if (hasAny(loc, GANDHINAGAR)) {
    localTier = 2;
    city = 'Gandhinagar';
  } else if (hasAny(loc, GUJARAT_CITIES)) {
    localTier = 3;
    city = GUJARAT_CITIES.find((c) => hasAny(loc, [c])) ?? 'Gujarat';
    city = city.charAt(0).toUpperCase() + city.slice(1);
  } else if (hasAny(loc, INDIA_TERMS) || country === 'in' || country === 'india') {
    localTier = 5;
    const c = INDIA_TERMS.find((t) => t !== 'india' && hasAny(loc, [t]));
    city = c ? c.replace(/\b\w/g, (m) => m.toUpperCase()) : null;
  }

  const indiaMentioned = localTier !== 0 || hasAny(loc, ['india']) || country === 'in' || country === 'india' || hasAny(loc, APAC_TERMS);

  if (remote && !hybrid) {
    const worldwide = hasAny(loc, WORLDWIDE_TERMS) || (!loc.replace(/remote|[^a-z]/g, '').length && !country);
    const tier: LocationTier = indiaMentioned ? 4 : freelance ? 7 : 6;
    return { tier, workMode: 'remote', indiaEligible: indiaMentioned || worldwide, city: tier === 4 ? city : null, relocation: false };
  }
  const workMode: WorkMode = hybrid ? 'hybrid' : localTier ? 'onsite' : 'unknown';
  if (localTier) return { tier: localTier, workMode, indiaEligible: true, city, relocation: false };
  if (freelance) return { tier: 7, workMode, indiaEligible: false, city: null, relocation: false };
  // A real, non-Indian place that is not remote: international onsite (opt-in tier).
  const hasPlace = loc.replace(/[^a-z]/g, '').length >= 3 && !/^(n\/?a|unknown|not specified|multiple locations?)$/.test(loc.trim());
  if (hasPlace || (country && country !== 'in' && country !== 'india')) {
    return { tier: 8, workMode: hybrid ? 'hybrid' : 'onsite', indiaEligible: false, city: null, relocation: RELOCATION.test(desc) };
  }
  return { tier: 0, workMode, indiaEligible: false, city: null, relocation: false };
}

/** Startup signal from the posting text (used for the Startup opportunities section). */
export function looksLikeStartup(text: string | null | undefined, source?: string | null): boolean {
  if (source === 'hackernews' || source === 'wellfound') return true;
  return STARTUP.test((text ?? '').slice(0, 6000));
}

/** Map v1 tiers (4 India, 5 Remote India) to v2 (4 Remote India, 5 Other India). */
export function migrateTierV1(t: number): LocationTier {
  if (t === 4) return 5;
  if (t === 5) return 4;
  return t as LocationTier;
}

export function tierFromSlug(slug: string): LocationTier | null {
  return LOCATION_TIER_SLUGS[slug] ?? null;
}
