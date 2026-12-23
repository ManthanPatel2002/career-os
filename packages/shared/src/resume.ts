/**
 * A resume is put together from two things: facts copied from the career profile (company, title, dates) and wording that
 * belongs to the resume (summary, lines, order). The copy is what keeps a resume from changing by itself. This file has no
 * access to a database, so the server, the upgrade and the tests build exactly the same document.
 */
import { skillCategory, skillKey } from './skills';

export const RESUME_TYPES = {
  general: 'General professional',
  job: 'For one job',
  company: 'For one company',
  technical: 'Technical',
  academic: 'Academic CV',
  freelance: 'Freelance',
  internship: 'Internship',
  entry: 'Entry level',
  senior: 'Senior professional',
  international: 'International',
} as const;
export type ResumeType = keyof typeof RESUME_TYPES;

/** Kinds of the profile entry type "extra". */
export const EXTRA_KINDS = {
  award: 'Awards',
  publication: 'Publications',
  research: 'Research',
  open_source: 'Open source',
  volunteering: 'Volunteering',
  leadership: 'Leadership',
  membership: 'Memberships',
  language: 'Languages',
  interest: 'Interests',
  conference: 'Conferences',
  patent: 'Patents',
  teaching: 'Teaching and mentoring',
} as const;
export type ExtraKind = keyof typeof EXTRA_KINDS;
export const EXTRA_KEYS = Object.keys(EXTRA_KINDS) as ExtraKind[];

export const CORE_SECTIONS = ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'] as const;
export type ResumeSection = (typeof CORE_SECTIONS)[number] | ExtraKind;
export const RESUME_SECTIONS: ResumeSection[] = [...CORE_SECTIONS, ...EXTRA_KEYS];

/** Languages with their own headings. Every other one gets English headings, which readers know best. */
export const RESUME_LANGUAGES = { 'en-GB': 'English (UK)', 'en-US': 'English (US)', 'en-IN': 'English (India)', de: 'German', fr: 'French', es: 'Spanish', hi: 'Hindi', gu: 'Gujarati' } as const;
export type ResumeLanguage = keyof typeof RESUME_LANGUAGES;

type Headings = Record<ResumeSection | 'objective' | 'present', string>;
const EN: Headings = { summary: 'Summary', objective: 'Objective', skills: 'Skills', experience: 'Work Experience', projects: 'Projects', education: 'Education', certifications: 'Certifications', ...EXTRA_KINDS, present: 'Present' };
const HEADINGS: Record<string, Headings> = {
  en: EN,
  de: { summary: 'Profil', objective: 'Ziel', skills: 'Kenntnisse', experience: 'Berufserfahrung', projects: 'Projekte', education: 'Ausbildung', certifications: 'Zertifikate', award: 'Auszeichnungen', publication: 'Publikationen', research: 'Forschung', open_source: 'Open Source', volunteering: 'Ehrenamt', leadership: 'Führungserfahrung', membership: 'Mitgliedschaften', language: 'Sprachen', interest: 'Interessen', conference: 'Konferenzen', patent: 'Patente', teaching: 'Lehre und Mentoring', present: 'heute' },
  fr: { summary: 'Profil', objective: 'Objectif', skills: 'Compétences', experience: 'Expérience professionnelle', projects: 'Projets', education: 'Formation', certifications: 'Certifications', award: 'Distinctions', publication: 'Publications', research: 'Recherche', open_source: 'Open source', volunteering: 'Bénévolat', leadership: 'Encadrement', membership: 'Affiliations', language: 'Langues', interest: "Centres d'intérêt", conference: 'Conférences', patent: 'Brevets', teaching: 'Enseignement et mentorat', present: "aujourd'hui" },
  es: { summary: 'Perfil', objective: 'Objetivo', skills: 'Competencias', experience: 'Experiencia laboral', projects: 'Proyectos', education: 'Educación', certifications: 'Certificaciones', award: 'Premios', publication: 'Publicaciones', research: 'Investigación', open_source: 'Código abierto', volunteering: 'Voluntariado', leadership: 'Liderazgo', membership: 'Afiliaciones', language: 'Idiomas', interest: 'Intereses', conference: 'Conferencias', patent: 'Patentes', teaching: 'Docencia y mentoría', present: 'actualidad' },
};
export const resumeHeadings = (language?: string | null): Headings => HEADINGS[(language ?? 'en').slice(0, 2)] ?? EN;

// ---------- The document ----------

export interface ResumeContact { kind: 'email' | 'phone' | 'location' | 'linkedin' | 'github' | 'portfolio' | 'website' | 'other'; text: string; url?: string | null }
export interface ResumeLink { label: string; url: string }
/** Facts of an entry shown under its title, each with its name: "Technologies: …". */
export interface ResumeDetail { key: string; label: string; text: string }
export interface ResumeEntry {
  id?: string;
  title: string;
  organization?: string | null;
  location?: string | null;
  dates?: string | null;
  intro?: string | null;
  details?: ResumeDetail[];
  links?: ResumeLink[];
  /** Key of a stored picture, for templates that show pictures. */
  picture?: string | null;
}
/** A resume ready to render, complete in itself. */
export interface ResumeDocument {
  name: string;
  headline?: string | null;
  contact: string[];
  contacts?: ResumeContact[];
  summary?: string | null;
  skills: Array<{ category: string; items: string[] }>;
  experience: Array<ResumeEntry & { dates: string; bullets: string[] }>;
  projects: Array<ResumeEntry & { subtitle?: string | null; bullets: string[] }>;
  education: Array<ResumeEntry & { detail?: string | null }>;
  certifications: Array<ResumeEntry>;
  extras?: Array<{ kind: ExtraKind; items: Array<ResumeEntry & { detail?: string | null }> }>;
  /** How it is laid out. No words of the resume stand here. */
  meta?: { order?: ResumeSection[] | null; language?: string | null; objective?: boolean };
}
/** The words of a resume without who it belongs to and how it is laid out: for comparing with what a job asks for. */
export const resumeWords = (d: ResumeDocument) => ({ ...d, name: '', contact: [], contacts: [], meta: undefined });

// ---------- Facts ----------

export const PERSON_FIELDS = ['fullName', 'headline', 'summary', 'email', 'phone', 'location', 'city', 'state', 'country', 'links', 'otherLinks', 'photo'] as const;
export interface ResumePerson {
  fullName?: string | null; headline?: string | null; summary?: string | null; email?: string | null; phone?: string | null;
  location?: string | null; city?: string | null; state?: string | null; country?: string | null;
  links?: { linkedin?: string | null; github?: string | null; portfolio?: string | null; website?: string | null } | null;
  otherLinks?: Array<{ label: string; url: string }> | null;
  /** Key of the stored picture. */
  photo?: string | null;
}
/** More facts of an entry. All are optional. */
export interface ItemDetails {
  /** Roles. */
  teamSize?: number | null;
  /** Projects. */
  projectType?: string | null; role?: string | null; problem?: string | null; architecture?: string | null; features?: string[] | null; repoUrl?: string | null; demoUrl?: string | null; state?: string | null; picture?: string | null;
  /** Education. */
  field?: string | null;
}
export const ITEM_FIELDS = ['type', 'title', 'organization', 'location', 'startDate', 'endDate', 'current', 'description', 'bullets', 'skills', 'url', 'level', 'category', 'expiresAt', 'credentialId', 'employmentType', 'details'] as const;
export interface ItemFacts {
  type: string; title: string; organization?: string | null; location?: string | null; startDate?: string | null; endDate?: string | null; current?: boolean | null;
  description?: string | null; bullets?: string[]; skills?: string[]; url?: string | null; level?: string | null; category?: string | null; expiresAt?: string | null; credentialId?: string | null; employmentType?: string | null; details?: ItemDetails | null;
  verification?: string;
}
export interface ResumeFacts { takenAt?: string; person: ResumePerson; items: Record<string, ItemFacts> }

const filled = (v: unknown): boolean => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.values(v as object).some(filled));
const compact = <T>(v: T): T => (Array.isArray(v) || !v || typeof v !== 'object' ? v : (Object.fromEntries(Object.entries(v).filter(([, x]) => filled(x))) as T));

export function personFacts(p: any): ResumePerson {
  const links = Object.fromEntries((['linkedin', 'github', 'portfolio', 'website'] as const).map((k) => [k, p?.links?.[k]]));
  const other = (p?.otherLinks ?? []).map((l: any) => ({ label: l.label, url: l.url }));
  return compact({ ...Object.fromEntries(PERSON_FIELDS.map((k) => [k, p?.[k]])), links: compact(links), otherLinks: other, photo: p?.photo?.key ?? (typeof p?.photo === 'string' ? p.photo : null) }) as ResumePerson;
}
export function itemFacts(i: any): ItemFacts {
  return compact({ ...Object.fromEntries(ITEM_FIELDS.map((k) => [k, k === 'details' ? compact(i.details ?? null) : i[k]])), verification: i.verification }) as ItemFacts;
}

export interface FactChange {
  /** `person`, or the id of an entry. */
  id: string;
  type: string;
  title: string;
  /** The entry is no longer in the profile. */
  gone?: boolean;
  fields: Array<{ field: string; label: string; old: string; now: string }>;
}
const FIELD_LABELS: Record<string, string> = {
  fullName: 'Full name', headline: 'Headline', summary: 'Summary', email: 'Email', phone: 'Phone', location: 'Place', city: 'City', state: 'State', country: 'Country', links: 'Links', otherLinks: 'Other profiles', photo: 'Photo',
  title: 'Title', organization: 'Organisation', startDate: 'Start', endDate: 'End', current: 'Current', description: 'Description', bullets: 'Lines', skills: 'Technologies', url: 'Address', level: 'Grade', category: 'Category', expiresAt: 'Expires', credentialId: 'Credential ID', employmentType: 'Employment type', details: 'Details',
};
const shown = (v: unknown): string => {
  if (!filled(v)) return '';
  if (Array.isArray(v)) return v.map(shown).join('\n');
  if (typeof v === 'object') return Object.values(v as object).filter(filled).map(shown).join(', ');
  return v === true ? 'Yes' : String(v);
};
const stable = (v: unknown): string => JSON.stringify(v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(compact(v)).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, x && typeof x === 'object' && !Array.isArray(x) ? stable(x) : x])) : filled(v) ? v : null);

/** What is different in the profile now. Entries the resume does not use are not looked at. */
export function factChanges(old: ResumeFacts, now: { person: ResumePerson; items: Record<string, ItemFacts | undefined> }, used: string[]): FactChange[] {
  const out: FactChange[] = [];
  const compare = (keys: readonly string[], a: any, b: any) => keys.filter((k) => k !== 'type' && stable(a?.[k]) !== stable(b?.[k])).map((k) => ({ field: k, label: FIELD_LABELS[k] ?? k, old: k === 'photo' ? (a?.[k] ? 'A photo' : '') : shown(a?.[k]), now: k === 'photo' ? (b?.[k] ? 'Another photo' : '') : shown(b?.[k]) }));
  const p = compare(PERSON_FIELDS, old.person, now.person);
  if (p.length) out.push({ id: 'person', type: 'person', title: 'Your details', fields: p });
  for (const id of used) {
    const a = old.items[id];
    const b = now.items[id];
    if (!a) continue;
    if (!b) out.push({ id, type: a.type, title: a.title, gone: true, fields: [] });
    else {
      const f = compare(ITEM_FIELDS, a, b);
      if (f.length) out.push({ id, type: a.type, title: a.title, fields: f });
    }
  }
  return out;
}

// ---------- Wording ----------

export const DETAIL_KEYS = ['role', 'employmentType', 'teamSize', 'projectType', 'state', 'problem', 'architecture', 'features', 'technologies', 'field', 'level', 'credentialId'] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];
const DETAIL_LABELS: Record<DetailKey, string> = { role: 'Role', employmentType: 'Employment', teamSize: 'Team size', projectType: 'Kind', state: 'State', problem: 'Problem', architecture: 'Architecture', features: 'Features', technologies: 'Technologies', field: 'Field', level: 'Grade', credentialId: 'Credential ID' };

export interface ResumeDesign {
  font?: string | null; size?: number | null; spacing?: number | null; margin?: number | null; accent?: string | null; pageSize?: 'A4' | 'LETTER' | null;
  photo?: boolean | null; pictures?: boolean | null; pageNumbers?: boolean | null; dateStyle?: DateStyle | null; breakBefore?: string[] | null;
}
export type DateStyle = 'long' | 'short' | 'number' | 'year';

/** The wording and choices of one resume. The first block is as old as the studio; everything after it is optional. */
export interface ResumeContent {
  name: string;
  headline?: string | null;
  summary?: string | null;
  skills: string[];
  experienceIds: string[];
  projectIds: string[];
  educationIds: string[];
  certificationIds?: string[];
  bulletOverrides?: Record<string, string[]>;
  jobId?: string | null;
  notes?: string | null;

  extraIds?: string[];
  type?: ResumeType | null;
  targetTitle?: string | null;
  company?: string | null;
  industry?: string | null;
  country?: string | null;
  language?: string | null;
  /** The summary is an objective. */
  objective?: boolean | null;
  /** Your own groups of skills. A skill that stands in none of them goes under its category. */
  skillGroups?: Array<{ name: string; items: string[] }> | null;
  /** Description of an entry as this resume tells it. */
  intros?: Record<string, string>;
  /** Which further facts of an entry are shown. */
  details?: Record<string, string[]>;
  /** Links of a project that are shown: url, repoUrl, demoUrl. */
  links?: Record<string, string[]>;
  /** Contact lines left out. */
  hideContact?: string[];
  order?: string[] | null;
  /** Sections switched off. What stands in them stays. */
  hidden?: string[];
  template?: string | null;
  design?: ResumeDesign | null;
}
export const RESUME_ENTRY_KEYS = ['experienceIds', 'projectIds', 'educationIds', 'certificationIds', 'extraIds'] as const;
export const entryIds = (c: Partial<ResumeContent>): string[] => RESUME_ENTRY_KEYS.flatMap((k) => c[k] ?? []);

const EMPLOYMENT: Record<string, string> = { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', freelance: 'Freelance', internship: 'Internship', temporary: 'Temporary' };
const nice = (s: string) => EMPLOYMENT[s] ?? (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, ' ');

export function formatDate(d: string | null | undefined, style: DateStyle = 'long', language = 'en'): string {
  if (!d) return '';
  const [y, m] = d.split('-') as [string, string?];
  if (!m || style === 'year') return y;
  if (style === 'number') return `${m.padStart(2, '0')}/${y}`;
  const l = language.slice(0, 2);
  // Month names of Intl, so that German writes "Mär" and not an invented short form. The day never moves with a time zone.
  const name = new Intl.DateTimeFormat(l === 'de' || l === 'fr' || l === 'es' ? l : 'en-US', { month: style === 'short' ? 'short' : 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(y), Number(m) - 1, 1)));
  return `${name} ${y}`;
}
export function formatRange(start?: string | null, end?: string | null, current?: boolean | null, style: DateStyle = 'short', language = 'en'): string {
  return [formatDate(start, style, language), current ? resumeHeadings(language).present : formatDate(end, style, language)].filter(Boolean).join(' – ');
}

/** An address as a person reads it. The link behind it keeps the full one. */
export const linkText = (url: string) => url.trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

export interface LeftOut { entries: Array<{ id: string; type: string; title: string; why: 'unconfirmed' | 'missing' }>; skills: string[] }
export interface BuildOptions {
  /** Whether the entry is confirmed in the profile today. */
  confirmed: (id: string, f: ItemFacts) => boolean;
  /** Confirmed skills of the profile. */
  skills: Array<{ title: string; category?: string | null }>;
  /** Draw unconfirmed entries too. Only for looking at an old state. */
  all?: boolean;
}

/** Puts the resume together. What is not confirmed is left out and named. */
export function buildResume(c: ResumeContent, facts: ResumeFacts, opt: BuildOptions): { document: ResumeDocument; leftOut: LeftOut } {
  const p = facts.person ?? {};
  const lang = c.language ?? 'en-GB';
  const style = c.design?.dateStyle ?? 'short';
  const hidden = new Set(c.hidden ?? []);
  const leftOut: LeftOut = { entries: [], skills: [] };
  const pick = (ids: string[] | undefined, section: string): Array<[string, ItemFacts]> =>
    hidden.has(section)
      ? []
      : (ids ?? []).flatMap((id): Array<[string, ItemFacts]> => {
          const f = facts.items[id];
          if (!f) return (leftOut.entries.push({ id, type: section, title: 'An entry that is no longer in your profile', why: 'missing' }), []);
          if (!opt.all && !opt.confirmed(id, f)) return (leftOut.entries.push({ id, type: f.type, title: f.title, why: 'unconfirmed' }), []);
          return [[id, f]];
        });
  const lines = (id: string, f: ItemFacts) => (c.bulletOverrides?.[id] ?? f.bullets ?? []).filter((x) => x.trim());
  const details = (id: string, f: ItemFacts): ResumeDetail[] => {
    const d = f.details ?? {};
    const value: Record<DetailKey, unknown> = { ...d, role: d.role, employmentType: f.employmentType && nice(f.employmentType), teamSize: d.teamSize, projectType: d.projectType, state: d.state && nice(d.state), problem: d.problem, architecture: d.architecture, features: d.features?.join(', '), technologies: f.skills?.join(', '), field: d.field, level: f.level, credentialId: f.credentialId };
    return (c.details?.[id] ?? []).filter((k): k is DetailKey => (DETAIL_KEYS as readonly string[]).includes(k)).filter((k) => filled(value[k])).map((k) => ({ key: k, label: DETAIL_LABELS[k], text: String(value[k]) }));
  };
  const links = (id: string, f: ItemFacts): ResumeLink[] => {
    const all: Record<string, [string, string | null | undefined]> = { url: ['Link', f.url], repoUrl: ['Code', f.details?.repoUrl], demoUrl: ['Demo', f.details?.demoUrl] };
    return (c.links?.[id] ?? []).filter((k) => all[k]?.[1]).map((k) => ({ label: all[k]![0], url: all[k]![1]! }));
  };
  const more = (id: string, f: ItemFacts) => compact({ id, intro: c.intros?.[id]?.trim() || null, details: details(id, f), links: links(id, f) }) as Partial<ResumeEntry>;

  // Skills: only those that are confirmed in the profile, under your groups or their categories.
  // The name is printed as the profile has it: "GitHub Actions" and "Jenkins" are related, but not the same thing.
  const low = (s: string) => s.trim().toLowerCase();
  const own = new Map([...opt.skills.map((s) => [skillKey(s.title), s] as const), ...opt.skills.map((s) => [low(s.title), s] as const)]);
  const mineOf = (s: string) => own.get(low(s)) ?? own.get(skillKey(s));
  const groups = new Map<string, string[]>();
  if (!hidden.has('skills')) {
    const name = (s: string) => low(mineOf(s)?.title ?? s);
    const group = new Map((c.skillGroups ?? []).flatMap((g) => g.items.map((s): [string, string] => [name(s), g.name])));
    for (const g of c.skillGroups ?? []) groups.set(g.name, []);
    const put = new Set<string>();
    const chosen = new Set(c.skills.map(name));
    const wanted = [...(c.skillGroups ?? []).flatMap((g) => g.items).filter((s) => chosen.has(name(s))), ...c.skills];
    for (const s of wanted) {
      const key = name(s);
      if (put.has(key)) continue;
      put.add(key);
      const mine = mineOf(s);
      if (!mine && !opt.all) {
        leftOut.skills.push(s);
        continue;
      }
      const cat = group.get(key) ?? mine?.category ?? skillCategory(s);
      groups.set(cat, [...(groups.get(cat) ?? []), (mine?.title ?? s).trim()]);
    }
  }

  const hide = new Set(c.hideContact ?? []);
  const place = p.location || [p.city, p.state, p.country].filter(Boolean).join(', ');
  const web = (kind: ResumeContact['kind'], url?: string | null): ResumeContact | null => (url ? { kind, text: linkText(url), url } : null);
  const contacts = ([
    p.email ? { kind: 'email', text: p.email, url: `mailto:${p.email}` } : null,
    p.phone ? { kind: 'phone', text: p.phone, url: `tel:${p.phone.replace(/[^\d+]/g, '')}` } : null,
    place ? { kind: 'location', text: place } : null,
    web('linkedin', p.links?.linkedin), web('github', p.links?.github), web('portfolio', p.links?.portfolio), web('website', p.links?.website),
    ...(p.otherLinks ?? []).map((l) => web('other', l.url)),
  ] as Array<ResumeContact | null>).filter((x): x is ResumeContact => !!x && !hide.has(x.kind));

  const extras = new Map<ExtraKind, Array<ResumeEntry & { detail?: string | null }>>();
  for (const kind of EXTRA_KEYS) {
    const ids = (c.extraIds ?? []).filter((id) => (facts.items[id]?.category ?? 'award') === kind || (!facts.items[id] && kind === 'award'));
    const items = pick(ids, kind).map(([id, f]) => ({ ...more(id, f), title: f.title, organization: f.organization, dates: formatRange(f.startDate, f.endDate, f.current, style, lang), detail: c.intros?.[id] !== undefined ? null : (f.level ?? f.description ?? null), links: f.url ? [{ label: 'Link', url: f.url }] : [] }));
    if (items.length) extras.set(kind, items);
  }

  const document: ResumeDocument = {
    name: p.fullName ?? 'Your Name',
    headline: c.headline ?? p.headline ?? null,
    contact: contacts.map((x) => x.text),
    contacts,
    summary: hidden.has('summary') ? null : (c.summary ?? p.summary ?? null),
    skills: [...groups.entries()].filter(([, items]) => items.length).map(([category, items]) => ({ category, items })),
    experience: pick(c.experienceIds, 'experience').map(([id, e]) => ({ ...more(id, e), title: e.title, organization: e.organization, location: e.location, dates: formatRange(e.startDate, e.endDate, e.current, style, lang), bullets: lines(id, e) })),
    projects: pick(c.projectIds, 'projects').map(([id, pr]) => {
      const m = more(id, pr);
      const tech = m.details?.some((d) => d.key === 'technologies');
      return { ...m, picture: pr.details?.picture ?? null, title: pr.title, subtitle: pr.organization ?? (pr.skills?.length && !tech ? pr.skills.slice(0, 6).join(', ') : null), dates: formatRange(pr.startDate, pr.endDate, pr.current ?? (!pr.endDate && !!pr.startDate), style, lang), bullets: lines(id, pr) };
    }),
    education: pick(c.educationIds, 'education').map(([id, e]) => ({ ...more(id, e), title: e.title, organization: e.organization, location: e.location, dates: formatRange(e.startDate, e.endDate, e.current, style, lang), detail: c.intros?.[id] !== undefined ? null : (e.level ?? e.description ?? null) })),
    certifications: pick(c.certificationIds, 'certifications').map(([id, x]) => ({ ...more(id, x), title: x.title, organization: x.organization, dates: formatRange(x.startDate, x.expiresAt, false, style, lang), links: x.url ? [{ label: 'Link', url: x.url }] : [] })),
    extras: [...extras].map(([kind, items]) => ({ kind, items })),
    meta: { order: (c.order as ResumeSection[] | null | undefined) ?? null, language: lang, objective: !!c.objective },
  };
  return { document, leftOut };
}

/** Section names in the order they are printed: the wanted order first, what it does not name behind it. */
export function sectionOrder(d: ResumeDocument, fallback: readonly string[] = CORE_SECTIONS): ResumeSection[] {
  const has = (s: string) => (s === 'summary' ? !!d.summary : (CORE_SECTIONS as readonly string[]).includes(s) ? ((d as any)[s]?.length ?? 0) > 0 : !!d.extras?.some((x) => x.kind === s && x.items.length));
  return [...new Set([...(d.meta?.order ?? []), ...fallback, ...RESUME_SECTIONS])].filter((s): s is ResumeSection => (RESUME_SECTIONS as string[]).includes(s) && has(s));
}

// ---------- Comparing ----------

export interface ResumeChange {
  section: string;
  /** The entry it belongs to. */
  entry?: string;
  kind: 'added' | 'removed' | 'changed' | 'moved';
  old?: string;
  now?: string;
}
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
const alike = (a: string, b: string) => {
  const [x, y] = [words(a), words(b)];
  const same = [...x].filter((w) => y.has(w)).length;
  return x.size + y.size ? (2 * same) / (x.size + y.size) : 1;
};
/** Lines as pairs: the same ones fall out, similar ones are a change, the rest was added or removed. */
function lineChanges(section: string, entry: string | undefined, a: string[], b: string[]): ResumeChange[] {
  const gone = a.filter((x) => !b.includes(x));
  const fresh = b.filter((x) => !a.includes(x));
  const out: ResumeChange[] = [];
  for (const g of gone) {
    const best = fresh.map((f) => ({ f, s: alike(g, f) })).sort((x, y) => y.s - x.s)[0];
    if (best && best.s >= 0.4) {
      fresh.splice(fresh.indexOf(best.f), 1);
      out.push({ section, entry, kind: 'changed', old: g, now: best.f });
    } else out.push({ section, entry, kind: 'removed', old: g });
  }
  out.push(...fresh.map((f): ResumeChange => ({ section, entry, kind: 'added', now: f })));
  if (!out.length && a.join('\n') !== b.join('\n')) out.push({ section, entry, kind: 'moved', old: a.join('\n'), now: b.join('\n') });
  return out;
}

/** Every difference between two resumes, in words a person can check. */
export function compareResumes(a: ResumeDocument, b: ResumeDocument): ResumeChange[] {
  const out: ResumeChange[] = [];
  const one = (section: string, x?: string | null, y?: string | null, entry?: string) => {
    if ((x ?? '') === (y ?? '')) return;
    out.push({ section, entry, kind: !x ? 'added' : !y ? 'removed' : 'changed', ...(x ? { old: x } : {}), ...(y ? { now: y } : {}) });
  };
  one('name', a.name, b.name);
  one('headline', a.headline, b.headline);
  out.push(...lineChanges('contact', undefined, a.contact, b.contact));
  one('summary', a.summary, b.summary);
  const [sa, sb] = [a, b].map((d) => d.skills.flatMap((g) => g.items));
  out.push(...sa.filter((s) => !sb.includes(s)).map((s): ResumeChange => ({ section: 'skills', kind: 'removed', old: s })), ...sb.filter((s) => !sa.includes(s)).map((s): ResumeChange => ({ section: 'skills', kind: 'added', now: s })));
  if (sa.join() !== sb.join() && [...sa].sort().join() === [...sb].sort().join()) out.push({ section: 'skills', kind: 'moved', old: sa.join(', '), now: sb.join(', ') });
  const head = (e: any) => [e.title, e.organization ?? e.subtitle, e.location, e.dates].filter(Boolean).join(', ');
  const body = (e: any): string[] => [e.intro, e.detail, ...(e.details ?? []).map((d: ResumeDetail) => `${d.label}: ${d.text}`), ...(e.links ?? []).map((l: ResumeLink) => l.url), ...(e.bullets ?? [])].filter(Boolean);
  const entries = (section: string, x: any[], y: any[]) => {
    const key = (e: any) => e.id ?? `${e.title}|${e.organization ?? ''}`;
    const [mx, my] = [x, y].map((l) => new Map(l.map((e) => [key(e), e])));
    for (const [k, e] of mx!) if (!my!.has(k)) out.push({ section, entry: e.title, kind: 'removed', old: [head(e), ...body(e)].join('\n') });
    for (const [k, e] of my!) {
      const o = mx!.get(k);
      if (!o) out.push({ section, entry: e.title, kind: 'added', now: [head(e), ...body(e)].join('\n') });
      else {
        one(section, head(o), head(e), e.title);
        out.push(...lineChanges(section, e.title, body(o), body(e)));
      }
    }
    const [ka, kb] = [[...mx!.keys()].filter((k) => my!.has(k)), [...my!.keys()].filter((k) => mx!.has(k))];
    if (ka.join() !== kb.join()) out.push({ section, kind: 'moved', old: ka.map((k) => mx!.get(k).title).join(', '), now: kb.map((k) => my!.get(k).title).join(', ') });
  };
  entries('experience', a.experience, b.experience);
  entries('projects', a.projects, b.projects);
  entries('education', a.education, b.education);
  entries('certifications', a.certifications, b.certifications);
  for (const kind of EXTRA_KEYS) entries(kind, a.extras?.find((x) => x.kind === kind)?.items ?? [], b.extras?.find((x) => x.kind === kind)?.items ?? []);
  const [oa, ob] = [sectionOrder(a), sectionOrder(b)];
  if (oa.join() !== ob.join() && [...oa].sort().join() === [...ob].sort().join()) out.push({ section: 'order', kind: 'moved', old: oa.map((s) => EN[s]).join(', '), now: ob.map((s) => EN[s]).join(', ') });
  return out;
}

/** One sentence about a list of changes, for the version history. */
export function changeSummary(cs: ResumeChange[]): string {
  if (!cs.length) return 'No change in the text';
  const n = new Map<string, number>();
  for (const c of cs) n.set(c.section, (n.get(c.section) ?? 0) + 1);
  const name = (s: string) => ({ name: 'name', headline: 'headline', contact: 'contact', order: 'order of sections' })[s] ?? EN[s as ResumeSection]?.toLowerCase() ?? s;
  return `${cs.length} ${cs.length === 1 ? 'change' : 'changes'}: ${[...n].map(([s, k]) => (k > 1 ? `${name(s)} (${k})` : name(s))).join(', ')}`;
}
