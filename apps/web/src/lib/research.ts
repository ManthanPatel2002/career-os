import type { ResearchPlan } from './constants';

export type RunStatus = 'running' | 'completed' | 'partial' | 'failed' | 'cancelled' | 'interrupted';
export interface PlanLine { key: string; label: string; value: string }
export interface Counts {
  sources: { all: number; done: number; failed: number; skipped: number };
  read: number; created: number; changed: number; duplicates: number; older: number; results: number; fits: number; check: number; other: number; isNew: number; updated: number;
  remote: number; freelance: number; posts: number; recruiters: number; withContact: number; warn: number; unscored: number; undated: number;
}
export interface RunSource { key: string; label: string; state: 'open' | 'running' | 'done' | 'failed' | 'skipped'; found?: number; created?: number; duplicates?: number; older?: number; error?: string; note?: string; ms?: number; reachedBack?: string }
export interface Run {
  id: string; sentence: string; plan: ResearchPlan; lines: PlanLine[]; mode: string; from?: string; to?: string; input?: { sources?: string[]; edits?: object };
  status: RunStatus; startedAt: string; finishedAt?: string; error?: string; savedSearchId: string | null; trigger: string;
  steps: Array<{ key: string; state: string; note?: string }>; sources: RunSource[]; found: number; groups: { fits: number; check: number; other: number };
  counts?: Counts; ai: { requests: number; saved: number; models: string[]; inputTokens: number; outputTokens: number; note?: string; waiting?: { left: number; at: string | null; why: string } | null };
  report?: { made: string; lines: string[]; limits: string[]; next: string[]; words?: string | null };
  links: Array<{ key: string; label: string; url: string }>; webLinks: Array<{ url: string; host: string; why: string }>;
}
export interface RunRow { id: string; sentence: string; lines: PlanLine[]; status: RunStatus; mode: string; trigger: string; startedAt: string; finishedAt: string | null; counts: Counts | null; sources: { all: number; done: number; failed: number } }
export interface SavedResearch { id: string; name: string; sentence: string; lines: PlanLine[]; mode: string; scheduled: boolean; lastRunId: string | null; lastRunAt: string | null; lastStatus: RunStatus | null; lastNew: number | null }

export const RUN_STATUS: Record<RunStatus, { label: string; tone: 'blue' | 'green' | 'amber' | 'red' | 'default' }> = {
  running: { label: 'Running', tone: 'blue' }, completed: { label: 'Finished', tone: 'green' }, partial: { label: 'Partly finished', tone: 'amber' },
  failed: { label: 'Failed', tone: 'red' }, cancelled: { label: 'Cancelled', tone: 'default' }, interrupted: { label: 'Interrupted', tone: 'amber' },
};
export const STEP_LABELS: Record<string, string> = {
  profile: 'Read your profile', plan: 'Understand the sentence', words: 'Choose search words', sources: 'Ask job sources', posts: 'Ask places with hiring posts', web: 'Search the web',
  read: 'Read posts and details', duplicates: 'Find duplicates', match: 'Compare with your profile', risk: 'Look for warning signs', order: 'Put in order', report: 'Write the report',
};
export const EXAMPLES = ['Remote customer support jobs from the last 3 days', 'Nurse jobs in Kerala with 2 years experience', 'Freelance projects for a graphic designer', 'Hiring posts by founders that fit my skills'];
/** All a page shows about one research. */
export const RESEARCH_KEYS = [['research'], ['ai']];
export const modeText = (r: { mode: string }) => ({ all: 'Everything', new: 'Only new', day: 'Last 24 hours', week: 'Last 7 days', dates: 'Own dates' })[r.mode] ?? r.mode;
