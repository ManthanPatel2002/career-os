import { Body, Controller, Get, Injectable, Logger, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import { MATCH_ALGORITHM_VERSION, computeMatch, cosine, extractRequirements, extractSalary, type MatchProfileInput, type MatchWeights } from '@careeros/shared';
import { jobExtractionPrompt, jobExtractionSchema } from '@careeros/ai';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, oid, paged, TokenScope } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AiModule, AiService, LOCAL_EMBEDDING_MODEL } from '../ai/ai';
import { ProfileModule, ProfileService } from '../profile/profile';
import { hashingEmbedding } from '@careeros/ai';

@Injectable()
export class MatchingService {
  private readonly logger = new Logger('Matching');
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly ai: AiService,
  ) {}

  private weightsHash(w: MatchWeights) {
    return createHash('md5').update(JSON.stringify(w) + MATCH_ALGORITHM_VERSION).digest('hex').slice(0, 10);
  }

  /** Stated pay, read again on scoring: the source's own field comes first, and stored values may predate the current parser. */
  private pay(job: any) {
    return extractSalary(`${job.salaryText ?? ''}\n${(job.description ?? '').slice(0, 6000)}`);
  }

  /** Score one job. Deterministic; similarity uses local hashing embeddings (no network). */
  scoreJob(profile: MatchProfileInput, job: any, weights: MatchWeights) {
    const requirements = { ...(job.requirements ?? extractRequirements(job.title, job.description ?? '')), salary: this.pay(job) };
    const sim = (a: string, b: string) => Math.max(0, cosine(hashingEmbedding(a), hashingEmbedding(b)));
    return computeMatch(
      profile,
      { title: job.title, description: job.description ?? '', locationTier: job.locationTier ?? 0, workMode: job.workMode ?? 'unknown', indiaEligible: job.indiaEligible ?? false, requirements },
      weights,
      sim,
    );
  }

  async matchJobs(userId: string, jobIds?: string[], opts: { force?: boolean } = {}) {
    const profile = await this.profile.matchInput(userId);
    const weights = await this.ai.weights(userId);
    const wh = this.weightsHash(weights);
    const q: Record<string, unknown> = { userId, hidden: { $ne: true } };
    if (jobIds) q._id = { $in: jobIds };
    const jobs: any[] = await this.db.jobs.find(q).sort({ firstSeenAt: -1 }).limit(jobIds ? 500 : 2000).lean();
    const existing = new Map((await this.db.matches.find({ userId, jobId: { $in: jobs.map((j) => j._id) } }).select('jobId profileVersion weightsHash').lean()).map((m: any) => [String(m.jobId), m]));
    let computed = 0;
    const results: Array<{ jobId: string; score: number }> = [];
    for (const job of jobs) {
      const prev: any = existing.get(String(job._id));
      if (!opts.force && prev && prev.profileVersion === profile.profileVersion && prev.weightsHash === wh) continue;
      const result = this.scoreJob(profile, job, weights);
      await this.db.matches.updateOne(
        { userId, jobId: job._id },
        { $set: { score: result.score, result, profileVersion: profile.profileVersion, weightsHash: wh, computedAt: new Date() }, $unset: prev ? { narrative: 1 } : {} },
        { upsert: true },
      );
      const pay = this.pay(job);
      if ((['min', 'max', 'currency', 'period'] as const).some((k) => (pay?.[k] ?? null) !== (job.salary?.[k] ?? null))) await this.db.jobs.updateOne({ _id: job._id }, { $set: { salary: pay } });
      computed++;
      results.push({ jobId: String(job._id), score: result.score });
    }
    return { computed, total: jobs.length, results };
  }

  async get(userId: string, jobId: string) {
    let m: any = await this.db.matches.findOne({ userId, jobId }).lean();
    if (!m) {
      await this.matchJobs(userId, [jobId], { force: true });
      m = await this.db.matches.findOne({ userId, jobId }).lean();
    }
    if (!m) throw new NotFoundException('Job not found');
    return m;
  }

  /** Optional AI refinement of the job's requirements (LLM extracts, deterministic code scores). */
  async refineRequirements(userId: string, jobId: string) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    const base = extractRequirements(job.title, job.description ?? '');
    const { data } = await this.ai.structured(userId, { task: 'job_extraction', messages: jobExtractionPrompt(job.title, job.description ?? ''), containsPersonalData: false, temperature: 0 }, jobExtractionSchema);
    const merged = {
      ...base,
      requiredSkills: [...new Set([...base.requiredSkills, ...data.requiredSkills])],
      preferredSkills: [...new Set([...base.preferredSkills, ...data.preferredSkills])].filter((s) => !base.requiredSkills.includes(s)),
      minYears: base.minYears ?? data.minYears ?? null,
      maxYears: base.maxYears ?? data.maxYears ?? null,
      seniority: base.seniority ?? data.seniority ?? null,
      responsibilities: data.responsibilities.length ? data.responsibilities : base.responsibilities,
      method: 'llm+deterministic' as const,
    };
    await this.db.jobs.updateOne({ _id: jobId }, { $set: { requirements: merged } });
    await this.matchJobs(userId, [jobId], { force: true });
    return this.get(userId, jobId);
  }

  /** Optional narrative explanation. Never changes the numeric score. */
  async explain(userId: string, jobId: string) {
    const m: any = await this.get(userId, jobId);
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    const { text: profileText } = await this.profile.profileBlock(userId);
    const r = m.result;
    const res = await this.ai.chat(userId, {
      task: 'match_explanation',
      containsPersonalData: true,
      temperature: 0.3,
      maxTokens: 500,
      messages: [
        { role: 'system', content: 'You explain a job-match result to the candidate in 4-6 short bullet points. Use only the data given. The score is a profile-fit indicator, not a hiring probability; do not restate it as a probability. Never invent experience.' },
        { role: 'user', content: `Job: ${job.title} at ${job.company ?? 'unknown'} (${job.location ?? 'n/a'})\nScore: ${r.score}/100\nFactors: ${r.factors.map((f: any) => `${f.label} ${Math.round(f.score * 100)}% (${f.detail})`).join('; ')}\nMatched: ${r.matchedSkills.join(', ')}\nMissing: ${r.missingSkills.join(', ')}\nConcerns: ${r.concerns.join(' ')}\n\n<VERIFIED_PROFILE>\n${profileText.slice(0, 5000)}\n</VERIFIED_PROFILE>` },
      ],
    });
    await this.db.matches.updateOne({ _id: m._id }, { narrative: res.text, narrativeProviderId: res.providerId });
    return { narrative: res.text, providerId: res.providerId };
  }

  async list(userId: string, q: { page: number; limit: number; minScore?: number; tier?: number }) {
    const match: Record<string, unknown> = { userId: oid(userId), ...(q.minScore != null ? { score: { $gte: q.minScore } } : {}) };
    const pipeline: any[] = [
      { $match: match },
      { $lookup: { from: 'jobs', localField: 'jobId', foreignField: '_id', as: 'job' } },
      { $unwind: '$job' },
      { $match: { 'job.hidden': { $ne: true }, 'job.status': { $nin: ['expired', 'closed'] }, ...(q.tier != null ? { 'job.locationTier': q.tier } : {}) } },
    ];
    const [rows, count] = await Promise.all([
      this.db.matches.aggregate([...pipeline, { $sort: { score: -1, 'job.postedAt': -1 } }, { $skip: (q.page - 1) * q.limit }, { $limit: q.limit }, { $project: { 'job.description': 0 } }]),
      this.db.matches.aggregate([...pipeline, { $count: 'n' }]),
    ]);
    return paged(rows, count[0]?.n ?? 0, q.page, q.limit);
  }

  async distribution(userId: string) {
    const rows = await this.db.matches.aggregate([
      { $match: { userId: oid(userId) } },
      { $bucket: { groupBy: '$score', boundaries: [0, 40, 50, 60, 70, 80, 90, 101], default: 'other', output: { count: { $sum: 1 } } } },
    ]);
    const labels: Record<string, string> = { '0': '0-39', '40': '40-49', '50': '50-59', '60': '60-69', '70': '70-79', '80': '80-89', '90': '90-100' };
    return rows.map((r: any) => ({ range: labels[String(r._id)] ?? String(r._id), count: r.count }));
  }

  /** Aggregate skill gaps across good-fit jobs. */
  async skillGaps(userId: string, minScore = 50) {
    const rows = await this.db.matches.aggregate([
      { $match: { userId: oid(userId), score: { $gte: minScore } } },
      { $project: { missing: '$result.missingSkills' } },
      { $unwind: '$missing' },
      { $group: { _id: '$missing', jobs: { $sum: 1 } } },
      { $sort: { jobs: -1 } },
      { $limit: 25 },
    ]);
    return rows.map((r: any) => ({ skill: r._id, jobs: r.jobs }));
  }
}

const listSchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), minScore: z.coerce.number().min(0).max(100).optional(), tier: z.coerce.number().int().min(0).max(6).optional() });
const recomputeSchema = z.object({ force: z.boolean().default(false) });

@ApiTags('job-matches')
@Controller('job-matches')
export class MatchingController {
  constructor(private readonly svc: MatchingService) {}
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listSchema)) q: z.infer<typeof listSchema>) {
    return this.svc.list(u.id, q);
  }
  @Get('distribution')
  distribution(@CurrentUser() u: AuthUser) {
    return this.svc.distribution(u.id);
  }
  @TokenScope('read')
  @Get('skill-gaps')
  gaps(@CurrentUser() u: AuthUser) {
    return this.svc.skillGaps(u.id);
  }
  @TokenScope('prepare')
  @Post('recompute')
  recompute(@CurrentUser() u: AuthUser, @Body(new ZodPipe(recomputeSchema)) body: z.infer<typeof recomputeSchema>) {
    return this.svc.matchJobs(u.id, undefined, { force: body.force });
  }
  @TokenScope('read')
  @Get(':jobId')
  get(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @TokenScope('prepare')
  @Post(':jobId/explain')
  explain(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) id: string) {
    return this.svc.explain(u.id, id);
  }
  @Post(':jobId/refine')
  refine(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) id: string) {
    return this.svc.refineRequirements(u.id, id);
  }
}

@Module({ imports: [ProfileModule, AiModule], providers: [MatchingService], controllers: [MatchingController], exports: [MatchingService] })
export class MatchingModule {}

export { LOCAL_EMBEDDING_MODEL };
