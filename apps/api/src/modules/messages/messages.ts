import { BadRequestException, Body, Controller, Get, Injectable, Logger, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { MESSAGE_CHANNELS, MESSAGE_TYPES, MESSAGE_TYPE_KEYS, MESSAGE_VARIANTS, checkMessage, messageType, messageVariantsPrompt, messageVariantsSchema, missingFor, templateVariants, type DraftVariant, type MessageChannel, type MessageFacts, type MessageTypeKey } from '@careeros/ai';
import { applyEmailFrom } from '@careeros/integrations';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { EmailModule, EmailService } from '../email/email';
import { MatchingModule, MatchingService } from '../matching/matching';
import { ProfileModule, ProfileService } from '../profile/profile';
import { OUTREACH_DAILY_SOFT_LIMIT } from '../recruiters/recruiters';

const oid = z.string().regex(/^[a-f0-9]{24}$/);
const TRUSTED = ['verified', 'user'];

const contextSchema = z.object({
  type: z.enum(MESSAGE_TYPE_KEYS),
  channel: z.enum(MESSAGE_CHANNELS).optional(),
  recruiterId: oid.optional(),
  jobId: oid.optional(),
  extraContext: z.string().max(1000).optional(),
});
export const composeSchema = contextSchema.extend({ useAi: z.boolean().default(true) });
const checkSchema = contextSchema.extend({ subject: z.string().max(300).nullable().optional(), body: z.string().max(20000) });
const draftSchema = checkSchema.extend({ variant: z.enum(MESSAGE_VARIANTS).default('recommended'), generatedBy: z.string().max(60).optional() });
const sendSchema = z.object({ attachResume: z.boolean().default(false) });

type Ctx = z.infer<typeof contextSchema>;

/**
 * v2 §7 message generator. Drafts are built only from verified profile items, the recruiter record the
 * user entered, the job as published and the recorded conversation. Nothing is sent from here: email goes
 * through the central approval (email.send), and LinkedIn/other channels are copied and sent by the user.
 */
@Injectable()
export class MessagesService {
  private readonly log = new Logger('Messages');
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly profile: ProfileService,
    private readonly matching: MatchingService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
  ) {}

  async types(userId: string) {
    const st = await this.email.status(userId);
    return { types: MESSAGE_TYPES, variants: MESSAGE_VARIANTS, gmailConnected: !!st.connected };
  }

  /** Everything a message may say, gathered from records the user owns. */
  async facts(userId: string, c: Ctx): Promise<{ facts: MessageFacts; channel: MessageChannel; job: any; rec: any; profileText: string }> {
    const def = messageType(c.type)!;
    const channel: MessageChannel = c.channel && def.channels.includes(c.channel) ? c.channel : def.channels[0];
    const rec: any = c.recruiterId ? await this.db.recruiters.findOne({ _id: c.recruiterId, userId, deletedAt: null }).lean() : null;
    if (c.recruiterId && !rec) throw new NotFoundException('Contact not found');
    if (rec?.status === 'do_not_contact') throw new BadRequestException('This contact is marked Do Not Contact.');
    const job: any = c.jobId ? await this.db.jobs.findOne({ _id: c.jobId, userId }).lean() : null;
    if (c.jobId && !job) throw new NotFoundException('Job not found');

    const p: any = await this.profile.get(userId);
    const years = await this.profile.totalYears(userId, p);
    const items: any[] = (await this.profile.listItems(userId)).filter((i: any) => TRUSTED.includes(i.verification));
    const block = await this.profile.profileBlock(userId);
    const byId = new Map(items.map((i) => [String(i._id), i]));
    const projOf = (i: any) => ({ name: i.title, url: i.url || null, tech: (i.skills ?? []).slice(0, 4) });

    let skills: string[] = [];
    let projects: MessageFacts['projects'] = [];
    if (job) {
      const m: any = await this.matching.get(userId, String(job._id)).catch(() => null);
      skills = (m?.result?.matchedSkills ?? []).slice(0, 5);
      projects = (m?.result?.relevantProjects ?? []).map((x: any) => byId.get(String(x.id))).filter(Boolean).slice(0, 2).map(projOf);
    }
    if (!skills.length) skills = items.filter((i) => i.type === 'skill').slice(0, 4).map((s) => s.title);
    if (!projects.length) projects = items.filter((i) => i.type === 'project').slice(0, 1).map(projOf);

    const L = p.links ?? {};
    const links = [
      L.linkedin && { label: 'LinkedIn', url: L.linkedin },
      L.github && { label: 'GitHub', url: L.github },
      L.portfolio && { label: 'Portfolio', url: L.portfolio },
      L.website && L.website !== L.portfolio && { label: 'Website', url: L.website },
    ].filter(Boolean) as MessageFacts['links'];

    const jobEmail = job ? applyEmailFrom(job) : null;
    const recipient = rec
      ? { name: rec.name ?? null, role: rec.role ?? null, company: rec.company ?? job?.company ?? null, email: rec.email ?? null, profileUrl: rec.linkedinUrl ?? null }
      : job
        ? { name: null, role: null, company: job.company ?? null, email: jobEmail?.email ?? null, profileUrl: null }
        : null;

    // Conversation history: what the CRM recorded (manual logs, mark-sent, Gmail sends) plus sent drafts for this job.
    const thread: MessageFacts['thread'] = [];
    for (const cm of rec?.communications ?? []) if (cm.occurredAt) thread.push({ at: new Date(cm.occurredAt).toISOString(), direction: cm.direction === 'inbound' ? 'inbound' : 'outbound', channel: cm.channel ?? 'other', summary: String(cm.summary ?? '').slice(0, 300) });
    if (!rec && job) {
      const sent: any[] = await this.db.outreach.find({ userId, jobId: job._id, status: { $in: ['sent', 'replied'] } }).sort({ sentAt: 1 }).limit(20).lean();
      for (const o of sent) thread.push({ at: new Date(o.sentAt ?? o.updatedAt).toISOString(), direction: 'outbound', channel: o.channel, summary: `${o.subject ? `${o.subject}: ` : ''}${o.body}`.slice(0, 300) });
    }
    thread.sort((a, b) => a.at.localeCompare(b.at));

    const resume = await this.db.resumes.findOne({ userId, kind: 'version', deletedAt: null, status: 'approved' }).sort({ isDefault: -1, updatedAt: -1 }).select('_id').lean();
    const app: any = job ? await this.db.applications.findOne({ userId, jobId: job._id, appliedAt: { $ne: null } }).select('_id').lean() : null;

    const facts: MessageFacts = {
      me: { name: p.fullName ?? null, headline: p.headline ?? null, years: years || null, email: p.email ?? null, phone: p.phone ?? null },
      skills,
      projects,
      links,
      recipient,
      job: job ? { title: job.title, company: job.company ?? null, url: job.url ?? null, freelance: job.employmentType === 'freelance' } : null,
      thread: thread.slice(-10),
      evidence: [block.text, ...Object.values(L)].join('\n'),
      resumeAvailable: !!resume,
      applied: !!app,
      extra: c.extraContext ?? null,
    };
    return { facts, channel, job, rec, profileText: block.text };
  }

  /** `jobOverride`: a project the user entered by hand (freelance pipeline) when there is no stored job. */
  async compose(userId: string, input: z.infer<typeof composeSchema>, jobOverride?: MessageFacts['job']) {
    const def = messageType(input.type)!;
    const { facts, channel, job, rec, profileText } = await this.facts(userId, input);
    if (!facts.job && jobOverride) facts.job = jobOverride;
    const missing = missingFor(input.type, facts);
    if (missing) throw new BadRequestException({ message: missing, code: 'MISSING_CONTEXT' });

    let variants: DraftVariant[] = templateVariants(input.type, facts, channel);
    let generatedBy = 'template';
    let aiNote: string | null = null;
    if (input.useAi) {
      if (await this.ai.canRun(userId, true)) {
        try {
          const r = await this.ai.structured(userId, { task: 'outreach', prompt: 'message_variants', containsPersonalData: true, temperature: 0.5, maxTokens: 1800, messages: messageVariantsPrompt(def, channel, facts, profileText, job?.description?.slice(0, 2500)) }, messageVariantsSchema);
          const byV = new Map(r.data.variants.map((v) => [v.variant, v]));
          if (MESSAGE_VARIANTS.every((v) => byV.has(v))) {
            variants = MESSAGE_VARIANTS.map((v) => {
              const x = byV.get(v)!;
              return { variant: v, subject: channel === 'email' ? (x.subject?.trim() || variants.find((t) => t.variant === v)!.subject) : null, body: x.body.trim(), why: x.why || '' };
            });
            generatedBy = `llm:${r.response.providerId}`;
          } else aiNote = 'The model did not return all three variants; showing templates.';
        } catch (e) {
          aiNote = `The model could not write this message (${(e as Error).message.slice(0, 120)}); showing templates built from your profile.`;
          this.log.warn(aiNote);
        }
      } else aiNote = 'No AI provider is allowed to see personal data, so these drafts come from templates built from your profile.';
    }

    const sentToday = await this.db.outreach.countDocuments({ userId, status: 'sent', sentAt: { $gte: new Date(Date.now() - 86400_000) } });
    const warnings: string[] = [];
    if (sentToday >= OUTREACH_DAILY_SOFT_LIMIT) warnings.push(`You have sent ${sentToday} messages in the last 24 hours. Slow down to avoid looking like spam.`);
    if (input.type === 'follow_up') {
      const last = facts.thread[facts.thread.length - 1];
      if (last?.direction === 'inbound') warnings.push('They replied last. Answer their message rather than sending a generic follow-up.');
      else if (last && Date.now() - Date.parse(last.at) < 5 * 86400_000) warnings.push(`Your last message was on ${last.at.slice(0, 10)}. Wait about a week before following up.`);
    }
    if (!facts.recipient?.name && ['linkedin_recruiter', 'hiring_manager', 'founder'].includes(input.type)) warnings.push('No recipient name on record, so the drafts use a neutral greeting. Add the person in the Recruiter CRM to personalise it.');

    const gmail = await this.email.status(userId);
    const toEmail = facts.recipient?.email ?? null;
    return {
      type: def,
      channel,
      generatedBy,
      aiNote,
      warnings,
      recipient: facts.recipient,
      job: job ? { id: String(job._id), title: job.title, company: job.company, url: job.url } : facts.job,
      used: { skills: facts.skills, projects: facts.projects.map((x) => x.name), links: facts.links, thread: facts.thread.length, resumeAvailable: facts.resumeAvailable, applied: facts.applied },
      variants: variants.map((v) => ({ ...v, issues: checkMessage(v, facts, channel, def) })),
      // How the user can send it: Gmail (with approval) only for email with a known address and a connected account.
      send:
        channel === 'email'
          ? { via: gmail.connected && toEmail ? 'gmail' : 'copy', to: toEmail, reason: !toEmail ? 'No email address on record for this recipient.' : !gmail.connected ? 'Gmail is not connected; copy the email into your own client.' : null }
          : { via: 'copy', to: null, openUrl: channel.startsWith('linkedin') ? (rec?.linkedinUrl ?? null) : (job?.url ?? null), reason: channel.startsWith('linkedin') ? 'CareerOS never sends LinkedIn messages. Copy it and send it yourself on LinkedIn.' : 'Paste it on the platform yourself.' },
    };
  }

  async check(userId: string, input: z.infer<typeof checkSchema>) {
    const { facts, channel } = await this.facts(userId, input);
    return { channel, issues: checkMessage({ subject: input.subject ?? null, body: input.body }, facts, channel, messageType(input.type)) };
  }

  /** Save the (possibly edited) variant as a draft in outreach_messages. */
  async saveDraft(userId: string, input: z.infer<typeof draftSchema>) {
    const { facts, channel, rec, job } = await this.facts(userId, input);
    const issues = checkMessage({ subject: input.subject ?? null, body: input.body }, facts, channel, messageType(input.type));
    const doc = await this.db.outreach.create({
      userId,
      channel,
      purpose: input.type,
      messageType: input.type,
      variant: input.variant,
      recruiterId: rec?._id,
      jobId: job?._id,
      recipient: channel === 'email' ? (facts.recipient?.email ?? null) : (rec?.linkedinUrl ?? null),
      recipientName: facts.recipient?.name ?? null,
      subject: channel === 'email' ? (input.subject ?? null) : null,
      body: input.body,
      status: 'draft',
      generatedBy: input.generatedBy ?? 'template',
      issues,
    });
    await this.audit.log({ userId, action: 'outreach.draft_saved', entity: 'outreach', entityId: String(doc._id), meta: { type: input.type, variant: input.variant, channel } });
    return { ...doc.toObject(), issues };
  }

  /**
   * Email drafts: open the central approval for exactly this email. The user approves on the confirmation
   * screen and the Email service sends it once; afterSent() marks the draft sent and logs it in the CRM.
   */
  async sendEmail(userId: string, id: string, input: z.infer<typeof sendSchema>, requestedBy: 'user' | 'ai' = 'user') {
    const o: any = await this.db.outreach.findOne({ _id: id, userId }).lean();
    if (!o) throw new NotFoundException('Message not found');
    if (o.channel !== 'email') throw new BadRequestException('Only email messages can be sent from CareerOS. Copy LinkedIn and other messages and send them yourself.');
    if (o.status === 'sent') throw new BadRequestException('This message was already sent.');
    if (o.status === 'discarded') throw new BadRequestException('This draft was discarded.');
    const type = (o.messageType ?? 'recruiter_email') as MessageTypeKey;
    const { facts } = await this.facts(userId, { type, channel: 'email', recruiterId: o.recruiterId ? String(o.recruiterId) : undefined, jobId: o.jobId ? String(o.jobId) : undefined });
    const to = facts.recipient?.email;
    if (!to) throw new BadRequestException('There is no email address on record for this recipient. Add it in the Recruiter CRM first.');
    const issues = checkMessage({ subject: o.subject, body: o.body }, facts, 'email', messageType(type));
    const errs = issues.filter((i) => i.level === 'error');
    if (errs.length) throw new BadRequestException({ message: `Fix the draft first: ${errs.map((e) => e.message).join(' ')}`, code: 'DRAFT_INVALID', issues });
    const st = await this.email.status(userId);
    if (!st.connected) throw new BadRequestException({ message: 'Connect Gmail in Accounts & Integrations to send from CareerOS, or copy the email into your own client.', code: 'GMAIL_NOT_CONNECTED' });
    let attachmentIds: string[] = [];
    if (input.attachResume) {
      const r: any = await this.db.resumes.findOne({ userId, kind: 'version', deletedAt: null, status: 'approved' }).sort({ isDefault: -1, updatedAt: -1 }).select('_id').lean();
      if (!r) throw new BadRequestException('No approved resume version to attach. Approve one in Resume Studio first.');
      attachmentIds = [`resume:${r._id}`];
    }
    const pv = await this.email.preview(userId, { to, subject: o.subject, body: o.body, attachmentIds, recruiterId: o.recruiterId ? String(o.recruiterId) : undefined, outreachId: String(o._id) } as any, requestedBy);
    await this.db.outreach.updateOne({ _id: o._id }, { $set: { recipient: to, approvedAt: null } });
    return { ...pv, warnings: issues.filter((i) => i.level === 'warning') };
  }
}

@ApiTags('messages')
@Controller('messages')
export class MessagesController {
  constructor(private readonly svc: MessagesService) {}
  @TokenScope('read')
  @Get('types')
  types(@CurrentUser() u: AuthUser) {
    return this.svc.types(u.id);
  }
  @TokenScope('prepare')
  @AgentTask('outreach', 'Draft a message')
  @Post('compose')
  compose(@CurrentUser() u: AuthUser, @Body(new ZodPipe(composeSchema)) b: z.infer<typeof composeSchema>) {
    return this.svc.compose(u.id, b);
  }
  @TokenScope('prepare')
  @Post('check')
  check(@CurrentUser() u: AuthUser, @Body(new ZodPipe(checkSchema)) b: z.infer<typeof checkSchema>) {
    return this.svc.check(u.id, b);
  }
  @TokenScope('prepare')
  @Post('drafts')
  save(@CurrentUser() u: AuthUser, @Body(new ZodPipe(draftSchema)) b: z.infer<typeof draftSchema>) {
    return this.svc.saveDraft(u.id, b);
  }
  @TokenScope('prepare')
  @Post('drafts/:id/send-email')
  send(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(sendSchema)) b: z.infer<typeof sendSchema>) {
    return this.svc.sendEmail(u.id, id, b, u.via === 'token' ? 'ai' : 'user');
  }
}

@Module({ imports: [AiModule, ProfileModule, MatchingModule, EmailModule], providers: [MessagesService], controllers: [MessagesController], exports: [MessagesService] })
export class MessagesModule {}
