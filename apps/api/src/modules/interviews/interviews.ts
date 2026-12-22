import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { answerFeedbackPrompt, answerFeedbackSchema, interviewQuestionsPrompt, interviewQuestionsSchema } from '@careeros/ai';
import { GENERAL_ASKS, INTERVIEW_TOPICS, RUBRIC, calendarFile, exerciseFor, extractSkills, extractYears, interviewName, levelQuotes, normalizeCompany, interviewPrepSchema, interviewSchema, interviewUpdateSchema, mentionsSkill, mockAnswerSchema, pickQuestions, practiceSummary, roundsOf, rubricFor, rubricTotal, scoreAnswer, skillKey, skillQuestions, taskQuestions, unsupportedClaims, type BankQuestion, type RubricScore } from '@careeros/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, toDate } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { ProfileModule, ProfileService, TRUSTED } from '../profile/profile';

type InterviewInput = z.infer<typeof interviewSchema>;

/** The last answer to each question. Earlier tries stay in the record. */
const latest = (answers: any[] = []) => [...new Map(answers.map((a) => [a.questionIndex, a])).values()];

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
    const doc = await this.db.interviews.create({ userId, ...input, ...extra, scheduledAt: toDate(input.scheduledAt), followUpAt: toDate(input.followUpAt) });
    return doc.toObject();
  }

  /** With what you already sent about each one (thank-you, follow-up, …), read from the saved messages. */
  async list(userId: string, upcoming?: boolean) {
    const f: Record<string, unknown> = { userId };
    if (upcoming) f.scheduledAt = { $gte: new Date(Date.now() - 3600_000) };
    const xs: any[] = await this.db.interviews.find(f).sort({ scheduledAt: upcoming ? 1 : -1 }).limit(200).lean();
    const sent: any[] = await this.db.outreach.find({ userId, interviewId: { $in: xs.map((x) => x._id) }, status: { $in: ['sent', 'replied'] } }).select('interviewId messageType sentAt').lean();
    // Rounds are counted over everything with the same employer, not only over what this list shows.
    const all: any[] = upcoming ? await this.db.interviews.find({ userId }).select('applicationId company title scheduledAt outcome rounds feedback').lean() : xs;
    const rounds = this.rounds(all);
    return xs.map((x) => ({ ...x, round: rounds.get(String(x._id)) ?? null, sent: sent.filter((m) => String(m.interviewId) === String(x._id)).map((m) => ({ type: m.messageType, at: m.sentAt })) }));
  }

  private rounds = (xs: any[]) => roundsOf(xs.map((x) => ({ id: String(x._id), applicationId: x.applicationId ? String(x.applicationId) : null, company: x.company, title: x.title, scheduledAt: x.scheduledAt, outcome: x.outcome, rounds: x.rounds, feedback: x.feedback })));

  /** The job's skills, required ones first. A post without a list is read again. */
  private askedFor(job: any): string[] {
    const req = job?.requirements ?? {};
    return job ? [...new Map([...(req.requiredSkills ?? []), ...(req.preferredSkills ?? []), ...(req.requiredSkills?.length ? [] : extractSkills(`${job.title}\n${job.description ?? ''}`))].map((x: string) => [skillKey(x), x])).values()] : [];
  }

  /**
   * The prep pack: what the post wants and you have, questions about its skills, one larger exercise, and which of your own
   * stories fit. The same records always give the same pack, so a round started from it asks exactly these questions.
   */
  private async pack(userId: string, i: any, job: any, match: any) {
    const [mine, vault, learning]: any[][] = await Promise.all([
      this.db.items.find({ userId, type: 'skill', deletedAt: null, verification: { $in: TRUSTED } }).select('title proficiency').sort({ proficiency: -1, order: 1 }).limit(100).lean(),
      this.profile.usableAchievements(userId),
      this.db.learning.find({ userId, deletedAt: null, status: { $in: ['planned', 'in_progress'] } }).select('title skills status').lean(),
    ]);
    const own = mine.map((s) => s.title as string);
    const have = new Set(own.map(skillKey));
    const text: string = job?.description ?? '';
    const known = this.askedFor(job);
    // Skills of your profile that the post mentions count too: the list of known skills covers some professions better than others.
    const asked = [...known, ...own.filter((s) => !known.some((k) => skillKey(k) === skillKey(s)) && mentionsSkill(text, s))];
    const tasks: string[] = job?.requirements?.responsibilities ?? [];
    const required: string[] = job?.requirements?.requiredSkills?.length ? job.requirements.requiredSkills : asked;
    const gaps = required.filter((s) => !(match?.matchedSkills ?? []).some((m: string) => skillKey(m) === skillKey(s)) && !have.has(skillKey(s)));
    const wanted = new Map(asked.map((s) => [skillKey(s), s]));
    const years = text ? extractYears(text) : { min: null, max: null };
    const stories = vault
      .map((a: any) => {
        const named: string[] = [...(a.skills ?? []), ...extractSkills([a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n'))];
        const missing = (['situation', 'action', 'result'] as const).filter((k) => !a[k]?.trim());
        return { id: String(a._id), title: a.title as string, skills: [...new Set(named.map((s) => wanted.get(skillKey(s))).filter((s): s is string => !!s))], missing, points: [a.situation, a.task, a.action, a.result].filter((x: any): x is string => !!x?.trim()).map((x: string) => x.trim().slice(0, 160)) };
      })
      .sort((a, b) => b.skills.length - a.skills.length || a.missing.length - b.missing.length)
      .slice(0, 4);
    // Without a post, or for one that names nothing known, your own skills must not stand in for what the job is about.
    const questions = asked.length || !job ? (asked.length || own.length ? skillQuestions({ jobSkills: asked, mySkills: own, count: 6 }) : []) : taskQuestions(tasks, 6);
    const exercise = exerciseFor({ skills: job ? asked : own, text: `${job?.title ?? i.title ?? ''}\n${text}`, responsibilities: tasks });
    return {
      job: job && {
        meets: required.filter((s) => !gaps.includes(s)),
        gaps: gaps.map((s) => { const l = learning.find((x) => (x.skills ?? []).some((k: string) => skillKey(k) === skillKey(s))); return { skill: s, learning: l ? { id: String(l._id), title: l.title } : null }; }),
        nice: ((job.requirements?.preferredSkills ?? []) as string[]).filter((s) => have.has(skillKey(s))),
        years: { min: years.min, mine: years.min === null ? null : await this.profile.totalYears(userId, await this.profile.get(userId)) },
        level: levelQuotes(text),
      },
      questions: questions.map(({ software: _s, ...q }) => q),
      exercise: exercise && { ...exercise.question, software: undefined, from: exercise.from },
      stories,
      /** Fit most first talks; the page marks them as suggestions. */
      ask: [...GENERAL_ASKS],
    };
  }

  /** One interview with what helps to prepare for it: the post, the company facts you kept, your messages and your practice. */
  async detail(userId: string, id: string) {
    const i: any = await this.db.interviews.findOne({ _id: id, userId }).lean();
    if (!i) throw new NotFoundException('Interview not found');
    const [job, match, messages, preps, application]: any[] = await Promise.all([
      i.jobId ? this.db.jobs.findOne({ _id: i.jobId, userId }).select('title company companyNorm url description requirements').lean() : null,
      i.jobId ? this.db.matches.findOne({ jobId: i.jobId, userId }).select('matchedSkills missingSkills').lean() : null,
      this.db.outreach.find({ userId, interviewId: i._id }).select('messageType subject status sentAt createdAt').sort({ createdAt: -1 }).lean(),
      this.db.preps.find({ userId, $or: [{ interviewId: i._id }, ...(i.jobId ? [{ jobId: i.jobId }] : [])] }).sort({ createdAt: -1 }).limit(20).lean(),
      i.applicationId ? this.db.applications.findOne({ _id: i.applicationId, userId, deletedAt: null }).select('title company status').lean() : null,
    ]);
    const norm = job?.companyNorm ?? (i.company ? normalizeCompany(i.company) : null);
    const company: any = norm ? await this.db.companies.findOne({ userId, $or: [{ companyNorm: norm }, { aliasNorms: norm }] }).select('name industry size headquarters products research').lean() : null;
    const near: any[] = await this.db.interviews.find({ userId }).select('applicationId company title type scheduledAt outcome rounds feedback nextSteps questions').lean();
    const round = this.rounds(near).get(String(i._id)) ?? null;
    const prev = round?.feedbackFrom ? near.find((x) => String(x._id) === round.feedbackFrom!.id) : null;
    return {
      ...i,
      askThem: i.askThem ?? [],
      application,
      round,
      previous: prev ? { id: String(prev._id), n: round!.feedbackFrom!.n, name: interviewName(prev.type), feedback: prev.feedback, nextSteps: prev.nextSteps ?? null, asked: (prev.questions ?? []).filter((q: any) => q.went !== 'well').map((q: any) => q.question).slice(0, 5) } : null,
      pack: await this.pack(userId, i, job, match),
      job: job ? { id: String(job._id), title: job.title, company: job.company, url: job.url, requiredSkills: job.requirements?.requiredSkills ?? [], matched: match?.matchedSkills ?? [], missing: match?.missingSkills ?? [] } : null,
      companyInfo: company ? { id: String(company._id), name: company.name, facts: [company.industry, company.size, company.headquarters, ...(company.products ?? [])].filter(Boolean), research: (company.research ?? []).map((r: any) => ({ topic: r.topic, text: r.text, sourceUrl: r.sourceUrl ?? null })) } : null,
      messages,
      preps: preps.map((p: any) => this.outline(p)),
    };
  }

  /** One interview as a calendar file. It is a download: nothing is sent to a calendar service. */
  async calendar(userId: string, id: string) {
    const i: any = await this.db.interviews.findOne({ _id: id, userId }).lean();
    if (!i) throw new NotFoundException('Interview not found');
    if (!i.scheduledAt) throw new BadRequestException('Set a date and time first.');
    const title = [interviewName(i.type), [i.title, i.company].filter(Boolean).join(' at ')].filter(Boolean).join(': ');
    const text = calendarFile({ id: String(i._id), title, start: i.scheduledAt, minutes: i.durationMinutes ?? 60, place: i.location ?? i.meetingUrl ?? null, url: i.meetingUrl ?? null, notes: i.interviewers ? `With ${i.interviewers}` : null, updatedAt: i.updatedAt });
    return { buf: Buffer.from(text, 'utf8'), name: `interview-${(i.company ?? i.title ?? 'date').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 50) || 'date'}.ics` };
  }

  async update(userId: string, id: string, input: Partial<InterviewInput>) {
    const set: Record<string, unknown> = { ...input };
    for (const k of ['scheduledAt', 'followUpAt'] as const) if (input[k] !== undefined) set[k] = toDate(input[k]);
    const i = await this.db.interviews.findOneAndUpdate({ _id: id, userId }, { $set: set }, { new: true }).lean();
    if (!i) throw new NotFoundException('Interview not found');
    return i;
  }

  async remove(userId: string, id: string) {
    await this.db.interviews.deleteOne({ _id: id, userId });
    return { ok: true };
  }

  /**
   * One round of questions: the job's skills first, then your own, then general ones. Skills outside the bank get a question
   * about your experience with them, so this works for any profession. A model adds job-specific ones when it is allowed.
   */
  async prepare(userId: string, input: z.infer<typeof interviewPrepSchema>) {
    const held: any = input.interviewId ? await this.db.interviews.findOne({ _id: input.interviewId, userId }).lean() : null;
    if (input.interviewId && !held) throw new NotFoundException('Interview not found');
    const jobId = input.jobId ?? held?.jobId;
    const job: any = jobId ? await this.db.jobs.findOne({ _id: jobId, userId }).lean() : null;
    if (input.jobId && !job) throw new NotFoundException('Job not found');
    if (input.part) return this.fromPack(userId, held, job, input.part, input.mode);
    const topics = [...new Set(input.topics ?? [])];
    const [mine, before]: any[][] = await Promise.all([
      this.db.items.find({ userId, type: 'skill', deletedAt: null, verification: { $in: TRUSTED } }).select('title proficiency').sort({ proficiency: -1, order: 1 }).limit(100).lean(),
      this.db.preps.find({ userId, 'answers.0': { $exists: true } }).select('questions.question answers.questionIndex').sort({ createdAt: -1 }).limit(10).lean(),
    ]);
    const jobSkills = this.askedFor(job);
    const seen = before.flatMap((p) => p.answers.map((a: any) => p.questions[a.questionIndex]?.question)).filter(Boolean);
    const canAsk = await this.ai.canRun(userId, true);
    const own: any[] = [];
    if (!topics.length) {
      const project: any = await this.db.items.findOne({ userId, type: 'project', deletedAt: null, verification: { $in: TRUSTED } }).sort({ order: 1, startDate: -1 }).lean();
      if (project) own.push({ topic: 'Projects', category: 'project', difficulty: 'medium', question: `Walk me through ${project.title}: the problem, your part in it, and one hard decision you made.`, keyPoints: ['the problem and who had it', 'your own part', 'how you did it', 'one choice you made and why', 'what changed because of it'], source: 'profile' });
      const norm = job?.companyNorm ?? (held?.company ? normalizeCompany(held.company) : null);
      const known: any = norm ? await this.db.companies.findOne({ userId, $or: [{ companyNorm: norm }, { aliasNorms: norm }] }).select('name research').lean() : null;
      const facts = (known?.research ?? []).filter((n: any) => n.sourceUrl).slice(-3);
      if (facts.length) own.push({ topic: 'Company', category: 'hr', difficulty: 'medium', question: `What do you know about ${known.name}, and why do you want to work there?`, keyPoints: [...facts.map((n: any) => String(n.text).slice(0, 160)), 'which of your own work fits what they do'], source: 'company research' });
    }
    const room = Math.max(1, input.count - own.length);
    const bank = pickQuestions({ topics, jobSkills, mySkills: mine.map((x) => x.title), difficulty: input.difficulty, count: canAsk ? Math.ceil(room / 2) : room, seen }).map(({ software: _s, ...q }) => ({ ...q, source: 'bank' }));
    let questions: any[] = [...own, ...bank];
    let generatedBy = 'bank';
    if (canAsk) {
      const fill = () => pickQuestions({ topics, jobSkills, mySkills: mine.map((x) => x.title), difficulty: input.difficulty, count: room, seen }).map(({ software: _s, ...q }) => ({ ...q, source: 'bank' }));
      try {
        const block = await this.profile.profileBlock(userId);
        const me: any = job ? null : await this.profile.get(userId);
        const role = job?.title ?? held?.title ?? me?.preferences?.jobTitles?.[0] ?? me?.headline ?? 'the role you are preparing for';
        const about = topics.length ? `Only about: ${topics.join(', ')}.\n${job?.description ?? ''}` : (job?.description ?? '');
        const { data, response } = await this.ai.structured(userId, { task: 'interview_prep', containsPersonalData: true, temperature: 0.4, maxTokens: 2500, messages: interviewQuestionsPrompt(block.text, role, about, Math.max(1, input.count - questions.length), input.difficulty) }, interviewQuestionsSchema);
        questions.push(...data.questions.map((q) => ({ ...q, source: 'ai' })));
        generatedBy = `bank+llm:${response.providerId}`;
      } catch {
        questions = [...own, ...fill()];
        generatedBy = 'bank (AI generation failed)';
      }
    }
    // A mock round opens like a real one: something general first, then the work.
    if (input.mode === 'mock') questions = [...questions.filter((q) => q.category === 'hr').slice(0, 1), ...questions.filter((q, i) => !(q.category === 'hr' && questions.findIndex((x) => x.category === 'hr') === i))];
    const what = job ? `${job.title}${job.company ? ` @ ${job.company}` : ''}` : held ? [held.title, held.company].filter(Boolean).join(' @ ') || held.type : topics.join(', ') || 'mixed';
    const doc = await this.db.preps.create({ userId, jobId: job?._id, interviewId: held?._id, mode: input.mode, difficulty: input.difficulty, title: job || held ? what : `Practice: ${what}`, generatedBy, questions: questions.slice(0, input.count) });
    return this.open(doc.toObject());
  }

  /** A round with exactly what one card of the prep pack shows. No model takes part. */
  private async fromPack(userId: string, held: any, job: any, part: 'technical' | 'exercise' | 'stories', mode: 'practice' | 'mock') {
    if (!held) throw new BadRequestException('Choose the interview to practise for.');
    const match = job ? await this.db.matches.findOne({ jobId: job._id, userId }).select('matchedSkills missingSkills').lean() : null;
    const pack = await this.pack(userId, held, job, match);
    const questions: Array<Omit<BankQuestion, 'software'> & { source: string }> =
      part === 'technical' ? pack.questions.map((q) => ({ ...q, source: 'bank' }))
      : part === 'exercise' ? (pack.exercise ? [{ topic: pack.exercise.topic, category: pack.exercise.category, difficulty: pack.exercise.difficulty, question: pack.exercise.question, keyPoints: pack.exercise.keyPoints, source: pack.exercise.from === 'post' ? 'job post' : 'bank' }] : [])
      : pack.stories.map((s) => ({ topic: 'Your stories', category: 'behavioral' as const, difficulty: 'medium' as const, question: `Tell me about this: ${s.title}. What was the situation, what did you do yourself, and what changed?`, keyPoints: s.points, source: 'evidence vault' }));
    if (!questions.length) throw new BadRequestException(part === 'stories' ? 'No achievement is marked ready yet. Add one in the Evidence Vault.' : 'There is nothing to practise here yet. Link this interview to a job, or add skills to your profile.');
    const label = { technical: 'Skill questions', exercise: 'Exercise', stories: 'Your stories' }[part];
    const what = [held.title ?? job?.title, held.company ?? job?.company].filter(Boolean).join(' @ ');
    const doc = await this.db.preps.create({ userId, jobId: job?._id, interviewId: held._id, mode, difficulty: 'mixed', title: what ? `${label}: ${what}` : label, generatedBy: 'prep pack', questions });
    return this.open(doc.toObject());
  }

  /** A round without its long texts, for lists. */
  private outline(p: any) {
    const answers = latest(p.answers);
    const summary = practiceSummary(answers.map((a) => ({ topic: p.questions[a.questionIndex]?.topic ?? 'Other', score: a.score ?? 0, rubric: a.rubric })), p.questions.length);
    return { _id: p._id, title: p.title, mode: p.mode ?? 'practice', difficulty: p.difficulty ?? 'mixed', jobId: p.jobId ?? null, interviewId: p.interviewId ?? null, generatedBy: p.generatedBy, createdAt: p.createdAt, finishedAt: p.finishedAt ?? null, summary };
  }

  /** In a running mock round the key points of a question stay hidden until it is answered. */
  private open(p: any) {
    const answered = new Set((p.answers ?? []).map((a: any) => a.questionIndex));
    const hide = p.mode === 'mock' && !p.finishedAt;
    return { ...p, ...this.outline(p), questions: p.questions.map((q: any, i: number) => (hide && !answered.has(i) ? { ...q, keyPoints: [], hidden: true } : q)), rubricLabels: Object.fromEntries(Object.entries(RUBRIC).map(([k, v]) => [k, v.label])) };
  }

  async listPreps(userId: string) {
    const xs: any[] = await this.db.preps.find({ userId }).sort({ createdAt: -1 }).limit(100).lean();
    return xs.map((p) => this.outline(p));
  }

  private async rawPrep(userId: string, id: string): Promise<any> {
    const p = await this.db.preps.findOne({ _id: id, userId }).lean();
    if (!p) throw new NotFoundException('Preparation not found');
    return p;
  }
  async getPrep(userId: string, id: string) {
    return this.open(await this.rawPrep(userId, id));
  }

  /** Scored by fixed rules, or by a model on the same points. Every try is kept. */
  async answer(userId: string, prepId: string, input: z.infer<typeof mockAnswerSchema>) {
    const prep = await this.rawPrep(userId, prepId);
    const q = prep.questions[input.questionIndex];
    if (!q) throw new BadRequestException('Question not found');
    if ((prep.answers?.length ?? 0) >= 500) throw new BadRequestException('This round is full. Start a new one.');
    const offline = scoreAnswer({ category: q.category, keyPoints: q.keyPoints ?? [], answer: input.answer });
    const weak = (rubric: RubricScore[]) => rubric.filter((r) => r.score < 3).map((r) => RUBRIC[r.key].tip);
    let fb: any = { rubric: offline.rubric, score: offline.score, strengths: offline.covered.map((c) => `Covered: ${c}`), improvements: [...weak(offline.rubric), ...offline.missed.map((m) => `Mention: ${m}`)], improvedAnswer: '', feedbackBy: 'fixed rules (offline)', note: null };
    if (await this.ai.canRun(userId, true)) {
      try {
        const keys = rubricFor(q.category);
        const block = await this.profile.profileBlock(userId);
        const { data, response } = await this.ai.structured(userId, { task: 'interview_feedback', containsPersonalData: true, temperature: 0.3, maxTokens: 900, messages: answerFeedbackPrompt(q.question, q.keyPoints ?? [], input.answer, block.text, keys.map((key) => ({ key, label: RUBRIC[key].label }))) }, answerFeedbackSchema);
        // All four points or none: a half-filled rubric would not compare with other rounds.
        const given = keys.map((key) => data.rubric.find((r) => r.key === key));
        const rubric = given.every(Boolean) ? given.map((r, i) => ({ key: keys[i], score: Math.round(r!.score), why: r!.why })) : offline.rubric;
        const added = unsupportedClaims(data.improvedAnswer, `${input.answer}\n${block.text}\n${q.question}`);
        fb = { rubric, score: rubricTotal(rubric), strengths: data.strengths, improvements: data.improvements, improvedAnswer: added.length ? '' : data.improvedAnswer, note: added.length ? `The suggested answer was dropped because it contained figures you never gave: ${added.slice(0, 3).join(', ')}.` : null, feedbackBy: `llm:${response.providerId}` };
      } catch {
        /* keep the offline feedback */
      }
    }
    const entry = { questionIndex: input.questionIndex, answer: input.answer, seconds: input.seconds ?? undefined, ...fb, answeredAt: new Date() };
    await this.db.preps.updateOne({ _id: prepId, userId }, { $push: { answers: entry } });
    return { ...entry, keyPoints: q.keyPoints ?? [], coverage: { covered: offline.covered, missed: offline.missed }, attempt: prep.answers.filter((a: any) => a.questionIndex === input.questionIndex).length + 1 };
  }

  async finish(userId: string, id: string) {
    const p = await this.rawPrep(userId, id);
    if (!p.answers?.length) throw new BadRequestException('Answer at least one question first.');
    if (!p.finishedAt) await this.db.preps.updateOne({ _id: id, userId }, { $set: { finishedAt: new Date() } });
    return this.getPrep(userId, id);
  }

  async removePrep(userId: string, id: string) {
    await this.rawPrep(userId, id);
    await this.db.preps.deleteOne({ _id: id, userId });
    return { ok: true };
  }

  /** Topics by average score, weakest first. Only the last answer to each question counts. */
  async weakAreas(userId: string) {
    const preps: any[] = await this.db.preps.find({ userId, 'answers.0': { $exists: true } }).select('questions answers').lean();
    const all = preps.flatMap((p) => latest(p.answers).map((a) => ({ topic: p.questions[a.questionIndex]?.topic ?? 'Other', score: a.score ?? 0 })));
    return practiceSummary(all, all.length).topics.map((t) => ({ topic: t.topic, avgScore: t.score, answered: t.answered }));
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
  @Post('preps/:id/finish')
  finish(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.finish(u.id, id);
  }
  @Delete('preps/:id')
  removePrep(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.removePrep(u.id, id);
  }
  @AgentTask('interview', 'Review a practice answer')
  @Post('preps/:id/answers')
  answer(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(mockAnswerSchema)) b: z.infer<typeof mockAnswerSchema>) {
    return this.svc.answer(u.id, id, b);
  }
  @Get(':id/calendar')
  async calendar(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.calendar(u.id, id);
    res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
    return new StreamableFile(f.buf);
  }
  @Get(':id')
  detail(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.detail(u.id, id);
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
