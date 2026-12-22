import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { checkMessage, messageType, type MessageFacts } from '@careeros/ai';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { FREELANCE_STATUSES } from '../../database/schemas';
import { MessagesModule, MessagesService } from '../messages/messages';
import { MCP_CATALOG } from '../mcp/mcp';

type Status = (typeof FREELANCE_STATUSES)[number];

/** Moves the user may make directly. proposal_sent is reached only through markSent (explicit confirmation). */
const NEXT: Record<Status, Status[]> = {
  discovered: ['interested', 'proposal_preparing', 'archived'],
  interested: ['proposal_preparing', 'archived', 'discovered'],
  proposal_preparing: ['proposal_ready', 'interested', 'archived'],
  proposal_ready: ['proposal_preparing', 'archived'],
  proposal_sent: ['discussion', 'negotiation', 'won', 'lost', 'archived'],
  discussion: ['negotiation', 'won', 'lost', 'archived'],
  negotiation: ['discussion', 'won', 'lost', 'archived'],
  won: ['archived'],
  lost: ['archived', 'interested'],
  archived: ['discovered', 'interested'],
};

const str = (n: number) => z.string().trim().max(n).nullable().optional();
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
  proposal: z.string().max(5000).nullable().optional(),
  status: z.enum(FREELANCE_STATUSES).optional(),
  note: str(300),
});
const proposalSchema = z.object({ useAi: z.boolean().default(true), extraContext: z.string().max(1000).optional() });
const sentSchema = z.object({ confirmSentByUser: z.literal(true), via: z.enum(['platform', 'email']).default('platform'), note: str(300) });
const listQuery = z.object({ status: z.enum(FREELANCE_STATUSES).optional() });

/**
 * v2 §8 freelance pipeline: Discovered → Interested → Proposal preparing/ready/sent → Discussion →
 * Negotiation → Won/Lost/Archived. Proposals are written by the message generator (type E) from verified
 * facts only, and never include a price. CareerOS does not submit proposals: the user submits on the
 * platform and confirms, unless a verified Upwork MCP tool is connected, enabled and approved per call.
 */
@Injectable()
export class FreelanceService {
  constructor(
    private readonly db: DbService,
    private readonly messages: MessagesService,
    private readonly audit: AuditService,
  ) {}

  private async item(userId: string, id: string) {
    const x: any = await this.db.freelance.findOne({ _id: id, userId }).lean();
    if (!x) throw new NotFoundException('Project not found');
    return x;
  }

  async list(userId: string, q: z.infer<typeof listQuery>) {
    const all: any[] = await this.db.freelance.find({ userId }).sort({ deadline: 1, updatedAt: -1 }).limit(1000).lean();
    const counts: Record<string, number> = Object.fromEntries(FREELANCE_STATUSES.map((s) => [s, 0]));
    for (const x of all) counts[x.status] = (counts[x.status] ?? 0) + 1;
    const now = Date.now();
    return {
      items: all
        .filter((x) => !q.status || x.status === q.status)
        .map((x) => ({ ...x, next: NEXT[x.status as Status], overdue: !!x.deadline && new Date(x.deadline).getTime() < now && ['discovered', 'interested', 'proposal_preparing', 'proposal_ready'].includes(x.status) })),
      counts,
      statuses: FREELANCE_STATUSES,
    };
  }

  async get(userId: string, id: string) {
    const x = await this.item(userId, id);
    const job: any = x.jobId ? await this.db.jobs.findOne({ _id: x.jobId, userId }).select('title company url source sourceLabel budget duration deadline description employmentType kind').lean() : null;
    return { ...x, next: NEXT[x.status as Status], job };
  }

  /** From a discovered job (budget, duration and deadline copied as published) or entered by hand. */
  async create(userId: string, input: z.infer<typeof createSchema>) {
    let base: Record<string, unknown> = {};
    if (input.jobId) {
      const job: any = await this.db.jobs.findOne({ _id: input.jobId, userId }).lean();
      if (!job) throw new NotFoundException('Job not found');
      const dup: any = await this.db.freelance.findOne({ userId, jobId: job._id }).lean();
      if (dup) return { ...dup, duplicate: true };
      base = { jobId: job._id, title: job.title, client: job.company ?? null, platform: job.sourceLabel ?? job.source, url: job.url ?? null, budget: job.budget ?? job.salaryText ?? null, duration: job.duration ?? null, deadline: job.deadline ?? null };
    }
    const doc = await this.db.freelance.create({
      userId,
      ...base,
      ...Object.fromEntries(Object.entries({ title: input.title, client: input.client, platform: input.platform, url: input.url, budget: input.budget, duration: input.duration, notes: input.notes, deadline: input.deadline ? new Date(input.deadline) : undefined }).filter(([, v]) => v !== undefined && v !== null && v !== '')),
      status: 'discovered',
      history: [{ status: 'discovered', at: new Date(), note: input.jobId ? 'Added from a discovered job' : 'Added by you' }],
    });
    await this.audit.log({ userId, action: 'freelance.created', entity: 'freelance_proposal', entityId: String(doc._id), meta: { fromJob: !!input.jobId } });
    return doc.toObject();
  }

  async update(userId: string, id: string, input: z.infer<typeof updateSchema>) {
    const cur = await this.item(userId, id);
    const { status, note, deadline, ...fields } = input;
    const set: Record<string, unknown> = { ...fields };
    if (deadline !== undefined) set.deadline = deadline ? new Date(deadline) : null;
    if (input.proposal !== undefined && ['proposal_sent', 'discussion', 'negotiation', 'won'].includes(cur.status)) throw new BadRequestException('This proposal was already sent; it cannot be edited.');
    if (input.proposal !== undefined && cur.status === 'proposal_ready') set.status = 'proposal_preparing'; // edits need review again
    const push: Record<string, unknown> = {};
    if (status && status !== cur.status) {
      if (status === 'proposal_sent') throw new BadRequestException('Use “I submitted this proposal” after you submit it on the platform.');
      if (!NEXT[cur.status as Status].includes(status)) throw new BadRequestException(`Cannot move from ${cur.status.replace(/_/g, ' ')} to ${status.replace(/_/g, ' ')}.`);
      if (status === 'proposal_ready') {
        const text = (input.proposal ?? cur.proposal ?? '').trim();
        if (!text) throw new BadRequestException('Write or generate the proposal first.');
        const issues = await this.check(userId, cur, text);
        const errs = issues.filter((i) => i.level === 'error');
        if (errs.length) throw new BadRequestException({ message: `Fix the proposal first: ${errs.map((e) => e.message).join(' ')}`, issues });
      }
      set.status = status;
      push.history = { status, at: new Date(), note: note ?? null };
    }
    const x = await this.db.freelance.findOneAndUpdate({ _id: id, userId }, { $set: set, ...(push.history ? { $push: push } : {}) }, { new: true }).lean();
    return { ...(x as any), next: NEXT[(x as any).status as Status] };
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
    if (['proposal_sent', 'discussion', 'negotiation', 'won'].includes(x.status)) throw new BadRequestException('This proposal was already sent.');
    const r = await this.messages.compose(userId, { type: 'freelance_proposal', channel: 'other', jobId: x.jobId ? String(x.jobId) : undefined, extraContext: input.extraContext, useAi: input.useAi }, this.manualJob(x));
    if (['discovered', 'interested'].includes(x.status)) {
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
      { $set: { status: 'proposal_sent', sentAt: now }, $push: { history: { status: 'proposal_sent', at: now, note: input.note ?? `Submitted by you on ${input.via === 'email' ? 'email' : 'the platform'}` } } },
      { new: true },
    ).lean();
    if (!r) throw new BadRequestException('The project changed; reload and try again.');
    await this.audit.log({ userId, action: 'freelance.proposal_sent_by_user', entity: 'freelance_proposal', entityId: id, meta: { via: input.via } });
    return { ...(r as any), next: NEXT.proposal_sent };
  }

  async remove(userId: string, id: string) {
    await this.item(userId, id);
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
  @Post(':id/mark-sent')
  markSent(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(sentSchema)) b: z.infer<typeof sentSchema>) {
    return this.svc.markSent(u.id, id, b);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

@Module({ imports: [MessagesModule], providers: [FreelanceService], controllers: [FreelanceController] })
export class FreelanceModule {}
