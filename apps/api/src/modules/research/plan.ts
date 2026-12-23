import { createHash } from 'node:crypto';
import { AUTHOR_TYPES, PLAN_KINDS, RESEARCH_MODES, tierSearchLocations, type LocationPreferences, type ResearchMode, type ResearchPlan } from '@careeros/shared';
import { z } from 'zod';

const word = z.string().trim().min(1).max(80);
/** What you may set by hand on the page. It replaces what was read from the sentence. */
export const planEdits = z.object({
  titles: z.array(word).max(8), skills: z.array(word).max(15), places: z.array(word).max(8), work: z.enum(['remote', 'hybrid', 'onsite']).nullable(), abroad: z.boolean(), kinds: z.array(z.enum(PLAN_KINDS)).max(4), partTime: z.boolean(),
  origin: z.enum(['post', 'listing']).nullable(), authors: z.array(z.enum(AUTHOR_TYPES)).max(7), years: z.object({ min: z.number().int().min(0).max(50).nullable(), max: z.number().int().min(0).max(50).nullable() }).nullable(),
  companies: z.array(word).max(8), without: z.array(word).max(15), minScore: z.number().int().min(0).max(100).nullable(),
}).partial().strict();
export type PlanEdits = z.infer<typeof planEdits>;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const researchInput = z.object({
  sentence: z.string().trim().max(1000).default(''),
  mode: z.enum(RESEARCH_MODES).default('all'),
  from: day.optional(),
  to: day.optional(),
  sources: z.array(z.string().max(80)).max(80).optional(),
  edits: planEdits.optional(),
  savedSearchId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
}).strict().refine((v) => v.mode !== 'dates' || v.from || v.to, { message: 'Choose at least one date', path: ['from'] }).refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'The first date must be before the second', path: ['to'] });
export type ResearchInput = z.infer<typeof researchInput>;

/** The same question has the same key, so "only new" knows what it showed before. Time and order do not belong to the question. */
export function searchKey(p: ResearchPlan): string {
  const low = (xs: string[]) => xs.map((x) => x.toLowerCase()).sort();
  return createHash('sha256').update(JSON.stringify([low(p.titles), low(p.skills), low(p.places), p.work, p.abroad, [...p.kinds].sort(), p.partTime, p.origin, [...p.authors].sort(), low(p.companies), low(p.without)])).digest('hex').slice(0, 24);
}

/** From when, until when. The words in the sentence and the choice on the page are both kept: the narrower one counts. */
export function window(mode: ResearchMode, p: ResearchPlan, dates: { from?: Date | null; to?: Date | null }, now = new Date()): { from: Date | null; to: Date | null } {
  const back = (h: number) => new Date(now.getTime() - h * 3_600_000);
  const from = [mode === 'day' ? back(24) : mode === 'week' ? back(168) : mode === 'dates' ? dates.from ?? null : null, p.hours ? back(p.hours) : null].filter((d): d is Date => !!d);
  return { from: from.length ? new Date(Math.max(...from.map(Number))) : null, to: mode === 'dates' ? dates.to ?? null : null };
}

/** The places a source is asked for: yours from the sentence, or the ones of your profile. */
export function placesToAsk(p: ResearchPlan, prefs: LocationPreferences, tiers: number[]): string[] {
  if (p.places.length) return p.places;
  if (p.abroad) return [];
  const by = tierSearchLocations(prefs);
  return [...new Set(tiers.flatMap((t) => by[t] ?? []))];
}
