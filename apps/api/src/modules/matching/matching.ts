import { BadRequestException, Body, Controller, Get, Injectable, Logger, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import { MATCH_ALGORITHM_VERSION, REQUIREMENTS_VERSION, applicationStrategy, cosine, extractRequirements, extractSalary, extractSkills, jobQuality, keywordMatch, resumeWords, matchListing, matchPost, postFacts, questionsToClarify, requirementsFrom, similarSkills, skillEvidence, skillKey, wordingFlags, type EvidenceSource, type MatchProfileInput, type MatchWeights, type Salary } from '@careeros/shared';
import { jobExtractionPrompt, jobExtractionSchema, matchExplanationPrompt } from '@careeros/ai';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, oid, paged, TokenScope } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AiModule, AiService, LOCAL_EMBEDDING_MODEL } from '../ai/ai';
import { EvidenceModule, EvidenceService } from '../evidence/evidence';
import { ProfileModule, ProfileService } from '../profile/profile';
import { ResumeModule } from '../resume/resume.module';
import { ResumeService } from '../resume/resume';
import { applyEmailFrom } from '@careeros/integrations';
import { hashingEmbedding } from '@careeros/ai';

/** An opening read from a post, with its details as facts. */
/** A new reading keeps what you corrected. */
const withYourCorrections = (req: any, list: any[] = []) => {
  const gone = list.filter((c) => c.field === 'skill').map((c) => c.skill.toLowerCase());
  const years = list.find((c) => c.field === 'years');
  const left = (xs: string[] = []) => xs.filter((s) => !gone.includes(s.toLowerCase()));
  return { ...req, requiredSkills: left(req.requiredSkills), preferredSkills: left(req.preferredSkills), ...(years ? { minYears: years.value?.min ?? null, maxYears: years.value?.max ?? null } : {}) };
};
const fromPost = (job: any): boolean => job.origin === 'post' && !!job.facts?.title;

@Injectable()
export class MatchingService {
  private readonly logger = new Logger('Matching');
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly ai: AiService,
    private readonly evidence: EvidenceService,
    private readonly resumes: ResumeService,
  ) {}

  private weightsHash(w: MatchWeights) {
    return createHash('md5').update(JSON.stringify(w) + MATCH_ALGORITHM_VERSION).digest('hex').slice(0, 10);
  }

  /** Stated pay, read again on scoring: the source's own field comes first, and stored values may predate the current parser. */
  private pay(job: any): Salary | null {
    if (fromPost(job)) return job.facts.pay?.value ?? null;
    if (job.corrections?.some((c: any) => c.field === 'pay')) return job.salary ?? null;
    return extractSalary(`${job.salaryText ?? ''}\n${(job.description ?? '').slice(0, 6000)}`);
  }

  /** Requirements read by an older version of the extractor are read again. Those refined by AI are kept. */
  private async refreshReading(job: any) {
    if (fromPost(job)) return void (job.requirements = requirementsFrom(job.facts));
    if (job.requirements && (job.requirements.version ?? 1) >= REQUIREMENTS_VERSION && job.wordingWarnings) return;
    const refined = String(job.requirements?.method ?? '').startsWith('llm');
    const now = extractRequirements(job.title, job.description ?? '', job.company);
    // Skills that stand only in the title were counted as asked for until version 3.
    const inText = (list: string[] = []) => list.filter((s) => !now.titleSkills?.includes(s));
    job.requirements = refined ? { ...job.requirements, requiredSkills: inText(job.requirements.requiredSkills), preferredSkills: inText(job.requirements.preferredSkills), titleSkills: now.titleSkills, version: REQUIREMENTS_VERSION } : now;
    job.requirements = withYourCorrections(job.requirements, job.corrections);
    job.wordingWarnings = wordingFlags(job.description ?? '').map((f) => f.key);
    await this.db.jobs.updateOne({ _id: job._id }, { $set: { requirements: job.requirements, wordingWarnings: job.wordingWarnings } });
  }

  /** After an update: score again the jobs whose match came from an older version of the rules. */
  async refreshOutdated() {
    const old = { 'result.algorithmVersion': { $ne: MATCH_ALGORITHM_VERSION } };
    let computed = 0;
    for (const u of (await this.db.matches.distinct('userId', old)) as unknown[]) {
      // Hidden openings are scored again when you show them. The rest goes in parts, each only once.
      for (let after: unknown = null; ; ) {
        const rows: any[] = await this.db.matches.find({ userId: u, ...old, ...(after ? { _id: { $gt: after } } : {}) }).sort({ _id: 1 }).limit(500).select('jobId').lean();
        if (!rows.length) break;
        after = rows.at(-1)!._id;
        computed += (await this.matchJobs(String(u), rows.map((r) => String(r.jobId)), { force: true })).computed;
      }
    }
    if (computed) this.logger.log(`Scored ${computed} jobs again with ${MATCH_ALGORITHM_VERSION}`);
    return computed;
  }

  /** Score one job. Deterministic; similarity uses local hashing embeddings (no network). */
  scoreJob(profile: MatchProfileInput, job: any, weights: MatchWeights) {
    const requirements = { ...(job.requirements ?? extractRequirements(job.title, job.description ?? '', job.company)), salary: this.pay(job) };
    const sim = (a: string, b: string) => Math.max(0, cosine(hashingEmbedding(a), hashingEmbedding(b)));
    const input = { title: job.title, description: job.description ?? '', locationTier: job.locationTier ?? 0, workMode: job.workMode ?? 'unknown', indiaEligible: job.indiaEligible ?? false, requirements };
    // Only what the text says counts, and with too little there is no score at all.
    return fromPost(job) ? matchPost(profile, input, job.facts, weights, sim) : matchListing(profile, { ...input, company: job.company }, weights, sim);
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
    const results: Array<{ jobId: string; score: number | null }> = [];
    for (const job of jobs) {
      const prev: any = existing.get(String(job._id));
      if (!opts.force && prev && prev.profileVersion === profile.profileVersion && prev.weightsHash === wh) continue;
      await this.refreshReading(job);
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

  /** The match of an opening that is not saved yet. */
  async preview(userId: string, job: any) {
    return this.scoreJob(await this.profile.matchInput(userId), job, await this.ai.weights(userId));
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

  /** Beyond the score: how complete and checkable the listing is, what the post says, what to ask, and how to approach it. */
  async insights(userId: string, jobId: string) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    await this.refreshReading(job);
    const m = await this.get(userId, jobId);
    const [similar, company, contacts, applied, vault, prefs, mine, sources, resumes] = await Promise.all([
      job.companyNorm ? this.db.jobs.countDocuments({ userId, _id: { $ne: job._id }, companyNorm: job.companyNorm, title: job.title, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } }) : 0,
      job.companyNorm ? (this.db.companies.findOne({ userId, $or: [{ companyNorm: job.companyNorm }, { aliasNorms: job.companyNorm }] }).select('website').lean() as Promise<any>) : null,
      job.companyNorm ? (this.db.recruiters.find({ userId, companyNorm: job.companyNorm, deletedAt: null, status: { $ne: 'do_not_contact' } }).select('name').limit(3).lean() as Promise<any[]>) : [],
      this.db.applications.exists({ userId, jobId, deletedAt: null, status: { $in: ['applied', 'assessment', 'interview', 'offer', 'rejected'] } }),
      this.profile.usableAchievements(userId),
      this.profile.locationPrefs(userId),
      this.profile.matchInput(userId),
      this.evidence.sources(userId),
      this.db.resumes.find({ userId, kind: 'version', deletedAt: null, archivedAt: null, $or: [{ jobId: job._id }, { jobId: null }] }).select('name status isDefault jobId content facts updatedAt').sort({ updatedAt: -1 }).limit(20).lean() as Promise<any[]>,
    ]);
    const description: string = job.description ?? '';
    const req = job.requirements;
    const salary = this.pay(job);
    const manual = !!job.importedManually;
    const quality = jobQuality({
      title: job.title, company: job.company ?? null, location: job.location ?? null, description, requirements: req, salary, postedAt: job.postedAt ?? null, expiresAt: job.expiresAt ?? null, status: job.status ?? null,
      lastConfirmedAt: manual ? null : (job.lastVerifiedAt ?? job.lastSeenAt ?? null), importedManually: manual, url: job.url ?? null, applyUrl: job.applyUrl ?? null,
      sources: [...new Set<string>([job.source, ...(job.sources ?? []).map((s: any) => s.source)])], companyWebsite: company?.website ?? null, similar,
    });
    const facts = postFacts(description);
    const wanted = new Map<string, string>([...req.preferredSkills, ...req.requiredSkills].map((s: string) => [skillKey(s), s]));
    const achievements = vault
      .map((a) => {
        const own: string[] = [...(a.skills ?? []), ...extractSkills([a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n'))];
        return { id: String(a._id), title: a.title as string, skills: [...new Set(own.map((s) => wanted.get(skillKey(s))).filter((s): s is string => !!s))] };
      })
      .filter((a) => a.skills.length)
      .sort((a, b) => b.skills.length - a.skills.length)
      .slice(0, 3);
    const r = m.result;
    const owned = new Set(mine.skills.filter((s) => s.verified).map((s) => skillKey(s.name)));
    const state = (key: string) => quality.signals.find((s) => s.key === key)?.state;
    const projects = (r.relevantProjects ?? []).filter((p: any) => p.sharedSkills.length).map((p: any) => ({ name: p.name, skills: p.sharedSkills }));
    const wantedSkills = [...req.requiredSkills, ...req.preferredSkills] as string[];
    // The version made for this job comes first, then your default, then an approved one, then the newest.
    const best = resumes.map((v) => ({ v, rank: (String(v.jobId ?? '') === jobId ? 8 : 0) + (v.isDefault ? 4 : 0) + (v.status === 'approved' ? 2 : 0) })).sort((a, b) => b.rank - a.rank)[0]?.v;
    // The words on the page, as it would be exported. Contact lines are left out: a GitHub link is not a skill.
    const page = best?.content ? await this.resumes.buildDocument(userId, best) : null;
    return {
      quality,
      facts,
      achievements,
      requirements: this.requirements(job, r, mine, sources),
      resume: best ? { id: String(best._id), name: best.name, status: best.status, forThisJob: String(best.jobId ?? '') === jobId, ...keywordMatch(page && resumeWords(page), wantedSkills) } : null,
      apply: { url: job.applyUrl ?? job.url ?? null, ...(applyEmailFrom(job) ?? { email: null, from: null }) },
      questions: questionsToClarify({ salary, workMode: job.workMode ?? 'unknown', eligible: !!job.indiaEligible, homeCountry: prefs.homeCountry.name, employmentType: job.employmentType ?? 'unknown', minYears: req.minYears ?? null, responsibilities: req.responsibilities ?? [], missingSkills: r.missingSkills ?? [], facts, employerKnown: !!job.company }),
      strategy: applicationStrategy({
        score: m.score, closed: ['expired', 'closed'].includes(job.status), company: job.company ?? null, employerDirect: state('employer') === 'good', wordingWarning: state('wording') === 'warn',
        age: job.postedAt ? Math.floor((Date.now() - +new Date(job.postedAt)) / 86400_000) : null,
        lead: [...achievements.map((a) => ({ name: a.title, skills: a.skills })), ...projects],
        missing: (r.missingSkills ?? []).map((skill: string) => ({ skill, similarOwned: similarSkills(skill).filter((s) => owned.has(skillKey(s))) })),
        contacts: contacts.map((c) => ({ id: String(c._id), name: c.name })), applied: !!applied,
      }),
    };
  }

  /** What the post asks for, one line each, with what your confirmed records say about it. */
  private requirements(job: any, r: any, mine: Awaited<ReturnType<ProfileService['matchInput']>>, sources: EvidenceSource[]) {
    const req = job.requirements;
    const owned = new Map(mine.skills.map((s) => [skillKey(s.name), s]));
    const words: Record<string, [string, string]> = { experience: ['role', 'roles'], project: ['project', 'projects'], achievement: ['achievement', 'achievements'], github: ['repository', 'repositories'], certification: ['certificate', 'certificates'], document: ['document', 'documents'] };
    const line = (name: string, need: 'required' | 'preferred') => {
      const have = owned.get(skillKey(name));
      const refs = skillEvidence(name, sources).refs;
      const by = Object.entries(words).map(([k, w]) => ({ n: refs.filter((x) => x.kind === k).length, w })).filter((x) => x.n).map((x) => `${x.n} ${x.w[x.n === 1 ? 0 : 1]}`);
      const near = have ? [] : similarSkills(name).filter((s) => owned.get(skillKey(s))?.verified);
      const state = have ? (have.verified ? 'yes' : 'unconfirmed') : refs.length ? 'unlisted' : 'no';
      const evidence = by.length ? `Shown in ${by.slice(0, 2).join(' and ')}` : have ? (have.verified ? 'On your profile, no work shows it yet' : 'On your profile, not confirmed') : near.length ? `Not on your profile; you have ${near.slice(0, 2).join(' and ')}` : 'Not on your profile';
      return { kind: 'skill', name, need, state, evidence, ref: refs[0]?.label ?? null };
    };
    const out: Array<{ kind: string; name: string; need: 'required' | 'preferred'; state: string; evidence: string; ref: string | null }> = [];
    if (req.minYears != null) out.push({ kind: 'years', name: `${req.minYears}${req.maxYears ? `–${req.maxYears}` : '+'} years of experience`, need: 'required', state: mine.totalYears >= req.minYears ? 'yes' : 'no', evidence: `${mine.totalYears} ${mine.totalYears === 1 ? 'year' : 'years'} on your profile`, ref: null });
    out.push(...(req.requiredSkills as string[]).map((s) => line(s, 'required')), ...(req.preferredSkills as string[]).map((s) => line(s, 'preferred')));
    for (const c of (req.certifications ?? []) as string[]) {
      const hit = mine.certifications.find((m) => m.toLowerCase().includes(c.toLowerCase()));
      out.push({ kind: 'certification', name: c, need: 'required', state: hit ? 'yes' : 'no', evidence: hit ? `Your certificate: ${hit}` : 'No valid certificate on your profile', ref: null });
    }
    if (req.degreeRequired) out.push({ kind: 'degree', name: 'A degree', need: 'required', state: mine.hasDegree ? 'yes' : 'no', evidence: mine.hasDegree ? 'On your profile' : 'Not on your profile', ref: null });
    const place = (r.factors ?? []).find((f: any) => f.key === 'location');
    if (place) out.push({ kind: 'place', name: [job.location, job.workMode && job.workMode !== 'unknown' ? job.workMode : null].filter(Boolean).join(', ') || 'Location', need: 'required', state: place.score >= 0.6 ? 'yes' : 'no', evidence: r.locationCompatibility ?? '', ref: null });
    return out;
  }

  /** Optional AI refinement of the job's requirements (LLM extracts, deterministic code scores). */
  async refineRequirements(userId: string, jobId: string) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    if (fromPost(job)) throw new BadRequestException('The details of a post are read in the Hiring feed, each with its quote. Open the post there and press "Read again".');
    const base = extractRequirements(job.title, job.description ?? '', job.company);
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
    await this.db.jobs.updateOne({ _id: jobId }, { $set: { requirements: withYourCorrections(merged, job.corrections) } });
    await this.matchJobs(userId, [jobId], { force: true });
    return this.get(userId, jobId);
  }

  /** Optional narrative explanation. Never changes the numeric score. */
  async explain(userId: string, jobId: string) {
    const m: any = await this.get(userId, jobId);
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    const p = await this.profile.matchInput(userId);
    // Class "profile without identity": years and skills, no name, employer, place or pay. Details of other parts could name them.
    const profileText = `Experience: ${p.totalYears} years\nSkills: ${p.skills.slice(0, 80).map((k) => k.name).join(', ')}`;
    const r = { ...m.result, factors: m.result.factors.map((f: any) => ({ ...f, detail: ['skills', 'experience'].includes(f.key) ? f.detail : 'no details' })), concerns: [] };
    const res = await this.ai.chat(userId, {
      task: 'match_explanation',
      containsPersonalData: true,
      data: 'profile',
      temperature: 0.3,
      maxTokens: 500,
      messages: matchExplanationPrompt(job, r, profileText),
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
      this.db.matches.aggregate([...pipeline, { $sort: { score: -1, 'job.postedAt': -1, _id: -1 } }, { $skip: (q.page - 1) * q.limit }, { $limit: q.limit }, { $project: { 'job.description': 0 } }]),
      this.db.matches.aggregate([...pipeline, { $count: 'n' }]),
    ]);
    return paged(rows, count[0]?.n ?? 0, q.page, q.limit);
  }

  async distribution(userId: string) {
    const rows = await this.db.matches.aggregate([
      { $match: { userId: oid(userId), score: { $ne: null } } },
      { $bucket: { groupBy: '$score', boundaries: [0, 40, 50, 60, 70, 80, 90, 101], default: 'other', output: { count: { $sum: 1 } } } },
    ]);
    const labels: Record<string, string> = { '0': '0-39', '40': '40-49', '50': '50-59', '60': '60-69', '70': '70-79', '80': '80-89', '90': '90-100' };
    if (!rows.length) return [];
    // Ranges without a job are there with 0, so a gap is visible.
    const by = new Map(rows.map((r: any) => [String(r._id), r.count as number]));
    return Object.entries(labels).map(([k, range]) => ({ range, count: by.get(k) ?? 0 }));
  }

  /** Skills missing most often across good-fit jobs; `of` is how many jobs were counted. */
  async skillGaps(userId: string, minScore = 50) {
    const of = await this.db.matches.countDocuments({ userId, score: { $gte: minScore } });
    const rows = await this.db.matches.aggregate([
      { $match: { userId: oid(userId), score: { $gte: minScore } } },
      { $project: { missing: '$result.missingSkills' } },
      { $unwind: '$missing' },
      { $group: { _id: '$missing', jobs: { $sum: 1 } } },
      { $sort: { jobs: -1, _id: 1 } },
      { $limit: 25 },
    ]);
    return rows.map((r: any) => ({ skill: r._id as string, jobs: r.jobs as number, of }));
  }
}

const listSchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), minScore: z.coerce.number().min(0).max(100).optional(), tier: z.coerce.number().int().min(0).max(8).optional() });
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
  @AgentTask('matching', 'Score jobs')
  @Post('recompute')
  recompute(@CurrentUser() u: AuthUser, @Body(new ZodPipe(recomputeSchema)) body: z.infer<typeof recomputeSchema>) {
    return this.svc.matchJobs(u.id, undefined, { force: body.force });
  }
  @TokenScope('read')
  @Get(':jobId')
  get(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @TokenScope('read')
  @Get(':jobId/insights')
  insights(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) id: string) {
    return this.svc.insights(u.id, id);
  }
  @TokenScope('prepare')
  @AgentTask('matching', 'Explain a match')
  @Post(':jobId/explain')
  explain(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) id: string) {
    return this.svc.explain(u.id, id);
  }
  @AgentTask('job_intelligence', 'Read a job description')
  @Post(':jobId/refine')
  refine(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) id: string) {
    return this.svc.refineRequirements(u.id, id);
  }
}

@Module({ imports: [ProfileModule, AiModule, EvidenceModule, ResumeModule], providers: [MatchingService], controllers: [MatchingController], exports: [MatchingService] })
export class MatchingModule {}

export { LOCAL_EMBEDDING_MODEL };
