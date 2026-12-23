/** Words for the kinds of AI work and for the state of a model, used on every page that shows them. */
export const WORK_LABELS: Record<string, { label: string; hint: string }> = {
  understand: { label: 'Understand your instruction', hint: 'Turns your sentence into search rules' },
  read: { label: 'Read listings and posts', hint: 'Fills in fields, each with its quote' },
  sort: { label: 'Sort unclear ones', hint: 'Is it an opening, is it the same one' },
  short: { label: 'Short texts', hint: 'Small public texts, such as a company summary' },
  explain: { label: 'Explain a match', hint: 'Gets years and skills, never your name or employer' },
  write: { label: 'Write for you', hint: 'Letters, messages, resume wording, the assistant' },
  report: { label: 'Research report', hint: 'Words the numbers that CareerOS counted' },
};
export const TEXT_CLASS: Record<string, string> = { public: 'Public texts', profile: 'Profile without your name', private: 'Your private texts' };
export const workLabel = (w?: string | null) => (w && WORK_LABELS[w]?.label) || 'From before';
/** 131072 -> "131k" */
export const tokens = (n?: number | null) => (n == null ? '?' : n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
export const dollars = (n?: number | null) => (n == null ? '?' : n === 0 ? '$0' : `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`);
export interface AiState {
  key: { set: boolean; masked: string | null; from: 'app' | 'env' | null; unreadable: boolean };
  test: { at: string; ok: boolean; detail: string } | null;
  public: { ready: boolean; code: string; text: string; at: string | null };
  private: { ready: boolean; code: string; text: string; at: string | null };
  quota: AiQuota;
  freeOnly: boolean;
  monthlyLimitUsd: number | null;
  spentUsd: number;
  allowPrivate: boolean;
  budget: Record<'research' | 'other' | 'reserve', number>;
  ownBudget: boolean;
  paused: { at: string; model: string; costUsd: number } | null;
  aiOff: boolean;
  localOnly: boolean;
  oldServices: Array<{ id: string; label: string }>;
}
export interface AiQuota {
  used: number;
  limit: number;
  left: number;
  resetsAt: string;
  from: 'openrouter' | 'own count';
  refusedUntil: string | null;
  budgets: Record<'research' | 'other' | 'reserve', { max: number; used: number; left: number }>;
}
/** Everything that changes when a setting of AI changes. */
export const AI_KEYS = [['ai'], ['ai-models'], ['ai-tasks'], ['ai-use'], ['ai-health'], ['settings'], ['safety'], ['accounts'], ['agents'], ['sharing']];
