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

/** One question costs at most this many requests, with every model, every service and every wrong form counted together. */
export const MAX_TRIES = 2;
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

  async chat(req: LlmRequest, tries = { left: MAX_TRIES }): Promise<LlmResponse> {
    const list = this.candidates(req);
    if (!list.length) throw new NoProviderError(
      req.containsPersonalData && this.providers.size
        ? 'No provider is allowed to receive your personal data. Use a local Ollama model or enable consent for a hosted provider in Settings → AI.'
        : undefined,
    );
    let lastErr: unknown;
    const signal = req.deadlineMs ? AbortSignal.timeout(req.deadlineMs) : undefined;
    const prompt = promptId(req.prompt ?? req.task);
    // The second request goes to the next model where there is one. "Too many requests" is not answered with another request to the same one.
    for (let i = 0; tries.left > 0; i++) {
      const p = list[Math.min(i, list.length - 1)]!;
      tries.left--;
      try {
        const res = await p.chat(req, signal);
        await this.onUsage?.({ task: req.task, providerId: p.config.id, model: res.model, ...res.usage, latencyMs: res.latencyMs, ok: true, prompt });
        return res;
      } catch (e) {
        lastErr = e;
        await this.onUsage?.({ task: req.task, providerId: p.config.id, model: p.config.model, inputTokens: 0, outputTokens: 0, costUsd: 0, latencyMs: 0, ok: false, error: String((e as Error).message).slice(0, 300), prompt });
        if (signal?.aborted) throw e;
        const again = i + 1 < list.length || !(e instanceof LlmError) || (e.retryable && e.status !== 429);
        if (!again || !tries.left) break;
        if (i + 1 >= list.length) await sleep(400 + Math.random() * 200);
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  /** Ask for JSON and check it. An answer in the wrong form is asked for once more, with what was wrong, if a try is left. */
  async structured<T extends z.ZodTypeAny>(req: LlmRequest, schema: T): Promise<{ data: z.infer<T>; response: LlmResponse }> {
    const tries = { left: MAX_TRIES };
    let messages = [...req.messages];
    let lastError = '';
    while (tries.left > 0) {
      const response = await this.chat({ ...req, messages, json: true }, tries);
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
