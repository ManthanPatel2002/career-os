/**
 * Which model does which work. The order below is a start; a model is only used after it passed a small test, and your own
 * order in the settings comes first. The checks here run on the server for every request, not only in the page.
 */
import type { AiWork, AnswerMode, ModelInfo, TextClass } from './types';

interface WorkDef {
  kind: ModelInfo['kind'];
  data: TextClass;
  order: string[];
  /** What does the work when no model can. */
  without: string;
}

const ULTRA = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const SUPER = 'nvidia/nemotron-3.5-super-vl:free';
const LIGHTNING = 'nvidia/nemotron-3.5-lightning:free';
const INTELLECT = 'prime-intellect/intellect-4:free';
const GLM = 'z-ai/glm-5.3:free';
const PARTICLE = 'particle-ai/particle-1:free';
/** Picks any free model at random: only the last way out for public text. */
export const ANY_FREE = 'openrouter/free';

export const WORKS: Record<AiWork, WorkDef> = {
  understand: { kind: 'chat', data: 'public', order: [ULTRA, INTELLECT, GLM, SUPER, ANY_FREE], without: 'Rules read your instruction' },
  read: { kind: 'chat', data: 'public', order: [SUPER, INTELLECT, PARTICLE, GLM], without: 'Rules read the text; the rest waits' },
  sort: { kind: 'decision', data: 'public', order: ['perplexity/pplx-decider-v1.3:free', 'perplexity/pplx-decider-flash-v1.3:free'], without: 'Rules sort, or you decide' },
  short: { kind: 'chat', data: 'public', order: [LIGHTNING, 'liquid/lfm-3-1.7b:free', 'recursive/flint-v1.1:free', 'google/gemma-4-31b-it:free', ANY_FREE], without: 'The text stays as it is' },
  explain: { kind: 'chat', data: 'profile', order: [GLM], without: 'Rules explain the match' },
  write: { kind: 'chat', data: 'private', order: [GLM], without: 'Templates and rules write the text' },
  report: { kind: 'chat', data: 'public', order: [ULTRA, INTELLECT, SUPER, ANY_FREE], without: 'The report is written by rules' },
};

const TASK_WORK: Record<string, AiWork> = {
  research_plan: 'understand', job_extraction: 'read', hiring_post_extraction: 'read', research_read: 'read', research_sort: 'sort', company_brief: 'short', match_explanation: 'explain', research_report: 'report', research_explain: 'explain',
};
/** Everything that is not named works with your own texts. */
export const workOf = (task: string, data?: TextClass): AiWork => TASK_WORK[task] ?? (data === 'public' ? 'short' : 'write');

/** How a model can answer in a fixed form. */
export function modeOf(m: ModelInfo): AnswerMode {
  if (m.params.includes('structured_outputs')) return 'schema';
  if (m.params.includes('response_format')) return 'object';
  return m.params.includes('tools') ? 'tool' : 'text';
}

/** The result of the small test, and what happened in real use since. */
export interface ModelCheck {
  model: string;
  at: Date;
  ok: boolean;
  mode?: AnswerMode;
  ms?: number;
  /** Why it failed (LlmErrorKind), with a sentence. */
  kind?: string | null;
  detail?: string | null;
  lastOkAt?: Date | null;
  lastErrorAt?: Date | null;
  lastError?: string | null;
}
export interface ModelChoice {
  freeOnly: boolean;
  off: string[];
  order: Partial<Record<AiWork, string[]>>;
}
export interface Ranked {
  id: string;
  model: ModelInfo | null;
  state: 'ready' | 'untested' | 'failed' | 'unfit';
  /** For a person: why it is not used. */
  why: string | null;
  mode: AnswerMode;
}

/** A failed test counts for so long. A busy service may answer ten minutes later; a wrong form does not change that fast. */
const PASSING: Record<string, number> = { busy: 600_000, rate_minute: 600_000, timeout: 3600_000, empty: 3600_000, cut: 3600_000 };
export const testIsOver = (c: ModelCheck, now: Date): boolean => !c.ok && +now - +new Date(c.at) > (PASSING[c.kind ?? ''] ?? 7 * 86400_000);

/** Why this model may not do this work, or null. Tests are not looked at here. */
export function unfit(m: ModelInfo | null, work: AiWork, data: TextClass, choice: ModelChoice, now = new Date()): string | null {
  if (!m) return 'Not in the list of OpenRouter any more';
  if (choice.off.includes(m.id)) return 'You switched it off';
  if (m.endsAt && m.endsAt <= now) return 'It has ended';
  if (m.kind !== WORKS[work].kind) return m.kind === 'decision' ? 'It answers typed questions only' : 'It is not a decision model';
  // The first and the third lock: with "free models only" no other model gets into any list.
  if (choice.freeOnly && !m.free) return 'It costs money';
  if (!m.free && (m.prices.input === null || m.prices.output === null)) return 'Its price is not known';
  if (data !== 'public' && !m.keepsNothing) return 'No service that keeps nothing offers it';
  if (data !== 'public' && m.id === ANY_FREE) return 'It picks any model, so nobody knows where the text goes';
  if (m.kind === 'chat' && m.input.length && !m.input.includes('text')) return 'It reads no text';
  if (m.context < 8000) return 'It reads too little text at once';
  return null;
}

/** The models for a piece of work, in the order in which they are asked. Paid ones only where you put them there yourself. */
export function rankModels(work: AiWork, data: TextClass, models: ModelInfo[], checks: ModelCheck[], choice: ModelChoice, now = new Date()): Ranked[] {
  const by = new Map(models.map((m) => [m.id, m]));
  const tested = new Map(checks.map((c) => [c.model, c]));
  const own = choice.order[work];
  const start = own?.length ? own : WORKS[work].order;
  // Others that passed the test stand in when none of the chosen ones is left.
  const others = models.filter((m) => m.free && !m.alias && !start.includes(m.id) && tested.get(m.id)?.ok && !unfit(m, work, data, choice, now)).sort((a, b) => b.context - a.context).map((m) => m.id);
  return [...new Set([...start, ...others])].map((id): Ranked => {
    const model = by.get(id) ?? null;
    const why = unfit(model, work, data, choice, now);
    const mode = model ? modeOf(model) : 'text';
    if (why || !model) return { id, model, state: 'unfit', why, mode };
    const c = tested.get(id);
    if (!c || testIsOver(c, now)) return { id, model, state: 'untested', why: 'Not tested yet', mode };
    return { id, model, state: c.ok ? 'ready' : 'failed', why: c.ok ? null : (c.detail ?? 'It did not pass the test'), mode: c.mode ?? mode };
  });
}

/** Models with an end date in the next days, for a notice in time. */
export const endingSoon = (models: ModelInfo[], days = 14, now = new Date()): ModelInfo[] => models.filter((m) => m.endsAt && m.endsAt > now && +m.endsAt - +now <= days * 86400_000);
