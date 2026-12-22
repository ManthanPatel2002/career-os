/** What happened to an application, read from its history. The current status alone hides it: a rejection after an interview was still an interview. */
import { APPLICATION_STATUSES } from './constants';

const at = (s: string) => (APPLICATION_STATUSES as readonly string[]).indexOf(s);
const RESPONSES = ['assessment', 'interview', 'offer', 'rejected'];

export interface OutcomeInput {
  status: string;
  appliedAt?: Date | string | null;
  activity?: Array<{ type?: string; to?: string | null; at?: Date | string | null }>;
  outcome?: { result?: string | null; stage?: string | null } | null;
}

export interface ApplicationOutcome {
  responded: boolean;
  interviewed: boolean;
  offer: boolean;
  rejected: boolean;
  /** No answer yet and not withdrawn. */
  waiting: boolean;
  daysToResponse: number | null;
}

export function outcomeOf(a: OutcomeInput): ApplicationOutcome {
  let reached = new Map<string, Date | null>();
  for (const x of a.activity ?? []) {
    if (x.type !== 'status' || !x.to) continue;
    // Moving back to "applied" or earlier corrects a mistake, so what came before does not count.
    if (at(x.to) <= at('applied')) reached = new Map();
    else if (!reached.has(x.to)) reached.set(x.to, x.at ? new Date(x.at) : null);
  }
  for (const s of [a.status, a.outcome?.result, a.outcome?.stage]) if (s && at(s) > at('applied') && !reached.has(s)) reached.set(s, null);
  const responded = RESPONSES.some((s) => reached.has(s));
  const first = RESPONSES.map((s) => reached.get(s)).filter((d): d is Date => !!d).sort((x, y) => +x - +y)[0];
  const days = first && a.appliedAt ? Math.floor((+first - +new Date(a.appliedAt)) / 86400_000) : null;
  return {
    responded,
    interviewed: reached.has('interview') || reached.has('offer'),
    offer: reached.has('offer'),
    rejected: reached.has('rejected'),
    waiting: !responded && !['withdrawn', 'archived'].includes(a.status),
    daysToResponse: days != null && days >= 0 ? days : null,
  };
}

export const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
