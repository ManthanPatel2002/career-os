/**
 * Application Assistant (v2 M7): ten steps for one job.
 *
 *  1 refresh     — is the posting still open? (ATS API where one exists; otherwise "reachable" only)
 *  2 evidence    — profile vs. job, from the deterministic match
 *  3 recommend   — Excellent / Strong / Possible / Low / Not recommended (fixed score bands)
 *  4 resume      — choose a version or tailor one (diff against the base); must be approved
 *  5 documents   — cover letter, answers, the form's real questions (Greenhouse) answered from
 *                  verified profile facts only; sensitive questions are always left to the user
 *  6 message     — an optional application message for that source
 *  7 validate    — job open, resume approved, required answers, duplicates, unsupported claims
 *  8 method      — A official API (incl. email via Gmail) → B verified MCP tool → C assisted fill
 *                  on company ATS forms → D manual; with the reason
 *  9 confirm     — everything that will be shared, then the user's approval (method A) or the
 *                  user submits on the real page themselves (C, D)
 * 10 record      — "Applied" only when Gmail confirms the send or the user confirms they submitted
 *
 * CareerOS never submits a form, never clicks Apply, and never marks an application submitted
 * because a link was opened.
 */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { recommendationFor } from '@careeros/config';
import { answerFromProfile, applyEmailFrom, assistedFillAllowed, atsRefFor, buildFillBookmarklet, checkJobOpen, chooseApplyMethod, fetchGreenhouseQuestions, standardQuestions, type FormQuestion } from '@careeros/integrations';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope } from '../../common/common';
import { config } from '../../config';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { ApplicationsModule, ApplicationsService } from '../applications/applications';
import { DocumentsModule, DocumentsService } from '../documents/documents';
import { EmailModule, EmailService } from '../email/email';
import { guardedFetch } from '../../common/public-fetch';
import { MatchingModule, MatchingService } from '../matching/matching';
import { ProfileModule, ProfileService } from '../profile/profile';
import { RecruitersModule, OutreachService } from '../recruiters/recruiters';
import { ResumeModule, ResumeService } from '../resume/resume';

type Issue = { level: 'error' | 'warning' | 'info'; code: string; message: string };

@Injectable()
export class ApplyService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly matching: MatchingService,
    private readonly docs: DocumentsService,
    private readonly resumes: ResumeService,
    private readonly profile: ProfileService,
    private readonly apps: ApplicationsService,
    private readonly email: EmailService,
    private readonly outreach: OutreachService,
  ) {}

  /** Start (or resume) the session for a job; runs steps 1–3 and picks the method. */
  async start(userId: string, jobId: string) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    const open: any = await this.db.applySessions.findOne({ userId, jobId, status: { $in: ['in_progress', 'awaiting_approval'] } }).lean();
    if (open) return this.get(userId, String(open._id));
    const existingApp: any = await this.db.applications.findOne({ userId, jobId, deletedAt: null }).select('_id').lean();
    const s = await this.db.applySessions.create({ userId, jobId, applicationId: existingApp?._id, applyEmail: applyEmailFrom(job) ?? undefined });
    await this.audit.log({ userId, action: 'apply.start', entity: 'apply_session', entityId: String(s._id), meta: { jobId } });
    await this.refresh(userId, String(s._id));
    await this.recommend(userId, String(s._id));
    await this.chooseMethod(userId, String(s._id));
    return this.get(userId, String(s._id));
  }

  private async session(userId: string, id: string) {
    const s: any = await this.db.applySessions.findOne({ _id: id, userId }).lean();
    if (!s) throw new NotFoundException('Application session not found');
    return s;
  }

  private async job(userId: string, jobId: string) {
    const j: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!j) throw new NotFoundException('Job not found');
    return j;
  }

  private async set(id: string, set: Record<string, unknown>) {
    await this.db.applySessions.updateOne({ _id: id }, { $set: set });
  }

  /** Step 1. */
  async refresh(userId: string, id: string) {
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const r = await checkJobOpen(guardedFetch, job, config().HTTP_USER_AGENT);
    await this.set(id, { refresh: { ...r, checkedAt: new Date() } });
    if (r.state === 'closed') await this.db.jobs.updateOne({ _id: job._id }, { $set: { status: 'closed', lastVerifiedAt: new Date() } });
    if (r.state === 'open') await this.db.jobs.updateOne({ _id: job._id }, { $set: { lastVerifiedAt: new Date() } });
    return r;
  }

  /** Steps 2–3: evidence and recommendation, from the deterministic match. */
  async recommend(userId: string, id: string) {
    const s = await this.session(userId, id);
    const m: any = await this.matching.get(userId, String(s.jobId));
    const r = m.result ?? {};
    const band = recommendationFor(m.score);
    const rec = {
      score: m.score,
      band: band?.key ?? null,
      label: band?.label ?? 'Not scored',
      reasons: (r.reasonsToApply ?? []).slice(0, 6),
      risks: [...(r.reasonsNotToApply ?? []), ...(r.concerns ?? [])].slice(0, 6),
      highlight: { skills: (r.matchedSkills ?? []).slice(0, 8), projects: (r.relevantProjects ?? []).slice(0, 3).map((p: any) => p.name), experience: (r.relevantExperience ?? []).slice(0, 2).map((e: any) => e.label) },
      missingSkills: (r.missingSkills ?? []).slice(0, 8),
      unverifiedSkills: (r.unverifiedSkillMatches ?? []).slice(0, 8),
      experienceGap: r.experienceGap ?? null,
      location: r.locationCompatibility ?? null,
      factors: r.factors ?? [],
    };
    await this.set(id, { recommendation: rec });
    return rec;
  }

  /** Step 4: use an existing version, or tailor a new one from a base. */
  async resume(userId: string, id: string, input: z.infer<typeof resumeStep>) {
    const s = await this.session(userId, id);
    if (input.mode === 'use') {
      if (!input.resumeVersionId) throw new BadRequestException('Choose a resume version');
      await this.resumes.get(userId, input.resumeVersionId);
      await this.set(id, { resumeVersionId: input.resumeVersionId, baseResumeVersionId: null });
      return this.get(userId, id);
    }
    const r: any = await this.docs.tailorResume(userId, { jobId: String(s.jobId), baseResumeVersionId: input.resumeVersionId ?? null, tone: 'professional' });
    await this.set(id, { resumeVersionId: r.resumeVersion._id, baseResumeVersionId: r.resumeVersion.parentId ?? null });
    return this.get(userId, id);
  }

  /** Step 5: cover letter / answers drafts and the form's questions. */
  async documents(userId: string, id: string, input: z.infer<typeof docsStep>) {
    const s = await this.session(userId, id);
    const jobId = String(s.jobId);
    if (input.coverLetter) {
      const d: any = await this.docs.coverLetter(userId, { jobId, tone: input.tone, baseResumeVersionId: null });
      await this.set(id, { coverLetterId: d._id });
    }
    if (input.answers) {
      const d: any = await this.docs.answers(userId, { jobId, tone: input.tone, baseResumeVersionId: null });
      await this.set(id, { answersDocId: d._id });
    }
    if (input.questions) await this.questions(userId, id);
    return this.get(userId, id);
  }

  /** Read the form's questions (Greenhouse publishes them) and pre-answer from profile facts. */
  async questions(userId: string, id: string) {
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const ref = atsRefFor(job);
    let qs: FormQuestion[];
    let source: string;
    if (ref?.ats === 'greenhouse') {
      try {
        qs = await fetchGreenhouseQuestions(guardedFetch, ref, config().HTTP_USER_AGENT);
        source = 'greenhouse_api';
      } catch (e) {
        qs = standardQuestions();
        source = `standard (Greenhouse questions could not be read: ${(e as Error).message.slice(0, 80)})`;
      }
    } else {
      qs = standardQuestions();
      source = ref ? `standard (${ref.ats} does not publish its form questions)` : 'standard (no published form)';
    }
    const p: any = await this.profile.get(userId);
    const pref = p.preferences ?? {};
    const facts = {
      fullName: p.fullName,
      email: p.email,
      phone: p.phone,
      location: p.location,
      links: p.links,
      noticePeriodDays: pref.noticePeriodDays ?? null,
      expectedSalary: pref.expectedSalaryMin ? `${pref.salaryCurrency ?? 'INR'} ${pref.expectedSalaryMin}${pref.expectedSalaryMax ? `-${pref.expectedSalaryMax}` : ''}` : null,
      yearsExperience: await this.profile.totalYears(userId, p),
    };
    const prev: Record<string, any> = s.answers ?? {};
    const answers: Record<string, any> = {};
    for (const q of qs) {
      // Answers the user typed are kept; profile answers are refreshed.
      answers[q.name] = prev[q.name]?.source === 'user' ? prev[q.name] : answerFromProfile(q, facts);
    }
    await this.set(id, { questions: qs, questionsSource: source, answers });
    return { questions: qs, answers, source };
  }

  /** The user's own answers (step 5). Sensitive questions may be answered here by the user only. */
  async saveAnswers(userId: string, id: string, values: Record<string, string>) {
    const s = await this.session(userId, id);
    const names = new Set((s.questions ?? []).map((q: any) => q.name));
    const answers = { ...(s.answers ?? {}) };
    for (const [k, v] of Object.entries(values)) {
      if (!names.has(k)) throw new BadRequestException(`Unknown question ${k}`);
      answers[k] = v.trim() ? { name: k, value: v.trim().slice(0, 5000), source: 'user', needsUser: null } : { ...(answers[k] ?? { name: k }), value: '', source: null, needsUser: 'Answer this yourself' };
    }
    await this.set(id, { answers });
    return this.get(userId, id);
  }

  /** Step 6: an application message for this job (sent only through its own approval later). */
  async message(userId: string, id: string, channel: 'email' | 'linkedin_message' | 'linkedin_connection' | 'other', recruiterId?: string | null) {
    const s = await this.session(userId, id);
    const o: any = await this.outreach.generate(userId, { channel, jobId: String(s.jobId), recruiterId: recruiterId ?? null, purpose: 'application' } as any);
    await this.set(id, { outreachId: o._id });
    return this.get(userId, id);
  }

  /** Step 8: method A–D for this job, with the reason. */
  async chooseMethod(userId: string, id: string) {
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const gmail = await this.email.status(userId);
    const url = job.applyUrl ?? job.url ?? null;
    const plan = chooseApplyMethod(url, { email: s.applyEmail?.email ?? null, gmailConnected: gmail.connected });
    const method = { letter: plan.letter, method: plan.method, platform: plan.platform.key, platformLabel: plan.platform.label, why: plan.why, url, applyEmail: s.applyEmail?.email ?? null, applyEmailFrom: s.applyEmail?.from ?? null, assistedFill: plan.method === 'assisted' && assistedFillAllowed(url) };
    await this.set(id, { method });
    return method;
  }

  acknowledgeDuplicate(userId: string, id: string) {
    return this.session(userId, id).then(() => this.set(id, { acknowledgedDuplicate: true })).then(() => this.validate(userId, id));
  }

  /** Step 7. Errors block the next step; warnings are shown and must be read. */
  async validate(userId: string, id: string) {
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const issues: Issue[] = [];
    const st = s.refresh?.state;
    if (st === 'closed') issues.push({ level: 'error', code: 'job_closed', message: `The job looks closed: ${s.refresh.detail}` });
    else if (st !== 'open') issues.push({ level: 'warning', code: 'job_unverified', message: `Could not confirm the job is open (${s.refresh?.detail ?? 'not checked'}). Check the page before you apply.` });

    const resume: any = s.resumeVersionId ? await this.db.resumes.findOne({ _id: s.resumeVersionId, userId, deletedAt: null }).lean() : null;
    if (!resume) issues.push({ level: 'error', code: 'resume_missing', message: 'Choose or tailor a resume (step 4).' });
    else if (resume.status !== 'approved') issues.push({ level: 'error', code: 'resume_unapproved', message: `Approve the resume “${resume.name}” after reviewing it (step 4).` });
    for (const g of resume?.groundingIssues ?? []) if (g.kind !== 'info') issues.push({ level: 'warning', code: 'resume_claim', message: `Resume: ${g.message}` });

    for (const [key, label] of [['coverLetterId', 'cover letter'], ['answersDocId', 'answers']] as const) {
      if (!s[key]) continue;
      const d: any = await this.db.appDocs.findOne({ _id: s[key], userId, deletedAt: null }).lean();
      if (!d) continue;
      if (d.status !== 'approved') issues.push({ level: 'error', code: `${key}_unapproved`, message: `Approve the ${label} after reviewing it, or remove it (step 5).` });
      for (const g of d.groundingIssues ?? []) if (g.kind !== 'info') issues.push({ level: 'warning', code: 'unsupported_claim', message: `${label[0].toUpperCase()}${label.slice(1)}: ${g.message}` });
    }

    for (const q of (s.questions ?? []) as FormQuestion[]) {
      const a = s.answers?.[q.name];
      if (!q.required || a?.value) continue;
      if (q.type === 'file') issues.push({ level: 'info', code: 'file_field', message: `“${q.label}”: attach it yourself on the form.` });
      else if (q.kind === 'sensitive') issues.push({ level: 'warning', code: 'sensitive_required', message: `“${q.label}” is required and sensitive: answer it yourself on the form.` });
      else issues.push({ level: 'error', code: 'required_unanswered', message: `Required question not answered: “${q.label}”.` });
    }

    // The application linked to this job may itself already be submitted (an earlier session).
    const linked: any = s.applicationId && s.status !== 'submitted' ? await this.db.applications.findOne({ _id: s.applicationId, userId, deletedAt: null }).select('title company status appliedAt').lean() : null;
    const other: any = await this.apps.findDuplicate(userId, { jobId: null, company: job.company ?? '', title: job.title }, s.applicationId ? String(s.applicationId) : undefined);
    const dup: any = linked?.appliedAt ? linked : other;
    if (dup && (dup.appliedAt || dup.status === 'applied' || !s.applicationId)) {
      const msg = `You already track “${dup.title}” at ${dup.company} (${dup.status}), possibly from another platform.`;
      issues.push(s.acknowledgedDuplicate ? { level: 'warning', code: 'duplicate_ack', message: `${msg} You chose to continue.` } : { level: 'error', code: 'duplicate', message: `${msg} Confirm that this is a different application to continue.` });
    }
    if (s.method?.letter === 'A' && s.method.platform === 'email' && !s.applyEmail?.email) issues.push({ level: 'error', code: 'no_email', message: 'No application email in the posting.' });

    const validation = { ok: !issues.some((i) => i.level === 'error'), issues, checkedAt: new Date() };
    await this.set(id, { validation });
    return validation;
  }

  /**
   * Step 9: the confirmation screen. Lists everything that will be shared. For method A (email)
   * it opens an approval for the exact email; for C it returns the fill bookmarklet; for D the link.
   */
  async prepare(userId: string, id: string, requestedBy: 'user' | 'ai' = 'user') {
    await this.chooseMethod(userId, id);
    const v = await this.validate(userId, id);
    if (!v.ok) throw new BadRequestException({ message: 'Fix the blocking issues first (step 7).', code: 'VALIDATION_FAILED', issues: v.issues });
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const resume: any = await this.db.resumes.findOne({ _id: s.resumeVersionId, userId }).lean();
    const cover: any = s.coverLetterId ? await this.db.appDocs.findOne({ _id: s.coverLetterId, userId }).lean() : null;
    const answers = ((s.questions ?? []) as FormQuestion[]).map((q) => ({ name: q.name, label: q.label, value: s.answers?.[q.name]?.value ?? '', source: s.answers?.[q.name]?.source ?? null, needsUser: s.answers?.[q.name]?.needsUser ?? null, kind: q.kind }));
    const summary = {
      platform: s.method.platformLabel,
      method: s.method,
      company: job.company ?? null,
      role: job.title,
      destination: s.method.platform === 'email' ? s.method.applyEmail : s.method.url,
      files: [{ kind: 'resume', id: String(resume._id), name: resume.name }, ...(cover ? [{ kind: 'cover_letter', id: String(cover._id), name: cover.title }] : [])],
      answers: answers.filter((a) => a.value),
      leftForYou: answers.filter((a) => !a.value).map((a) => ({ label: a.label, why: a.needsUser })),
    };
    let approval: any = null;
    let bookmarklet: string | null = null;
    if (s.method.letter === 'A' && s.method.platform === 'email') {
      const body = typeof cover?.content === 'string' ? cover.content : `Dear Hiring Team,\n\nPlease find my resume attached for the ${job.title} position${job.company ? ` at ${job.company}` : ''}.\n\nKind regards`;
      const pv: any = await this.email.preview(userId, { to: s.method.applyEmail, subject: `Application: ${job.title}${job.company ? ` — ${job.company}` : ''}`.slice(0, 300), body, attachmentIds: [`resume:${resume._id}`], applicationId: s.applicationId ? String(s.applicationId) : null, recruiterId: null, outreachId: null }, requestedBy);
      approval = { ...pv.approval, emailPreview: pv.preview, canSend: pv.canSend };
      await this.set(id, { emailApprovalId: pv.approval.id, status: 'awaiting_approval' });
    } else if (s.method.assistedFill) {
      bookmarklet = buildFillBookmarklet(answers.map((a) => ({ name: a.name, label: a.label, value: a.kind === 'sensitive' ? '' : a.value })));
    }
    await this.audit.log({ userId, action: 'apply.prepared', entity: 'apply_session', entityId: id, meta: { method: s.method.letter } });
    return { summary, approval, bookmarklet, notice: s.method.letter === 'A' ? 'Nothing is sent until you approve this exact email.' : 'CareerOS does not submit this application. Open the page, review everything, submit it yourself, then confirm here.' };
  }

  /**
   * Step 10. Gmail path: the send must be recorded as sent for this session's approval.
   * Other paths: the user confirms they submitted it themselves.
   */
  async confirm(userId: string, id: string, input: z.infer<typeof confirmStep>) {
    const s = await this.session(userId, id);
    let via: string;
    if (input.via === 'gmail') {
      if (!s.emailApprovalId) throw new BadRequestException('No email was prepared for this application');
      const sent: any = await this.db.emails.findOne({ userId, approvalId: s.emailApprovalId, status: 'sent' }).lean();
      if (!sent) throw new ForbiddenException({ message: 'Gmail has not confirmed this email as sent, so it is not recorded as applied.', code: 'NOT_SENT' });
      via = `gmail:${sent.gmailId}`;
    } else {
      if (input.confirmSubmittedByUser !== true) throw new BadRequestException({ message: 'Confirm that you submitted the application yourself.', code: 'CONFIRM_SUBMISSION_REQUIRED' });
      via = 'user';
    }
    let appId = s.applicationId ? String(s.applicationId) : null;
    if (!appId) {
      const a: any = await this.apps.fromJob(userId, String(s.jobId), !!s.acknowledgedDuplicate);
      appId = String(a._id);
    }
    await this.db.applications.updateOne({ _id: appId, userId }, { $set: { resumeVersionId: s.resumeVersionId, ...(s.coverLetterId ? { coverLetterId: s.coverLetterId } : {}), mode: s.method?.letter === 'A' ? 'api' : s.method?.letter === 'C' ? 'assisted' : 'external' } });
    await this.db.appDocs.updateMany({ userId, _id: { $in: [s.coverLetterId, s.answersDocId].filter(Boolean) } }, { $set: { applicationId: appId } });
    const app = await this.apps.setStatus(userId, appId, { status: 'applied', confirmSubmittedByUser: true, reference: input.reference ?? null, method: via === 'user' ? undefined : 'email', note: `${via === 'user' ? 'You confirmed you submitted it' : 'Gmail confirmed the email was sent'} (method ${s.method?.letter ?? '?'}${input.reference ? `, reference ${input.reference}` : ''})` }, via === 'user' ? 'user' : 'gmail_api');
    await this.set(id, { applicationId: appId, status: 'submitted', record: { confirmedAt: new Date(), via, reference: input.reference ?? null, confirmedBy: via === 'user' ? 'user' : 'gmail_api' } });
    await this.audit.log({ userId, action: 'apply.recorded', entity: 'application', entityId: appId, meta: { via, method: s.method?.letter } });
    return { application: app, session: await this.get(userId, id) };
  }

  async abandon(userId: string, id: string) {
    await this.session(userId, id);
    await this.set(id, { status: 'abandoned' });
    return { ok: true };
  }

  async list(userId: string) {
    const ss: any[] = await this.db.applySessions.find({ userId }).sort({ updatedAt: -1 }).limit(50).lean();
    const jobs: any[] = await this.db.jobs.find({ _id: { $in: ss.map((s) => s.jobId) }, userId }).select('title company location').lean();
    const byId = new Map(jobs.map((j) => [String(j._id), j]));
    return ss.map((s) => ({ id: String(s._id), status: s.status, job: byId.get(String(s.jobId)) ?? null, method: s.method?.letter ?? null, recommendation: s.recommendation?.label ?? null, updatedAt: s.updatedAt }));
  }

  /** The full session with everything the wizard shows. */
  async get(userId: string, id: string) {
    const s = await this.session(userId, id);
    const [job, resume, base, cover, answersDoc, outreach, versions, emailApproval] = await Promise.all([
      this.db.jobs.findOne({ _id: s.jobId, userId }).select('-descriptionHash').lean() as Promise<any>,
      s.resumeVersionId ? (this.db.resumes.findOne({ _id: s.resumeVersionId, userId }).lean() as Promise<any>) : null,
      s.baseResumeVersionId ? (this.db.resumes.findOne({ _id: s.baseResumeVersionId, userId }).select('name').lean() as Promise<any>) : null,
      s.coverLetterId ? this.db.appDocs.findOne({ _id: s.coverLetterId, userId }).lean() : null,
      s.answersDocId ? this.db.appDocs.findOne({ _id: s.answersDocId, userId }).lean() : null,
      s.outreachId ? this.db.outreach.findOne({ _id: s.outreachId, userId }).lean() : null,
      this.db.resumes.find({ userId, kind: 'version', deletedAt: null }).select('name status isDefault jobId updatedAt').sort({ updatedAt: -1 }).limit(30).lean(),
      s.emailApprovalId ? this.db.approvals.findOne({ _id: s.emailApprovalId, userId }).lean() : null,
    ]);
    const diff = resume && base ? await this.resumes.compare(userId, String(base._id), String(resume._id)).then((d: any) => ({ base: base.name, skillsAdded: d.skillsAdded, skillsRemoved: d.skillsRemoved, summaryChanged: d.summaryChanged, headlineChanged: d.headlineChanged })).catch(() => null) : null;
    const { _id, ...rest } = s;
    return { id: String(_id), ...rest, job, resume, resumeDiff: diff, coverLetter: cover, answersDoc, outreach, resumeVersions: versions, emailApproval: emailApproval ? { id: String((emailApproval as any)._id), status: (emailApproval as any).status } : null };
  }
}

const startSchema = z.object({ jobId: z.string().regex(/^[a-f0-9]{24}$/) });
const resumeStep = z.object({ mode: z.enum(['use', 'tailor']), resumeVersionId: z.string().regex(/^[a-f0-9]{24}$/).optional().nullable() });
const docsStep = z.object({ coverLetter: z.boolean().default(false), answers: z.boolean().default(false), questions: z.boolean().default(false), tone: z.enum(['professional', 'warm', 'concise']).default('professional') });
const answersStep = z.object({ answers: z.record(z.string().max(200), z.string().max(5000)) });
const messageStep = z.object({ channel: z.enum(['email', 'linkedin_message', 'linkedin_connection', 'other']), recruiterId: z.string().regex(/^[a-f0-9]{24}$/).optional().nullable() });
const confirmStep = z.object({ via: z.enum(['user', 'gmail']), confirmSubmittedByUser: z.boolean().optional(), reference: z.string().trim().max(120).optional().nullable() });

@ApiTags('apply')
@Controller('apply/sessions')
export class ApplyController {
  constructor(private readonly svc: ApplyService) {}
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @TokenScope('prepare')
  @Post()
  start(@CurrentUser() u: AuthUser, @Body(new ZodPipe(startSchema)) b: z.infer<typeof startSchema>) {
    return this.svc.start(u.id, b.jobId);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @TokenScope('prepare')
  @Post(':id/refresh')
  async refresh(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    await this.svc.refresh(u.id, id);
    await this.svc.recommend(u.id, id);
    return this.svc.get(u.id, id);
  }
  @TokenScope('prepare')
  @Post(':id/resume')
  resume(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(resumeStep)) b: z.infer<typeof resumeStep>) {
    return this.svc.resume(u.id, id, b);
  }
  @TokenScope('prepare')
  @Post(':id/documents')
  documents(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(docsStep)) b: z.infer<typeof docsStep>) {
    return this.svc.documents(u.id, id, b);
  }
  @Put(':id/answers')
  answers(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(answersStep)) b: z.infer<typeof answersStep>) {
    return this.svc.saveAnswers(u.id, id, b.answers);
  }
  @TokenScope('prepare')
  @Post(':id/message')
  message(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(messageStep)) b: z.infer<typeof messageStep>) {
    return this.svc.message(u.id, id, b.channel, b.recruiterId);
  }
  @TokenScope('prepare')
  @Post(':id/validate')
  validate(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.validate(u.id, id);
  }
  @Post(':id/acknowledge-duplicate')
  ack(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.acknowledgeDuplicate(u.id, id);
  }
  @TokenScope('prepare')
  @Post(':id/prepare')
  prepare(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.prepare(u.id, id, u.via === 'token' ? 'ai' : 'user');
  }
  @Post(':id/confirm')
  confirm(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(confirmStep)) b: z.infer<typeof confirmStep>) {
    return this.svc.confirm(u.id, id, b);
  }
  @Post(':id/abandon')
  abandon(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.abandon(u.id, id);
  }
}

/**
 * v2 M10: job checks without starting an application session (used by the careeros-jobs and
 * careeros-apply MCP servers). Nothing here applies or contacts anyone.
 */
@ApiTags('job-status')
@Controller('job-status')
export class JobStatusController {
  constructor(
    private readonly db: DbService,
    private readonly email: EmailService,
  ) {}
  private async job(userId: string, id: string) {
    const j: any = await this.db.jobs.findOne({ _id: id, userId }).lean();
    if (!j) throw new NotFoundException('Job not found');
    return j;
  }
  /** Is the job still open? Asks the ATS API where one exists; otherwise only checks the page loads. */
  @TokenScope('read')
  @Post(':jobId/verify')
  async verify(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) jobId: string) {
    const job = await this.job(u.id, jobId);
    const r = await checkJobOpen(guardedFetch, job, config().HTTP_USER_AGENT);
    if (r.state === 'closed') await this.db.jobs.updateOne({ _id: job._id }, { $set: { status: 'closed', lastVerifiedAt: new Date() } });
    if (r.state === 'open') await this.db.jobs.updateOne({ _id: job._id }, { $set: { lastVerifiedAt: new Date() } });
    return { jobId, ...r, checkedAt: new Date().toISOString(), meaning: { open: 'Confirmed open by the ATS', closed: 'Closed', reachable: 'The page loads; that does not prove the job is open', unknown: 'Could not be checked' }[r.state as string] ?? r.state };
  }
  /** How CareerOS would apply (A official API, B verified MCP tool, C assisted, D manual) and why. */
  @TokenScope('read')
  @Get(':jobId/method')
  async method(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) jobId: string) {
    const job = await this.job(u.id, jobId);
    const gmail = await this.email.status(u.id);
    const url = job.applyUrl ?? job.url ?? null;
    const em = applyEmailFrom(job);
    const plan = chooseApplyMethod(url, { email: em?.email ?? null, gmailConnected: gmail.connected });
    return { jobId, letter: plan.letter, method: plan.method, platform: plan.platform.key, platformLabel: plan.platform.label, why: plan.why, url, applyEmail: em?.email ?? null, assistedFill: plan.method === 'assisted' && assistedFillAllowed(url), submitsForYou: false };
  }
}

@Module({
  imports: [MatchingModule, DocumentsModule, ResumeModule, ProfileModule, ApplicationsModule, EmailModule, RecruitersModule],
  providers: [ApplyService],
  controllers: [ApplyController, JobStatusController],
})
export class ApplyModule {}
