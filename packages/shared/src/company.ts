/** Target companies: pipeline rules and figures counted from the user's own records. */
import { COMPANY_STAGES, type CompanyStage } from './constants';
import { normalizeCompany } from './text';
import { skillKey } from './skills';

/** The key that ties a company to its jobs, applications and contacts. "Tech Labs" would normalise to nothing, so it keeps its own name. */
export const companyKey = (name: string) => normalizeCompany(name) || name.toLowerCase().replace(/\s+/g, ' ').trim();

export interface CompanyEvidence {
  researchCount: number;
  boardFollowed: boolean;
  /** Contacts you have actually been in touch with. */
  contactsReached: number;
  /** Open roles that fit you. */
  fittingRoles: number;
  applicationStatuses: string[];
}

/** The stage your records point to. */
export function evidenceStage(e: CompanyEvidence): { stage: CompanyStage; why: string } | null {
  const has = (...s: string[]) => e.applicationStatuses.some((x) => s.includes(x));
  if (has('offer')) return { stage: 'offer', why: 'An application here has an offer' };
  if (has('interview', 'assessment')) return { stage: 'interviewing', why: 'An application here is at the interview or assessment stage' };
  if (has('applied')) return { stage: 'applied', why: 'You applied here' };
  if (e.fittingRoles) return { stage: 'job_found', why: `${e.fittingRoles} open role${e.fittingRoles > 1 ? 's' : ''} here fit${e.fittingRoles > 1 ? '' : 's'} your profile` };
  if (e.contactsReached) return { stage: 'networking', why: 'You are in touch with someone here' };
  if (e.boardFollowed) return { stage: 'following', why: 'You follow its job board' };
  if (e.researchCount) return { stage: 'researching', why: 'You saved research about it' };
  return null;
}

/** A forward move worth offering. Never moves a company by itself, and never revives one you ruled out. */
export function suggestStage(current: CompanyStage, e: CompanyEvidence): { stage: CompanyStage; why: string } | null {
  if (current === 'not_interested') return null;
  const s = evidenceStage(e);
  return s && COMPANY_STAGES.indexOf(s.stage) > COMPANY_STAGES.indexOf(current) ? s : null;
}

/** Skills named in the company's job posts, with how many posts name each. */
export function techFromPosts(posts: Array<{ skills: string[] }>, limit = 20): Array<{ skill: string; posts: number }> {
  const n = new Map<string, { skill: string; posts: number }>();
  for (const p of posts) {
    for (const [k, skill] of new Map(p.skills.map((s) => [skillKey(s), s]))) {
      const e = n.get(k) ?? { skill, posts: 0 };
      e.posts++;
      n.set(k, e);
    }
  }
  return [...n.values()].sort((a, b) => b.posts - a.posts || a.skill.localeCompare(b.skill)).slice(0, limit);
}

/** Posts per month, oldest first. Counts only what CareerOS has seen, which is not the company's full hiring. */
export function postingTrend(dates: Array<Date | string | null | undefined>, now = new Date(), months = 6): Array<{ month: string; posts: number }> {
  const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const out = Array.from({ length: months }, (_, i) => ({ month: key(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1 - i), 1))), posts: 0 }));
  const by = new Map(out.map((o) => [o.month, o]));
  for (const d of dates) {
    const x = d ? new Date(d) : null;
    if (x && !Number.isNaN(+x)) {
      const o = by.get(key(x));
      if (o) o.posts++;
    }
  }
  return out;
}

const HIRING_TALK = /\b(equal[- ](?:employment[- ])?opportunity|(?:is|are) (?:\w+ )?(?:committed|looking|hiring|seeking|searching|proud|unable|not|able|an? e-verify|considered|growing|entering|becoming|expanding|scaling)|accommodat\w*|discriminat\w*|applicants?|candidates?|recruit(?:ers|ing|ment)|salary|compensation|benefits|fees|visa|our employees|our team)\b/i;

/**
 * How a company describes itself in its own job posts: the sentence starting with its name that most of its posts share.
 * Quoted as written, never rephrased.
 */
export function companyIntro(name: string, posts: Array<{ text: string; url?: string | null }>): { quote: string; url: string | null; posts: number } | null {
  const own = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!own) return null;
  const starts = new RegExp(`^(?:at )?${own}(?:,? (?:inc|llc|ltd|limited|gmbh|corp)\\.?)?(?:,| is| are| builds?| provides?| helps?| makes?| develops?| operates?| delivers?| offers?| runs?| enables?| gives?| creates?| powers?)\\b`, 'i');
  const n = new Map<string, { quote: string; url: string | null; posts: number }>();
  for (const p of posts) {
    const seen = new Set<string>();
    for (const line of p.text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/)) {
      const quote = line.replace(/\s+/g, ' ').trim();
      if (quote.length < 40 || quote.length > 320 || !starts.test(quote) || HIRING_TALK.test(quote)) continue;
      const key = quote.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const e = n.get(key) ?? { quote, url: p.url ?? null, posts: 0 };
      e.posts++;
      n.set(key, e);
    }
  }
  return [...n.values()].sort((a, b) => b.posts - a.posts || b.quote.length - a.quote.length)[0] ?? null;
}
