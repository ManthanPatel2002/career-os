import type { z } from 'zod';
import { createProvider, type FetchLike } from './providers';
import { promptId } from './prompt-registry';
import { LlmError, NoProviderError, type LlmProvider, type LlmRequest, type LlmResponse, type ProviderConfig } from './types';

export interface RouterSettings {
  defaultProviderId?: string | null;
  fallbackProviderIds?: string[];
  taskRouting?: Record<string, string>;
}

export interface UsageRecord {
  task: string;
  providerId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  ok: boolean;
  error?: string;
  /** The CareerOS prompt behind this call and its version, such as `chat@2`. */
  prompt?: string | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Routes a request to the right provider: task route → default → fallbacks.
 * Hosted providers are skipped for personal data unless the user opted in for that provider.
 */
export class LlmRouter {
  private readonly providers: Map<string, LlmProvider>;
  constructor(
    configs: ProviderConfig[],
    private readonly settings: RouterSettings,
    private readonly onUsage?: (u: UsageRecord) => void | Promise<void>,
    fetchFn?: FetchLike,
    private readonly maxRetries = 2,
  ) {
    this.providers = new Map(configs.filter((c) => c.enabled).map((c) => [c.id, createProvider(c, fetchFn)]));
  }

  get available(): boolean {
    return this.providers.size > 0;
  }

  candidates(req: Pick<LlmRequest, 'task' | 'containsPersonalData'>): LlmProvider[] {
    const order = [
      this.settings.taskRouting?.[req.task],
      this.settings.defaultProviderId,
      ...(this.settings.fallbackProviderIds ?? []),
      ...this.providers.keys(),
    ].filter((x): x is string => !!x);
    const seen = new Set<string>();
    const out: LlmProvider[] = [];
    for (const id of order) {
      if (seen.has(id)) continue;
      seen.add(id);
      const p = this.providers.get(id);
      if (!p) continue;
      if (req.containsPersonalData && !p.isLocal && !p.config.allowPersonalData) continue;
      out.push(p);
    }
    return out;
  }

  async chat(req: LlmRequest): Promise<LlmResponse> {
    const list = this.candidates(req);
    if (!list.length) throw new NoProviderError(
      req.containsPersonalData && this.providers.size
        ? 'No provider is allowed to receive your personal data. Use a local Ollama model or enable consent for a hosted provider in Settings → AI.'
        : undefined,
    );
    let lastErr: unknown;
    const signal = req.deadlineMs ? AbortSignal.timeout(req.deadlineMs) : undefined;
    const prompt = promptId(req.prompt ?? req.task);
    for (const p of list) {
      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        try {
          const res = await p.chat(req, signal);
          await this.onUsage?.({ task: req.task, providerId: p.config.id, model: res.model, ...res.usage, latencyMs: res.latencyMs, ok: true, prompt });
          return res;
        } catch (e) {
          lastErr = e;
          const retryable = e instanceof LlmError ? e.retryable : true;
          await this.onUsage?.({ task: req.task, providerId: p.config.id, model: p.config.model, inputTokens: 0, outputTokens: 0, costUsd: 0, latencyMs: 0, ok: false, error: String((e as Error).message).slice(0, 300), prompt });
          if (signal?.aborted) throw e;
          if (!retryable) break;
          if (attempt < this.maxRetries) await sleep(400 * 2 ** attempt + Math.random() * 200);
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  /** Ask for JSON, validate with zod, and retry once with the validation error as feedback. */
  async structured<T extends z.ZodTypeAny>(req: LlmRequest, schema: T): Promise<{ data: z.infer<T>; response: LlmResponse }> {
    let messages = [...req.messages];
    let lastError = '';
    for (let i = 0; i < 2; i++) {
      const response = await this.chat({ ...req, messages, json: true });
      const parsed = parseJsonLoose(response.text);
      const result = schema.safeParse(parsed);
      if (result.success) return { data: result.data, response };
      lastError = result.error.issues.slice(0, 5).map((iss) => `${iss.path.join('.')}: ${iss.message}`).join('; ');
      messages = [
        ...req.messages,
        { role: 'assistant', content: response.text.slice(0, 4000) },
        { role: 'user', content: `Your JSON did not match the required schema (${lastError}). Reply with corrected JSON only.` },
      ];
    }
    throw new LlmError(`Model output failed validation: ${lastError}`, false);
  }

  async embed(texts: string[]): Promise<{ vectors: number[][]; providerId: string; model: string } | null> {
    for (const p of this.candidates({ task: 'embedding', containsPersonalData: true })) {
      if (!p.embed || !p.config.embeddingModel) continue;
      try {
        return { vectors: await p.embed(texts), providerId: p.config.id, model: p.config.embeddingModel };
      } catch {
        continue;
      }
    }
    return null;
  }

  provider(id: string): LlmProvider | undefined {
    return this.providers.get(id);
  }
}

export function parseJsonLoose(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const start = t.search(/[[{]/);
    if (start < 0) return null;
    const open = t[start];
    const close = open === '{' ? '}' : ']';
    const end = t.lastIndexOf(close);
    if (end <= start) return null;
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}
