/**
 * A resume for one job. The base stays as it is; a new draft is made, ordered for the job by rules. Everything else is a
 * suggestion, also what a model writes: it reaches the resume only when the person accepts it.
 */
import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { checkFit, checkScores, compareResumes, linesOfEntry, skillRows, tailorPlan, taskRows, type FitJob, type ResumeContent, type ResumeFacts, type Suggested } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask, agentStep } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { TRUSTED } from '../profile/profile';
import { ResumeChecks, jobAskSchema } from './checks';
import { ResumeDrafts } from './drafts';
import { ResumeSuggestions } from './suggestions';

const tailorSchema = jobAskSchema.extend({ name: z.string().trim().min(1).max(160).optional() }).refine((b) => !!b.jobId !== !!b.job, { message: 'Choose a job, or paste its description.', path: ['jobId'] });
export type TailorAsk = z.infer<typeof tailorSchema>;
/** The action name of suggestions that belong to the tailoring. */
const TAILORED = 'tailoring';

@Injectable()
export class ResumeTailoring {
  constructor(
    private readonly db: DbService,
    private readonly drafts: ResumeDrafts,
    private readonly checks: ResumeChecks,
    private readonly suggestions: ResumeSuggestions,
    private readonly audit: AuditService,
  ) {}

  async start(userId: string, baseId: string, b: TailorAsk) {
    return oneAtATime(`tailor:${userId}:${baseId}`, async () => {
      const base = await this.drafts.find(userId, baseId);
      const job = await agentStep('job_intelligence', 'job.requirements', () => this.checks.job(userId, b));
      if (!job) throw new BadRequestException('Choose a job, or paste its description.');
      const kind: any = job.id ? await this.db.jobs.findOne({ _id: job.id, userId }).select('kind').lean() : null;
      const [{ document }, mine, rec] = await Promise.all([this.drafts.build(userId, base), this.checks.skills(userId), this.suggestions.records(userId)]);
      const facts: ResumeFacts = base.facts ?? { person: {}, items: {} };
      const used = new Set([...base.content.experienceIds, ...base.content.projectIds]);
      const items: any[] = await this.db.items.find({ userId, deletedAt: null, type: { $in: ['project', 'experience'] }, inApplications: { $ne: false }, verification: { $in: TRUSTED } }).select('type title organization skills bullets description').lean();
      const plan = await agentStep('resume', 'tailor.rules', async () => tailorPlan({ content: base.content, facts, document, job, ...mine, others: items.filter((i) => !used.has(String(i._id))).map((i) => ({ ...i, id: String(i._id) })) }), 'prepare');
      const name = (b.name ?? `${job.title}${job.company ? ` at ${job.company}` : ''}`).slice(0, 160);
      const content = { ...plan.content, name, type: 'job', targetTitle: job.title.slice(0, 160), company: job.company?.slice(0, 160) ?? null, jobId: job.id, notes: null };
      const from: any = base.status === 'approved' ? await this.drafts.latest(userId, base._id) : null;
      const r: any = await this.drafts.create(userId, content as any, {
        parentId: base._id, jobId: job.id ?? null, facts: base.facts, step: 1, generatedBy: 'rules',
        tailoring: { at: new Date(), source: !job.id ? 'pasted' : kind?.kind && kind.kind !== 'job' ? 'post' : 'job', job, base: { id: String(base._id), name: base.name, number: from?.number ?? null }, before: { content: base.content, facts: base.facts }, done: plan.done },
      });

      // Wording comes from a model only. Every line goes through the same gate as anywhere else.
      const now = await this.drafts.build(userId, r);
      const pieces = [
        ...(r.content.headline ? [{ target: { kind: 'headline' as const }, what: 'the headline under the name', text: r.content.headline as string, near: `${r.content.headline}\n${rec.all}` }] : []),
        this.suggestions.piece(r, rec, now.document, { kind: 'summary' }),
        ...[...r.content.experienceIds, ...r.content.projectIds].filter((e: string) => r.facts?.items?.[e]).flatMap((e: string) => linesOfEntry(r.content, r.facts, e).slice(0, 8).map((_, line) => this.suggestions.piece(r, rec, now.document, { kind: 'line', entry: e, line }))),
      ].filter((x) => x.text.trim() || x.target.kind === 'summary').slice(0, 25);
      const m = await this.suggestions.byModel(userId, 'tailor', pieces, rec, { job, language: r.content.language });
      const own: Array<Suggested & { by?: string }> = [...plan.changes];
      if (!m.found.some((x) => x.target.kind === 'summary')) {
        const s = await this.suggestions.summary(userId, r, now.document, rec, 'tailor', job);
        if (s && s.text !== r.content.summary) own.push({ target: { kind: 'summary' }, old: r.content.summary ?? '', now: s.text, reason: s.reason });
      }
      const suggestions = await this.suggestions.keep(userId, r, TAILORED, [...m.found.map((x) => ({ ...x, by: m.by })), ...own], null);
      await this.db.resumes.updateOne({ _id: r._id, userId }, { $set: { 'tailoring.notice': m.notice } });
      await this.audit.log({ userId, action: 'resume.tailor', entity: 'resume', entityId: String(r._id), meta: { jobId: job.id, base: String(base._id), by: m.by, suggestions: suggestions.length } });
      return { resume: r, suggestions, generatedBy: m.by, notice: m.notice };
    });
  }

  /** The six views: present resume, requirements, matching skills, missing skills, suggested changes, final resume. */
  async open(userId: string, id: string) {
    const r = await this.drafts.find(userId, id);
    const t = r.tailoring;
    if (!t) throw new NotFoundException('This resume was not made for a job.');
    const job = t.job as FitJob & { id: string | null };
    const [now, before, mine, { suggestions }, still] = await Promise.all([
      this.drafts.build(userId, r), this.drafts.build(userId, t.before as { content: ResumeContent; facts?: ResumeFacts }), this.checks.skills(userId),
      this.suggestions.list(userId, id, undefined, { action: TAILORED }), job.id ? this.db.jobs.exists({ _id: job.id, userId }) : null,
    ]);
    const fit = (document: typeof now.document, facts: ResumeFacts | null) => ({ rows: skillRows({ document, job, ...mine }), tasks: taskRows(document, job.requirements.responsibilities ?? []), part: checkScores(checkFit({ document, facts, job, ...mine })).parts.fit ?? null });
    const last: any = await this.drafts.latest(userId, r._id);
    return {
      resume: { id: String(r._id), name: r.name, status: r.status, rev: r.rev ?? 0, number: last?.number ?? null }, at: t.at, source: t.source, base: t.base, done: t.done ?? [], notice: t.notice ?? null,
      job: { id: still ? job.id : null, title: job.title, company: job.company ?? null, requirements: job.requirements },
      changes: compareResumes(before.document, now.document),
      before: { document: before.document, ...fit(before.document, t.before.facts ?? null) }, now: { document: now.document, ...fit(now.document, r.facts ?? null) }, suggestions,
    };
  }
}

@ApiTags('resumes')
@Controller('resumes')
export class ResumeTailoringController {
  constructor(private readonly svc: ResumeTailoring) {}

  @AgentTask('resume', 'Tailor a resume to a job')
  @Post(':id/tailor')
  async start(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(tailorSchema)) b: TailorAsk) {
    const { resume, ...rest } = await this.svc.start(u.id, id, b);
    return { id: String(resume._id), name: resume.name, ...rest };
  }
  @Get(':id/tailoring')
  open(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.open(u.id, id);
  }
}
