import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { REPLY_DAYS, dayIn, shiftDay, threadState, zonedTime, type ThreadState } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe, escapeRegex } from '../../common/common';
import { DbService } from '../../database/database.module';

const oid = z.string().regex(/^[a-f0-9]{24}$/);
const timelineQuery = z
  .object({ contactId: oid.optional(), applicationId: oid.optional(), companyId: oid.optional(), limit: z.coerce.number().int().min(1).max(200).default(100) })
  .refine((q) => [q.contactId, q.applicationId, q.companyId].filter(Boolean).length <= 1, 'Choose a contact, an application or a company, not several.');
const emailQuery = z.object({ status: z.enum(['sent', 'failed']).optional(), applicationId: oid.optional(), contactId: oid.optional(), linked: z.enum(['true', 'false']).optional(), q: z.string().trim().max(100).optional(), limit: z.coerce.number().int().min(1).max(200).default(100) });
const linkSchema = z.object({ applicationId: oid.nullable().optional(), recruiterId: oid.nullable().optional() }).refine((b) => b.applicationId !== undefined || b.recruiterId !== undefined, 'Nothing to change.');

export interface TimelineItem {
  id: string;
  at: string;
  kind: 'email' | 'message' | 'log';
  direction: 'outbound' | 'inbound';
  channel: string;
  subject: string | null;
  text: string;
  status: 'sent' | 'failed' | 'received' | 'logged';
  error?: string | null;
  messageType?: string | null;
  contact: { id: string; name: string } | null;
  application: { id: string; title: string; company: string } | null;
  /** The address or name on the other side, for messages without a saved contact. */
  other?: string | null;
  jobId?: string | null;
  outreachId?: string | null;
  /** The Gmail conversation and the Message-ID to answer. */
  gmail?: { threadId: string; messageId: string | null } | null;
}

/** One conversation: everything said with one contact, or about one application or job when no contact is saved. */
export interface Thread {
  key: string;
  name: string;
  role: string | null;
  company: string | null;
  category: string | null;
  contact: { id: string; name: string; email: string | null; linkedinUrl: string | null; doNotContact: boolean } | null;
  application: { id: string; title: string; company: string; status: string; url: string | null } | null;
  job: { id: string; title: string; company: string | null; url: string | null; freelance: boolean } | null;
  /** Where an email answer goes. */
  address: string | null;
  channel: string;
  lastAt: string | null;
  lastOwn: boolean;
  snippet: string;
  state: ThreadState;
  followUpAt: string | null;
  items: TimelineItem[];
}

/** One history of what was said to whom: Gmail sends, messages the user sent, answers they logged or let CareerOS read. */
@Injectable()
export class CommunicationsService {
  constructor(private readonly db: DbService) {}

  private async names(userId: string, contactIds: unknown[], applicationIds: unknown[]) {
    const uniq = (xs: unknown[]) => [...new Set(xs.filter(Boolean).map(String))];
    const [cs, as]: any[][] = await Promise.all([
      this.db.recruiters.find({ userId, _id: { $in: uniq(contactIds) } }).select('name company').lean(),
      this.db.applications.find({ userId, _id: { $in: uniq(applicationIds) } }).select('title company status').lean(),
    ]);
    const c = new Map(cs.map((x) => [String(x._id), { id: String(x._id), name: x.name as string, company: x.company ?? null }]));
    const a = new Map(as.map((x) => [String(x._id), { id: String(x._id), title: x.title as string, company: x.company as string }]));
    return { contact: (id: unknown) => (id ? (c.get(String(id)) ?? null) : null), application: (id: unknown) => (id ? (a.get(String(id)) ?? null) : null) };
  }

  async timeline(userId: string, q: z.infer<typeof timelineQuery>): Promise<TimelineItem[]> {
    // Which contacts and applications the question covers. Without a filter it is everything.
    let contacts: Record<string, unknown> = { userId, deletedAt: null };
    let scope: Record<string, unknown> | null = null;
    if (q.contactId) {
      if (!(await this.db.recruiters.exists({ _id: q.contactId, userId, deletedAt: null }))) throw new NotFoundException('Contact not found');
      contacts = { ...contacts, _id: q.contactId };
      scope = { recruiterId: q.contactId };
    } else if (q.applicationId) {
      const a: any = await this.db.applications.findOne({ _id: q.applicationId, userId, deletedAt: null }).select('recruiterIds').lean();
      if (!a) throw new NotFoundException('Application not found');
      contacts = { ...contacts, _id: { $in: a.recruiterIds ?? [] } };
      scope = { $or: [{ applicationId: a._id }, { recruiterId: { $in: a.recruiterIds ?? [] } }] };
    } else if (q.companyId) {
      const co: any = await this.db.companies.findOne({ _id: q.companyId, userId }).select('companyNorm aliasNorms').lean();
      if (!co) throw new NotFoundException('Company not found');
      const norms = [co.companyNorm, ...(co.aliasNorms ?? [])];
      const [cs, as]: any[][] = await Promise.all([
        this.db.recruiters.find({ userId, deletedAt: null, companyNorm: { $in: norms } }).select('_id').lean(),
        this.db.applications.find({ userId, deletedAt: null, companyNorm: { $in: norms } }).select('_id').lean(),
      ]);
      contacts = { ...contacts, _id: { $in: cs.map((x) => x._id) } };
      scope = { $or: [{ applicationId: { $in: as.map((x) => x._id) } }, { recruiterId: { $in: cs.map((x) => x._id) } }] };
    }
    const [emails, messages, people]: any[][] = await Promise.all([
      this.db.emails.find({ userId, status: { $in: ['sent', 'failed', 'received'] }, ...(scope ?? {}) }).sort({ createdAt: -1 }).limit(q.limit).lean(),
      this.db.outreach.find({ userId, status: { $in: ['sent', 'replied'] }, sentVia: { $ne: 'gmail' }, ...(scope ?? {}) }).sort({ sentAt: -1 }).limit(q.limit).lean(),
      this.db.recruiters.find({ ...contacts, 'communications.0': { $exists: true } }).select('name communications').limit(500).lean(),
    ]);
    const n = await this.names(userId, [...emails, ...messages].map((x) => x.recruiterId), [...emails, ...messages, ...people.flatMap((p) => p.communications ?? [])].map((x) => x.applicationId));
    const items: TimelineItem[] = [
      ...emails.map((e): TimelineItem => ({ id: String(e._id), at: new Date(e.sentAt ?? e.createdAt).toISOString(), kind: 'email', direction: e.direction === 'inbound' ? 'inbound' : 'outbound', channel: 'email', subject: e.subject ?? null, text: e.body ?? '', status: e.status, error: e.error ?? null, contact: n.contact(e.recruiterId), application: n.application(e.applicationId), other: (e.direction === 'inbound' ? e.from : e.to) ?? null, outreachId: e.outreachId ? String(e.outreachId) : null, gmail: e.threadId ? { threadId: e.threadId, messageId: e.messageIdHeader ?? null } : null })),
      ...messages.map((m): TimelineItem => ({ id: String(m._id), at: new Date(m.sentAt ?? m.updatedAt).toISOString(), kind: 'message', direction: 'outbound', channel: m.channel, subject: m.subject ?? null, text: m.body ?? '', status: 'sent', messageType: m.messageType ?? null, contact: n.contact(m.recruiterId), application: n.application(m.applicationId), other: m.recipientName ?? null, jobId: m.jobId ? String(m.jobId) : null, outreachId: String(m._id) })),
      // Answers to a message whose recipient is not a saved contact are kept on the message itself.
      ...messages.flatMap((m) => (m.replies ?? []).map((r: any, k: number): TimelineItem => ({ id: `${m._id}:r${k}`, at: new Date(r.at).toISOString(), kind: 'log', direction: 'inbound', channel: r.channel ?? m.channel, subject: null, text: r.body ?? '', status: 'logged', contact: n.contact(m.recruiterId), application: n.application(m.applicationId), other: m.recipientName ?? null, jobId: m.jobId ? String(m.jobId) : null, outreachId: String(m._id) }))),
    ];
    // A send also writes a line in the contact's log. Show the message itself, not both. Entries from before the link was
    // stored are matched by contact, channel and time.
    const sentAt = items.map((i) => ({ contact: i.contact?.id, channel: i.channel, at: Date.parse(i.at) }));
    for (const p of people)
      for (const [k, c] of (p.communications ?? []).entries()) {
        if (!c.occurredAt || c.emailId || c.outreachId) continue;
        const at = new Date(c.occurredAt).getTime();
        if (c.direction === 'outbound' && sentAt.some((s) => s.contact === String(p._id) && s.channel === c.channel && Math.abs(s.at - at) < 5000)) continue;
        items.push({ id: `${p._id}:${k}`, at: new Date(at).toISOString(), kind: 'log', direction: c.direction === 'inbound' ? 'inbound' : 'outbound', channel: c.channel ?? 'other', subject: null, text: c.summary ?? '', status: 'logged', contact: { id: String(p._id), name: p.name }, application: n.application(c.applicationId) });
      }
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, q.limit);
  }

  /**
   * All conversations, newest first. Messages belong to a contact; without one, to the application, the job or the
   * address. An application or a contact with a follow-up due is listed too, even if nothing was written yet.
   */
  async threads(userId: string, now = new Date()): Promise<Thread[]> {
    const items = await this.timeline(userId, { limit: 500 });
    const ids = (xs: Array<string | null | undefined>) => [...new Set(xs.filter(Boolean))] as string[];
    const tz = await this.db.timeZone(userId);
    const endOfToday = new Date(+zonedTime(shiftDay(dayIn(tz, now), 1), '00:00', tz) - 1);
    const jobIds = ids(items.map((i) => i.jobId));
    const [people, apps, marks]: any[][] = await Promise.all([
      this.db.recruiters.find({ userId, deletedAt: null, $or: [{ _id: { $in: ids(items.map((i) => i.contact?.id)) } }, { email: { $in: ids(items.filter((i) => !i.contact).map((i) => i.other)) } }, { nextFollowUpAt: { $ne: null, $lte: endOfToday }, status: { $nin: ['do_not_contact', 'cold'] } }] }).select('name role company category email linkedinUrl status nextFollowUpAt').lean(),
      this.db.applications.find({ userId, deletedAt: null, $or: [{ _id: { $in: ids(items.map((i) => i.application?.id)) } }, { jobId: { $in: jobIds } }, { followUpAt: { $ne: null, $lte: endOfToday }, status: { $in: ['applied', 'assessment', 'interview'] } }] }).select('title company status url jobId followUpAt recruiterIds').lean(),
      this.db.inboxMarks.find({ userId }).select('key handledAt').lean(),
    ]);
    const jobs = new Map((await this.db.jobs.find({ userId, _id: { $in: ids([...jobIds, ...apps.map((a) => a.jobId && String(a.jobId))]) } }).select('title company url kind authorName').lean()).map((j: any) => [String(j._id), j]));
    const person = new Map(people.map((p) => [String(p._id), p]));
    const byEmail = new Map(people.filter((p) => p.email).map((p) => [String(p.email).toLowerCase(), p]));
    const app = new Map(apps.map((a) => [String(a._id), a]));
    const appOfJob = new Map(apps.filter((a) => a.jobId).map((a) => [String(a.jobId), a]));
    const contactOfApp = new Map<string, string>();
    for (const a of apps) if (a.recruiterIds?.length === 1 && person.has(String(a.recruiterIds[0]))) contactOfApp.set(String(a._id), String(a.recruiterIds[0]));

    const groups = new Map<string, TimelineItem[]>();
    const put = (key: string, i?: TimelineItem) => groups.set(key, [...(groups.get(key) ?? []), ...(i ? [i] : [])]);
    for (const i of items) {
      const c = i.contact?.id ?? (i.other ? byEmail.get(i.other.toLowerCase())?._id : null);
      const a = i.application?.id ?? (i.jobId ? appOfJob.get(i.jobId)?._id : null);
      if (c && person.has(String(c))) put(`c:${c}`, i);
      else if (a && app.has(String(a))) put(`a:${a}`, i);
      else if (i.jobId) put(`j:${i.jobId}`, i);
      else put(i.other?.includes('@') ? `e:${i.other.toLowerCase()}` : `m:${i.outreachId ?? i.id}`, i);
    }
    // One person answers for an application: the message to the general address belongs to the same conversation.
    for (const [key, xs] of [...groups]) {
      if (!key.startsWith('a:')) continue;
      const with_ = [...groups].filter(([k, ys]) => k.startsWith('c:') && ys.some((y) => y.application?.id === key.slice(2)));
      const target = with_.length === 1 ? with_[0]![0] : !with_.length ? contactOfApp.get(key.slice(2)) && `c:${contactOfApp.get(key.slice(2))}` : null;
      if (!target) continue;
      groups.set(target, [...(groups.get(target) ?? []), ...xs]);
      groups.delete(key);
    }
    for (const p of people) if (p.nextFollowUpAt && p.nextFollowUpAt <= endOfToday && !groups.has(`c:${p._id}`)) put(`c:${p._id}`);
    const covered = new Set([...groups.values()].flat().map((i) => i.application?.id));
    for (const a of apps) if (a.followUpAt && a.followUpAt <= endOfToday && !covered.has(String(a._id)) && !groups.has(`a:${a._id}`) && !groups.has(`c:${contactOfApp.get(String(a._id))}`)) put(`a:${a._id}`);

    const handled = new Map(marks.map((m) => [m.key as string, m.handledAt as Date]));
    return [...groups]
      .map(([key, xs]): Thread => {
        const said = [...xs].sort((x, y) => x.at.localeCompare(y.at));
        const real = said.filter((i) => i.status !== 'failed');
        const last = real[real.length - 1] ?? null;
        const p: any = key.startsWith('c:') ? person.get(key.slice(2)) : null;
        const newest = (f: (i: TimelineItem) => any) => [...said].reverse().map(f).find(Boolean) ?? null;
        const a: any = key.startsWith('a:') ? app.get(key.slice(2)) : (newest((i) => (i.application ? app.get(i.application.id) : i.jobId ? appOfJob.get(i.jobId) : null)) ?? (p ? apps.find((x) => contactOfApp.get(String(x._id)) === String(p._id)) : null));
        const j: any = jobs.get(key.startsWith('j:') ? key.slice(2) : String(a?.jobId ?? newest((i) => i.jobId) ?? ''));
        const mail = newest((i) => (i.other?.includes('@') ? i.other : null)) as string | null;
        const who = newest((i) => (i.other && !i.other.includes('@') ? i.other : null)) as string | null;
        const due = [p?.nextFollowUpAt, a && ['applied', 'assessment', 'interview'].includes(a.status) ? a.followUpAt : null].filter(Boolean).sort((x: Date, y: Date) => +x - +y)[0] ?? null;
        const freelance = !!j && ['freelance', 'hiring_post'].includes(j.kind);
        return {
          key,
          name: p?.name ?? who ?? j?.authorName ?? a?.company ?? j?.company ?? mail ?? 'Unknown',
          role: p?.role ?? null,
          company: p?.company ?? a?.company ?? j?.company ?? null,
          category: p?.category ?? null,
          contact: p ? { id: String(p._id), name: p.name, email: p.email ?? null, linkedinUrl: p.linkedinUrl ?? null, doNotContact: p.status === 'do_not_contact' } : null,
          application: a ? { id: String(a._id), title: a.title, company: a.company, status: a.status, url: a.url ?? null } : null,
          job: j ? { id: String(j._id), title: j.title, company: j.company ?? null, url: j.url ?? null, freelance } : null,
          address: p?.email ?? mail,
          channel: last?.channel ?? (p && !p.email && p.linkedinUrl ? 'linkedin_message' : 'email'),
          lastAt: last?.at ?? null,
          lastOwn: last?.direction === 'outbound',
          snippet: (last?.text ?? '').replace(/\s+/g, ' ').slice(0, 160),
          state: threadState({ last: last && { own: last.direction === 'outbound', at: new Date(last.at) }, handledAt: handled.get(key) ?? null, followUpAt: due, applicationStatus: a?.status ?? null, doNotContact: p?.status === 'do_not_contact' }, now, endOfToday),
          followUpAt: due ? new Date(due).toISOString() : null,
          items: said,
        };
      })
      .sort((x, y) => (y.lastAt ?? y.followUpAt ?? '').localeCompare(x.lastAt ?? x.followUpAt ?? ''));
  }

  /** Conversations where the other person wrote last and an answer is open. The same list as in the inbox. */
  async waiting(userId: string, now = new Date()) {
    // Most accounts have nothing waiting. Look for a received message before the whole history is put together.
    const since = new Date(+now - REPLY_DAYS * 86400_000);
    const any = await Promise.all([
      this.db.recruiters.exists({ userId, deletedAt: null, communications: { $elemMatch: { direction: 'inbound', occurredAt: { $gte: since } } } }),
      this.db.emails.exists({ userId, status: 'received', sentAt: { $gte: since } }),
      this.db.outreach.exists({ userId, 'replies.at': { $gte: since } }),
    ]);
    if (!any.some(Boolean)) return [];
    return (await this.threads(userId, now)).filter((t) => t.state === 'needs_reply').map((t) => ({ key: t.key, name: t.name, company: t.company, category: t.category ?? (t.job?.freelance ? 'client' : 'recruiter'), channel: t.channel, summary: t.snippet || null, at: t.lastAt! }));
  }

  /** Sent and failed emails with the contact and application they belong to. */
  async emails(userId: string, q: z.infer<typeof emailQuery>) {
    const f: Record<string, unknown> = { userId, status: q.status ?? { $in: ['sent', 'failed'] } };
    if (q.applicationId) f.applicationId = q.applicationId;
    if (q.contactId) f.recruiterId = q.contactId;
    if (q.linked === 'false') Object.assign(f, { applicationId: null, recruiterId: null });
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), 'i');
      f.$or = [{ subject: rx }, { to: rx }, { body: rx }];
    }
    const xs: any[] = await this.db.emails.find(f).sort({ createdAt: -1 }).limit(q.limit).lean();
    const n = await this.names(userId, xs.map((x) => x.recruiterId), xs.map((x) => x.applicationId));
    return xs.map((x) => ({ ...x, contact: n.contact(x.recruiterId), application: n.application(x.applicationId) }));
  }

  /** Attach a sent email to a contact or an application, or detach it. The contact's log follows. */
  async link(userId: string, id: string, b: z.infer<typeof linkSchema>) {
    const e: any = await this.db.emails.findOne({ _id: id, userId, status: { $in: ['sent', 'failed'] } }).lean();
    if (!e) throw new NotFoundException('Email not found');
    if (b.applicationId && !(await this.db.applications.exists({ _id: b.applicationId, userId, deletedAt: null }))) throw new BadRequestException('Application not found');
    if (b.recruiterId && !(await this.db.recruiters.exists({ _id: b.recruiterId, userId, deletedAt: null }))) throw new BadRequestException('Contact not found');
    const set: Record<string, unknown> = {};
    if (b.applicationId !== undefined) set.applicationId = b.applicationId;
    if (b.recruiterId !== undefined && String(b.recruiterId ?? '') !== String(e.recruiterId ?? '')) {
      set.recruiterId = b.recruiterId;
      if (e.recruiterId) await this.db.recruiters.updateOne({ _id: e.recruiterId, userId }, { $pull: { communications: { emailId: e._id } } });
      if (b.recruiterId && e.status === 'sent') await this.db.recruiters.updateOne({ _id: b.recruiterId, userId }, { $max: { lastContactedAt: e.sentAt }, $push: { communications: { channel: 'email', direction: 'outbound', summary: String(e.subject ?? '').slice(0, 300), occurredAt: e.sentAt, emailId: e._id } } });
    }
    await this.db.emails.updateOne({ _id: e._id }, { $set: set });
    return (await this.emails(userId, { limit: 200 } as any)).find((x) => String(x._id) === id) ?? { ok: true };
  }

  /** A contact saved with exactly this address, so an email is filed under the right person. */
  contactByAddress(userId: string, to: string) {
    return this.db.recruiters.findOne({ userId, deletedAt: null, email: to.trim().toLowerCase() }).select('name status').lean();
  }
}

@ApiTags('communications')
@Controller()
export class CommunicationsController {
  constructor(private readonly svc: CommunicationsService) {}
  @TokenScope('read')
  @Get('communications')
  timeline(@CurrentUser() u: AuthUser, @Query(new ZodPipe(timelineQuery)) q: z.infer<typeof timelineQuery>) {
    return this.svc.timeline(u.id, q);
  }
  @Get('email/messages')
  emails(@CurrentUser() u: AuthUser, @Query(new ZodPipe(emailQuery)) q: z.infer<typeof emailQuery>) {
    return this.svc.emails(u.id, q);
  }
  @Patch('email/messages/:id')
  link(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(linkSchema)) b: z.infer<typeof linkSchema>) {
    return this.svc.link(u.id, id, b);
  }
}

@Module({ providers: [CommunicationsService], controllers: [CommunicationsController], exports: [CommunicationsService] })
export class CommunicationsModule {}
