import { ago } from './constants';

/** The four lanes of the daily scan. The dot always stands beside the name, never alone. */
export const LANE: Record<string, { label: string; dot: string; chip: 'green' | 'blue' | 'amber' | 'default' }> = {
  local: { label: 'Local', dot: 'bg-brand', chip: 'green' },
  remote: { label: 'Remote', dot: 'bg-remote', chip: 'blue' },
  freelance: { label: 'Freelance', dot: 'bg-freelance', chip: 'amber' },
  other: { label: 'Elsewhere', dot: 'bg-muted', chip: 'default' },
};

export const short = (s: string | null | undefined, n: number) => (s && s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : (s ?? ''));

/** When a listing went up, or when it was found if the post gives no date. */
export const age = (j: { postedAt?: string | null; firstSeenAt?: string | null }) => (j.postedAt ? ago(j.postedAt) : `found ${ago(j.firstSeenAt)}`);

/** Where "Apply" leads: a lead gets an answer to the post, a job the application steps. */
export const applyHref = (j: { _id: string; kind?: string; lane?: string }) => (j.lane === 'freelance' || ['freelance', 'hiring_post'].includes(j.kind ?? '') ? `/jobs/freelance?open=${j._id}` : `/apply?jobId=${j._id}`);
