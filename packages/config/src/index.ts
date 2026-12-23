/**
 * @careeros/config: product defaults that every app and package shares.
 * Values here are defaults only; users change them in Settings and the API stores the result.
 */

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/** Daily discovery schedule (local time in DEFAULT_TIMEZONE). */
export const SCHEDULE_DEFAULTS = {
  fullScanAt: '08:00',
  incrementalFrom: '08:00',
  incrementalUntil: '21:00',
  incrementalEveryMinutes: 60,
  dailyReportAt: '21:00',
  /** What to do with runs missed while the machine was off. */
  missedRunPolicy: 'run_once_on_start' as 'run_once_on_start' | 'skip',
} as const;

/** Circuit breaker for a failing source: open after N consecutive failures, retry after the cool-down. */
export const CIRCUIT_BREAKER_DEFAULTS = { failureThreshold: 3, coolDownMinutes: 120, longestMinutes: 24 * 60 } as const;
/** How long a failing source rests: two hours at first, then twice as long with each further failure, a day at most. */
export const restMinutes = (failures: number) => Math.min(CIRCUIT_BREAKER_DEFAULTS.coolDownMinutes * 2 ** Math.max(0, failures - CIRCUIT_BREAKER_DEFAULTS.failureThreshold), CIRCUIT_BREAKER_DEFAULTS.longestMinutes);

/** Minimum minutes between two calls to the same source when the source does not publish a limit. */
export const DEFAULT_MIN_INTERVAL_MINUTES = 60;

/**
 * Recommendation bands from the deterministic match score.
 * The score is never adjusted by an LLM; the band is a pure function of the score.
 */
export const RECOMMENDATION_BANDS = [
  { key: 'excellent', label: 'Excellent', min: 80 },
  { key: 'strong', label: 'Strong', min: 65 },
  { key: 'possible', label: 'Possible', min: 50 },
  { key: 'low', label: 'Low', min: 35 },
  { key: 'not_recommended', label: 'Not recommended', min: 0 },
] as const;
export type RecommendationKey = (typeof RECOMMENDATION_BANDS)[number]['key'];

export function recommendationFor(score: number | null | undefined): { key: RecommendationKey; label: string } | null {
  if (score === null || score === undefined || Number.isNaN(score)) return null;
  const b = RECOMMENDATION_BANDS.find((x) => score >= x.min) ?? RECOMMENDATION_BANDS[RECOMMENDATION_BANDS.length - 1];
  return { key: b.key, label: b.label };
}

/** Permission tiers used by the approval service and MCP tools. */
export const PERMISSION_TIERS = {
  read: 'Read: look up data. Runs without approval.',
  prepare: 'Prepare: creates drafts or local records. Runs without approval; nothing leaves CareerOS.',
  external: 'External action: sends, submits, publishes or changes something outside CareerOS. Needs your approval every time.',
} as const;
export type PermissionTierKey = keyof typeof PERMISSION_TIERS;

/** How long an approval token for one external action stays valid. */
export const APPROVAL_TTL_MINUTES = 15;
/** How long a request waits for your decision. After that it has to be prepared again. */
export const APPROVAL_WAIT_HOURS = 24;
