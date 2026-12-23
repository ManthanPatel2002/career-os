import { BadRequestException, Body, Controller, Delete, Get, Injectable, Logger, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { MESSAGE_CHANNELS, MESSAGE_GROUPS, MESSAGE_TYPES, MESSAGE_TYPE_KEYS, MESSAGE_VARIANTS, TYPES_FOR_CONTACT, checkMessage, messagePurpose, messageType, messageVariantsPrompt, messageVariantsSchema, missingFor, sameCompany, templateVariants, variantsFor, type DraftVariant, type MessageChannel, type MessageFacts, type MessageTypeKey } from '@careeros/ai';
import { applyEmailFrom } from '@careeros/integrations';
import { RISK_LABELS, dayIn, laneOf, whatsappLink, interviewerNames, outreachGenerateSchema, outreachUpdateSchema, skillKey } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope } from '../../common/common';
import { recordSent } from '../../common/sent-log';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { ApplicationsModule, ApplicationsService } from '../applications/applications';
import { EmailModule, EmailService } from '../email/email';
import { MatchingModule, MatchingService } from '../matching/matching';
import { ProfileModule, ProfileService } from '../profile/profile';

const oid = z.string().regex(/^[a-f0-9]{24}$/);
const TRUSTED = ['verified', 'user'];
/** Messages per rolling 24 hours before CareerOS warns. It is a guard against mass messaging, not a platform limit. */
const DAILY_SOFT_LIMIT = 15;
const DAY = 86400_000;

const contextSchema = z.object({
  type: z.enum(MESSAGE_TYPE_KEYS),
  channel: z.enum(MESSAGE_CHANNELS).optional(),
  recruiterId: oid.optional(),
  jobId: oid.optional(),
  applicationId: oid.optional(),
  interviewId: oid.optional(),
  extraContext: z.string().max(1000).optional(),
});
export const composeSchema = contextSchema.extend({ useAi: z.boolean().default(true) });
const checkSchema = contextSchema.extend({ subject: z.string().max(300).nullable().optional(), body: z.string().max(20000) });
const draftSchema = checkSchema.extend({ variant: z.enum(MESSAGE_VARIANTS).default('recommended'), generatedBy: z.string().max(60).optional() });
const sendSchema = z.object({ attachResume: z.boolean().default(false), /** The resume the person chose. */ resumeId: oid.nullish() });

type Ctx = z.infer<typeof contextSchema>;
const LEAD_TYPES: string[] = ['lead_dm', 'post_comment'];
/** The name on a post, when it reads like a person's name and not like a user name. */
export const personName = (s?: string | null) => (s && /^\p{Lu}[\p{L}.'’-]*(?: \p{Lu}[\p{L}.'’-]*){1,3}$/u.test(s.trim()) ? s.trim() : null);
/** The LinkedIn page of the author, when the post gave one. */
const authorPage = (job: any): string | null => (/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(job?.authorUrl ?? '') ? job.authorUrl : null);
const bulkSchema = z.object({ jobIds: z.array(oid).min(1).max(10) });

interface Gathered {
  facts: MessageFacts;
  channel: MessageChannel;
  job: any;
  rec: any;
  app: any;
  interview: any;
  profileText: string;
}

/**
 * Message generator. Drafts are built only from confirmed profile items, the contact and interview the user recorded, the
 * job as published and the logged conversation. Nothing is sent from here: email goes through the central approval
 * (email.send), and LinkedIn or other messages are copied and sent by the user.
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
    return { types: MESSAGE_TYPES, groups: MESSAGE_GROUPS, variants: MESSAGE_VARIANTS, forContact: TYPES_FOR_CONTACT, gmailConnected: !!st.connected };
  }

  /** The chosen interview, or the one that fits the chosen job or application: the latest held, or the next one ahead. */
  private async interviewFor(userId: string, c: Ctx) {
    if (c.interviewId) {
      const i: any = await this.db.interviews.findOne({ _id: c.interviewId, userId }).lean();
      if (!i) throw new NotFoundException('Interview not found');
      return i;
    }
    const needs = messageType(c.type)!.needs;
    const upcoming = needs.includes('interview_upcoming');
    if (!upcoming && !needs.includes('interview_held') && !needs.includes('moment')) return null;
    if (!c.jobId && !c.applicationId) return null;
    const or = [c.jobId && { jobId: c.jobId }, c.applicationId && { applicationId: c.applicationId }].filter(Boolean) as object[];
    const now = new Date();
    return (await this.db.interviews.findOne({ userId, $or: or, outcome: { $ne: 'cancelled' }, scheduledAt: upcoming ? { $gte: now } : { $lt: now } }).sort({ scheduledAt: upcoming ? 1 : -1 }).lean()) as any;
  }

  /** The one contact among the people the user wrote down as interviewers. With several matches the user chooses. */
  private async contactFromInterview(userId: string, interview: any) {
    const names = interviewerNames(interview?.interviewers);
    if (!names.length) return null;
    const found: any[] = await this.db.recruiters.find({ userId, deletedAt: null, status: { $ne: 'do_not_contact' }, name: { $in: names } }).collation({ locale: 'en', strength: 2 }).limit(5).lean();
    const here = found.filter((r) => !interview.company || !r.company || sameCompany(r.company, interview.company));
    return here.length === 1 ? here[0] : null;
  }

  /** Everything a message may say, gathered from records the user owns. */
  async facts(userId: string, c: Ctx): Promise<Gathered> {
    const def = messageType(c.type)!;
    const channel: MessageChannel = c.channel && def.channels.includes(c.channel) ? c.channel : def.channels[0];
    const interview: any = await this.interviewFor(userId, c);
    const rec: any = c.recruiterId ? await this.db.recruiters.findOne({ _id: c.recruiterId, userId, deletedAt: null }).lean() : await this.contactFromInterview(userId, interview);
    if (c.recruiterId && !rec) throw new NotFoundException('Contact not found');
    if (rec?.status === 'do_not_contact') throw new BadRequestException('This contact is marked Do Not Contact.');
    const appId = c.applicationId ?? interview?.applicationId;
    let app: any = appId ? await this.db.applications.findOne({ _id: appId, userId, deletedAt: null }).lean() : null;
    if (c.applicationId && !app) throw new NotFoundException('Application not found');
    const jobId = c.jobId ?? interview?.jobId ?? app?.jobId;
    const job: any = jobId ? await this.db.jobs.findOne({ _id: jobId, userId }).lean() : null;
    if (c.jobId && !job) throw new NotFoundException('Job not found');
    if (!app && job) app = await this.db.applications.findOne({ userId, jobId: job._id, deletedAt: null }).sort({ appliedAt: -1, updatedAt: -1 }).lean();

    const p: any = await this.profile.get(userId);
    const years = await this.profile.totalYears(userId, p);
    const items: any[] = (await this.profile.listItems(userId)).filter((i: any) => TRUSTED.includes(i.verification) && i.inApplications !== false);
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
    const matched = skills.length > 0;
    if (!matched) skills = items.filter((i) => i.type === 'skill').slice(0, 4).map((s) => s.title);
    if (!projects.length) projects = items.filter((i) => i.type === 'project').slice(0, 1).map(projOf);
    // Vault results that use the same skills come first.
    const want = new Set(skills.map(skillKey));
    const overlap = (a: any) => (a.skills ?? []).filter((s: string) => want.has(skillKey(s))).length;
    const achievements = (await this.profile.usableAchievements(userId)).map((a) => ({ a, n: overlap(a) })).sort((x, y) => y.n - x.n).slice(0, 2).map((x) => x.a.title as string);

    const L = p.links ?? {};
    const links = [
      L.linkedin && { label: 'LinkedIn', url: L.linkedin },
      L.github && { label: 'GitHub', url: L.github },
      L.portfolio && { label: 'Portfolio', url: L.portfolio },
      L.website && L.website !== L.portfolio && { label: 'Website', url: L.website },
    ].filter(Boolean) as MessageFacts['links'];

    const jobEmail = job?.contactEmail ? { email: job.contactEmail as string } : job ? applyEmailFrom(job) : null;
    const target = job ?? app ?? (interview?.title || interview?.company ? interview : null);
    const interviewers = interviewerNames(interview?.interviewers);
    const recipient: MessageFacts['recipient'] = rec
      ? { name: rec.name ?? null, role: rec.role ?? null, company: rec.company ?? null, email: rec.email ?? null, profileUrl: rec.linkedinUrl ?? null, category: rec.category ?? null }
      : target
        ? { name: interviewers.length === 1 ? interviewers[0] : LEAD_TYPES.includes(c.type) || job?.origin === 'post' ? personName(job?.authorName) : null, role: null, company: target.company ?? null, email: jobEmail?.email ?? null, profileUrl: authorPage(job), category: null }
        : null;

    // Conversation history: what the contact's log holds (by hand, marked as sent, Gmail sends) plus sent messages for this job.
    const thread: MessageFacts['thread'] = [];
    for (const cm of rec?.communications ?? []) if (cm.occurredAt) thread.push({ at: new Date(cm.occurredAt).toISOString(), direction: cm.direction === 'inbound' ? 'inbound' : 'outbound', channel: cm.channel ?? 'other', summary: String(cm.summary ?? '').slice(0, 300) });
    if (!rec && (job || app)) {
      const or = [job && { jobId: job._id }, app && { applicationId: app._id }].filter(Boolean) as object[];
      const sent: any[] = await this.db.outreach.find({ userId, $or: or, status: { $in: ['sent', 'replied'] } }).sort({ sentAt: 1 }).limit(20).lean();
      for (const o of sent) thread.push({ at: new Date(o.sentAt ?? o.updatedAt).toISOString(), direction: 'outbound', channel: o.channel, summary: `${o.subject ? `${o.subject}: ` : ''}${o.body}`.slice(0, 300) });
    }
    thread.sort((a, b) => a.at.localeCompare(b.at));

    const resume = await this.db.resumes.findOne({ userId, kind: 'version', deletedAt: null, status: 'approved' }).sort({ isDefault: -1, updatedAt: -1 }).select('_id').lean();

    const facts: MessageFacts = {
      me: { name: p.fullName ?? null, headline: p.headline ?? null, years: years || null, email: p.email ?? null, phone: p.phone ?? null },
      skills,
      projects,
      achievements,
      links,
      recipient,
      job: target?.title ? { title: target.title, company: target.company ?? null, url: target.url ?? null, freelance: job?.employmentType === 'freelance' } : null,
      interview: interview?.scheduledAt
        ? { type: interview.type, title: interview.title ?? null, company: interview.company ?? null, at: new Date(interview.scheduledAt).toISOString(), durationMinutes: interview.durationMinutes ?? null, hasPlace: !!(interview.meetingUrl || interview.location), interviewers, held: interview.outcome !== 'cancelled' && new Date(interview.scheduledAt).getTime() < Date.now() }
        : null,
      thread: thread.slice(-10),
      evidence: [block.text, ...Object.values(L)].join('\n'),
      resumeAvailable: !!resume,
      applied: !!app?.appliedAt,
      appliedAt: app?.appliedAt ? new Date(app.appliedAt).toISOString() : null,
      extra: c.extraContext ?? null,
      timeZone: await this.db.timeZone(userId),
    };
    return { facts, channel, job, rec, app, interview, profileText: block.text };
  }

  /** `jobOverride`: a project the user entered by hand (freelance pipeline) when there is no stored job. */
  async compose(userId: string, input: z.infer<typeof composeSchema>, jobOverride?: MessageFacts['job']) {
    const def = messageType(input.type)!;
    const { facts, channel, job, rec, app, interview, profileText } = await this.facts(userId, input);
    if (!facts.job && jobOverride) facts.job = jobOverride;
    if (interview?.outcome === 'cancelled' && def.group === 'interview') throw new BadRequestException({ message: 'This interview is marked as cancelled.', code: 'MISSING_CONTEXT' });
    const missing = missingFor(input.type, facts);
    if (missing) throw new BadRequestException({ message: missing, code: 'MISSING_CONTEXT' });

    const wanted = variantsFor(channel);
    let variants: DraftVariant[] = templateVariants(input.type, facts, channel);
    let generatedBy = 'template';
    let aiNote: string | null = null;
    if (input.useAi) {
      if (await this.ai.canRun(userId, true)) {
        try {
          const r = await this.ai.structured(userId, { task: 'outreach', prompt: 'message_variants', containsPersonalData: true, temperature: 0.5, maxTokens: 2600, messages: messageVariantsPrompt(def, channel, facts, profileText, job?.description?.slice(0, 2500)) }, messageVariantsSchema);
          const byV = new Map(r.data.variants.map((v) => [v.variant, v]));
          if (wanted.every((v) => byV.has(v))) {
            variants = wanted.map((v) => {
              const x = byV.get(v)!;
              return { variant: v, subject: channel === 'email' ? (x.subject?.trim() || variants.find((t) => t.variant === v)!.subject) : null, body: x.body.trim(), why: x.why || '' };
            });
            generatedBy = `llm:${r.response.providerId}`;
          } else aiNote = 'The model did not return every version; showing templates.';
        } catch (e) {
          aiNote = `The model could not write this message (${(e as Error).message.slice(0, 120)}); showing templates built from your profile.`;
          this.log.warn(aiNote);
        }
      } else aiNote = 'No AI provider is allowed to see personal data, so these drafts come from templates built from your profile.';
    }

    const gmail = await this.email.status(userId);
    const toEmail = facts.recipient?.email ?? null;
    return {
      type: def,
      purpose: messagePurpose(input.type, facts),
      channel,
      generatedBy,
      aiNote,
      warnings: await this.warnings(userId, input.type, facts, variants, interview, job),
      recipient: facts.recipient,
      contact: rec ? { id: String(rec._id), name: rec.name } : null,
      job: job ? { id: String(job._id), title: job.title, company: job.company, url: job.url } : facts.job,
      application: app ? { id: String(app._id), title: app.title, company: app.company, status: app.status } : null,
      interview: facts.interview ? { id: String(interview._id), ...facts.interview } : null,
      used: { skills: facts.skills, projects: facts.projects.map((x) => x.name), achievements: facts.achievements ?? [], links: facts.links, thread: facts.thread.length, resumeAvailable: facts.resumeAvailable, applied: facts.applied },
      variants: variants.map((v) => ({ ...v, issues: checkMessage(v, facts, channel, def) })),
      // How the user can send it: Gmail (with approval) only for email with a known address and a connected account.
      send:
        channel === 'email'
          ? { via: gmail.connected && toEmail ? 'gmail' : 'copy', to: toEmail, reason: !toEmail ? 'No email address on record for this recipient.' : !gmail.connected ? 'Gmail is not connected; copy the email into your own client.' : null }
          : { via: 'copy', to: null, openUrl: channel === 'whatsapp' ? whatsappLink(rec?.phone ?? job?.contactPhone) : channel.startsWith('linkedin') ? (rec?.linkedinUrl ?? authorPage(job)) : (job?.url ?? null), reason: channel === 'whatsapp' ? 'CareerOS never sends WhatsApp messages. Copy it and send it yourself.' : channel.startsWith('linkedin') ? 'CareerOS never sends LinkedIn messages. Copy it and send it yourself on LinkedIn.' : 'Paste it on the platform yourself.' },
    };
  }

  /** Reasons to wait, or to change something, before sending. */
  private async warnings(userId: string, type: MessageTypeKey, f: MessageFacts, variants: DraftVariant[], interview: any, job?: any): Promise<string[]> {
    const out: string[] = [];
    if (['suspicious', 'high'].includes(job?.riskLevel) && job.trust?.own?.verdict !== 'real') out.push(`This opening is marked “${RISK_LABELS[job.riskLevel as 'high']}”. Read the reasons on its page first, and send no documents, money or ID.`);
    const tz = await this.db.timeZone(userId);
    const sentToday = await this.db.outreach.countDocuments({ userId, status: 'sent', sentAt: { $gte: new Date(Date.now() - DAY) } });
    if (sentToday >= DAILY_SOFT_LIMIT) out.push(`You have sent ${sentToday} messages in the last 24 hours. Slow down to avoid looking like spam.`);
    const last = f.thread[f.thread.length - 1];
    if (type === 'follow_up') {
      if (last?.direction === 'inbound') out.push('They replied last. Answer their message rather than sending a generic follow-up.');
      else if (last && Date.now() - Date.parse(last.at) < 5 * DAY) out.push(`Your last message was on ${dayIn(tz, last.at)}. Wait about a week before following up.`);
      else if (!last && f.appliedAt && Date.now() - Date.parse(f.appliedAt) < 5 * DAY) out.push(`You applied on ${dayIn(tz, f.appliedAt)}. Wait about a week before following up.`);
    }
    if (type === 'interview_follow_up' && f.interview) {
      if (Date.now() - Date.parse(f.interview.at) < 4 * DAY) out.push('The interview was less than four days ago. Unless they named a date, give them about a week.');
      if (interview?.outcome === 'failed') out.push('You recorded this interview as failed. A thank-you note may fit better than asking for the next step.');
    }
    if (interview && ['thank_you', 'interview_follow_up'].includes(type)) {
      const done: any = await this.db.outreach.findOne({ userId, interviewId: interview._id, messageType: type, status: { $in: ['sent', 'replied'] } }).select('sentAt').lean();
      if (done) out.push(`You already sent ${type === 'thank_you' ? 'a thank-you' : 'a follow-up'} for this interview on ${dayIn(tz, done.sentAt)}.`);
    }
    if (type === 'referral_request' && !f.thread.length && !['colleague', 'mentor', 'collaborator'].includes(f.recipient?.category ?? '')) out.push('There is no conversation on record with this person. A referral request works better after you have been in touch; a networking message is a gentler start.');
    if (!f.recipient?.name && ['linkedin_recruiter', 'hiring_manager', 'founder', 'thank_you'].includes(type)) out.push('No recipient name on record, so the drafts use a neutral greeting. Add the person to your contacts to personalise it.');
    const own = f.extra?.trim();
    if (own && variants.some((v) => !v.body.includes(own.replace(/[.!?]$/, '')))) out.push('Your own words are not in every version, because of the length limit or because the model rephrased them.');
    return out;
  }

  async check(userId: string, input: z.infer<typeof checkSchema>) {
    const { facts, channel } = await this.facts(userId, input);
    return { channel, issues: checkMessage({ subject: input.subject ?? null, body: input.body }, facts, channel, messageType(input.type)) };
  }

  /** Save the (possibly edited) version as a draft in outreach_messages. */
  async saveDraft(userId: string, input: z.infer<typeof draftSchema>, storeAs?: MessageChannel) {
    const { facts, channel: ch, rec, job, app, interview } = await this.facts(userId, input);
    const channel = storeAs ?? ch;
    const issues = checkMessage({ subject: input.subject ?? null, body: input.body }, facts, channel, messageType(input.type));
    const doc = await this.db.outreach.create({
      userId,
      channel,
      purpose: input.type,
      messageType: input.type,
      variant: input.variant,
      purposeText: messagePurpose(input.type, facts),
      recruiterId: rec?._id,
      jobId: job?._id,
      applicationId: app?._id,
      interviewId: interview?._id,
      recipient: channel === 'email' ? (facts.recipient?.email ?? null) : channel === 'whatsapp' ? whatsappLink(rec?.phone ?? job?.contactPhone) : (rec?.linkedinUrl ?? authorPage(job)),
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

  /** What a saved draft was written from, to check it again later. */
  private contextOf(o: any): Ctx {
    const s = (v: unknown) => (v ? String(v) : undefined);
    return { type: (messageType(o.messageType) ? o.messageType : 'recruiter_email') as MessageTypeKey, channel: o.channel, recruiterId: s(o.recruiterId), jobId: s(o.jobId), applicationId: s(o.applicationId), interviewId: s(o.interviewId) };
  }

  async checkDraft(userId: string, o: { subject?: string | null; body: string }) {
    const { facts } = await this.facts(userId, this.contextOf(o));
    return checkMessage(o, facts, (o as any).channel, messageType((o as any).messageType));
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
    const ctx = this.contextOf(o);
    const { facts, app, rec } = await this.facts(userId, ctx);
    const to = facts.recipient?.email;
    if (!to) throw new BadRequestException('There is no email address on record for this recipient. Add it to the contact first.');
    const issues = checkMessage({ subject: o.subject, body: o.body }, facts, 'email', messageType(ctx.type));
    const errs = issues.filter((i) => i.level === 'error');
    if (errs.length) throw new BadRequestException({ message: `Fix the draft first: ${errs.map((e) => e.message).join(' ')}`, code: 'DRAFT_INVALID', issues });
    const st = await this.email.status(userId);
    if (!st.connected) throw new BadRequestException({ message: 'Connect Gmail in Accounts & Integrations to send from CareerOS, or copy the email into your own client.', code: 'GMAIL_NOT_CONNECTED' });
    let attachmentIds: string[] = [];
    if (input.resumeId) {
      const r: any = await this.db.resumes.findOne({ _id: input.resumeId, userId, kind: 'version', deletedAt: null }).select('status').lean();
      if (!r) throw new BadRequestException('Resume not found');
      if (r.status !== 'approved') throw new BadRequestException('Approve this resume before you attach it.');
      attachmentIds = [`resume:${input.resumeId}`];
    } else if (input.attachResume) {
      const r: any = await this.db.resumes.findOne({ userId, kind: 'version', deletedAt: null, status: 'approved' }).sort({ isDefault: -1, updatedAt: -1 }).select('_id').lean();
      if (!r) throw new BadRequestException('No approved resume version to attach. Approve one in Resume Studio first.');
      attachmentIds = [`resume:${r._id}`];
    }
    const pv = await this.email.preview(userId, { to, subject: o.subject, body: o.body, attachmentIds, recruiterId: rec ? String(rec._id) : undefined, applicationId: app ? String(app._id) : undefined, outreachId: String(o._id) } as any, requestedBy);
    await this.db.outreach.updateOne({ _id: o._id }, { $set: { recipient: to, approvedAt: null } });
    return { ...pv, warnings: issues.filter((i) => i.level === 'warning') };
  }
}

/** Which generator type serves the older purpose + channel choice of `/outreach/generate` and the Application Assistant. */
function typeFor(purpose: string, channel: string, hasJob: boolean): MessageTypeKey {
  if (channel === 'linkedin_connection') return 'connection_note';
  if (purpose === 'follow_up') return 'follow_up';
  if (purpose === 'thank_you') return 'thank_you';
  if (purpose === 'freelance_pitch') return 'freelance_proposal';
  if (purpose === 'application' && hasJob) return 'job_specific';
  return channel === 'email' ? 'recruiter_email' : 'linkedin_recruiter';
}

/** Saved messages: drafts, edits with their history, and what the user sent. */
@Injectable()
export class OutreachService {
  constructor(
    private readonly db: DbService,
    private readonly messages: MessagesService,
    private readonly audit: AuditService,
    private readonly applications: ApplicationsService,
    private readonly email: EmailService,
  ) {}

  /** One-step draft: the recommended version, saved. */
  async generate(userId: string, input: z.infer<typeof outreachGenerateSchema>) {
    const type = typeFor(input.purpose, input.channel, !!input.jobId);
    const ctx = { type, channel: input.channel, recruiterId: input.recruiterId ?? undefined, jobId: input.jobId ?? undefined, extraContext: input.extraContext?.slice(0, 1000) ?? undefined };
    const r = await this.messages.compose(userId, { ...ctx, useAi: true });
    const v = r.variants[0];
    const doc = await this.messages.saveDraft(userId, { ...ctx, subject: v.subject, body: v.body, variant: 'recommended', generatedBy: r.generatedBy }, input.channel);
    return { ...doc, warnings: r.warnings };
  }

  /**
   * One application and one draft per job, written from templates. Nothing is sent: each draft waits for the user.
   * A job that already has a message keeps it.
   */
  async draftForJobs(userId: string, jobIds: string[]) {
    const jobs: any[] = await this.db.jobs.find({ _id: { $in: jobIds }, userId }).select('title company kind locationTier').lean();
    const results: Array<{ jobId: string; title: string; state: 'drafted' | 'exists' | 'failed'; note: string | null; draftId: string | null; applicationId: string | null }> = [];
    for (const id of [...new Set(jobIds)]) {
      const job = jobs.find((j) => String(j._id) === id);
      if (!job) continue;
      const base = { jobId: id, title: job.title as string };
      const lead = laneOf(job) === 'freelance';
      try {
        const app: any = lead ? null : ((await this.db.applications.findOne({ userId, jobId: id, deletedAt: null }).lean()) ?? (await this.applications.fromJob(userId, id)));
        const applicationId = app ? String(app._id) : null;
        const old: any = await this.db.outreach.findOne({ userId, jobId: id, status: { $ne: 'discarded' } }).sort({ createdAt: -1 }).lean();
        if (old) {
          results.push({ ...base, state: 'exists', note: old.status === 'sent' ? 'You already sent a message.' : 'A draft is already waiting.', draftId: String(old._id), applicationId });
          continue;
        }
        const { facts } = await this.messages.facts(userId, { type: 'recruiter_email', jobId: id });
        const ctx = { type: (lead ? 'lead_dm' : facts.recipient?.email ? 'recruiter_email' : 'job_specific') as MessageTypeKey, channel: (facts.recipient?.email ? 'email' : 'linkedin_message') as MessageChannel, jobId: id, applicationId: applicationId ?? undefined };
        const r = await this.messages.compose(userId, { ...ctx, useAi: false });
        const v = r.variants[0]!;
        const doc: any = await this.messages.saveDraft(userId, { ...ctx, subject: v.subject, body: v.body, variant: v.variant, generatedBy: 'template' });
        results.push({ ...base, state: 'drafted', note: null, draftId: String(doc._id), applicationId });
      } catch (e) {
        results.push({ ...base, state: 'failed', note: (e as Error).message.slice(0, 200), draftId: null, applicationId: null });
      }
    }
    return { results, drafted: results.filter((r) => r.state === 'drafted').length };
  }

  async list(userId: string, q: z.infer<typeof outreachListQuery>) {
    const f: Record<string, unknown> = { userId };
    if (q.status) f.status = q.status;
    if (q.channel) f.channel = q.channel;
    for (const k of ['recruiterId', 'applicationId', 'interviewId', 'jobId'] as const) if (q[k]) f[k] = q[k];
    return this.db.outreach.find(f).sort({ createdAt: -1 }).limit(200).lean();
  }

  /** An approval or a planned email holds the text the user saw. When the draft changes, both end. */
  private async endRequests(userId: string, id: string, reason: string) {
    await this.email.endSchedule(userId, { outreachId: id }, 'changed', reason);
    await this.email.endPending(userId, id, reason);
  }

  async update(userId: string, id: string, input: z.infer<typeof outreachUpdateSchema>) {
    const cur: any = await this.db.outreach.findOne({ _id: id, userId }).lean();
    if (!cur) throw new NotFoundException('Message not found');
    const edited = (input.body !== undefined && input.body !== cur.body) || (input.subject !== undefined && (input.subject ?? null) !== (cur.subject ?? null));
    if (cur.status === 'sent' && edited) throw new BadRequestException('Sent messages cannot be edited');
    if (input.status === 'sent') throw new BadRequestException('Use the mark-sent action after you send it yourself (or the Email page for Gmail).');
    const set: Record<string, unknown> = { ...input };
    if (input.status === 'approved') set.approvedAt = new Date();
    if (edited) {
      await this.endRequests(userId, id, 'You changed the draft after this request was made.');
      if (cur.status === 'approved') set.status = 'draft'; // edits require re-approval
      set.issues = await this.messages.checkDraft(userId, { ...cur, ...input }).catch(() => cur.issues);
    }
    return this.db.outreach.findOneAndUpdate({ _id: id, userId }, { $set: set, ...(edited ? { $push: { revisions: { $each: [{ at: new Date(), subject: cur.subject, body: cur.body }], $slice: -20 } } } : {}) }, { new: true }).lean();
  }

  /**
   * LinkedIn and other channels are manual: the user copies the approved message, sends it themselves,
   * then confirms here. CareerOS never sends LinkedIn messages.
   */
  async markSent(userId: string, id: string) {
    const cur: any = await this.db.outreach.findOne({ _id: id, userId }).lean();
    if (!cur) throw new NotFoundException('Message not found');
    if (cur.status !== 'approved') throw new BadRequestException('Approve the message before marking it as sent.');
    await this.endRequests(userId, id, 'You sent this message yourself.');
    const now = new Date();
    const m = await this.db.outreach.findOneAndUpdate({ _id: id, userId, status: 'approved' }, { status: 'sent', sentAt: now, sentVia: 'manual' }, { new: true }).lean();
    if (!m) throw new BadRequestException('This message was already marked as sent.');
    await recordSent(this.db, userId, { at: now, channel: cur.channel, summary: (cur.subject ? `${cur.subject}: ` : '') + cur.body, to: cur.recipientName, recruiterId: cur.recruiterId, applicationId: cur.applicationId, outreachId: cur._id });
    await this.audit.log({ userId, action: 'outreach.mark_sent', entity: 'outreach', entityId: id, meta: { channel: cur.channel } });
    return m;
  }

  async remove(userId: string, id: string) {
    const r = await this.db.outreach.updateOne({ _id: id, userId, status: { $nin: ['sent', 'replied'] } }, { status: 'discarded' });
    if (r.modifiedCount) await this.endRequests(userId, id, 'You discarded the draft.');
    return { ok: true };
  }
}

const outreachListQuery = z.object({ status: z.string().max(20).optional(), channel: z.enum(MESSAGE_CHANNELS).optional(), recruiterId: oid.optional(), applicationId: oid.optional(), interviewId: oid.optional(), jobId: oid.optional() });

@ApiTags('outreach')
@Controller('outreach')
export class OutreachController {
  constructor(private readonly svc: OutreachService) {}
  @Post('bulk')
  bulk(@CurrentUser() u: AuthUser, @Body(new ZodPipe(bulkSchema)) b: z.infer<typeof bulkSchema>) {
    return this.svc.draftForJobs(u.id, b.jobIds);
  }
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(outreachListQuery)) q: z.infer<typeof outreachListQuery>) {
    return this.svc.list(u.id, q);
  }
  @AgentTask('outreach', 'Draft an outreach message')
  @Post('generate')
  generate(@CurrentUser() u: AuthUser, @Body(new ZodPipe(outreachGenerateSchema)) b: z.infer<typeof outreachGenerateSchema>) {
    return this.svc.generate(u.id, b);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(outreachUpdateSchema)) b: z.infer<typeof outreachUpdateSchema>) {
    return this.svc.update(u.id, id, b);
  }
  @Post(':id/mark-sent')
  markSent(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.markSent(u.id, id);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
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

@Module({ imports: [AiModule, ApplicationsModule, ProfileModule, MatchingModule, EmailModule], providers: [MessagesService, OutreachService], controllers: [MessagesController, OutreachController], exports: [MessagesService, OutreachService] })
export class MessagesModule {}
