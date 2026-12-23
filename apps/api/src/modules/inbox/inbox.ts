import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CHANNEL_LIMITS, checkMessage, suggestReplies, type MessageChannel, type MessageTypeKey } from '@careeros/ai';
import { annualRange } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe } from '../../common/common';
import { recordReceived } from '../../common/sent-log';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { CommunicationsModule, CommunicationsService, type Thread } from '../communications/communications';
import { EmailModule, EmailService } from '../email/email';
import { MessagesModule, MessagesService, OutreachService } from '../messages/messages';
import { ProfileModule, ProfileService } from '../profile/profile';
import { RecruitersModule, RecruitersService } from '../recruiters/recruiters';

const oid = z.string().regex(/^[a-f0-9]{24}$/);
const key = z.string().trim().regex(/^(?:[cajm]:[a-f0-9:]{24,60}|e:\S{3,200})$/, 'Unknown conversation');
const channel = z.enum(['email', 'linkedin_message', 'whatsapp', 'other']);
const threadQuery = z.object({ key });
const writeSchema = z.object({ key, channel, subject: z.string().trim().max(300).nullable().default(null), body: z.string().trim().min(1).max(20000), attachmentIds: z.array(z.string().max(60)).max(5).default([]) });
const receivedSchema = z.object({
  key: key.optional(),
  channel,
  text: z.string().trim().min(1).max(4000),
  at: z.string().datetime({ offset: true }).optional(),
  /** The person who wrote, when the conversation has no saved contact. */
  name: z.string().trim().min(1).max(160).optional(),
  company: z.string().trim().max(200).optional(),
  contactId: oid.optional(),
  applicationId: oid.optional(),
});
const VIEWS = { needs_reply: (t: Thread) => t.state === 'needs_reply', follow_up: (t: Thread) => t.state === 'follow_up', sent: (t: Thread) => t.items.some((i) => i.direction === 'outbound') };
const s = (v: unknown) => (v ? String(v) : undefined);

/**
 * Job-related conversations in one place. LinkedIn is never read or sent from here: the user writes down what they
 * received, and sends their own answer. Emails go out through the usual approval.
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly db: DbService,
    private readonly comms: CommunicationsService,
    private readonly messages: MessagesService,
    private readonly outreach: OutreachService,
    private readonly email: EmailService,
    private readonly profile: ProfileService,
    private readonly contacts: RecruitersService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string) {
    const [threads, gmail] = await Promise.all([this.comms.threads(userId), this.email.status(userId)]);
    const counts = Object.fromEntries(Object.entries(VIEWS).map(([k, f]) => [k, threads.filter(f).length])) as Record<keyof typeof VIEWS, number>;
    return { counts, threads: threads.slice(0, 300).map(({ items, ...t }) => ({ ...t, messages: items.length, sent: VIEWS.sent({ ...t, items }) })), total: threads.length, gmail: { connected: gmail.connected, reading: gmail.reading } };
  }

  private async thread(userId: string, k: string) {
    const t = (await this.comms.threads(userId)).find((x) => x.key === k);
    if (!t) throw new NotFoundException('Conversation not found');
    return t;
  }

  /** The records a message in this conversation may draw on. */
  private context(t: Thread, ch: MessageChannel) {
    return { type: 'recruiter_email' as MessageTypeKey, channel: ch, recruiterId: t.contact?.id, applicationId: t.application?.id, jobId: t.job?.id };
  }

  async get(userId: string, k: string) {
    const t = await this.thread(userId, k);
    const [draft, gmail, resumes]: any[] = await Promise.all([
      this.db.outreach.findOne({ userId, threadKey: k, status: { $in: ['draft', 'approved'] } }).sort({ updatedAt: -1 }).lean(),
      this.email.status(userId),
      this.db.resumes.find({ userId, kind: 'version', deletedAt: null, status: 'approved' }).select('name').sort({ isDefault: -1, updatedAt: -1 }).limit(10).lean(),
    ]);
    const dnc = !!t.contact?.doNotContact;
    return {
      ...t,
      canEmail: !!t.address && !dnc,
      gmail: { connected: gmail.connected, reading: gmail.reading },
      subject: this.subject(t),
      resumes: resumes.map((r: any) => ({ id: `resume:${r._id}`, name: r.name })),
      draft: draft ? { id: String(draft._id), channel: draft.channel, subject: draft.subject ?? null, body: draft.body } : null,
      suggestions: dnc ? [] : await this.suggest(userId, t),
      limits: CHANNEL_LIMITS,
    };
  }

  private subject(t: Thread) {
    const last = [...t.items].reverse().find((i) => i.channel === 'email' && i.subject)?.subject;
    return last ? (/^re:/i.test(last) ? last : `Re: ${last}`) : t.application || t.job ? `${(t.application ?? t.job)!.title}${t.company ? `, ${t.company}` : ''}` : '';
  }

  /** Answers to pick from: to what they asked, or a follow-up when it is the user's turn to ask. */
  private async suggest(userId: string, t: Thread) {
    const last = [...t.items].reverse().find((i) => i.status !== 'failed');
    if (t.state === 'needs_reply' && last) {
      const [{ facts }, job, p]: any[] = await Promise.all([
        this.messages.facts(userId, this.context(t, 'email')),
        t.job ? this.db.jobs.findOne({ _id: t.job.id, userId }).select('salaryText budget workMode').lean() : null,
        this.profile.get(userId),
      ]);
      return suggestReplies({
        name: t.contact?.name ?? (t.name !== t.company ? t.name : null), myName: facts.me.name, text: last.text, freelance: !!t.job?.freelance || t.category === 'client',
        city: p.location ? String(p.location).split(',')[0]!.trim() : null, years: facts.me.years, noticePeriodDays: p.preferences?.noticePeriodDays ?? null, expectedPay: annualRange(p.preferences ?? {}), rate: null,
        links: facts.links, resumeAvailable: facts.resumeAvailable, knows: { pay: !!(job?.salaryText || job?.budget), workMode: !!job?.workMode && job.workMode !== 'unknown' },
      });
    }
    if (t.state !== 'follow_up' && t.state !== 'waiting') return [];
    const ch: MessageChannel = t.channel === 'email' && t.address ? 'email' : 'linkedin_message';
    const r = await this.messages.compose(userId, { ...this.context(t, ch), type: 'follow_up', useAi: false }).catch(() => null);
    const label: Record<string, string> = { recommended: 'Friendly follow-up', concise: 'Short follow-up', formal: 'Formal follow-up' };
    return (r?.variants ?? []).filter((v) => label[v.variant]).map((v) => ({ key: v.variant, label: label[v.variant]!, body: v.body }));
  }

  /** Check a written answer and keep it as this conversation's draft. */
  private async keep(userId: string, b: z.infer<typeof writeSchema>, strict: boolean) {
    const t = await this.thread(userId, b.key);
    if (t.contact?.doNotContact) throw new BadRequestException('This contact is marked Do Not Contact.');
    const { facts } = await this.messages.facts(userId, this.context(t, b.channel));
    const subject = b.channel === 'email' ? b.subject?.trim() || this.subject(t) || null : null;
    const issues = checkMessage({ subject, body: b.body }, facts, b.channel);
    const errs = issues.filter((i) => i.level === 'error');
    if (strict && errs.length) throw new BadRequestException({ message: errs.map((e) => e.message).join(' '), code: 'DRAFT_INVALID', issues });
    const cur: any = await this.db.outreach.findOne({ userId, threadKey: b.key, status: { $in: ['draft', 'approved'] } }).sort({ updatedAt: -1 }).lean();
    if (cur && cur.channel === b.channel) {
      const same = cur.body === b.body && (cur.subject ?? null) === subject;
      const d: any = same ? cur : await this.outreach.update(userId, String(cur._id), { subject, body: b.body });
      await this.db.outreach.updateOne({ _id: d._id }, { $set: { issues, attachmentIds: b.attachmentIds } });
      return { t, issues, id: String(d._id), subject };
    }
    if (cur) await this.outreach.remove(userId, String(cur._id));
    const last = [...t.items].reverse().find((i) => i.outreachId);
    const d: any = await this.db.outreach.create({
      userId, threadKey: b.key, channel: b.channel, purpose: t.state === 'follow_up' ? 'follow_up' : 'reply', messageType: t.state === 'follow_up' ? 'follow_up' : 'reply', purposeText: t.state === 'follow_up' ? 'Follow-up' : 'Answer in a conversation',
      recruiterId: s(t.contact?.id), applicationId: s(t.application?.id), jobId: s(t.job?.id), recipient: b.channel === 'email' ? t.address : (t.contact?.linkedinUrl ?? null), recipientName: t.contact?.name ?? (last ? t.name : null),
      subject, body: b.body, status: 'draft', generatedBy: 'user', issues, attachmentIds: b.attachmentIds,
    });
    return { t, issues, id: String(d._id), subject };
  }

  async save(userId: string, b: z.infer<typeof writeSchema>) {
    const { id, issues } = await this.keep(userId, b, false);
    return { id, issues };
  }

  /** Email: opens the approval for exactly this answer, in the same Gmail conversation when one is known. */
  async send(userId: string, b: z.infer<typeof writeSchema>) {
    if (b.channel !== 'email') throw new BadRequestException('Only email can be sent from CareerOS. Copy LinkedIn messages and send them yourself.');
    await this.email.withinLimit(userId);
    const { t, id, subject, issues } = await this.keep(userId, b, true);
    if (!t.address) throw new BadRequestException('There is no email address for this person. Add it to the contact first.');
    if (!(await this.email.status(userId)).connected) throw new BadRequestException({ message: 'Connect Gmail in Accounts to send from CareerOS, or copy the text into your own mail app.', code: 'GMAIL_NOT_CONNECTED' });
    const g = [...t.items].reverse().find((i) => i.gmail)?.gmail;
    const inReplyTo = [...t.items].reverse().find((i) => i.gmail?.messageId && i.gmail.threadId === g?.threadId)?.gmail?.messageId ?? null;
    const pv = await this.email.preview(userId, { to: t.address, subject: subject ?? '', body: b.body, attachmentIds: b.attachmentIds, recruiterId: t.contact?.id, applicationId: t.application?.id, outreachId: id } as any, 'user', { thread: g ? { threadId: g.threadId, inReplyTo } : null });
    return { ...pv, draftId: id, warnings: issues.filter((i) => i.level === 'warning') };
  }

  /** The user copied the answer, sent it themselves, and says so. */
  async sentByHand(userId: string, b: z.infer<typeof writeSchema>) {
    const { id } = await this.keep(userId, b, true);
    await this.outreach.update(userId, id, { status: 'approved' });
    await this.outreach.markSent(userId, id);
    return { ok: true };
  }

  /** The user writes down a message they received. Without a saved contact it needs a name, or a message it answers. */
  async received(userId: string, b: z.infer<typeof receivedSchema>) {
    const at = b.at ? new Date(b.at) : new Date();
    if (+at > Date.now() + 60_000) throw new BadRequestException('The date cannot be in the future.');
    const t = b.key ? await this.thread(userId, b.key) : null;
    if (b.applicationId && !(await this.db.applications.exists({ _id: b.applicationId, userId, deletedAt: null }))) throw new NotFoundException('Application not found');
    const applicationId = b.applicationId ?? t?.application?.id;
    let contactId = t?.contact?.id ?? b.contactId;
    if (b.contactId && !(await this.db.recruiters.exists({ _id: b.contactId, userId, deletedAt: null }))) throw new NotFoundException('Contact not found');
    if (!contactId && b.name) {
      const company = b.company || t?.company || null;
      // Someone with this name at this company, or with this address, is the same person.
      const input: any = { name: b.name, company, email: b.channel === 'email' ? (t?.address ?? null) : null, category: t?.job?.freelance ? 'client' : 'recruiter', status: 'contacted' };
      const c: any = (await this.contacts.findDuplicates(userId, input))[0] ?? (await this.contacts.create(userId, input));
      contactId = String(c._id);
      // What was written before belongs to this person too.
      const ids = [...new Set((t?.items ?? []).map((i) => i.outreachId).filter(Boolean))];
      if (ids.length) await this.db.outreach.updateMany({ userId, _id: { $in: ids }, recruiterId: null }, { $set: { recruiterId: contactId } });
      if (applicationId) await this.db.applications.updateOne({ _id: applicationId, userId }, { $addToSet: { recruiterIds: contactId } });
    }
    if (!contactId) {
      const o = [...(t?.items ?? [])].reverse().find((i) => i.outreachId && i.direction === 'outbound')?.outreachId;
      const stored = o ? await this.db.outreach.updateOne({ _id: o, userId }, { $push: { replies: { at, body: b.text, channel: b.channel } } }) : null;
      if (stored?.matchedCount) await recordReceived(this.db, userId, { at, channel: b.channel, text: b.text, applicationId, outreachId: o });
      else throw new BadRequestException({ message: 'Give the name of the person who wrote to you.', code: 'NAME_NEEDED' });
    } else await recordReceived(this.db, userId, { at, channel: b.channel, text: b.text, recruiterId: contactId, applicationId });
    await this.audit.log({ userId, action: 'inbox.received', entity: 'contact', entityId: contactId, meta: { channel: b.channel } });
    const now = await this.comms.threads(userId);
    return { key: (contactId ? now.find((x) => x.key === `c:${contactId}`) : now.find((x) => x.key === b.key))?.key ?? b.key ?? null };
  }

  /** Nothing to do here: no answer is needed, or the planned follow-up is dropped. */
  async settle(userId: string, k: string) {
    const t = await this.thread(userId, k);
    if (t.state === 'needs_reply') await this.db.inboxMarks.updateOne({ userId, key: k }, { $set: { handledAt: new Date() } }, { upsert: true });
    else if (t.followUpAt) {
      if (t.contact) await this.db.recruiters.updateOne({ _id: t.contact.id, userId }, { $set: { nextFollowUpAt: null } });
      if (t.application) await this.db.applications.updateOne({ _id: t.application.id, userId, followUpAt: { $ne: null } }, { $set: { followUpAt: null }, $push: { activity: { at: new Date(), type: 'follow_up', note: 'No follow-up needed' } } });
    }
    return { ok: true };
  }
}

@ApiTags('inbox')
@Controller('inbox')
export class InboxController {
  constructor(private readonly svc: InboxService) {}
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Get('thread')
  get(@CurrentUser() u: AuthUser, @Query(new ZodPipe(threadQuery)) q: { key: string }) {
    return this.svc.get(u.id, q.key);
  }
  @Post('draft')
  save(@CurrentUser() u: AuthUser, @Body(new ZodPipe(writeSchema)) b: z.infer<typeof writeSchema>) {
    return this.svc.save(u.id, b);
  }
  @Post('send')
  send(@CurrentUser() u: AuthUser, @Body(new ZodPipe(writeSchema)) b: z.infer<typeof writeSchema>) {
    return this.svc.send(u.id, b);
  }
  @Post('sent')
  sent(@CurrentUser() u: AuthUser, @Body(new ZodPipe(writeSchema)) b: z.infer<typeof writeSchema>) {
    return this.svc.sentByHand(u.id, b);
  }
  @Post('received')
  received(@CurrentUser() u: AuthUser, @Body(new ZodPipe(receivedSchema)) b: z.infer<typeof receivedSchema>) {
    return this.svc.received(u.id, b);
  }
  @Post('settle')
  settle(@CurrentUser() u: AuthUser, @Body(new ZodPipe(threadQuery)) b: { key: string }) {
    return this.svc.settle(u.id, b.key);
  }
}

@Module({ imports: [CommunicationsModule, MessagesModule, EmailModule, ProfileModule, RecruitersModule], providers: [InboxService], controllers: [InboxController], exports: [InboxService] })
export class InboxModule {}
