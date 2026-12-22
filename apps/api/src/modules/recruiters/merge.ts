/**
 * Two records of one person. CareerOS shows likely pairs; the user decides. A merge moves every link to the kept record,
 * keeps the other one aside, and writes down what it changed, so that it can be taken back.
 */
import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CONTACT_CHOICES, contactConflicts, contactName, duplicatePairs, linkedinKey, mergedContact, normalizeCompany, pairKey, sameContact, type ContactField, type ContactLike } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { KnowledgeService } from '../knowledge/knowledge';

const FIELDS = 'name role company category email phone linkedinUrl lastContactedAt createdAt apartFrom';
const like = (x: any): ContactLike => ({ id: String(x._id), name: x.name, company: x.company, email: x.email, phone: x.phone, linkedinUrl: x.linkedinUrl });
const person = ({ apartFrom: _a, ...x }: any) => ({ ...x, id: String(x._id) });
const apart = (xs: any[]) => new Set(xs.flatMap((x) => (x.apartFrom ?? []).map((o: unknown) => pairKey(String(x._id), String(o)))));
const eq = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

@Injectable()
export class ContactMergeService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly kb: KnowledgeService,
  ) {}

  private async one(userId: string, id: string): Promise<any> {
    const r = await this.db.recruiters.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!r) throw new NotFoundException('Contact not found');
    return r;
  }

  /** Likely pairs among all contacts, or those of one contact. */
  async duplicates(userId: string, of?: string) {
    const xs: any[] = await this.db.recruiters.find({ userId, deletedAt: null }).select(FIELDS).sort({ updatedAt: -1 }).limit(5000).lean();
    const by = new Map(xs.map((x) => [String(x._id), x]));
    const no = apart(xs);
    const pairs = of
      ? xs.flatMap((x) => {
          const me = by.get(of);
          if (!me || String(x._id) === of || no.has(pairKey(of, String(x._id)))) return [];
          const hit = sameContact(like(me), like(x));
          return hit ? [{ a: of, b: String(x._id), ...hit }] : [];
        })
      : duplicatePairs(xs.map(like), no);
    return pairs.slice(0, 50).map((p) => ({ why: p.why, sure: p.sure, a: person(by.get(p.a)), b: person(by.get(p.b)) }));
  }

  /** "Not the same person": the pair is not offered again. */
  async setApart(userId: string, a: string, b: string) {
    if (a === b) throw new BadRequestException('Choose two contacts.');
    await Promise.all([this.one(userId, a), this.one(userId, b)]);
    await this.db.recruiters.updateOne({ _id: a, userId }, { $addToSet: { apartFrom: b } });
    return { ok: true };
  }

  /** What a merge would do, before anything changes. */
  async preview(userId: string, keepId: string, otherId: string) {
    if (keepId === otherId) throw new BadRequestException('Choose two contacts.');
    const [keep, other] = await Promise.all([this.one(userId, keepId), this.one(userId, otherId)]);
    const conflicts = contactConflicts(keep, other).map((f) => ({ field: f, label: CONTACT_CHOICES[f], keep: keep[f], other: other[f] }));
    const links = await this.links(userId, other._id, keep._id);
    return {
      keep: person({ ...keep, communications: undefined }),
      other: person({ ...other, communications: undefined }),
      conflicts,
      adds: Object.keys(mergedContact(keep, other)).filter((k) => !conflicts.some((c) => c.field === k)),
      moves: { history: (other.communications ?? []).length, applications: links.applications.length, messages: links.outreach.length, emails: links.emails.length, leads: links.leads.length, projects: links.projects.length },
    };
  }

  private async links(userId: string, other: unknown, keep: unknown) {
    const ids = (xs: any[]) => xs.map((x) => x._id);
    const [apps, outreach, emails, leads, projects]: any[][] = await Promise.all([
      this.db.applications.find({ userId, recruiterIds: other }).select('recruiterIds').lean(),
      this.db.outreach.find({ userId, recruiterId: other }).select('_id').lean(),
      this.db.emails.find({ userId, recruiterId: other }).select('_id').lean(),
      this.db.freelance.find({ userId, contactId: other }).select('_id').lean(),
      this.db.clientProjects.find({ userId, contactId: other }).select('_id').lean(),
    ]);
    return { applications: ids(apps), shared: ids(apps.filter((a) => a.recruiterIds.some((r: unknown) => String(r) === String(keep)))), outreach: ids(outreach), emails: ids(emails), leads: ids(leads), projects: ids(projects) };
  }

  merge(userId: string, keepId: string, otherId: string, take: ContactField[]) {
    if (keepId === otherId) throw new BadRequestException('Choose two contacts.');
    return oneAtATime(`contacts:${userId}`, async () => {
      const [keep, other] = await Promise.all([this.one(userId, keepId), this.one(userId, otherId)]);
      const after: Record<string, any> = mergedContact(keep, other, take);
      if ('name' in after) after.nameNorm = contactName(after.name);
      if ('company' in after) after.companyNorm = after.company ? normalizeCompany(after.company) : null;
      if ('linkedinUrl' in after) after.linkedinNorm = linkedinKey(after.linkedinUrl);
      const before = Object.fromEntries(Object.keys(after).map((k) => [k, keep[k] ?? null]));
      const { tags, ...set } = after;
      const seen = new Set((keep.communications ?? []).flatMap((c: any) => [c.emailId, c.outreachId].filter(Boolean).map(String)));
      const history = (other.communications ?? []).filter((c: any) => ![c.emailId, c.outreachId].filter(Boolean).some((x: unknown) => seen.has(String(x))));
      const jobIds = (other.jobIds ?? []).filter((j: unknown) => !(keep.jobIds ?? []).some((k: unknown) => String(k) === String(j)));
      const newTags = (tags ?? []).filter((t: string) => !(keep.tags ?? []).includes(t));
      const moved = await this.links(userId, other._id, keep._id);
      // Written first: should CareerOS stop half-way, the undo still knows everything that was to be moved.
      const m = await this.db.contactMerges.create({ userId, keptId: keep._id, otherId: other._id, keptName: keep.name, otherName: other.name, before, after: Object.fromEntries(Object.entries(after).filter(([k]) => k !== 'tags')), added: { tags: newTags, jobIds, communications: history.map((c: any) => c._id) }, moved });
      const push = { ...(history.length ? { communications: { $each: history, $sort: { occurredAt: 1 } } } : {}) };
      const addToSet = { ...(newTags.length ? { tags: { $each: newTags } } : {}), ...(jobIds.length ? { jobIds: { $each: jobIds } } : {}) };
      await this.db.recruiters.updateOne({ _id: keep._id, userId }, { $set: set, ...(history.length ? { $push: push } : {}), ...(Object.keys(addToSet).length ? { $addToSet: addToSet } : {}) });
      await this.relink(userId, moved, other._id, keep._id);
      await this.db.applications.updateMany({ userId, _id: { $in: moved.applications } }, { $pull: { recruiterIds: other._id } });
      await this.db.recruiters.updateOne({ _id: other._id, userId }, { $set: { deletedAt: new Date(), mergedInto: keep._id } });
      await this.kb.remove(userId, 'contact', otherId);
      await this.audit.log({ userId, action: 'contact.merged', entity: 'recruiter', entityId: keepId, meta: { other: otherId } });
      return { mergeId: String(m._id), keptId: keepId };
    });
  }

  /** Points records at another contact. Applications hold a list, so they get the new one added. */
  private async relink(userId: string, moved: any, from: unknown, to: unknown) {
    await Promise.all([
      this.db.applications.updateMany({ userId, _id: { $in: moved.applications } }, { $addToSet: { recruiterIds: to } }),
      this.db.outreach.updateMany({ userId, _id: { $in: moved.outreach }, recruiterId: from }, { $set: { recruiterId: to } }),
      this.db.emails.updateMany({ userId, _id: { $in: moved.emails }, recruiterId: from }, { $set: { recruiterId: to } }),
      this.db.freelance.updateMany({ userId, _id: { $in: moved.leads }, contactId: from }, { $set: { contactId: to } }),
      this.db.clientProjects.updateMany({ userId, _id: { $in: moved.projects }, contactId: from }, { $set: { contactId: to } }),
    ]);
  }

  /** Merges into this contact that can be taken back. */
  async merges(userId: string, keptId: string) {
    return this.db.contactMerges.find({ userId, keptId, undoneAt: null }).select('otherName otherId createdAt').sort({ createdAt: -1 }).limit(10).lean();
  }

  undo(userId: string, id: string) {
    return oneAtATime(`contacts:${userId}`, async () => {
      const m: any = await this.db.contactMerges.findOne({ _id: id, userId, undoneAt: null }).lean();
      if (!m) throw new NotFoundException('This merge was already undone.');
      const newer = await this.db.contactMerges.exists({ userId, undoneAt: null, _id: { $gt: m._id }, $or: [{ keptId: m.keptId }, { otherId: m.keptId }] });
      if (newer) throw new ConflictException('A newer merge used this contact. Undo that one first.');
      const kept: any = await this.db.recruiters.findOne({ _id: m.keptId, userId }).lean();
      if (kept) {
        // Only what the merge set goes back. What you changed since then stays.
        const set = Object.fromEntries(Object.entries(m.after ?? {}).filter(([k, v]) => eq(kept[k], v)).map(([k]) => [k, m.before?.[k] ?? null]));
        await this.db.recruiters.updateOne({ _id: kept._id, userId }, { ...(Object.keys(set).length ? { $set: set } : {}), $pull: { tags: { $in: m.added?.tags ?? [] }, jobIds: { $in: m.added?.jobIds ?? [] }, communications: { _id: { $in: m.added?.communications ?? [] } } } });
      }
      await this.db.recruiters.updateOne({ _id: m.otherId, userId }, { $set: { deletedAt: null }, $unset: { mergedInto: 1 } });
      await this.relink(userId, m.moved, m.keptId, m.otherId);
      const shared = new Set((m.moved.shared ?? []).map(String));
      await this.db.applications.updateMany({ userId, _id: { $in: m.moved.applications.filter((a: unknown) => !shared.has(String(a))) } }, { $pull: { recruiterIds: m.keptId } });
      await this.db.contactMerges.updateOne({ _id: m._id }, { $set: { undoneAt: new Date() } });
      await this.audit.log({ userId, action: 'contact.merge_undone', entity: 'recruiter', entityId: String(m.keptId), meta: { other: String(m.otherId) } });
      return { keptId: String(m.keptId), otherId: String(m.otherId) };
    });
  }
}

const id = z.string().regex(/^[a-f0-9]{24}$/);
const pairSchema = z.object({ a: id, b: id });
const previewQuery = z.object({ keep: id, other: id });
const mergeSchema = z.object({ otherId: id, take: z.array(z.enum(Object.keys(CONTACT_CHOICES) as [ContactField, ...ContactField[]])).max(20).default([]), confirm: z.literal(true) });
const ofQuery = z.object({ of: id.optional() });

// Its fixed paths must win over /contacts/:id, so the module lists it first.
@ApiTags('contacts')
@Controller('contacts')
export class ContactMergeController {
  constructor(private readonly svc: ContactMergeService) {}
  @Get('duplicates')
  duplicates(@CurrentUser() u: AuthUser, @Query(new ZodPipe(ofQuery)) q: { of?: string }) {
    return this.svc.duplicates(u.id, q.of);
  }
  @Post('apart')
  apart(@CurrentUser() u: AuthUser, @Body(new ZodPipe(pairSchema)) b: { a: string; b: string }) {
    return this.svc.setApart(u.id, b.a, b.b);
  }
  @Get('merge-preview')
  preview(@CurrentUser() u: AuthUser, @Query(new ZodPipe(previewQuery)) q: { keep: string; other: string }) {
    return this.svc.preview(u.id, q.keep, q.other);
  }
  @Post('merges/:id/undo')
  undo(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) mid: string) {
    return this.svc.undo(u.id, mid);
  }
  @Get(':id/merges')
  merges(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) cid: string) {
    return this.svc.merges(u.id, cid);
  }
  @Post(':id/merge')
  merge(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) cid: string, @Body(new ZodPipe(mergeSchema)) b: z.infer<typeof mergeSchema>) {
    return this.svc.merge(u.id, cid, b.otherId, b.take);
  }
}
