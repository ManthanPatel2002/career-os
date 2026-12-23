import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { cpus, freemem, totalmem } from 'node:os';
import { statfsSync } from 'node:fs';
import { LlmRouter, createProvider, hashingEmbedding, type LlmRequest, type ProviderConfig } from '@careeros/ai';
import { DAILY_LIMITS, PrivateText, aiSettingsSchema, llmProviderSchema, normalizeWeights, notificationPrefsSchema, safetySchema, updateOf, type LlmProviderInput } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe } from '../../common/common';
import { noteModelCall } from '../../common/agent-run';
import { limitsOf, safetyOf } from '../../common/safety';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { config } from '../../config';

export const LOCAL_EMBEDDING_MODEL = 'local-hash-384';

@Injectable()
export class AiService {
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
  ) {}

  async settings(userId: string): Promise<any> {
    let s = await this.db.settings.findOne({ userId }).lean();
    if (!s) s = (await this.db.settings.create({ userId })).toObject();
    return s;
  }

  /** Reaches the service and has it write one word. No personal data is in the question. */
  async test(userId: string, id: string): Promise<{ ok: boolean; detail: string; sample: string | null; [k: string]: unknown }> {
    const cfg = (await this.providerConfigs(userId, true)).find((p) => p.id === id);
    if (!cfg) throw new NotFoundException('Provider not found');
    const p = createProvider(cfg);
    const rules = await safetyOf(this.db, userId);
    if (rules.aiOff) return { ok: false, detail: 'Not tested: AI is switched off in Settings, AI & privacy.', sample: null };
    if (!p.isLocal && rules.localOnly) return { ok: false, detail: 'Not tested: you chose to keep your data on this computer, so online AI is not used. Change it in Accounts, Safety rules.', sample: null };
    const health = await p.health();
    let sample: string | null = null;
    if (health.ok) {
      try {
        const r = await p.chat({ task: 'health', messages: [{ role: 'user', content: 'Reply with the single word: ready' }], containsPersonalData: false, maxTokens: 10 });
        sample = r.text.slice(0, 50);
        await this.db.aiUsage.create({ userId: userId, task: 'health', providerId: id, model: r.model, ...r.usage, latencyMs: r.latencyMs, ok: true });
      } catch (e) {
        return { ...health, sample, ok: false, detail: `Reachable but generation failed: ${(e as Error).message}` };
      }
    }
    return { ...health, sample };
  }

  /** With “keep my data on this computer”, services on the internet count as switched off; with AI off, all do. `asSet`: as they were set up. */
  async providerConfigs(userId: string, asSet = false): Promise<ProviderConfig[]> {
    const s = await this.settings(userId);
    const all: ProviderConfig[] = (s.ai?.providers ?? []).map((p: any) => ({
      id: p.id,
      kind: p.kind,
      label: p.label,
      baseUrl: p.baseUrl,
      apiKey: this.crypto.decrypt(p.apiKeyEnc),
      model: p.model,
      embeddingModel: p.embeddingModel,
      enabled: !!p.enabled,
      allowPersonalData: !!p.allowPersonalData,
      temperature: p.temperature ?? 0.3,
      maxTokens: p.maxTokens ?? 1500,
      timeoutMs: p.timeoutMs ?? 60000,
      inputCostPerMTok: p.inputCostPerMTok ?? 0,
      outputCostPerMTok: p.outputCostPerMTok ?? 0,
    }));
    if (s.safety?.aiOff && !asSet) return all.map((p) => ({ ...p, enabled: false }));
    return s.safety?.localOnly && !asSet ? all.map((p) => (p.enabled && !createProvider(p).isLocal ? { ...p, enabled: false } : p)) : all;
  }

  async router(userId: string): Promise<LlmRouter> {
    const s = await this.settings(userId);
    const configs = await this.providerConfigs(userId);
    return new LlmRouter(configs, { defaultProviderId: s.ai?.defaultProviderId, fallbackProviderIds: s.ai?.fallbackProviderIds ?? [], taskRouting: s.ai?.taskRouting ?? {} }, async (u) => {
      noteModelCall(u);
      await this.db.aiUsage.create({ userId, ...u });
    });
  }

  /** True when at least one enabled provider may handle this request. */
  async canRun(userId: string, personal: boolean): Promise<boolean> {
    const r = await this.router(userId);
    return r.candidates({ task: 'check', containsPersonalData: personal }).length > 0;
  }

  /** Phone numbers and pay are replaced by markers here, the one place every request passes, and put back in the answer. */
  private async veil(userId: string): Promise<PrivateText | null> {
    if (!(await safetyOf(this.db, userId)).hidePrivate) return null;
    const p: any = await this.db.profiles.findOne({ userId }).select('phone preferences.expectedSalaryMin preferences.expectedSalaryMax').lean();
    return new PrivateText({ phone: p?.phone, amounts: [p?.preferences?.expectedSalaryMin, p?.preferences?.expectedSalaryMax] });
  }

  /** The model that answers a request with personal data right now, or why there is none. */
  async current(userId: string): Promise<{ label: string; model: string; local: boolean } | { none: 'off' | 'no_consent' | 'not_set_up' }> {
    const p = (await this.router(userId)).candidates({ task: 'chat', containsPersonalData: true })[0];
    if (p) return { label: p.config.label, model: p.config.model, local: p.isLocal };
    if ((await safetyOf(this.db, userId)).aiOff) return { none: 'off' };
    return { none: (await this.canRun(userId, false)) ? 'no_consent' : 'not_set_up' };
  }

  async chat(userId: string, req: LlmRequest) {
    const [router, veil] = await Promise.all([this.router(userId), this.veil(userId)]);
    if (!veil) return router.chat(req);
    const r = await router.chat({ ...req, messages: req.messages.map((m) => ({ ...m, content: veil.hide(m.content) })) });
    return { ...r, text: veil.show(r.text) };
  }

  async structured<T extends z.ZodTypeAny>(userId: string, req: LlmRequest, schema: T) {
    const [router, veil] = await Promise.all([this.router(userId), this.veil(userId)]);
    if (!veil) return router.structured(req, schema);
    const r = await router.structured({ ...req, messages: req.messages.map((m) => ({ ...m, content: veil.hide(m.content) })) }, schema);
    return { ...r, data: veil.show(r.data) };
  }

  /** Embeddings via configured provider, else deterministic local hashing (always available, offline). */
  async embed(userId: string, texts: string[]): Promise<{ vectors: number[][]; model: string }> {
    if (!texts.length) return { vectors: [], model: LOCAL_EMBEDDING_MODEL };
    try {
      const veil = await this.veil(userId);
      const r = await (await this.router(userId)).embed(veil ? texts.map((t) => veil.hide(t)) : texts);
      if (r && r.vectors.length === texts.length) return { vectors: r.vectors, model: `${r.providerId}:${r.model}` };
    } catch {
      /* fall through */
    }
    return { vectors: texts.map((t) => hashingEmbedding(t)), model: LOCAL_EMBEDDING_MODEL };
  }

  async weights(userId: string) {
    const s = await this.settings(userId);
    return normalizeWeights(s.matchWeights);
  }
}

function hardwareReport() {
  const ramGb = Math.round((totalmem() / 1024 ** 3) * 10) / 10;
  const freeGb = Math.round((freemem() / 1024 ** 3) * 10) / 10;
  let diskFreeGb: number | null = null;
  try {
    const st = statfsSync(config().STORAGE_DIR);
    diskFreeGb = Math.round(((st.bavail * st.bsize) / 1024 ** 3) * 10) / 10;
  } catch {
    diskFreeGb = null;
  }
  let recommendation: { model: string | null; embeddingModel: string; reason: string };
  if (ramGb >= 15) recommendation = { model: 'qwen2.5:7b-instruct', embeddingModel: 'nomic-embed-text', reason: '16 GB RAM: a 7B model (~4.7 GB, q4) fits alongside MongoDB and Redis.' };
  else if (ramGb >= 7.5) recommendation = { model: 'qwen2.5:3b', embeddingModel: 'nomic-embed-text', reason: '8 GB RAM: a 3B model (~2 GB) keeps the system responsive.' };
  else recommendation = { model: null, embeddingModel: 'nomic-embed-text', reason: 'Under 8 GB RAM: skip local generation models; use local embeddings only and a hosted provider with your consent.' };
  return { cpu: cpus()[0]?.model ?? 'unknown', cores: cpus().length, ramGb, freeGb, diskFreeGb, gpu: 'Not detected by the API (check `nvidia-smi` on the host).', recommendation };
}

const onboardingSchema = z.object({ step: z.number().int().min(1).max(4).optional(), finished: z.literal(true).optional() });
const providerUpdateSchema = updateOf(llmProviderSchema.omit({ id: true }));

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  private present(s: any) {
    return {
      ai: {
        providers: (s.ai?.providers ?? []).map((p: any) => ({ ...p, apiKeyEnc: undefined, apiKeyMasked: this.crypto.mask(this.crypto.decrypt(p.apiKeyEnc)), hasApiKey: !!p.apiKeyEnc })),
        defaultProviderId: s.ai?.defaultProviderId ?? null,
        fallbackProviderIds: s.ai?.fallbackProviderIds ?? [],
        taskRouting: s.ai?.taskRouting ?? {},
      },
      matchWeights: normalizeWeights(s.matchWeights),
      notifications: s.notifications,
      githubUsername: s.githubUsername ?? null,
      /** Null: an account from before there was a guided setup. */
      onboarding: s.onboarding?.step ? { step: s.onboarding.step, finishedAt: s.onboarding.finishedAt ?? null } : null,
    };
  }

  @Get()
  async get(@CurrentUser() u: AuthUser) {
    return this.present(await this.ai.settings(u.id));
  }

  @Put('ai')
  async updateAi(@CurrentUser() u: AuthUser, @Body(new ZodPipe(aiSettingsSchema)) body: z.infer<typeof aiSettingsSchema>) {
    const set: Record<string, unknown> = {};
    if (body.defaultProviderId !== undefined) set['ai.defaultProviderId'] = body.defaultProviderId;
    if (body.fallbackProviderIds) set['ai.fallbackProviderIds'] = body.fallbackProviderIds;
    if (body.taskRouting) set['ai.taskRouting'] = body.taskRouting;
    if (body.matchWeights) set.matchWeights = body.matchWeights;
    await this.db.settings.updateOne({ userId: u.id }, { $set: set }, { upsert: true });
    return this.get(u);
  }

  @Put('notifications')
  async updateNotifications(@CurrentUser() u: AuthUser, @Body(new ZodPipe(notificationPrefsSchema)) body: z.infer<typeof notificationPrefsSchema>) {
    // Choices that were not sent stay as they are.
    const cur: any = await this.db.settings.findOne({ userId: u.id }).select('notifications').lean();
    await this.db.settings.updateOne({ userId: u.id }, { $set: { notifications: { ...body, channels: { ...cur?.notifications?.channels, ...body.channels } } } }, { upsert: true });
    return this.get(u);
  }

  /** Your daily limits, what happens when a site refuses, and whether online AI may be used at all. */
  @Get('safety')
  async safety(@CurrentUser() u: AuthUser) {
    const [safety, limits] = await Promise.all([safetyOf(this.db, u.id), limitsOf(this.db, u.id)]);
    const online = (await this.ai.providerConfigs(u.id, true)).filter((p) => p.enabled && !createProvider(p).isLocal);
    return { ...safety, max: { email: DAILY_LIMITS.email.max, linkedin: DAILY_LIMITS.linkedin.max }, today: limits, online: online.map((p) => ({ id: p.id, label: p.label, personal: p.allowPersonalData })) };
  }

  @Put('safety')
  async updateSafety(@CurrentUser() u: AuthUser, @Body(new ZodPipe(safetySchema)) body: z.infer<typeof safetySchema>) {
    const set = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined).map(([k, v]) => [`safety.${k}`, v]));
    if (Object.keys(set).length) await this.db.settings.updateOne({ userId: u.id }, { $set: set }, { upsert: true });
    await this.audit.log({ userId: u.id, action: 'settings.safety', meta: body });
    return this.safety(u);
  }

  @Put('onboarding')
  async onboarding(@CurrentUser() u: AuthUser, @Body(new ZodPipe(onboardingSchema)) b: z.infer<typeof onboardingSchema>) {
    await this.db.settings.updateOne({ userId: u.id }, { $set: { ...(b.step ? { 'onboarding.step': b.step } : {}), ...(b.finished ? { 'onboarding.finishedAt': new Date() } : {}) } }, { upsert: true });
    return this.get(u);
  }

  @Post('ai/providers')
  async addProvider(@CurrentUser() u: AuthUser, @Body(new ZodPipe(llmProviderSchema)) body: LlmProviderInput) {
    const s = await this.ai.settings(u.id);
    if ((s.ai?.providers ?? []).some((p: any) => p.id === body.id)) throw new BadRequestException('A provider with this id already exists');
    const { apiKey, ...rest } = body;
    await this.db.settings.updateOne({ userId: u.id }, { $push: { 'ai.providers': { ...rest, apiKeyEnc: apiKey ? this.crypto.encrypt(apiKey) : null } } });
    await this.audit.log({ userId: u.id, action: 'settings.provider_added', meta: { id: body.id, kind: body.kind, allowPersonalData: body.allowPersonalData } });
    return this.get(u);
  }

  @Put('ai/providers/:id')
  async updateProvider(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(providerUpdateSchema)) body: Partial<LlmProviderInput>) {
    const s = await this.ai.settings(u.id);
    const list = [...(s.ai?.providers ?? [])];
    const idx = list.findIndex((p: any) => p.id === id);
    if (idx < 0) throw new NotFoundException('Provider not found');
    const { apiKey, ...rest } = body;
    const next = { ...list[idx], ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) };
    if (apiKey !== undefined) next.apiKeyEnc = apiKey ? this.crypto.encrypt(apiKey) : null;
    list[idx] = next;
    await this.db.settings.updateOne({ userId: u.id }, { $set: { 'ai.providers': list } });
    await this.audit.log({ userId: u.id, action: 'settings.provider_updated', meta: { id, fields: Object.keys(body).filter((k) => k !== 'apiKey'), keyChanged: apiKey !== undefined } });
    return this.get(u);
  }

  @Delete('ai/providers/:id')
  async removeProvider(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.db.settings.updateOne({ userId: u.id }, { $pull: { 'ai.providers': { id } } });
    return this.get(u);
  }

  @Post('ai/providers/:id/test')
  async testProvider(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.ai.test(u.id, id);
  }

  @Get('ai/hardware')
  hardware() {
    return hardwareReport();
  }

  @Get('ai/usage')
  async usage(@CurrentUser() u: AuthUser) {
    const since = new Date(Date.now() - 30 * 86400_000);
    const rows = await this.db.aiUsage.aggregate([
      { $match: { userId: this.oid(u.id), createdAt: { $gte: since } } },
      { $group: { _id: { providerId: '$providerId', task: '$task' }, calls: { $sum: 1 }, failures: { $sum: { $cond: ['$ok', 0, 1] } }, inputTokens: { $sum: '$inputTokens' }, outputTokens: { $sum: '$outputTokens' }, costUsd: { $sum: '$costUsd' }, avgLatency: { $avg: '$latencyMs' } } },
      { $sort: { calls: -1, _id: 1 } },
      { $limit: 100 },
    ]);
    return rows.map((r: any) => ({ ...r._id, ...r, _id: undefined }));
  }

  private oid(id: string) {
    return new (require('mongoose').Types.ObjectId)(id);
  }
}

@Module({
  providers: [AiService],
  controllers: [SettingsController],
  exports: [AiService],
})
export class AiModule {}
