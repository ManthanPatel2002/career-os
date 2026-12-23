/**
 * What was read from a resume file: its shape, what is doubtful about it, and how it compares with the career profile.
 * Reading is never confirming. Nothing here writes; the person chooses what goes into the profile.
 */
import { z } from 'zod';
import { EXTRA_KEYS, type ExtraKind } from './resume';

const text = (max: number) => z.string().max(max).nullish().transform((v) => v?.trim() || null);
const month = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/, 'Write the date as 2024-03 or 2024').nullish().or(z.literal('')).transform((v) => v || null);
const title = z.string().trim().min(1, 'Give it a title').max(200);
const bullets = z.array(z.string().max(1000)).max(40).default([]).transform((xs) => xs.map((x) => x.trim()).filter(Boolean));

export const parsedResumeSchema = z.object({
  fullName: text(120), headline: text(200), summary: text(4000), email: text(200), phone: text(60), location: text(200),
  links: z.object({ linkedin: text(500), github: text(500), website: text(500) }).default({ linkedin: null, github: null, website: null }),
  experiences: z.array(z.object({ title, organization: text(200), location: text(200), startDate: month, endDate: month, current: z.boolean().default(false), bullets })).max(60),
  projects: z.array(z.object({ title, startDate: month, endDate: month, bullets, skills: z.array(z.string().max(80)).max(80).default([]) })).max(60),
  education: z.array(z.object({ title, organization: text(200), startDate: month, endDate: month, grade: text(60) })).max(30),
  certifications: z.array(z.object({ title, organization: text(200), startDate: month })).max(60),
  extras: z.array(z.object({ kind: z.enum(EXTRA_KEYS as [ExtraKind, ...ExtraKind[]]), title, organization: text(200), level: text(60), startDate: month, endDate: month, description: text(2000) })).max(100).default([]),
  skills: z.array(z.object({ name: z.string().trim().min(1).max(80), category: text(80), mentioned: z.boolean().optional() })).max(300),
  warnings: z.array(z.string().max(400)).max(40).default([]),
});
/** A result of any reader, cut to what can be stored. Entries that cannot be used at all are left out and named. */
export function fitParsed(raw: any): ParsedResume {
  const cut = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null);
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(v) ? v : null);
  const rows = (v: unknown, max: number) => (Array.isArray(v) ? v : []).filter((x) => typeof x?.title === 'string' && x.title.trim()).slice(0, max);
  const lines = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 40).map((x) => String(x).slice(0, 1000));
  const base = (x: any) => ({ title: x.title.trim().slice(0, 200), organization: cut(x.organization, 200), startDate: date(x.startDate), endDate: date(x.endDate) });
  return parsedResumeSchema.parse({
    fullName: cut(raw?.fullName, 120), headline: cut(raw?.headline, 200), summary: cut(raw?.summary, 4000), email: cut(raw?.email, 200), phone: cut(raw?.phone, 60), location: cut(raw?.location, 200),
    links: raw?.links ?? undefined,
    experiences: rows(raw?.experiences, 60).map((x) => ({ ...base(x), location: cut(x.location, 200), current: !!x.current, bullets: lines(x.bullets) })),
    projects: rows(raw?.projects, 60).map((x) => ({ ...base(x), bullets: lines(x.bullets), skills: (x.skills ?? []).slice(0, 80).map((k: unknown) => String(k).slice(0, 80)) })),
    education: rows(raw?.education, 30).map((x) => ({ ...base(x), grade: cut(x.grade, 60) })),
    certifications: rows(raw?.certifications, 60).map(base),
    extras: rows(raw?.extras, 100).map((x) => ({ ...base(x), kind: x.kind, level: cut(x.level, 60), description: cut(x.description, 2000) })),
    skills: (Array.isArray(raw?.skills) ? raw.skills : []).filter((k: any) => typeof k?.name === 'string' && k.name.trim()).slice(0, 300).map((k: any) => ({ name: k.name.trim().slice(0, 80), category: cut(k.category, 80), ...(k.mentioned ? { mentioned: true } : {}) })),
    warnings: (raw?.warnings ?? []).slice(0, 40).map((w: unknown) => String(w).slice(0, 400)),
  });
}
export type ParsedResume = z.infer<typeof parsedResumeSchema>;
export const IMPORT_LISTS = ['experiences', 'projects', 'education', 'certifications', 'extras'] as const;
export type ImportList = (typeof IMPORT_LISTS)[number];
export const IMPORT_FIELDS = ['fullName', 'headline', 'summary', 'email', 'phone', 'location'] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export const LIST_TYPE: Record<ImportList, 'experience' | 'project' | 'education' | 'certification' | 'extra'> = { experiences: 'experience', projects: 'project', education: 'education', certifications: 'certification', extras: 'extra' };
export const importKey = (list: ImportList, i: number) => `${list}.${i}`;

/** What to look at twice, by entry (`experiences.0`) or field (`fullName`). Each reason is a short sentence. */
export function importDoubts(p: ParsedResume, today = new Date()): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const say = (key: string, why: string) => (out[key] = [...(out[key] ?? []), why]);
  const now = today.toISOString().slice(0, 7);
  const dates = (key: string, e: { startDate: string | null; endDate: string | null; current?: boolean }, needed: boolean) => {
    if (needed && !e.startDate && !e.endDate) say(key, 'No dates were found.');
    else if (needed && !e.endDate && !e.current) say(key, 'The end is missing.');
    if (e.startDate && e.endDate && e.startDate.slice(0, 4) > e.endDate.slice(0, 4)) say(key, 'It ends before it starts.');
    else if (e.startDate?.length === 7 && e.endDate?.length === 7 && e.startDate > e.endDate) say(key, 'It ends before it starts.');
    if (e.startDate && e.startDate > now) say(key, 'It starts in the future.');
    if (needed && [e.startDate, e.endDate].some((d) => d?.length === 4)) say(key, 'Only the year was found, not the month.');
  };
  if (!p.fullName) say('fullName', 'No name was found.');
  else if (/\d|@|:/.test(p.fullName) || p.fullName.split(/\s+/).length < 2) say('fullName', 'This may not be your full name.');
  if (p.phone && p.phone.replace(/\D/g, '').length < 8) say('phone', 'This number is short.');
  p.experiences.forEach((e, i) => {
    const k = importKey('experiences', i);
    if (!e.organization) say(k, 'No employer was found.');
    if (e.title.length > 80 || /[.;]$/.test(e.title)) say(k, 'This title looks like a sentence.');
    if (!e.bullets.length) say(k, 'No lines were found for this role.');
    dates(k, e, true);
  });
  p.projects.forEach((e, i) => { const k = importKey('projects', i); if (e.title.length > 80) say(k, 'This title looks like a sentence.'); if (!e.bullets.length) say(k, 'No description was found.'); dates(k, { ...e, current: true }, false); });
  p.education.forEach((e, i) => { const k = importKey('education', i); if (!e.organization) say(k, 'No school was found.'); dates(k, { ...e, current: true }, false); if (!e.startDate && !e.endDate) say(k, 'No dates were found.'); });
  p.certifications.forEach((e, i) => { const k = importKey('certifications', i); if (!e.organization) say(k, 'No issuer was found.'); if (e.title.split(/\s+/).length > 14) say(k, 'This looks like a sentence.'); });
  p.extras.forEach((e, i) => { const k = importKey('extras', i); if (e.kind === 'language' && !e.level) say(k, 'No level was found.'); dates(k, { ...e, current: true }, false); });
  return out;
}

const plain = (s?: string | null) => (s ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** "2020" says less than "2020-03", it does not contradict it. A more exact date in the file is still worth taking over. */
const sameDate = (a?: string | null, b?: string | null) => !a || !b || a.startsWith(b) || b.startsWith(a);

export interface FieldDifference { field: string; label: string; old: string | null; now: string }
export interface ImportMatch { state: 'new' | 'same' | 'different'; id: string | null; confirmed: boolean; fields: FieldDifference[] }
export interface ImportComparison { fields: Partial<Record<ImportField, { state: 'new' | 'same' | 'different'; current: string | null; confirmed: boolean }>>; entries: Record<string, ImportMatch>; skills: Record<string, 'new' | 'same'> }
type Known = { _id: unknown; type: string; title: string; organization?: string | null; location?: string | null; startDate?: string | null; endDate?: string | null; current?: boolean | null; bullets?: string[] | null; level?: string | null; category?: string | null; description?: string | null; verification?: string | null };

const trusted = (v?: string | null) => v === 'verified' || v === 'user';

/** Each entry of the file beside the entry of the profile it belongs to. An empty value in the file is never a difference. */
export function compareImport(p: ParsedResume, profile: Record<string, any>, items: Known[], skillKeyOf: (s: string) => string): ImportComparison {
  const fields: ImportComparison['fields'] = {};
  for (const f of IMPORT_FIELDS) {
    if (!p[f]) continue;
    const current: string | null = profile[f] || null;
    fields[f] = { current, state: !current ? 'new' : plain(current) === plain(p[f]) ? 'same' : 'different', confirmed: !!current && trusted(profile.fieldVerification?.[f]) };
  }
  const entries: ImportComparison['entries'] = {};
  const taken = new Set<string>();
  for (const list of IMPORT_LISTS)
    (p[list] as any[]).forEach((e, i) => {
      const mine = items.filter((k) => k.type === LIST_TYPE[list] && !taken.has(String(k._id)) && (list !== 'extras' || (k.category ?? 'award') === e.kind));
      const org = (k: Known) => !k.organization || !e.organization || plain(k.organization) === plain(e.organization);
      // The same title at the same place; for a role also another title at the same employer with the same start.
      const hit = mine.find((k) => plain(k.title) === plain(e.title) && org(k) && sameDate(k.startDate, e.startDate))
        ?? mine.find((k) => plain(k.title) === plain(e.title) && org(k) && (list !== 'experiences' || mine.filter((x) => plain(x.title) === plain(e.title) && org(x)).length === 1))
        ?? (list === 'experiences' && e.organization && e.startDate ? mine.find((k) => plain(k.organization) === plain(e.organization) && k.startDate === e.startDate) : undefined);
      if (!hit) { entries[importKey(list, i)] = { state: 'new', id: null, confirmed: false, fields: [] }; return; }
      taken.add(String(hit._id));
      const d: FieldDifference[] = [];
      const cmp = (field: keyof Known & string, label: string, now: string | null) => { const old = (hit[field] as string | null) || null; if (now && plain(old) !== plain(now)) d.push({ field, label, old, now }); };
      cmp('title', 'Title', e.title);
      cmp('organization', list === 'education' ? 'School' : list === 'certifications' ? 'Issuer' : 'Organisation', e.organization ?? null);
      if (list === 'experiences') cmp('location', 'Place', e.location);
      if (list === 'education') cmp('level', 'Grade', e.grade);
      if (list === 'extras') cmp('level', 'Level', e.level);
      if (e.startDate && !hit.startDate?.startsWith(e.startDate)) d.push({ field: 'startDate', label: 'Start', old: hit.startDate ?? null, now: e.startDate });
      if (e.current && !hit.current && hit.endDate) d.push({ field: 'endDate', label: 'End', old: hit.endDate, now: 'Present' });
      else if (e.endDate && !hit.endDate?.startsWith(e.endDate)) d.push({ field: 'endDate', label: 'End', old: hit.current ? 'Present' : (hit.endDate ?? null), now: e.endDate });
      const known = new Set((hit.bullets ?? []).map(plain));
      const added = ((e.bullets ?? []) as string[]).filter((b) => !known.has(plain(b)));
      if (added.length) d.push({ field: 'bullets', label: 'Lines that are not in your profile', old: null, now: added.join('\n') });
      entries[importKey(list, i)] = { state: d.length ? 'different' : 'same', id: String(hit._id), confirmed: trusted(hit.verification), fields: d };
    });
  const have = new Set(items.filter((i) => i.type === 'skill').map((i) => skillKeyOf(i.title)));
  return { fields, entries, skills: Object.fromEntries(p.skills.map((s) => [s.name, have.has(skillKeyOf(s.name)) ? 'same' : 'new'])) };
}
