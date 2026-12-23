import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { applicationAnswersPrompt, applicationAnswersSchema, checkGrounding, coverLetterPrompt, type GenerationContext } from '@careeros/ai';
import { renderLetterDocx, renderLetterPdf, renderResumeText } from '@careeros/document-engine';
import { SKILL_TAXONOMY, checkedLetter, generateDocSchema, letterFromFacts, letterToneSchema, letterTone, withoutPerson, type LetterFacts, type LetterTone } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope, fileHeader } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { AiModule, AiService } from '../ai/ai';
import { MatchingModule, MatchingService } from '../matching/matching';
import { ProfileModule, ProfileService } from '../profile/profile';
import { ResumeExports } from '../resume/exports';
import { ResumeModule } from '../resume/resume.module';
import { ResumeService } from '../resume/resume';
import { ResumeTailoring } from '../resume/tailoring';
import { StorageService } from '../storage/storage.service';
import { LibraryController, LibraryService } from './library';

const KNOWN_SKILLS = Object.keys(SKILL_TAXONOMY);

@Injectable()
export class DocumentsService {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly profile: ProfileService,
    private readonly matching: MatchingService,
    private readonly resumes: ResumeService,
    private readonly tailoring: ResumeTailoring,
    private readonly audit: AuditService,
    private readonly exports: ResumeExports,
  ) {}

  private async context(userId: string, jobId: string, tone: string) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    const match: any = await this.matching.get(userId, jobId);
    const block = await this.profile.profileBlock(userId);
    const ctx: GenerationContext = { profileBlock: block.text, jobTitle: job.title, company: job.company ?? 'the company', jobDescription: job.description ?? '', matchedSkills: match.result.matchedSkills, missingSkills: match.result.missingSkills, tone };
    return { job, match, block, ctx };
  }

  /** The address from before the studio. It makes the same new draft, and what a model writes stays a suggestion. */
  async tailorResume(userId: string, input: z.infer<typeof generateDocSchema>) {
    if (!(await this.db.jobs.exists({ _id: input.jobId, userId }))) throw new NotFoundException('Job not found');
    const base: any = input.baseResumeVersionId
      ? await this.db.resumes.findOne({ _id: input.baseResumeVersionId, userId, kind: 'version', deletedAt: null }).select('_id').lean()
      : ((await this.db.resumes.findOne({ userId, kind: 'version', isDefault: true, deletedAt: null }).select('_id').lean()) ?? (await this.resumes.versionFromProfile(userId)));
    if (!base) throw new BadRequestException('No base resume version');
    const { resume, suggestions, generatedBy, notice } = await this.tailoring.start(userId, String(base._id), { jobId: input.jobId });
    return { resumeVersion: resume, groundingIssues: [], generatedBy, suggestions: suggestions.length, notice };
  }

  /** What a letter may say, as records: the chosen resume if there is one, else the confirmed profile. */
  private async letterFacts(userId: string, job: any, match: any, resumeId?: string | null) {
    const [p, items]: any[] = await Promise.all([this.profile.get(userId), this.db.items.find({ userId, type: { $in: ['experience', 'project'] }, deletedAt: null, verification: { $in: ['verified', 'user'] } }).sort({ current: -1, startDate: -1 }).lean()]);
    const shown = resumeId ? (await this.resumes.drafts.build(userId, await this.resumes.drafts.find(userId, resumeId))).document : null;
    const roles = shown ? shown.experience.map((e) => ({ title: e.title, organization: e.organization ?? null, current: !!items.find((x: any) => String(x._id) === e.id)?.current })) : items.filter((x: any) => x.type === 'experience');
    const fits = new Set((match.result.relevantProjects ?? []).map((x: any) => String(x.id)));
    const work = shown ? shown.projects.map((x) => ({ title: x.title, line: x.bullets?.[0] ?? null })) : items.filter((x: any) => fits.has(String(x._id))).map((x: any) => ({ title: x.title, line: x.bullets?.[0] ?? null }));
    const facts: LetterFacts = {
      name: p.fullName, headline: shown?.headline ?? p.headline, years: await this.profile.totalYears(userId, p), role: roles[0] ? { title: roles[0].title, organization: roles[0].organization, current: roles[0].current } : null,
      job: { title: job.title, company: job.company }, skills: match.result.matchedSkills, missing: match.result.missingSkills, work: work.slice(0, 2),
    };
    return { facts, person: p, shown };
  }

  /** The text of a letter. A model may write it; a sentence that the records do not back is taken out before you see it. */
  private async writeLetter(userId: string, jobId: string, tone: LetterTone, resumeId?: string | null) {
    const { job, match, block, ctx } = await this.context(userId, jobId, tone);
    const { facts, person: p, shown } = await this.letterFacts(userId, job, match, resumeId);
    const byRules = (notice: string | null) => ({ job, content: letterFromFacts(facts, tone), generatedBy: 'template', groundingIssues: [] as any[], notice });
    if (!(await this.ai.canRun(userId, true))) return byRules(null);
    // Name, contact details and address do not leave the computer, whatever the privacy settings say.
    const veil = withoutPerson({ fullName: p.fullName, email: p.email, phone: p.phone, location: p.location, address: p.address, links: Object.values(p.links ?? {}).filter((x): x is string => typeof x === 'string') });
    const chosen = shown ? `\n\n## The resume that goes with this letter\n${renderResumeText(shown)}` : '';
    try {
      const r = await this.ai.chat(userId, { task: 'cover_letter', messages: coverLetterPrompt({ ...ctx, profileBlock: veil.hide(`${block.text}${chosen}`) }), containsPersonalData: true, temperature: 0.5, maxTokens: 900 });
      const c = checkedLetter(veil.show(r.text.trim()), { all: block.evidenceText, skills: block.allowedSkills, job: { title: job.title, company: job.company, text: job.description ?? '' } });
      if (c.text.length < 200) return byRules('What the model wrote was not backed by your profile, so this letter is made from fixed sentences.');
      const notice = c.left.length ? `Left out, because your profile does not show it: ${c.left.slice(0, 3).map((x) => `“${x.sentence.slice(0, 160)}”`).join(' ')}` : null;
      return { job, content: c.text, generatedBy: `llm:${r.providerId}`, groundingIssues: [], notice };
    } catch {
      return byRules('The AI model did not answer, so this letter is made from fixed sentences.');
    }
  }

  async coverLetter(userId: string, input: z.infer<typeof generateDocSchema>) {
    const tone = letterTone(input.tone);
    const { job, ...x } = await this.writeLetter(userId, input.jobId, tone, input.baseResumeVersionId);
    return this.saveDoc(userId, { type: 'cover_letter', jobId: job._id, title: `Cover letter — ${job.title} @ ${job.company ?? ''}`, tone, resumeId: input.baseResumeVersionId ?? undefined, ...x });
  }

  /** The same letter again in another tone. The text from before is kept and can be brought back. */
  async rewrite(userId: string, id: string, input: { tone: string; resumeId?: string | null }) {
    const d: any = await this.open(userId, id);
    if (d.type !== 'cover_letter' || !d.jobId) throw new BadRequestException('Only a letter for a job can be written again.');
    const resumeId = input.resumeId === undefined ? (d.resumeId ? String(d.resumeId) : null) : input.resumeId;
    const { job: _job, ...x } = await this.writeLetter(userId, String(d.jobId), letterTone(input.tone), resumeId);
    return this.change(userId, d, { ...x, tone: letterTone(input.tone), resumeId });
  }

  async answers(userId: string, input: z.infer<typeof generateDocSchema>) {
    const { job, block, ctx } = await this.context(userId, input.jobId, input.tone);
    const p: any = await this.profile.get(userId);
    const prefs = `Expected CTC: ${p.preferences?.expectedSalaryMin ? `${p.preferences.salaryCurrency ?? 'INR'} ${p.preferences.expectedSalaryMin}${p.preferences.expectedSalaryMax ? `-${p.preferences.expectedSalaryMax}` : ''}` : 'not set'}; Notice period: ${p.preferences?.noticePeriodDays != null ? `${p.preferences.noticePeriodDays} days` : 'not set'}; Relocation: ${p.preferences?.openToRelocation ? 'open' : 'not stated'}.`;
    let content: Record<string, string>;
    let generatedBy = 'template';
    let issues: any[] = [];
    if (await this.ai.canRun(userId, true)) {
      const veil = withoutPerson({ fullName: p.fullName, email: p.email, phone: p.phone, location: p.location, address: p.address });
      const { data: found, response } = await this.ai.structured(userId, { task: 'application_answers', messages: applicationAnswersPrompt({ ...ctx, profileBlock: veil.hide(ctx.profileBlock) }, prefs), containsPersonalData: true, temperature: 0.4, maxTokens: 2000 }, applicationAnswersSchema);
      const data = veil.show(found);
      content = data;
      generatedBy = `llm:${response.providerId}`;
      issues = checkGrounding(Object.values(data).join('\n'), `${block.evidenceText}\n${prefs}\n${job.description}`, { allowedSkills: block.allowedSkills, knownSkills: KNOWN_SKILLS.filter((s) => !(job.description ?? '').toLowerCase().includes(s.toLowerCase())) });
    } else {
      const years = await this.profile.totalYears(userId, p);
      content = {
        introduction: `${[p.fullName, p.headline].filter(Boolean).join(' — ')} with ${years} years of experience${p.location ? `, based in ${p.location}` : ''}.`,
        whyInterested: `[Write 2-3 sentences on why ${job.company ?? 'this company'} and this ${job.title} role interest you.]`,
        whySuitable: `My verified skills matching this role: ${ctx.matchedSkills.join(', ') || '(none detected)'}.`,
        relevantProjects: '(See the relevant projects listed in the match explanation.)',
        salaryResponse: p.preferences?.expectedSalaryMin ? `My expected CTC is ${p.preferences.salaryCurrency ?? 'INR'} ${p.preferences.expectedSalaryMin}${p.preferences.expectedSalaryMax ? ` to ${p.preferences.expectedSalaryMax}` : ''}, negotiable based on the role.` : '[Set your expected salary in Career Profile → Preferences.]',
        noticePeriodResponse: p.preferences?.noticePeriodDays != null ? `My notice period is ${p.preferences.noticePeriodDays} days.` : '[Set your notice period in Career Profile → Preferences.]',
        experienceAnswer: `I have ${years} years of professional experience.`,
        technicalAnswer: '[Configure an AI provider to draft this, or write it yourself.]',
      };
    }
    return this.saveDoc(userId, { type: 'application_answers', jobId: job._id, title: `Application answers — ${job.title} @ ${job.company ?? ''}`, content, groundingIssues: issues, generatedBy });
  }

  private async saveDoc(userId: string, d: Record<string, unknown>) {
    const prev: any = await this.db.appDocs.findOne({ userId, jobId: d.jobId, type: d.type, deletedAt: null }).sort({ version: -1 }).lean();
    const doc = await this.db.appDocs.create({ userId, ...d, version: (prev?.version ?? 0) + 1, status: 'draft' });
    await this.audit.log({ userId, action: `document.${d.type}`, entity: 'application_document', entityId: String(doc._id), meta: { generatedBy: d.generatedBy } });
    return doc.toObject();
  }

  list(userId: string, q: { jobId?: string; applicationId?: string; type?: string }) {
    const f: Record<string, unknown> = { userId, deletedAt: null };
    if (q.jobId) f.jobId = q.jobId;
    if (q.applicationId) f.applicationId = q.applicationId;
    if (q.type) f.type = q.type;
    return this.db.appDocs.find(f).sort({ updatedAt: -1 }).limit(100).lean();
  }

  async get(userId: string, id: string) {
    const d: any = await this.db.appDocs.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!d) throw new NotFoundException('Document not found');
    const sent = await this.sentWith(userId, d);
    return { ...d, sent: sent ? { applicationId: String(sent._id), title: sent.title, company: sent.company ?? null, at: sent.appliedAt } : null };
  }

  /** A document that went out with an application stays as it was sent. */
  private async sentWith(userId: string, d: any): Promise<any> {
    return this.db.applications.findOne({ userId, deletedAt: null, appliedAt: { $ne: null }, $or: [{ coverLetterId: d._id }, ...(d.applicationId ? [{ _id: d.applicationId, coverLetterId: null }] : [])] }).select('title company appliedAt').lean();
  }
  private async open(userId: string, id: string): Promise<any> {
    const d: any = await this.db.appDocs.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!d) throw new NotFoundException('Document not found');
    if (await this.sentWith(userId, d)) throw new ConflictException({ message: 'This was sent with an application, so it stays as it is. Make a copy to change it.', code: 'SENT' });
    return d;
  }
  private change(userId: string, d: any, set: Record<string, unknown>) {
    return this.db.appDocs.findOneAndUpdate({ _id: d._id, userId }, { $set: { ...set, status: 'draft' }, $inc: { version: 1 }, $push: { previousVersions: { $each: [{ content: d.content, tone: d.tone, at: new Date() }], $slice: -20 } } }, { new: true }).lean();
  }

  async update(userId: string, id: string, content: unknown, applicationId?: string | null) {
    const d = await this.open(userId, id);
    if (applicationId && !(await this.db.applications.exists({ _id: applicationId, userId, deletedAt: null }))) throw new NotFoundException('Application not found');
    const link = applicationId !== undefined ? { applicationId } : {};
    // Only filed elsewhere: the text stays as approved.
    if (JSON.stringify(content) === JSON.stringify(d.content) && applicationId !== undefined) return this.db.appDocs.findOneAndUpdate({ _id: id, userId }, { $set: link }, { new: true }).lean();
    return this.change(userId, d, { content, notice: null, ...link });
  }

  /** A new draft with the same text, for example to change a letter that was sent. */
  async copy(userId: string, id: string) {
    const d: any = await this.get(userId, id);
    return this.saveDoc(userId, { type: d.type, jobId: d.jobId, title: d.title, content: d.content, tone: d.tone, resumeId: d.resumeId, generatedBy: d.generatedBy, groundingIssues: d.groundingIssues });
  }

  async approve(userId: string, id: string) {
    const d = await this.db.appDocs.findOneAndUpdate({ _id: id, userId }, { status: 'approved' }, { new: true }).lean();
    if (!d) throw new NotFoundException('Document not found');
    await this.audit.log({ userId, action: 'document.approve', entity: 'application_document', entityId: id });
    return d;
  }

  async export(userId: string, id: string, format: 'pdf' | 'docx', usedFor?: 'email') {
    const d: any = await this.get(userId, id);
    if (d.type !== 'cover_letter') throw new BadRequestException('Only cover letters can be exported as files');
    const p: any = await this.profile.get(userId);
    const letter = { name: p.fullName ?? '', contact: [p.email, p.phone, p.location].filter(Boolean), contacts: [...(p.email ? [{ kind: 'email' as const, text: p.email, url: `mailto:${p.email}` }] : []), ...(p.phone ? [{ kind: 'phone' as const, text: p.phone, url: `tel:${p.phone.replace(/[^\d+]/g, '')}` }] : []), ...(p.location ? [{ kind: 'location' as const, text: p.location }] : [])], date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: await this.db.timeZone(userId) }), body: String(d.content) };
    const buf = format === 'pdf' ? await renderLetterPdf(letter) : await renderLetterDocx(letter);
    const name = `Cover_Letter_${(d.title ?? 'job').replace(/[^\w]+/g, '_').slice(0, 60)}.${format}`;
    if (!usedFor) await this.exports.note(userId, { documentId: d._id, number: d.version, format, fileName: name, buf });
    return { buf, name, mime: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }

  async remove(userId: string, id: string) {
    await this.db.appDocs.updateOne({ _id: id, userId }, { deletedAt: new Date() });
    return { ok: true };
  }
}

const listQuery = z.object({ jobId: z.string().max(40).optional(), applicationId: z.string().max(40).optional(), type: z.string().max(40).optional() });
const updateSchema = z.object({ content: z.union([z.string().max(20000), z.record(z.string(), z.string().max(5000))]), applicationId: z.string().max(40).nullable().optional() });
const rewriteSchema = z.object({ tone: letterToneSchema, resumeId: z.string().regex(/^[a-f0-9]{24}$/).nullable().optional() });

@ApiTags('application-documents')
@Controller('application-documents')
export class DocumentsController {
  constructor(private readonly svc: DocumentsService) {}
  @TokenScope('prepare')
  @AgentTask('resume', 'Tailor a resume')
  @Post('tailored-resume')
  tailor(@CurrentUser() u: AuthUser, @Body(new ZodPipe(generateDocSchema)) b: z.infer<typeof generateDocSchema>) {
    return this.svc.tailorResume(u.id, b);
  }
  @TokenScope('prepare')
  @AgentTask('application', 'Write a cover letter')
  @Post('cover-letter')
  cover(@CurrentUser() u: AuthUser, @Body(new ZodPipe(generateDocSchema)) b: z.infer<typeof generateDocSchema>) {
    return this.svc.coverLetter(u.id, b);
  }
  @TokenScope('prepare')
  @AgentTask('application', 'Prepare application answers')
  @Post('answers')
  answers(@CurrentUser() u: AuthUser, @Body(new ZodPipe(generateDocSchema)) b: z.infer<typeof generateDocSchema>) {
    return this.svc.answers(u.id, b);
  }
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Put(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(updateSchema)) b: z.infer<typeof updateSchema>) {
    return this.svc.update(u.id, id, b.content, b.applicationId);
  }
  @AgentTask('application', 'Write a cover letter')
  @Post(':id/rewrite')
  rewrite(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(rewriteSchema)) b: z.infer<typeof rewriteSchema>) {
    return this.svc.rewrite(u.id, id, b);
  }
  @Post(':id/copy')
  copy(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.copy(u.id, id);
  }
  @Post(':id/approve')
  approve(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.approve(u.id, id);
  }
  @Get(':id/export')
  async export(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query('format') format: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.export(u.id, id, format === 'docx' ? 'docx' : 'pdf');
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': fileHeader(f.name) });
    return new StreamableFile(f.buf);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

@Module({ imports: [AiModule, ProfileModule, MatchingModule, ResumeModule], providers: [DocumentsService, LibraryService, StorageService], controllers: [DocumentsController, LibraryController], exports: [DocumentsService] })
export class DocumentsModule {}
