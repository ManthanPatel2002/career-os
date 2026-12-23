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
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CHANNEL_LIMITS, checkMessage, type MessageChannel, type MessageTypeKey, type MessageVariant } from '@careeros/ai';
import { recommendationFor } from '@careeros/config';
import { answerFromProfile, applyEmailFrom, assistedFillAllowed, atsRefFor, buildFillBookmarklet, checkJobOpen, chooseApplyMethod, fetchGreenhouseQuestions, standardQuestions, type FormQuestion } from '@careeros/integrations';
import { applicationStatusSchema, emailSendSchema, laneOf, normalizeCompany, letterToneSchema } from '@careeros/shared';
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
import { MessagesModule, MessagesService, OutreachService } from '../messages/messages';
import { TemplatesModule, TemplatesService } from '../templates/templates';
import { ResumeConnections } from '../resume/connections';
import { ResumeModule } from '../resume/resume.module';
import { ResumeService } from '../resume/resume';

type Issue = { level: 'error' | 'warning' | 'info'; code: string; message: string };

@Injectable()
export class ApplyService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly matching: MatchingService,
    private readonly docs: DocumentsService,
    private readonly resumes: ResumeService,
    private readonly connections: ResumeConnections,
    private readonly profile: ProfileService,
    private readonly apps: ApplicationsService,
    private readonly email: EmailService,
    private readonly outreach: OutreachService,
    private readonly messages: MessagesService,
    private readonly templates: TemplatesService,
  ) {
    // Gmail confirmed an application email: record it here, so it counts even when the browser was closed or the send was planned.
    this.email.onSent(async (userId, msg) => {
      const s: any = await this.db.applySessions.findOne({ userId, emailApprovalId: msg.approvalId }).select('_id countsAsApplication status').lean();
      if (!s || s.status === 'submitted') return;
      if (s.countsAsApplication === false) await this.set(String(s._id), { status: 'in_progress' });
      else await this.confirm(userId, String(s._id), { via: 'gmail' });
    });
  }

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
    if (s.resumeVersionId && String(s.resumeVersionId) !== input.resumeVersionId && !input.confirmReplace) {
      const had: any = await this.db.resumes.findOne({ _id: s.resumeVersionId, userId, deletedAt: null }).select('name').lean();
      if (had) throw new ConflictException({ message: `“${had.name}” is attached to this application. Confirm that you want to change it.`, code: 'RESUME_ATTACHED' });
    }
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
      const d: any = await this.docs.coverLetter(userId, { jobId, tone: input.tone, baseResumeVersionId: s.resumeVersionId ? String(s.resumeVersionId) : null });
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
  async message(userId: string, id: string, channel: 'email' | 'linkedin_message' | 'linkedin_connection' | 'whatsapp' | 'other', recruiterId?: string | null) {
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
    if (s.status === 'submitted' && s.applicationId) return { application: await this.db.applications.findOne({ _id: s.applicationId, userId }).lean(), session: await this.get(userId, id) };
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
      // The email and the message went out before the application existed.
      if (s.emailApprovalId) await this.db.emails.updateOne({ userId, approvalId: s.emailApprovalId }, { $set: { applicationId: appId } });
      await this.db.outreach.updateMany({ userId, jobId: s.jobId, applicationId: null }, { $set: { applicationId: appId } });
      if (s.qualityChecks?.length) await this.db.applications.updateOne({ _id: appId, userId }, { $set: { qualityChecks: s.qualityChecks } });
    }
    // An email went out with one exact file: the application holds on to that version. Else the version is written down now.
    const mail: any = s.emailApprovalId ? await this.db.emails.findOne({ userId, approvalId: s.emailApprovalId, status: 'sent' }).select('files').lean() : null;
    const sentFile = (mail?.files ?? []).find((f: any) => f.ref === `resume:${s.resumeVersionId}`);
    await this.db.applications.updateOne({ _id: appId, userId }, { $set: { resumeVersionId: s.resumeVersionId, resumeFixedId: sentFile?.fixedId ?? null, ...(s.coverLetterId ? { coverLetterId: s.coverLetterId } : {}), mode: s.method?.letter === 'A' ? 'api' : s.method?.letter === 'C' ? 'assisted' : 'external' } });
    await this.db.appDocs.updateMany({ userId, _id: { $in: [s.coverLetterId, s.answersDocId].filter(Boolean) } }, { $set: { applicationId: appId } });
    const app = await this.apps.setStatus(userId, appId, { status: 'applied', confirmSubmittedByUser: true, reference: input.reference ?? null, method: input.method ?? (via === 'user' ? undefined : 'email'), note: `${via === 'user' ? 'You confirmed you submitted it' : 'Gmail confirmed the email was sent'} (method ${s.method?.letter ?? '?'}${input.reference ? `, reference ${input.reference}` : ''})` }, via === 'user' ? 'user' : 'gmail_api');
    await this.set(id, { applicationId: appId, status: 'submitted', record: { confirmedAt: new Date(), via, reference: input.reference ?? null, confirmedBy: via === 'user' ? 'user' : 'gmail_api' } });
    await this.audit.log({ userId, action: 'apply.recorded', entity: 'application', entityId: appId, meta: { via, method: s.method?.letter } });
    return { application: app, session: await this.get(userId, id) };
  }

  // ---------- the Apply page: one message, one checklist ----------

  private static readonly TYPE = { email: 'email', linkedin: 'linkedin_message' } as const;

  /** The open draft of this job for a channel. One draft per job and channel; sent ones stay as they are. */
  private draftOf(userId: string, jobId: unknown, channel: 'email' | 'linkedin', statuses: string[] = ['draft', 'approved']) {
    return this.db.outreach.findOne({ userId, jobId, channel: channel === 'email' ? 'email' : { $in: ['linkedin_message', 'linkedin_connection'] }, threadKey: null, status: { $in: statuses } }).sort({ updatedAt: -1 }).lean() as Promise<any>;
  }

  /** People saved for this company, or for this job. */
  private async contactsFor(userId: string, job: any) {
    const or = [...(job.company ? [{ companyNorm: normalizeCompany(job.company) }] : []), { jobIds: job._id }];
    const xs: any[] = await this.db.recruiters.find({ userId, deletedAt: null, status: { $ne: 'do_not_contact' }, $or: or }).select('name role email linkedinUrl').limit(20).lean();
    return xs.map((c) => ({ id: String(c._id), name: c.name, role: c.role ?? null, email: c.email ?? null, linkedinUrl: c.linkedinUrl ?? null }));
  }

  private addressFrom(s: any, contacts: Array<{ id: string; email: string | null }>, to: string | null): 'post' | 'contact' | 'typed' {
    const x = to?.toLowerCase();
    return x && s.applyEmail?.email?.toLowerCase() === x ? 'post' : x && contacts.some((c) => c.email === x) ? 'contact' : 'typed';
  }

  /** Files that can go with an application email: approved resumes and letters for this job only. */
  private async attachable(userId: string, s: any) {
    const [resumes, letters]: any[][] = await Promise.all([
      this.db.resumes.find({ userId, kind: 'version', deletedAt: null, status: 'approved' }).select('name isDefault jobId').sort({ isDefault: -1, updatedAt: -1 }).limit(30).lean(),
      this.db.appDocs.find({ userId, jobId: s.jobId, type: 'cover_letter', deletedAt: null, status: 'approved' }).select('title').sort({ updatedAt: -1 }).limit(5).lean(),
    ]);
    const held = resumes.find((r) => String(r._id) === String(s.resumeVersionId)) ?? resumes.find((r) => String(r.jobId) === String(s.jobId));
    const fit = held || resumes.length < 2 ? null : await this.connections.recommend(userId, String(s.jobId)).catch(() => null);
    const best = fit && [fit.best, ...fit.others].find((r) => r?.status === 'approved');
    const own = held ?? resumes.find((r) => String(r._id) === best?.id) ?? resumes[0];
    return { options: [...resumes.map((r) => ({ id: `resume:${r._id}`, name: r.name as string, kind: 'resume' as const })), ...letters.map((d) => ({ id: `document:${d._id}`, name: d.title as string, kind: 'letter' as const }))], suggested: own ? [`resume:${own._id}`] : [] };
  }

  /** Everything the Apply page shows for one job. */
  async composer(userId: string, id: string) {
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const lead = laneOf(job) === 'freelance';
    const [contacts, files, gmail, p, match, app, emailDraft, linkedinDraft, sentEmail, waiting, approval, planned]: any[] = await Promise.all([
      this.contactsFor(userId, job),
      this.attachable(userId, s),
      this.email.status(userId),
      this.profile.get(userId),
      this.matching.get(userId, String(job._id)).catch(() => null),
      s.applicationId ? this.db.applications.findOne({ _id: s.applicationId, userId, deletedAt: null }).select('status appliedAt title').lean() : null,
      this.draftOf(userId, s.jobId, 'email'),
      this.draftOf(userId, s.jobId, 'linkedin'),
      this.db.outreach.find({ userId, jobId: s.jobId, status: { $in: ['sent', 'replied'] } }).sort({ sentAt: -1 }).select('channel sentAt recipient recipientName status').limit(5).lean(),
      s.emailApprovalId ? this.db.emails.findOne({ userId, approvalId: s.emailApprovalId }).select('status sendAt to error').lean() : null,
      s.emailApprovalId ? this.db.approvals.findOne({ _id: s.emailApprovalId, userId }).select('status action expiresAt').lean() : null,
      s.emailApprovalId ? this.db.scheduled.findOne({ userId, approvalId: s.emailApprovalId, status: 'scheduled' }).select('_id').lean() : null,
    ]);
    const url = job.applyUrl ?? job.url ?? null;
    const poster = contacts.find((c: any) => c.linkedinUrl) ?? null;
    const channel: 'email' | 'linkedin' | 'portal' = s.channel ?? (s.applyEmail?.email || contacts.some((c: any) => c.email) ? 'email' : lead || /linkedin\.com/i.test(url ?? '') ? 'linkedin' : 'portal');
    const view = (o: any, ch: 'email' | 'linkedin') => {
      const to = ch === 'email' ? (o?.recipient ?? s.applyEmail?.email ?? contacts.find((c: any) => c.email)?.email ?? '') : null;
      const names = new Set(files.options.map((f: any) => f.id));
      return {
        id: o ? String(o._id) : null, to, recruiterId: o?.recruiterId ? String(o.recruiterId) : ch === 'linkedin' ? (poster?.id ?? null) : (contacts.find((c: any) => c.email && c.email === to)?.id ?? null),
        subject: o?.subject ?? '', body: o?.body ?? '', variant: o?.variant ?? null, templateId: o?.templateId ?? null, status: o?.status ?? null, updatedAt: o?.updatedAt ?? null, issues: o?.issues ?? [],
        attachmentIds: ch !== 'email' ? [] : o?.attachmentIds ? o.attachmentIds.filter((x: string) => names.has(x)) : files.suggested,
      };
    };
    const pref = p?.preferences ?? {};
    const r = match?.result ?? {};
    const project = r.relevantProjects?.[0];
    return {
      id: String(s._id), status: s.status, channel, lead,
      job: { id: String(job._id), title: job.title, company: job.company ?? null, location: job.location ?? null, url, source: job.sourceLabel ?? job.source ?? null, authorName: job.authorName ?? null, status: job.status },
      application: app ? { id: String(app._id), status: app.status, appliedAt: app.appliedAt ?? null } : null,
      channels: {
        email: { from: s.applyEmail?.email ? 'post' : contacts.some((c: any) => c.email) ? 'contact' : null, to: s.applyEmail?.email ?? contacts.find((c: any) => c.email)?.email ?? null },
        linkedin: { url: poster?.linkedinUrl ?? (/linkedin\.com/i.test(url ?? '') ? url : null), name: poster?.name ?? job.authorName ?? null },
        portal: { url, platform: s.method?.platformLabel ?? null },
      },
      contacts, files: files.options,
      drafts: { email: view(emailDraft, 'email'), linkedin: view(linkedinDraft, 'linkedin') },
      gmail: { connected: gmail.connected, account: gmail.account?.email ?? null },
      links: Object.entries({ linkedin: 'LinkedIn', github: 'GitHub', portfolio: 'Portfolio', website: 'Website' }).map(([k, label]) => ({ label, url: p?.links?.[k] })).filter((l) => l.url),
      advice: {
        job: { title: job.title, company: job.company ?? null, source: job.sourceLabel ?? null, city: job.city ?? null, required: job.requirements?.requiredSkills ?? [], onSite: job.workMode === 'onsite' || job.workMode === 'hybrid' },
        matched: r.matchedSkills ?? [], missing: r.missingSkills ?? [],
        project: project ? { name: project.name, skills: project.sharedSkills ?? [] } : null,
        noticePeriodDays: pref.noticePeriodDays ?? null, city: p?.location ? String(p.location).split(',')[0].trim() : null,
      },
      limits: { email: CHANNEL_LIMITS.email, linkedin: CHANNEL_LIMITS.linkedin_message },
      sent: sentEmail.map((x: any) => ({ id: String(x._id), channel: x.channel, at: x.sentAt, to: x.recipientName ?? x.recipient ?? null, answered: x.status === 'replied' })),
      request: waiting && approval ? { approvalId: String(s.emailApprovalId), action: approval.action, status: waiting.status, approval: approval.status === 'pending' && approval.expiresAt < new Date() ? 'expired' : approval.status, sendAt: waiting.sendAt ?? null, to: waiting.to, error: waiting.error ?? null, scheduledId: planned ? String(planned._id) : null } : null,
    };
  }

  /** The checklist for the message as it stands on the page, with the ticks made so far. */
  async composerQuality(userId: string, id: string, b: z.infer<typeof checklistSchema>) {
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const [contacts, files, app]: any[] = await Promise.all([
      this.contactsFor(userId, job),
      this.attachable(userId, s),
      s.applicationId ? this.db.applications.findOne({ _id: s.applicationId, userId, deletedAt: null }).lean() : null,
    ]);
    const ids = b.attachmentIds.filter((x) => files.options.some((o: any) => o.id === x));
    const resumeId = ids.find((x) => x.startsWith('resume:'))?.slice(7) ?? (b.channel === 'email' ? null : (s.resumeVersionId ?? null));
    const letterId = ids.find((x) => x.startsWith('document:'))?.slice(9) ?? null;
    const to = b.channel === 'email' ? b.to?.trim().toLowerCase() || null : (contacts.find((c: any) => c.linkedinUrl)?.name ?? job.authorName ?? 'LinkedIn');
    const virtual = { ...(app ?? {}), _id: app?._id ?? null, jobId: s.jobId, title: app?.title ?? job.title, company: app?.company ?? job.company ?? 'Unknown company', url: job.applyUrl ?? job.url ?? null, resumeVersionId: resumeId, coverLetterId: letterId, qualityChecks: [...(app?.qualityChecks ?? []), ...(s.qualityChecks ?? [])] };
    const message = { to, from: b.channel === 'email' ? this.addressFrom(s, contacts, to) : ('contact' as const), attached: ids.map((x) => files.options.find((o: any) => o.id === x).name), note: b.channel === 'email' ? 'Nothing is attached.' : 'A LinkedIn message carries no file from here. Attach your resume there if it is needed.', files: b.channel === 'email' };
    return this.apps.quality(userId, virtual, { message });
  }

  async tick(userId: string, id: string, b: z.infer<typeof tickSchema>) {
    const item = (await this.composerQuality(userId, id, b)).items.find((x) => x.key === b.key);
    if (!item) throw new BadRequestException('Unknown checklist item');
    if (b.confirmed && item.state !== 'check') throw new BadRequestException(item.state === 'fail' ? `Fix this first: ${item.detail}` : 'This item needs no confirmation.');
    await this.db.applySessions.updateOne({ _id: id, userId }, { $pull: { qualityChecks: { key: b.key } } });
    if (b.confirmed) await this.db.applySessions.updateOne({ _id: id, userId }, { $push: { qualityChecks: { key: b.key, detail: item.detail, at: new Date() } } });
    else await this.db.applications.updateOne({ jobId: (await this.session(userId, id)).jobId, userId }, { $pull: { qualityChecks: { key: b.key } } });
    return this.composerQuality(userId, id, b);
  }

  /** Text for the message, from a template or in a tone. Nothing is stored; the page shows it for editing. */
  async write(userId: string, id: string, b: z.infer<typeof writeSchema>) {
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const ctx = { jobId: String(s.jobId), recruiterId: b.recruiterId ?? undefined, applicationId: s.applicationId ? String(s.applicationId) : undefined };
    if (b.templateKey) {
      const r = await this.templates.fill(userId, b.templateKey, ctx);
      return { subject: r.subject, body: r.body, variant: null, templateId: b.templateKey, generatedBy: 'template', open: r.open, note: null };
    }
    const lead = laneOf(job) === 'freelance';
    const type: MessageTypeKey = lead ? 'lead_dm' : b.channel === 'email' ? 'recruiter_email' : 'job_specific';
    const r = await this.messages.compose(userId, { ...ctx, type, channel: ApplyService.TYPE[b.channel], useAi: b.useAi });
    const variant: MessageVariant = b.tone === 'concise' ? 'concise' : b.tone === 'formal' ? 'formal' : 'recommended';
    const v = r.variants.find((x) => x.variant === variant) ?? r.variants[0]!;
    return { subject: v.subject, body: v.body, variant: v.variant, templateId: null, generatedBy: r.generatedBy, open: [], note: r.aiNote };
  }

  async setChannel(userId: string, id: string, channel: 'email' | 'linkedin' | 'portal') {
    await this.session(userId, id);
    await this.set(id, { channel });
    return { ok: true };
  }

  /** Save the message as this job's draft. An edit ends any request or planned email made from the old text. */
  async saveDraft(userId: string, id: string, b: z.infer<typeof draftSchema>) {
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const channel: MessageChannel = ApplyService.TYPE[b.channel];
    const contacts = await this.contactsFor(userId, job);
    const to = b.channel === 'email' ? b.to?.trim().toLowerCase() || null : null;
    const contact = contacts.find((c) => (to ? c.email === to : c.id === b.recruiterId)) ?? null;
    const files = (await this.attachable(userId, s)).options.map((o) => o.id);
    const ids = b.channel === 'email' ? b.attachmentIds.filter((x) => files.includes(x)) : [];
    const { facts } = await this.messages.facts(userId, { type: 'recruiter_email', channel, jobId: String(s.jobId), recruiterId: contact?.id });
    const subject = b.channel === 'email' ? b.subject?.trim() || null : null;
    const issues = checkMessage({ subject, body: b.body }, facts, channel);
    const fields = { recruiterId: contact?.id ?? null, recipient: to ?? contact?.linkedinUrl ?? null, recipientName: contact?.name ?? (b.channel === 'linkedin' ? (job.authorName ?? null) : null), attachmentIds: ids, templateId: b.templateId ?? null, ...(b.variant ? { variant: b.variant } : {}), issues };
    const cur = await this.draftOf(userId, s.jobId, b.channel);
    let outreachId: string;
    if (cur) {
      outreachId = String(cur._id);
      if (cur.body !== b.body || (cur.subject ?? null) !== subject || (cur.recipient ?? null) !== fields.recipient || JSON.stringify(cur.attachmentIds ?? []) !== JSON.stringify(ids)) {
        await this.email.endSchedule(userId, { outreachId }, 'changed', 'You changed the draft after approving it.');
        await this.email.endPending(userId, outreachId, 'You changed the draft after this request was made.');
      }
      if (cur.body !== b.body || (cur.subject ?? null) !== subject) await this.outreach.update(userId, outreachId, { subject, body: b.body });
      await this.db.outreach.updateOne({ _id: cur._id, userId }, { $set: { ...fields, channel } });
    } else {
      const lead = laneOf(job) === 'freelance';
      const o: any = await this.db.outreach.create({ userId, channel, purpose: 'application', messageType: lead ? 'lead_dm' : b.channel === 'email' ? 'recruiter_email' : 'job_specific', purposeText: `${lead ? 'Reply to the lead' : 'Application for'} ${job.title}${job.company ? ` at ${job.company}` : ''}`, jobId: s.jobId, applicationId: s.applicationId ?? undefined, subject, body: b.body, status: 'draft', generatedBy: b.generatedBy ?? 'user', ...fields });
      outreachId = String(o._id);
    }
    const resume = ids.find((x) => x.startsWith('resume:'));
    const letter = ids.find((x) => x.startsWith('document:'));
    await this.set(id, { channel: b.channel, outreachId, ...(resume ? { resumeVersionId: resume.slice(7) } : {}), ...(letter ? { coverLetterId: letter.slice(9) } : {}) });
    return { id: outreachId, issues, contact };
  }

  /** What stands in the way of sending this as the application. */
  private async ready(userId: string, s: any, issues: any[], counts: boolean) {
    const errs = issues.filter((i) => i.level === 'error');
    if (errs.length) throw new BadRequestException({ message: errs.map((e) => e.message).join(' '), code: 'DRAFT_INVALID', issues });
    if (!counts) return;
    const job = await this.job(userId, String(s.jobId));
    const dup: any = await this.apps.findDuplicate(userId, { jobId: s.applicationId ? null : String(s.jobId), company: job.company ?? '', title: job.title }, s.applicationId ? String(s.applicationId) : undefined);
    if (dup && !s.acknowledgedDuplicate) throw new ConflictException({ message: `You already track “${dup.title}” at ${dup.company} (${dup.status}).`, code: 'DUPLICATE_APPLICATION', existingId: String(dup._id) });
  }

  /** A second message about a job you already applied to, or an answer to a lead, is not a new application. */
  private async counts(userId: string, s: any, job: any, wanted: boolean) {
    if (!wanted || laneOf(job) === 'freelance') return false;
    const app: any = s.applicationId ? await this.db.applications.findOne({ _id: s.applicationId, userId, deletedAt: null }).select('appliedAt').lean() : null;
    return !app?.appliedAt;
  }

  /** Save the email and open the approval for exactly this text, address, attachments and, if chosen, this time. */
  async sendEmail(userId: string, id: string, b: z.infer<typeof emailStep>) {
    const { sendAt, asApplication, ...draft } = b;
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    if (!(await this.email.status(userId)).connected) throw new BadRequestException({ message: 'Connect Gmail in Accounts to send from CareerOS, or copy the text into your own mail app.', code: 'GMAIL_NOT_CONNECTED' });
    if (!sendAt) await this.email.withinLimit(userId);
    const counts = await this.counts(userId, s, job, asApplication);
    const saved = await this.saveDraft(userId, id, { ...draft, channel: 'email' });
    await this.ready(userId, s, saved.issues, counts);
    const o: any = await this.db.outreach.findOne({ _id: saved.id, userId }).lean();
    const pv = await this.email.preview(userId, { to: b.to, subject: o.subject, body: o.body, attachmentIds: o.attachmentIds ?? [], recruiterId: saved.contact?.id, applicationId: s.applicationId ? String(s.applicationId) : undefined, outreachId: saved.id } as any, 'user', { sendAt: sendAt ? new Date(sendAt) : undefined });
    await this.set(id, { emailApprovalId: pv.approval.id, status: 'awaiting_approval', countsAsApplication: counts, method: { ...(s.method ?? {}), letter: 'A', method: 'api', platform: 'email', platformLabel: 'Email', applyEmail: b.to } });
    return { approvalId: pv.approval.id, scheduled: !!sendAt, warnings: saved.issues.filter((i) => i.level === 'warning'), countsAsApplication: counts };
  }

  /** LinkedIn: the user copied the text, sent it there themselves, and says so. */
  async sentByHand(userId: string, id: string, b: z.infer<typeof sentStep>) {
    const { asApplication, ...draft } = b;
    const s = await this.session(userId, id);
    const job = await this.job(userId, String(s.jobId));
    const counts = await this.counts(userId, s, job, asApplication);
    const saved = await this.saveDraft(userId, id, draft);
    await this.ready(userId, s, saved.issues, counts);
    await this.outreach.update(userId, saved.id, { status: 'approved' });
    await this.outreach.markSent(userId, saved.id);
    if (counts) await this.confirm(userId, id, { via: 'user', confirmSubmittedByUser: true, method: b.channel, reference: null });
    return { ok: true, recorded: counts };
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
    if (resume) { resume.tailored = !!resume.tailoring; delete resume.tailoring; delete resume.history; }
    return { id: String(_id), ...rest, job, resume, resumeDiff: diff, coverLetter: cover, answersDoc, outreach, resumeVersions: versions, emailApproval: emailApproval ? { id: String((emailApproval as any)._id), status: (emailApproval as any).status } : null };
  }
}

const attachmentIds = z.array(z.string().regex(/^(resume|document):[a-f0-9]{24}$/)).max(5).default([]);
const channelSchema = z.object({ channel: z.enum(['email', 'linkedin', 'portal']) });
const checklistSchema = z.object({ channel: z.enum(['email', 'linkedin']), to: z.string().max(200).nullable().optional(), attachmentIds });
const tickSchema = checklistSchema.extend({ key: z.string().max(40), confirmed: z.boolean() });
const writeSchema = z.object({ channel: z.enum(['email', 'linkedin']), tone: z.enum(['concise', 'warm', 'formal']).default('concise'), templateKey: z.string().regex(/^[a-z0-9_]{3,40}$/).optional(), recruiterId: z.string().regex(/^[a-f0-9]{24}$/).nullable().optional(), useAi: z.boolean().default(true) });
const draftSchema = z.object({
  channel: z.enum(['email', 'linkedin']),
  to: z.string().trim().max(200).nullable().optional(),
  recruiterId: z.string().regex(/^[a-f0-9]{24}$/).nullable().optional(),
  subject: z.string().trim().max(300).nullable().optional(),
  body: z.string().trim().min(1, 'Write the message first.').max(20000),
  attachmentIds,
  variant: z.enum(['recommended', 'formal', 'concise', 'detailed']).nullable().optional(),
  templateId: z.string().max(40).nullable().optional(),
  generatedBy: z.string().max(60).optional(),
});
const emailStep = draftSchema.omit({ channel: true }).extend({ to: emailSendSchema.shape.to, sendAt: z.string().datetime({ offset: true }).optional(), asApplication: z.boolean().default(true) });
const sentStep = draftSchema.extend({ asApplication: z.boolean().default(true) });
const startSchema = z.object({ jobId: z.string().regex(/^[a-f0-9]{24}$/) });
const resumeStep = z.object({ mode: z.enum(['use', 'tailor']), resumeVersionId: z.string().regex(/^[a-f0-9]{24}$/).optional().nullable(), confirmReplace: z.boolean().optional() });
const docsStep = z.object({ coverLetter: z.boolean().default(false), answers: z.boolean().default(false), questions: z.boolean().default(false), tone: letterToneSchema });
const answersStep = z.object({ answers: z.record(z.string().max(200), z.string().max(5000)) });
const messageStep = z.object({ channel: z.enum(['email', 'linkedin_message', 'linkedin_connection', 'whatsapp', 'other']), recruiterId: z.string().regex(/^[a-f0-9]{24}$/).optional().nullable() });
const confirmStep = z.object({ via: z.enum(['user', 'gmail']), confirmSubmittedByUser: z.boolean().optional(), reference: z.string().trim().max(120).optional().nullable(), method: applicationStatusSchema.shape.method });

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
  @Get(':id/composer')
  composer(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.composer(u.id, id);
  }
  @Put(':id/channel')
  channel(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(channelSchema)) b: z.infer<typeof channelSchema>) {
    return this.svc.setChannel(u.id, id, b.channel);
  }
  @Post(':id/checklist')
  checklist(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(checklistSchema)) b: z.infer<typeof checklistSchema>) {
    return this.svc.composerQuality(u.id, id, b);
  }
  @Post(':id/checklist/tick')
  tick(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(tickSchema)) b: z.infer<typeof tickSchema>) {
    return this.svc.tick(u.id, id, b);
  }
  @Post(':id/write')
  write(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(writeSchema)) b: z.infer<typeof writeSchema>) {
    return this.svc.write(u.id, id, b);
  }
  @Put(':id/draft')
  draft(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(draftSchema)) b: z.infer<typeof draftSchema>) {
    return this.svc.saveDraft(u.id, id, b);
  }
  @Post(':id/email')
  sendEmail(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(emailStep)) b: z.infer<typeof emailStep>) {
    return this.svc.sendEmail(u.id, id, b);
  }
  @Post(':id/sent')
  sent(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(sentStep)) b: z.infer<typeof sentStep>) {
    return this.svc.sentByHand(u.id, id, b);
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
  imports: [MatchingModule, DocumentsModule, ResumeModule, ProfileModule, ApplicationsModule, EmailModule, MessagesModule, TemplatesModule],
  providers: [ApplyService],
  controllers: [ApplyController, JobStatusController],
})
export class ApplyModule {}
