import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { outreachPrompt } from '@careeros/ai';
import { CONTACT_CATEGORIES, RECRUITER_STATUSES, communicationSchema, normalizeCompany, outreachGenerateSchema, outreachUpdateSchema, paginationSchema, recruiterSchema, recruiterUpdateSchema } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, escapeRegex, paged, parseSort, toDate } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { AiModule, AiService } from '../ai/ai';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { ProfileModule, ProfileService } from '../profile/profile';

type RecruiterInput = z.infer<typeof recruiterSchema>;
const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const normLinkedin = (u?: string | null) => (u ? u.toLowerCase().replace(/^https?:\/\/(www\.|in\.)?/, '').replace(/\/+$/, '').split('?')[0] : null);

/** Messages per rolling 24h before CareerOS warns (manual sending only; this is a self-imposed guard). */
export const OUTREACH_DAILY_SOFT_LIMIT = 15;
export const CHANNEL_LIMITS: Record<string, number> = { linkedin_connection: 300, linkedin_message: 1900, email: 20000, other: 5000 };

@Injectable()
export class RecruitersService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly kb: KnowledgeService,
  ) {}

  async findDuplicates(userId: string, r: Partial<RecruiterInput>, excludeId?: string) {
    const or: any[] = [];
    if (r.email) or.push({ email: r.email.toLowerCase() });
    if (r.linkedinUrl) or.push({ linkedinNorm: normLinkedin(r.linkedinUrl) });
    if (r.name && r.company) or.push({ nameNorm: normName(r.name), companyNorm: normalizeCompany(r.company) });
    if (!or.length) return [];
    return this.db.recruiters.find({ userId, deletedAt: null, $or: or, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }).select('name company email linkedinUrl').limit(5).lean();
  }

  private derived(r: Partial<RecruiterInput>) {
    const d: Record<string, unknown> = {};
    if (r.name) d.nameNorm = normName(r.name);
    if (r.company !== undefined) d.companyNorm = r.company ? normalizeCompany(r.company) : null;
    if (r.email !== undefined) d.email = r.email ? r.email.toLowerCase() : null;
    if (r.linkedinUrl !== undefined) d.linkedinNorm = normLinkedin(r.linkedinUrl);
    if (r.nextFollowUpAt !== undefined) d.nextFollowUpAt = toDate(r.nextFollowUpAt);
    return d;
  }

  async create(userId: string, input: RecruiterInput, force = false) {
    const dups = await this.findDuplicates(userId, input);
    if (dups.length && !force) throw new ConflictException({ message: 'A matching contact already exists.', code: 'DUPLICATE_RECRUITER', duplicates: dups });
    const doc = await this.db.recruiters.create({ userId, ...input, ...this.derived(input) });
    await this.audit.log({ userId, action: 'recruiter.create', entity: 'recruiter', entityId: String(doc._id) });
    return doc.toObject();
  }

  async list(userId: string, q: z.infer<typeof listQuery>) {
    const f: Record<string, unknown> = { userId, deletedAt: null };
    if (q.status) f.status = q.status;
    if (q.category) f.category = { $in: q.category.split(',').filter((c) => (CONTACT_CATEGORIES as readonly string[]).includes(c)) };
    if (q.tag) f.tags = q.tag;
    // Relationships that went quiet: you were in touch, 60 days have passed, and nothing is planned.
    if (q.quiet === 'true') Object.assign(f, { status: { $in: ['replied', 'engaged'] }, lastContactedAt: { $lt: new Date(Date.now() - 60 * 86400_000) }, nextFollowUpAt: null });
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), 'i');
      f.$or = [{ name: rx }, { company: rx }, { role: rx }, { email: rx }, { tags: rx }];
    }
    if (q.followUpDue === 'true') f.nextFollowUpAt = { $lte: new Date() };
    const sort = parseSort(q.sort, ['updatedAt', 'name', 'company', 'nextFollowUpAt', 'lastContactedAt'], { updatedAt: -1 });
    const [items, total] = await Promise.all([this.db.recruiters.find(f).select('-communications').sort(sort).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.db.recruiters.countDocuments(f)]);
    return paged(items, total, q.page, q.limit);
  }

  async get(userId: string, id: string) {
    const r: any = await this.db.recruiters.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!r) throw new NotFoundException('Contact not found');
    const [jobs, outreach, applications] = await Promise.all([
      this.db.jobs.find({ userId, _id: { $in: r.jobIds ?? [] } }).select('title company status').lean(),
      this.db.outreach.find({ userId, recruiterId: r._id }).sort({ createdAt: -1 }).limit(50).lean(),
      this.db.applications.find({ userId, deletedAt: null, recruiterIds: r._id }).select('title company status').lean(),
    ]);
    return { ...r, jobs, outreach, applications };
  }

  async update(userId: string, id: string, input: Partial<RecruiterInput>) {
    const r = await this.db.recruiters.findOneAndUpdate({ _id: id, userId, deletedAt: null }, { $set: { ...input, ...this.derived(input) } }, { new: true }).lean();
    if (!r) throw new NotFoundException('Contact not found');
    return r;
  }

  async addCommunication(userId: string, id: string, c: z.infer<typeof communicationSchema>) {
    const at = toDate(c.occurredAt) ?? new Date();
    const set: Record<string, unknown> = {};
    if (c.nextFollowUpAt !== undefined) set.nextFollowUpAt = toDate(c.nextFollowUpAt);
    const r: any = await this.db.recruiters.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!r) throw new NotFoundException('Contact not found');
    if (c.direction === 'inbound' && ['new', 'contacted'].includes(r.status)) set.status = 'replied';
    if (c.direction === 'outbound' && r.status === 'new') set.status = 'contacted';
    return this.db.recruiters.findOneAndUpdate({ _id: id, userId }, { $set: set, $max: { lastContactedAt: at }, $push: { communications: { channel: c.channel, direction: c.direction, summary: c.summary, occurredAt: at } } }, { new: true }).lean();
  }

  async remove(userId: string, id: string) {
    await this.db.recruiters.updateOne({ _id: id, userId }, { deletedAt: new Date() });
    await this.kb.remove(userId, 'contact', id);
    return { ok: true };
  }

  followUpsDue(userId: string) {
    return this.db.recruiters.find({ userId, deletedAt: null, status: { $nin: ['do_not_contact', 'cold'] }, nextFollowUpAt: { $lte: new Date(Date.now() + 86400_000) } }).select('name company nextFollowUpAt status').sort({ nextFollowUpAt: 1 }).limit(50).lean();
  }
}

@Injectable()
export class OutreachService {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly profile: ProfileService,
    private readonly audit: AuditService,
  ) {}

  async sentLast24h(userId: string) {
    return this.db.outreach.countDocuments({ userId, status: 'sent', sentAt: { $gte: new Date(Date.now() - 86400_000) } });
  }

  async generate(userId: string, input: z.infer<typeof outreachGenerateSchema>) {
    const rec: any = input.recruiterId ? await this.db.recruiters.findOne({ _id: input.recruiterId, userId, deletedAt: null }).lean() : null;
    if (input.recruiterId && !rec) throw new NotFoundException('Contact not found');
    if (rec?.status === 'do_not_contact') throw new BadRequestException('This contact is marked Do Not Contact.');
    const job: any = input.jobId ? await this.db.jobs.findOne({ _id: input.jobId, userId }).lean() : null;
    let subject: string | null = null;
    let body: string;
    let generatedBy = 'template';
    if (await this.ai.canRun(userId, true)) {
      const block = await this.profile.profileBlock(userId);
      const r = await this.ai.chat(userId, {
        task: 'outreach',
        containsPersonalData: true,
        temperature: 0.5,
        maxTokens: 700,
        messages: outreachPrompt({ profileBlock: block.text, channel: input.channel, purpose: input.purpose, recipientName: rec?.name, recipientRole: rec?.role, company: rec?.company ?? job?.company, jobTitle: job?.title, jobSnippet: job?.description?.slice(0, 2500), extra: input.extraContext }),
      });
      generatedBy = `llm:${r.providerId}`;
      body = r.text.trim();
      const m = body.match(/^Subject:\s*(.+)\n+/i);
      if (m) {
        subject = m[1].trim();
        body = body.slice(m[0].length).trim();
      }
    } else {
      ({ subject, body } = await this.template(userId, input, rec, job));
    }
    const limit = CHANNEL_LIMITS[input.channel];
    const warnings: string[] = [];
    if (body.length > limit) warnings.push(`Message is ${body.length} characters; ${input.channel} allows about ${limit}. Shorten it before sending.`);
    const sent = await this.sentLast24h(userId);
    if (sent >= OUTREACH_DAILY_SOFT_LIMIT) warnings.push(`You have sent ${sent} messages in the last 24h. Slow down to avoid looking like spam.`);
    const doc = await this.db.outreach.create({ userId, channel: input.channel, purpose: input.purpose, recruiterId: rec?._id, jobId: job?._id, recipient: input.channel === 'email' ? (rec?.email ?? null) : (rec?.linkedinUrl ?? null), recipientName: rec?.name, subject, body, status: 'draft', generatedBy });
    return { ...doc.toObject(), warnings };
  }

  private async template(userId: string, input: z.infer<typeof outreachGenerateSchema>, rec: any, job: any) {
    const p: any = await this.profile.get(userId);
    const years = await this.profile.totalYears(userId, p);
    const hi = rec?.name ? `Hi ${rec.name.split(' ')[0]},` : 'Hello,';
    const me = `${p.fullName ?? 'I'}${p.headline ? `, a ${p.headline}` : ''} with ${years} years of experience`;
    const role = job ? `the ${job.title} role${job.company ? ` at ${job.company}` : ''}` : rec?.company ? `opportunities at ${rec.company}` : 'relevant opportunities';
    const lines: Record<string, string> = {
      introduction: `${hi} I'm ${me}. I'm exploring ${role} and would value a short conversation if there is a fit.`,
      application: `${hi} I've applied for ${role}. I'm ${me}, and I'd be glad to share more about my relevant work.`,
      follow_up: `${hi} following up on ${role}. I remain very interested and happy to provide anything else you need.`,
      thank_you: `${hi} thank you for your time discussing ${role}. I enjoyed the conversation and look forward to next steps.`,
      freelance_pitch: `${hi} I'm ${me}. I saw your post${job ? ` about "${job.title}"` : ''} and can help. Happy to share relevant examples and a plan.`,
    };
    let body = lines[input.purpose];
    if (input.channel === 'email') body += `\n\nBest regards,\n${p.fullName ?? ''}${p.phone ? `\n${p.phone}` : ''}${p.linkedinUrl ? `\n${p.linkedinUrl}` : ''}`;
    else if (input.channel !== 'linkedin_connection') body += `\n\nThanks,\n${p.fullName ?? ''}`;
    const subject = input.channel === 'email' ? (job ? `${job.title}${job.company ? ` — ${job.company}` : ''}` : `Introduction — ${p.fullName ?? 'Candidate'}`) : null;
    return { subject, body };
  }

  list(userId: string, q: { status?: string; recruiterId?: string }) {
    const f: Record<string, unknown> = { userId };
    if (q.status) f.status = q.status;
    if (q.recruiterId) f.recruiterId = q.recruiterId;
    return this.db.outreach.find(f).sort({ createdAt: -1 }).limit(200).lean();
  }

  async update(userId: string, id: string, input: z.infer<typeof outreachUpdateSchema>) {
    const cur: any = await this.db.outreach.findOne({ _id: id, userId }).lean();
    if (!cur) throw new NotFoundException('Message not found');
    if (cur.status === 'sent' && (input.body || input.subject)) throw new BadRequestException('Sent messages cannot be edited');
    if (input.status === 'sent') throw new BadRequestException('Use the mark-sent action after you send it yourself (or the Email page for Gmail).');
    const set: Record<string, unknown> = { ...input };
    if (input.status === 'approved') set.approvedAt = new Date();
    if ((input.body || input.subject) && cur.status === 'approved') set.status = 'draft'; // edits require re-approval
    return this.db.outreach.findOneAndUpdate({ _id: id, userId }, { $set: set }, { new: true }).lean();
  }

  /**
   * LinkedIn and other channels are manual: the user copies the approved message, sends it themselves,
   * then confirms here. CareerOS never sends LinkedIn messages.
   */
  async markSent(userId: string, id: string) {
    const cur: any = await this.db.outreach.findOne({ _id: id, userId }).lean();
    if (!cur) throw new NotFoundException('Message not found');
    if (cur.status !== 'approved') throw new BadRequestException('Approve the message before marking it as sent.');
    const now = new Date();
    const m = await this.db.outreach.findOneAndUpdate({ _id: id, userId }, { status: 'sent', sentAt: now, sentVia: 'manual' }, { new: true }).lean();
    if (cur.recruiterId) {
      await this.db.recruiters.updateOne(
        { _id: cur.recruiterId, userId },
        { $set: { lastContactedAt: now, nextFollowUpAt: new Date(now.getTime() + 7 * 86400_000) }, $push: { communications: { channel: cur.channel, direction: 'outbound', summary: (cur.subject ? `${cur.subject}: ` : '') + cur.body.slice(0, 300), occurredAt: now } } },
      );
      await this.db.recruiters.updateOne({ _id: cur.recruiterId, userId, status: 'new' }, { status: 'contacted' });
    }
    await this.audit.log({ userId, action: 'outreach.mark_sent', entity: 'outreach', entityId: id, meta: { channel: cur.channel } });
    return m;
  }

  async remove(userId: string, id: string) {
    await this.db.outreach.updateOne({ _id: id, userId, status: { $ne: 'sent' } }, { status: 'discarded' });
    return { ok: true };
  }
}

const listQuery = paginationSchema.extend({ status: z.enum(RECRUITER_STATUSES).optional(), followUpDue: z.enum(['true', 'false']).optional(), category: z.string().max(200).optional(), tag: z.string().trim().max(40).optional(), quiet: z.enum(['true', 'false']).optional() });
const forceQuery = z.object({ force: z.enum(['true', 'false']).optional() });
const outreachListQuery = z.object({ status: z.string().max(20).optional(), recruiterId: z.string().regex(/^[a-f0-9]{24}$/).optional() });

/** `/contacts` and `/recruiters` are the same list; `?category=` narrows it. */
@ApiTags('contacts')
@Controller(['contacts', 'recruiters'])
export class RecruitersController {
  constructor(private readonly svc: RecruitersService) {}
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q);
  }
  @Get('follow-ups')
  followUps(@CurrentUser() u: AuthUser) {
    return this.svc.followUpsDue(u.id);
  }
  @Post('check-duplicates')
  dups(@CurrentUser() u: AuthUser, @Body(new ZodPipe(recruiterUpdateSchema)) b: Partial<RecruiterInput>) {
    return this.svc.findDuplicates(u.id, b);
  }
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(recruiterSchema)) b: RecruiterInput, @Query(new ZodPipe(forceQuery)) q: { force?: string }) {
    return this.svc.create(u.id, b, q.force === 'true');
  }
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(recruiterUpdateSchema)) b: Partial<RecruiterInput>) {
    return this.svc.update(u.id, id, b);
  }
  @Post(':id/communications')
  comm(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(communicationSchema)) b: z.infer<typeof communicationSchema>) {
    return this.svc.addCommunication(u.id, id, b);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

@ApiTags('outreach')
@Controller('outreach')
export class OutreachController {
  constructor(private readonly svc: OutreachService) {}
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

@Module({ imports: [AiModule, KnowledgeModule, ProfileModule], providers: [RecruitersService, OutreachService], controllers: [RecruitersController, OutreachController], exports: [RecruitersService, OutreachService] })
export class RecruitersModule {}
