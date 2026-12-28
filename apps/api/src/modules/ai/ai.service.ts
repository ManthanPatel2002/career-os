import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { LLM_ERROR_TEXT, LlmError, LlmRouter, NoProviderError, OPENROUTER_ID, OpenRouterClient, WORKS, classOf, endingSoon, hashingEmbedding, nextUtcDay, probeModel, promptId, rankModels, workOf, type AiWork, type LlmErrorKind, type LlmRequest, type LlmResponse, type LlmUsage, type ModelCheck, type ModelChoice, type Ranked, type TextClass, type UsageRecord } from '@careeros/ai';
import { PrivateText, hideContacts, normalizeWeights, withoutPerson } from '@careeros/shared';
import { z } from 'zod';
import { oid } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { noteModelCall } from '../../common/agent-run';
import { safetyOf } from '../../common/safety';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { config, openRouterUrl } from '../../config';
import { NotificationsService } from '../notifications/notifications';
import { ModelList } from './model-list';
import { PER_MINUTE, quotaOf, spentThisMonth, type Budget, type Quota } from './quota';

export const LOCAL_EMBEDDING_MODEL = 'local-hash-384';

export interface AiCall {
  budget?: Budget;
  runId?: string;
  /** Work in the background waits for the minute limit instead of failing. */
  patient?: boolean;
  /** Ask again although this text was asked before. */
  fresh?: boolean;
}
export type AiStop = 'off' | 'local_only' | 'no_key' | 'key' | 'credits' | 'cost' | 'month' | 'not_allowed' | 'list' | 'no_model' | 'quota' | 'budget';
export interface AiReady {
  ready: boolean;
  code: 'ok' | AiStop;
  /** One sentence for the page. */
  text: string;
  /** When it goes on by itself. */
  at: Date | null;
}
interface Pause { until: number; why: string }

const CACHE_DAYS = 90;
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

@Injectable()
export class AiService {
  private readonly log = new Logger('AI');
  /** Requests on their way, so that several at once cannot go over the quota together. */
  private readonly open = new Map<string, number>();
  /** Models that just failed are asked last for a while. */
  private readonly resting = new Map<string, Pause>();
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly list: ModelList,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async settings(userId: string): Promise<any> {
    let s = await this.db.settings.findOne({ userId }).lean();
    if (!s) s = (await this.db.settings.create({ userId })).toObject();
    return s;
  }

  // ---------- the state ----------

  private key(o: any): string | null {
    return this.crypto.decrypt(o?.keyEnc) || config().OPENROUTER_API_KEY || null;
  }
  keyInfo(o: any): { set: boolean; masked: string | null; from: 'app' | 'env' | null; unreadable: boolean } {
    const own = this.crypto.decrypt(o?.keyEnc);
    const key = own || config().OPENROUTER_API_KEY || null;
    // The first letters are the same for every key and say only that it is one of OpenRouter.
    return { set: !!key, masked: key ? `${key.startsWith('sk-or-') ? 'sk-or-' : ''}…${key.slice(-4)}` : null, from: own ? 'app' : key ? 'env' : null, unreadable: !!o?.keyEnc && !own };
  }
  choice(o: any): ModelChoice {
    return { freeOnly: o?.freeOnly !== false, off: o?.off ?? [], order: o?.order ?? {} };
  }
  private client(o: any): OpenRouterClient {
    return new OpenRouterClient({ key: this.key(o), baseUrl: openRouterUrl(), title: config().OPENROUTER_APP_TITLE, appUrl: config().OPENROUTER_APP_URL });
  }
  async quota(userId: string): Promise<Quota> {
    return quotaOf(this.db, userId, (await this.settings(userId)).ai?.openrouter);
  }

  /** May AI work now for this kind of text? The reason is written for the page. No request is made here. */
  async state(userId: string, data: TextClass = 'private', opts: { work?: AiWork; budget?: Budget } = {}): Promise<AiReady> {
    const s = await this.settings(userId);
    const o = s.ai?.openrouter;
    const no = (code: AiStop, text: string, at: Date | null = null): AiReady => ({ ready: false, code, text, at });
    if (s.safety?.aiOff) return no('off', 'AI is switched off in Settings, AI & privacy.');
    if (s.safety?.localOnly) return no('local_only', 'You chose to keep your data on this computer, so AI is not used.');
    if (!this.key(o)) return no('no_key', 'AI is not set up. Add an OpenRouter key under AI models.');
    if (o?.paused?.at) return no('cost', 'AI is stopped, because OpenRouter reported a cost although only free models are allowed. Look at AI models.');
    if (o?.test && !o.test.ok && o.test.kind === 'key') return no('key', 'OpenRouter did not accept the key. Enter it again under AI models.');
    if (o?.test && !o.test.ok && o.test.kind === 'credits') return no('credits', 'OpenRouter refuses the key because of its credits. CareerOS buys nothing.');
    if (data === 'private' && !o?.allowPrivate) return no('not_allowed', 'You have not allowed AI to read your private texts. You can do that under AI models.');
    const work = opts.work ?? (data === 'public' ? 'read' : data === 'profile' ? 'explain' : 'write');
    const { models, fresh } = await this.list.get();
    if (!fresh) return no('list', 'The model list of OpenRouter could not be read, so prices are not known. AI waits.');
    const usable = rankModels(work, data, models, o?.checks ?? [], this.choice(o)).filter((m) => m.state === 'ready' || m.state === 'untested');
    if (!usable.length) return no('no_model', data === 'public' ? 'No free model for this work is ready now.' : 'No free model that keeps nothing is ready now, so your texts are not sent.');
    if (usable.some((m) => m.model!.free)) {
      const q = await quotaOf(this.db, userId, o);
      const budget = opts.budget ?? 'other';
      if (!q.left) return no('quota', 'The free AI requests of today are used up.', q.resetsAt);
      if (!q.budgets[budget].left) return no('budget', budget === 'research' ? 'The part of today’s free requests for research is used up.' : 'The part of today’s free requests for other help is used up. You can change the parts under AI models.', q.resetsAt);
    } else if ((await spentThisMonth(this.db, userId)) >= (o?.monthlyLimitUsd ?? 0)) return no('month', 'Your monthly limit for paid models is reached.', nextMonth());
    return { ready: true, code: 'ok', text: 'AI is ready.', at: null };
  }

  /** True when a model may handle this now. `whyNot` says the reason. */
  async canRun(userId: string, personal: boolean): Promise<boolean> {
    return (await this.state(userId, personal ? 'private' : 'public')).ready;
  }
  async whyNot(userId: string, personal = true): Promise<string> {
    return (await this.state(userId, personal ? 'private' : 'public')).text;
  }

  /** The model that would answer a private question now, or why there is none. */
  async current(userId: string): Promise<{ label: string; model: string; local: boolean } | { none: 'off' | 'no_consent' | 'not_set_up'; text: string }> {
    const st = await this.state(userId);
    if (!st.ready) return { none: st.code === 'off' || st.code === 'local_only' ? 'off' : st.code === 'not_allowed' ? 'no_consent' : 'not_set_up', text: st.text };
    const o = (await this.settings(userId)).ai?.openrouter;
    const m = rankModels('write', 'private', (await this.list.get()).models, o?.checks ?? [], this.choice(o)).find((x) => x.state === 'ready' || x.state === 'untested')!;
    return { label: 'OpenRouter', model: m.model!.name, local: false };
  }

  // ---------- the one door ----------

  private router(userId: string, call: AiCall): LlmRouter {
    const budget = call.budget ?? 'other';
    let client: OpenRouterClient | null = null;
    return new LlmRouter({
      get client() { return client!; },
      ready: async (work, data, signal) => {
        const st = await this.state(userId, data, { work, budget });
        if (!st.ready) throw new NoProviderError(st.text, st.at);
        const o = (await this.settings(userId)).ai?.openrouter;
        client = this.client(o);
        const { models } = await this.list.get();
        const all = rankModels(work, data, models, o?.checks ?? [], this.choice(o));
        const ready = all.filter((m) => m.state === 'ready');
        const rested = (m: Ranked) => (this.resting.get(m.id)?.until ?? 0) <= Date.now();
        const list = [...ready.filter(rested), ...ready.filter((m) => !rested(m))];
        // Nothing passed the small test yet: test the first ones now, before they get the real text.
        if (!list.length) for (const m of all.filter((x) => x.state === 'untested').slice(0, 2)) {
          if ((await this.testModel(userId, m, budget, signal)).ok) { list.push(m); break; }
        }
        if (!list.length) throw new NoProviderError(data === 'public' ? 'No free model for this work passed its test.' : 'No free model that keeps nothing passed its test, so your text was not sent.');
        return list;
      },
      claim: (m, signal) => this.claim(userId, m, budget, !!call.patient, signal),
      used: (u, m, e) => this.used(userId, { ...u, budget }, m, e, call.runId),
    });
  }

  /** Before every request: is there still quota, also with the requests that are on their way? */
  private async claim(userId: string, m: Ranked, budget: Budget, patient: boolean, signal?: AbortSignal): Promise<void> {
    if (!m.model!.free) {
      const o = (await this.settings(userId)).ai?.openrouter;
      if (o?.freeOnly !== false || (await spentThisMonth(this.db, userId)) >= (o?.monthlyLimitUsd ?? 0)) throw new LlmError('The monthly limit for paid models is reached', 'cost', { retryAt: nextMonth() });
      return;
    }
    await oneAtATime(`ai-claim:${userId}`, async () => {
      for (;;) {
        const o = (await this.settings(userId)).ai?.openrouter;
        // Read together: a request that ends between the two would be counted nowhere, and one too many would be sent.
        const { q, open } = await oneAtATime(`ai-count:${userId}`, async () => ({ q: await quotaOf(this.db, userId, o), open: this.open.get(userId) ?? 0 }));
        if (q.left - open <= 0 || q.budgets[budget].left - open <= 0) throw new LlmError('The free requests of today are used up', 'quota_day', { retryAt: q.resetsAt });
        const minute: any[] = await this.db.aiUsage.find({ userId, free: true, createdAt: { $gte: new Date(Date.now() - 60_000) } }).select('createdAt').sort({ createdAt: 1 }).lean();
        if (minute.length + open < PER_MINUTE) break;
        const at = new Date(+new Date(minute[0]?.createdAt ?? Date.now()) + 61_000);
        if (!patient) throw new LlmError('Too many requests in one minute', 'rate_minute', { retryAt: at });
        await new Promise((r) => setTimeout(r, Math.min(5000, Math.max(200, +at - Date.now()))));
        if (signal?.aborted) throw new LlmError('Stopped', 'cancelled');
      }
      this.open.set(userId, (this.open.get(userId) ?? 0) + 1);
    });
  }

  /** After every request, good or bad: write it down, and act on what it tells about the model, the key, the quota and the cost. */
  private async used(userId: string, u: UsageRecord, m: Ranked, e?: LlmError, runId?: string): Promise<void> {
    await oneAtATime(`ai-count:${userId}`, async () => {
      try {
        noteModelCall(u);
        await this.db.aiUsage.create({ userId, ...u, researchRunId: runId });
      } finally {
        if (m.model!.free) this.open.set(userId, Math.max(0, (this.open.get(userId) ?? 1) - 1));
      }
    });
    const set = (v: Record<string, unknown>) => this.db.settings.updateOne({ userId }, { $set: Object.fromEntries(Object.entries(v).map(([k, x]) => [`ai.openrouter.${k}`, x])) });
    const now = new Date();
    await this.db.settings.updateOne({ userId, 'ai.openrouter.checks.model': m.id }, { $set: u.ok ? { 'ai.openrouter.checks.$.lastOkAt': now } : { 'ai.openrouter.checks.$.lastErrorAt': now, 'ai.openrouter.checks.$.lastError': LLM_ERROR_TEXT[u.why!], ...(u.why === 'gone' ? { 'ai.openrouter.checks.$.ok': false, 'ai.openrouter.checks.$.at': now, 'ai.openrouter.checks.$.kind': 'gone', 'ai.openrouter.checks.$.detail': LLM_ERROR_TEXT.gone } : {}) } });
    if (u.ok) this.resting.delete(m.id);
    else if (['busy', 'timeout', 'rate_minute'].includes(u.why!)) this.resting.set(m.id, { until: Math.max(Date.now() + 5 * 60_000, +(e?.retryAt ?? 0)), why: u.why! });
    // The fourth lock.
    if (u.costUsd > 0 && (await this.settings(userId)).ai?.openrouter?.freeOnly !== false) {
      await set({ paused: { at: now, model: m.id, costUsd: u.costUsd } });
      await this.audit.log({ userId, action: 'ai.stopped_cost', meta: { model: m.id, costUsd: u.costUsd } });
      await this.notifications.notify(userId, { type: 'system', title: 'AI is stopped: OpenRouter reported a cost', body: `A request to ${m.id} was reported with ${u.costUsd} dollars, although only free models are allowed. Nothing more is sent until you decide under AI models.`, link: '/ai-models', dedupeKey: `ai_cost:${now.toISOString().slice(0, 13)}` });
    }
    if (u.why === 'key' || u.why === 'credits') await set({ test: { at: now, ok: false, kind: u.why, detail: LLM_ERROR_TEXT[u.why] } });
    if (u.why === 'quota_day') await set({ 'quota.until': e?.retryAt ?? nextUtcDay(now) });
    if (m.model!.free) await this.warn(userId);
  }

  /** A notice at 70% and 90% of the day's free requests, and when they are used up. Each once a day. */
  private async warn(userId: string) {
    const q = await this.quota(userId);
    const share = q.left === 0 ? 100 : (q.used / q.limit) * 100;
    const step = share >= 100 ? 100 : share >= 90 ? 90 : share >= 70 ? 70 : null;
    if (!step) return;
    await this.notifications.notify(userId, {
      type: 'system', title: step === 100 ? 'The free AI requests of today are used up' : `${step}% of today’s free AI requests are used`,
      body: step === 100 ? 'Searching, rules and scores go on. AI work that is still open waits and goes on by itself when the new day starts at OpenRouter.' : `${q.used} of ${q.limit}. Searching works without AI, too.`,
      link: '/ai-models', dedupeKey: `ai_quota:${new Date().toISOString().slice(0, 10)}:${step}`,
    });
  }

  /** The small test of one model: one request with an invented listing. */
  async testModel(userId: string, m: Ranked, budget: Budget = 'reserve', signal?: AbortSignal): Promise<ModelCheck> {
    const o = (await this.settings(userId)).ai?.openrouter;
    const done = async (c: ModelCheck) => {
      await this.db.settings.updateOne({ userId }, { $pull: { 'ai.openrouter.checks': { model: m.id } } });
      const old = (o?.checks ?? []).find((x: any) => x.model === m.id);
      await this.db.settings.updateOne({ userId }, { $push: { 'ai.openrouter.checks': { lastOkAt: old?.lastOkAt, lastErrorAt: old?.lastErrorAt, lastError: old?.lastError, ...c } } });
      return c;
    };
    const base = { task: 'model_test', work: m.model!.kind === 'decision' ? 'sort' as const : 'read' as const, providerId: OPENROUTER_ID, model: m.id, free: m.model!.free, budget };
    await this.claim(userId, m, budget, false, signal);
    const t0 = Date.now();
    try {
      const r = await probeModel(this.client(o), m, signal);
      await this.used(userId, { ...base, ...r.usage, latencyMs: r.ms, ok: true }, m);
      return await done({ model: m.id, at: new Date(), ok: true, mode: m.mode, ms: r.ms, lastOkAt: new Date() });
    } catch (e) {
      const err = e instanceof LlmError ? e : new LlmError((e as Error).message, 'busy');
      const usage = (err as { usage?: LlmUsage }).usage ?? { inputTokens: 0, outputTokens: 0, costUsd: 0 };
      await this.used(userId, { ...base, ...usage, latencyMs: Date.now() - t0, ok: false, why: err.kind, error: err.message.slice(0, 300) }, m, err);
      const fault = { model: m.id, at: new Date(), ok: false, mode: m.mode, kind: err.kind, detail: err.kind === 'format' ? err.message : LLM_ERROR_TEXT[err.kind] };
      // A wrong key, an empty quota or your own stop say nothing about the model.
      return ['key', 'credits', 'quota_day', 'cancelled', 'no_key'].includes(err.kind) ? fault : done(fault);
    }
  }

  /** Name, email, phone, address and links never go out, and pay only when you allow it. Markers stand in their place, and the answer gets the real words back. */
  private async veil(userId: string): Promise<{ hide: (texts: string[]) => string[]; show: <T>(v: T) => T }> {
    const [p, safety]: any[] = await Promise.all([this.db.profiles.findOne({ userId }).select('fullName email phone location address links preferences.expectedSalaryMin preferences.expectedSalaryMax').lean(), safetyOf(this.db, userId)]);
    const person = withoutPerson({ fullName: p?.fullName, email: p?.email, phone: p?.phone, address: p?.address, links: Object.values(p?.links ?? {}).filter((x): x is string => typeof x === 'string') });
    const pay = safety.hidePrivate ? new PrivateText({ phone: p?.phone, amounts: [p?.preferences?.expectedSalaryMin, p?.preferences?.expectedSalaryMax] }) : null;
    return {
      hide: (texts) => { texts.forEach(person.reserve); return texts.map((t) => person.hide(pay ? pay.hide(t) : t)); },
      show: <T>(v: T): T => { const x = person.show(v); return pay ? pay.show(x) : x; },
    };
  }

  /** The text as it may leave this computer. Instructions of CareerOS itself are not changed. */
  private async ready(userId: string, req: LlmRequest): Promise<{ req: LlmRequest; show: <T>(v: T) => T }> {
    if (classOf(req) === 'public') return { req: { ...req, messages: req.messages.map((m) => (m.role === 'system' ? m : { ...m, content: hideContacts(m.content) })) }, show: (v) => v };
    const veil = await this.veil(userId);
    const texts = veil.hide(req.messages.map((m) => m.content));
    return { req: { ...req, messages: req.messages.map((m, i) => ({ ...m, content: texts[i]! })) }, show: veil.show };
  }

  async chat(userId: string, ask: LlmRequest, call: AiCall = {}) {
    const { req, show } = await this.ready(userId, ask);
    const r = await this.router(userId, call).chat(req);
    return { ...r, text: show(r.text) };
  }

  /** An answer in a fixed form. The same public text is asked only once, until the prompt or your choice of models changes. */
  async structured<T extends z.ZodTypeAny>(userId: string, ask: LlmRequest, schema: T, call: AiCall = {}): Promise<{ data: z.infer<T>; response: LlmResponse }> {
    const { req, show } = await this.ready(userId, ask);
    const key = classOf(req) === 'public' ? await this.cacheKey(userId, req.task, [promptId(req.prompt ?? req.task), req.messages]) : null;
    if (key && !call.fresh) {
      const hit: any = await this.db.llmCache.findOne({ userId, key }).lean();
      const old = hit && schema.safeParse(hit.value);
      if (old?.success) {
        await this.saved(userId, call.runId);
        return { data: old.data, response: { text: '', providerId: OPENROUTER_ID, model: hit.model, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, latencyMs: 0 } };
      }
    }
    const r = await this.router(userId, call).structured(req, schema);
    if (key) await this.keep(userId, [{ key, value: r.data }], req.task, r.response.model);
    return { ...r, data: show(r.data) };
  }

  async decide(userId: string, req: Parameters<LlmRouter['decide']>[0], call: AiCall = {}) {
    return this.router(userId, call).decide({ ...req, state: classOf(req) === 'public' ? hideContacts(req.state) : req.state });
  }

  // ---------- memory: the same text is never sent twice ----------

  /** Changes when the text, the prompt or your choice of models for this work changes. */
  async cacheKey(userId: string, task: string, parts: unknown): Promise<string> {
    const o = (await this.settings(userId)).ai?.openrouter;
    return sha([task, this.choice(o).order[workOf(task, 'public')] ?? null, parts]);
  }
  async known(userId: string, keys: string[]): Promise<Map<string, { value: any; model: string }>> {
    const rows: any[] = await this.db.llmCache.find({ userId, key: { $in: keys } }).lean();
    return new Map(rows.map((r) => [r.key, { value: r.value, model: r.model }]));
  }
  async keep(userId: string, items: Array<{ key: string; value: unknown }>, task: string, model: string): Promise<void> {
    const expiresAt = new Date(Date.now() + CACHE_DAYS * 86400_000);
    if (items.length) await this.db.llmCache.bulkWrite(items.map(({ key, value }) => ({ updateOne: { filter: { userId: oid(userId), key }, update: { $set: { value, task, model, expiresAt } }, upsert: true } })), { ordered: false });
  }
  private async saved(userId: string, runId?: string) {
    if (runId) await this.db.researchRuns.updateOne({ _id: runId, userId }, { $inc: { 'ai.saved': 1 } });
  }

  /** Numbers for comparing texts. They are made on this computer, always in the same way. */
  async embed(_userId: string, texts: string[]): Promise<{ vectors: number[][]; model: string }> {
    return { vectors: texts.map((t) => hashingEmbedding(t)), model: LOCAL_EMBEDDING_MODEL };
  }

  async weights(userId: string) {
    const s = await this.settings(userId);
    return normalizeWeights(s.matchWeights);
  }

  // ---------- connection ----------

  /** Asks OpenRouter for the state of the key and for today's count. This costs no free request. */
  async checkKey(userId: string): Promise<{ ok: boolean; detail: string; kind: LlmErrorKind | null }> {
    const o = (await this.settings(userId)).ai?.openrouter;
    const at = new Date();
    try {
      const k = await this.client(o).keyInfo();
      const until = k.remaining === 0 ? nextUtcDay(at) : null;
      const detail = k.limit === null ? 'The key works.' : `The key works. ${k.used ?? 0} of ${k.limit} free requests are used today.`;
      await this.db.settings.updateOne({ userId }, { $set: { 'ai.openrouter.test': { at, ok: true, kind: null, detail }, ...(k.limit !== null ? { 'ai.openrouter.quota': { used: k.used ?? 0, limit: k.limit, at, until } } : {}) } }, { upsert: true });
      return { ok: true, detail, kind: null };
    } catch (e) {
      const kind = e instanceof LlmError ? e.kind : 'busy';
      const detail = LLM_ERROR_TEXT[kind];
      await this.db.settings.updateOne({ userId }, { $set: { 'ai.openrouter.test': { at, ok: false, kind, detail } } }, { upsert: true });
      return { ok: false, detail, kind };
    }
  }

  /** The whole test: the key, the model list, and one request to the first model of each kind of work. */
  async test(userId: string): Promise<{ ok: boolean; detail: string; models: ModelCheck[] }> {
    const st = await this.state(userId, 'public');
    if (['off', 'local_only', 'no_key', 'cost'].includes(st.code)) return { ok: false, detail: `Not tested: ${st.text}`, models: [] };
    const k = await this.checkKey(userId);
    if (!k.ok) return { ok: false, detail: k.detail, models: [] };
    try {
      await this.list.refresh();
    } catch (e) {
      return { ok: false, detail: `${k.detail} The model list could not be read: ${(e as Error).message.slice(0, 160)}`, models: [] };
    }
    const o = (await this.settings(userId)).ai?.openrouter;
    const { models } = await this.list.get();
    const first = new Map<string, Ranked>();
    for (const [work, def] of Object.entries(WORKS)) {
      const m = rankModels(work as AiWork, def.data, models, o?.checks ?? [], this.choice(o)).find((x) => x.state !== 'unfit');
      if (m) first.set(m.id, m);
    }
    const checks = await Promise.all([...first.values()].map((m) => this.testModel(userId, m, 'reserve').catch((e: Error): ModelCheck => ({ model: m.id, at: new Date(), ok: false, detail: e.message }))));
    const good = checks.filter((c) => c.ok).length;
    return { ok: good > 0, detail: `${k.detail} ${good} of ${checks.length} models passed their test.`, models: checks };
  }

  /** Once a day: the model list, and a notice 14 days before a model you use ends. */
  async daily(): Promise<void> {
    const rows: any[] = await this.db.settings.find(config().OPENROUTER_API_KEY ? {} : { 'ai.openrouter.keyEnc': { $nin: [null, ''] } }).select('userId ai.openrouter.order').lean();
    if (!rows.length) return;
    const { models } = await this.list.get();
    const ending = endingSoon(models);
    for (const s of ending.length ? rows : []) {
      const mine = new Set(Object.entries(WORKS).flatMap(([w, d]) => s.ai?.openrouter?.order?.[w] ?? d.order));
      for (const m of ending.filter((x) => mine.has(x.id))) await this.notifications.notify(String(s.userId), { type: 'system', title: `An AI model ends soon: ${m.name}`, body: `OpenRouter will take it away on ${m.endsAt!.toISOString().slice(0, 10)}. The next tested model takes over by itself. You can change the order under AI models.`, link: '/ai-models', dedupeKey: `ai_ends:${m.id}:${m.endsAt!.toISOString().slice(0, 10)}` });
    }
  }
}

const nextMonth = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
