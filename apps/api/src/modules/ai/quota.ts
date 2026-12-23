import { nextUtcDay, utcDay } from '@careeros/ai';
import type { DbService } from '../../database/database.module';

export type Budget = 'research' | 'other' | 'reserve';
/** Without bought credits, OpenRouter allows 50 free requests a day and 20 a minute for the whole account. */
export const DAILY_FREE = 50;
/** Two less than allowed, because the account may be used elsewhere at the same moment. */
export const PER_MINUTE = 18;

export interface Quota {
  used: number;
  limit: number;
  left: number;
  resetsAt: Date;
  /** OpenRouter's own number of today, or only the count of CareerOS. */
  from: 'openrouter' | 'own count';
  at: Date | null;
  /** Set while OpenRouter itself refuses. */
  refusedUntil: Date | null;
  budgets: Record<Budget, { max: number; used: number; left: number }>;
}

/** The parts of the day's quota. Your own numbers count; without them 60% research, 30% other help, 10% kept back. */
export function budgetsFor(limit: number, own?: Partial<Record<Budget, number | null>> | null): Record<Budget, number> {
  const reserve = Math.min(own?.reserve ?? Math.round(limit * 0.1), limit);
  const research = Math.min(own?.research ?? Math.round(limit * 0.6), limit - reserve);
  return { research, other: Math.min(own?.other ?? Math.round(limit * 0.3), limit - reserve), reserve };
}

/** The free requests of the present UTC day. OpenRouter's number is used where it said one, plus what was sent since. */
export async function quotaOf(db: DbService, userId: string, s: any, now = new Date()): Promise<Quota> {
  const day = utcDay(now);
  const rows: any[] = await db.aiUsage.find({ userId, free: true, createdAt: { $gte: day } }).select('budget createdAt').lean();
  const said = s?.quota?.at && new Date(s.quota.at) >= day ? s.quota : null;
  const limit = Math.max(1, s?.quota?.limit ?? DAILY_FREE);
  const used = Math.max(rows.length, said ? (said.used ?? 0) + rows.filter((r) => +new Date(r.createdAt) > +new Date(said.at)).length : 0);
  const refusedUntil = s?.quota?.until && new Date(s.quota.until) > now ? new Date(s.quota.until) : null;
  const left = refusedUntil ? 0 : Math.max(0, limit - used);
  const max = budgetsFor(limit, s?.budget);
  const count = (b: Budget) => rows.filter((r) => (r.budget ?? 'other') === b).length;
  const part = (b: Budget) => {
    const n = count(b);
    // The part that is kept back is not touched by the other two. A test you start yourself may use all that is left.
    return { max: max[b], used: n, left: b === 'reserve' ? left : Math.max(0, Math.min(max[b] - n, left - Math.max(0, max.reserve - count('reserve')))) };
  };
  return { used, limit, left, resetsAt: refusedUntil ?? nextUtcDay(now), from: said ? 'openrouter' : 'own count', at: said ? new Date(said.at) : null, refusedUntil, budgets: { research: part('research'), other: part('other'), reserve: part('reserve') } };
}

/** What paid models cost this month, in dollars. */
export async function spentThisMonth(db: DbService, userId: unknown, now = new Date()): Promise<number> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows: any[] = await db.aiUsage.find({ userId, costUsd: { $gt: 0 }, createdAt: { $gte: from } }).select('costUsd').lean();
  return rows.reduce((n, r) => n + r.costUsd, 0);
}
