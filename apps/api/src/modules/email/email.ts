import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Logger, Module, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { emailSendSchema } from '@careeros/shared';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, TokenScope } from '../../common/common';
import { recordSent } from '../../common/sent-log';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { config } from '../../config';
import { DocumentsModule, DocumentsService } from '../documents/documents';
import { ResumeModule, ResumeService } from '../resume/resume';
import { ApprovalsModule, ApprovalsService } from '../approvals/approvals';
import { CommunicationsModule, CommunicationsService } from '../communications/communications';

/** Minimum scopes: send only (no inbox read access) + the account's email address for display. */
export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send', 'openid', 'email'];
const APPROVAL_TTL_MS = 15 * 60_000;

type SendInput = z.infer<typeof emailSendSchema>;
const previewSchema = emailSendSchema.omit({ approvalId: true, approvalToken: true });
type PreviewInput = z.infer<typeof previewSchema>;

export function payloadHash(p: { to: string; subject: string; body: string; attachmentIds?: string[] | null }) {
  return createHash('sha256')
    .update(JSON.stringify([p.to.toLowerCase().trim(), p.subject, p.body, [...(p.attachmentIds ?? [])].sort()]))
    .digest('hex');
}

/** RFC 2822 message with optional attachments, base64url-encoded for the Gmail API. */
export function buildMime(m: { from?: string | null; to: string; subject: string; body: string; attachments?: Array<{ name: string; mime: string; buf: Buffer }> }) {
  const enc = (s: string) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
  const safe = (s: string) => s.replace(/[\r\n]+/g, ' ');
  const headers = [`To: ${safe(m.to)}`, ...(m.from ? [`From: ${safe(m.from)}`] : []), `Subject: ${enc(safe(m.subject))}`, 'MIME-Version: 1.0'];
  let raw: string;
  if (!m.attachments?.length) {
    raw = [...headers, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', Buffer.from(m.body).toString('base64')].join('\r\n');
  } else {
    const b = `careeros_${Date.now().toString(36)}`;
    const parts = [`--${b}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', Buffer.from(m.body).toString('base64')];
    for (const a of m.attachments) parts.push(`--${b}`, `Content-Type: ${a.mime}; name="${safe(a.name)}"`, `Content-Disposition: attachment; filename="${safe(a.name)}"`, 'Content-Transfer-Encoding: base64', '', a.buf.toString('base64'));
    parts.push(`--${b}--`);
    raw = [...headers, `Content-Type: multipart/mixed; boundary="${b}"`, '', ...parts].join('\r\n');
  }
  return Buffer.from(raw).toString('base64url');
}

@Injectable()
export class EmailService {
  private readonly log = new Logger('Email');
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly resumes: ResumeService,
    private readonly docs: DocumentsService,
    private readonly approvals: ApprovalsService,
    private readonly comms: CommunicationsService,
  ) {}

  configured() {
    const c = config();
    return !!(c.GOOGLE_CLIENT_ID && c.GOOGLE_CLIENT_SECRET);
  }

  async status(userId: string) {
    const acc: any = await this.db.emailAccounts.findOne({ userId, provider: 'gmail' }).lean();
    return {
      oauthConfigured: this.configured(),
      connected: acc?.status === 'connected',
      account: acc ? { email: acc.email, status: acc.status, scopes: acc.scopes, connectedAt: acc.connectedAt, lastError: acc.lastError } : null,
      scopes: GMAIL_SCOPES,
      note: this.configured() ? null : 'Gmail is not configured: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see docs/INTEGRATIONS.md). Drafts still work; copy them into your mail client.',
    };
  }

  async connectUrl(userId: string) {
    if (!this.configured()) throw new BadRequestException('Gmail OAuth is not configured on this server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).');
    const state = this.crypto.token(24);
    await this.db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { $set: { oauthState: this.crypto.hash(state) }, $setOnInsert: { status: 'revoked' } }, { upsert: true });
    const c = config();
    const p = new URLSearchParams({ client_id: c.GOOGLE_CLIENT_ID!, redirect_uri: c.GOOGLE_REDIRECT_URI, response_type: 'code', scope: GMAIL_SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` };
  }

  async callback(userId: string, code: string, state: string) {
    const acc: any = await this.db.emailAccounts.findOne({ userId, provider: 'gmail' }).select('+oauthState').lean();
    if (!acc?.oauthState || !this.crypto.safeEqual(acc.oauthState, this.crypto.hash(state))) throw new ForbiddenException('Invalid OAuth state');
    const c = config();
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: c.GOOGLE_CLIENT_ID!, client_secret: c.GOOGLE_CLIENT_SECRET!, redirect_uri: c.GOOGLE_REDIRECT_URI, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(20000),
    });
    const tok: any = await r.json().catch(() => ({}));
    if (!r.ok || !tok.access_token) {
      await this.db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { status: 'error', lastError: `Token exchange failed (${r.status}) ${tok.error ?? ''}`, oauthState: null });
      throw new BadRequestException('Google token exchange failed');
    }
    let email: string | null = null;
    if (tok.id_token) {
      try {
        email = JSON.parse(Buffer.from(tok.id_token.split('.')[1], 'base64url').toString()).email ?? null;
      } catch {
        email = null;
      }
    }
    const tokens = { refresh_token: tok.refresh_token, access_token: tok.access_token, expires_at: Date.now() + (tok.expires_in ?? 3600) * 1000 };
    await this.db.emailAccounts.updateOne(
      { userId, provider: 'gmail' },
      { status: 'connected', email, scopes: String(tok.scope ?? '').split(' ').filter(Boolean), tokenEnc: this.crypto.encrypt(JSON.stringify(tokens)), connectedAt: new Date(), lastError: null, oauthState: null },
    );
    await this.audit.log({ userId, action: 'email.gmail_connected', entity: 'email_account' });
    return { ok: true };
  }

  private async accessToken(userId: string): Promise<{ token: string; email: string | null }> {
    const acc: any = await this.db.emailAccounts.findOne({ userId, provider: 'gmail', status: 'connected' }).select('+tokenEnc').lean();
    if (!acc) throw new BadRequestException({ message: 'Gmail is not connected. Connect it in Settings → Integrations, or copy the draft into your mail client.', code: 'GMAIL_NOT_CONNECTED' });
    const t = JSON.parse(this.crypto.decrypt(acc.tokenEnc) ?? '{}');
    if (t.access_token && t.expires_at > Date.now() + 60_000) return { token: t.access_token, email: acc.email };
    if (!t.refresh_token) throw new BadRequestException('Gmail authorization expired; reconnect Gmail.');
    const c = config();
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: c.GOOGLE_CLIENT_ID!, client_secret: c.GOOGLE_CLIENT_SECRET!, refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
      signal: AbortSignal.timeout(20000),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      await this.db.emailAccounts.updateOne({ _id: acc._id }, { status: 'error', lastError: `Refresh failed (${r.status}) ${j.error ?? ''}` });
      throw new BadRequestException('Gmail token refresh failed; reconnect Gmail.');
    }
    t.access_token = j.access_token;
    t.expires_at = Date.now() + (j.expires_in ?? 3600) * 1000;
    await this.db.emailAccounts.updateOne({ _id: acc._id }, { tokenEnc: this.crypto.encrypt(JSON.stringify(t)) });
    return { token: t.access_token, email: acc.email };
  }

  async disconnect(userId: string) {
    const acc: any = await this.db.emailAccounts.findOne({ userId, provider: 'gmail' }).select('+tokenEnc').lean();
    if (!acc) return { ok: true };
    const t = acc.tokenEnc ? JSON.parse(this.crypto.decrypt(acc.tokenEnc) ?? '{}') : {};
    const tk = t.refresh_token ?? t.access_token;
    let revoked = false;
    if (tk) {
      try {
        const r = await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tk)}`, { method: 'POST', signal: AbortSignal.timeout(10000) });
        revoked = r.ok;
      } catch {
        revoked = false;
      }
    }
    await this.db.emailAccounts.updateOne({ _id: acc._id }, { status: 'revoked', tokenEnc: null });
    await this.audit.log({ userId, action: 'email.gmail_disconnected', entity: 'email_account', meta: { revokedAtGoogle: revoked } });
    return { ok: true, revokedAtGoogle: revoked };
  }

  /** Checks the records an email refers to and returns the attachment names the user will see. */
  private async validateRefs(userId: string, p: PreviewInput): Promise<string[]> {
    const names: string[] = [];
    for (const a of p.attachmentIds ?? []) {
      const [kind, id] = a.split(':');
      if (!/^[a-f0-9]{24}$/.test(id ?? '')) throw new BadRequestException(`Invalid attachment ${a}`);
      if (kind === 'resume') names.push(`Resume: ${((await this.resumes.get(userId, id)) as any).name}`);
      else if (kind === 'doc') names.push(((await this.docs.get(userId, id)) as any).title);
      else throw new BadRequestException(`Unknown attachment type ${kind}`);
    }
    const rec: any = p.recruiterId ? await this.db.recruiters.findOne({ _id: p.recruiterId, userId }).lean() : null;
    if (rec?.status === 'do_not_contact') throw new BadRequestException('This contact is marked Do Not Contact.');
    if (p.applicationId && !(await this.db.applications.exists({ _id: p.applicationId, userId, deletedAt: null }))) throw new BadRequestException('Application not found');
    return names;
  }

  /** Exactly what the user approves: recipient, subject, body and attachments of one stored email. */
  private approvalPayload(emailId: string, p: { to: string; subject: string; body: string; attachmentIds?: string[] | null }, attachments: string[]) {
    return { emailId, from: 'your connected Gmail account', to: p.to.trim().toLowerCase(), subject: p.subject, body: p.body, attachments, attachmentIds: [...(p.attachmentIds ?? [])].sort() };
  }

  /**
   * Step 1: store the exact message and open a central approval request for it (tier: external).
   * No token is returned here: only the user's decision on the confirmation screen issues one.
   */
  async preview(userId: string, input: PreviewInput, requestedBy: 'user' | 'ai' | 'automation' = 'user') {
    // An address saved on a contact files the email under that person, and honours their Do Not Contact mark.
    const byAddress: any = input.recruiterId ? null : await this.comms.contactByAddress(userId, input.to);
    const p = { ...input, recruiterId: input.recruiterId ?? (byAddress ? String(byAddress._id) : undefined) };
    const attachmentNames = await this.validateRefs(userId, p);
    const msg = await this.db.emails.create({
      userId,
      direction: 'outbound',
      to: p.to,
      subject: p.subject,
      body: p.body,
      attachmentIds: p.attachmentIds ?? [],
      attachmentNames,
      status: 'pending_approval',
      payloadHash: payloadHash(p),
      approvalExpiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
      applicationId: p.applicationId || undefined,
      recruiterId: p.recruiterId || undefined,
      outreachId: p.outreachId || undefined,
    });
    const approval = await this.approvals.request(userId, {
      action: 'email.send',
      tier: 'external',
      platform: 'gmail',
      target: p.to,
      summary: `Send an email to ${p.to}: “${p.subject}”${p.attachmentIds?.length ? ` with ${p.attachmentIds.length} attachment(s)` : ''}`,
      payload: this.approvalPayload(String(msg._id), p, attachmentNames),
      requestedBy,
    });
    await this.db.emails.updateOne({ _id: msg._id }, { $set: { approvalId: approval.id } });
    const st = await this.status(userId);
    return { id: String(msg._id), approval, expiresAt: approval.expiresAt, preview: { from: st.account?.email ?? null, to: p.to, subject: p.subject, body: p.body, attachments: p.attachmentIds ?? [], attachmentNames }, linkedTo: byAddress ? { contact: byAddress.name } : null, canSend: st.connected };
  }

  /** Step 2 (after the user approved): send exactly what was approved, once. */
  async send(userId: string, input: SendInput) {
    const msg: any = await this.db.emails.findOne({ userId, approvalId: input.approvalId, status: 'pending_approval' }).lean();
    if (!msg) throw new ForbiddenException({ message: 'No pending email for this approval. Preview the email again.', code: 'APPROVAL_INVALID' });
    const payload = this.approvalPayload(String(msg._id), input, msg.attachmentNames ?? []);
    try {
      await this.approvals.verify(userId, input.approvalId, input.approvalToken, payload, 'email.send');
    } catch (e) {
      throw new ForbiddenException({ message: (e as Error).message, code: /changed/.test((e as Error).message) ? 'APPROVAL_PAYLOAD_MISMATCH' : 'APPROVAL_INVALID' });
    }
    // Check the account before consuming the approval, so a missing connection doesn't waste it.
    const { token, email } = await this.accessToken(userId);
    await this.approvals.consume(userId, input.approvalId, input.approvalToken, payload, 'email.send');
    const claimed = await this.db.emails.updateOne({ _id: msg._id, status: 'pending_approval' }, { $set: { status: 'sending' } });
    if (!claimed.modifiedCount) throw new ForbiddenException('This email is already being sent.');
    try {
      const attachments = await Promise.all(
        (msg.attachmentIds ?? []).map(async (a: string) => {
          const [kind, id] = a.split(':');
          return kind === 'resume' ? this.resumes.export(userId, id, 'pdf') : this.docs.export(userId, id, 'pdf');
        }),
      );
      const raw = buildMime({ from: email, to: msg.to, subject: msg.subject, body: msg.body, attachments });
      const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(30000),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`Gmail API ${r.status}: ${j?.error?.message ?? 'send failed'}`);
      const now = new Date();
      await this.db.emails.updateOne({ _id: msg._id }, { status: 'sent', gmailId: j.id, threadId: j.threadId, sentAt: now, from: email });
      await this.approvals.recordResult(userId, input.approvalId, true, { gmailId: j.id });
      await this.afterSent(userId, msg, now);
      await this.audit.log({ userId, action: 'email.sent', entity: 'email_message', entityId: String(msg._id), meta: { to: msg.to, attachments: (msg.attachmentIds ?? []).length, approvalId: input.approvalId } });
      return { ok: true, id: String(msg._id), gmailId: j.id };
    } catch (e) {
      const err = (e as Error).message.slice(0, 300);
      await this.db.emails.updateOne({ _id: msg._id }, { status: 'failed', error: err });
      await this.approvals.recordResult(userId, input.approvalId, false, { error: err });
      this.log.warn(`send failed: ${err}`);
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException({ message: `Email was not sent: ${err}`, code: 'SEND_FAILED' });
    }
  }

  /**
   * An email from CareerOS to the person themselves: from the connected Gmail account to the same address, never to
   * anyone else. The standing permission is the daily email the user switched on; it holds for that one address.
   */
  async sendToSelf(userId: string, input: { subject: string; body: string }): Promise<{ to: string }> {
    const s: any = await this.db.settings.findOne({ userId }).select('digest').lean();
    const { token, email } = await this.accessToken(userId);
    if (!email) throw new BadRequestException('Gmail did not say which address is connected. Reconnect Gmail.');
    if (!s?.digest?.enabled || !s.digest.approvedAt || s.digest.to !== email) throw new ForbiddenException('The daily email is switched off, or another Gmail account is connected now. Switch it on again in Automation.');
    const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ raw: buildMime({ from: email, to: email, subject: input.subject, body: input.body, attachments: [] }) }),
      signal: AbortSignal.timeout(30000),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new BadRequestException(`Gmail API ${r.status}: ${j?.error?.message ?? 'send failed'}`);
    await this.audit.log({ userId, action: 'email.digest_sent', entity: 'email_account', meta: { gmailId: j.id } });
    return { to: email };
  }

  private async afterSent(userId: string, msg: any, now: Date) {
    if (msg.outreachId) await this.db.outreach.updateOne({ _id: msg.outreachId, userId }, { status: 'sent', sentAt: now, sentVia: 'gmail', emailMessageId: msg._id });
    await recordSent(this.db, userId, { at: now, channel: 'email', summary: msg.subject, to: msg.to, recruiterId: msg.recruiterId, applicationId: msg.applicationId, emailId: msg._id, outreachId: msg.outreachId });
  }
}

const callbackQuery = z.object({ code: z.string().max(2000).optional(), state: z.string().max(200).optional(), error: z.string().max(200).optional() });

@ApiTags('email')
@Controller('email')
export class EmailController {
  constructor(private readonly svc: EmailService) {}
  @TokenScope('read')
  @Get('status')
  status(@CurrentUser() u: AuthUser) {
    return this.svc.status(u.id);
  }
  @Post('gmail/connect')
  connect(@CurrentUser() u: AuthUser) {
    return this.svc.connectUrl(u.id);
  }
  /** Google redirects the browser here (same-site, session cookie present). */
  @Get('gmail/callback')
  async callback(@CurrentUser() u: AuthUser, @Query(new ZodPipe(callbackQuery)) q: z.infer<typeof callbackQuery>, @Res() res: Response) {
    const base = `${config().WEB_ORIGIN}/settings?tab=integrations`;
    if (q.error || !q.code || !q.state) return res.redirect(`${base}&gmail=denied`);
    try {
      await this.svc.callback(u.id, q.code, q.state);
      return res.redirect(`${base}&gmail=connected`);
    } catch {
      return res.redirect(`${base}&gmail=error`);
    }
  }
  @Post('gmail/disconnect')
  disconnect(@CurrentUser() u: AuthUser) {
    return this.svc.disconnect(u.id);
  }
  @Post('preview')
  preview(@CurrentUser() u: AuthUser, @Body(new ZodPipe(previewSchema)) b: PreviewInput) {
    return this.svc.preview(u.id, b);
  }
  @TokenScope('send_approved')
  @Post('send')
  send(@CurrentUser() u: AuthUser, @Body(new ZodPipe(emailSendSchema)) b: SendInput) {
    return this.svc.send(u.id, b);
  }
}

@Module({ imports: [ResumeModule, DocumentsModule, ApprovalsModule, CommunicationsModule], providers: [EmailService], controllers: [EmailController], exports: [EmailService] })
export class EmailModule {}
