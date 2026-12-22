/** Contacts: who may be the same person, and how two records become one. Nothing is merged without the user's choice. */
import { normalizeCompany } from './text';

export const contactName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
export const linkedinKey = (u?: string | null) => (u ? u.toLowerCase().replace(/^https?:\/\/([a-z]{2,3}\.)?/, '').replace(/^www\./, '').split(/[?#]/)[0]!.replace(/\/+$/, '') : null);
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

const RANK = ['new', 'cold', 'contacted', 'replied', 'engaged'];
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
