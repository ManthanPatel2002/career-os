/** Contacts: who may be the same person, and how two records become one. Nothing is merged without the user's choice. */
import { RESTING_STATUSES, type RecruiterStatus } from './constants';
import { normalizeCompany } from './text';

export const contactName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
export const linkedinKey = (u?: string | null) => {
  if (!u) return null;
  const [path, query] = u.toLowerCase().replace(/#.*$/, '').replace(/^https?:\/\/([a-z]{2,3}\.)?/, '').replace(/^www\./, '').split('?') as [string, string?];
  // On LinkedIn the rest is tracking. Elsewhere it can name the person: "news.ycombinator.com/user?id=…".
  const who = query && !path.startsWith('linkedin.com') ? query.split('&').filter((x) => !/^(?:utm_|ref=|fbclid|gclid)/.test(x)).join('&') : '';
  return path.replace(/\/+$/, '') + (who && `?${who}`);
};
const phoneKey = (p?: string | null) => {
  const d = (p ?? '').replace(/\D/g, '');
  return d.length >= 8 ? d.slice(-10) : null;
};

export interface ContactLike {
  id: string;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
}
export interface DuplicatePair {
  a: string;
  b: string;
  why: string;
  /** Same address or page. A shared name alone is only a hint. */
  sure: boolean;
}

/** Why two records may be one person, or null. */
export function sameContact(a: ContactLike, b: ContactLike): { why: string; sure: boolean } | null {
  if (a.email && b.email && a.email.toLowerCase() === b.email.toLowerCase()) return { why: 'Same email address', sure: true };
  if (a.linkedinUrl && b.linkedinUrl && linkedinKey(a.linkedinUrl) === linkedinKey(b.linkedinUrl)) return { why: 'Same LinkedIn page', sure: true };
  const phone = phoneKey(a.phone);
  if (phone && phone === phoneKey(b.phone)) return { why: 'Same phone number', sure: true };
  const [x, y] = [contactName(a.name), contactName(b.name)];
  const [ca, cb] = [a.company ? normalizeCompany(a.company) : '', b.company ? normalizeCompany(b.company) : ''];
  if (x === y) {
    if (ca && cb) return ca === cb ? { why: 'Same name and company', sure: false } : null;
    // One word is a first name only: too many people share it.
    return x.includes(' ') ? { why: 'Same name; one of them has no company', sure: false } : null;
  }
  // "Asha Rao (Kaveri)" and "Asha Rao" at Kaveri Tech.
  const [long, short, company] = x.length > y.length ? [x, y, cb || ca] : [y, x, ca || cb];
  if (short.includes(' ') && long.startsWith(`${short} `) && company) {
    const rest = long.slice(short.length + 1);
    if (company === rest || company.split(' ').includes(rest)) return { why: 'Same name, with the company in brackets', sure: false };
  }
  return null;
}

/** All likely pairs, sure ones first. `apart` holds "a:b" pairs the user said are two people. */
export function duplicatePairs(xs: ContactLike[], apart: Set<string> = new Set(), limit = 50): DuplicatePair[] {
  const groups = new Map<string, ContactLike[]>();
  const put = (k: string | null | undefined, x: ContactLike) => { if (k) groups.set(k, [...(groups.get(k) ?? []), x]); };
  for (const x of xs) {
    put(x.email ? `e:${x.email.toLowerCase()}` : null, x);
    put(x.linkedinUrl ? `l:${linkedinKey(x.linkedinUrl)}` : null, x);
    put(phoneKey(x.phone) ? `p:${phoneKey(x.phone)}` : null, x);
    // The first two words of the name bring "Asha Rao" and "Asha Rao (Kaveri)" together.
    put(`n:${contactName(x.name).split(' ').slice(0, 2).join(' ')}`, x);
  }
  const out = new Map<string, DuplicatePair>();
  for (const g of groups.values())
    for (let i = 0; i < Math.min(g.length, 30); i++)
      for (let j = i + 1; j < Math.min(g.length, 30); j++) {
        const [a, b] = [g[i]!, g[j]!];
        const key = pairKey(a.id, b.id);
        if (a.id === b.id || out.has(key) || apart.has(key)) continue;
        const hit = sameContact(a, b);
        if (hit) out.set(key, { a: a.id, b: b.id, ...hit });
      }
  return [...out.values()].sort((p, q) => Number(q.sure) - Number(p.sure)).slice(0, limit);
}
export const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

// ---------- merging ----------

/** Fields where two different values need a choice. */
export const CONTACT_CHOICES = { name: 'Name', company: 'Company', role: 'Role', email: 'Email', phone: 'Phone', linkedinUrl: 'LinkedIn page', category: 'How you know them', goal: 'Goal', sourceUrl: 'Where you found them' } as const;
export type ContactField = keyof typeof CONTACT_CHOICES;
const FIELDS = Object.keys(CONTACT_CHOICES) as ContactField[];
const has = (v: unknown) => v !== null && v !== undefined && v !== '';
const same = (a: unknown, b: unknown) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** Fields where both records say something different. */
export const contactConflicts = (keep: Record<string, any>, other: Record<string, any>) => FIELDS.filter((f) => has(keep[f]) && has(other[f]) && !same(keep[f], other[f]));

const RANK = ['archived', 'new', 'cold', 'connection_requested', 'connected', 'contacted', 'rejected', 'replied', 'interested', 'engaged'];
/** The merged fields. Empty ones are filled from the other record, notes are joined, and Do Not Contact always wins. */
export function mergedContact(keep: Record<string, any>, other: Record<string, any>, take: ContactField[] = []) {
  const out: Record<string, any> = {};
  for (const f of FIELDS) {
    const useOther = has(other[f]) && (!has(keep[f]) || (take.includes(f) && !same(keep[f], other[f])));
    if (useOther) out[f] = other[f];
  }
  for (const f of ['notes', 'publicInfo'] as const) if (has(other[f]) && !String(keep[f] ?? '').includes(String(other[f]))) out[f] = has(keep[f]) ? `${keep[f]}\n\n${other[f]}` : other[f];
  const tags = [...(keep.tags ?? [])];
  for (const t of other.tags ?? []) if (!tags.some((x) => same(x, t))) tags.push(t);
  if (tags.length !== (keep.tags ?? []).length) out.tags = tags.slice(0, 20);
  if (other.status === 'do_not_contact') out.status = 'do_not_contact';
  else if (keep.status !== 'do_not_contact' && RANK.indexOf(other.status) > RANK.indexOf(keep.status)) out.status = other.status;
  const time = (d: unknown) => (d ? +new Date(d as string) : null);
  const [la, lb] = [time(keep.lastContactedAt), time(other.lastContactedAt)];
  if (lb !== null && (la === null || lb > la)) out.lastContactedAt = other.lastContactedAt;
  // The earlier date, so that nothing you planned is missed.
  const [na, nb] = [time(keep.nextFollowUpAt), time(other.nextFollowUpAt)];
  if (nb !== null && (na === null || nb < na)) out.nextFollowUpAt = other.nextFollowUpAt;
  return out;
}

const DAY = 86400_000;
export const CONTACT_STAGE_LABELS = { not_contacted: 'Not contacted yet', drafted: 'Message drafted', follow_up: 'Follow-up required' } as const;
export type ContactStage = keyof typeof CONTACT_STAGE_LABELS;

/** What the records say beside the status you chose: a draft waits, a follow-up is due, or nobody has written yet. */
export function contactStage(c: { status: string; nextFollowUpAt?: Date | string | null; createdAt?: Date | string | null }, drafts: number, now = new Date()): ContactStage | null {
  if (RESTING_STATUSES.includes(c.status as RecruiterStatus)) return null;
  if (c.nextFollowUpAt && +new Date(c.nextFollowUpAt) <= +now) return 'follow_up';
  if (drafts) return 'drafted';
  return c.status === 'new' && c.createdAt && +now - +new Date(c.createdAt) > DAY ? 'not_contacted' : null;
}

export const RELATIONSHIP_LABELS = { none: 'No contact yet', one_sided: 'One-sided', started: 'Started', good: 'Good', strong: 'Strong' } as const;
export type Relationship = { level: keyof typeof RELATIONSHIP_LABELS; from: number; to: number; talks: number; lastAt: string | null };

/** How well you know each other, counted from the recorded messages and talks of the last year. No guess and no score. */
export function relationshipOf(entries: Array<{ direction?: string | null; channel?: string | null; occurredAt?: Date | string | null }>, now = new Date()): Relationship {
  const at = (e: { occurredAt?: Date | string | null }) => (e.occurredAt ? +new Date(e.occurredAt) : 0);
  const xs = entries.filter((e) => at(e) && +now - at(e) <= 365 * DAY);
  const talks = xs.filter((e) => ['call', 'meeting', 'event'].includes(e.channel ?? '')).length;
  const from = xs.filter((e) => e.direction === 'inbound').length;
  const to = xs.length - from;
  // A call or a meeting has two sides, whoever began it.
  const both = Math.min(from + talks, to + talks);
  const last = xs.length ? Math.max(...xs.map(at)) : null;
  return { level: !xs.length ? 'none' : !both ? 'one_sided' : both >= 5 && talks > 0 ? 'strong' : both >= 3 || talks > 0 ? 'good' : 'started', from, to, talks, lastAt: last ? new Date(last).toISOString() : null };
}

/** The address that opens WhatsApp with this text. Only for a number with its country code: CareerOS adds none. */
export function whatsappLink(phone: string | null | undefined, text = ''): string | null {
  const p = (phone ?? '').trim();
  const d = p.replace(/\D/g, '').replace(/^00/, '');
  return /^(\+|00)/.test(p) && d.length >= 9 && d.length <= 15 ? `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}` : null;
}
