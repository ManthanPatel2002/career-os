export type LlmRole = 'system' | 'user' | 'assistant';
export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export type ProviderKind = 'ollama' | 'openai_compatible' | 'anthropic';

export interface ProviderConfig {
  id: string;
  kind: ProviderKind;
  label: string;
  baseUrl?: string | null;
  apiKey?: string | null;
  model: string;
  embeddingModel?: string | null;
  enabled: boolean;
  allowPersonalData: boolean;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  inputCostPerMTok: number;
  outputCostPerMTok: number;
}

export interface LlmRequest {
  task: string;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
  /** True when the prompt contains the user's personal/profile data. Hosted providers need consent. */
  containsPersonalData: boolean;
  /** The prompt used, when a task has more than one. Defaults to the task name. */
  prompt?: string;
  /** Give up on the whole request after this long, whatever the provider's own timeout is. */
  deadlineMs?: number;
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

export interface LlmProvider {
  readonly config: ProviderConfig;
  readonly isLocal: boolean;
  chat(req: LlmRequest, signal?: AbortSignal): Promise<LlmResponse>;
  embed?(texts: string[]): Promise<number[][]>;
  health(): Promise<{ ok: boolean; detail: string; models?: string[] }>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

export class NoProviderError extends Error {
  constructor(message = 'No AI provider is configured or allowed for this task. Configure one in Settings → AI.') {
    super(message);
    this.name = 'NoProviderError';
  }
}
