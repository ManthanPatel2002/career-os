import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { checkMessage, messageType, type MessageFacts } from '@careeros/ai';
import { analyseBrief, compareProposals, FREELANCE_STATUSES, FREELANCE_STATUS_LABELS, LEAD_STAGES, NOT_ADVICE, planFigures, proposalPlanSchema, proposalRisks, type FreelanceStatus } from '@careeros/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule } from '../ai/ai';
import { EmailModule, EmailService } from '../email/email';
import { MessagesModule, MessagesService } from '../messages/messages';
import { MCP_CATALOG } from '../mcp/mcp';
import { NotificationsModule } from '../notifications/notifications';
import { ClientWorkController, ClientWorkService } from './business';
import { loadProposal, planOf, proposalFile, proposalVersion } from './proposal-doc';

type Status = FreelanceStatus;

/**
 * Moves the user may make directly. proposal_sent is reached only through markSent (explicit confirmation), and in_progress
 * and completed only through the client project, so that the pipeline and the project never disagree.
 */
const NEXT: Record<Status, Status[]> = {
  discovered: ['interested', 'contacted', 'proposal_preparing', 'archived'],
  interested: ['contacted', 'proposal_preparing', 'archived', 'discovered'],
  contacted: ['discussion', 'proposal_preparing', 'lost', 'archived', 'interested'],
  proposal_preparing: ['proposal_ready', 'interested', 'archived'],
  proposal_ready: ['proposal_preparing', 'archived'],
  proposal_sent: ['discussion', 'negotiation', 'won', 'lost', 'archived'],
  discussion: ['proposal_preparing', 'negotiation', 'won', 'lost', 'archived'],
  negotiation: ['discussion', 'won', 'lost', 'archived'],
  won: ['archived'],
  in_progress: [],
  completed: ['archived'],
  lost: ['archived', 'interested'],
  archived: ['discovered', 'interested'],
};
/** Once a proposal was sent it stays as it was. */
const nextFor = (x: { status: string; sentAt?: Date | null }) => (NEXT[x.status as Status] ?? []).filter((n) => !(x.status === 'discussion' && n === 'proposal_preparing' && x.sentAt));
const words = (s: string) => (FREELANCE_STATUS_LABELS[s as Status] ?? s).toLowerCase();

const str = (n: number) => z.string().trim().max(n).nullable().optional();
const idField = z.string().regex(/^[a-f0-9]{24}$/).nullable().optional();
const createSchema = z
  .object({
    jobId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
    title: str(300),
    client: str(200),
    platform: str(80),
    url: z.string().trim().url().max(1000).refine((u) => u.startsWith('https://'), 'Use an https link').nullable().optional(),
    budget: str(120),
    duration: str(120),
    deadline: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
    notes: str(5000),
    brief: str(40000),
    contactId: idField,
  })
  .refine((v) => v.jobId || v.title, { message: 'Give a job or a title' });
const updateSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  client: str(200),
  platform: str(80),
  url: z.string().trim().url().max(1000).refine((u) => u.startsWith('https://'), 'Use an https link').nullable().optional(),
  budget: str(120),
  duration: str(120),
  rate: str(120),
  deadline: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  notes: str(5000),
  brief: str(40000),
  contactId: idField,
  proposal: z.string().max(5000).nullable().optional(),
  plan: proposalPlanSchema.optional(),
  /** The version the edit started from. Another tab may have saved in the meantime. */
  baseVersion: z.number().int().min(0).optional(),
  nextStep: z.object({ text: z.string().trim().min(2).max(200), at: z.string().datetime({ offset: true }).nullable().optional() }).nullable().optional(),
  status: z.enum(FREELANCE_STATUSES).optional(),
  note: str(300),
});
const proposalSchema = z.object({ useAi: z.boolean().default(true), extraContext: z.string().max(1000).optional() });
const sentSchema = z.object({ confirmSentByUser: z.literal(true), via: z.enum(['platform', 'email']).default('platform'), note: str(300) });
const sendSchema = z.object({ subject: z.string().trim().min(3).max(300), attach: z.boolean().default(true), baseVersion: z.number().int().min(0).optional() });
const versionNo = z.coerce.number().int().min(0).max(100000);
const compareQuery = z.object({ from: versionNo, to: versionNo.optional() });
const exportQuery = z.object({ format: z.enum(['pdf', 'docx']).default('pdf'), v: versionNo.optional() });
const KEEP_VERSIONS = 30;
/** Leads that a first proposal moves on. */
const BEFORE_PROPOSAL = ['discovered', 'interested', 'contacted', 'discussion'];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const listQuery = z.object({ status: z.enum(FREELANCE_STATUSES).optional() });

/**
 * Freelance pipeline: new lead → researching → contacted → proposal → discussion → negotiation → won → in progress →
 * completed, or lost/archived. After "won" the client project leads (see business.ts). Proposals are written by the message generator (type E) from verified
 * facts only, and never include a price. CareerOS does not submit proposals: the user submits on the
 * platform and confirms, unless a verified Upwork MCP tool is connected, enabled and approved per call.
 */
@Injectable()
export class FreelanceService {
  constructor(
    private readonly db: DbService,
    private readonly messages: MessagesService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly work: ClientWorkService,
  ) {}

  private async item(userId: string, id: string) {
    const x: any = await this.db.freelance.findOne({ _id: id, userId }).lean();
    if (!x) throw new NotFoundException('Project not found');
    return x;
  }

  private async checkContact(userId: string, id?: string | null) {
    if (id && !(await this.db.recruiters.exists({ _id: id, userId, deletedAt: null }))) throw new BadRequestException('That contact does not exist.');
  }

  async list(userId: string, q: z.infer<typeof listQuery>) {
    const all: any[] = await this.db.freelance.find({ userId }).select('-versions -pastProposals').sort({ deadline: 1, updatedAt: -1 }).limit(1000).lean();
    const counts: Record<string, number> = Object.fromEntries(FREELANCE_STATUSES.map((s) => [s, 0]));
    for (const x of all) counts[x.status] = (counts[x.status] ?? 0) + 1;
    const now = Date.now();
    const started = await this.work.progressByLead(userId);
    return {
      stages: LEAD_STAGES,
      items: all
        .filter((x) => !q.status || x.status === q.status)
        .map((x) => ({ ...x, next: nextFor(x), project: started.get(String(x._id)) ?? null, overdue: !!x.deadline && new Date(x.deadline).getTime() < now && ['discovered', 'interested', 'proposal_preparing', 'proposal_ready'].includes(x.status) })),
      counts,
      statuses: FREELANCE_STATUSES,
    };
  }

  async get(userId: string, id: string) {
    const x = await this.item(userId, id);
    const job: any = x.jobId ? await this.db.jobs.findOne({ _id: x.jobId, userId }).select('title company url source sourceLabel budget duration deadline description employmentType kind').lean() : null;
    const brief = x.brief || job?.description || null;
    const [project, contact, request]: any[] = await Promise.all([
      this.db.clientProjects.findOne({ userId, leadId: x._id }).select('_id title status milestones').lean(),
      x.contactId ? this.db.recruiters.findOne({ _id: x.contactId, userId, deletedAt: null }).select('name role company email status').lean() : null,
      this.openRequest(userId, x._id),
    ]);
    const plan = planOf(x);
    const { versions, ...rest } = x;
    return {
      ...rest,
      next: nextFor(x),
      job,
      project,
      contact,
      request,
      plan,
      figures: planFigures(plan),
      version: x.version ?? 0,
      versions: (versions ?? []).map((o: any) => ({ v: o.v, at: o.at })).reverse(),
      risks: proposalRisks(brief, plan, { budget: x.budget, deadline: x.deadline }),
      analysis: brief ? analyseBrief(brief, { budget: x.budget, deadline: x.deadline }) : null,
      note: NOT_ADVICE,
    };
  }

  /** The email with this proposal that waits for the user's decision, if there is one. */
  private async openRequest(userId: string, leadId: unknown) {
    const o: any[] = await this.db.outreach.find({ userId, leadId }).select('_id').lean();
    const m: any = o.length ? await this.db.emails.findOne({ userId, outreachId: { $in: o.map((x) => x._id) }, status: { $in: ['pending_approval', 'scheduled'] } }).sort({ createdAt: -1 }).select('approvalId status to outreachId approvalExpiresAt').lean() : null;
    // Rejected or run out of time: the email record stays, but nobody is asked any more.
    if (m?.status === 'pending_approval' && !(await this.db.approvals.exists({ _id: m.approvalId, userId, status: 'pending', $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }))) return null;
    return m && { approvalId: String(m.approvalId), status: m.status, to: m.to, expiresAt: m.approvalExpiresAt ?? null };
  }

  /** From a discovered job (budget, duration and deadline copied as published) or entered by hand. */
  create(userId: string, input: z.infer<typeof createSchema>) {
    return oneAtATime(`leads:${userId}`, () => this.add(userId, input));
  }

  private async add(userId: string, input: z.infer<typeof createSchema>) {
    await this.checkContact(userId, input.contactId);
    let base: Record<string, unknown> = {};
    if (input.jobId) {
      const job: any = await this.db.jobs.findOne({ _id: input.jobId, userId }).lean();
      if (!job) throw new NotFoundException('Job not found');
      const dup: any = await this.db.freelance.findOne({ userId, jobId: job._id }).lean();
      if (dup) return { ...dup, duplicate: true };
      base = { jobId: job._id, title: job.title, client: job.company ?? null, platform: job.sourceLabel ?? job.source, url: job.url ?? null, budget: job.budget ?? job.salaryText ?? null, duration: job.duration ?? null, deadline: job.deadline ?? null };
      const person: any = input.contactId ? null : await this.db.recruiters.findOne({ userId, deletedAt: null, status: { $ne: 'do_not_contact' }, jobIds: job._id }).select('_id').lean();
      if (person) base.contactId = person._id;
    }
    const doc = await this.db.freelance.create({
      userId,
      ...base,
      ...Object.fromEntries(Object.entries({ title: input.title, client: input.client, platform: input.platform, url: input.url, budget: input.budget, duration: input.duration, notes: input.notes, brief: input.brief, contactId: input.contactId, deadline: input.deadline ? new Date(input.deadline) : undefined }).filter(([, v]) => v !== undefined && v !== null && v !== '')),
      status: 'discovered',
      history: [{ status: 'discovered', at: new Date(), note: input.jobId ? 'Added from a discovered job' : 'Added by you' }],
    });
    await this.audit.log({ userId, action: 'freelance.created', entity: 'freelance_proposal', entityId: String(doc._id), meta: { fromJob: !!input.jobId } });
    return doc.toObject();
  }

  /** One at a time per lead, so that two saves never take the same version number. */
  update(userId: string, id: string, input: z.infer<typeof updateSchema>) {
    return oneAtATime(`lead:${id}`, () => this.change(userId, id, input));
  }

  private async change(userId: string, id: string, input: z.infer<typeof updateSchema>) {
    const cur = await this.item(userId, id);
    await this.checkContact(userId, input.contactId);
    const { status, note, deadline, baseVersion, nextStep, ...fields } = input;
    const set: Record<string, unknown> = { ...fields };
    if (deadline !== undefined) set.deadline = deadline ? new Date(deadline) : null;
    if (nextStep !== undefined) set.nextStep = nextStep ? { text: nextStep.text, at: nextStep.at ? new Date(nextStep.at) : null } : null;
    const push: Record<string, unknown> = {};
    const text = input.proposal === undefined ? (cur.proposal ?? '') : (input.proposal ?? '');
    const plan = input.plan ?? planOf(cur);
    const changed = text !== (cur.proposal ?? '') || !same(proposalPlanSchema.parse(plan), proposalPlanSchema.parse(planOf(cur)));
    if ((input.proposal !== undefined || input.plan) && cur.sentAt) throw new BadRequestException('This proposal was already sent; it cannot be edited.');
    if (changed) {
      if (baseVersion !== undefined && baseVersion !== (cur.version ?? 0)) throw new ConflictException({ message: 'This proposal was saved somewhere else in the meantime. Reload the page to see that version.', code: 'PROPOSAL_CHANGED' });
      // A proposal written before versions were kept becomes the first one.
      const first = !cur.version && cur.proposal?.trim() ? [{ v: 1, at: cur.updatedAt, text: cur.proposal, plan: planOf(cur) }] : [];
      const v = (cur.version || first.length) + 1;
      set.version = v;
      push.versions = { $each: [...first, { v, at: new Date(), text, plan }], $slice: -KEEP_VERSIONS };
      if (cur.status === 'proposal_ready') set.status = 'proposal_preparing'; // edits need review again
      else if (!status && BEFORE_PROPOSAL.includes(cur.status) && nextFor(cur).includes('proposal_preparing')) {
        set.status = 'proposal_preparing';
        push.history = { status: 'proposal_preparing', at: new Date(), note: 'Proposal started' };
      }
    }
    if (status && status !== cur.status) {
      if (status === 'proposal_sent') throw new BadRequestException('Use “I submitted this proposal” after you submit it on the platform.');
      if (['in_progress', 'completed'].includes(status)) throw new BadRequestException('Start a client project from a lead you won. The pipeline follows the project.');
      if (!nextFor(cur).includes(status)) throw new BadRequestException(`Cannot move from “${words(cur.status)}” to “${words(status)}”.`);
      if (status === 'proposal_ready') {
        if (!text.trim()) throw new BadRequestException('Write or generate the proposal first.');
        const issues = await this.check(userId, cur, text);
        const errs = issues.filter((i) => i.level === 'error');
        if (errs.length) throw new BadRequestException({ message: `Fix the proposal first: ${errs.map((e) => e.message).join(' ')}`, issues });
      }
      // A lead that is opened again starts a new round; the proposal sent earlier stays on record.
      if (['lost', 'archived'].includes(cur.status) && cur.sentAt) {
        push.pastProposals = { text: cur.proposal ?? '', sentAt: cur.sentAt, outcome: cur.status };
        set.sentAt = null;
        set.proposal = null;
        set.plan = null;
      }
      set.status = status;
      push.history = { status, at: new Date(), note: note ?? null };
    }
    // The approval was for the text before this edit, so it ends.
    if (changed || (status && status !== cur.status && status !== 'proposal_ready')) await this.endRequest(userId, id, changed ? 'You changed the proposal.' : 'You moved the lead on.');
    const x: any = await this.db.freelance.findOneAndUpdate({ _id: id, userId }, { $set: set, ...(Object.keys(push).length ? { $push: push } : {}) }, { new: true }).select('-versions').lean();
    return { ...x, next: nextFor(x) };
  }

  private async endRequest(userId: string, leadId: string, reason: string) {
    const o: any[] = await this.db.outreach.find({ userId, leadId, status: { $in: ['draft', 'approved'] } }).select('_id').lean();
    for (const m of o) {
      await this.email.endPending(userId, String(m._id), reason);
      await this.email.endSchedule(userId, { outreachId: m._id }, 'changed', reason);
    }
  }

  /** What changed between two kept versions. */
  async compare(userId: string, id: string, from: number, to?: number) {
    const x = await this.item(userId, id);
    const [a, b] = [proposalVersion(x, from), proposalVersion(x, to)];
    if (!a || !b) throw new NotFoundException('This version is no longer kept.');
    return { from: { v: a.v, at: a.at }, to: { v: b.v, at: b.at }, changes: compareProposals(a, b) };
  }

  async exportProposal(userId: string, id: string, format: 'pdf' | 'docx', v?: number) {
    const { x, version } = await loadProposal(this.db, userId, id, v);
    if (!version.text.trim() && !version.plan.scope.inScope.length && !version.plan.milestones.length) throw new BadRequestException('Write the proposal first.');
    const me: any = await this.db.profiles.findOne({ userId }).select('fullName').lean();
    return proposalFile(x, version, format, await this.db.timeZone(userId), me?.fullName);
  }

  /** Scope and milestones suggested from the client's brief. Nothing is stored, and no price is suggested. */
  async suggestPlan(userId: string, id: string, useAi: boolean) {
    const x = await this.item(userId, id);
    const job: any = !x.brief && x.jobId ? await this.db.jobs.findOne({ _id: x.jobId, userId }).select('description').lean() : null;
    const r = await this.work.scopeOf(userId, { title: x.title, client: x.client ?? null, brief: x.brief || job?.description || '' }, useAi);
    return { ...r, milestones: r.milestones.map((title) => ({ title })) };
  }

  /**
   * Opens the approval for one email with this proposal. The user reads recipient, text and attachment there and decides;
   * only then Gmail sends it, once, and the lead moves to "Proposal sent".
   */
  sendForApproval(userId: string, id: string, input: z.infer<typeof sendSchema>) {
    return oneAtATime(`lead:${id}`, async () => {
      const x = await this.item(userId, id);
      if (x.sentAt) throw new BadRequestException('This proposal was already sent.');
      if (!['proposal_preparing', 'proposal_ready'].includes(x.status)) throw new BadRequestException('Write the proposal first.');
      if (input.baseVersion !== undefined && input.baseVersion !== (x.version ?? 0)) throw new ConflictException({ message: 'This proposal was saved somewhere else in the meantime. Reload the page to see that version.', code: 'PROPOSAL_CHANGED' });
      const text = (x.proposal ?? '').trim();
      if (!text) throw new BadRequestException('Write or generate the proposal first.');
      const contact: any = x.contactId ? await this.db.recruiters.findOne({ _id: x.contactId, userId, deletedAt: null }).select('name email').lean() : null;
      if (!contact?.email) throw new BadRequestException({ message: 'No email address is known for this client. Choose a contact with an address, or send the proposal on the platform yourself.', code: 'NO_ADDRESS' });
      const issues = await this.check(userId, x, text);
      const errs = issues.filter((i) => i.level === 'error');
      if (errs.length) throw new BadRequestException({ message: `Fix the proposal first: ${errs.map((e) => e.message).join(' ')}`, issues });
      if (!(await this.email.status(userId)).connected) throw new BadRequestException({ message: 'Connect Gmail in Accounts & Integrations to send from CareerOS, or copy the text into your own mail app.', code: 'GMAIL_NOT_CONNECTED' });
      await this.email.withinLimit(userId);
      await this.endRequest(userId, id, 'A newer request took its place.');
      const attachmentIds = input.attach && (x.version ?? 0) > 0 ? [`proposal:${id}:${x.version}`] : [];
      const fields = { recruiterId: contact._id, jobId: x.jobId ?? undefined, recipient: contact.email, recipientName: contact.name, subject: input.subject, body: text, attachmentIds, issues, status: 'draft' };
      const o: any = await this.db.outreach.findOneAndUpdate(
        { userId, leadId: x._id, status: { $in: ['draft', 'approved'] } },
        { $set: fields, $setOnInsert: { channel: 'email', messageType: 'freelance_proposal', purpose: 'freelance_pitch', purposeText: `Proposal for “${x.title}”`, generatedBy: 'user' } },
        { new: true, upsert: true },
      ).lean();
      const pv = await this.email.preview(userId, { to: contact.email, subject: input.subject, body: text, attachmentIds, recruiterId: String(contact._id), outreachId: String(o._id) } as any);
      if (x.status !== 'proposal_ready') await this.db.freelance.updateOne({ _id: id, userId }, { $set: { status: 'proposal_ready' }, $push: { history: { status: 'proposal_ready', at: new Date(), note: 'Waits for your approval' } } });
      await this.audit.log({ userId, action: 'freelance.proposal_approval_requested', entity: 'freelance_proposal', entityId: id, meta: { version: x.version ?? 0 } });
      return { approvalId: pv.approval.id, to: contact.email, warnings: issues.filter((i) => i.level === 'warning') };
    });
  }

  private manualJob(x: any): MessageFacts['job'] {
    return { title: x.title, company: x.client ?? null, url: x.url ?? null, freelance: true };
  }

  async check(userId: string, x: any, body: string) {
    const ctx = { type: 'freelance_proposal' as const, channel: 'other' as const, jobId: x.jobId ? String(x.jobId) : undefined };
    const { facts } = await this.messages.facts(userId, ctx);
    if (!facts.job) facts.job = this.manualJob(x);
    return checkMessage({ body }, facts, 'other', messageType('freelance_proposal'));
  }

  /** Three proposal versions (message type E). Nothing is stored until the user saves one. */
  async proposal(userId: string, id: string, input: z.infer<typeof proposalSchema>) {
    const x = await this.item(userId, id);
    if (x.sentAt) throw new BadRequestException('This proposal was already sent.');
    const r = await this.messages.compose(userId, { type: 'freelance_proposal', channel: 'other', jobId: x.jobId ? String(x.jobId) : undefined, extraContext: input.extraContext, useAi: input.useAi }, this.manualJob(x));
    if (['discovered', 'interested', 'contacted', 'discussion'].includes(x.status)) {
      await this.db.freelance.updateOne({ _id: x._id }, { $set: { status: 'proposal_preparing' }, $push: { history: { status: 'proposal_preparing', at: new Date(), note: 'Proposal drafted' } } });
    }
    return r;
  }

  async checkProposal(userId: string, id: string, body: string) {
    return { issues: await this.check(userId, await this.item(userId, id), body) };
  }

  /** The user submitted the proposal themselves; CareerOS records it only on their explicit confirmation. */
  async markSent(userId: string, id: string, input: z.infer<typeof sentSchema>) {
    const x = await this.item(userId, id);
    if (x.status !== 'proposal_ready') throw new BadRequestException('Mark the proposal ready (after its checks pass) before recording it as sent.');
    const now = new Date();
    const r = await this.db.freelance.findOneAndUpdate(
      { _id: id, userId, status: 'proposal_ready' },
      { $set: { status: 'proposal_sent', sentAt: now, sentVersion: x.version ?? 0 }, $push: { history: { status: 'proposal_sent', at: now, note: input.note ?? `Submitted by you on ${input.via === 'email' ? 'email' : 'the platform'}` } } },
      { new: true },
    ).lean();
    if (!r) throw new BadRequestException('The project changed; reload and try again.');
    await this.endRequest(userId, id, 'You sent it yourself.');
    await this.audit.log({ userId, action: 'freelance.proposal_sent_by_user', entity: 'freelance_proposal', entityId: id, meta: { via: input.via } });
    return { ...(r as any), next: nextFor(r as any) };
  }

  async remove(userId: string, id: string) {
    await this.item(userId, id);
    if (await this.db.clientProjects.exists({ userId, leadId: id })) throw new BadRequestException('This lead belongs to a client project. Archive it instead.');
    await this.endRequest(userId, id, 'You removed the lead.');
    await this.db.freelance.deleteOne({ _id: id, userId });
    return { ok: true };
  }

  /** Honest Upwork status: what the official MCP server offers to this user right now. */
  async upwork(userId: string) {
    const cat = MCP_CATALOG.find((c) => c.key === 'upwork')!;
    const s: any = await this.db.mcpServers.findOne({ userId, catalogKey: 'upwork' }).select('status lastError lastConnectedAt').lean();
    const tools: any[] = s ? await this.db.mcpTools.find({ userId, serverId: s._id }).select('name tier enabled description').sort({ tier: 1, name: 1 }).lean() : [];
    const state = !s ? 'not_added' : s.status;
    return {
      url: cat.url,
      state,
      serverId: s ? String(s._id) : null,
      tools: tools.map((t) => ({ name: t.name, tier: t.tier, enabled: t.enabled, description: (t.description ?? '').slice(0, 200) })),
      message:
        state === 'not_added'
          ? 'Add Upwork in the MCP Manager and sign in with your Upwork account. Until then, track projects here and submit proposals on Upwork yourself.'
          : state === 'needs_auth'
            ? 'Waiting for you to sign in to Upwork from the MCP Manager.'
            : state === 'connected'
              ? `Connected with ${tools.length} tools. Read tools can be used as a job source; tools that submit or message stay off until you enable them, and each call needs your approval.`
              : `Not connected (${s.lastError ?? state}). Reconnect from the MCP Manager.`,
    };
  }
}

@ApiTags('freelance')
@Controller('freelance')
export class FreelanceController {
  constructor(private readonly svc: FreelanceService) {}
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q);
  }
  @Get('upwork')
  upwork(@CurrentUser() u: AuthUser) {
    return this.svc.upwork(u.id);
  }
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(createSchema)) b: z.infer<typeof createSchema>) {
    return this.svc.create(u.id, b);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(updateSchema)) b: z.infer<typeof updateSchema>) {
    return this.svc.update(u.id, id, b);
  }
  @AgentTask('freelance', 'Draft a proposal')
  @Post(':id/proposal')
  proposal(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(proposalSchema)) b: z.infer<typeof proposalSchema>) {
    return this.svc.proposal(u.id, id, b);
  }
  @Post(':id/check')
  check(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(z.object({ body: z.string().max(5000) }))) b: { body: string }) {
    return this.svc.checkProposal(u.id, id, b.body);
  }
  @Get(':id/proposal/compare')
  compare(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(compareQuery)) q: z.infer<typeof compareQuery>) {
    return this.svc.compare(u.id, id, q.from, q.to);
  }
  @Get(':id/proposal/export')
  async exportProposal(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(exportQuery)) q: z.infer<typeof exportQuery>, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.exportProposal(u.id, id, q.format, q.v);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
    return new StreamableFile(f.buf);
  }
  @AgentTask('freelance', 'Suggest a scope from a brief')
  @Post(':id/plan/suggest')
  suggestPlan(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(z.object({ useAi: z.boolean().default(false) }))) b: { useAi: boolean }) {
    return this.svc.suggestPlan(u.id, id, b.useAi);
  }
  @Post(':id/proposal/send')
  send(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(sendSchema)) b: z.infer<typeof sendSchema>) {
    return this.svc.sendForApproval(u.id, id, b);
  }
  @Post(':id/mark-sent')
  markSent(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(sentSchema)) b: z.infer<typeof sentSchema>) {
    return this.svc.markSent(u.id, id, b);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

// ClientWorkController comes first: its fixed paths must win over /freelance/:id.
@Module({ imports: [MessagesModule, AiModule, EmailModule, NotificationsModule], providers: [FreelanceService, ClientWorkService], controllers: [ClientWorkController, FreelanceController], exports: [ClientWorkService] })
export class FreelanceModule {}
