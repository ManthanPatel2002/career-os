import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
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
  status: 'sent' | 'failed' | 'logged';
  error?: string | null;
  messageType?: string | null;
  contact: { id: string; name: string } | null;
  application: { id: string; title: string; company: string } | null;
}

/** One history of what was said to whom: Gmail sends, messages the user sent, and what they logged by hand. No inbox is read. */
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
      this.db.emails.find({ userId, status: { $in: ['sent', 'failed'] }, ...(scope ?? {}) }).sort({ createdAt: -1 }).limit(q.limit).lean(),
      this.db.outreach.find({ userId, status: { $in: ['sent', 'replied'] }, sentVia: { $ne: 'gmail' }, ...(scope ?? {}) }).sort({ sentAt: -1 }).limit(q.limit).lean(),
      this.db.recruiters.find({ ...contacts, 'communications.0': { $exists: true } }).select('name communications').limit(500).lean(),
    ]);
    const n = await this.names(userId, [...emails, ...messages].map((x) => x.recruiterId), [...emails, ...messages].map((x) => x.applicationId));
    const items: TimelineItem[] = [
      ...emails.map((e): TimelineItem => ({ id: String(e._id), at: new Date(e.sentAt ?? e.createdAt).toISOString(), kind: 'email', direction: e.direction === 'inbound' ? 'inbound' : 'outbound', channel: 'email', subject: e.subject ?? null, text: e.body ?? '', status: e.status, error: e.error ?? null, contact: n.contact(e.recruiterId), application: n.application(e.applicationId) })),
      ...messages.map((m): TimelineItem => ({ id: String(m._id), at: new Date(m.sentAt ?? m.updatedAt).toISOString(), kind: 'message', direction: 'outbound', channel: m.channel, subject: m.subject ?? null, text: m.body ?? '', status: 'sent', messageType: m.messageType ?? null, contact: n.contact(m.recruiterId), application: n.application(m.applicationId) })),
    ];
    // A send also writes a line in the contact's log. Show the message itself, not both. Entries from before the link was
    // stored are matched by contact, channel and time.
    const sentAt = items.map((i) => ({ contact: i.contact?.id, channel: i.channel, at: Date.parse(i.at) }));
    for (const p of people)
      for (const [k, c] of (p.communications ?? []).entries()) {
        if (!c.occurredAt || c.emailId || c.outreachId) continue;
        const at = new Date(c.occurredAt).getTime();
        if (c.direction === 'outbound' && sentAt.some((s) => s.contact === String(p._id) && s.channel === c.channel && Math.abs(s.at - at) < 5000)) continue;
        items.push({ id: `${p._id}:${k}`, at: new Date(at).toISOString(), kind: 'log', direction: c.direction === 'inbound' ? 'inbound' : 'outbound', channel: c.channel ?? 'other', subject: null, text: c.summary ?? '', status: 'logged', contact: { id: String(p._id), name: p.name }, application: null });
      }
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, q.limit);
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
