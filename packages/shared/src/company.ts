/** Target companies: pipeline rules and figures counted from the user's own records. */
import { COMPANY_STAGES, type CompanyStage } from './constants';
import { normalizeCompany } from './text';
import { skillEvidence, type EvidenceKind, type EvidenceSource } from './evidence';
import { extractSkills, skillKey } from './skills';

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

// ---------- what to do next, and what to talk about ----------

export interface CompanyNextStep {
  kind: 'interview' | 'follow_up' | 'findings' | 'apply' | 'research' | 'people' | 'board' | 'wait';
  text: string;
  /** The day it belongs to, when there is one. */
  at: string | null;
  href: string;
}
export interface NextStepInput {
  id: string;
  stage: CompanyStage;
  interviews: Array<{ id: string; name: string; at: Date | string }>;
  followUps: Array<{ who: string; at: Date | string; href: string }>;
  newFindings: number;
  /** The best open role that fits and that you did not apply to. */
  role: { id: string; title: string } | null;
  researched: boolean;
  contacts: number;
  boardFollowed: boolean;
  /** An application is out and nothing else is due. */
  applied: boolean;
}
const isoOf = (d: Date | string) => new Date(d).toISOString();
/** The most useful thing to do at a company, from your own records. Null once you ruled it out. */
export function companyNextStep(c: NextStepInput, now = new Date()): CompanyNextStep | null {
  if (c.stage === 'not_interested') return null;
  const page = `/companies/${c.id}`;
  const first = <T extends { at: Date | string }>(xs: T[]) => [...xs].sort((a, b) => +new Date(a.at) - +new Date(b.at))[0];
  const iv = first(c.interviews.filter((i) => +new Date(i.at) > +now));
  if (iv) return { kind: 'interview', text: `Prepare: ${iv.name}`, at: isoOf(iv.at), href: `/interviews/${iv.id}` };
  const fu = first(c.followUps);
  if (fu && +new Date(fu.at) <= +now + 7 * 86400_000) return { kind: 'follow_up', text: `Follow up: ${fu.who}`, at: isoOf(fu.at), href: fu.href };
  if (c.newFindings) return { kind: 'findings', text: `Look at ${c.newFindings} research ${c.newFindings === 1 ? 'finding' : 'findings'}`, at: null, href: page };
  if (c.role) return { kind: 'apply', text: `Look at “${c.role.title}”`, at: null, href: `/job/${c.role.id}` };
  if (fu) return { kind: 'follow_up', text: `Follow up: ${fu.who}`, at: isoOf(fu.at), href: fu.href };
  if (!c.researched) return { kind: 'research', text: 'Research this company', at: null, href: page };
  if (!c.contacts) return { kind: 'people', text: 'Add someone you know there', at: null, href: page };
  if (c.applied) return { kind: 'wait', text: 'Wait for an answer', at: null, href: page };
  if (!c.boardFollowed) return { kind: 'board', text: 'Follow its job board', at: null, href: '/integrations?tab=boards' };
  return { kind: 'wait', text: 'Nothing due. You hear about new roles', at: null, href: page };
}

export interface AnglePoint {
  kind: 'show' | 'prepare' | 'ask';
  text: string;
  /** What it rests on, in a few words. */
  basis: string;
  ref?: { kind: EvidenceKind; id: string; label: string };
  url?: string | null;
}
export interface AngleInput {
  /** Research you kept. */
  notes: Array<{ topic: string; text: string; sourceUrl?: string | null }>;
  postsSeen: number;
  tech: Array<{ skill: string; posts: number; mine: boolean }>;
  /** Your confirmed records. */
  sources: EvidenceSource[];
}
const WORK_KINDS: EvidenceKind[] = ['achievement', 'project', 'experience', 'github'];
const ASK_TOPICS = ['technology', 'product', 'team', 'news', 'culture'];
/** Points for an interview: your own work that fits, what to be ready for, and what to ask. Rests only on kept notes, seen posts and confirmed records. */
export function interviewAngle(a: AngleInput): AnglePoint[] {
  const inNotes = new Map<string, string>();
  for (const n of a.notes) for (const s of extractSkills(n.text)) if (!inNotes.has(skillKey(s))) inNotes.set(skillKey(s), s);
  const named = [...a.tech.map((t) => ({ skill: t.skill, posts: t.posts })), ...[...inNotes.entries()].filter(([k]) => !a.tech.some((t) => skillKey(t.skill) === k)).map(([, skill]) => ({ skill, posts: 0 }))].slice(0, 25);
  const works = new Map<string, { ref: NonNullable<AnglePoint['ref']>; skills: string[] }>();
  const shown = new Set<string>();
  for (const t of named) {
    const refs = skillEvidence(t.skill, a.sources).refs.filter((r) => WORK_KINDS.includes(r.kind));
    if (!refs.length) continue;
    shown.add(skillKey(t.skill));
    for (const r of refs) {
      const w = works.get(`${r.kind}:${r.id}`) ?? { ref: r, skills: [] };
      w.skills.push(t.skill);
      works.set(`${r.kind}:${r.id}`, w);
    }
  }
  const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const out: AnglePoint[] = [];
  const covered = new Set<string>();
  // Each point adds something new: work that shows only what an earlier point already shows is left out.
  for (const w of [...works.values()].sort((x, y) => y.skills.length - x.skills.length || WORK_KINDS.indexOf(x.ref.kind) - WORK_KINDS.indexOf(y.ref.kind))) {
    const fresh = w.skills.filter((s) => !covered.has(skillKey(s)));
    if (!fresh.length || out.length >= 3) continue;
    fresh.forEach((s) => covered.add(skillKey(s)));
    out.push({ kind: 'show', text: `Bring “${w.ref.label}”: it shows ${list(w.skills.slice(0, 4))}.`, basis: a.postsSeen ? 'named in their job posts or your research' : 'named in your research', ref: w.ref });
  }
  for (const t of named.filter((x) => x.posts > 0 && !shown.has(skillKey(x.skill)) && !a.tech.find((y) => y.skill === x.skill)?.mine).slice(0, 2))
    out.push({ kind: 'prepare', text: `Be ready for a question about ${t.skill}. It is not in your confirmed records.`, basis: `named in ${t.posts} of ${a.postsSeen} ${a.postsSeen === 1 ? 'post' : 'posts'} seen` });
  for (const n of a.notes.filter((x) => x.sourceUrl && ASK_TOPICS.includes(x.topic)).slice(-2).reverse()) {
    const s = (n.text.split(/(?<=[.!?])\s+/)[0] ?? n.text).trim();
    out.push({ kind: 'ask', text: `Ask about this: “${s.length > 160 ? `${s.slice(0, 159).trimEnd()}…` : s}”`, basis: 'from research you kept', url: n.sourceUrl });
  }
  return out;
}
