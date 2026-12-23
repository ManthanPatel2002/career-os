/**
 * The check of a resume. The agent "Resume check" does it, apart from the agent that writes, so that nobody judges their own work.
 * It is done by rules: the files are really made, read back and compared. No model decides whether a file is right.
 */
import { BadRequestException, Body, Controller, Delete, Get, Injectable, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { checkForeignFile, checkOwnFiles, checkUpload, extractText, parseResumeText, readBack, sniffDocument, type Look } from '@careeros/document-engine';
import { detectInjection, resumeClarityPrompt, resumeClaritySchema } from '@careeros/ai';
import { checkContent, checkFit, checkItem, findingKey, shorten, withoutPerson, type CheckPlace, checkScores, extractRequirements, fitParsed, formatRange, skillRows, taskRows, withIgnored, withOwnSkills, type CheckItem, type FitJob, type ParsedResume, type ResumeContent, type ResumeDocument, type ResumeFacts, type SkillRow, type TaskRow } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask, agentStep } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, oid } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { config } from '../../config';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { TRUSTED } from '../profile/profile';
import { StorageService } from '../storage/storage.service';
import { AiService } from '../ai/ai';
import { ResumeDrafts, contentHash } from './drafts';
import { ResumeFiles } from './files';
import { ResumeService } from './resume';
import { Spelling, linesOf } from './spelling';

const KEEP = 20;
export const jobAskSchema = z.object({
  /** A stored job. `null`: without a job, even if the resume was made for one. */
  jobId: z.string().regex(/^[a-f0-9]{24}$/).nullish(),
  /** A pasted description. It is read here and only what it asks for is kept. */
  job: z.object({ title: z.string().trim().min(2).max(200), company: z.string().trim().max(160).nullish(), description: z.string().trim().min(20, 'Paste the full description').max(60_000) }).nullish(),
});
/** `clarity`: also ask the connected model which lines are hard to understand. It costs a request, so it is asked for. */
const checkAskSchema = jobAskSchema.extend({ clarity: z.boolean().optional() });
export type JobAsk = z.infer<typeof jobAskSchema>;
const ignoreSchema = z.object({ ignored: z.boolean(), reason: z.string().trim().max(300).optional() }).refine((b) => !b.ignored || (b.reason?.length ?? 0) >= 3, { message: 'Say in a few words why you leave it.', path: ['reason'] });

/** What a resume, its text and its look are checked as. The same key means: nothing changed since. */
export const checkedAs = (document: ResumeDocument, look: Look) => contentHash({ document, look });

@Injectable()
export class ResumeChecks {
  constructor(
    private readonly db: DbService,
    private readonly drafts: ResumeDrafts,
    private readonly files: ResumeFiles,
    private readonly resumes: ResumeService,
    private readonly storage: StorageService,
    private readonly spelling: Spelling,
    private readonly ai: AiService,
    private readonly audit: AuditService,
  ) {}

  /** The job behind the question: a stored one, a pasted text, or the one the resume was made for. */
  async job(userId: string, ask: JobAsk, own?: { jobId?: unknown; tailoring?: any }): Promise<(FitJob & { id: string | null }) | null> {
    // A line that talks to a program instead of describing the work is no task.
    const clean = (r: FitJob['requirements']) => ({ ...r, responsibilities: (r?.responsibilities ?? []).filter((t) => !detectInjection(t).length) });
    const mine = async (r: FitJob['requirements'], text: string) => { const s = await this.skills(userId); return withOwnSkills(clean(r), text, [...s.skills, ...s.unconfirmed]); };
    if (ask.job) return { id: null, title: ask.job.title, company: ask.job.company ?? null, requirements: await mine(extractRequirements(ask.job.title, ask.job.description, ask.job.company), ask.job.description) };
    const id = ask.jobId === undefined ? own?.jobId : ask.jobId;
    // Made for a pasted description: what it asks for was kept with the resume.
    if (!id && ask.jobId === undefined && own?.tailoring?.job) return { ...own.tailoring.job, id: null };
    if (!id) return null;
    const j: any = await this.db.jobs.findOne({ _id: id, userId }).select('title company description requirements').lean();
    if (!j) {
      if (ask.jobId) throw new BadRequestException('Job not found');
      return null;
    }
    return { id: String(j._id), title: j.title, company: j.company ?? null, requirements: await mine(j.requirements ?? extractRequirements(j.title, j.description ?? '', j.company), j.description ?? '') };
  }
  async skills(userId: string) {
    const items: any[] = await this.db.items.find({ userId, type: 'skill', deletedAt: null }).select('title verification').lean();
    return { skills: items.filter((s) => TRUSTED.includes(s.verification)).map((s) => s.title as string), unconfirmed: items.filter((s) => !TRUSTED.includes(s.verification)).map((s) => s.title as string) };
  }
  private async fit(userId: string, document: ResumeDocument, facts: ResumeFacts | null, job: FitJob | null) {
    if (!job) return { items: [] as CheckItem[], rows: [] as SkillRow[], tasks: [] as TaskRow[] };
    const mine = await this.skills(userId);
    return { items: checkFit({ document, facts, job, ...mine }), rows: skillRows({ document, job, ...mine }), tasks: taskRows(document, job.requirements.responsibilities ?? []) };
  }

  /** A resume made here, or an uploaded file. */
  async run(userId: string, id: string, ask: JobAsk & { clarity?: boolean }) {
    const r: any = await this.db.resumes.findOne({ _id: id, userId, deletedAt: null }).select('+storagePath').lean();
    if (!r) throw new NotFoundException('Resume not found');
    if (r.kind === 'upload') {
      if (!r.storagePath || !['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(r.mime)) throw new BadRequestException('Only PDF and Word files can be checked.');
      return this.file(userId, await this.storage.read(r.storagePath), r.fileName, ask, id);
    }
    return oneAtATime(`check:${userId}:${id}`, async () => {
      const job = await this.job(userId, ask, r);
      const look = this.drafts.look(r);
      const { items, document } = await agentStep('resume_check', 'check.content', () => this.resumes.review(userId, r));
      const photo = r.facts?.person?.photo;
      const files = await agentStep('resume_check', 'check.files', async () => {
        const pdf = await this.files.make(userId, document, look, 'pdf', photo);
        const docx = await this.files.make(userId, document, look, 'docx', photo);
        return checkOwnFiles(document, look, [{ read: await readBack(pdf.buf, 'pdf'), missing: pdf.missing }, { read: await readBack(docx.buf, 'docx') }], { academic: r.content?.type === 'academic' });
      });
      const names = JSON.stringify([document.name, document.headline, document.contact, document.skills, ...[document.experience, document.projects, document.education, document.certifications, ...(document.extras ?? []).map((x) => x.items)].flat().map((e: any) => [e.title, e.organization, e.location, e.details])]);
      const spelling = await agentStep('resume_check', 'check.spelling', () => this.spelling.check(linesOf(document), names, r.content?.language));
      const fit = await agentStep('resume_check', 'check.fit', () => this.fit(userId, document, r.facts ?? null, job));
      const fixed = r.status === 'approved' ? await this.drafts.latest(userId, id) : null;
      return this.keep(userId, { resumeId: r._id, kind: 'resume', name: r.name, hash: checkedAs(document, look), number: fixed?.number }, job, [...files, ...items, spelling, ...(ask.clarity ? [await this.clarity(userId, document, r.facts?.person)] : []), ...fit.items], fit);
    });
  }

  /** What a first reader finds hard to understand: an opinion of a model, so it has no weight in the result. */
  private async clarity(userId: string, d: ResumeDocument, person: any): Promise<CheckItem> {
    const label = 'Easy to understand (opinion of the AI model)';
    if (!(await this.ai.canRun(userId, true))) return { ...checkItem('content', 'clarity', label, 0, 'info', []), state: 'info', findings: [{ key: 'clarity:none', text: 'No AI model may read your resume, so nobody was asked. You can connect one in the settings.' }] };
    const veil = withoutPerson({ ...person, links: Object.values(person?.links ?? {}) as string[] });
    const lines = [...(d.summary ? [{ text: d.summary, place: { step: 3, section: 'summary' } as CheckPlace }] : []), ...[...d.experience.map((e) => ({ e, step: 4 })), ...d.projects.map((e) => ({ e, step: 6 }))].flatMap(({ e, step }) => e.bullets.map((text, line) => ({ text, place: { step, entry: e.id, line, quote: text } as CheckPlace })))].slice(0, 60);
    try {
      const { data } = await agentStep('resume_check', 'check.clarity', () => this.ai.structured(userId, { task: 'resume_clarity', messages: resumeClarityPrompt(lines.map((l, i) => ({ key: `p${i + 1}`, text: veil.hide(l.text) }))), containsPersonalData: true, temperature: 0.2, maxTokens: 900, deadlineMs: 90_000 }, resumeClaritySchema));
      const found = veil.show(data).comments.flatMap((c) => { const l = lines[Number(c.key.replace(/^p/, '')) - 1]; return l ? [{ key: findingKey('clarity', l.text.slice(0, 40)), text: `“${shorten(l.text)}”`, fix: c.comment, place: l.place }] : []; });
      return checkItem('content', 'clarity', label, 0, 'info', [...new Map(found.map((f) => [f.key, f])).values()]);
    } catch {
      return { ...checkItem('content', 'clarity', label, 0, 'info', []), state: 'info', findings: [{ key: 'clarity:failed', text: 'The AI model did not answer, so this point is open.' }] };
    }
  }

  /** A file made elsewhere. The file itself is not stored by the check. */
  async file(userId: string, buf: Buffer, fileName: string, ask: JobAsk, uploadId?: string) {
    if (buf.length > config().MAX_UPLOAD_MB * 1024 * 1024) throw new BadRequestException(`File exceeds ${config().MAX_UPLOAD_MB} MB`);
    const kind = sniffDocument(buf);
    if (!kind) throw new BadRequestException('Only PDF and Word files can be checked.');
    const name = fileName.replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const job = await this.job(userId, ask);
    const read = await agentStep('resume_check', 'check.files', async () => {
      await checkUpload(buf, kind);
      return readBack(buf, kind);
    }).catch((e) => { throw new BadRequestException(`Could not read the document: ${(e as Error).message}`); });
    // Text that is only a picture is a result of the check, not an error.
    const text = await extractText(buf, kind).then((x) => x.text, () => '');
    const parsed = fitParsed(parseResumeText(text));
    const { document, facts } = asResume(parsed);
    const some = text.replace(/\s/g, '').length >= 50;
    const items = checkForeignFile(read, parsed);
    const fit = some ? await this.fit(userId, document, facts, job) : { items: [], rows: [], tasks: [] };
    if (some) {
      const own = checkContent({ document, content: { name, skills: [], experienceIds: [], projectIds: [], educationIds: [], language: parsedLanguage(text) } as ResumeContent, facts }).filter((i) => !['confirmed', 'claims'].includes(i.key));
      const spelling = await agentStep('resume_check', 'check.spelling', () => this.spelling.check(linesOf(document), JSON.stringify([parsed.fullName, parsed.location, parsed.skills, ...[...parsed.experiences, ...parsed.projects, ...parsed.education].map((e: any) => [e.title, e.organization, e.location])]), parsedLanguage(text)));
      items.push(...own, spelling);
    }
    // A file from elsewhere has no form behind it, so there is no place to open and nothing to repair here.
    const plain = [...items, ...fit.items].map((i) => ({ ...i, findings: i.findings.map(({ place: _p, apply: _a, ...f }) => f) }));
    return this.keep(userId, { uploadId: uploadId ?? undefined, kind: 'file', name, hash: contentHash(buf.toString('base64')) }, job, plain, fit);
  }

  private async keep(userId: string, about: { resumeId?: unknown; uploadId?: unknown; kind: 'resume' | 'file'; name: string; hash: string; number?: number }, job: (FitJob & { id: string | null }) | null, found: CheckItem[], fit: { rows: SkillRow[]; tasks: TaskRow[] }) {
    const same = about.resumeId ? { userId, resumeId: about.resumeId } : { userId, kind: 'file', hash: about.hash };
    const last: any = await this.db.resumeChecks.findOne(same).sort({ at: -1 }).lean();
    const there = new Set(found.flatMap((i) => i.findings.map((f) => f.key)));
    const ignored = (last?.ignored ?? []).filter((i: any) => there.has(i.key));
    const items = withIgnored(found, ignored);
    const { parts, total } = checkScores(items);
    const doc = await this.db.resumeChecks.create({ ...about, userId, jobId: job?.id ?? undefined, job: job ? { title: job.title, company: job.company ?? null } : null, items, skills: fit.rows, tasks: fit.tasks, parts, total, ignored, before: last ? { total: last.total, at: last.at } : undefined, at: new Date() });
    const old: any[] = await this.db.resumeChecks.find(same).sort({ at: -1 }).skip(KEEP).select('_id').lean();
    if (old.length) await this.db.resumeChecks.deleteMany({ userId, _id: { $in: old.map((o) => o._id) } });
    return this.show(doc.toObject(), true);
  }
  private show(c: any, current: boolean) {
    return { id: String(c._id), kind: c.kind as 'resume' | 'file', resumeId: c.resumeId ? String(c.resumeId) : null, name: c.name as string, number: c.number ?? null, at: c.at as Date, job: c.job ? { id: c.jobId ? String(c.jobId) : null, ...c.job } : null, items: c.items as CheckItem[], skills: (c.skills ?? []) as SkillRow[], tasks: (c.tasks ?? []) as TaskRow[], parts: c.parts, total: c.total as number | null, before: c.before ?? null, ignored: (c.ignored ?? []).length as number, current };
  }
  private async isCurrent(userId: string, c: any): Promise<boolean> {
    if (c.kind === 'file') return true;
    const r: any = await this.db.resumes.findOne({ _id: c.resumeId, userId, deletedAt: null }).lean();
    return !!r && checkedAs((await this.drafts.build(userId, r)).document, this.drafts.look(r)) === c.hash;
  }

  async latest(userId: string, id: string) {
    const c = await this.db.resumeChecks.findOne({ userId, resumeId: id }).sort({ at: -1 }).lean();
    return { check: c ? this.show(c, await this.isCurrent(userId, c)) : null };
  }
  async list(userId: string) {
    const xs: any[] = await this.db.resumeChecks.find({ userId }).select('-items -skills -tasks').sort({ at: -1 }).limit(40).lean();
    return { checks: xs.map((c) => ({ id: String(c._id), kind: c.kind, resumeId: c.resumeId ? String(c.resumeId) : null, name: c.name, at: c.at, total: c.total, parts: c.parts, job: c.job ?? null })) };
  }
  private async find(userId: string, id: string): Promise<any> {
    const c = await this.db.resumeChecks.findOne({ _id: id, userId }).lean();
    if (!c) throw new NotFoundException('This check is no longer kept.');
    return c;
  }
  async open(userId: string, id: string) {
    const c = await this.find(userId, id);
    return this.show(c, await this.isCurrent(userId, c));
  }

  /** You decide that a finding stays as it is, and why. It stays visible, and later checks remember it. */
  async ignore(userId: string, id: string, key: string, b: z.infer<typeof ignoreSchema>) {
    const c = await this.find(userId, id);
    if (!c.items.some((i: CheckItem) => i.findings.some((f) => f.key === key))) throw new NotFoundException('This finding is not part of the check.');
    const ignored = [...(c.ignored ?? []).filter((i: any) => i.key !== key), ...(b.ignored ? [{ key, reason: b.reason!, at: new Date() }] : [])];
    const items = withIgnored(c.items, ignored);
    const { parts, total } = checkScores(items);
    await this.db.resumeChecks.updateOne({ _id: c._id, userId }, { $set: { items, ignored, parts, total } });
    return this.open(userId, id);
  }
  async remove(userId: string, id: string) {
    await this.find(userId, id);
    await this.db.resumeChecks.deleteOne({ _id: oid(id), userId });
    await this.audit.log({ userId, action: 'resume.check_delete', entity: 'resume', entityId: id });
    return { ok: true };
  }
}

const parsedLanguage = (text: string) => (/\b(und|mit|der|die|für)\b.*\b(und|mit|der|die|für)\b/is.test(text) && /berufserfahrung|kenntnisse|ausbildung/i.test(text) ? 'de' : /exp[eé]rience professionnelle|comp[eé]tences/i.test(text) ? 'fr' : /experiencia (laboral|profesional)|habilidades/i.test(text) ? 'es' : /[\u0900-\u0dff]{20}/.test(text) ? 'hi' : 'en');
/** What was read from a file, in the form of a resume, so that the same rules can look at it. */
function asResume(p: ParsedResume): { document: ResumeDocument; facts: ResumeFacts } {
  const items: Record<string, any> = {};
  const put = (kind: string, xs: any[]) => xs.map((e, i) => {
    const id = `${kind}${i}`;
    items[id] = { type: kind, title: e.title, organization: e.organization ?? null, startDate: e.startDate ?? null, endDate: e.endDate ?? null, current: !!e.current, bullets: e.bullets ?? [] };
    return { id, title: e.title, organization: e.organization ?? null, location: e.location ?? null, dates: formatRange(e.startDate, e.endDate, e.current), bullets: e.bullets ?? [] };
  });
  const contacts = ([['email', p.email], ['phone', p.phone], ['location', p.location]] as const).filter(([, t]) => t).map(([kind, text]) => ({ kind, text: text! }));
  const document = {
    name: p.fullName ?? '', headline: p.headline ?? null, summary: p.summary ?? null, contact: contacts.map((c) => c.text), contacts, skills: p.skills.length ? [{ category: '', items: p.skills.map((s) => s.name) }] : [],
    experience: put('experience', p.experiences), projects: put('project', p.projects), education: put('education', p.education), certifications: put('certification', p.certifications), extras: [],
  } as unknown as ResumeDocument;
  return { document, facts: { takenAt: new Date().toISOString(), person: {}, items } as unknown as ResumeFacts };
}

const upload = () => FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
const fileQuery = z.object({ jobId: z.string().regex(/^[a-f0-9]{24}$/).optional() });

@ApiTags('resumes')
@Controller()
export class ResumeChecksController {
  constructor(private readonly svc: ResumeChecks) {}

  @Post('resumes/:id/check')
  @AgentTask('resume_check', 'Check a resume')
  run(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(checkAskSchema)) b: z.infer<typeof checkAskSchema>) {
    return this.svc.run(u.id, id, b);
  }
  @Get('resumes/:id/check')
  latest(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.latest(u.id, id);
  }
  @Get('resume-checks')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  /** Checks a file without storing it. Only the result is kept. */
  @Post('resume-checks/file')
  @AgentTask('resume_check', 'Check a file')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(upload())
  file(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File | undefined, @Query(new ZodPipe(fileQuery)) q: z.infer<typeof fileQuery>) {
    if (!file?.buffer?.length) throw new BadRequestException('Choose a file first.');
    return this.svc.file(u.id, file.buffer, file.originalname, { jobId: q.jobId });
  }
  @Get('resume-checks/:id')
  open(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.open(u.id, id);
  }
  @Patch('resume-checks/:id/issues/:key')
  ignore(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('key') key: string, @Body(new ZodPipe(ignoreSchema)) b: z.infer<typeof ignoreSchema>) {
    return this.svc.ignore(u.id, id, key, b);
  }
  @Delete('resume-checks/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}
