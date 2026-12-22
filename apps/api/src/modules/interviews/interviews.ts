import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { answerFeedbackPrompt, answerFeedbackSchema, interviewQuestionsPrompt, interviewQuestionsSchema } from '@careeros/ai';
import { INTERVIEW_BANK, INTERVIEW_TOPICS, extractSkills, interviewPrepSchema, interviewSchema, interviewUpdateSchema, mockAnswerSchema, skillKey, tokenize } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, toDate } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { ProfileModule, ProfileService } from '../profile/profile';

type InterviewInput = z.infer<typeof interviewSchema>;

/** Offline self-review: which expected key points does the answer mention? (Lexical, transparent, no AI.) */
export function keyPointCoverage(answer: string, keyPoints: string[]) {
  const ans = new Set(tokenize(answer));
  const covered: string[] = [];
  const missed: string[] = [];
  for (const kp of keyPoints) {
    const toks = tokenize(kp).filter((t) => t.length > 2);
    const hit = toks.length ? toks.filter((t) => ans.has(t)).length / toks.length : 0;
    (hit >= 0.5 ? covered : missed).push(kp);
  }
  const score = keyPoints.length ? Math.round((covered.length / keyPoints.length) * 10 * 10) / 10 : 0;
  return { covered, missed, score };
}

@Injectable()
export class InterviewsService {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly profile: ProfileService,
  ) {}

  async create(userId: string, input: InterviewInput) {
    let extra: Record<string, unknown> = {};
    if (input.applicationId) {
      const a: any = await this.db.applications.findOne({ _id: input.applicationId, userId, deletedAt: null }).lean();
      if (!a) throw new BadRequestException('Application not found');
      extra = { company: input.company ?? a.company, title: input.title ?? a.title, jobId: input.jobId ?? a.jobId };
      if (!['interview', 'offer'].includes(a.status) && ['applied', 'assessment', 'ready_for_review', 'preparing', 'shortlisted', 'researching', 'discovered'].includes(a.status)) {
        await this.db.applications.updateOne({ _id: a._id }, { status: 'interview', $push: { activity: { at: new Date(), type: 'status', from: a.status, to: 'interview', note: 'Interview scheduled' } } });
      }
    }
    const doc = await this.db.interviews.create({ userId, ...input, ...extra, scheduledAt: toDate(input.scheduledAt) });
    return doc.toObject();
  }

  /** With what you already sent about each one (thank-you, follow-up, …), read from the saved messages. */
  async list(userId: string, upcoming?: boolean) {
    const f: Record<string, unknown> = { userId };
    if (upcoming) f.scheduledAt = { $gte: new Date(Date.now() - 3600_000) };
    const xs: any[] = await this.db.interviews.find(f).sort({ scheduledAt: upcoming ? 1 : -1 }).limit(200).lean();
    const sent: any[] = await this.db.outreach.find({ userId, interviewId: { $in: xs.map((x) => x._id) }, status: { $in: ['sent', 'replied'] } }).select('interviewId messageType sentAt').lean();
    return xs.map((x) => ({ ...x, sent: sent.filter((m) => String(m.interviewId) === String(x._id)).map((m) => ({ type: m.messageType, at: m.sentAt })) }));
  }

  async update(userId: string, id: string, input: Partial<InterviewInput>) {
    const set: Record<string, unknown> = { ...input };
    if (input.scheduledAt !== undefined) set.scheduledAt = toDate(input.scheduledAt);
    const i = await this.db.interviews.findOneAndUpdate({ _id: id, userId }, { $set: set }, { new: true }).lean();
    if (!i) throw new NotFoundException('Interview not found');
    return i;
  }

  async remove(userId: string, id: string) {
    await this.db.interviews.deleteOne({ _id: id, userId });
    return { ok: true };
  }

  /** Questions from the curated bank (always) + LLM-generated job-specific questions (when AI is configured). */
  async prepare(userId: string, input: z.infer<typeof interviewPrepSchema>) {
    const job: any = input.jobId ? await this.db.jobs.findOne({ _id: input.jobId, userId }).lean() : null;
    if (input.jobId && !job) throw new NotFoundException('Job not found');
    const jobSkills = job ? extractSkills(`${job.title}\n${job.description ?? ''}`).map(skillKey) : [];
    const topics = new Set((input.topics?.length ? input.topics : []).map((t) => t.toLowerCase()));
    const ranked = INTERVIEW_BANK.map((q, i) => {
      let s = 0;
      if (topics.has(q.topic.toLowerCase())) s += 10;
      if (jobSkills.includes(skillKey(q.topic))) s += 5;
      if (['hr', 'behavioral'].includes(q.category)) s += 1;
      return { q, s, i };
    })
      .filter((x) => (topics.size ? x.s >= 10 || x.q.category === 'hr' || x.q.category === 'behavioral' : true))
      .sort((a, b) => b.s - a.s || a.i - b.i);
    const bankCount = Math.max(3, Math.ceil(input.count / 2));
    const questions: any[] = ranked.slice(0, bankCount).map(({ q }) => ({ ...q, source: 'bank' }));
    let generatedBy = 'bank';
    const projects: any[] = await this.db.items.find({ userId, type: 'project', deletedAt: null, verification: { $in: ['verified', 'user'] } }).limit(3).lean();
    for (const p of projects.slice(0, 2)) {
      questions.push({ topic: 'Projects', category: 'project', difficulty: 'medium', question: `Walk me through ${p.title}: the problem, your role, the architecture, and one hard decision you made.`, keyPoints: ['problem and users', 'your specific contribution', 'architecture and stack', 'trade-off and why', 'measurable outcome (only if real)'], source: 'profile' });
    }
    const known: any = job?.companyNorm ? await this.db.companies.findOne({ userId, $or: [{ companyNorm: job.companyNorm }, { aliasNorms: job.companyNorm }] }).select('name research').lean() : null;
    const facts = (known?.research ?? []).filter((n: any) => n.sourceUrl).slice(-3);
    if (facts.length) questions.push({ topic: 'Company', category: 'hr', difficulty: 'medium', question: `What do you know about ${known.name}, and why do you want to work there?`, keyPoints: [...facts.map((n: any) => String(n.text).slice(0, 160)), 'which of your own work fits what they do'], source: 'company research' });
    if (await this.ai.canRun(userId, true)) {
      try {
        const block = await this.profile.profileBlock(userId);
        const me: any = job ? null : await this.profile.get(userId);
        const role = job?.title ?? me?.preferences?.jobTitles?.[0] ?? me?.headline ?? 'the role you are preparing for';
        const { data, response } = await this.ai.structured(userId, { task: 'interview_prep', containsPersonalData: true, temperature: 0.4, maxTokens: 2500, messages: interviewQuestionsPrompt(block.text, role, job?.description ?? '', Math.max(3, input.count - questions.length)) }, interviewQuestionsSchema);
        questions.push(...data.questions.map((q) => ({ ...q, source: 'ai' })));
        generatedBy = `bank+llm:${response.providerId}`;
      } catch {
        generatedBy = 'bank (AI generation failed)';
      }
    }
    const doc = await this.db.preps.create({ userId, jobId: job?._id, title: job ? `${job.title}${job.company ? ` @ ${job.company}` : ''}` : `Practice: ${[...topics].join(', ') || 'mixed'}`, generatedBy, questions: questions.slice(0, input.count + 2) });
    return doc.toObject();
  }

  listPreps(userId: string) {
    return this.db.preps.find({ userId }).select('title jobId generatedBy createdAt questions answers').sort({ createdAt: -1 }).limit(50).lean();
  }

  async getPrep(userId: string, id: string) {
    const p = await this.db.preps.findOne({ _id: id, userId }).lean();
    if (!p) throw new NotFoundException('Preparation not found');
    return p;
  }

  async answer(userId: string, prepId: string, input: z.infer<typeof mockAnswerSchema>) {
    const prep: any = await this.getPrep(userId, prepId);
    const q = prep.questions[input.questionIndex];
    if (!q) throw new BadRequestException('Question not found');
    const offline = keyPointCoverage(input.answer, q.keyPoints ?? []);
    let fb: any = { score: offline.score, strengths: offline.covered.map((c) => `Covered: ${c}`), improvements: offline.missed.map((m) => `Mention: ${m}`), improvedAnswer: '', feedbackBy: 'key-point coverage (offline)' };
    if (await this.ai.canRun(userId, true)) {
      try {
        const block = await this.profile.profileBlock(userId);
        const { data, response } = await this.ai.structured(userId, { task: 'interview_feedback', containsPersonalData: true, temperature: 0.3, maxTokens: 900, messages: answerFeedbackPrompt(q.question, q.keyPoints ?? [], input.answer, block.text) }, answerFeedbackSchema);
        fb = { ...data, feedbackBy: `llm:${response.providerId}` };
      } catch {
        /* keep offline feedback */
      }
    }
    const entry = { questionIndex: input.questionIndex, answer: input.answer, ...fb, answeredAt: new Date() };
    await this.db.preps.updateOne({ _id: prepId, userId }, { $pull: { answers: { questionIndex: input.questionIndex } } });
    await this.db.preps.updateOne({ _id: prepId, userId }, { $push: { answers: entry } });
    return { ...entry, coverage: offline };
  }

  /** Weak areas: topics with the lowest average mock scores. */
  async weakAreas(userId: string) {
    const preps: any[] = await this.db.preps.find({ userId, 'answers.0': { $exists: true } }).select('questions answers').lean();
    const agg = new Map<string, { sum: number; n: number }>();
    for (const p of preps)
      for (const a of p.answers) {
        const t = p.questions[a.questionIndex]?.topic ?? 'Other';
        const cur = agg.get(t) ?? { sum: 0, n: 0 };
        cur.sum += a.score ?? 0;
        cur.n++;
        agg.set(t, cur);
      }
    return [...agg.entries()].map(([topic, v]) => ({ topic, avgScore: Math.round((v.sum / v.n) * 10) / 10, answered: v.n })).sort((a, b) => a.avgScore - b.avgScore);
  }

  topics() {
    return INTERVIEW_TOPICS;
  }
}

const listQuery = z.object({ upcoming: z.enum(['true', 'false']).optional() });

@ApiTags('interviews')
@Controller('interviews')
export class InterviewsController {
  constructor(private readonly svc: InterviewsService) {}
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q.upcoming === 'true');
  }
  @Get('topics')
  topics() {
    return this.svc.topics();
  }
  @Get('weak-areas')
  weak(@CurrentUser() u: AuthUser) {
    return this.svc.weakAreas(u.id);
  }
  @Get('preps')
  preps(@CurrentUser() u: AuthUser) {
    return this.svc.listPreps(u.id);
  }
  @AgentTask('interview', 'Prepare interview questions')
  @Post('preps')
  prepare(@CurrentUser() u: AuthUser, @Body(new ZodPipe(interviewPrepSchema)) b: z.infer<typeof interviewPrepSchema>) {
    return this.svc.prepare(u.id, b);
  }
  @Get('preps/:id')
  prep(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.getPrep(u.id, id);
  }
  @AgentTask('interview', 'Review a practice answer')
  @Post('preps/:id/answers')
  answer(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(mockAnswerSchema)) b: z.infer<typeof mockAnswerSchema>) {
    return this.svc.answer(u.id, id, b);
  }
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(interviewSchema)) b: InterviewInput) {
    return this.svc.create(u.id, b);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(interviewUpdateSchema)) b: Partial<InterviewInput>) {
    return this.svc.update(u.id, id, b);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

@Module({ imports: [AiModule, ProfileModule], providers: [InterviewsService], controllers: [InterviewsController], exports: [InterviewsService] })
export class InterviewsModule {}
