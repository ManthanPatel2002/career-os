import { createHash } from 'node:crypto';
import { ForbiddenException, BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { APPLICATION_STATUSES, applicationQuality, applicationSchema, applicationStatusSchema, applicationUpdateSchema, interviewName, normalizeCompany, normalizeTitle, paginationSchema, zonedTime, type QualityInput } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, escapeRegex, oid, paged, parseSort, toDate, TokenScope } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { ProfileModule, ProfileService, TRUSTED } from '../profile/profile';
import { ResumeModule } from '../resume/resume.module';
import { ResumeService } from '../resume/resume';

type AppInput = z.infer<typeof applicationSchema>;
type StatusInput = z.infer<typeof applicationStatusSchema>;
/** Every text value in a stored document, for searching. */
const plain = (v: unknown): string => (v == null ? '' : typeof v === 'object' ? Object.values(v).map(plain).filter(Boolean).join('\n') : String(v));
const OUTCOMES = ['rejected', 'offer', 'withdrawn'];
/** Moving to "applied" from one of these is a correction of a later stage, not a new submission. */
const AFTER_SUBMISSION = ['assessment', 'interview', 'offer'];
const APPLIED_NEEDS_CONFIRMATION = { message: 'Confirm that you submitted this application yourself before recording a submission date.', code: 'CONFIRM_SUBMISSION_REQUIRED' };

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly profile: ProfileService,
    private readonly resumes: ResumeService,
  ) {}

  async findDuplicate(userId: string, a: { jobId?: string | null; company: string; title: string }, excludeId?: string) {
    const or: any[] = [{ companyNorm: normalizeCompany(a.company), titleNorm: normalizeTitle(a.title) }];
    if (a.jobId) or.push({ jobId: a.jobId });
    return this.db.applications.findOne({ userId, deletedAt: null, $or: or, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }).select('title company status').lean();
  }

  /** A follow-up day without a time means nine in the morning where the person is. */
  private async followUp(userId: string, v: string | null | undefined) {
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? zonedTime(v, '09:00', await this.db.timeZone(userId)) : toDate(v);
  }

  /** The version an application holds on to. An approved one is held at once; a draft is written down when the application goes out. */
  private async holdResume(userId: string, resumeId: string): Promise<{ resumeVersionId: string; resumeFixedId: unknown }> {
    const r: any = await this.db.resumes.findOne({ _id: resumeId, userId, deletedAt: null }).select('kind status').lean();
    if (!r) throw new BadRequestException('Resume not found');
    return { resumeVersionId: resumeId, resumeFixedId: r.kind === 'version' && r.status === 'approved' ? ((await this.resumes.drafts.latest(userId, resumeId))?._id ?? null) : null };
  }

  /** One at a time per person, so that a double click does not track the same job twice. */
  create(userId: string, input: AppInput, force = false) {
    return oneAtATime(`applications:${userId}`, () => this.add(userId, input, force));
  }

  private async add(userId: string, input: AppInput, force: boolean) {
    if (input.jobId && !(await this.db.jobs.exists({ _id: input.jobId, userId }))) throw new BadRequestException('Job not found');
    const dup: any = await this.findDuplicate(userId, input);
    if (dup && !force) throw new ConflictException({ message: `You already track an application for ${dup.title} at ${dup.company} (${dup.status}).`, code: 'DUPLICATE_APPLICATION', existingId: String(dup._id) });
    if (input.status === 'applied') throw new BadRequestException('Create the application first, then confirm submission with the status action.');
    if (input.appliedAt) throw new BadRequestException(APPLIED_NEEDS_CONFIRMATION);
    const held = input.resumeVersionId ? await this.holdResume(userId, input.resumeVersionId) : {};
    const doc = await this.db.applications.create({
      userId,
      ...input,
      ...held,
      appliedAt: toDate(input.appliedAt),
      followUpAt: await this.followUp(userId, input.followUpAt),
      companyNorm: normalizeCompany(input.company),
      titleNorm: normalizeTitle(input.title),
      activity: [{ at: new Date(), type: 'created', to: input.status, note: dup ? 'Created despite duplicate warning' : undefined }],
    });
    await this.audit.log({ userId, action: 'application.create', entity: 'application', entityId: String(doc._id) });
    return doc.toObject();
  }

  async fromJob(userId: string, jobId: string, force = false) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    return this.create(userId, { jobId, title: job.title, company: job.company ?? 'Unknown company', url: job.applyUrl ?? job.url, source: job.sourceLabel ?? job.source, status: 'shortlisted', location: job.location, salary: job.salaryText } as AppInput, force);
  }

  async list(userId: string, q: z.infer<typeof listQuery>) {
    const f: Record<string, unknown> = { userId, deletedAt: null };
    if (q.status) f.status = { $in: q.status.split(',').filter((s) => (APPLICATION_STATUSES as readonly string[]).includes(s)) };
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), 'i');
      f.$or = [{ title: rx }, { company: rx }, { notes: rx }];
    }
    if (q.followUpDue === 'true') f.followUpAt = { $lte: new Date() };
    const sort = parseSort(q.sort, ['updatedAt', 'appliedAt', 'followUpAt', 'company', 'status', 'createdAt'], { updatedAt: -1 });
    const [items, total] = await Promise.all([this.db.applications.find(f).sort(sort).skip((q.page - 1) * q.limit).limit(q.limit).select('-activity').lean(), this.db.applications.countDocuments(f)]);
    return paged(items, total, q.page, q.limit);
  }

  async board(userId: string) {
    const apps: any[] = await this.db.applications.find({ userId, deletedAt: null, status: { $ne: 'archived' } }).select('-activity').sort({ order: 1, updatedAt: -1 }).limit(500).lean();
    const jobIds = apps.map((a) => a.jobId).filter(Boolean);
    // The checklist is worked out from many records, so only cards that are being prepared get it.
    const preparing = apps.filter((a) => ['preparing', 'ready_for_review'].includes(a.status)).slice(0, 25);
    const [ms, interviews, sessions, lists]: any[][] = await Promise.all([
      this.db.matches.find({ userId, jobId: { $in: jobIds } }).select('jobId score').lean(),
      this.db.interviews.find({ userId, applicationId: { $in: apps.map((a) => a._id) }, outcome: { $ne: 'cancelled' }, scheduledAt: { $gte: new Date(Date.now() - 3600_000) } }).select('applicationId scheduledAt type').sort({ scheduledAt: 1 }).lean(),
      this.db.applySessions.find({ userId, jobId: { $in: jobIds }, status: { $in: ['in_progress', 'awaiting_approval'] } }).select('jobId channel method.letter').sort({ updatedAt: 1 }).lean(),
      Promise.all(preparing.map(async (a) => ({ id: String(a._id), q: await this.quality(userId, a) }))),
    ]);
    const matches = new Map(ms.map((m) => [String(m.jobId), m.score]));
    const channel = new Map(sessions.map((x) => [String(x.jobId), x.channel ?? null]));
    const checks = new Map(lists.map((l) => [l.id, { done: l.q.done, total: l.q.total }]));
    const card = (a: any) => {
      const i = interviews.find((x) => String(x.applicationId) === String(a._id));
      return {
        ...a,
        matchScore: a.jobId ? (matches.get(String(a.jobId)) ?? null) : null,
        interview: i ? { at: i.scheduledAt, type: i.type, name: interviewName(i.type) } : null,
        checklist: checks.get(String(a._id)) ?? null,
        applyChannel: a.jobId ? (channel.get(String(a.jobId)) ?? null) : null,
      };
    };
    return Object.fromEntries(APPLICATION_STATUSES.filter((s) => s !== 'archived').map((s) => [s, apps.filter((a) => a.status === s).map(card)]));
  }

  async get(userId: string, id: string) {
    const a: any = await this.db.applications.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!a) throw new NotFoundException('Application not found');
    const [job, docs, interviews, recruiters, resume, emails, versions] = await Promise.all([
      a.jobId ? this.db.jobs.findOne({ _id: a.jobId, userId }).lean() : null,
      this.db.appDocs.find({ userId, deletedAt: null, $or: [{ applicationId: a._id }, ...(a.jobId ? [{ jobId: a.jobId }] : [])] }).sort({ updatedAt: -1 }).lean(),
      this.db.interviews.find({ userId, applicationId: a._id }).sort({ scheduledAt: 1 }).lean(),
      this.db.recruiters.find({ userId, _id: { $in: a.recruiterIds ?? [] } }).select('name company role email linkedinUrl').lean(),
      a.resumeVersionId ? this.attachedResume(userId, a) : null,
      this.db.emails.find({ userId, applicationId: a._id }).sort({ createdAt: -1 }).limit(20).lean(),
      this.db.appVersions.find({ userId, applicationId: a._id }).select('version capturedAt confirmation contentHash resume.name coverLetter.version match.score').sort({ version: -1 }).lean(),
    ]);
    return { ...a, job, documents: docs, interviews, recruiters, resume, emails, versions };
  }

  /** The attached resume: which version is held, and whether the resume has a newer one. */
  private async attachedResume(userId: string, a: any) {
    const r: any = await this.db.resumes.findOne({ _id: a.resumeVersionId, userId }).select('name status version kind deletedAt').lean();
    if (!r) return null;
    const [held, latest]: any[] = r.kind === 'version' ? await Promise.all([a.resumeFixedId ? this.db.resumeVersions.findOne({ _id: a.resumeFixedId, userId }).select('number name at createdAt').lean() : null, this.resumes.drafts.latest(userId, String(r._id))]) : [null, null];
    return { _id: r._id, name: held?.name ?? r.name, status: r.status, version: r.version, kind: r.kind, deleted: !!r.deletedAt, held: held ? { id: String(held._id), number: held.number } : null, newest: latest && r.status === 'approved' && String(latest._id) !== String(held?._id) ? latest.number : null };
  }

  async update(userId: string, id: string, { confirmReplace, newestVersion, ...input }: Partial<AppInput> & { confirmReplace?: boolean; newestVersion?: boolean }) {
    const cur: any = await this.db.applications.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!cur) throw new NotFoundException('Application not found');
    if (input.status && input.status !== cur.status) throw new BadRequestException('Use the status endpoint to change status');
    if (input.appliedAt && !cur.submittedConfirmedByUser) throw new BadRequestException(APPLIED_NEEDS_CONFIRMATION);
    const set: Record<string, unknown> = { ...input };
    delete set.status;
    if (input.appliedAt !== undefined) set.appliedAt = toDate(input.appliedAt);
    if (input.followUpAt !== undefined) set.followUpAt = await this.followUp(userId, input.followUpAt);
    if (input.company) set.companyNorm = normalizeCompany(input.company);
    if (input.title) set.titleNorm = normalizeTitle(input.title);
    const other = input.resumeVersionId !== undefined && String(input.resumeVersionId ?? '') !== String(cur.resumeVersionId ?? '');
    if (other || (newestVersion && cur.resumeVersionId)) {
      if (cur.resumeVersionId && !confirmReplace) {
        const had: any = await this.db.resumes.findOne({ _id: cur.resumeVersionId, userId }).select('name').lean();
        throw new ConflictException({ message: `“${had?.name ?? 'A resume'}” is attached to this application${cur.appliedAt ? ', and it was sent with it' : ''}. Confirm that you want to change it.`, code: 'RESUME_ATTACHED' });
      }
      const next = other ? input.resumeVersionId : String(cur.resumeVersionId);
      Object.assign(set, next ? await this.holdResume(userId, next) : { resumeVersionId: null, resumeFixedId: null });
    }
    const changes = Object.keys(input).filter((k) => k !== 'notes');
    return this.db.applications.findOneAndUpdate({ _id: id, userId }, { $set: set, ...(changes.length ? { $push: { activity: { at: new Date(), type: 'updated', note: changes.join(', ') } } } : {}) }, { new: true }).lean();
  }

  /**
   * Status transitions. "applied" is only recorded when the user confirms THEY submitted it;
   * CareerOS never submits applications itself.
   */
  async setStatus(userId: string, id: string, input: StatusInput, confirmedBy: 'user' | 'gmail_api' = 'user') {
    const cur: any = await this.db.applications.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!cur) throw new NotFoundException('Application not found');
    if (input.status === 'applied' && cur.status !== 'applied' && !input.confirmSubmittedByUser) {
      throw new BadRequestException({ message: 'Confirm that you submitted this application yourself before marking it Applied.', code: 'CONFIRM_SUBMISSION_REQUIRED' });
    }
    const now = new Date();
    const set: Record<string, unknown> = { status: input.status };
    const unset: Record<string, unknown> = {};
    let snapshotId: unknown = null;
    const newSubmission = input.status === 'applied' && cur.status !== 'applied' && !(AFTER_SUBMISSION.includes(cur.status) && cur.submittedConfirmedByUser);
    if (newSubmission) {
      const submittedAt = input.submittedAt ? new Date(input.submittedAt) : now;
      if (+submittedAt > +now + 60_000) throw new BadRequestException('The submission date cannot be in the future.');
      const confirmation = { by: confirmedBy, method: input.method ?? null, reference: input.reference || null, confirmedAt: now };
      set.appliedAt = submittedAt;
      set.submittedConfirmedByUser = true;
      set.confirmation = confirmation;
      if (!cur.followUpAt) set.followUpAt = new Date(+submittedAt + 7 * 86400_000);
      // The snapshot is written first: an application is never "applied" without the record of what was sent.
      snapshotId = await this.snapshot(userId, cur, confirmation, submittedAt);
      const kept: any = await this.db.appVersions.findOne({ _id: snapshotId, userId }).select('resume.fixedId').lean();
      if (kept?.resume?.fixedId) set.resumeFixedId = kept.resume.fixedId;
    }
    if (OUTCOMES.includes(input.status)) {
      if (cur.status !== input.status) set.outcome = { result: input.status, stage: cur.status, reason: input.note || null, at: now };
    } else if (cur.outcome && input.status !== 'archived') unset.outcome = 1;
    const a = await this.db.applications
      .findOneAndUpdate(
        { _id: id, userId, status: cur.status },
        { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}), $push: { activity: { at: now, type: 'status', from: cur.status, to: input.status, note: input.note ?? undefined } } },
        { new: true },
      )
      .lean();
    if (!a) {
      // Another request won: withdraw this request's snapshot so no submission is recorded twice.
      if (snapshotId) await this.db.appVersions.deleteOne({ _id: snapshotId, userId });
      throw new ConflictException('This application was changed at the same time. Reload and try again.');
    }
    await this.audit.log({ userId, action: 'application.status', entity: 'application', entityId: id, meta: { from: cur.status, to: input.status, userConfirmed: !!input.confirmSubmittedByUser && confirmedBy === 'user' } });
    return a;
  }

  /**
   * Freeze what was sent. A document linked to the application is marked "linked"; otherwise the latest approved one
   * for the job is kept and marked "latest_approved_for_job", because CareerOS cannot know you sent it.
   */
  private async snapshot(userId: string, app: any, confirmation: unknown, capturedAt: Date) {
    const docFor = async (type: string, linkedId?: unknown) => {
      const found = await this.documentFor(userId, app, type, linkedId);
      return found && { id: found.doc._id, title: found.doc.title, version: found.doc.version, status: found.doc.status, content: found.doc.content, basis: found.basis };
    };
    const [job, resume, match, last, coverLetter, answers, quality]: any[] = await Promise.all([
      app.jobId ? this.db.jobs.findOne({ _id: app.jobId, userId }).select('title company location url applyUrl salaryText description status source workMode').lean() : null,
      this.resumeSent(userId, app),
      app.jobId ? this.db.matches.findOne({ userId, jobId: app.jobId }).select('score result.algorithmVersion').lean() : null,
      this.db.appVersions.findOne({ applicationId: app._id }).sort({ version: -1 }).select('version').lean(),
      docFor('cover_letter', app.coverLetterId),
      docFor('application_answers'),
      this.quality(userId, app),
    ]);
    const body = {
      job: job ?? { title: app.title, company: app.company, url: app.url ?? null, location: app.location ?? null },
      resume,
      coverLetter,
      answers,
      match: match ? { score: match.score, algorithmVersion: match.result?.algorithmVersion ?? null } : null,
    };
    const contentHash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    try {
      const v = await this.db.appVersions.create({ userId, applicationId: app._id, version: (last?.version ?? 0) + 1, capturedAt, confirmation, ...body, quality, contentHash });
      return v._id;
    } catch (e: any) {
      if (e?.code === 11000) throw new ConflictException('This submission is already being recorded.');
      throw e;
    }
  }

  /** The complete resume of an application: the version it holds on to, else the approved one, else the draft as it is now. */
  private async resumeSent(userId: string, app: any) {
    if (!app.resumeVersionId) return null;
    const r: any = await this.db.resumes.findOne({ _id: app.resumeVersionId, userId }).select('-history').lean();
    if (!r) return null;
    const { _id, name, version, status, kind, fileName, sha256 } = r;
    if (kind !== 'version') return { _id, name, version, status, kind, fileName, sha256 };
    const v = app.resumeFixedId ? await this.resumes.drafts.fixed(userId, app.resumeFixedId) : await this.resumes.drafts.forUse(userId, r);
    return { _id, name: v.name ?? name, version, status, kind, fixedId: v._id, number: v.number, note: v.note ?? null, content: v.content, document: v.document, look: v.look, contentHash: v.contentHash };
  }

  /** The document sent with this application: a linked one, else the latest approved one for the job. */
  private async documentFor(userId: string, app: any, type: string, linkedId?: unknown): Promise<{ doc: any; basis: 'linked' | 'latest_approved_for_job' } | null> {
    const linked: any = !linkedId && !app._id ? null : await this.db.appDocs.findOne({ userId, type, deletedAt: null, ...(linkedId ? { _id: linkedId } : { applicationId: app._id }) }).sort({ updatedAt: -1 }).lean();
    if (linked) return { doc: linked, basis: 'linked' };
    const latest: any = app.jobId ? await this.db.appDocs.findOne({ userId, type, jobId: app.jobId, status: 'approved', deletedAt: null }).sort({ updatedAt: -1 }).lean() : null;
    return latest ? { doc: latest, basis: 'latest_approved_for_job' } : null;
  }

  /** An application sent as an email or a message has no form: where it goes and what is attached come from the message. */
  private async sentAsMessage(userId: string, session: any): Promise<QualityInput['message']> {
    if (session?.channel !== 'email' || !session.emailApprovalId) return null;
    const e: any = await this.db.emails.findOne({ userId, approvalId: session.emailApprovalId }).select('to attachmentNames recruiterId').lean();
    return e && { to: e.to, from: session.applyEmail?.email === e.to ? 'post' : e.recruiterId ? 'contact' : 'typed', attached: e.attachmentNames ?? [], note: 'Nothing is attached.' };
  }

  /**
   * The ten-point checklist for this application, worked out from its current records. `draft`: what the Apply page
   * shows before an application exists. `app` then holds the job, the chosen documents and the ticks, without an id.
   */
  async quality(userId: string, app: any, draft?: { message: NonNullable<QualityInput['message']> }) {
    const [job, resume, cover, answers, session, duplicate, p, skills]: any[] = await Promise.all([
      app.jobId ? this.db.jobs.findOne({ _id: app.jobId, userId }).select('title company requirements status lastVerifiedAt lastSeenAt url applyUrl').lean() : null,
      app.resumeVersionId ? this.db.resumes.findOne({ _id: app.resumeVersionId, userId, deletedAt: null }).select('+extractedText name kind status content facts groundingIssues').lean() : null,
      draft && !app.coverLetterId ? null : this.documentFor(userId, app, 'cover_letter', app.coverLetterId),
      draft ? null : this.documentFor(userId, app, 'application_answers'),
      app.jobId ? this.db.applySessions.findOne({ userId, jobId: app.jobId, status: { $ne: 'abandoned' } }).sort({ updatedAt: -1 }).select('questions answers questionsSource channel emailApprovalId applyEmail').lean() : null,
      this.findDuplicate(userId, { jobId: app.jobId ? String(app.jobId) : null, company: app.company, title: app.title }, app._id ? String(app._id) : undefined),
      this.profile.get(userId),
      this.db.items.find({ userId, type: 'skill', deletedAt: null, verification: { $in: TRUSTED } }).select('title').lean(),
    ]);
    const claims = (d: any): string[] => (d.groundingIssues ?? []).filter((g: any) => g.kind !== 'info').map((g: any) => g.message);
    const doc = (f: any) => f && { approved: f.doc.status === 'approved', issues: claims(f.doc), text: plain(f.doc.content) };
    const resumeText = resume ? (resume.kind === 'version' && resume.content ? plain(await this.resumes.buildDocument(userId, resume)) : (resume.extractedText ?? '')) : '';
    // Standard question lists are a guess at the form, so only a published form counts as known.
    const message = draft?.message ?? (await this.sentAsMessage(userId, session));
    const known = !message && session?.questions && !/^standard/.test(session.questionsSource ?? 'standard') ? (session.questions as any[]) : null;
    return applicationQuality({
      job: job && { title: job.title, company: job.company ?? '', requiredSkills: job.requirements?.requiredSkills ?? [], status: job.status ?? null, lastVerifiedAt: [job.lastVerifiedAt, job.lastSeenAt].filter(Boolean).sort((a: Date, b: Date) => +b - +a)[0] ?? null, urls: [job.applyUrl, job.url].filter(Boolean) },
      company: app.company,
      destinationUrl: app.url ?? job?.applyUrl ?? job?.url ?? null,
      resume: resume && { name: resume.name, approved: resume.kind === 'upload' ? ['reviewed', 'approved'].includes(resume.status) : resume.status === 'approved', issues: claims(resume), text: resumeText },
      coverLetter: doc(cover),
      answers: doc(answers),
      unanswered: known && known.filter((q) => q.required && q.type !== 'file' && !session.answers?.[q.name]?.value).map((q) => q.label),
      files: known && known.filter((q) => q.type === 'file').map((q) => q.label),
      message,
      profile: { email: p?.email ?? null, phone: p?.phone ?? null, verifiedSkills: skills.map((s: any) => s.title) },
      duplicate,
      confirmations: app.qualityChecks ?? [],
    });
  }

  async qualityOf(userId: string, id: string) {
    const a: any = await this.db.applications.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!a) throw new NotFoundException('Application not found');
    return this.quality(userId, a);
  }

  /** Tick or untick an item the user looked at. A failed item has to be fixed; it cannot be ticked away. */
  async confirmQuality(userId: string, id: string, key: string, confirmed: boolean) {
    const item = (await this.qualityOf(userId, id)).items.find((x) => x.key === key);
    if (!item) throw new BadRequestException('Unknown checklist item');
    if (confirmed && item.state !== 'check') throw new BadRequestException(item.state === 'fail' ? `Fix this first: ${item.detail}` : 'This item needs no confirmation.');
    await this.db.applications.updateOne({ _id: id, userId }, { $pull: { qualityChecks: { key } } });
    if (confirmed) await this.db.applications.updateOne({ _id: id, userId }, { $push: { qualityChecks: { key, detail: item.detail, at: new Date() } } });
    return this.qualityOf(userId, id);
  }

  async version(userId: string, id: string, version: number) {
    const v: any = await this.db.appVersions.findOne({ userId, applicationId: id, version }).lean();
    if (!v) throw new NotFoundException('Snapshot not found');
    // Records from before the complete text was kept hold ids only. They are shown with today's entries, and say so.
    if (v.resume?.content && !v.resume.document) {
      const { document } = await this.resumes.drafts.build(userId, { content: v.resume.content }, true);
      return { ...v, resume: { ...v.resume, document, note: 'Company, titles and dates come from today’s profile. They were not stored when you sent this.' } };
    }
    return v;
  }

  async reorder(userId: string, status: string, ids: string[]) {
    await Promise.all(ids.map((id, i) => this.db.applications.updateOne({ _id: id, userId, status }, { order: i })));
    return { ok: true };
  }

  async addNote(userId: string, id: string, note: string) {
    const a = await this.db.applications.findOneAndUpdate({ _id: id, userId, deletedAt: null }, { $push: { activity: { at: new Date(), type: 'note', note } } }, { new: true }).lean();
    if (!a) throw new NotFoundException('Application not found');
    return a;
  }

  async remove(userId: string, id: string) {
    await this.db.applications.updateOne({ _id: id, userId }, { deletedAt: new Date() });
    return { ok: true };
  }

  async calendar(userId: string, from: Date, to: Date) {
    const [apps, interviews, recruiters] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, $or: [{ appliedAt: { $gte: from, $lte: to } }, { followUpAt: { $gte: from, $lte: to } }] }).select('title company appliedAt followUpAt status').lean(),
      this.db.interviews.find({ userId, scheduledAt: { $gte: from, $lte: to } }).lean(),
      this.db.recruiters.find({ userId, deletedAt: null, nextFollowUpAt: { $gte: from, $lte: to } }).select('name company nextFollowUpAt').lean(),
    ]);
    const jobs: any[] = await this.db.jobs.find({ userId, deadline: { $gte: from, $lte: to } }).select('title company deadline').lean();
    const ev: any[] = [];
    for (const a of apps as any[]) {
      if (a.appliedAt && a.appliedAt >= from && a.appliedAt <= to) ev.push({ type: 'applied', date: a.appliedAt, title: `Applied: ${a.title} @ ${a.company}`, link: `/applications/${a._id}` });
      if (a.followUpAt && a.followUpAt >= from && a.followUpAt <= to) ev.push({ type: 'follow_up', date: a.followUpAt, title: `Follow up: ${a.company}`, link: `/applications/${a._id}` });
    }
    for (const i of interviews as any[]) ev.push({ type: 'interview', date: i.scheduledAt, title: `${interviewName(i.type)}${i.company ? `: ${i.company}` : ''}`, link: `/interviews/${i._id}` });
    for (const r of recruiters as any[]) ev.push({ type: 'recruiter', date: r.nextFollowUpAt, title: `Contact ${r.name}${r.company ? ` (${r.company})` : ''}`, link: `/contacts/${r._id}` });
    for (const j of jobs) ev.push({ type: 'deadline', date: j.deadline, title: `Deadline: ${j.title}`, link: `/job/${j._id}` });
    return ev.sort((a, b) => +new Date(a.date) - +new Date(b.date));
  }

  /** Everything needed to apply manually (Assisted / External apply). Never submits anything. */
  async applyKit(userId: string, id: string) {
    const a: any = await this.get(userId, id);
    const match: any = a.jobId ? await this.db.matches.findOne({ userId, jobId: a.jobId }).lean() : null;
    const projects = match?.result?.relevantProjects?.length ? await this.db.items.find({ _id: { $in: match.result.relevantProjects.map((p: any) => p.id) }, userId }).select('title bullets url skills').lean() : [];
    const cover = a.documents.find((d: any) => d.type === 'cover_letter');
    const answers = a.documents.find((d: any) => d.type === 'application_answers');
    return {
      officialUrl: a.url ?? a.job?.applyUrl ?? a.job?.url ?? null,
      mode: a.mode,
      checklist: [
        { key: 'resume', label: 'Resume version selected and approved', done: !!a.resume && a.resume.status === 'approved' },
        { key: 'cover', label: 'Cover letter approved', done: cover?.status === 'approved' },
        { key: 'answers', label: 'Application answers reviewed', done: answers?.status === 'approved' },
        { key: 'submitted', label: 'You submitted the application on the official site', done: a.status === 'applied' || a.submittedConfirmedByUser },
      ],
      resume: a.resume,
      coverLetter: cover ?? null,
      answers: answers ?? null,
      relevantProjects: projects,
      notice: 'CareerOS does not submit applications. Open the official page, paste the prepared content, submit it yourself, then confirm here.',
    };
  }

  async followUpsDue(userId: string) {
    return this.db.applications.find({ userId, deletedAt: null, followUpAt: { $lte: new Date(Date.now() + 86400_000) }, status: { $in: ['applied', 'assessment', 'interview'] } }).select('title company followUpAt status').sort({ followUpAt: 1 }).limit(50).lean();
  }
}

const listQuery = paginationSchema.extend({ status: z.string().max(200).optional(), followUpDue: z.enum(['true', 'false']).optional() });
const forceQuery = z.object({ force: z.enum(['true', 'false']).optional() });
const reorderSchema = z.object({ status: z.enum(APPLICATION_STATUSES), ids: z.array(z.string().max(40)).max(500) });
const noteSchema = z.object({ note: z.string().trim().min(1).max(4000) });
const qualitySchema = z.object({ key: z.string().max(40), confirmed: z.boolean() });
const calQuery = z.object({ from: z.string().datetime(), to: z.string().datetime() });

/** Statuses an MCP access token may set: preparation steps and withdrawing/archiving only. */
export const TOKEN_SETTABLE_STATUSES: string[] = ['discovered', 'researching', 'shortlisted', 'preparing', 'ready_for_review', 'withdrawn', 'archived'];

@ApiTags('applications')
@Controller('applications')
export class ApplicationsController {
  constructor(private readonly svc: ApplicationsService) {}
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q);
  }
  @Get('board')
  board(@CurrentUser() u: AuthUser) {
    return this.svc.board(u.id);
  }
  @Get('calendar')
  calendar(@CurrentUser() u: AuthUser, @Query(new ZodPipe(calQuery)) q: z.infer<typeof calQuery>) {
    const from = new Date(q.from);
    const to = new Date(q.to);
    if (+to - +from > 100 * 86400_000) throw new BadRequestException('Range too large (max 100 days)');
    return this.svc.calendar(u.id, from, to);
  }
  @TokenScope('read')
  @Get('follow-ups')
  followUps(@CurrentUser() u: AuthUser) {
    return this.svc.followUpsDue(u.id);
  }
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(applicationSchema)) body: AppInput, @Query(new ZodPipe(forceQuery)) q: { force?: string }) {
    return this.svc.create(u.id, body, q.force === 'true');
  }
  @TokenScope('prepare')
  @Post('from-job/:jobId')
  fromJob(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) jobId: string, @Query(new ZodPipe(forceQuery)) q: { force?: string }) {
    return this.svc.fromJob(u.id, jobId, q.force === 'true');
  }
  @Post('reorder')
  reorder(@CurrentUser() u: AuthUser, @Body(new ZodPipe(reorderSchema)) b: z.infer<typeof reorderSchema>) {
    return this.svc.reorder(u.id, b.status, b.ids);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Get(':id/versions/:version')
  version(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('version', ParseIntPipe) version: number) {
    return this.svc.version(u.id, id, version);
  }
  @Get(':id/quality')
  quality(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.qualityOf(u.id, id);
  }
  @Post(':id/quality')
  confirmQuality(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(qualitySchema)) b: z.infer<typeof qualitySchema>) {
    return this.svc.confirmQuality(u.id, id, b.key, b.confirmed);
  }
  @Get(':id/apply-kit')
  kit(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.applyKit(u.id, id);
  }
  @TokenScope('prepare')
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(applicationUpdateSchema)) body: Partial<AppInput>) {
    if (u.via === 'token' && (body.status !== undefined || body.appliedAt !== undefined)) throw new ForbiddenException({ message: 'Change the status with the status action; MCP clients cannot set appliedAt.', code: 'TOKEN_NOT_ALLOWED' });
    return this.svc.update(u.id, id, body);
  }
  @TokenScope('prepare')
  @Post(':id/status')
  status(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(applicationStatusSchema)) body: z.infer<typeof applicationStatusSchema>) {
    // An MCP client cannot know that an application was submitted or what an employer decided:
    // those statuses are recorded only by the user in the web app.
    if (u.via === 'token' && !TOKEN_SETTABLE_STATUSES.includes(body.status)) throw new ForbiddenException({ message: `Only you can record “${body.status}”, in the CareerOS web app. MCP clients can set: ${TOKEN_SETTABLE_STATUSES.join(', ')}.`, code: 'TOKEN_NOT_ALLOWED' });
    return this.svc.setStatus(u.id, id, body);
  }
  @TokenScope('prepare')
  @Post(':id/notes')
  note(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(noteSchema)) b: z.infer<typeof noteSchema>) {
    return this.svc.addNote(u.id, id, b.note);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

@Module({ imports: [ProfileModule, ResumeModule], providers: [ApplicationsService], controllers: [ApplicationsController], exports: [ApplicationsService] })
export class ApplicationsModule {}

export { oid };
