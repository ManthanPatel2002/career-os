import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse, type ProviderConfig } from './types';

export type FetchLike = typeof fetch;

async function httpJson(
  fetchFn: FetchLike,
  url: string,
  init: RequestInit & { timeoutMs: number; signal?: AbortSignal },
): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), init.timeoutMs);
  const onAbort = () => ctrl.abort(init.signal?.reason);
  init.signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetchFn(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500;
      throw new LlmError(`HTTP ${res.status}: ${text.slice(0, 300)}`, retryable, res.status);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new LlmError(`Invalid JSON from provider: ${text.slice(0, 200)}`, false);
    }
  } catch (e) {
    if (e instanceof LlmError) throw e;
    const msg = (e as Error)?.message ?? String(e);
    throw new LlmError(`Request failed: ${msg}`, true);
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', onAbort);
  }
}

function cost(cfg: ProviderConfig, inTok: number, outTok: number): number {
  return (inTok * cfg.inputCostPerMTok + outTok * cfg.outputCostPerMTok) / 1_000_000;
}

const isLocalUrl = (u?: string | null) => !!u && /^(https?:\/\/)?(localhost|127\.|0\.0\.0\.0|\[::1\]|host\.docker\.internal|ollama)(:|\/|$)/i.test(u);

export class OllamaProvider implements LlmProvider {
  readonly isLocal: boolean;
  constructor(
    readonly config: ProviderConfig,
    private readonly fetchFn: FetchLike = fetch,
  ) {
    this.isLocal = isLocalUrl(this.base);
  }
  private get base() {
    return (this.config.baseUrl || 'http://localhost:11434').replace(/\/$/, '');
  }
  async chat(req: LlmRequest, signal?: AbortSignal): Promise<LlmResponse> {
    const t0 = Date.now();
    const data = await httpJson(this.fetchFn, `${this.base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: this.config.model,
        messages: req.messages,
        stream: false,
        format: req.json ? 'json' : undefined,
        options: { temperature: req.temperature ?? this.config.temperature, num_predict: req.maxTokens ?? this.config.maxTokens },
      }),
      timeoutMs: this.config.timeoutMs,
      signal,
    });
    const inTok = data.prompt_eval_count ?? 0;
    const outTok = data.eval_count ?? 0;
    return {
      text: data.message?.content ?? '',
      providerId: this.config.id,
      model: this.config.model,
      usage: { inputTokens: inTok, outputTokens: outTok, costUsd: cost(this.config, inTok, outTok) },
      latencyMs: Date.now() - t0,
    };
  }
  async embed(texts: string[]): Promise<number[][]> {
    const model = this.config.embeddingModel;
    if (!model) throw new LlmError('No embedding model configured for this provider', false);
    const data = await httpJson(this.fetchFn, `${this.base}/api/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, input: texts }),
      timeoutMs: this.config.timeoutMs,
    });
    return data.embeddings;
  }
  async health() {
    try {
      const data = await httpJson(this.fetchFn, `${this.base}/api/tags`, { method: 'GET', timeoutMs: 5000 });
      const models: string[] = (data.models ?? []).map((m: any) => m.name);
      const has = models.some((m) => m === this.config.model || m.startsWith(`${this.config.model}:`) || this.config.model.startsWith(m));
      return { ok: has, detail: has ? 'Model available' : `Ollama reachable but model "${this.config.model}" is not pulled`, models };
    } catch (e) {
      return { ok: false, detail: `Ollama not reachable at ${this.base}: ${(e as Error).message}` };
    }
  }
}

export class OpenAICompatibleProvider implements LlmProvider {
  readonly isLocal: boolean;
  constructor(
    readonly config: ProviderConfig,
    private readonly fetchFn: FetchLike = fetch,
  ) {
    this.isLocal = isLocalUrl(config.baseUrl);
  }
  private get base() {
    return (this.config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  }
  private headers() {
    const h: Record<string, string> = { 'content-type': 'application/json' };
    if (this.config.apiKey) h.authorization = `Bearer ${this.config.apiKey}`;
    return h;
  }
  async chat(req: LlmRequest, signal?: AbortSignal): Promise<LlmResponse> {
    const t0 = Date.now();
    const data = await httpJson(this.fetchFn, `${this.base}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        model: this.config.model,
        messages: req.messages,
        temperature: req.temperature ?? this.config.temperature,
        max_tokens: req.maxTokens ?? this.config.maxTokens,
        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      timeoutMs: this.config.timeoutMs,
      signal,
    });
    const inTok = data.usage?.prompt_tokens ?? 0;
    const outTok = data.usage?.completion_tokens ?? 0;
    return {
      text: data.choices?.[0]?.message?.content ?? '',
      providerId: this.config.id,
      model: data.model ?? this.config.model,
      usage: { inputTokens: inTok, outputTokens: outTok, costUsd: cost(this.config, inTok, outTok) },
      latencyMs: Date.now() - t0,
    };
  }
  async embed(texts: string[]): Promise<number[][]> {
    if (!this.config.embeddingModel) throw new LlmError('No embedding model configured for this provider', false);
    const data = await httpJson(this.fetchFn, `${this.base}/embeddings`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ model: this.config.embeddingModel, input: texts }),
      timeoutMs: this.config.timeoutMs,
    });
    return (data.data ?? []).sort((a: any, b: any) => a.index - b.index).map((d: any) => d.embedding);
  }
  async health() {
    try {
      const data = await httpJson(this.fetchFn, `${this.base}/models`, { method: 'GET', headers: this.headers(), timeoutMs: 8000 });
      const models: string[] = (data.data ?? []).map((m: any) => m.id);
      return { ok: true, detail: `Reachable (${models.length} models listed)`, models: models.slice(0, 50) };
    } catch (e) {
      return { ok: false, detail: (e as Error).message };
    }
  }
}

export class AnthropicProvider implements LlmProvider {
  readonly isLocal = false;
  constructor(
    readonly config: ProviderConfig,
    private readonly fetchFn: FetchLike = fetch,
  ) {}
  private get base() {
    return (this.config.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '');
  }
  async chat(req: LlmRequest, signal?: AbortSignal): Promise<LlmResponse> {
    const t0 = Date.now();
    const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const messages = req.messages.filter((m) => m.role !== 'system');
    const data = await httpJson(this.fetchFn, `${this.base}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.config.apiKey ?? '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.config.model,
        system: system || undefined,
        messages,
        max_tokens: req.maxTokens ?? this.config.maxTokens,
        temperature: req.temperature ?? this.config.temperature,
      }),
      timeoutMs: this.config.timeoutMs,
      signal,
    });
    const text = (data.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
    const inTok = data.usage?.input_tokens ?? 0;
    const outTok = data.usage?.output_tokens ?? 0;
    return {
      text,
      providerId: this.config.id,
      model: data.model ?? this.config.model,
      usage: { inputTokens: inTok, outputTokens: outTok, costUsd: cost(this.config, inTok, outTok) },
      latencyMs: Date.now() - t0,
    };
  }
  async health() {
    if (!this.config.apiKey) return { ok: false, detail: 'API key missing' };
    try {
      await httpJson(this.fetchFn, `${this.base}/v1/models`, {
        method: 'GET',
        headers: { 'x-api-key': this.config.apiKey, 'anthropic-version': '2023-06-01' },
        timeoutMs: 8000,
      });
      return { ok: true, detail: 'Reachable' };
    } catch (e) {
      return { ok: false, detail: (e as Error).message };
    }
  }
}

export function createProvider(cfg: ProviderConfig, fetchFn: FetchLike = fetch): LlmProvider {
  switch (cfg.kind) {
    case 'ollama':
      return new OllamaProvider(cfg, fetchFn);
    case 'openai_compatible':
      return new OpenAICompatibleProvider(cfg, fetchFn);
    case 'anthropic':
      return new AnthropicProvider(cfg, fetchFn);
  }
}
