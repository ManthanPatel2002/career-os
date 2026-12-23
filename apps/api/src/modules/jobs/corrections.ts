/**
 * Details of a listing that you corrected. The listing's own text stays as it is. A later scan, a new reading by the
 * rules or by a model does not bring the wrong value back. Posts by people have their own corrections in the hiring feed.
 */
import { EMPLOYMENT_TYPES, WORK_MODES, classifyLocation, extractSalary, formatSalary, normalizeCompany, type LocationPreferences } from '@careeros/shared';
import { z } from 'zod';

const text = z.string().trim().min(1).max(200);
/** Null means: the listing does not say this. */
export const correctionSchema = z.discriminatedUnion('field', [
  z.object({ field: z.literal('company'), value: text.nullable() }).strict(),
  z.object({ field: z.literal('place'), value: text.nullable() }).strict(),
  z.object({ field: z.literal('work'), value: z.enum(WORK_MODES).exclude(['unknown']).nullable() }).strict(),
  z.object({ field: z.literal('employment'), value: z.enum(EMPLOYMENT_TYPES).exclude(['unknown']).nullable() }).strict(),
  z.object({ field: z.literal('years'), value: z.object({ min: z.number().int().min(0).max(60), max: z.number().int().min(0).max(60).nullable() }).strict().refine((v) => v.max == null || v.max >= v.min, 'The highest number is smaller than the lowest').nullable() }).strict(),
  z.object({ field: z.literal('pay'), value: text.nullable() }).strict(),
  /** A skill that the listing does not ask for. */
  z.object({ field: z.literal('skill'), skill: text, value: z.null() }).strict(),
]);
export type CorrectionInput = z.infer<typeof correctionSchema>;
export const undoSchema = z.object({ field: z.enum(['company', 'place', 'work', 'employment', 'years', 'pay', 'skill']), skill: text.optional() }).strict();

export type Correction = { field: CorrectionInput['field']; skill?: string; value: unknown; /** What was shown before, in words. */ was: string | null; before: Record<string, unknown>; at: Date };

const TOUCHES: Record<Correction['field'], string[]> = {
  company: ['company', 'companyNorm'], place: ['location', 'country', 'locationTier', 'city', 'indiaEligible', 'workMode'], work: ['workMode', 'locationTier', 'indiaEligible', 'city'],
  employment: ['employmentType'], years: ['requirements.minYears', 'requirements.maxYears'], pay: ['salary', 'salaryText'], skill: ['requirements.requiredSkills', 'requirements.preferredSkills'],
};
const at = (o: any, path: string) => path.split('.').reduce((x, k) => x?.[k], o) ?? null;
const put = (o: any, path: string, v: unknown) => { const [a, b] = path.split('.') as [string, string?]; if (b) o[a] = { ...(o[a] ?? {}), [b]: v }; else o[a] = v; };
export const sameSpot = (a: { field: string; skill?: string }, b: { field: string; skill?: string }) => a.field === b.field && (a.skill ?? '').toLowerCase() === (b.skill ?? '').toLowerCase();

const shown = (j: any, c: { field: Correction['field']; skill?: string }): string | null => {
  const r = j.requirements ?? {};
  switch (c.field) {
    case 'company': return j.company ?? null;
    case 'place': return j.location ?? null;
    case 'work': return j.workMode && j.workMode !== 'unknown' ? j.workMode : null;
    case 'employment': return j.employmentType && j.employmentType !== 'unknown' ? j.employmentType : null;
    case 'years': return r.minYears == null && r.maxYears == null ? null : r.maxYears != null ? `${r.minYears ?? 0} to ${r.maxYears}` : `${r.minYears}+`;
    case 'pay': return j.salaryText ?? (j.salary ? formatSalary(j.salary) : null);
    case 'skill': return c.skill ?? null;
  }
};

function change(j: any, c: Pick<Correction, 'field' | 'skill' | 'value'>, prefs: LocationPreferences) {
  const v = c.value as any;
  switch (c.field) {
    case 'company': j.company = v; j.companyNorm = normalizeCompany(v); break;
    case 'employment': j.employmentType = v ?? 'unknown'; break;
    case 'pay': j.salaryText = v; j.salary = v ? extractSalary(v) : null; break;
    case 'years': put(j, 'requirements.minYears', v?.min ?? null); put(j, 'requirements.maxYears', v?.max ?? null); break;
    case 'skill': for (const k of TOUCHES.skill) put(j, k, (at(j, k) ?? []).filter((s: string) => s.toLowerCase() !== c.skill!.toLowerCase())); break;
    case 'work': case 'place': {
      if (c.field === 'work') j.workMode = v ?? 'unknown';
      else { j.location = v; j.country = null; }
      const mode = j.workMode;
      const loc = classifyLocation({ location: j.location, country: j.country, description: c.field === 'place' ? '' : j.description, kind: j.kind, remote: mode === 'remote' ? true : null }, prefs);
      Object.assign(j, { locationTier: loc.tier, city: loc.city, indiaEligible: loc.indiaEligible });
    }
  }
}

/** The fields of a listing after your corrections, and the corrections with what stood there before. */
export function applyCorrections(job: any, list: Correction[], prefs: LocationPreferences): { set: Record<string, unknown>; corrections: Correction[] } {
  const j = { ...job };
  const corrections = list.map((c) => {
    const before = Object.fromEntries(TOUCHES[c.field].map((k) => [k.replace('.', '/'), at(j, k)]));
    const was = shown(j, c);
    change(j, c, prefs);
    return { ...c, before, was };
  });
  const roots = new Set(list.flatMap((c) => TOUCHES[c.field].map((k) => k.split('.')[0]!)));
  return { set: Object.fromEntries([...roots].map((k) => [k, j[k] ?? null])), corrections };
}

/** The listing was read again: what was read now, then your corrections. */
export function afterReading(job: any, fresh: Record<string, unknown>, list: Correction[], prefs: LocationPreferences) {
  const j = { ...job };
  for (const c of [...list].reverse()) for (const [k, v] of Object.entries(c.before)) put(j, k.replace('/', '.'), v);
  return applyCorrections({ ...j, ...fresh }, list, prefs);
}

/** Takes one correction back: first everything as it was read, then the corrections that stay. */
export function takeBack(job: any, list: Correction[], gone: { field: string; skill?: string }, prefs: LocationPreferences) {
  const j = { ...job };
  for (const c of [...list].reverse()) for (const [k, v] of Object.entries(c.before)) put(j, k.replace('/', '.'), v);
  const r = applyCorrections(j, list.filter((c) => !sameSpot(c, gone)), prefs);
  const back = Object.fromEntries([...new Set(list.flatMap((c) => TOUCHES[c.field].map((k) => k.split('.')[0]!)))].map((k) => [k, j[k] ?? null]));
  return { set: { ...back, ...r.set }, corrections: r.corrections };
}
