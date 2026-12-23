import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { WORKS, endingSoon, rankModels, unfit, utcDay, type AiWork, type ModelInfo } from '@careeros/ai';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, oid } from '../../common/common';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { AiService } from './ai.service';
import { ModelList } from './model-list';
import { budgetsFor, quotaOf, spentThisMonth } from './quota';

const WORK_NAMES = Object.keys(WORKS) as AiWork[];
const modelId = z.string().trim().min(3).max(120).regex(/^[~a-z0-9][\w.:/~-]+$/i, 'This is not a model name');
const keySchema = z.object({ key: z.string().trim().min(20).max(300).regex(/^sk-or-[\w-]+$/, 'A key of OpenRouter starts with sk-or-') }).strict();
const part = z.number().int().min(0).max(1000);
const choiceSchema = z
  .object({
    freeOnly: z.boolean(),
    monthlyLimitUsd: z.number().min(0).max(1000).nullable(),
    allowPrivate: z.boolean(),
    budget: z.object({ research: part, other: part, reserve: part }).strict().nullable(),
    order: z.partialRecord(z.enum(WORK_NAMES as [AiWork, ...AiWork[]]), z.array(modelId).max(8)),
    off: z.array(modelId).max(200),
  })
  .partial()
  .strict();

/** The connection to OpenRouter, the models, the free requests and the use. Only for the signed-in browser, never with an access token. */
@ApiTags('ai')
@Controller('ai')
export class AiController {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly list: ModelList,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  /** Everything the page shows at the top. No request to a model is made. */
  @Get()
  async state(@CurrentUser() u: AuthUser) {
    const s = await this.ai.settings(u.id);
    const o = s.ai?.openrouter;
    const [forPublic, forPrivate, quota, spent] = await Promise.all([this.ai.state(u.id, 'public'), this.ai.state(u.id, 'private'), quotaOf(this.db, u.id, o), spentThisMonth(this.db, u.id)]);
    return {
      key: this.ai.keyInfo(o),
      test: o?.test?.at ? { at: o.test.at, ok: !!o.test.ok, detail: o.test.detail } : null,
      public: forPublic,
      private: forPrivate,
      quota,
      freeOnly: o?.freeOnly !== false,
      monthlyLimitUsd: o?.monthlyLimitUsd ?? null,
      spentUsd: spent,
      allowPrivate: !!o?.allowPrivate,
      budget: budgetsFor(quota.limit, o?.budget),
      ownBudget: !!o?.budget,
      paused: o?.paused?.at ? o.paused : null,
      aiOff: !!s.safety?.aiOff,
      localOnly: !!s.safety?.localOnly,
      /** Services from before OpenRouter that are still stored, switched off. */
      oldServices: (s.ai?.providers ?? []).map((p: any) => ({ id: p.id, label: p.label })),
    };
  }

  @Put('key')
  async setKey(@CurrentUser() u: AuthUser, @Body(new ZodPipe(keySchema)) b: z.infer<typeof keySchema>) {
    await this.db.settings.updateOne({ userId: u.id }, { $set: { 'ai.openrouter.keyEnc': this.crypto.encrypt(b.key), 'ai.openrouter.keyAt': new Date() }, $unset: { 'ai.openrouter.test': '', 'ai.openrouter.quota': '' } }, { upsert: true });
    await this.audit.log({ userId: u.id, action: 'ai.key_saved' });
    const check = await this.ai.checkKey(u.id);
    return { ...check, ...(await this.state(u)) };
  }

  @Delete('key')
  async removeKey(@CurrentUser() u: AuthUser) {
    await this.db.settings.updateOne({ userId: u.id }, { $unset: { 'ai.openrouter.keyEnc': '', 'ai.openrouter.keyAt': '', 'ai.openrouter.test': '', 'ai.openrouter.quota': '' } });
    await this.audit.log({ userId: u.id, action: 'ai.key_removed' });
    return this.state(u);
  }

  @Put()
  async choose(@CurrentUser() u: AuthUser, @Body(new ZodPipe(choiceSchema)) b: z.infer<typeof choiceSchema>) {
    const o = (await this.ai.settings(u.id)).ai?.openrouter;
    const limit = b.monthlyLimitUsd !== undefined ? b.monthlyLimitUsd : (o?.monthlyLimitUsd ?? null);
    const freeOnly = b.freeOnly ?? o?.freeOnly !== false;
    if (!freeOnly && !limit) throw new BadRequestException('Set a monthly limit in dollars first. Without one, only free models are used.');
    if (b.order) {
      const { models } = await this.list.get();
      const by = new Map(models.map((m) => [m.id, m]));
      for (const [work, ids] of Object.entries(b.order) as Array<[AiWork, string[]]>) for (const id of ids) {
        const why = unfit(by.get(id) ?? null, work, WORKS[work].data, { freeOnly, off: [], order: {} });
        if (why) throw new BadRequestException(`${id} cannot do this work: ${why}.`);
      }
    }
    const set: Record<string, unknown> = {};
    for (const k of ['freeOnly', 'monthlyLimitUsd', 'budget', 'off'] as const) if (b[k] !== undefined) set[`ai.openrouter.${k}`] = b[k];
    for (const [work, ids] of Object.entries(b.order ?? {})) set[`ai.openrouter.order.${work}`] = ids;
    if (b.allowPrivate !== undefined) Object.assign(set, { 'ai.openrouter.allowPrivate': b.allowPrivate, 'ai.openrouter.allowPrivateAt': b.allowPrivate ? new Date() : null });
    if (Object.keys(set).length) await this.db.settings.updateOne({ userId: u.id }, { $set: set }, { upsert: true });
    await this.audit.log({ userId: u.id, action: 'ai.settings', meta: b });
    return this.state(u);
  }

  /** After a reported cost, only you can let AI go on. */
  @Post('continue')
  @HttpCode(200)
  async goOn(@CurrentUser() u: AuthUser) {
    await this.db.settings.updateOne({ userId: u.id }, { $unset: { 'ai.openrouter.paused': '' } });
    await this.audit.log({ userId: u.id, action: 'ai.continued_after_cost' });
    return this.state(u);
  }

  /** The key, the list and a small real question to the first model of each kind of work. */
  @Post('test')
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async test(@CurrentUser() u: AuthUser) {
    const r = await this.ai.test(u.id);
    await this.audit.log({ userId: u.id, action: 'ai.tested', meta: { ok: r.ok } });
    return r;
  }

  @Get('models')
  async models(@CurrentUser() u: AuthUser) {
    const o = (await this.ai.settings(u.id)).ai?.openrouter;
    const { models, readAt, fresh } = await this.list.get();
    const checks = new Map<string, any>((o?.checks ?? []).map((c: any) => [c.model, c]));
    const soon = new Set(endingSoon(models).map((m) => m.id));
    const view = (m: ModelInfo) => {
      const c = checks.get(m.id);
      return {
        id: m.id, name: m.name, kind: m.kind, free: m.free, alias: m.alias, prices: m.prices, context: m.context, maxOutput: m.maxOutput, input: m.input,
        tools: m.params.includes('tools'), fixedForm: m.params.includes('structured_outputs'), keepsNothing: m.keepsNothing, endsAt: m.endsAt, endsSoon: soon.has(m.id), on: !(o?.off ?? []).includes(m.id),
        test: c ? { at: c.at, ok: !!c.ok, ms: c.ms ?? null, detail: c.detail ?? null } : null, lastOkAt: c?.lastOkAt ?? null, lastErrorAt: c?.lastErrorAt ?? null, lastError: c?.lastError ?? null,
      };
    };
    return { readAt, fresh, total: models.length, items: models.map(view).sort((a, b) => Number(b.free) - Number(a.free) || a.name.localeCompare(b.name)) };
  }

  @Post('models/refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async refresh(@CurrentUser() u: AuthUser) {
    try {
      const r = await this.list.refresh();
      await this.audit.log({ userId: u.id, action: 'ai.models_refreshed', meta: { total: r.total, free: r.free } });
      return { ok: true, ...r };
    } catch {
      return { ok: false, detail: 'OpenRouter did not send its model list now. The stored list stays.' };
    }
  }

  /** One small real question to one model. It costs one free request. */
  @Post('models/test')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async testModel(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ model: modelId }).strict())) b: { model: string }) {
    const st = await this.ai.state(u.id, 'public', { budget: 'reserve' });
    if (!st.ready && st.code !== 'no_model') return { model: b.model, at: null, ok: false, detail: `Not tested: ${st.text}` };
    const o = (await this.ai.settings(u.id)).ai?.openrouter;
    const { models } = await this.list.get();
    const m = models.find((x) => x.id === b.model);
    if (!m) throw new NotFoundException('This model is not in the list of OpenRouter');
    const work: AiWork = m.kind === 'decision' ? 'sort' : 'read';
    const r = rankModels(work, 'public', models, [], { ...this.ai.choice(o), off: [], order: { [work]: [m.id] } })[0]!;
    if (r.state === 'unfit') return { model: m.id, at: null, ok: false, detail: `Not tested: ${r.why}` };
    const c = await this.ai.testModel(u.id, r).catch((e: Error) => ({ model: m.id, at: null, ok: false, detail: `Not tested: ${e.message}` }));
    return { model: c.model, at: c.at, ok: c.ok, detail: c.detail ?? null, ms: 'ms' in c ? (c.ms ?? null) : null };
  }

  /** Which models do which work, in the order they are asked, and why one is not used. */
  @Get('tasks')
  async tasks(@CurrentUser() u: AuthUser) {
    const o = (await this.ai.settings(u.id)).ai?.openrouter;
    const { models } = await this.list.get();
    const choice = this.ai.choice(o);
    return WORK_NAMES.map((work) => ({
      work,
      data: WORKS[work].data,
      without: WORKS[work].without,
      own: !!choice.order[work]?.length,
      models: rankModels(work, WORKS[work].data, models, o?.checks ?? [], choice).map((m) => ({ id: m.id, name: m.model?.name ?? m.id, free: m.model?.free ?? null, state: m.state, why: m.why })),
      /** What could be chosen for this work. */
      fits: models.filter((m) => !m.alias && !unfit(m, work, WORKS[work].data, choice)).map((m) => m.id),
    }));
  }

  @Get('quota')
  async quota(@CurrentUser() u: AuthUser) {
    return this.ai.quota(u.id);
  }

  /** What was asked today and in 30 days, by model and by work. Texts are not stored. */
  @Get('use')
  async use(@CurrentUser() u: AuthUser) {
    const since = new Date(Date.now() - 30 * 86400_000);
    const sum = { requests: { $sum: 1 }, failed: { $sum: { $cond: ['$ok', 0, 1] } }, inputTokens: { $sum: '$inputTokens' }, outputTokens: { $sum: '$outputTokens' }, costUsd: { $sum: '$costUsd' }, items: { $sum: { $ifNull: ['$items', 0] } } };
    const by = (field: string, from: Date) => this.db.aiUsage.aggregate([{ $match: { userId: oid(u.id), createdAt: { $gte: from } } }, { $group: { _id: `$${field}`, ...sum, ms: { $avg: '$latencyMs' }, last: { $max: '$createdAt' } } }, { $sort: { requests: -1, _id: 1 } }, { $limit: 100 }]);
    const [models, works, today, errors] = await Promise.all([
      by('model', since), by('work', since), by('userId', utcDay()),
      this.db.aiUsage.find({ userId: u.id, ok: false, createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(20).select('createdAt model work why error').lean() as Promise<any[]>,
    ]);
    const name = (key: string) => (r: any) => ({ [key]: r._id ?? 'from before', ...r, _id: undefined });
    return { models: models.map(name('model')), works: works.map(name('work')), today: today[0] ? { ...today[0], _id: undefined } : { requests: 0, failed: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, items: 0 }, errors: errors.map((e) => ({ id: String(e._id), at: e.createdAt, model: e.model, work: e.work ?? null, why: e.why ?? null, text: e.error ?? null })) };
  }

  /** Short answer for the menu: does AI work now, and why not. */
  @Get('health')
  async health(@CurrentUser() u: AuthUser) {
    const st = await this.ai.state(u.id, 'public');
    return { ready: st.ready, code: st.code, text: st.text, at: st.at };
  }
}
