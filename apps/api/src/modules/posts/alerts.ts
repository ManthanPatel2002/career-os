import { BadRequestException, Body, Controller, Get, Injectable, Logger, Module, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { readJobMail } from '@careeros/integrations';
import { NO_SCAN_RULES, readPost, type ScanRules } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, TokenScope, ZodPipe } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { EmailModule, EmailService } from '../email/email';
import { gmailGet, wholeMail } from '../email/gmail-read';
import { JobSourcesModule, JobSourcesService } from '../job-sources/job-sources';
import { PostsModule, PostsService } from './posts';

const MIN = 60_000;
const DAY = 86400_000;
const EVERY = 30 * MIN;
/** Read in one go. What is left over is read next time. */
const PER_RUN = 100;
const SEEN = 3000;
/** Folders of Gmail itself. The user picks labels made for job alerts, never the whole inbox. */
const isOwnLabel = (l: any) => l.type === 'user' && typeof l.name === 'string';

interface Result { emails: number; alerts: number; openings: number; posts: number; check: number; other: number; more: boolean }
const alertsSchema = z.object({ enabled: z.boolean(), labels: z.array(z.string().min(1).max(100)).max(10).optional() });

/** After each failure in a row the pause doubles: 30 minutes, 1, 2, 4 and then 6 hours. */
export const alertPause = (fails: number) => Math.min(EVERY * 2 ** Math.max(0, fails), 6 * 60 * MIN);

/**
 * Job alerts from Gmail, only from the labels the user chose, only after they switched it on. Alert emails give formal
 * listings, a hiring email is read like a post. Links are never opened. Other emails leave nothing but their number.
 */
@Injectable()
export class GmailAlertsService {
  private readonly log = new Logger('GmailAlerts');
  constructor(
    private readonly db: DbService,
    private readonly email: EmailService,
    private readonly posts: PostsService,
    private readonly sources: JobSourcesService,
    private readonly audit: AuditService,
  ) {}

  private account(userId: string): Promise<any> {
    return this.db.emailAccounts.findOne({ userId, provider: 'gmail' }).lean() as Promise<any>;
  }

  private async labels(userId: string): Promise<Array<{ id: string; name: string }>> {
    const { token } = await this.email.accessToken(userId);
    return ((await gmailGet(token, '/labels')).labels ?? []).filter(isOwnLabel).map((l: any) => ({ id: String(l.id), name: String(l.name) })).sort((a: any, b: any) => a.name.localeCompare(b.name));
  }

  /** `ask` also asks Gmail for the labels you have. */
  async status(userId: string, ask = true) {
    const [acc, st] = await Promise.all([this.account(userId), this.email.status(userId)]);
    const a = acc?.alerts ?? {};
    let available: Array<{ id: string; name: string }> | null = null;
    let labelsError: string | null = null;
    if (ask && st.reading.allowed) {
      try {
        available = await this.labels(userId);
      } catch (e) {
        labelsError = (e as Error).message.slice(0, 200);
      }
    }
    const chosen = (a.labels ?? []).map((l: any) => ({ id: l.id, name: l.name, gone: !!available && !available.some((x) => x.id === l.id) }));
    const enabled = st.connected && !!a.enabled;
    const wait = alertPause(a.lastError ? (a.fails ?? 1) : 0);
    const tried = Math.max(+new Date(a.lastCheckedAt ?? 0), +new Date(a.triedAt ?? 0));
    return {
      configured: st.oauthConfigured, connected: st.connected, allowed: st.reading.allowed, enabled, labels: chosen, available, labelsError,
      lastCheckedAt: a.lastCheckedAt ?? null, triedAt: a.triedAt ?? null, lastError: a.lastError ?? null, last: (a.last ?? null) as Result | null, nextCheckAt: enabled ? new Date(tried ? tried + wait : Date.now()) : null,
    };
  }

  async save(userId: string, b: z.infer<typeof alertsSchema>) {
    const st = await this.email.status(userId);
    const acc = await this.account(userId);
    let labels: Array<{ id: string; name: string }> = acc?.alerts?.labels ?? [];
    if (b.enabled || b.labels) {
      if (!st.connected) throw new BadRequestException({ message: 'Connect Gmail first.', code: 'GMAIL_NOT_CONNECTED' });
      if (!st.reading.allowed) throw new BadRequestException({ message: 'Google has not allowed reading yet. Allow it on Google’s page first.', code: 'READ_PERMISSION_MISSING' });
    }
    if (b.labels) {
      const all = await this.labels(userId);
      labels = b.labels.map((id) => all.find((l) => l.id === id) ?? { id: '', name: '' });
      if (labels.some((l) => !l.id)) throw new BadRequestException('One of these labels is not in your Gmail, or it is a folder of Gmail itself. Choose labels you made.');
    }
    if (b.enabled && !labels.length) throw new BadRequestException({ message: 'Choose at least one label.', code: 'NO_LABEL' });
    const before = new Set((acc?.alerts?.labels ?? []).map((l: any) => l.id));
    const added = labels.some((l) => !before.has(l.id));
    await this.db.emailAccounts.updateOne({ userId, provider: 'gmail' }, {
      // With a new label, the last two weeks are looked at again. What was read is known by its number.
      $set: { 'alerts.enabled': b.enabled, 'alerts.labels': labels, 'alerts.lastError': null, 'alerts.fails': 0, ...(added ? { 'alerts.lastCheckedAt': null, 'alerts.triedAt': null } : {}), ...(b.enabled && !acc?.alerts?.enabled ? { 'alerts.enabledAt': new Date() } : {}) },
    });
    await this.audit.log({ userId, action: b.enabled ? 'email.alerts_on' : 'email.alerts_off', entity: 'email_account', meta: { labels: labels.length } });
    return this.status(userId);
  }

  check(userId: string, force = false, now = new Date()): Promise<{ checked: boolean; result?: Result; error?: string }> {
    return oneAtATime(`alerts:${userId}`, async () => {
      const acc = await this.account(userId);
      const a = acc?.alerts;
      if (acc?.status !== 'connected' || !a?.enabled || !a.labels?.length) {
        if (force) throw new BadRequestException({ message: 'Reading job alerts from Gmail is switched off.', code: 'ALERTS_OFF' });
        return { checked: false };
      }
      const tried = Math.max(+new Date(a.lastCheckedAt ?? 0), +new Date(a.triedAt ?? 0));
      if (!force && +now - tried < alertPause(a.lastError ? (a.fails ?? 1) : 0)) return { checked: false };
      const set = (s: Record<string, unknown>) => this.db.emailAccounts.updateOne({ _id: acc._id }, { $set: s });
      try {
        const result = await this.read(userId, acc, now);
        await set({ 'alerts.lastError': null, 'alerts.fails': 0, 'alerts.last': result, 'alerts.triedAt': now, ...(result.more ? {} : { 'alerts.lastCheckedAt': now }) });
        return { checked: true, result };
      } catch (e) {
        // The time of the last good check stays, so nothing that came in meanwhile is skipped.
        const error = (e as Error).message.slice(0, 200);
        this.log.warn(`reading alerts failed: ${error}`);
        await set({ 'alerts.triedAt': now, 'alerts.lastError': error, 'alerts.fails': (a.fails ?? 0) + 1 });
        if (force) throw new BadRequestException(`Gmail could not be read: ${error}`);
        return { checked: true, error };
      }
    });
  }

  private async read(userId: string, acc: any, now: Date): Promise<Result> {
    const { token } = await this.email.accessToken(userId);
    const a = acc.alerts;
    // An hour of overlap: Gmail can index a message late.
    const since = a.lastCheckedAt ? +new Date(a.lastCheckedAt) - 60 * MIN : +now - 14 * DAY;
    const known = new Set<string>(a.seen ?? []);
    const fresh = new Set<string>();
    for (const l of a.labels) {
      let page: string | undefined;
      for (let n = 0; n < 5; n++) {
        const r = await gmailGet(token, `/messages?maxResults=100&labelIds=${encodeURIComponent(l.id)}&q=${encodeURIComponent(`after:${Math.floor(since / 1000)} -in:spam -in:trash`)}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
        for (const m of r.messages ?? []) if (!known.has(m.id)) fresh.add(m.id);
        page = r.nextPageToken;
        if (!page) break;
      }
    }
    const saved: any = await this.db.settings.findOne({ userId }).select('scan').lean();
    const rules: ScanRules = { ...NO_SCAN_RULES, ...saved?.scan };
    const out: Result = { emails: 0, alerts: 0, openings: 0, posts: 0, check: 0, other: 0, more: fresh.size > PER_RUN };
    const created: string[] = [];
    // Oldest first, so an update comes after the post it updates.
    for (const id of [...fresh].reverse().slice(0, PER_RUN)) {
      const mail = wholeMail(await gmailGet(token, `/messages/${id}?format=full`));
      const seen = mail.own ? ({ kind: 'other', why: 'yours' } as const) : readJobMail(mail);
      out.emails++;
      if (seen.kind === 'alert') {
        const r = await this.posts.takeAlert(userId, { emailId: mail.id, subject: mail.subject, date: mail.date, text: '', from: mail.from }, seen.jobs, rules);
        out.alerts++;
        out.openings += r.created.length;
        created.push(...r.created);
      } else if (seen.kind === 'text' && readPost(seen.text).kind !== 'not_opening') {
        // Private mail stays here: rules read it, no online model does.
        const r = await this.posts.take(userId, { text: seen.text, channel: 'email', platform: 'email', source: 'gmail', sourceLabel: 'Hiring email', externalId: `mail:${mail.id}`, emailId: mail.id, authorName: mail.fromName, postedAt: mail.date }, rules, { ai: false });
        if (r.result !== 'known') out.posts++;
        if (r.result === 'check') out.check++;
        out.openings += r.jobIds.length;
        created.push(...r.jobIds);
      } else out.other++;
      await this.db.emailAccounts.updateOne({ _id: acc._id }, { $push: { 'alerts.seen': { $each: [id], $slice: -SEEN } } });
    }
    await this.sources.alertHighMatches(userId, created);
    return out;
  }

  /** For the timer: everyone who switched it on. */
  async checkAll(now = new Date()) {
    for (const a of (await this.db.emailAccounts.find({ status: 'connected', 'alerts.enabled': true }).select('userId').lean()) as any[]) await this.check(String(a.userId), false, now);
  }
}

@ApiTags('email')
@Controller('email/gmail/alerts')
export class GmailAlertsController {
  constructor(private readonly svc: GmailAlertsService) {}
  @TokenScope('read')
  @Get()
  status(@CurrentUser() u: AuthUser) {
    return this.svc.status(u.id);
  }
  @Put()
  save(@CurrentUser() u: AuthUser, @Body(new ZodPipe(alertsSchema)) b: z.infer<typeof alertsSchema>) {
    return this.svc.save(u.id, b);
  }
  @AgentTask('hiring_posts', 'Read job alerts from Gmail')
  @Post('run')
  run(@CurrentUser() u: AuthUser) {
    return this.svc.check(u.id, true);
  }
}

@Module({ imports: [PostsModule, EmailModule, JobSourcesModule], providers: [GmailAlertsService], controllers: [GmailAlertsController], exports: [GmailAlertsService] })
export class AlertsModule {}
