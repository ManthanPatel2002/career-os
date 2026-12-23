/**
 * Central approval service (three tiers).
 *
 *   read     — runs freely.
 *   prepare  — runs freely; creates drafts/local records only.
 *   external — sends, submits, publishes or changes something outside CareerOS. Needs a human
 *              decision every time.
 *
 * Flow: a module calls request() with the exact payload → the user sees it on the confirmation
 * screen and approves through an authenticated, CSRF-protected browser request → they receive a
 * one-time token → the module calls consume() with the token and the SAME payload (hash checked),
 * then reports the result. An AI agent can create a request but has no route to approve one.
 *
 * A request waits up to 24 hours for a decision. After "approve" the token works for 15 minutes.
 */
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { APPROVAL_TTL_MINUTES, APPROVAL_WAIT_HOURS, type PermissionTierKey } from '@careeros/config';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, paged, TokenScope } from '../../common/common';
import { CryptoService } from '../../common/crypto.service';
import { cautionFor } from '../../common/risky-contact';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { describeApproval, type ApprovalContext } from './describe';

export interface ApprovalRequest {
  action: string;
  tier: PermissionTierKey;
  platform?: string | null;
  target?: string | null;
  summary: string;
  payload: unknown;
  requestedBy?: 'user' | 'ai' | 'automation';
}

/** Stable hash of a payload (key order independent). */
export function payloadHash(payload: unknown): string {
  const norm = (v: any): any => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' && !(v instanceof Date) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])])) : v);
  return createHash('sha256').update(JSON.stringify(norm(payload ?? null))).digest('hex');
}

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  /** read/prepare never need approval; external always does. */
  needsApproval(tier: PermissionTierKey) {
    return tier === 'external';
  }

  async request(userId: string, r: ApprovalRequest) {
    if (!this.needsApproval(r.tier)) throw new BadRequestException('Only external actions need approval');
    const doc = await this.db.approvals.create({
      userId,
      action: r.action,
      tier: r.tier,
      platform: r.platform ?? null,
      target: r.target ?? null,
      summary: r.summary.slice(0, 500),
      payload: r.payload,
      payloadHash: payloadHash(r.payload),
      requestedBy: r.requestedBy ?? 'user',
      status: 'pending',
      // The request can wait. The permission itself is short: it starts when you approve (see decide()).
      expiresAt: new Date(Date.now() + APPROVAL_WAIT_HOURS * 3600_000),
    });
    await this.audit.log({ userId, action: 'approval.requested', entity: 'approval', entityId: String(doc._id), meta: { action: r.action, platform: r.platform, requestedBy: r.requestedBy ?? 'user' } });
    return this.view(doc.toObject());
  }

  /** Human decision. Called only from the browser route below (session cookie + CSRF). */
  async decide(userId: string, id: string, approve: boolean, documentsAnyway = false) {
    const doc: any = await this.db.approvals.findOne({ _id: id, userId }).lean();
    if (!doc) throw new NotFoundException('Approval not found');
    if (doc.status !== 'pending') throw new BadRequestException(doc.status === 'replaced' ? 'This request was changed. Review the new one.' : `This request is already ${doc.status}`);
    if (doc.expiresAt && doc.expiresAt < new Date()) {
      await this.db.approvals.updateOne({ _id: id }, { $set: { status: 'expired' } });
      throw new BadRequestException('This request expired. Prepare it again.');
    }
    // Two open tabs: only the first decision counts.
    const settle = async (update: object) => {
      if (!(await this.db.approvals.updateOne({ _id: id, userId, status: 'pending' }, update)).modifiedCount) throw new BadRequestException('This request was already decided.');
    };
    if (!approve) {
      await settle({ $set: { status: 'rejected', decidedAt: new Date() } });
      await this.audit.log({ userId, action: 'approval.rejected', entity: 'approval', entityId: id });
      return { status: 'rejected' as const };
    }
    // Documents to a contact that looks suspicious need a second yes, given for exactly this.
    const caution = await this.caution(userId, doc);
    if (caution && !documentsAnyway) throw new ConflictException({ message: `“${caution.title}” is marked “${caution.label}”. Confirm that your documents may go to this address, or send the message without them.`, code: 'DOCUMENTS_QUESTION', caution });
    const token = this.crypto.token(24);
    // A fresh validity window starts at approval, so the action can run right after.
    await settle({ $set: { status: 'approved', decidedAt: new Date(), tokenHash: this.crypto.hash(token), expiresAt: new Date(Date.now() + APPROVAL_TTL_MINUTES * 60_000) } });
    await this.audit.log({ userId, action: 'approval.approved', entity: 'approval', entityId: id, meta: { action: doc.action, ...(caution ? { documentsAnyway: true, riskLevel: caution.level } : {}) } });
    return { status: 'approved' as const, approvalToken: token };
  }

  /**
   * Check an approval right before the external action runs and mark it used (one time only).
   * The payload must be byte-for-byte the one the user saw.
   */
  async consume(userId: string, id: string, token: string, payload: unknown, action: string) {
    const doc = await this.verify(userId, id, token, payload, action);
    const r = await this.db.approvals.updateOne({ _id: id, status: 'approved' }, { $set: { status: 'executed', executedAt: new Date() }, $unset: { tokenHash: 1 } });
    if (!r.modifiedCount) throw new ForbiddenException('Approval already used');
    return doc;
  }

  /** The same checks as consume(), without using the approval up (e.g. to check a connection first). */
  async verify(userId: string, id: string, token: string, payload: unknown, action: string) {
    if (!/^[a-f0-9]{24}$/.test(String(id ?? ''))) throw new ForbiddenException('No approval for this action');
    const doc: any = await this.db.approvals.findOne({ _id: id, userId }).select('+tokenHash').lean();
    if (!doc) throw new ForbiddenException('No approval for this action');
    if (doc.action !== action) throw new ForbiddenException('This approval is for a different action');
    if (doc.status !== 'approved') throw new ForbiddenException(`Approval is ${doc.status}`);
    if (doc.expiresAt && doc.expiresAt < new Date()) throw new ForbiddenException('Approval expired');
    if (!token || !doc.tokenHash || !this.crypto.safeEqual(this.crypto.hash(token), doc.tokenHash)) throw new ForbiddenException('Invalid approval token');
    if (doc.payloadHash !== payloadHash(payload)) throw new ForbiddenException('The content changed after you approved it. Review and approve again.');
    return doc;
  }

  async recordResult(userId: string, id: string, ok: boolean, result: unknown) {
    await this.db.approvals.updateOne({ _id: id, userId }, { $set: { status: ok ? 'executed' : 'failed', result } });
    await this.audit.log({ userId, action: ok ? 'approval.executed' : 'approval.failed', entity: 'approval', entityId: id });
  }

  /** Ends a request without running it: a new one took its place, or the user took a planned action back. */
  async close(userId: string, id: unknown, status: 'replaced' | 'cancelled', result: Record<string, unknown>) {
    const r = await this.db.approvals.updateOne({ _id: id as any, userId, status: { $nin: ['replaced', 'cancelled', 'rejected'] } }, { $set: { status, result, ...(status === 'replaced' ? { decidedAt: new Date() } : {}) }, $unset: { tokenHash: 1 } });
    if (r.modifiedCount) await this.audit.log({ userId, action: `approval.${status}`, entity: 'approval', entityId: String(id) });
  }

  /** Something worth knowing before the final result, such as the time a scheduled email goes out. */
  async note(userId: string, id: unknown, result: Record<string, unknown>) {
    await this.db.approvals.updateOne({ _id: id as any, userId }, { $set: { result } });
  }

  private async caution(userId: string, d: any) {
    return d.status === 'pending' && String(d.action).startsWith('email.') && d.payload?.emailId ? cautionFor(this.db, userId, d.payload.emailId) : null;
  }

  private async context(userId: string): Promise<ApprovalContext> {
    const [acc, profile]: any[] = await Promise.all([
      this.db.emailAccounts.findOne({ userId, provider: 'gmail', status: 'connected' }).select('email').lean(),
      this.db.profiles.findOne({ userId }).select('fullName phone email links').lean(),
    ]);
    return { gmail: acc?.email ?? (acc ? 'your Gmail' : null), profile: profile ?? null };
  }

  async get(userId: string, id: string) {
    const doc: any = await this.db.approvals.findOne({ _id: id, userId }).lean();
    if (!doc) throw new NotFoundException('Approval not found');
    return { ...this.view(doc), detail: describeApproval(doc, await this.context(userId)), caution: await this.caution(userId, doc) };
  }

  async list(userId: string, q0: { status?: string; view?: 'waiting' | 'history' }, page: number, limit: number) {
    const q: Record<string, unknown> = { userId };
    if (q0.view) q.status = q0.view === 'waiting' ? 'pending' : { $ne: 'pending' };
    if (q0.status) q.status = q0.status;
    await this.db.approvals.updateMany({ userId, status: { $in: ['pending', 'approved'] }, expiresAt: { $lt: new Date() } }, { $set: { status: 'expired' }, $unset: { tokenHash: 1 } });
    const [items, total] = await Promise.all([this.db.approvals.find(q).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), this.db.approvals.countDocuments(q)]);
    const ctx = await this.context(userId);
    const rows = await Promise.all(items.map(async (d: any) => ({ ...this.view(d), detail: describeApproval(d, ctx), caution: await this.caution(userId, d) })));
    return paged(rows, total, page, limit);
  }

  private view(d: any) {
    const { tokenHash: _t, ...rest } = d;
    return { ...rest, id: String(d._id) };
  }
}

/** `documentsAnyway`: the extra yes when documents go to a contact whose opening looks suspicious. */
const decisionSchema = z.object({ approve: z.boolean(), documentsAnyway: z.boolean().default(false) });
const listQuery = z.object({ status: z.enum(['pending', 'approved', 'rejected', 'expired', 'executed', 'failed', 'replaced', 'cancelled']).optional(), view: z.enum(['waiting', 'history']).optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) });

@ApiTags('approvals')
@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly svc: ApprovalsService) {}
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q, q.page, q.limit);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  /** Human-only: requires the browser session and CSRF token. Agents have no tool that calls this. */
  @Post(':id/decision')
  decide(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(decisionSchema)) b: z.infer<typeof decisionSchema>) {
    return this.svc.decide(u.id, id, b.approve, b.documentsAnyway);
  }
}

@Module({ providers: [ApprovalsService], controllers: [ApprovalsController], exports: [ApprovalsService] })
export class ApprovalsModule {}
