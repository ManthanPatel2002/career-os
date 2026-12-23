import { z } from 'zod';
import { workOf, type Ranked } from './models';
import { OPENROUTER_ID, type Answer, type DecisionAnswer, type DecisionQuestion, type OpenRouterClient } from './openrouter';
import { promptId } from './prompt-registry';
import { LlmError, NoProviderError, type AiWork, type LlmErrorKind, type LlmRequest, type LlmResponse, type LlmUsage, type TextClass } from './types';

export interface UsageRecord {
  task: string;
  work: AiWork;
  providerId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  ok: boolean;
  /** Counts against the daily quota of free requests. */
  free: boolean;
  /** Which part of the daily budget it was taken from. */
  budget?: string;
  items?: number;
  second?: boolean;
  why?: LlmErrorKind;
  error?: string;
  /** The CareerOS prompt behind this call and its version, such as `chat@2`. */
  prompt?: string | null;
}

/** What the router asks its owner: which models are ready, and whether another request may be made now. */
export interface RouterHost {
  client: OpenRouterClient;
  /** Ready models in the order in which they are asked. Throws `NoProviderError` with the reason when there is none. */
  ready(work: AiWork, data: TextClass, signal?: AbortSignal): Promise<Ranked[]>;
  /** Called before every single request. Throws when the budget, the minute limit or a stop does not allow it. */
  claim(m: Ranked, signal?: AbortSignal): Promise<void>;
  /** Called after every request, good or bad. A reported cost is handled here. */
  used(u: UsageRecord, m: Ranked, error?: LlmError): Promise<void>;
}

/** One question costs at most this many requests, with every model, every service and every wrong form counted together. */
export const MAX_TRIES = 2;
type Tries = { left: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const classOf = (req: Pick<LlmRequest, 'data' | 'containsPersonalData'>): TextClass => req.data ?? (req.containsPersonalData ? 'private' : 'public');

/** Sends one question to the first model that is ready, and once more to the next one when that fails. */
export class LlmRouter {
  constructor(private readonly host: RouterHost) {}

  private async ask<T extends { model: string; usage: LlmUsage; latencyMs: number }>(req: LlmRequest, tries: Tries, call: (m: Ranked, signal?: AbortSignal) => Promise<T>, accept?: (r: T) => void): Promise<T> {
    const data = classOf(req);
    const work = req.work ?? workOf(req.task, data);
    const limit = req.deadlineMs ? AbortSignal.timeout(req.deadlineMs) : null;
    const signal = limit && req.signal ? AbortSignal.any([limit, req.signal]) : (limit ?? req.signal);
    const list = await this.host.ready(work, data, signal);
    if (!list.length) throw new NoProviderError();
    const base = { task: req.task, work, providerId: OPENROUTER_ID, items: req.items, prompt: promptId(req.prompt ?? req.task) };
    let last: LlmError | null = null;
    for (let i = MAX_TRIES - tries.left; tries.left > 0; i++) {
      const m = list[Math.min(i, list.length - 1)]!;
      await this.host.claim(m, signal);
      tries.left--;
      const t0 = Date.now();
      const about = { ...base, free: m.model!.free, second: tries.left < MAX_TRIES - 1 };
      let r: T | null = null;
      try {
        r = await call(m, signal);
        accept?.(r);
        await this.host.used({ ...about, model: m.id, ...r.usage, latencyMs: r.latencyMs, ok: true }, m);
        return r;
      } catch (e) {
        if (!(e instanceof LlmError)) throw e;
        last = e;
        const usage: LlmUsage = r?.usage ?? (e as { usage?: LlmUsage }).usage ?? { inputTokens: 0, outputTokens: 0, costUsd: 0 };
        await this.host.used({ ...about, model: m.id, ...usage, latencyMs: Date.now() - t0, ok: false, why: e.kind, error: e.message.slice(0, 300) }, m, e);
        if (!e.tryNextModel || !tries.left || signal?.aborted) throw e;
        if (i + 1 >= list.length) {
          // The same model once more, but never right after "too many requests" or a refusal that will not change.
          if (!['busy', 'timeout', 'empty', 'format'].includes(e.kind)) throw e;
          await sleep(e.kind === 'format' ? 0 : 500);
        }
      }
    }
    throw last ?? new NoProviderError();
  }

  async chat(req: LlmRequest): Promise<LlmResponse> {
    const r = await this.ask(req, { left: MAX_TRIES }, (m, signal) => this.host.client.chat({ model: m.model!, messages: req.messages, mode: 'text', temperature: req.temperature, maxTokens: req.maxTokens, keepNothing: classOf(req) !== 'public', signal }));
    return answer(r);
  }

  /** Ask for a fixed form and check it. An answer in the wrong form counts as a try; the next one is told what was wrong. */
  async structured<T extends z.ZodTypeAny>(req: LlmRequest, schema: T): Promise<{ data: z.infer<T>; response: LlmResponse }> {
    let messages = req.messages;
    let data: z.infer<T> | undefined;
    const form = req.schema ?? jsonSchemaOf(schema);
    const r = await this.ask<Answer>(req, { left: MAX_TRIES }, (m, signal) => this.host.client.chat({ model: m.model!, messages: m.mode === 'tool' ? [...messages, { role: 'user', content: 'Give your answer by calling the function "answer".' }] : messages, mode: m.mode, schema: form, temperature: req.temperature, maxTokens: req.maxTokens, keepNothing: classOf(req) !== 'public', signal }), (r) => {
      const result = schema.safeParse(parseJsonLoose(r.text));
      if (result.success) return void (data = result.data);
      const wrong = result.error.issues.slice(0, 5).map((iss) => `${iss.path.join('.')}: ${iss.message}`).join('; ');
      messages = [...req.messages, { role: 'assistant', content: r.text.slice(0, 4000) }, { role: 'user', content: `Your JSON did not match the required schema (${wrong}). Reply with corrected JSON only.` }];
      throw new LlmError(`The answer has the wrong form: ${wrong.slice(0, 200)}`, 'format');
    });
    return { data: data as z.infer<T>, response: answer(r) };
  }

  /** Typed questions about public texts. What is not answered stays null and never counts as a yes. */
  async decide(req: Omit<LlmRequest, 'messages'> & { state: string; questions: Record<string, DecisionQuestion> }): Promise<{ answers: Record<string, DecisionAnswer>; model: string }> {
    return this.ask({ ...req, messages: [], work: req.work ?? 'sort' }, { left: MAX_TRIES }, (m, signal) => this.host.client.decide({ model: m.model!, state: req.state, questions: req.questions, keepNothing: classOf(req) !== 'public', signal }));
  }
}

const answer = (r: Answer): LlmResponse => ({ text: r.text, providerId: OPENROUTER_ID, model: r.model, usage: r.usage, latencyMs: r.latencyMs });

/** The form as JSON Schema. Parts that JSON Schema cannot say stay open; the answer is checked with zod in any case. */
export function jsonSchemaOf(schema: z.ZodTypeAny): Record<string, unknown> {
  for (const io of ['output', 'input'] as const) {
    try {
      const { $schema: _, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: 'any', target: 'draft-7' }) as Record<string, unknown>;
      if (rest.type === 'object') return rest;
    } catch {
      /* try the other side */
    }
  }
  return { type: 'object' };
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

// ---------- the small test of a model ----------

const PROBE = 'Example Bakery is looking for a Baker for its shop in Springfield. Please send your application to the shop.';
const probeSchema = z.object({ title: z.string(), place: z.string() });
/** One request with an invented listing. It must come back in the right form with the right words. */
export async function probeModel(client: OpenRouterClient, m: Ranked, signal?: AbortSignal): Promise<{ ms: number; usage: LlmUsage }> {
  const model = m.model!;
  if (model.kind === 'decision') {
    const r = await client.decide({ model, state: PROBE, questions: { opening: { type: 'noul', instructions: 'Does this text announce a job that is open now?', criteria: { true: 'It announces an open job', false: 'It does not' } } }, keepNothing: model.keepsNothing, signal });
    if (r.answers.opening?.value !== true) throw Object.assign(new LlmError('It did not recognise a simple job opening', 'format'), { usage: r.usage });
    return { ms: r.latencyMs, usage: r.usage };
  }
  const r = await client.chat({ model, mode: m.mode, schema: jsonSchemaOf(probeSchema), messages: [{ role: 'system', content: 'Read the listing. Output JSON only: {"title": "the job title", "place": "the town"}.' }, { role: 'user', content: PROBE }], temperature: 0, maxTokens: 200, keepNothing: model.keepsNothing, signal });
  const got = probeSchema.safeParse(parseJsonLoose(r.text));
  if (!got.success || !/baker/i.test(got.data.title) || !/springfield/i.test(got.data.place)) throw Object.assign(new LlmError('It did not read a simple listing in the form that was asked for', 'format'), { usage: r.usage });
  return { ms: r.latencyMs, usage: r.usage };
}
