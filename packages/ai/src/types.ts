export type LlmRole = 'system' | 'user' | 'assistant';
export interface LlmMessage {
  role: LlmRole;
  content: string;
}

/**
 * Where a text may go. public: listings and posts, without contact details. profile: skills and years, without name or
 * employer. private: resume lines, letters, messages. The last two go only to services that keep nothing.
 */
export type TextClass = 'public' | 'profile' | 'private';

/** The kinds of work a model is chosen for. */
export const AI_WORK = {
  understand: 'Understand your instruction',
  read: 'Read listings and posts',
  sort: 'Sort unclear posts and doubtful duplicates',
  short: 'Short texts',
  explain: 'Explain a match in words',
  write: 'Messages, letters and resume wording',
  report: 'Text of the research report',
} as const;
export type AiWork = keyof typeof AI_WORK;

export interface LlmRequest {
  task: string;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
  /** The form of the answer as JSON Schema. Set by `structured`. */
  schema?: Record<string, unknown>;
  /** True when the prompt contains personal data: the text is then "private" unless `data` says something else. */
  containsPersonalData: boolean;
  data?: TextClass;
  /** Set where the task name alone does not say it. */
  work?: AiWork;
  /** The prompt used, when a task has more than one. Defaults to the task name. */
  prompt?: string;
  /** Give up on the whole request after this long, whatever the usual time limit is. */
  deadlineMs?: number;
  /** How many openings are in this request. */
  items?: number;
  signal?: AbortSignal;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface LlmResponse {
  text: string;
  providerId: string;
  model: string;
  usage: LlmUsage;
  latencyMs: number;
}

export type LlmErrorKind =
  | 'no_key' | 'key' | 'credits' | 'rate_minute' | 'quota_day' | 'busy' | 'timeout' | 'cancelled' | 'refused' | 'bad_request' | 'gone' | 'empty' | 'cut' | 'format' | 'privacy' | 'cost';

/** What a person reads. The raw text of the service is kept for the log only. */
export const LLM_ERROR_TEXT: Record<LlmErrorKind, string> = {
  no_key: 'There is no OpenRouter key yet.',
  key: 'OpenRouter did not accept the key.',
  credits: 'OpenRouter asks for credits. CareerOS buys nothing.',
  rate_minute: 'Too many requests in one minute.',
  quota_day: 'The free requests of today are used up.',
  busy: 'The service behind the model is overloaded or not available. It is tried again later.',
  timeout: 'The model took too long.',
  cancelled: 'The request was stopped.',
  refused: 'The model refused to answer.',
  bad_request: 'The model did not accept the request.',
  gone: 'No service offers this model at the moment.',
  empty: 'The model gave an empty answer.',
  cut: 'The answer was cut off.',
  format: 'The answer did not have the right form.',
  privacy: 'No service that keeps nothing offers this model now.',
  cost: 'OpenRouter reported a cost. AI is stopped.',
};

/** Another model may do better with the same request. For the others it makes no sense to ask again. */
const NEXT_MODEL: LlmErrorKind[] = ['busy', 'timeout', 'refused', 'bad_request', 'gone', 'empty', 'cut', 'format', 'privacy', 'rate_minute'];

export class LlmError extends Error {
  /** When it may be tried again, if the service said so or the reason tells it. */
  readonly retryAt: Date | null;
  readonly status?: number;
  constructor(
    message: string,
    readonly kind: LlmErrorKind = 'busy',
    more: { status?: number; retryAt?: Date | null } = {},
  ) {
    super(message);
    this.name = 'LlmError';
    this.status = more.status;
    this.retryAt = more.retryAt ?? null;
  }
  get tryNextModel(): boolean {
    return NEXT_MODEL.includes(this.kind);
  }
}

/** No model may or can do this work now. The message says why, in words for the user. */
export class NoProviderError extends Error {
  constructor(
    message = 'No AI model is ready for this. Look at AI models.',
    readonly retryAt: Date | null = null,
  ) {
    super(message);
    this.name = 'NoProviderError';
  }
}

/** Fits every request to a free or paid model. */
export type AnswerMode = 'schema' | 'object' | 'tool' | 'text';

/** One model as the public list describes it. */
export interface ModelInfo {
  id: string;
  name: string;
  kind: 'chat' | 'decision';
  free: boolean;
  /** USD per million tokens, and per request or picture. Null: a price that cannot be read, so it does not count as free. */
  prices: { input: number | null; output: number | null; request: number | null; image: number | null };
  context: number;
  maxOutput: number | null;
  input: string[];
  params: string[];
  reasoning: { mandatory: boolean; efforts: string[] } | null;
  /** Points at the newest model of a family, so it can change without notice. */
  alias: boolean;
  endsAt: Date | null;
  keepsNothing: boolean;
}
