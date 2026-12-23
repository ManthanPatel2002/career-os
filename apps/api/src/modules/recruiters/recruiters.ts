import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CONTACT_CATEGORIES, INTERACTION_CHANNELS, RECRUITER_STATUSES, RESTING_STATUSES, communicationSchema, contactName, contactStage, dayIn, linkedinKey, normalizeCompany, paginationSchema, platformLabel, platformOf, recruiterSchema, recruiterUpdateSchema, relationshipOf, shiftDay, zonedTime } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, escapeRegex, oid, paged, parseSort, toDate } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { BEFORE_REPLY, afterSending, markAnswered } from '../../common/sent-log';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { ContactMergeController, ContactMergeService } from './merge';

type RecruiterInput = z.infer<typeof recruiterSchema>;
/** How names were stored before other scripts were kept. Such a value may be empty, and an empty one says nothing. */
const oldName = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

/** How you know the author of a post, from what the post says about them. */
export const categoryOf = (type: string | null | undefined, project: boolean): (typeof CONTACT_CATEGORIES)[number] => (type === 'founder' ? 'founder' : type === 'individual' || project ? 'client' : type === 'employee' ? 'professional' : 'recruiter');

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
    if (r.linkedinUrl) or.push({ linkedinNorm: linkedinKey(r.linkedinUrl) });
    if (r.name && r.company) or.push({ nameNorm: { $in: [contactName(r.name), oldName(r.name)].filter(Boolean) }, companyNorm: normalizeCompany(r.company) });
    if (!or.length) return [];
    return this.db.recruiters.find({ userId, deletedAt: null, $or: or, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }).select('name company email linkedinUrl').limit(5).lean();
  }

  /** The fields worked out from others, for a save. */
  derived(r: Partial<RecruiterInput>) {
    const d: Record<string, unknown> = {};
    if (r.name) d.nameNorm = contactName(r.name);
    if (r.company !== undefined) d.companyNorm = r.company ? normalizeCompany(r.company) : null;
    if (r.email !== undefined) d.email = r.email ? r.email.toLowerCase() : null;
    if (r.linkedinUrl !== undefined) d.linkedinNorm = linkedinKey(r.linkedinUrl);
    if (r.profileUrl !== undefined) d.profileNorm = linkedinKey(r.profileUrl);
    if (r.nextFollowUpAt !== undefined) d.nextFollowUpAt = toDate(r.nextFollowUpAt);
    return d;
  }

  /** One at a time: a double click must not add the same person twice. */
  create(userId: string, input: RecruiterInput, force = false) {
    return oneAtATime(`contacts:${userId}`, () => this.add(userId, input, force));
  }

  private async add(userId: string, input: RecruiterInput, force: boolean) {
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
    if (q.stage) {
      const waiting = await this.db.outreach.distinct('recruiterId', { userId, recruiterId: { $ne: null }, status: { $in: ['draft', 'approved'] } });
      Object.assign(f, q.stage === 'drafted' ? { _id: { $in: waiting } } : { status: 'new', _id: { $nin: waiting } });
    }
    if (q.followUpDue === 'true') Object.assign(f, await this.due(userId), q.status ? { status: q.status } : {});
    const sort = parseSort(q.sort, ['updatedAt', 'name', 'company', 'nextFollowUpAt', 'lastContactedAt'], { updatedAt: -1 });
    const [items, total] = await Promise.all([this.db.recruiters.find(f).select({ communications: { $slice: -40 } }).sort(sort).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.db.recruiters.countDocuments(f)]);
    const ids = items.map((x: any) => x._id);
    const [linked, drafts] = await Promise.all([this.linked(userId, ids), this.drafts(userId, ids)]);
    const rows = items.map(({ communications, ...x }: any) => {
      const last = (communications ?? []).reduce((a: any, c: any) => (!a || c.occurredAt > a.occurredAt ? c : a), null);
      return { ...x, lastChannel: last?.channel ?? null, lastDirection: last?.direction ?? null, relationship: relationshipOf(communications ?? []), stage: contactStage(x, drafts.get(String(x._id)) ?? 0), linked: linked.get(String(x._id)) ?? { applications: 0, leads: 0, projects: 0 } };
    });
    return paged(rows, total, q.page, q.limit);
  }

  /** A follow-up planned for today counts as due the whole day, wherever the user is. */
  async due(userId: string) {
    const tz = await this.db.timeZone(userId);
    return { status: { $nin: ['do_not_contact', 'archived', 'rejected'] }, nextFollowUpAt: { $ne: null, $lt: zonedTime(shiftDay(dayIn(tz), 1), '00:00', tz) } };
  }

  /** Messages that wait for each contact. */
  private async drafts(userId: string, ids: unknown[]) {
    const rows: any[] = ids.length ? await this.db.outreach.aggregate([{ $match: { userId: oid(userId), recruiterId: { $in: ids }, status: { $in: ['draft', 'approved'] } } }, { $group: { _id: '$recruiterId', n: { $sum: 1 } } }]) : [];
    return new Map(rows.map((r) => [String(r._id), r.n as number]));
  }

  /** Somebody from a post. A known person is recognised by address, never by name alone, and only empty fields are filled. */
  async known(userId: string, input: Partial<RecruiterInput> & { name: string }, jobIds: string[]) {
    const url = input.profileUrl ?? null;
    const norm = linkedinKey(url);
    const known: any = (norm ? await this.db.recruiters.findOne({ userId, deletedAt: null, $or: [{ linkedinNorm: norm }, { profileNorm: norm }] }).lean() : null) ?? (await this.findDuplicates(userId, input))[0] ?? null;
    if (known) {
      const cur: any = await this.db.recruiters.findOne({ _id: known._id }).lean();
      const fill = Object.fromEntries((['company', 'role', 'linkedinUrl', 'email', 'phone', 'profileUrl', 'platform', 'sourceUrl'] as const).filter((k) => !cur[k] && input[k]).map((k) => [k, input[k]]));
      await this.db.recruiters.updateOne({ _id: known._id }, { $set: { ...fill, ...this.derived(fill) }, $addToSet: { jobIds: { $each: jobIds } } });
      return { id: String(known._id), name: cur.name as string, created: false };
    }
    const doc: any = await this.create(userId, { ...input, jobIds } as RecruiterInput, true);
    return { id: String(doc._id), name: doc.name as string, created: true };
  }

  /** The person who published an opening becomes a contact, with what the post says and nothing else. */
  async fromJob(userId: string, jobId: string, contacted?: (typeof INTERACTION_CHANNELS)[number]) {
    const j: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!j) throw new NotFoundException('Job not found');
    const linked: any = await this.db.recruiters.findOne({ userId, deletedAt: null, jobIds: j._id }).select('name').lean();
    if (!linked && !j.authorName) throw new BadRequestException({ message: 'The opening names no person. Add the contact yourself if you know who it is.', code: 'NO_PERSON' });
    const c = linked
      ? { id: String(linked._id), name: linked.name as string, created: false }
      : await this.known(userId, {
          name: j.authorName, company: j.authorType === 'agency' ? null : (j.company ?? null), role: null, email: j.contactEmail ?? null, phone: j.contactPhone ?? null,
          linkedinUrl: j.authorUrl && platformOf(j.authorUrl) === 'linkedin' ? j.authorUrl : null, profileUrl: j.authorUrl ?? null, platform: j.platform ?? null, sourceUrl: j.url ?? null,
          category: categoryOf(j.authorType, j.kind === 'freelance'), status: 'new', tags: ['hiring post'],
        }, [jobId]);
    if (contacted) await this.addCommunication(userId, c.id, { channel: contacted, direction: 'outbound', summary: `You wrote to them about “${j.title}”${j.platform ? ` (${platformLabel(j.platform)})` : ''}` } as z.infer<typeof communicationSchema>);
    return c;
  }

  /** How many applications, leads and client projects name each contact. */
  private async linked(userId: string, ids: unknown[]) {
    const out = new Map<string, { applications: number; leads: number; projects: number }>();
    if (!ids.length) return out;
    const [apps, leads, projects]: any[][] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, recruiterIds: { $in: ids } }).select('recruiterIds').lean(),
      this.db.freelance.find({ userId, contactId: { $in: ids } }).select('contactId').lean(),
      this.db.clientProjects.find({ userId, contactId: { $in: ids } }).select('contactId').lean(),
    ]);
    const add = (id: unknown, k: 'applications' | 'leads' | 'projects') => {
      const e = out.get(String(id)) ?? { applications: 0, leads: 0, projects: 0 };
      e[k]++;
      out.set(String(id), e);
    };
    for (const a of apps) for (const r of a.recruiterIds) add(r, 'applications');
    for (const l of leads) add(l.contactId, 'leads');
    for (const p of projects) add(p.contactId, 'projects');
    return out;
  }

  /** Figures for the filter buttons. */
  async summary(userId: string) {
    const [groups, due]: any[] = await Promise.all([
      this.db.recruiters.aggregate([{ $match: { userId: oid(userId), deletedAt: null } }, { $group: { _id: '$category', n: { $sum: 1 } } }]),
      this.db.recruiters.countDocuments({ userId, deletedAt: null, ...(await this.due(userId)) }),
    ]);
    const categories = Object.fromEntries(CONTACT_CATEGORIES.map((c) => [c, groups.find((g: any) => g._id === c)?.n ?? 0]));
    return { total: groups.reduce((n: number, g: any) => n + g.n, 0), categories, due };
  }

  async get(userId: string, id: string) {
    const r: any = await this.db.recruiters.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!r) {
      const gone: any = await this.db.recruiters.findOne({ _id: id, userId, mergedInto: { $ne: null } }).select('mergedInto').lean();
      throw new NotFoundException(gone ? { message: 'This contact was merged into another one.', code: 'CONTACT_MERGED', into: String(gone.mergedInto) } : 'Contact not found');
    }
    const [jobs, outreach, applications, leads, projects] = await Promise.all([
      this.db.jobs.find({ userId, _id: { $in: r.jobIds ?? [] }, mergedInto: null }).select('title company status origin').lean(),
      this.db.outreach.find({ userId, recruiterId: r._id }).sort({ createdAt: -1 }).limit(50).lean(),
      this.db.applications.find({ userId, deletedAt: null, recruiterIds: r._id }).select('title company status appliedAt').lean(),
      this.db.freelance.find({ userId, contactId: r._id }).select('title status').lean(),
      this.db.clientProjects.find({ userId, contactId: r._id }).select('title status').lean(),
    ]);
    const drafts = outreach.filter((o: any) => ['draft', 'approved'].includes(o.status)).length;
    return { ...r, jobs, outreach, applications, leads, projects, relationship: relationshipOf(r.communications ?? []), stage: contactStage(r, drafts) };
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
    const next = afterSending(c.channel);
    if (c.direction === 'inbound' && BEFORE_REPLY.includes(r.status)) set.status = 'replied';
    if (c.direction === 'outbound' && next.from.includes(r.status)) set.status = next.to;
    if (c.direction === 'inbound') await markAnswered(this.db, userId, { at, recruiterId: r._id });
    return this.db.recruiters.findOneAndUpdate({ _id: id, userId }, { $set: set, $max: { lastContactedAt: at }, $push: { communications: { channel: c.channel, direction: c.direction, summary: c.summary, occurredAt: at } } }, { new: true }).lean();
  }

  async remove(userId: string, id: string) {
    await this.db.recruiters.updateOne({ _id: id, userId }, { deletedAt: new Date() });
    await this.kb.remove(userId, 'contact', id);
    return { ok: true };
  }

  followUpsDue(userId: string) {
    return this.db.recruiters.find({ userId, deletedAt: null, status: { $nin: RESTING_STATUSES }, nextFollowUpAt: { $lte: new Date(Date.now() + 86400_000) } }).select('name company nextFollowUpAt status').sort({ nextFollowUpAt: 1 }).limit(50).lean();
  }
}

const listQuery = paginationSchema.extend({ status: z.enum(RECRUITER_STATUSES).optional(), followUpDue: z.enum(['true', 'false']).optional(), category: z.string().max(200).optional(), tag: z.string().trim().max(40).optional(), quiet: z.enum(['true', 'false']).optional(), stage: z.enum(['not_contacted', 'drafted']).optional() });
const fromJobSchema = z.object({ contacted: z.enum(INTERACTION_CHANNELS).optional() });
const forceQuery = z.object({ force: z.enum(['true', 'false']).optional() });

/** `/contacts` and `/recruiters` are the same list; `?category=` narrows it. */
@ApiTags('contacts')
@Controller(['contacts', 'recruiters'])
export class RecruitersController {
  constructor(private readonly svc: RecruitersService) {}
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q);
  }
  @Get('summary')
  summary(@CurrentUser() u: AuthUser) {
    return this.svc.summary(u.id);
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
  @Post('from-job/:id')
  fromJob(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(fromJobSchema)) b: z.infer<typeof fromJobSchema>) {
    return this.svc.fromJob(u.id, id, b.contacted);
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

@Module({ imports: [KnowledgeModule], providers: [RecruitersService, ContactMergeService], controllers: [ContactMergeController, RecruitersController], exports: [RecruitersService] })
export class RecruitersModule {}
