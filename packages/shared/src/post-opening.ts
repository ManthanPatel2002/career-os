/** From a read post to an opening in the list: your corrections, the kind of work, what is asked for, and the match. */
import type { EmploymentType, MatchWeights, OpportunityKind, WorkMode } from './constants';
import { computeMatch, scoreAdvice, type FactorScore, type MatchJobInput, type MatchProfileInput, type MatchResult, type SimilarityFn } from './matching';
import { AUTHOR_TYPES, emptyOpening, hideContacts, knownFacts, plainPost, LISTED_KINDS, MATCH_FACTS, type AuthorType, type Fact, type MatchFact, type OpeningFacts, type PostKind, type PostReading } from './posts';
import { detectSeniority, REQUIREMENTS_VERSION, type ExtractedRequirements } from './requirements';
import { roleFits } from './research';
import { formatSalary, type Salary } from './salary';

// ---------- your corrections ----------

/** A value you entered. Null empties the field; a field that is missing stays as it was read. */
export interface OpeningEdit {
  title?: string;
  company?: string | null;
  places?: string[] | null;
  work?: WorkMode | null;
  employment?: EmploymentType | null;
  years?: { min: number | null; max: number | null } | null;
  pay?: Salary | null;
  skills?: string[] | null;
  preferred?: string[] | null;
  education?: string | null;
  duration?: string | null;
  deadline?: string | null;
  joining?: string | null;
  /** This one is not an opening. */
  removed?: boolean;
}
export interface PostEdits {
  kind?: PostKind;
  /** By the title as it was read, so a correction finds its opening again after a new reading. */
  openings?: Record<string, OpeningEdit>;
  added?: Array<OpeningEdit & { title: string }>;
  publisher?: { name?: string | null; type?: AuthorType | null; email?: string | null; phone?: string | null; link?: string | null };
}
export const editKey = (title: string | null | undefined): string => (title ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || 'untitled';
const mine = <T>(value: T): Fact<T> => ({ value, quote: '', sure: 'high', by: 'you' });

export function applyEdit(o: OpeningFacts, e: OpeningEdit | undefined): OpeningFacts {
  if (!e) return o;
  const out = { ...o } as Record<string, unknown>;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const k of ['title', 'company', 'places', 'work', 'employment', 'years', 'pay', 'skills', 'preferred', 'education', 'duration', 'deadline', 'joining'] as const) {
    const v = e[k];
    if (v === undefined) continue;
    const empty = v === null || v === '' || (Array.isArray(v) && !v.length) || v === 'unknown';
    // A value you only confirmed keeps its quote.
    if (!empty && same((o[k] as Fact<unknown> | null)?.value, v)) out[k] = { ...(o[k] as Fact<unknown>), sure: 'high' };
    else out[k] = empty ? null : mine(v);
  }
  if (e.title) out.seniority = detectSeniority(e.title);
  return out as unknown as OpeningFacts;
}

export type EditedOpening = OpeningFacts & { key: string };
/** The reading as it stands after your corrections. */
export function withEdits(r: PostReading, e: PostEdits | null | undefined): Omit<PostReading, 'openings'> & { openings: EditedOpening[] } {
  const openings = r.openings.map((o) => ({ ...applyEdit(o, e?.openings?.[editKey(o.title?.value)]), key: editKey(o.title?.value) })).filter((o) => !e?.openings?.[o.key]?.removed);
  for (const a of e?.added ?? []) openings.push({ ...applyEdit(emptyOpening(), a), key: `+${editKey(a.title)}` });
  const p = { ...r.publisher };
  for (const k of ['name', 'email', 'phone', 'link'] as const) if (e?.publisher?.[k] !== undefined) p[k] = e.publisher[k] ? (p[k]?.value === e.publisher[k] ? p[k] : mine(e.publisher[k]!)) : null;
  if (e?.publisher?.type !== undefined) p.type = e.publisher.type && (AUTHOR_TYPES as readonly string[]).includes(e.publisher.type) ? mine(e.publisher.type) : null;
  return { ...r, kind: e?.kind ?? r.kind, sure: e?.kind ? 'high' : r.sure, openings, publisher: p };
}

export const isListed = (k: PostKind): boolean => (LISTED_KINDS as readonly string[]).includes(k);

// ---------- the opening ----------

export function kindOfWork(o: OpeningFacts, post: PostKind): OpportunityKind {
  const e = o.employment?.value;
  if (e === 'freelance' || (post === 'project' && e !== 'contract')) return 'freelance';
  return e === 'contract' ? 'contract' : 'job';
}

export function requirementsFrom(o: OpeningFacts): ExtractedRequirements {
  const skills = o.skills?.value ?? [];
  return {
    requiredSkills: skills, preferredSkills: (o.preferred?.value ?? []).filter((s) => !skills.includes(s)), minYears: o.years?.value.min ?? null, maxYears: o.years?.value.max ?? null,
    seniority: o.seniority, responsibilities: o.duties?.value ?? [], employmentType: o.employment?.value ?? 'unknown', degreeRequired: !!o.education && /\b(?:bachelor|master|degree|graduat|b\.?\s?(?:e|tech|sc|com|a)\b|m\.?\s?(?:e|tech|sc|com|a|ba)\b|mca|bca|mba|ph\.?d)/i.test(o.education.value),
    certifications: [], salary: o.pay?.value ?? null, method: 'deterministic', version: REQUIREMENTS_VERSION,
  };
}

// ---------- the match ----------

/** Below this many facts a text is not scored: the number would only look exact. */
export const MIN_FACTS = 3;
export interface PostMatch extends Omit<MatchResult, 'score'> {
  score: number | null;
  known: { facts: MatchFact[]; missing: MatchFact[]; of: number };
}
type Needs = Record<keyof MatchWeights, unknown>;
const factsOf = (has: Record<MatchFact, unknown>) => {
  const keys = Object.keys(MATCH_FACTS) as MatchFact[];
  return { known: keys.filter((k) => has[k]), missing: keys.filter((k) => !has[k]) };
};

/**
 * Only what the text says counts. A part it does not mention gets no points and no weight, instead of a middle value. Role,
 * company and place alone say nothing about the work, so skills, tasks or experience must be among the known facts. Years
 * count only where they are years of your own work: "Service Engineer, 2 years, India" would fit everybody who has worked that long.
 */
function onlyKnown(r: MatchResult, needs: Needs, { known, missing }: { known: MatchFact[]; missing: MatchFact[] }, what: 'post' | 'listing', ownWork = true): PostMatch {
  const total = r.factors.filter((f) => needs[f.key]).reduce((n, f) => n + f.weight, 0);
  const factors: FactorScore[] = r.factors.map((f) => {
    const on = !!needs[f.key] && total > 0;
    const weight = on ? Math.round((f.weight / total) * 1000) / 10 : 0;
    return { ...f, weight, points: on ? Math.round(f.score * weight * 10) / 10 : 0, score: on ? f.score : 0, detail: on ? f.detail : `The ${what} does not say` };
  });
  const enough = known.length >= MIN_FACTS && known.includes('title') && (['skills', 'duties'].some((k) => known.includes(k as MatchFact)) || (ownWork && known.includes('years'))) && total > 0;
  const score = enough ? Math.min(100, Math.round(factors.reduce((n, f) => n + f.points, 0))) : null;
  const ask = (n: number) => missing.slice(0, n).map((k) => MATCH_FACTS[k]).join(', ');
  // The advice of the raw comparison is replaced where it was made from the raw number.
  const next = enough ? [scoreAdvice(score!), ...r.nextSteps.slice(1)] : [];
  return {
    ...r, score, factors,
    concerns: r.concerns.filter((c) => known.includes('skills') || !/^Could not detect specific skills/.test(c)),
    reasonsNotToApply: r.reasonsNotToApply.filter((x) => needs.location || !/^Location/.test(x)),
    locationCompatibility: needs.location ? r.locationCompatibility : `The ${what} does not say where.`,
    nextSteps: enough ? [...(missing.length ? [`Ask about: ${ask(3)}.`] : []), ...next] : [`The ${what} says too little to score. Ask about: ${ask(4)}.`],
    known: { facts: known, missing, of: Object.keys(MATCH_FACTS).length },
  };
}

/** The match of an opening read from a post. */
export function matchPost(profile: MatchProfileInput & { employmentTypes?: string[] }, job: MatchJobInput, o: OpeningFacts, weights?: Partial<MatchWeights> | null, sim?: SimilarityFn): PostMatch {
  const m = onlyKnown(computeMatch(profile, job, weights, sim), {
    skills: o.skills ?? o.preferred, experience: o.years, projects: o.skills ?? o.duties, responsibilities: o.duties, seniority: o.seniority, location: o.places ?? o.work, compensation: o.pay, other: o.education,
  }, knownFacts(o), 'post');
  const wanted = profile.employmentTypes ?? [];
  const employment = o.employment?.value;
  if (employment && wanted.length && !wanted.includes(employment)) m.concerns.push(`The type of work (${employment.replace('_', '-')}) is not among those you look for.`);
  return m;
}

/** From this length on, the text of a listing itself can be compared with your experience, also without a list of tasks. */
const TEXT_ENOUGH = 400;

/** The match of a formal listing. Many feeds send only a title and a line of text; those get no score, like a short post. */
export function matchListing(profile: MatchProfileInput, job: MatchJobInput & { company?: string | null }, weights?: Partial<MatchWeights> | null, sim?: SimilarityFn): PostMatch {
  const q = job.requirements;
  const skills = q.requiredSkills.length + q.preferredSkills.length > 0;
  const years = q.minYears !== null || q.maxYears !== null;
  const place = job.locationTier !== 0 || job.workMode !== 'unknown';
  const duties = q.responsibilities.length > 0;
  const text = duties || job.description.length >= TEXT_ENOUGH;
  return onlyKnown(computeMatch(profile, job, weights, sim), {
    skills, experience: years, projects: skills || text, responsibilities: text, seniority: q.seniority, location: place, compensation: q.salary, other: q.degreeRequired || q.certifications.length,
  }, factsOf({ title: job.title.trim(), skills, years, place, employment: q.employmentType !== 'unknown', pay: q.salary, company: job.company, duties: text }), 'listing', !!profile.targetTitles?.length && roleFits(job.title, profile.targetTitles) === 'yes');
}
export type { MatchFact };

// ---------- where a post came from ----------

const PLATFORMS: Array<[string, string, RegExp]> = [
  ['linkedin', 'LinkedIn', /(^|\.)linkedin\.com$|^lnkd\.in$/], ['naukri', 'Naukri', /(^|\.)naukri\.com$/], ['indeed', 'Indeed', /(^|\.)indeed\.(com|co\.[a-z]+)$/], ['foundit', 'Foundit', /(^|\.)foundit\.in$/],
  ['wellfound', 'Wellfound', /(^|\.)(wellfound\.com|angel\.co)$/], ['cutshort', 'Cutshort', /(^|\.)cutshort\.io$/], ['instahyre', 'Instahyre', /(^|\.)instahyre\.com$/], ['internshala', 'Internshala', /(^|\.)internshala\.com$/], ['glassdoor', 'Glassdoor', /(^|\.)glassdoor\.[a-z.]+$/],
  ['x', 'X', /(^|\.)(x|twitter)\.com$/], ['facebook', 'Facebook', /(^|\.)facebook\.com$/], ['instagram', 'Instagram', /(^|\.)instagram\.com$/], ['threads', 'Threads', /(^|\.)threads\.(net|com)$/], ['reddit', 'Reddit', /(^|\.)reddit\.com$/],
  ['whatsapp', 'WhatsApp', /(^|\.)whatsapp\.com$|^wa\.me$/], ['telegram', 'Telegram', /(^|\.)(telegram\.(org|me)|t\.me)$/], ['bluesky', 'Bluesky', /(^|\.)bsky\.app$/], ['hackernews', 'Hacker News', /^news\.ycombinator\.com$/], ['upwork', 'Upwork', /(^|\.)upwork\.com$/], ['discord', 'Discord', /(^|\.)discord\.(com|gg)$/], ['slack', 'Slack', /(^|\.)slack\.com$/],
];
const MORE: Record<string, string> = { mastodon: 'Mastodon', email: 'Email', web: 'Web page', rss: 'News feed' };
export const POST_PLATFORMS = [...PLATFORMS.map(([k]) => k), ...Object.keys(MORE)];
export const platformLabel = (k: string | null | undefined): string | null => (k ? (PLATFORMS.find(([x]) => x === k)?.[1] ?? MORE[k] ?? k.charAt(0).toUpperCase() + k.slice(1)) : null);
export function platformOf(address: string | null | undefined): string | null {
  try {
    const h = new URL(address!).hostname.replace(/^www\./, '').toLowerCase();
    return PLATFORMS.find(([, , re]) => re.test(h))?.[0] ?? 'web';
  } catch {
    return null;
  }
}
/** The same words give the same key, whatever the spacing, signs and contact details. */
export const postWords = (text: string): string => hideContacts(plainPost(text)).toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Where the work is, in one line. Null when the post does not say. */
export function placeLine(o: OpeningFacts): string | null {
  const at = o.places?.value.join(', ') ?? '';
  const w = o.work?.value;
  if (w === 'remote') return ['Remote', o.remoteFrom?.value ?? at].filter(Boolean).join(', ');
  return [at, w === 'hybrid' ? '(Hybrid)' : ''].filter(Boolean).join(' ') || null;
}

const CUR = '(?:₹|\\$|€|£|Rs\\.?|(?:INR|USD|EUR|GBP|AED|SGD|CAD|AUD)\\b)';
const UNIT = '(?:LPA|lakhs?|lacs?|crores?|cr|k|L)\\b';
const NUM = `(?:${CUR}\\s?)?\\d[\\d,]*(?:\\.\\d+)?(?:\\s?${UNIT})?`;
const PAY_WORDS = new RegExp(`(?:up ?to |from |starting )?${NUM}(?:\\s?(?:-|–|—|to)\\s?${NUM})?(?:\\s?\\/-)?(?:\\s?(?:INR|USD|EUR|GBP|rupees|Rs)\\b)?\\+?(?:\\s?(?:\\/\\s?(?:month|hour|hr|day|week|year|mo|yr|video|post|word|page|project)|(?:per|an?|each) (?:month|hour|day|week|year|annum|video|post|word|page|article|project)|fixed|monthly|yearly|hourly|weekly|daily|p\\.?m\\b\\.?|p\\.?a\\b\\.?|in total)){0,2}`, 'gi');
/** The pay as the post writes it, without the rest of its sentence. */
export function payText(pay: { value: Salary; quote?: string | null } | null | undefined): string | null {
  if (!pay) return null;
  const money = new RegExp(`${CUR}|\\d\\s?${UNIT}|rupees`, 'i');
  const hit = [...(pay.quote ?? '').matchAll(PAY_WORDS)].map((m) => m[0].trim()).find((x) => money.test(x));
  return hit ?? (pay.quote && pay.quote.length <= 40 ? pay.quote : formatSalary(pay.value));
}
