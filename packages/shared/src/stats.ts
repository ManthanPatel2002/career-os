/** Rates with their uncertainty. A handful of applications says little, so no percentage is given below MIN_SAMPLE. */
import { MIN_SAMPLE } from './constants';

export interface Rate {
  k: number;
  n: number;
  /** Percentages with one decimal; null when the sample is too small to say anything. */
  pct: number | null;
  /** 95% Wilson interval, in percent. */
  low: number | null;
  high: number | null;
}

const pc = (x: number) => Math.round(x * 1000) / 10;

export function rateOf(k: number, n: number, minSample = MIN_SAMPLE): Rate {
  if (n < minSample || n <= 0) return { k, n, pct: null, low: null, high: null };
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { k, n, pct: pc(p), low: pc(Math.max(0, mid - half)), high: pc(Math.min(1, mid + half)) };
}

/** Is `a` higher than `b` beyond what chance explains? Only when both samples are big enough and the ranges do not overlap. */
export const clearlyHigher = (a: Rate, b: Rate) => a.low != null && b.high != null && a.low > b.high;

/** One honest sentence about which group does better, or why nothing can be said yet. */
export function compareGroups(groups: Array<{ name: string; rate: Rate }>, what = 'responses'): string | null {
  if (groups.length < 2) return null;
  const known = groups.filter((g) => g.rate.pct != null).sort((a, b) => b.rate.pct! - a.rate.pct!);
  if (known.length < 2) return `Too few applications to compare: each group needs at least ${MIN_SAMPLE}.`;
  const [top, ...rest] = known;
  const beaten = rest.filter((g) => clearlyHigher(top.rate, g.rate));
  if (!beaten.length) return 'No clear difference: the ranges overlap, so chance can explain it.';
  return `${top.name} gets more ${what} than ${beaten.map((b) => b.name).join(', ')}, beyond what chance explains. This does not show why.`;
}
