import type { LocationTier, WorkMode } from './constants';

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
const APAC_TERMS = ['apac', 'asia', 'emea', 'ist', 'gmt+5:30', 'utc+5:30', 'utc +5:30'];

function hasAny(hay: string, needles: string[]): boolean {
  return needles.some((n) => new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(hay));
}

export interface LocationClassification {
  tier: LocationTier;
  workMode: WorkMode;
  /** True when the job explicitly allows candidates from India. */
  indiaEligible: boolean;
  city: string | null;
}

/**
 * Classify a job location into the CareerOS priority tiers.
 * Onsite/hybrid Indian jobs keep their city tier; remote jobs go to tier 5 (India-eligible) or 6.
 */
export function classifyLocation(input: {
  location?: string | null;
  remote?: boolean | null;
  country?: string | null;
  description?: string | null;
}): LocationClassification {
  const loc = (input.location ?? '').toLowerCase();
  const country = (input.country ?? '').toLowerCase();
  const desc = (input.description ?? '').toLowerCase().slice(0, 4000);
  const remoteInLoc = hasAny(loc, REMOTE_TERMS);
  const hybrid = /\bhybrid\b/.test(loc) || /\bhybrid\b/.test(desc.slice(0, 600));
  const remote = Boolean(input.remote) || remoteInLoc;

  let city: string | null = null;
  let localTier: LocationTier | 0 = 0;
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
    localTier = 4;
    const c = INDIA_TERMS.find((t) => t !== 'india' && hasAny(loc, [t]));
    city = c ? c.replace(/\b\w/g, (m) => m.toUpperCase()) : null;
  }

  const indiaMentioned =
    localTier !== 0 || hasAny(loc, ['india']) || country === 'in' || country === 'india' || hasAny(loc, APAC_TERMS);

  if (remote && !hybrid) {
    const worldwide = hasAny(loc, WORLDWIDE_TERMS) || (!loc.replace(/remote|[^a-z]/g, '').length && !country);
    const tier: LocationTier = indiaMentioned ? 5 : 6;
    return {
      tier,
      workMode: 'remote',
      indiaEligible: indiaMentioned || worldwide,
      city: tier === 5 ? city : null,
    };
  }
  const workMode: WorkMode = hybrid ? 'hybrid' : localTier ? 'onsite' : 'unknown';
  return { tier: localTier as LocationTier, workMode, indiaEligible: localTier !== 0, city };
}

export function tierFromSlug(slug: string): LocationTier | null {
  const map: Record<string, LocationTier> = {
    ahmedabad: 1,
    gandhinagar: 2,
    gujarat: 3,
    india: 4,
    'remote-india': 5,
    'remote-international': 6,
  };
  return map[slug] ?? null;
}
