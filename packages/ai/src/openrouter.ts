/**
 * The only door to AI: OpenRouter. One client for answers in words, answers with a fixed form, typed decisions, the model
 * list and the quota. It knows nothing about users; which model may get which text is decided in `models.ts` and `router.ts`.
 */
import { LlmError, type LlmErrorKind, type LlmMessage, type LlmUsage, type AnswerMode, type ModelInfo } from './types';

export type FetchLike = typeof fetch;
export const OPENROUTER_URL = 'https://openrouter.ai/api/v1';
export const OPENROUTER_ID = 'openrouter';

/** Keys never reach a log, an error or an answer. */
export const hideKeys = (s: string): string => s.replace(/\bsk-[A-Za-z0-9_-]{6,}/g, 'sk-…').replace(/(bearer\s+)[^\s"',}]+/gi, '$1…');

const MINUTE = 60_000;
export const nextUtcDay = (now = new Date()): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
/** The free quota is counted from midnight UTC. */
export const utcDay = (now = new Date()): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

function retryTime(h: { get(name: string): string | null }, now: number): Date | null {
  const after = h.get('retry-after');
  if (after) {
    const s = Number(after);
    const at = Number.isFinite(s) ? now + s * 1000 : Date.parse(after);
    if (Number.isFinite(at)) return new Date(Math.min(at, now + 48 * 60 * MINUTE));
  }
  const reset = Number(h.get('x-ratelimit-reset'));
  if (Number.isFinite(reset) && reset > 0) {
    const at = reset < 1e12 ? reset * 1000 : reset;
    if (at > now && at < now + 48 * 60 * MINUTE) return new Date(at);
  }
  return null;
}

/** Turns what the service said into one of the known reasons. The same shape comes with an error status and inside a 200. */
export function errorOf(status: number, body: any, headers: { get(name: string): string | null } = new Headers(), now = Date.now()): LlmError {
  const e = body?.error ?? {};
  const type = String(e.metadata?.error_type ?? '');
  const code = Number(e.code) || status;
  const said = `${e.message ?? ''} ${typeof e.metadata?.raw === 'string' ? e.metadata.raw : ''}`;
  const text = hideKeys(`OpenRouter ${code}: ${String(e.message ?? 'no reason given').slice(0, 240)}`);
  const make = (kind: LlmErrorKind, retryAt: Date | null = null) => new LlmError(text, kind, { status: code, retryAt });
  if (code === 429 || type === 'rate_limit_exceeded') {
    const at = retryTime(headers, now);
    // The daily limit names itself, or its waiting time is far away.
    const daily = /per[- ]day|daily|free-models-per-day/i.test(said) || (at !== null && +at - now > 10 * MINUTE);
    // Too many people use the free model at its service. That says nothing about your own requests.
    if (!daily && (/upstream/i.test(said) || String(e.metadata?.limit_source ?? '').startsWith('upstream'))) return make('busy', at);
    return daily ? make('quota_day', at ?? nextUtcDay(new Date(now))) : make('rate_minute', at ?? new Date(now + MINUTE));
  }
  if (code === 401) return make('key');
  if (code === 402 || type === 'payment_required') return make('credits');
  if (/data policy|data collection|zero data retention|\bzdr\b|privacy/i.test(said)) return make('privacy');
  if (type === 'content_policy_violation' || type === 'refusal' || code === 403) return make('refused');
  if (type === 'timeout' || code === 408 || code === 504 || code === 524) return make('timeout');
  if (type === 'provider_overloaded' || type === 'provider_unavailable') return make('busy');
  if (code === 404 || /not a valid model|no longer available|deprecated|no endpoints found/i.test(said)) return make(/no (?:allowed )?(?:providers|endpoints)[^.]*(?:price|support|requested|parameters)/i.test(said) ? 'bad_request' : 'gone');
  if (type === 'invalid_request' || code === 400 || code === 413 || code === 422) return make('bad_request');
  return make('busy');
}

export interface ClientOptions {
  key: string | null;
  baseUrl?: string;
  title?: string | null;
  /** Makes the app appear in OpenRouter's public list, so it is empty unless you set it. */
  appUrl?: string | null;
  fetch?: FetchLike;
  timeoutMs?: number;
}

export interface ModelAsk {
  model: ModelInfo;
  messages: LlmMessage[];
  mode: AnswerMode;
  schema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  /** Only services that keep nothing. */
  keepNothing: boolean;
  signal?: AbortSignal;
}
export interface Answer {
  text: string;
  model: string;
  usage: LlmUsage;
  latencyMs: number;
}

export type DecisionQuestion =
  | { type: 'noul'; instructions: string; criteria: { true: string; false: string } }
  | { type: 'choice'; instructions: string; criteria: Record<string, string> };
/** `null`: not answered. A missing, refused or unknown answer never counts as a yes. */
export type DecisionAnswer = { value: boolean | string; sure: number } | null;

const num = (v: unknown): number | null => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export class OpenRouterClient {
  private readonly base: string;
  private readonly fetchFn: FetchLike;
  constructor(private readonly o: ClientOptions) {
    this.base = (o.baseUrl ?? OPENROUTER_URL).replace(/\/$/, '');
    this.fetchFn = o.fetch ?? fetch;
  }

  private async send(method: 'GET' | 'POST', path: string, body: unknown, opts: { key: boolean; signal?: AbortSignal; timeoutMs?: number }): Promise<any> {
    if (opts.key && !this.o.key) throw new LlmError('No OpenRouter key', 'no_key');
    const limit = AbortSignal.timeout(opts.timeoutMs ?? this.o.timeoutMs ?? 90_000);
    const signal = opts.signal ? AbortSignal.any([limit, opts.signal]) : limit;
    let res: Response;
    let raw: string;
    try {
      res = await this.fetchFn(`${this.base}${path}`, {
        method,
        // The key goes to this address only: a redirect is an error, not a new address.
        redirect: 'error',
        headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(opts.key ? { authorization: `Bearer ${this.o.key}` } : {}), ...(this.o.title ? { 'x-openrouter-title': this.o.title } : {}), ...(this.o.appUrl ? { 'http-referer': this.o.appUrl } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
      raw = await res.text();
    } catch (e) {
      if (opts.signal?.aborted) throw new LlmError('Stopped', opts.signal.reason?.name === 'TimeoutError' ? 'timeout' : 'cancelled');
      if (limit.aborted) throw new LlmError('OpenRouter did not answer in time', 'timeout');
      throw new LlmError(hideKeys(`OpenRouter could not be reached: ${String((e as Error)?.message ?? e).slice(0, 160)}`), 'busy');
    }
    let data: any = null;
    try {
      data = JSON.parse(raw);
    } catch {
      /* handled below */
    }
    if (!res.ok) throw errorOf(res.status, data, res.headers);
    if (!data || typeof data !== 'object') throw new LlmError('OpenRouter sent something that is not JSON', 'busy', { status: res.status });
    if (data.error) throw errorOf(Number(data.error.code) || 502, data, res.headers);
    return data;
  }

  /** What every request says about price, privacy and what the service must be able to do. */
  private routing(m: ModelInfo, keepNothing: boolean) {
    return {
      require_parameters: true,
      // The second lock: a free model must stay free, a paid one may not cost more than its listed price.
      max_price: { prompt: m.free ? 0 : (m.prices.input ?? 0), completion: m.free ? 0 : (m.prices.output ?? 0), request: m.free ? 0 : (m.prices.request ?? 0), image: m.free ? 0 : (m.prices.image ?? 0) },
      ...(keepNothing ? { data_collection: 'deny', zdr: true } : {}),
    };
  }

  private usage(u: any, input: string, output: string): LlmUsage {
    return { inputTokens: num(u?.[input]) ?? 0, outputTokens: num(u?.[output]) ?? 0, costUsd: num(u?.cost) ?? 0 };
  }

  async chat(q: ModelAsk): Promise<Answer> {
    const t0 = Date.now();
    const m = q.model;
    const can = (p: string) => m.params.includes(p);
    // A model that thinks first spends part of its answer on that.
    const thinking = m.reasoning && (m.reasoning.mandatory || m.reasoning.efforts.length > 0);
    const want = (q.maxTokens ?? 1500) + (thinking ? 2500 : 0);
    const effort = m.reasoning && (['none', 'minimal', 'low', 'medium'].find((e) => m.reasoning!.efforts.includes(e) && !(e === 'none' && m.reasoning!.mandatory)) ?? null);
    const body: Record<string, unknown> = {
      model: m.id,
      messages: q.messages,
      provider: this.routing(m, q.keepNothing),
      ...(can('max_tokens') ? { max_tokens: m.maxOutput ? Math.min(want, m.maxOutput) : want } : {}),
      ...(can('temperature') && q.temperature !== undefined ? { temperature: q.temperature } : {}),
      // A model that names no steps thinks at full length unless it is told not to. For ten adverts that took more than a minute.
      ...(can('reasoning') && m.reasoning ? { reasoning: { ...(effort ? { effort } : m.reasoning.mandatory ? {} : { enabled: false }), exclude: true } } : {}),
    };
    if (q.mode === 'schema') body.response_format = { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: q.schema ?? { type: 'object' } } };
    if (q.mode === 'object') body.response_format = { type: 'json_object' };
    // An empty tool: nothing is run. Its arguments are the answer.
    if (q.mode === 'tool') {
      body.tools = [{ type: 'function', function: { name: 'answer', description: 'Give your answer in this form.', parameters: q.schema ?? { type: 'object' } } }];
      if (can('tool_choice')) body.tool_choice = { type: 'function', function: { name: 'answer' } };
    }
    const data = await this.send('POST', '/chat/completions', body, { key: true, signal: q.signal });
    const c = data.choices?.[0];
    if (!c) throw new LlmError('The answer has no content', 'empty');
    if (c.error) throw errorOf(Number(c.error.code) || 502, c);
    const usage = this.usage(data.usage, 'prompt_tokens', 'completion_tokens');
    const call = q.mode === 'tool' ? c.message?.tool_calls?.find((t: any) => t?.function?.name === 'answer') : null;
    const text = String(call?.function?.arguments ?? c.message?.content ?? '').trim();
    const failed = (kind: LlmErrorKind) => Object.assign(new LlmError(`${m.id}: ${kind}`, kind), { usage });
    if (c.finish_reason === 'content_filter' || (!text && c.message?.refusal)) throw failed('refused');
    if (c.finish_reason === 'length' && (q.mode !== 'text' || !text)) throw failed('cut');
    if (!text) throw failed('empty');
    return { text, model: String(data.model ?? m.id), usage, latencyMs: Date.now() - t0 };
  }

  /** Typed questions about a text, each answered with a value and how sure the model is. Only for decision models. */
  async decide(q: { model: ModelInfo; state: string; questions: Record<string, DecisionQuestion>; keepNothing: boolean; signal?: AbortSignal }): Promise<{ answers: Record<string, DecisionAnswer>; model: string; usage: LlmUsage; latencyMs: number }> {
    const t0 = Date.now();
    const data = await this.send('POST', '/decisions', { model: q.model.id, state: q.state, questions: q.questions, provider: this.routing(q.model, q.keepNothing) }, { key: true, signal: q.signal });
    if (!data.answers || typeof data.answers !== 'object') throw new LlmError('The answer has no decisions', 'empty');
    const answers = Object.fromEntries(Object.entries(q.questions).map(([key, ask]): [string, DecisionAnswer] => {
      const a = data.answers[key];
      const sure = Math.max(0, Math.min(1, num(a?.confidence) ?? 0));
      if (a?.type === 'noul' && ask.type === 'noul') {
        // A yes or no, or how likely the yes is.
        const p = typeof a.noul === 'boolean' ? (a.noul ? 1 : 0) : num(a.noul);
        return [key, p === null || p < 0 || p > 1 ? null : { value: p >= 0.5, sure: a.confidence === undefined ? Math.abs(p - 0.5) * 2 : sure }];
      }
      if (a?.type === 'choice' && ask.type === 'choice' && Object.hasOwn(ask.criteria, String(a.choice))) return [key, { value: String(a.choice), sure }];
      return [key, null];
    }));
    return { answers, model: String(data.model ?? q.model.id), usage: this.usage(data.usage, 'input_tokens', 'output_tokens'), latencyMs: Date.now() - t0 };
  }

  /** The public list. It needs no key. */
  async models(): Promise<ModelInfo[]> {
    const opts = { key: false, timeoutMs: 30_000 };
    const [chat, decisions, zdr] = await Promise.all([
      this.send('GET', '/models', undefined, opts),
      this.send('GET', '/models?output_modalities=decisions', undefined, opts),
      this.send('GET', '/endpoints/zdr', undefined, opts),
    ]);
    if (!Array.isArray(chat.data) || !Array.isArray(decisions.data) || !Array.isArray(zdr.data)) throw new LlmError('The model list has an unknown form', 'busy');
    const safe = new Set<string>(zdr.data.map((e: any) => String(e.model_id)));
    const out = new Map<string, ModelInfo>();
    for (const [rows, kind] of [[chat.data, 'chat'], [decisions.data, 'decision']] as const) for (const r of rows) {
      const m = modelOf(r, kind, safe);
      if (m) out.set(m.id, m);
    }
    return [...out.values()];
  }

  /** The state of the key: the real count of free requests today, as OpenRouter keeps it. */
  async keyInfo(): Promise<{ used: number | null; limit: number | null; remaining: number | null; freeTier: boolean | null }> {
    const d = (await this.send('GET', '/key', undefined, { key: true, timeoutMs: 20_000 })).data ?? {};
    const q = d.free_model_daily_requests ?? {};
    return { used: num(q.used), limit: num(q.limit), remaining: num(q.remaining), freeTier: typeof d.is_free_tier === 'boolean' ? d.is_free_tier : null };
  }
}

const PER_MILLION = 1_000_000;

/** One entry of the public list. An entry without an ID, or with prices that change by size or time, is never "free". */
export function modelOf(r: any, kind: 'chat' | 'decision', keepsNothing: Set<string>): ModelInfo | null {
  if (typeof r?.id !== 'string' || !/^[\w~./:@-]{3,150}$/.test(r.id)) return null;
  const out: string[] = r.architecture?.output_modalities ?? [];
  if (kind === 'chat' && out.length && !out.includes('text')) return null;
  const p = r.pricing ?? {};
  const million = (v: unknown) => { const n = num(v); return n === null ? null : n * PER_MILLION; };
  const prices = { input: million(p.prompt), output: million(p.completion), request: num(p.request) ?? 0, image: num(p.image) ?? 0 };
  // Every price that is named must be 0, also those CareerOS does not use.
  const all = Object.entries(p).filter(([k]) => k !== 'overrides' && k !== 'discount').map(([, v]) => num(v));
  const free = prices.input === 0 && prices.output === 0 && all.every((v) => v === 0) && !(Array.isArray(p.overrides) ? p.overrides.length : p.overrides && Object.keys(p.overrides).length);
  const ends = r.expiration_date ? new Date(r.expiration_date) : null;
  const re = r.reasoning && typeof r.reasoning === 'object' ? { mandatory: !!r.reasoning.mandatory, efforts: Array.isArray(r.reasoning.supported_efforts) ? r.reasoning.supported_efforts.map(String) : [] } : null;
  return {
    id: r.id, name: String(r.name ?? r.id).slice(0, 120), kind, free, prices, context: num(r.context_length) ?? 0, maxOutput: num(r.top_provider?.max_completion_tokens),
    input: (r.architecture?.input_modalities ?? []).map(String), params: (r.supported_parameters ?? []).map(String), reasoning: re, alias: r.id.startsWith('~') || r.id === 'openrouter/free' || r.id === 'openrouter/auto',
    endsAt: ends && !Number.isNaN(+ends) ? ends : null, keepsNothing: keepsNothing.has(r.id),
  };
}
