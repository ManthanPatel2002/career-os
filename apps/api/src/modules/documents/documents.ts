import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { applicationAnswersPrompt, applicationAnswersSchema, checkGrounding, coverLetterPrompt, tailoredResumePrompt, tailoredResumeSchema, type GenerationContext } from '@careeros/ai';
import { renderLetterDocx, renderLetterPdf } from '@careeros/document-engine';
import { SKILL_TAXONOMY, generateDocSchema, skillKey, type ResumeVersionInput } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope, fileHeader } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { AiModule, AiService } from '../ai/ai';
import { MatchingModule, MatchingService } from '../matching/matching';
import { ProfileModule, ProfileService } from '../profile/profile';
import { ResumeModule } from '../resume/resume.module';
import { ResumeService } from '../resume/resume';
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
    private readonly audit: AuditService,
  ) {}

  private async context(userId: string, jobId: string, tone: string) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    const match: any = await this.matching.get(userId, jobId);
    const block = await this.profile.profileBlock(userId);
    const ctx: GenerationContext = { profileBlock: block.text, jobTitle: job.title, company: job.company ?? 'the company', jobDescription: job.description ?? '', matchedSkills: match.result.matchedSkills, missingSkills: match.result.missingSkills, tone };
    return { job, match, block, ctx };
  }

  /** Tailored resume = a new resume version that only references verified items. */
  async tailorResume(userId: string, input: z.infer<typeof generateDocSchema>) {
    const { job, match, block, ctx } = await this.context(userId, input.jobId, input.tone);
    const base: any = input.baseResumeVersionId
      ? await this.db.resumes.findOne({ _id: input.baseResumeVersionId, userId, kind: 'version', deletedAt: null }).lean()
      : ((await this.db.resumes.findOne({ userId, kind: 'version', isDefault: true, deletedAt: null }).lean()) ?? (await this.resumes.versionFromProfile(userId)));
    if (!base) throw new BadRequestException('No base resume version');
    const content: ResumeVersionInput = JSON.parse(JSON.stringify(base.content));
    const items: any[] = await this.db.items.find({ userId, deletedAt: null, verification: { $in: ['verified', 'user'] } }).lean();
    const byId = new Map(items.map((i) => [String(i._id), i]));
    const jobSkills = new Set([...match.result.matchedSkills, ...match.result.matchedPreferredSkills].map(skillKey));

    // Deterministic tailoring: matched skills first, most relevant projects first, bullets that mention job skills first.
    content.skills = [...content.skills].sort((a, b) => Number(jobSkills.has(skillKey(b))) - Number(jobSkills.has(skillKey(a))));
    const relevant = (match.result.relevantProjects ?? []).map((p: any) => p.id);
    content.projectIds = [...content.projectIds].sort((a, b) => (relevant.indexOf(a) === -1 ? 99 : relevant.indexOf(a)) - (relevant.indexOf(b) === -1 ? 99 : relevant.indexOf(b)));
    const scoreBullet = (b: string) => [...jobSkills].filter((s) => b.toLowerCase().includes(s)).length;
    content.bulletOverrides = {};
    for (const id of [...content.experienceIds, ...content.projectIds]) {
      const it = byId.get(id);
      if (it?.bullets?.length) content.bulletOverrides[id] = [...it.bullets].sort((a: string, b: string) => scoreBullet(b) - scoreBullet(a));
    }
    let generatedBy = 'deterministic';
    let issues: any[] = [];
    if (await this.ai.canRun(userId, true)) {
      try {
        const { data, response } = await this.ai.structured(userId, { task: 'resume_tailoring', messages: tailoredResumePrompt(ctx), containsPersonalData: true, temperature: 0.3, maxTokens: 2500 }, tailoredResumeSchema);
        const allowed = new Set(block.allowedSkills.map(skillKey));
        content.headline = data.headline || content.headline;
        content.summary = data.summary || content.summary;
        const aiSkills = data.skills.filter((s) => allowed.has(skillKey(s)));
        if (aiSkills.length) content.skills = [...new Set([...aiSkills, ...content.skills])];
        for (const [k, v] of Object.entries({ ...data.experienceBullets, ...data.projectBullets })) {
          const id = k.replace(/^(exp|proj):/, '');
          if (byId.has(id) && Array.isArray(v) && v.length) content.bulletOverrides[id] = v.slice(0, 8);
        }
        generatedBy = `llm:${response.providerId}`;
        const generatedText = [content.headline, content.summary, ...Object.values(content.bulletOverrides).flat()].join('\n');
        issues = checkGrounding(generatedText, block.evidenceText, { allowedSkills: block.allowedSkills, knownSkills: KNOWN_SKILLS });
      } catch (e) {
        issues = [{ kind: 'info', value: 'ai', message: `AI rewrite failed, deterministic tailoring used: ${(e as Error).message.slice(0, 150)}` }];
      }
    }
    content.name = `${job.title} @ ${job.company ?? 'Company'}`.slice(0, 150);
    content.jobId = String(job._id);
    const version = await this.resumes.createVersion(userId, content, { generatedBy, groundingIssues: issues, parentId: base._id, jobId: job._id, facts: base.facts });
    await this.audit.log({ userId, action: 'document.tailored_resume', entity: 'resume', entityId: String(version._id), meta: { jobId: input.jobId, generatedBy, issues: issues.length } });
    return { resumeVersion: version, groundingIssues: issues, generatedBy };
  }

  async coverLetter(userId: string, input: z.infer<typeof generateDocSchema>) {
    const { job, match, block, ctx } = await this.context(userId, input.jobId, input.tone);
    let text: string;
    let generatedBy = 'template';
    let issues: any[] = [];
    if (await this.ai.canRun(userId, true)) {
      const r = await this.ai.chat(userId, { task: 'cover_letter', messages: coverLetterPrompt(ctx), containsPersonalData: true, temperature: 0.5, maxTokens: 900 });
      text = r.text.trim();
      generatedBy = `llm:${r.providerId}`;
      issues = checkGrounding(text, `${block.evidenceText}\n${job.description}`, { allowedSkills: block.allowedSkills, knownSkills: KNOWN_SKILLS.filter((s) => !(job.description ?? '').toLowerCase().includes(s.toLowerCase())) });
    } else {
      text = await this.templateLetter(userId, job, match);
    }
    return this.saveDoc(userId, { type: 'cover_letter', jobId: job._id, title: `Cover letter — ${job.title} @ ${job.company ?? ''}`, content: text, groundingIssues: issues, generatedBy });
  }

  /** Fact-only template used when no AI is configured. Every sentence comes from verified data. */
  private async templateLetter(userId: string, job: any, match: any) {
    const p: any = await this.profile.get(userId);
    const years = await this.profile.totalYears(userId, p);
    const exps: any[] = await this.db.items.find({ userId, type: 'experience', deletedAt: null, verification: { $in: ['verified', 'user'] } }).sort({ startDate: -1 }).limit(1).lean();
    const projIds = (match.result.relevantProjects ?? []).slice(0, 2).map((x: any) => x.id);
    const projs: any[] = await this.db.items.find({ _id: { $in: projIds }, userId }).lean();
    const skills = match.result.matchedSkills.slice(0, 6);
    const paras = [
      `Dear Hiring Team${job.company ? ` at ${job.company}` : ''},`,
      `I am writing to apply for the ${job.title} position. ${p.headline ? `I am a ${p.headline} with` : 'I have'} ${years} years of professional experience${exps[0] ? `, ${exps[0].current ? 'currently' : 'most recently'} as ${exps[0].title}${exps[0].organization ? ` at ${exps[0].organization}` : ''}` : ''}.`,
      skills.length ? `My experience covers ${skills.join(', ')}, which are listed in your requirements.` : '',
      projs.length ? `Relevant work includes ${projs.map((x) => `${x.title}${x.bullets?.[0] ? ` (${x.bullets[0].replace(/\.$/, '')})` : ''}`).join('; and ')}.` : '',
      match.result.missingSkills.length ? `I have not yet worked professionally with ${match.result.missingSkills.slice(0, 3).join(', ')}, and I am keen to learn ${match.result.missingSkills.length > 1 ? 'them' : 'it'} quickly.` : '',
      `Thank you for your time. I would welcome the opportunity to discuss how I can contribute to your team.`,
      `Sincerely,\n${p.fullName ?? ''}`,
    ];
    return paras.filter(Boolean).join('\n\n');
  }

  async answers(userId: string, input: z.infer<typeof generateDocSchema>) {
    const { job, block, ctx } = await this.context(userId, input.jobId, input.tone);
    const p: any = await this.profile.get(userId);
    const prefs = `Expected CTC: ${p.preferences?.expectedSalaryMin ? `${p.preferences.salaryCurrency ?? 'INR'} ${p.preferences.expectedSalaryMin}${p.preferences.expectedSalaryMax ? `-${p.preferences.expectedSalaryMax}` : ''}` : 'not set'}; Notice period: ${p.preferences?.noticePeriodDays != null ? `${p.preferences.noticePeriodDays} days` : 'not set'}; Relocation: ${p.preferences?.openToRelocation ? 'open' : 'not stated'}.`;
    let content: Record<string, string>;
    let generatedBy = 'template';
    let issues: any[] = [];
    if (await this.ai.canRun(userId, true)) {
      const { data, response } = await this.ai.structured(userId, { task: 'application_answers', messages: applicationAnswersPrompt(ctx, prefs), containsPersonalData: true, temperature: 0.4, maxTokens: 2000 }, applicationAnswersSchema);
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
    const d = await this.db.appDocs.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!d) throw new NotFoundException('Document not found');
    return d;
  }

  async update(userId: string, id: string, content: unknown, applicationId?: string | null) {
    const d: any = await this.get(userId, id);
    const set: Record<string, unknown> = { content, status: 'draft' };
    if (applicationId !== undefined) set.applicationId = applicationId;
    return this.db.appDocs.findOneAndUpdate({ _id: id, userId }, { $set: set, $inc: { version: 1 }, $push: { previousVersions: { $each: [{ content: d.content, at: new Date() }], $slice: -20 } } }, { new: true }).lean();
  }

  async approve(userId: string, id: string) {
    const d = await this.db.appDocs.findOneAndUpdate({ _id: id, userId }, { status: 'approved' }, { new: true }).lean();
    if (!d) throw new NotFoundException('Document not found');
    await this.audit.log({ userId, action: 'document.approve', entity: 'application_document', entityId: id });
    return d;
  }

  async export(userId: string, id: string, format: 'pdf' | 'docx') {
    const d: any = await this.get(userId, id);
    if (d.type !== 'cover_letter') throw new BadRequestException('Only cover letters can be exported as files');
    const p: any = await this.profile.get(userId);
    const letter = { name: p.fullName ?? '', contact: [p.email, p.phone, p.location].filter(Boolean), contacts: [...(p.email ? [{ kind: 'email' as const, text: p.email, url: `mailto:${p.email}` }] : []), ...(p.phone ? [{ kind: 'phone' as const, text: p.phone, url: `tel:${p.phone.replace(/[^\d+]/g, '')}` }] : []), ...(p.location ? [{ kind: 'location' as const, text: p.location }] : [])], date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: await this.db.timeZone(userId) }), body: String(d.content) };
    const buf = format === 'pdf' ? await renderLetterPdf(letter) : await renderLetterDocx(letter);
    return { buf, name: `Cover_Letter_${(d.title ?? 'job').replace(/[^\w]+/g, '_').slice(0, 60)}.${format}`, mime: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }

  async remove(userId: string, id: string) {
    await this.db.appDocs.updateOne({ _id: id, userId }, { deletedAt: new Date() });
    return { ok: true };
  }
}

const listQuery = z.object({ jobId: z.string().max(40).optional(), applicationId: z.string().max(40).optional(), type: z.string().max(40).optional() });
const updateSchema = z.object({ content: z.union([z.string().max(20000), z.record(z.string(), z.string().max(5000))]), applicationId: z.string().max(40).nullable().optional() });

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
