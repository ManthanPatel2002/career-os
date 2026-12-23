import { BadRequestException, Body, Controller, Delete, Get, Module, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { cpus, freemem, totalmem } from 'node:os';
import { statfsSync } from 'node:fs';
import { OPENROUTER_ID } from '@careeros/ai';
import { DAILY_LIMITS, aiSettingsSchema, llmProviderSchema, normalizeWeights, notificationPrefsSchema, safetySchema, updateOf, type LlmProviderInput } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe } from '../../common/common';
import { limitsOf, safetyOf } from '../../common/safety';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { config } from '../../config';
import { NotificationsModule } from '../notifications/notifications';
import { AiController } from './ai-controller';
import { AiService, LOCAL_EMBEDDING_MODEL } from './ai.service';
import { ModelList } from './model-list';

export { AiService, LOCAL_EMBEDDING_MODEL, type AiCall, type AiReady } from './ai.service';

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
  const recommendation = { model: null, embeddingModel: LOCAL_EMBEDDING_MODEL, reason: 'AI models run at OpenRouter, not on this computer. Texts are compared here, without a model.' };
  return { cpu: cpus()[0]?.model ?? 'unknown', cores: cpus().length, ramGb, freeGb, diskFreeGb, gpu: 'Not needed.', recommendation };
}

const ONLY_OPENROUTER = 'CareerOS uses AI through OpenRouter only. Set it up under AI models. Entries from before stay stored, are not used, and can be deleted.';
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
        /** AI services from before OpenRouter. They stay stored, are never used, and can be deleted. */
        providers: (s.ai?.providers ?? []).map((p: any) => ({ ...p, enabled: false, apiKeyEnc: undefined, apiKeyMasked: this.crypto.mask(this.crypto.decrypt(p.apiKeyEnc)), hasApiKey: !!p.apiKeyEnc })),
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
    const [safety, limits, s] = await Promise.all([safetyOf(this.db, u.id), limitsOf(this.db, u.id), this.ai.settings(u.id)]);
    const o = s.ai?.openrouter;
    const online = this.ai.keyInfo(o).set ? [{ id: OPENROUTER_ID, label: 'OpenRouter', personal: !!o?.allowPrivate }] : [];
    return { ...safety, max: { email: DAILY_LIMITS.email.max, linkedin: DAILY_LIMITS.linkedin.max }, today: limits, online };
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
    void u, body;
    throw new BadRequestException(ONLY_OPENROUTER);
  }

  @Put('ai/providers/:id')
  async updateProvider(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(providerUpdateSchema)) body: Partial<LlmProviderInput>) {
    const s = await this.ai.settings(u.id);
    const list = [...(s.ai?.providers ?? [])];
    const idx = list.findIndex((p: any) => p.id === id);
    if (idx < 0) throw new NotFoundException('Provider not found');
    if (body.enabled || body.allowPersonalData || body.apiKey) throw new BadRequestException(ONLY_OPENROUTER);
    const { apiKey, ...rest } = body;
    const next = { ...list[idx], ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) };
    if (apiKey !== undefined) next.apiKeyEnc = null;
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
    const s = await this.ai.settings(u.id);
    if (!(s.ai?.providers ?? []).some((p: any) => p.id === id)) throw new NotFoundException('Provider not found');
    return { ok: false, detail: `Not tested. ${ONLY_OPENROUTER}`, sample: null };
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
  imports: [NotificationsModule],
  providers: [AiService, ModelList],
  controllers: [SettingsController, AiController],
  exports: [AiService, ModelList],
})
export class AiModule {}
