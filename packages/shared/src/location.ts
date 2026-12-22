import { LOCATION_TIER_SLUGS, type LocationTier, type WorkMode } from './constants';

const AHMEDABAD_TERMS = ['ahmedabad', 'amdavad', 'ahemdabad', 'ahmadabad', 'sanand', 'bopal', 'sg highway', 'prahlad nagar', 'satellite, ahmedabad'];
const GANDHINAGAR_TERMS = ['gandhinagar', 'gift city', 'gift-city', 'infocity gandhinagar'];
const GUJARAT_TERMS = [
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

/** A priority area: tiers 1-3 in order. Terms are matched as whole words in the job's location text. */
export interface LocationArea {
  label: string;
  terms: string[];
}
/** The country you live in: tiers 4 (remote, open to it) and 5 (other places in it). */
export interface HomeCountry {
  name: string;
  /** ISO 3166-1 alpha-2, lower case (used by sources such as Adzuna). */
  code: string;
  /** Country names and major cities. */
  terms: string[];
  /** Region or time-zone words that mean "open to this country" in a remote posting (for India: APAC, IST…). */
  regionTerms: string[];
}
export interface LocationPreferences {
  homeCountry: HomeCountry;
  /** Up to three priority areas, most preferred first. Empty is allowed. */
  areas: LocationArea[];
}

const cap = (t: string) => t.replace(/\b\w/g, (m) => m.toUpperCase());

/** Country presets offered in the UI. Users can edit every term. */
export const COUNTRY_PRESETS: HomeCountry[] = [
  { name: 'India', code: 'in', terms: INDIA_TERMS, regionTerms: ['apac', 'asia', 'south asia', 'ist', 'gmt+5:30', 'utc+5:30', 'utc +5:30'] },
  { name: 'United States', code: 'us', terms: ['united states', 'usa', 'u.s.', 'us', 'new york', 'san francisco', 'seattle', 'austin', 'boston', 'chicago', 'los angeles', 'denver', 'atlanta'], regionTerms: ['north america', 'americas', 'est', 'pst', 'cst', 'mst'] },
  { name: 'United Kingdom', code: 'gb', terms: ['united kingdom', 'uk', 'england', 'scotland', 'wales', 'london', 'manchester', 'edinburgh', 'birmingham', 'bristol', 'cambridge'], regionTerms: ['emea', 'europe', 'gmt', 'bst'] },
  { name: 'Germany', code: 'de', terms: ['germany', 'deutschland', 'berlin', 'munich', 'münchen', 'hamburg', 'frankfurt', 'cologne', 'köln', 'stuttgart'], regionTerms: ['emea', 'europe', 'dach', 'cet', 'cest'] },
  { name: 'Canada', code: 'ca', terms: ['canada', 'toronto', 'vancouver', 'montreal', 'ottawa', 'calgary', 'waterloo'], regionTerms: ['north america', 'americas', 'est', 'pst'] },
  { name: 'Australia', code: 'au', terms: ['australia', 'sydney', 'melbourne', 'brisbane', 'perth', 'adelaide', 'canberra'], regionTerms: ['apac', 'anz', 'aest'] },
  { name: 'Singapore', code: 'sg', terms: ['singapore'], regionTerms: ['apac', 'asia', 'sgt'] },
  { name: 'United Arab Emirates', code: 'ae', terms: ['united arab emirates', 'uae', 'dubai', 'abu dhabi', 'sharjah'], regionTerms: ['mena', 'middle east', 'gst'] },
];

/**
 * The owner's initial defaults (India; Ahmedabad, Gandhinagar, rest of Gujarat). New profiles start here and every
 * value is editable in Career Profile → Locations; nothing in the classifier depends on these places.
 */
export const DEFAULT_LOCATION_PREFERENCES: LocationPreferences = {
  homeCountry: COUNTRY_PRESETS[0]!,
  areas: [
    { label: 'Ahmedabad', terms: AHMEDABAD_TERMS },
    { label: 'Gandhinagar', terms: GANDHINAGAR_TERMS },
    { label: 'Gujarat', terms: GUJARAT_TERMS },
  ],
};

/** Labels for every tier from a user's preferences (tiers 1-3 without an area are "Not set"). */
export function tierLabels(prefs: LocationPreferences = DEFAULT_LOCATION_PREFERENCES): Record<LocationTier, string> {
  const home = prefs.homeCountry.name;
  return {
    1: prefs.areas[0]?.label ?? 'Priority area 1 (not set)',
    2: prefs.areas[1]?.label ?? 'Priority area 2 (not set)',
    3: prefs.areas[2]?.label ?? 'Priority area 3 (not set)',
    4: `Remote ${home}`,
    5: `Other ${home}`,
    6: 'International Remote',
    7: 'Freelance / Contract',
    8: 'International Onsite',
    0: 'Unknown location',
  };
}

/** Search phrases per tier for sources that take a location (areas use their label; tier 5 the country and a few cities). */
export function tierSearchLocations(prefs: LocationPreferences = DEFAULT_LOCATION_PREFERENCES): Record<number, string[]> {
  const a = prefs.areas;
  const home = prefs.homeCountry;
  return {
    1: a[0] ? [a[0].label] : [],
    2: a[1] ? [a[1].label] : [],
    3: a[2] ? [a[2].label, ...a[2].terms.filter((t) => t !== a[2]!.label.toLowerCase()).slice(0, 3).map(cap)] : [],
    4: [`Remote ${home.name}`],
    5: [home.name, ...home.terms.filter((t) => t !== home.name.toLowerCase()).slice(0, 4).map(cap)],
    6: [],
    7: [],
    8: [],
  };
}

/** Normalise user input: trimmed, lower-case, de-duplicated terms; at most 3 areas. */
export function cleanLocationPreferences(p: LocationPreferences): LocationPreferences {
  const terms = (xs: string[], max: number) => [...new Set(xs.map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2))].slice(0, max);
  return {
    homeCountry: { name: p.homeCountry.name.trim(), code: p.homeCountry.code.trim().toLowerCase(), terms: terms([p.homeCountry.name, ...p.homeCountry.terms], 80), regionTerms: terms(p.homeCountry.regionTerms, 20) },
    areas: p.areas.slice(0, 3).map((x) => ({ label: x.label.trim(), terms: terms([x.label, ...x.terms], 40) })).filter((x) => x.label && x.terms.length),
  };
}

const REMOTE_TERMS = ['remote', 'work from home', 'wfh', 'anywhere', 'distributed', 'telecommute'];
const WORLDWIDE_TERMS = ['worldwide', 'anywhere in the world', 'global', 'world', 'international'];
const RELOCATION = /\b(relocation (support|assistance|package|provided)|visa sponsorship|sponsor(ship)? (a |your )?visa|we (will )?sponsor)\b/i;
const STARTUP = /\b(start-?up|early[- ]stage|seed[- ](stage|funded|round)|pre-seed|series [ab]\b|founding (engineer|developer|team)|yc[- ]backed|y combinator)\b/i;

function hasAny(hay: string, needles: string[]): boolean {
  return needles.some((n) => new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(hay));
}

export interface LocationClassification {
  tier: LocationTier;
  workMode: WorkMode;
  /** True when the job allows candidates in your home country (historical field name; India by default). */
  indiaEligible: boolean;
  city: string | null;
  /** International onsite only: relocation or visa sponsorship is mentioned. */
  relocation: boolean;
}

/**
 * Classify a job location into the CareerOS priority tiers, using the user's location preferences.
 * Onsite/hybrid jobs in a priority area keep its tier (1-3). Remote jobs open to the home country are tier 4,
 * other jobs in the home country tier 5, other remote jobs tier 6. Freelance/contract work with no local tier
 * is 7. A known onsite location outside the home country is 8. Anything else (including a missing location) is 0.
 */
export function classifyLocation(
  input: {
    location?: string | null;
    remote?: boolean | null;
    country?: string | null;
    description?: string | null;
    kind?: string | null;
  },
  prefs: LocationPreferences = DEFAULT_LOCATION_PREFERENCES,
): LocationClassification {
  const loc = (input.location ?? '').toLowerCase();
  const country = (input.country ?? '').toLowerCase();
  const desc = (input.description ?? '').toLowerCase().slice(0, 4000);
  const remoteInLoc = hasAny(loc, REMOTE_TERMS);
  const hybrid = /\bhybrid\b/.test(loc) || /\bhybrid\b/.test(desc.slice(0, 600));
  const remote = input.remote === true || remoteInLoc;
  const freelance = input.kind === 'freelance' || input.kind === 'contract' || input.kind === 'hiring_post';

  const home = prefs.homeCountry;
  const homeCountry = country === home.code || country === home.name.toLowerCase();
  let city: string | null = null;
  let localTier: 0 | 1 | 2 | 3 | 5 = 0;
  const areaIdx = prefs.areas.slice(0, 3).findIndex((a) => hasAny(loc, a.terms));
  if (areaIdx >= 0) {
    const area = prefs.areas[areaIdx]!;
    localTier = (areaIdx + 1) as 1 | 2 | 3;
    const hit = area.terms.find((t) => hasAny(loc, [t]));
    // A named city inside a region area ("Surat" in "Gujarat") is shown; otherwise the area label.
    city = hit && hit !== area.terms[0] && areaIdx === 2 ? cap(hit) : area.label;
  } else if (hasAny(loc, home.terms) || homeCountry) {
    localTier = 5;
    const c = home.terms.find((t) => t !== home.name.toLowerCase() && t.length > 3 && hasAny(loc, [t]));
    city = c ? cap(c) : null;
  }

  const indiaMentioned = localTier !== 0 || homeCountry || hasAny(loc, home.terms) || hasAny(loc, home.regionTerms);

  if (remote && !hybrid) {
    const worldwide = hasAny(loc, WORLDWIDE_TERMS) || (!loc.replace(/remote|[^a-z]/g, '').length && !country);
    const tier: LocationTier = indiaMentioned ? 4 : freelance ? 7 : 6;
    return { tier, workMode: 'remote', indiaEligible: indiaMentioned || worldwide, city: tier === 4 ? city : null, relocation: false };
  }
  const workMode: WorkMode = hybrid ? 'hybrid' : localTier ? 'onsite' : 'unknown';
  if (localTier) return { tier: localTier, workMode, indiaEligible: true, city, relocation: false };
  if (freelance) return { tier: 7, workMode, indiaEligible: false, city: null, relocation: false };
  // A real place outside the home country that is not remote: international onsite (opt-in tier).
  const hasPlace = loc.replace(/[^a-z]/g, '').length >= 3 && !/^(n\/?a|unknown|not specified|multiple locations?)$/.test(loc.trim());
  if (hasPlace || (country && !homeCountry)) {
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
