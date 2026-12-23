/** Is this the opening you already have? Used for posts and for listings against posts. */
import { linkedinKey } from './contacts';
import { canonicalizeUrl, normalizeCompany, normalizeTitle, textSimilarity } from './text';

export interface OpeningLike {
  id?: string;
  title: string;
  company?: string | null;
  places?: string[];
  remote?: boolean;
  text: string;
  /** Every address at which it was seen. */
  urls?: Array<string | null | undefined>;
  email?: string | null;
  phone?: string | null;
  applyLink?: string | null;
  /** Profile address or name of the author. */
  authorUrl?: string | null;
  authorName?: string | null;
  at?: Date | string | null;
}
/** same: one opening seen twice · repost: posted again by the same person · update: a newer text of it · similar: you decide. */
export type Relation = 'same' | 'repost' | 'update' | 'similar';
export interface SameResult { relation: Relation; sure: boolean; why: string[] }

const title = (s: string) => normalizeTitle(s).replace(/\b(\w{3,})s\b/g, '$1').replace(/\b(?:sr|snr)\b/g, 'senior').replace(/\bjr\b/g, 'junior').replace(/\b(?:dev|engineer|programmer)\b/g, 'developer').replace(/\bjs\b/g, '').replace(/\s+/g, ' ').trim();
const digits = (p?: string | null) => { const d = (p ?? '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-10) : null; };
const place = (s: string) => ({ bengaluru: 'bangalore', gurugram: 'gurgaon', baroda: 'vadodara' })[s.toLowerCase()] ?? s.toLowerCase();
/** Another month: the place is most likely open again. */
export const REPOST_DAYS = 3;

export function sameOpening(a: OpeningLike, b: OpeningLike): SameResult | null {
  const urls = (x: OpeningLike) => (x.urls ?? []).map((u) => canonicalizeUrl(u)).filter((u): u is string => !!u);
  const ta = title(a.title);
  const tb = title(b.title);
  const sameTitle = ta === tb;
  const near = sameTitle || (ta.length > 5 && tb.length > 5 && (ta.includes(tb) || tb.includes(ta)));
  const link = urls(a).find((u) => urls(b).includes(u));
  // One post can hold several roles, so the address alone is not enough.
  if (link && near) return { relation: textSimilarity(a.text, b.text) < 0.8 ? 'update' : 'same', sure: true, why: ['Same address'] };
  if (!near) return null;

  const [ca, cb] = [normalizeCompany(a.company), normalizeCompany(b.company)];
  const otherCompany = !!ca && !!cb && ca !== cb && !ca.includes(cb) && !cb.includes(ca);
  const [pa, pb] = [(a.places ?? []).map(place), (b.places ?? []).map(place)];
  const samePlace = pa.some((p) => pb.includes(p));
  const otherPlace = pa.length > 0 && pb.length > 0 && !samePlace;
  const author = (a.authorUrl && b.authorUrl && linkedinKey(a.authorUrl) === linkedinKey(b.authorUrl)) || (!a.authorUrl !== !b.authorUrl || (!a.authorUrl && !b.authorUrl) ? !!a.authorName && !!b.authorName && a.authorName.trim().toLowerCase() === b.authorName.trim().toLowerCase() : false);
  const why: string[] = [];
  const mail = !!a.email && !!b.email && a.email.toLowerCase() === b.email.toLowerCase();
  const phone = !!digits(a.phone) && digits(a.phone) === digits(b.phone);
  const apply = !!canonicalizeUrl(a.applyLink) && canonicalizeUrl(a.applyLink) === canonicalizeUrl(b.applyLink);
  const contact = mail || phone || apply;
  if (mail) why.push('Same email address');
  if (phone) why.push('Same phone number');
  if (apply) why.push('Same application link');
  if (author) why.push('Same author');
  if (ca && ca === cb) why.push('Same company');
  if (samePlace) why.push('Same place');
  const sim = textSimilarity(a.text, b.text);
  if (sim >= 0.8) why.push('Almost the same text');
  const days = a.at && b.at ? Math.abs(+new Date(a.at) - +new Date(b.at)) / 86400_000 : 0;
  if (sameTitle) why.unshift('Same role');

  if (otherCompany) return sim >= 0.85 ? { relation: 'similar', sure: false, why: ['Almost the same text, but another company'] } : null;
  if (otherPlace && sim < 0.95) return contact && sameTitle ? { relation: 'similar', sure: false, why: [...why, 'Another place'] } : null;
  if (author && sameTitle) {
    const relation: Relation = days >= REPOST_DAYS ? 'repost' : sim >= 0.8 ? 'same' : 'update';
    return { relation, sure: sim >= 0.5 || contact || (samePlace && !!ca && ca === cb), why };
  }
  if (contact && sameTitle && (samePlace || !pa.length || !pb.length || sim >= 0.8)) return { relation: 'same', sure: days <= 60, why };
  if (sim >= 0.9 && a.text.length > 120) return { relation: 'same', sure: !!ca && ca === cb, why };
  if (sameTitle && ca && ca === cb && (samePlace || (a.remote && b.remote))) return { relation: 'same', sure: sim >= 0.6, why };
  if (sim >= 0.6 || (contact && near)) return { relation: 'similar', sure: false, why: why.length ? why : ['Much of the text is the same'] };
  return null;
}

/** The best match among what is saved: a sure one first. */
export function findSame(x: OpeningLike, saved: OpeningLike[]): (SameResult & { id: string }) | null {
  const hits = saved.flatMap((s) => { const r = sameOpening(x, s); return r && s.id ? [{ ...r, id: s.id }] : []; });
  return hits.sort((p, q) => Number(q.sure) - Number(p.sure) || q.why.length - p.why.length)[0] ?? null;
}
