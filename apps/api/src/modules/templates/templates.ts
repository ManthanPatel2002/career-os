import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { BUILT_IN_TEMPLATES, CHANNEL_LIMITS, MESSAGE_CHANNELS, PLACEHOLDERS, REPLY_RATE_MIN, builtInTemplate, fillTemplate, replyRate, templateValues, type MessageTemplate, type MessageTypeKey } from '@careeros/ai';
import { annualRange } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, oid as toId } from '../../common/common';
import { DbService } from '../../database/database.module';
import { MessagesModule, MessagesService } from '../messages/messages';

const oid = z.string().regex(/^[a-f0-9]{24}$/);
const text = (max: number) => z.string().trim().max(max);
const templateSchema = z.object({ name: text(120).min(1), channel: z.enum(MESSAGE_CHANNELS), whenToUse: text(300).default(''), subject: text(300).nullable().default(null), body: text(10000).min(1), copiedFrom: z.string().max(40).optional() });
const patchSchema = z.object({ name: text(120).min(1).optional(), channel: z.enum(MESSAGE_CHANNELS).optional(), whenToUse: text(300).optional(), subject: text(300).nullable().optional(), body: text(10000).min(1).optional() });
const fillSchema = z.object({ jobId: oid.optional(), recruiterId: oid.optional(), applicationId: oid.optional() });

@Injectable()
export class TemplatesService {
  constructor(
    private readonly db: DbService,
    private readonly messages: MessagesService,
  ) {}

  /** Built-in templates and the user's own, each with how often it was sent and answered. */
  async list(userId: string) {
    const [own, use]: any[][] = await Promise.all([
      this.db.templates.find({ userId, deletedAt: null }).sort({ createdAt: 1 }).lean(),
      this.db.outreach.aggregate([
        { $match: { userId: toId(userId), templateId: { $ne: null }, status: { $in: ['sent', 'replied'] } } },
        { $group: { _id: '$templateId', sent: { $sum: 1 }, replied: { $sum: { $cond: [{ $eq: ['$status', 'replied'] }, 1, 0] } } } },
      ]),
    ]);
    const uses = new Map(use.map((u) => [String(u._id), u]));
    const view = (t: MessageTemplate, builtIn: boolean, copiedFrom: string | null) => {
      const u = uses.get(t.key) ?? { sent: 0, replied: 0 };
      return { ...t, builtIn, copiedFrom, used: { sent: u.sent as number, replied: u.replied as number, rate: replyRate(u.sent, u.replied) } };
    };
    return {
      templates: [...own.map((t) => view({ key: String(t._id), name: t.name, channel: t.channel, whenToUse: t.whenToUse ?? '', subject: t.subject ?? null, body: t.body }, false, t.copiedFrom ?? null)), ...BUILT_IN_TEMPLATES.map((t) => view(t, true, null))],
      placeholders: PLACEHOLDERS.map((p) => ({ label: p.label, from: p.from })),
      limits: CHANNEL_LIMITS,
      rateFrom: REPLY_RATE_MIN,
    };
  }

  private valid(t: { channel: string; subject?: string | null; body: string }) {
    const limit = CHANNEL_LIMITS[t.channel as keyof typeof CHANNEL_LIMITS];
    if (t.body.length > limit) throw new BadRequestException(`This text has ${t.body.length} characters. The limit for this channel is ${limit}.`);
    if (t.channel === 'email' && !t.subject?.trim()) throw new BadRequestException('An email template needs a subject.');
  }

  async create(userId: string, b: z.infer<typeof templateSchema>) {
    this.valid(b);
    if ((await this.db.templates.countDocuments({ userId, deletedAt: null })) >= 200) throw new BadRequestException('You have 200 templates. Delete one you no longer use first.');
    const t: any = await this.db.templates.create({ userId, ...b, subject: b.channel === 'email' ? b.subject : null });
    return { key: String(t._id) };
  }

  async update(userId: string, id: string, b: z.infer<typeof patchSchema>) {
    const cur: any = await this.db.templates.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!cur) throw new NotFoundException('Template not found');
    const next = { ...cur, ...b };
    this.valid(next);
    await this.db.templates.updateOne({ _id: id, userId }, { $set: { ...b, subject: next.channel === 'email' ? next.subject : null } });
    return { key: id };
  }

  async remove(userId: string, id: string) {
    const r = await this.db.templates.updateOne({ _id: id, userId, deletedAt: null }, { deletedAt: new Date() });
    if (!r.matchedCount) throw new NotFoundException('Template not found');
    return { ok: true };
  }

  async find(userId: string, key: string): Promise<MessageTemplate> {
    const b = builtInTemplate(key);
    if (b) return b;
    const t: any = oid.safeParse(key).success ? await this.db.templates.findOne({ _id: key, userId }).lean() : null;
    if (!t) throw new NotFoundException('Template not found');
    return { key, name: t.name, channel: t.channel, whenToUse: t.whenToUse ?? '', subject: t.subject ?? null, body: t.body };
  }

  /** The template with every bracket filled that CareerOS has a record for. The others stay for the user. */
  async fill(userId: string, key: string, c: z.infer<typeof fillSchema>) {
    const t = await this.find(userId, key);
    const root = t.key.length === 24 ? ((await this.db.templates.findOne({ _id: key, userId }).select('copiedFrom').lean()) as any)?.copiedFrom : key;
    // The kind of message decides which records are read, such as the last interview for a thank-you.
    const type: MessageTypeKey = root === 'thank_you' ? 'thank_you' : root?.startsWith('follow_up') ? 'follow_up' : t.channel === 'email' ? 'recruiter_email' : t.channel === 'linkedin_connection' ? 'connection_note' : 'linkedin_recruiter';
    const { facts, job } = await this.messages.facts(userId, { type, ...c });
    const p: any = await this.db.profiles.findOne({ userId }).select('location preferences').lean();
    const pref = p?.preferences ?? {};
    const r = fillTemplate(t, templateValues(facts, { source: job?.sourceLabel ?? null, city: p?.location ? String(p.location).split(',')[0]!.trim() : null, noticePeriodDays: pref.noticePeriodDays ?? null, expectedPay: annualRange(pref) }));
    return { template: { key: t.key, name: t.name, channel: t.channel }, ...r };
  }
}

@ApiTags('templates')
@Controller('templates')
export class TemplatesController {
  constructor(private readonly svc: TemplatesService) {}
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(templateSchema)) b: z.infer<typeof templateSchema>) {
    return this.svc.create(u.id, b);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(patchSchema)) b: z.infer<typeof patchSchema>) {
    return this.svc.update(u.id, id, b);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
  @Post(':key/fill')
  fill(@CurrentUser() u: AuthUser, @Param('key', new ZodPipe(z.string().regex(/^[a-z0-9_]{3,40}$/))) key: string, @Body(new ZodPipe(fillSchema)) b: z.infer<typeof fillSchema>) {
    return this.svc.fill(u.id, key, b);
  }
}

@Module({ imports: [MessagesModule], providers: [TemplatesService], controllers: [TemplatesController], exports: [TemplatesService] })
export class TemplatesModule {}
