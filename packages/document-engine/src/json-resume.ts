/**
 * JSON Resume (jsonresume.org), an open format that several resume tools read and write. CareerOS uses it to take a career
 * profile out and to bring one in. Fields it does not know are left out; nothing is guessed.
 */
import type { ExtraKind, ParsedResume } from '@careeros/shared';
import { linksOf } from './extract';

export interface CareerExport {
  name: string | null;
  headline: string | null;
  summary: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  links: Array<{ network: string; url: string }>;
  items: Array<{ type: string; title: string; organization?: string | null; location?: string | null; startDate?: string | null; endDate?: string | null; current?: boolean | null; description?: string | null; bullets?: string[]; skills?: string[]; url?: string | null; level?: string | null; category?: string | null; expiresAt?: string | null }>;
}

const clean = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));

export function toJsonResume(e: CareerExport) {
  const of = (t: string) => e.items.filter((i) => i.type === t);
  const extra = (k: ExtraKind) => of('extra').filter((i) => (i.category ?? 'award') === k);
  const groups = new Map<string, string[]>();
  for (const s of of('skill')) groups.set(s.category ?? 'Skills', [...(groups.get(s.category ?? 'Skills') ?? []), s.title]);
  const end = (i: CareerExport['items'][number]) => (i.current ? undefined : i.endDate);
  return {
    $schema: 'https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json',
    basics: clean({ name: e.name, label: e.headline, summary: e.summary, email: e.email, phone: e.phone, location: e.location ? { address: e.location } : null, profiles: e.links }),
    work: of('experience').map((i) => clean({ name: i.organization, position: i.title, location: i.location, startDate: i.startDate, endDate: end(i), summary: i.description, highlights: i.bullets })),
    projects: of('project').map((i) => clean({ name: i.title, entity: i.organization, startDate: i.startDate, endDate: end(i), description: i.description, highlights: i.bullets, keywords: i.skills, url: i.url })),
    education: of('education').map((i) => clean({ institution: i.organization, studyType: i.title, startDate: i.startDate, endDate: end(i), score: i.level })),
    certificates: of('certification').map((i) => clean({ name: i.title, issuer: i.organization, date: i.startDate, url: i.url })),
    skills: [...groups].map(([name, keywords]) => ({ name, keywords })),
    awards: [...of('achievement').map((i) => clean({ title: i.title, date: i.startDate, summary: i.description })), ...extra('award').map((i) => clean({ title: i.title, date: i.startDate, awarder: i.organization, summary: i.description }))],
    languages: extra('language').map((i) => clean({ language: i.title, fluency: i.level })),
    publications: extra('publication').map((i) => clean({ name: i.title, publisher: i.organization, releaseDate: i.startDate, url: i.url, summary: i.description })),
    volunteer: extra('volunteering').map((i) => clean({ position: i.title, organization: i.organization, startDate: i.startDate, endDate: end(i), summary: i.description, url: i.url })),
    interests: extra('interest').map((i) => clean({ name: i.title })),
  };
}

const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const day = (v: unknown): string | null => /^\d{4}(-\d{2}){0,2}/.exec(typeof v === 'string' ? v.trim() : '')?.[0].slice(0, 7) ?? null;
const list = (v: unknown): any[] => (Array.isArray(v) ? v.slice(0, 200).filter((x) => x && typeof x === 'object') : []);
const texts = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.map((x) => str(x, max)).filter((x): x is string => !!x).slice(0, 40) : []);

/** Null when the text is not a JSON Resume. Entries without a title are left out and counted in the warnings. */
export function fromJsonResume(json: string): ParsedResume | null {
  let r: any;
  try {
    r = JSON.parse(json);
  } catch {
    return null;
  }
  if (!r || typeof r !== 'object' || Array.isArray(r) || !['basics', 'work', 'education', 'skills', 'projects'].some((k) => k in r)) return null;
  const b = r.basics && typeof r.basics === 'object' ? r.basics : {};
  const place = b.location && typeof b.location === 'object' ? [b.location.address, b.location.city, b.location.region, b.location.countryCode].map((x) => str(x)).filter(Boolean).join(', ') : str(b.location);
  let skipped = 0;
  const titled = <T extends { title: string }>(xs: Array<{ title: string | null } & Omit<T, 'title'>>): T[] => xs.filter((x) => (x.title ? true : (skipped++, false))) as unknown as T[];
  const withSummary = (x: any) => [...texts([x.summary ?? x.description], 1000), ...texts(x.highlights, 1000)];
  const more = (kind: ExtraKind, title: unknown, organization: unknown, start: unknown, end: unknown, text: unknown) => ({ kind, title: str(title), organization: str(organization), level: null as string | null, startDate: day(start), endDate: day(end), description: str(text, 2000) });
  const out: ParsedResume = {
    fullName: str(b.name), headline: str(b.label), summary: str(b.summary, 3000), email: str(b.email), phone: str(b.phone, 40), location: place || null,
    experiences: titled(list(r.work).map((w) => ({ title: str(w.position), organization: str(w.name ?? w.company), location: str(w.location), startDate: day(w.startDate), endDate: day(w.endDate), current: !!day(w.startDate) && !day(w.endDate), bullets: withSummary(w) }))),
    projects: titled(list(r.projects).map((p) => ({ title: str(p.name), startDate: day(p.startDate), endDate: day(p.endDate), bullets: withSummary(p), skills: texts(p.keywords, 80) }))),
    education: titled(list(r.education).map((e) => ({ title: [str(e.studyType), str(e.area)].filter(Boolean).join(', ') || null, organization: str(e.institution), startDate: day(e.startDate), endDate: day(e.endDate), grade: str(e.score ?? e.gpa, 40) }))),
    certifications: titled(list(r.certificates).map((c) => ({ title: str(c.name), organization: str(c.issuer), startDate: day(c.date) }))),
    extras: titled([
      ...list(r.awards).map((a) => more('award', a.title, a.awarder, a.date, null, a.summary)),
      ...list(r.languages).map((l) => ({ ...more('language', l.language, null, null, null, null), level: str(l.fluency, 60) })),
      ...list(r.publications).map((p) => more('publication', p.name, p.publisher, p.releaseDate, null, p.summary)),
      ...list(r.volunteer).map((v) => more('volunteering', v.position ?? v.organization, v.position ? v.organization : null, v.startDate, v.endDate, v.summary)),
      ...list(r.interests).map((i) => more('interest', i.name, null, null, null, null)),
    ]),
    links: linksOf([...list(b.profiles).map((p) => str(p.url, 500)), str(b.url, 500)].filter((u): u is string => !!u)),
    skills: list(r.skills).flatMap((s) => { const words = texts(s.keywords, 80); return words.length ? words.map((name) => ({ name, category: str(s.name, 80) })) : str(s.name, 80) ? [{ name: str(s.name, 80)!, category: null }] : []; }),
    warnings: [],
  };
  if (skipped) out.warnings.push(`${skipped} ${skipped === 1 ? 'entry has' : 'entries have'} no title and ${skipped === 1 ? 'was' : 'were'} left out.`);
  return out;
}
