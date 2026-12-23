import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Logger, Module, NotFoundException, Param, Post, Query, Res, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { emailSendSchema, limitText } from '@careeros/shared';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope, fileHeader } from '../../common/common';
import { recordReceived, recordSent } from '../../common/sent-log';
import { assertEmailLimit, limitsOf } from '../../common/safety';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { config } from '../../config';
import { DocumentsModule, DocumentsService } from '../documents/documents';
import { loadProposal, proposalFile } from '../freelance/proposal-doc';
import { ResumeExports } from '../resume/exports';
import { ResumeModule } from '../resume/resume.module';
import { ResumeService } from '../resume/resume';
import { ApprovalsModule, ApprovalsService, payloadHash as approvalHash } from '../approvals/approvals';
import { CommunicationsModule, CommunicationsService } from '../communications/communications';
import { NotificationsModule, NotificationsService } from '../notifications/notifications';
import { gmailGet, parseMail, searchesFor, type ReceivedMail } from './gmail-read';

/** Minimum scopes: send only (no inbox read access) + the account's email address for display. */
export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send', 'openid', 'email'];
/** Asked for only when the user switches on reading answers. Google gives no narrower permission for reading. */
export const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
/** A scheduled email goes out within this time, or not at all. */
export const SCHEDULE_GRACE_MS = 10 * 60_000;
const SCHEDULE_MIN_MS = 2 * 60_000;
const SCHEDULE_MAX_MS = 90 * 86400_000;

/** Google did not answer, for example because there is no internet. The sign-in may be fine, so it stays, and nothing has left. */
export class GmailUnreachable extends ServiceUnavailableException {
  constructor() {
    super({ message: 'Gmail cannot be reached. Nothing was sent. Check the internet connection and try again.', code: 'GMAIL_UNREACHABLE' });
  }
}
/** Failures before a request leaves this computer. Every other break in the line leaves open whether Gmail got it. */
const neverLeft = (e: unknown) => ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'].includes(((e as any)?.cause?.code ?? (e as any)?.code) as string);

type SendInput = z.infer<typeof emailSendSchema>;
const previewSchema = emailSendSchema.omit({ approvalId: true, approvalToken: true });
type PreviewInput = z.infer<typeof previewSchema>;
type By = 'user' | 'ai' | 'automation';
interface PreviewOptions {
  /** Set for a scheduled email: when it goes out. */
  sendAt?: Date;
  /** Set for an answer in an existing Gmail conversation. */
  thread?: { threadId: string; inReplyTo?: string | null } | null;
}
const scheduleSchema = previewSchema.extend({ sendAt: z.string().datetime({ offset: true }) });
const confirmSchema = z.object({ approvalId: z.string().regex(/^[a-f0-9]{24}$/), approvalToken: z.string().min(10).max(200) });
const editSchema = z.object({ to: emailSendSchema.shape.to.optional(), subject: emailSendSchema.shape.subject.optional(), body: emailSendSchema.shape.body.optional(), sendAt: z.string().datetime({ offset: true }).optional() });
const readingSchema = z.object({ enabled: z.boolean() });
const connectSchema = z.object({ read: z.boolean().default(false), from: z.enum(['accounts', 'onboarding']).optional(), use: z.enum(['replies', 'alerts']).default('replies') });

/** "Thu 24 Dec 2026, 09:00 (Asia/Kolkata)" */
const whenText = (d: Date, tz: string) => `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }).replace(',', '')}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })} (${tz})`;

export function payloadHash(p: { to: string; subject: string; body: string; attachmentIds?: string[] | null }) {
  return createHash('sha256')
    .update(JSON.stringify([p.to.toLowerCase().trim(), p.subject, p.body, [...(p.attachmentIds ?? [])].sort()]))
    .digest('hex');
}

/** RFC 2822 message with optional attachments, base64url-encoded for the Gmail API. */
export function buildMime(m: { from?: string | null; to: string; subject: string; body: string; inReplyTo?: string | null; attachments?: Array<{ name: string; mime: string; buf: Buffer }> }) {
  const enc = (s: string) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
  const safe = (s: string) => s.replace(/[\r\n]+/g, ' ');
  const headers = [`To: ${safe(m.to)}`, ...(m.from ? [`From: ${safe(m.from)}`] : []), `Subject: ${enc(safe(m.subject))}`, ...(m.inReplyTo ? [`In-Reply-To: ${safe(m.inReplyTo)}`, `References: ${safe(m.inReplyTo)}`] : []), 'MIME-Version: 1.0'];
  let raw: string;
  if (!m.attachments?.length) {
    raw = [...headers, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', Buffer.from(m.body).toString('base64')].join('\r\n');
  } else {
    const b = `careeros_${Date.now().toString(36)}`;
    const parts = [`--${b}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', Buffer.from(m.body).toString('base64')];
    for (const a of m.attachments) parts.push(`--${b}`, `Content-Type: ${a.mime}`, `Content-Disposition: ${fileHeader(safe(a.name))}`, 'Content-Transfer-Encoding: base64', '', a.buf.toString('base64'));
    parts.push(`--${b}--`);
    raw = [...headers, `Content-Type: multipart/mixed; boundary="${b}"`, '', ...parts].join('\r\n');
  }
  return Buffer.from(raw).toString('base64url');
}

/** Letters come as `doc:<id>` from the Email Center and as `document:<id>` from the Application Assistant. */
const isLetter = (kind?: string) => kind === 'doc' || kind === 'document';

/** A file as it was made for the approval. */
interface PinnedFile { ref: string; exportId: string; sha256: string; name: string; number: number | null; fixedId: string | null }

@Injectable()
export class EmailService {
  private readonly log = new Logger('Email');
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly resumes: ResumeService,
    private readonly exports: ResumeExports,
    private readonly docs: DocumentsService,
    private readonly approvals: ApprovalsService,
    private readonly comms: CommunicationsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** What other modules do once Gmail confirmed an email, such as recording the application it belongs to. */
  private readonly sentHooks: Array<(userId: string, msg: any) => Promise<void>> = [];
  onSent(fn: (userId: string, msg: any) => Promise<void>) {
    this.sentHooks.push(fn);
  }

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
      reading: { allowed: acc?.status === 'connected' && !!acc?.scopes?.includes(GMAIL_READ_SCOPE), enabled: acc?.status === 'connected' && !!acc?.reading?.enabled, lastCheckedAt: acc?.reading?.lastCheckedAt ?? null, lastError: acc?.reading?.lastError ?? null },
      note: this.configured() ? null : 'Gmail is not configured: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see docs/INTEGRATIONS.md). Drafts still work; copy them into your mail client.',
    };
  }

  async connectUrl(userId: string, read = false, from?: string, use: 'replies' | 'alerts' = 'replies') {
    if (!this.configured()) throw new BadRequestException('Gmail OAuth is not configured on this server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).');
    // A sign-in that ended is renewed as it was: who had answers read does not have to switch that on again.
    const old: any = await this.db.emailAccounts.findOne({ userId, provider: 'gmail' }).select('status reading alerts.enabled').lean();
    const asked = read ? use : null;
    read ||= (old?.status === 'error' || !!old?.alerts?.enabled) && !!(old.reading?.enabled || old.alerts?.enabled);
    const state = this.crypto.token(24);
    await this.db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { $set: { oauthState: this.crypto.hash(state), oauthFrom: from ?? null, oauthFor: asked }, $setOnInsert: { status: 'revoked' } }, { upsert: true });
    const c = config();
    const p = new URLSearchParams({ client_id: c.GOOGLE_CLIENT_ID!, redirect_uri: c.GOOGLE_REDIRECT_URI, response_type: 'code', scope: [...GMAIL_SCOPES, ...(read ? [GMAIL_READ_SCOPE] : [])].join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` };
  }

  /** The page the user pressed “Connect” on. */
  async askedFrom(userId: string): Promise<string | null> {
    return ((await this.db.emailAccounts.findOne({ userId, provider: 'gmail' }).select('oauthFrom').lean()) as any)?.oauthFrom ?? null;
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
    // Reading answers is switched on by the permission only when it was asked for that. Asked for alerts, or renewed: it stays as it was.
    const canRead = String(tok.scope ?? '').split(' ').includes(GMAIL_READ_SCOPE);
    const answers = canRead && (acc.oauthFor === 'alerts' || acc.oauthFor === null ? !!acc.reading?.enabled : true);
    const tokens = { refresh_token: tok.refresh_token, access_token: tok.access_token, expires_at: Date.now() + (tok.expires_in ?? 3600) * 1000 };
    await this.db.emailAccounts.updateOne(
      { userId, provider: 'gmail' },
      { status: 'connected', email, scopes: String(tok.scope ?? '').split(' ').filter(Boolean), tokenEnc: this.crypto.encrypt(JSON.stringify(tokens)), connectedAt: new Date(), lastError: null, oauthState: null, reading: answers ? { enabled: true, enabledAt: new Date() } : { enabled: false }, ...(canRead ? {} : { 'alerts.enabled': false }) },
    );
    await this.audit.log({ userId, action: 'email.gmail_connected', entity: 'email_account' });
    return { ok: true };
  }

  /** `renew` asks for a new one even when the stored one should still work: Gmail just refused it. */
  async accessToken(userId: string, renew = false): Promise<{ token: string; email: string | null }> {
    const acc: any = await this.db.emailAccounts.findOne({ userId, provider: 'gmail', status: 'connected' }).select('+tokenEnc').lean();
    if (!acc) throw new BadRequestException({ message: 'Gmail is not connected. Connect it in Accounts, or copy the text into your own mail program.', code: 'GMAIL_NOT_CONNECTED' });
    const t = JSON.parse(this.crypto.decrypt(acc.tokenEnc) ?? '{}');
    if (!renew && t.access_token && t.expires_at > Date.now() + 60_000) return { token: t.access_token, email: acc.email };
    if (!t.refresh_token) return this.signInEnded(userId, acc, 'no lasting permission');
    const c = config();
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: c.GOOGLE_CLIENT_ID!, client_secret: c.GOOGLE_CLIENT_SECRET!, refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
      signal: AbortSignal.timeout(20000),
    }).catch(() => null);
    const j: any = await r?.json().catch(() => ({}));
    if (!r?.ok || !j?.access_token) {
      // Only a clear no ends the sign-in. A Google that is down, busy or out of reach does not.
      if (!r || ![400, 401, 403].includes(r.status)) throw new GmailUnreachable();
      return this.signInEnded(userId, acc, `${j?.error ?? r.status}`);
    }
    t.access_token = j.access_token;
    t.expires_at = Date.now() + (j.expires_in ?? 3600) * 1000;
    await this.db.emailAccounts.updateOne({ _id: acc._id }, { tokenEnc: this.crypto.encrypt(JSON.stringify(t)) });
    return { token: t.access_token, email: acc.email };
  }

  /** Google ended the sign-in: after 7 days while the Google project is in test mode, after a new password, or when the user removed CareerOS there. */
  private async signInEnded(userId: string, acc: any, why: string): Promise<never> {
    await this.db.emailAccounts.updateOne({ _id: acc._id }, { status: 'error', lastError: `Google ended the sign-in (${why}).` });
    await this.notifications.notify(userId, {
      type: 'integration_failure', title: 'Gmail: please sign in again', link: '/accounts?open=gmail',
      body: `Google ended the sign-in. Until you connect Gmail again, CareerOS sends no email${acc.reading?.enabled ? ' and reads no answers' : ''}${acc.alerts?.enabled ? ' and no job alerts' : ''}.`, dedupeKey: `gmail_ended:${+new Date(acc.connectedAt ?? 0)}`,
    });
    throw new BadRequestException({ message: 'Google ended the sign-in. Nothing was sent. Connect Gmail again in Accounts.', code: 'GMAIL_SIGN_IN' });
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
    await this.db.emailAccounts.updateOne({ _id: acc._id }, { status: 'revoked', tokenEnc: null, 'reading.enabled': false, 'alerts.enabled': false });
    await this.audit.log({ userId, action: 'email.gmail_disconnected', entity: 'email_account', meta: { revokedAtGoogle: revoked } });
    return { ok: true, revokedAtGoogle: revoked };
  }

  /** Throws when today's own limit is reached, before the user reads and approves something that cannot go out. */
  withinLimit(userId: string) {
    return assertEmailLimit(this.db, userId);
  }

  /** Asks Google whether the permission still works, without reading or sending anything. */
  async test(userId: string): Promise<{ ok: boolean; detail: string }> {
    const { token, email } = await this.accessToken(userId);
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ access_token: token }), signal: AbortSignal.timeout(15000) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, detail: `Google no longer accepts the permission (${r.status}). Connect Gmail again.` };
    const may = String(j.scope ?? '').split(' ');
    if (!may.includes(GMAIL_SCOPES[0]!)) return { ok: false, detail: 'Google did not give the permission to send. Connect Gmail again and tick it.' };
    return { ok: true, detail: `Google confirms ${email ?? 'the account'}: sending${may.includes(GMAIL_READ_SCOPE) ? ' and reading' : ' only'}.` };
  }

  /** Checks the records an email refers to and returns the attachment names the user will see. */
  private async validateRefs(userId: string, p: PreviewInput): Promise<string[]> {
    const names: string[] = [];
    for (const a of p.attachmentIds ?? []) {
      const [kind, id, v] = a.split(':');
      if (!/^[a-f0-9]{24}$/.test(id ?? '')) throw new BadRequestException(`Invalid attachment ${a}`);
      if (kind === 'resume') names.push(`Resume: ${((await this.resumes.get(userId, id)) as any).name}`);
      else if (isLetter(kind)) names.push(((await this.docs.get(userId, id)) as any).title);
      else if (kind === 'proposal' && /^\d+$/.test(v ?? '')) names.push(`Proposal v${v}: ${(await loadProposal(this.db, userId, id!, Number(v))).x.title}`);
      else throw new BadRequestException(`Unknown attachment type ${kind}`);
    }
    const rec: any = p.recruiterId ? await this.db.recruiters.findOne({ _id: p.recruiterId, userId }).lean() : null;
    if (rec?.status === 'do_not_contact') throw new BadRequestException('This contact is marked Do Not Contact.');
    if (p.applicationId && !(await this.db.applications.exists({ _id: p.applicationId, userId, deletedAt: null }))) throw new BadRequestException('Application not found');
    return names;
  }

  /** Switch reading answers on or off. On needs the Google permission, which only the Google page can give. */
  async setReading(userId: string, enabled: boolean) {
    const st = await this.status(userId);
    if (enabled && !st.reading.allowed) throw new BadRequestException({ message: 'Google has not allowed reading yet. Reconnect Gmail with reading switched on.', code: 'READ_PERMISSION_MISSING' });
    await this.db.emailAccounts.updateOne({ userId, provider: 'gmail' }, { $set: { 'reading.enabled': enabled, 'reading.lastError': null, ...(enabled ? { 'reading.enabledAt': new Date() } : {}) } });
    await this.audit.log({ userId, action: enabled ? 'email.reading_on' : 'email.reading_off', entity: 'email_account' });
    return (await this.status(userId)).reading;
  }

  /** Exactly what the user approves: recipient, subject, body and attachments of one stored email. */
  private approvalPayload(emailId: string, p: { to: string; subject: string; body: string; attachmentIds?: string[] | null; inReplyTo?: string | null; files?: PinnedFile[] | null }, attachments: string[]) {
    return { emailId, from: 'your connected Gmail account', to: p.to.trim().toLowerCase(), subject: p.subject, body: p.body, attachments, attachmentIds: [...(p.attachmentIds ?? [])].sort(), ...(p.inReplyTo ? { inThread: true } : {}), ...(p.files?.length ? { files: p.files.map((f) => ({ name: f.name, version: f.number, exportId: f.exportId, sha256: f.sha256 })) } : {}) };
  }

  /** A scheduled email is approved for one account and one time as well, and for the attachments as they are now. */
  private schedulePayload(msg: any, sendAtText: string) {
    return { ...this.approvalPayload(String(msg._id), msg, msg.attachmentNames ?? []), from: msg.approvedFrom, sendAt: new Date(msg.sendAt).toISOString(), sendAtText, attachmentHash: msg.attachmentHash };
  }

  /** Makes each attached resume and letter now, and keeps the file: you approve this file, and this file is sent. */
  private async pin(userId: string, ids: string[]): Promise<PinnedFile[]> {
    const out: PinnedFile[] = [];
    for (const ref of ids) {
      const [kind, id] = ref.split(':') as [string, string];
      if (kind === 'resume') {
        const r: any = await this.resumes.get(userId, id);
        if (r.kind !== 'version') continue;
        const v = await this.resumes.drafts.forUse(userId, r, 'attached');
        const f = await this.resumes.export(userId, id, 'pdf', { fixedId: v._id, usedFor: 'email' });
        out.push(await this.exports.pin(userId, { ref, resumeId: id, versionId: v._id, number: v.number, name: f.name, buf: f.buf, usedFor: 'email' }));
      } else if (isLetter(kind)) {
        const d: any = await this.docs.get(userId, id);
        const f = await this.docs.export(userId, id, 'pdf', 'email');
        out.push(await this.exports.pin(userId, { ref, documentId: id, number: d.version, name: f.name, buf: f.buf, usedFor: 'email' }));
      }
    }
    return out;
  }

  /** A fingerprint of what the attachments say. It changes when the resume, its profile items or the letter change. */
  private async attachmentHash(userId: string, ids: string[]): Promise<string> {
    const parts = await Promise.all(
      [...ids].sort().map(async (a) => {
        const [kind, id, v] = a.split(':') as [string, string, string?];
        if (kind === 'proposal') {
          const { x, version } = await loadProposal(this.db, userId, id, Number(v));
          return [a, x.title, x.client, version.text, version.plan];
        }
        const r: any = kind === 'resume' ? await this.resumes.get(userId, id) : await this.docs.get(userId, id);
        return [a, kind === 'resume' ? await this.resumes.buildDocument(userId, r) : r.content];
      }),
    );
    return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  }

  /**
   * Step 1: store the exact message and open a central approval request for it (tier: external).
   * No token is returned here: only the user's decision on the confirmation screen issues one.
   */
  async preview(userId: string, input: PreviewInput, requestedBy: By = 'user', opt: PreviewOptions = {}) {
    // An address saved on a contact files the email under that person, and honours their Do Not Contact mark.
    const byAddress: any = input.recruiterId ? null : await this.comms.contactByAddress(userId, input.to);
    const p = { ...input, recruiterId: input.recruiterId ?? (byAddress ? String(byAddress._id) : undefined) };
    const attachmentNames = await this.validateRefs(userId, p);
    const files = await this.pin(userId, p.attachmentIds ?? []);
    const st = await this.status(userId);
    let later: { sendAt: Date; approvedFrom: string; attachmentHash: string } | null = null;
    if (opt.sendAt) {
      if (!st.connected || !st.account?.email) throw new BadRequestException({ message: 'Connect Gmail before you schedule an email. You approve it for one account.', code: 'GMAIL_NOT_CONNECTED' });
      const wait = +opt.sendAt - Date.now();
      if (wait < SCHEDULE_MIN_MS) throw new BadRequestException('Choose a time at least two minutes from now.');
      if (wait > SCHEDULE_MAX_MS) throw new BadRequestException('Choose a time within the next 90 days.');
      later = { sendAt: opt.sendAt, approvedFrom: st.account.email, attachmentHash: await this.attachmentHash(userId, p.attachmentIds ?? []) };
    }
    // One draft has one open request. A new one takes the place of the old one.
    if (p.outreachId) await this.endPending(userId, p.outreachId, 'A newer request took its place.', 'replaced');
    const msg = await this.db.emails.create({
      userId,
      direction: 'outbound',
      to: p.to,
      subject: p.subject,
      body: p.body,
      attachmentIds: p.attachmentIds ?? [],
      attachmentNames,
      files,
      status: 'pending_approval',
      payloadHash: payloadHash(p),
      applicationId: p.applicationId || undefined,
      recruiterId: p.recruiterId || undefined,
      outreachId: p.outreachId || undefined,
      ...(opt.thread ? { threadId: opt.thread.threadId, inReplyTo: opt.thread.inReplyTo ?? undefined } : {}),
      ...(later ?? {}),
    });
    const sendAtText = later ? whenText(later.sendAt, await this.db.timeZone(userId)) : '';
    const what = `an email to ${p.to}: “${p.subject}”${p.attachmentIds?.length ? ` with ${p.attachmentIds.length} attachment(s)` : ''}`;
    const approval = await this.approvals.request(userId, {
      action: later ? 'email.schedule' : 'email.send',
      tier: 'external',
      platform: 'gmail',
      target: p.to,
      summary: later ? `Send ${what} on ${sendAtText}` : `Send ${what}`,
      payload: later ? this.schedulePayload(msg.toObject(), sendAtText) : this.approvalPayload(String(msg._id), msg.toObject(), attachmentNames),
      requestedBy,
    });
    await this.db.emails.updateOne({ _id: msg._id }, { $set: { approvalId: approval.id, approvalExpiresAt: approval.expiresAt } });
    return { id: String(msg._id), approval, expiresAt: approval.expiresAt, preview: { from: st.account?.email ?? null, to: p.to, subject: p.subject, body: p.body, attachments: p.attachmentIds ?? [], attachmentNames, sendAt: later?.sendAt ?? null }, linkedTo: byAddress ? { contact: byAddress.name } : null, canSend: st.connected };
  }

  /**
   * Change an email that waits for approval, or prepare one again that expired or failed. The old request ends and a new
   * one takes its place, so nothing is ever sent with a text the user did not see.
   */
  async editPending(userId: string, approvalId: string, b: z.infer<typeof editSchema>, requestedBy: By = 'user') {
    const [msg, old]: any[] = await Promise.all([
      this.db.emails.findOne({ userId, approvalId, direction: 'outbound' }).lean(),
      this.db.approvals.findOne({ _id: approvalId, userId }).lean(),
    ]);
    if (!msg || !old) throw new NotFoundException('Email not found');
    if (msg.status === 'sent' || msg.status === 'sending') throw new BadRequestException('This email was already sent.');
    if (msg.status === 'scheduled') throw new BadRequestException('This email is scheduled. Cancel the schedule first.');
    const input = {
      to: b.to ?? msg.to,
      subject: b.subject ?? msg.subject,
      body: b.body ?? msg.body,
      attachmentIds: msg.attachmentIds ?? [],
      applicationId: msg.applicationId ? String(msg.applicationId) : undefined,
      recruiterId: msg.recruiterId && (!b.to || b.to === msg.to) ? String(msg.recruiterId) : undefined,
      outreachId: msg.outreachId ? String(msg.outreachId) : undefined,
    } as PreviewInput;
    // A schedule keeps its time while that lies ahead. Past it, the email is prepared for sending now.
    const at = b.sendAt ? new Date(b.sendAt) : msg.sendAt && +new Date(msg.sendAt) > Date.now() + SCHEDULE_MIN_MS ? new Date(msg.sendAt) : undefined;
    const next = await this.preview(userId, input, requestedBy, { sendAt: at, thread: msg.threadId ? { threadId: msg.threadId, inReplyTo: msg.inReplyTo } : null });
    await this.approvals.close(userId, approvalId, 'replaced', { replacedBy: next.approval.id });
    await this.db.emails.updateOne({ _id: msg._id, status: 'pending_approval' }, { $set: { status: 'cancelled' } });
    await this.db.applySessions.updateMany({ userId, emailApprovalId: approvalId }, { $set: { emailApprovalId: next.approval.id } });
    if (msg.outreachId && (input.subject !== msg.subject || input.body !== msg.body)) {
      const o: any = await this.db.outreach.findOne({ _id: msg.outreachId, userId }).select('subject body status').lean();
      if (o && !['sent', 'replied'].includes(o.status)) await this.db.outreach.updateOne({ _id: o._id }, { $set: { subject: input.subject, body: input.body, status: 'draft' }, $push: { revisions: { $each: [{ at: new Date(), subject: o.subject, body: o.body }], $slice: -20 } } });
    }
    return next;
  }

  private async approvedMessage(userId: string, approvalId: string, approvalToken: string, payload: (msg: any) => unknown, action: string) {
    const msg: any = await this.db.emails.findOne({ userId, approvalId, status: 'pending_approval' }).lean();
    if (!msg) throw new ForbiddenException({ message: 'No pending email for this approval. Preview the email again.', code: 'APPROVAL_INVALID' });
    const expected = payload(msg);
    try {
      await this.approvals.verify(userId, approvalId, approvalToken, expected, action);
    } catch (e) {
      throw new ForbiddenException({ message: (e as Error).message, code: /changed/.test((e as Error).message) ? 'APPROVAL_PAYLOAD_MISMATCH' : 'APPROVAL_INVALID' });
    }
    return { msg, payload: expected };
  }

  /** Step 2 (after the user approved): send exactly what was approved, once. */
  async send(userId: string, input: SendInput) {
    await assertEmailLimit(this.db, userId);
    const { msg, payload } = await this.approvedMessage(userId, input.approvalId, input.approvalToken, (m) => this.approvalPayload(String(m._id), { ...input, inReplyTo: m.inReplyTo, files: m.files }, m.attachmentNames ?? []), 'email.send');
    // Check the account before consuming the approval, so a missing connection doesn't waste it.
    const account = await this.accessToken(userId);
    await this.approvals.consume(userId, input.approvalId, input.approvalToken, payload, 'email.send');
    const claimed = await this.db.emails.updateOne({ _id: msg._id, status: 'pending_approval' }, { $set: { status: 'sending' } });
    if (!claimed.modifiedCount) throw new ForbiddenException('This email is already being sent.');
    return this.deliver(userId, msg, account);
  }

  /** Hand one approved and claimed email to Gmail and write down what Gmail answered. */
  private async deliver(userId: string, msg: any, { token, email }: { token: string; email: string | null }, /** Put it back on the clock when it could not leave. */ again = false) {
    const approvalId = String(msg.approvalId);
    let gmailId: string;
    try {
      const attachments = await Promise.all(
        (msg.attachmentIds ?? []).map(async (a: string) => {
          const [kind, id, v] = a.split(':') as [string, string, string?];
          if (kind === 'proposal') {
            const { x, version } = await loadProposal(this.db, userId, id, Number(v));
            const me: any = await this.db.profiles.findOne({ userId }).select('fullName').lean();
            return proposalFile(x, version, 'pdf', await this.db.timeZone(userId), me?.fullName);
          }
          const kept = ((msg.files ?? []) as PinnedFile[]).find((f) => f.ref === a);
          if (kept) return this.exports.pinned(userId, kept);
          return kind === 'resume' ? this.resumes.export(userId, id, 'pdf', { usedFor: 'email' }) : this.docs.export(userId, id, 'pdf');
        }),
      );
      const raw = buildMime({ from: email, to: msg.to, subject: msg.subject, body: msg.body, inReplyTo: msg.inReplyTo, attachments });
      const post = (key: string) =>
        fetch(SEND_URL, {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ raw, ...(msg.threadId ? { threadId: msg.threadId } : {}) }),
          signal: AbortSignal.timeout(30000),
        }).catch((e: Error) => {
          if (neverLeft(e)) throw new GmailUnreachable();
          throw new Error('the line broke while sending. Look in your Gmail “Sent” folder before you send it again.');
        });
      let r = await post(token);
      // Refused before it was read: ask Google once whether the sign-in still holds.
      if (r.status === 401) r = await post((await this.accessToken(userId, true)).token);
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`Gmail API ${r.status}: ${j?.error?.message ?? 'send failed'}`);
      gmailId = j.id;
      const now = new Date();
      await this.db.emails.updateOne({ _id: msg._id }, { status: 'sent', gmailId: j.id, threadId: j.threadId, sentAt: now, from: email });
      await this.exports.sentOut(userId, ((msg.files ?? []) as PinnedFile[]).map((f) => f.exportId));
      await this.approvals.recordResult(userId, approvalId, true, { gmailId: j.id });
      await this.afterSent(userId, msg, now);
      await this.audit.log({ userId, action: 'email.sent', entity: 'email_message', entityId: String(msg._id), meta: { to: msg.to, attachments: (msg.attachmentIds ?? []).length, approvalId } });
    } catch (e) {
      if (again && e instanceof GmailUnreachable) {
        await this.db.emails.updateOne({ _id: msg._id }, { $set: { status: 'scheduled' } });
        throw e;
      }
      const err = (e as Error).message.slice(0, 300);
      await this.db.emails.updateOne({ _id: msg._id }, { status: 'failed', error: err });
      await this.approvals.recordResult(userId, approvalId, false, { error: err });
      this.log.warn(`send failed: ${err}`);
      if (e instanceof BadRequestException || e instanceof GmailUnreachable) throw e;
      throw new BadRequestException({ message: `Email was not sent: ${err}`, code: 'SEND_FAILED' });
    }
    // The email is out. A problem in the bookkeeping of another module must not report it as failed.
    for (const h of this.sentHooks) await h(userId, { ...msg, gmailId }).catch((e: Error) => this.log.warn(`after send: ${e.message}`));
    return { ok: true, id: String(msg._id), gmailId };
  }

  // ---------- scheduled email ----------

  /** After the user approved text, address, attachments, account and time: put it on the clock. */
  async confirmSchedule(userId: string, b: z.infer<typeof confirmSchema>) {
    const tz = await this.db.timeZone(userId);
    const doc: any = await this.db.approvals.findOne({ _id: b.approvalId, userId }).select('payload').lean();
    const { msg, payload } = await this.approvedMessage(userId, b.approvalId, b.approvalToken, (m) => this.schedulePayload(m, doc?.payload?.sendAtText ?? whenText(new Date(m.sendAt), tz)), 'email.schedule');
    if (+new Date(msg.sendAt) <= Date.now()) throw new BadRequestException('That time has passed. Choose another time.');
    await this.approvals.consume(userId, b.approvalId, b.approvalToken, payload, 'email.schedule');
    const claimed = await this.db.emails.updateOne({ _id: msg._id, status: 'pending_approval' }, { $set: { status: 'scheduled' } });
    if (!claimed.modifiedCount) throw new ForbiddenException('This email is already scheduled.');
    const s = await this.db.scheduled.create({ userId, emailId: msg._id, approvalId: msg.approvalId, outreachId: msg.outreachId, sendAt: msg.sendAt });
    await this.approvals.note(userId, b.approvalId, { scheduledFor: msg.sendAt });
    if (msg.outreachId) await this.db.outreach.updateOne({ _id: msg.outreachId, userId }, { $set: { status: 'approved', approvedAt: new Date() } });
    await this.audit.log({ userId, action: 'email.scheduled', entity: 'email_message', entityId: String(msg._id), meta: { sendAt: msg.sendAt } });
    return { ok: true, id: String(s._id), sendAt: msg.sendAt };
  }

  async listScheduled(userId: string) {
    const rows: any[] = await this.db.scheduled.find({ userId }).sort({ sendAt: -1 }).limit(50).lean();
    const mails = new Map((await this.db.emails.find({ userId, _id: { $in: rows.map((r) => r.emailId) } }).select('to subject body attachmentNames').lean()).map((m: any) => [String(m._id), m]));
    return rows.map((r) => {
      const m: any = mails.get(String(r.emailId));
      return { id: String(r._id), status: r.status, sendAt: r.sendAt, reason: r.reason ?? null, outreachId: r.outreachId ? String(r.outreachId) : null, approvalId: String(r.approvalId), to: m?.to ?? null, subject: m?.subject ?? null, body: m?.body ?? null, attachments: m?.attachmentNames ?? [] };
    });
  }

  /** Take planned emails off the clock: the user's own wish, or because the draft behind them changed. */
  async endSchedule(userId: string, which: { _id?: string; outreachId?: unknown }, status: 'cancelled' | 'changed', reason: string): Promise<number> {
    let n = 0;
    for (;;) {
      const s: any = await this.db.scheduled.findOneAndUpdate({ userId, status: 'scheduled', ...(which as object) }, { $set: { status, reason, finishedAt: new Date() } }, { new: true }).lean();
      if (!s) return n;
      n++;
      await this.db.emails.updateOne({ _id: s.emailId }, { $set: { status: 'cancelled', error: reason } });
      await this.approvals.close(userId, s.approvalId, 'cancelled', { error: reason });
    }
  }

  /** Close open requests for a draft. */
  async endPending(userId: string, outreachId: string, reason: string, status: 'cancelled' | 'replaced' = 'cancelled') {
    const open: any[] = await this.db.emails.find({ userId, outreachId, status: 'pending_approval', approvalId: { $ne: null } }).select('approvalId').lean();
    for (const m of open) {
      await this.approvals.close(userId, m.approvalId, status, { error: reason });
      await this.db.emails.updateOne({ _id: m._id, status: 'pending_approval' }, { $set: { status: 'cancelled', error: reason } });
    }
  }

  async cancelScheduled(userId: string, id: string) {
    if (!(await this.endSchedule(userId, { _id: id }, 'cancelled', 'You cancelled it before it was sent.'))) throw new BadRequestException('This email is no longer waiting to be sent.');
    return { ok: true };
  }

  /** What differs from the moment the user approved, or null when all is the same. */
  private async changedSince(userId: string, s: any, msg: any, from: string | null): Promise<string | null> {
    const approval: any = await this.db.approvals.findOne({ _id: s.approvalId, userId }).select('payload payloadHash decidedAt').lean();
    if (!approval || approvalHash(this.schedulePayload(msg, approval.payload?.sendAtText ?? '')) !== approval.payloadHash) return 'The email is not the one you approved.';
    if (from !== msg.approvedFrom) return 'Another Gmail account is connected now.';
    const o: any = msg.outreachId ? await this.db.outreach.findOne({ _id: msg.outreachId, userId }).select('subject body status').lean() : null;
    if (o && (o.status === 'discarded' || o.body !== msg.body || (o.subject ?? '') !== msg.subject)) return o.status === 'discarded' ? 'You discarded the draft.' : 'You changed the draft after approving it.';
    if (o && ['sent', 'replied'].includes(o.status)) return 'You already sent this message.';
    const rec: any = msg.recruiterId ? await this.db.recruiters.findOne({ _id: msg.recruiterId, userId }).select('name status deletedAt communications').lean() : null;
    if (rec?.status === 'do_not_contact') return `${rec.name} is marked Do Not Contact now.`;
    if (rec?.communications?.some((c: any) => c.direction === 'inbound' && approval.decidedAt && c.occurredAt > approval.decidedAt)) return `${rec.name} wrote to you in the meantime.`;
    const hash = await this.attachmentHash(userId, msg.attachmentIds ?? []).catch(() => null);
    return hash === msg.attachmentHash ? null : 'An attached document changed.';
  }

  /**
   * Send what is due. Each email is claimed first, so two processes never send it twice. One that is late, because
   * CareerOS was off, is not sent: the user is asked again.
   */
  async runDue(now = new Date()): Promise<Array<{ id: string; status: string }>> {
    const out: Array<{ id: string; status: string }> = [];
    // Stopped in the middle of a send: nobody knows if Gmail got it, so it is never tried again on its own. When a send began is
    // real time, so it is compared with the real clock and not with `now`: another run may be sending at this moment.
    const stuck: any[] = await this.db.scheduled.find({ status: 'sending', updatedAt: { $lt: new Date(Date.now() - SCHEDULE_GRACE_MS) } }).lean();
    for (const s of stuck) out.push(await this.finish(s, 'failed', 'CareerOS stopped while sending. Look in your Gmail “Sent” folder before you send it again.'));
    // What could not leave now waits for the next turn, not for the next round of this loop.
    const tried: unknown[] = [];
    for (;;) {
      const s: any = await this.db.scheduled.findOneAndUpdate({ status: 'scheduled', sendAt: { $lte: now }, _id: { $nin: tried } }, { $set: { status: 'sending' } }, { sort: { sendAt: 1 }, new: true }).lean();
      if (!s) return out;
      tried.push(s._id);
      out.push(await this.sendDue(s, now));
    }
  }

  private async sendDue(s: any, now: Date) {
    const userId = String(s.userId);
    const msg: any = await this.db.emails.findOne({ _id: s.emailId, userId, status: 'scheduled' }).lean();
    if (!msg) return this.finish(s, 'changed', 'The email is no longer there.');
    if (+now - +new Date(s.sendAt) > SCHEDULE_GRACE_MS) {
      const done = await this.finish(s, 'missed', s.reason ? 'Gmail could not be reached at that time.' : 'CareerOS was not running at that time.', msg);
      // Ask again: the same email, waiting for a new decision.
      await this.editPending(userId, String(msg.approvalId), {}, 'automation').catch((e: Error) => this.log.warn(`ask again: ${e.message}`));
      return done;
    }
    const later = async () => {
      await this.db.scheduled.updateOne({ _id: s._id }, { $set: { status: 'scheduled', reason: 'Gmail cannot be reached. CareerOS tries again for ten minutes.' } });
      return { id: String(s._id), status: 'waiting' };
    };
    let account: { token: string; email: string | null };
    try {
      account = await this.accessToken(userId);
    } catch (e) {
      if (e instanceof GmailUnreachable) return later();
      return this.finish(s, 'failed', (e as Error).message.slice(0, 200), msg);
    }
    const { email: left } = await limitsOf(this.db, userId, now);
    if (!left.left) {
      const done = await this.finish(s, 'missed', limitText('email', left.limit), msg);
      await this.editPending(userId, String(msg.approvalId), {}, 'automation').catch((e: Error) => this.log.warn(`ask again: ${e.message}`));
      return done;
    }
    const changed = await this.changedSince(userId, s, msg, account.email);
    if (changed) return this.finish(s, 'changed', changed, msg);
    await this.db.emails.updateOne({ _id: msg._id }, { $set: { status: 'sending' } });
    try {
      await this.deliver(userId, msg, account, true);
    } catch (e) {
      if (e instanceof GmailUnreachable) return later();
      return this.finish(s, 'failed', (e as Error).message.slice(0, 200), msg);
    }
    return this.finish(s, 'sent', null, msg);
  }

  private async finish(s: any, status: 'sent' | 'missed' | 'changed' | 'failed', reason: string | null, msg?: any) {
    const userId = String(s.userId);
    await this.db.scheduled.updateOne({ _id: s._id }, { $set: { status, reason, finishedAt: new Date() } });
    if (status !== 'sent') {
      await this.db.emails.updateOne({ _id: s.emailId, status: { $in: ['scheduled', 'sending'] } }, { $set: { status: status === 'failed' ? 'failed' : 'cancelled', error: reason } });
      if (status === 'failed') await this.approvals.recordResult(userId, String(s.approvalId), false, { error: reason });
      else await this.approvals.close(userId, s.approvalId, 'cancelled', { error: reason });
      if (s.outreachId) await this.db.outreach.updateOne({ _id: s.outreachId, userId, status: 'approved' }, { $set: { status: 'draft' } });
    }
    const title = status === 'sent' ? 'Scheduled email sent' : 'Scheduled email not sent';
    await this.notifications.notify(userId, { type: 'follow_up', title, body: `${msg ? `“${msg.subject}” to ${msg.to}. ` : ''}${reason ?? ''}`.trim(), link: status === 'missed' ? '/approvals' : '/inbox?view=sent', dedupeKey: `scheduled:${s._id}:${status}` });
    return { id: String(s._id), status };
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
    const r = await fetch(SEND_URL, {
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

const DAY = 86400_000;
const READ_EVERY_MS = 10 * 60_000;

/**
 * Answers from Gmail, only when the user switched it on. Google's permission covers the whole mailbox; this asks for
 * messages from saved contacts, from addresses the user wrote to from CareerOS, and in conversations started here.
 * Nothing else is fetched. The text is stored as data: it is shown and searched for questions, never followed.
 */
@Injectable()
export class GmailRepliesService {
  private readonly log = new Logger('GmailReplies');
  constructor(
    private readonly db: DbService,
    private readonly email: EmailService,
    private readonly notifications: NotificationsService,
  ) {}

  async check(userId: string, force = false, now = new Date()): Promise<{ checked: boolean; found: number; error?: string }> {
    const acc: any = await this.db.emailAccounts.findOne({ userId, provider: 'gmail', status: 'connected', 'reading.enabled': true }).lean();
    if (!acc) {
      if (force) throw new BadRequestException({ message: 'Reading answers from Gmail is switched off.', code: 'READING_OFF' });
      return { checked: false, found: 0 };
    }
    const last = acc.reading?.lastCheckedAt ? +new Date(acc.reading.lastCheckedAt) : 0;
    if (!force && +now - Math.max(last, +new Date(acc.reading?.triedAt ?? 0)) < READ_EVERY_MS) return { checked: false, found: 0 };
    try {
      const { token } = await this.email.accessToken(userId);
      // An hour of overlap: Gmail can index a message late. A message is stored once, by its Gmail id.
      const since = new Date(last ? last - 3600_000 : +now - 30 * DAY);
      const [people, sent]: any[][] = await Promise.all([
        this.db.recruiters.find({ userId, deletedAt: null, status: { $ne: 'do_not_contact' }, email: { $nin: [null, ''] } }).select('email').limit(500).lean(),
        this.db.emails.find({ userId, direction: 'outbound', status: 'sent', sentAt: { $gte: new Date(+now - 90 * DAY) } }).sort({ sentAt: -1 }).select('to threadId applicationId recruiterId outreachId').limit(300).lean(),
      ]);
      const me = String(acc.email ?? '').toLowerCase();
      const wanted = [...people.map((p) => p.email), ...sent.map((e) => e.to)].map((a) => String(a).toLowerCase()).filter((a) => a !== me);
      const mails = new Map<string, ReceivedMail>();
      for (const q of searchesFor(wanted, since)) for (const m of (await gmailGet(token, `/messages?maxResults=50&q=${encodeURIComponent(q)}`)).messages ?? []) mails.set(m.id, null as any);
      const known = new Set((await this.db.emails.find({ userId, gmailId: { $in: [...mails.keys()] } }).select('gmailId').lean()).map((e: any) => e.gmailId));
      for (const id of [...mails.keys()]) {
        if (known.has(id)) mails.delete(id);
        else mails.set(id, parseMail(await gmailGet(token, `/messages/${id}?format=full`)));
      }
      // Someone else at the company may answer. Conversations started here are looked at whole while they wait.
      const answered = new Set(await this.db.emails.distinct('threadId', { userId, direction: 'inbound', threadId: { $ne: null } }));
      for (const t of [...new Set(sent.map((e) => e.threadId).filter((x) => x && !answered.has(x)))].slice(0, 25))
        for (const m of (await gmailGet(token, `/threads/${t}?format=full`)).messages ?? []) if (!mails.has(m.id)) mails.set(m.id, parseMail(m));

      let found = 0;
      for (const m of [...mails.values()].sort((a, b) => +a.at - +b.at)) if (!m.own && m.from !== me && (await this.store(userId, m, sent))) found++;
      await this.db.emailAccounts.updateOne({ _id: acc._id }, { $set: { 'reading.lastCheckedAt': now, 'reading.lastError': null } });
      return { checked: true, found };
    } catch (e) {
      // The time of the last good check stays, so nothing that came in meanwhile is skipped.
      const error = (e as Error).message.slice(0, 200);
      this.log.warn(`reading failed: ${error}`);
      await this.db.emailAccounts.updateOne({ _id: acc._id }, { $set: { 'reading.triedAt': now, 'reading.lastError': error } });
      if (force) throw new BadRequestException(`Gmail could not be read: ${error}`);
      return { checked: true, found: 0, error };
    }
  }

  private async store(userId: string, m: ReceivedMail, sent: any[]): Promise<boolean> {
    const contact: any = await this.db.recruiters.findOne({ userId, deletedAt: null, email: m.from }).select('name status').lean();
    if (contact?.status === 'do_not_contact') return false;
    const start = sent.find((e) => e.threadId && e.threadId === m.threadId) ?? sent.find((e) => String(e.to).toLowerCase() === m.from);
    const recruiterId = contact?._id ?? start?.recruiterId;
    const r = await this.db.emails.updateOne(
      { userId, gmailId: m.gmailId },
      { $setOnInsert: { direction: 'inbound', status: 'received', from: m.from, to: null, subject: m.subject, body: m.body, sentAt: m.at, threadId: m.threadId, messageIdHeader: m.messageIdHeader, recruiterId, applicationId: start?.applicationId, outreachId: start?.threadId === m.threadId ? start?.outreachId : undefined } },
      { upsert: true },
    );
    if (!r.upsertedCount) return false;
    await recordReceived(this.db, userId, { at: m.at, channel: 'email', text: m.body || m.subject, recruiterId, applicationId: start?.applicationId, emailId: r.upsertedId, outreachId: start?.threadId === m.threadId ? start?.outreachId : undefined });
    await this.notifications.notify(userId, { type: 'recruiter', title: `Answer from ${contact?.name ?? m.fromName ?? m.from}`, body: m.subject, link: '/inbox', dedupeKey: `reply:${m.gmailId}` });
    return true;
  }

  /** For the timer: everyone who switched it on. */
  async checkAll(now = new Date()) {
    for (const a of (await this.db.emailAccounts.find({ status: 'connected', 'reading.enabled': true }).select('userId').lean()) as any[]) await this.check(String(a.userId), false, now);
  }
}

const callbackQuery = z.object({ code: z.string().max(2000).optional(), state: z.string().max(200).optional(), error: z.string().max(200).optional() });

@ApiTags('email')
@Controller('email')
export class EmailController {
  constructor(
    private readonly svc: EmailService,
    private readonly replies: GmailRepliesService,
  ) {}
  @TokenScope('read')
  @Get('status')
  status(@CurrentUser() u: AuthUser) {
    return this.svc.status(u.id);
  }
  @Post('gmail/connect')
  connect(@CurrentUser() u: AuthUser, @Body(new ZodPipe(connectSchema)) b: z.infer<typeof connectSchema>) {
    return this.svc.connectUrl(u.id, b.read, b.from, b.use);
  }
  /** Off by default. The permission covers the whole mailbox; CareerOS keeps only conversations with your contacts and applications. */
  @Post('gmail/reading')
  reading(@CurrentUser() u: AuthUser, @Body(new ZodPipe(readingSchema)) b: z.infer<typeof readingSchema>) {
    return this.svc.setReading(u.id, b.enabled);
  }
  @Post('gmail/check-replies')
  checkReplies(@CurrentUser() u: AuthUser) {
    return this.replies.check(u.id, true);
  }
  /** Google redirects the browser here (same-site, session cookie present). */
  @Get('gmail/callback')
  async callback(@CurrentUser() u: AuthUser, @Query(new ZodPipe(callbackQuery)) q: z.infer<typeof callbackQuery>, @Res() res: Response) {
    const base = `${config().WEB_ORIGIN}${(await this.svc.askedFrom(u.id)) === 'onboarding' ? '/onboarding?step=2' : '/accounts?open=gmail'}`;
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
  async preview(@CurrentUser() u: AuthUser, @Body(new ZodPipe(previewSchema)) b: PreviewInput) {
    await this.svc.withinLimit(u.id);
    return this.svc.preview(u.id, b);
  }
  /** Change an email that waits for approval, or prepare an expired or failed one again. A new request takes its place. */
  @Post('pending/:approvalId')
  edit(@CurrentUser() u: AuthUser, @Param('approvalId', ObjectIdPipe) id: string, @Body(new ZodPipe(editSchema)) b: z.infer<typeof editSchema>) {
    return this.svc.editPending(u.id, id, b);
  }
  @Post('schedule')
  schedule(@CurrentUser() u: AuthUser, @Body(new ZodPipe(scheduleSchema)) b: z.infer<typeof scheduleSchema>) {
    const { sendAt, ...input } = b;
    return this.svc.preview(u.id, input, 'user', { sendAt: new Date(sendAt) });
  }
  @Post('schedule/confirm')
  confirmSchedule(@CurrentUser() u: AuthUser, @Body(new ZodPipe(confirmSchema)) b: z.infer<typeof confirmSchema>) {
    return this.svc.confirmSchedule(u.id, b);
  }
  @Get('scheduled')
  scheduled(@CurrentUser() u: AuthUser) {
    return this.svc.listScheduled(u.id);
  }
  @Delete('scheduled/:id')
  cancel(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.cancelScheduled(u.id, id);
  }
  @TokenScope('send_approved')
  @Post('send')
  send(@CurrentUser() u: AuthUser, @Body(new ZodPipe(emailSendSchema)) b: SendInput) {
    return this.svc.send(u.id, b);
  }
}

@Module({ imports: [ResumeModule, DocumentsModule, ApprovalsModule, CommunicationsModule, NotificationsModule], providers: [EmailService, GmailRepliesService], controllers: [EmailController], exports: [EmailService, GmailRepliesService] })
export class EmailModule {}
