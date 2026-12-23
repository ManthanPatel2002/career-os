/**
 * Target companies (v3 M2): a pipeline you control, sourced research notes, and figures counted from your own records
 * (job posts CareerOS has seen, contacts, applications). Companies are joined by normalised name plus the aliases you add.
 *
 * Nothing about a company is guessed. A stage change is suggested, never made for you.
 */
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RESTING_STATUSES, companyKey, companyNextStep, companyResearchSchema, companySchema, companyStageSchema, companyUpdateSchema, extractSalary, formatSalary, interviewAngle, interviewName, postingTrend, skillKey, suggestStage, techFromPosts, type CompanyEvidence, type CompanyInput } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, oid } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule } from '../ai/ai';
import { EvidenceModule, EvidenceService } from '../evidence/evidence';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { ProfileModule, ProfileService } from '../profile/profile';
import { CompanyResearchController, CompanyResearchService } from './research';

const CLOSED = ['expired', 'closed'];
/** Applications that need nothing more. */
const ENDED = ['rejected', 'withdrawn', 'archived'];
/** A company you do not follow yet is suggested after this many fitting roles in this time. */
const SUGGEST_ROLES = 3;
const SUGGEST_DAYS = 60;
/** Statuses that say nothing about being in touch. */
const REACHED = ['contacted', 'replied', 'engaged'];
const condensed = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const normsOf = (c: any): string[] => [c.companyNorm, ...(c.aliasNorms ?? [])];
const count = (xs: Array<string | null | undefined>) => {
  const n: Record<string, number> = {};
  for (const x of xs) if (x) n[x] = (n[x] ?? 0) + 1;
  return n;
};

@Injectable()
export class CompaniesService {
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly audit: AuditService,
    private readonly kb: KnowledgeService,
    private readonly evidence: EvidenceService,
  ) {}

  private async one(userId: string, id: string): Promise<any> {
    const c = await this.db.companies.findOne({ _id: id, userId }).lean();
    if (!c) throw new NotFoundException('Company not found');
    return c;
  }

  /** Records of these companies. A name made only of generic words has no normalised form, so the plain name is matched too. */
  private where(userId: string, cs: any[]) {
    return { userId, $or: [{ companyNorm: { $in: cs.flatMap(normsOf) } }, { company: { $in: cs.flatMap((c) => [c.name, ...(c.aliases ?? [])]) } }] };
  }

  private async load(userId: string, cs: any[]) {
    if (!cs.length) return { jobs: [], scores: new Map<string, number>(), apps: [], contacts: [], boards: [], interviews: [], minScore: 60 };
    const w = this.where(userId, cs);
    const [jobs, apps, contacts, sources, p]: any[] = await Promise.all([
      this.db.jobs.find({ ...w, hidden: { $ne: true } }).select('title company companyNorm status location workMode url postedAt firstSeenAt salary salaryText requirements.requiredSkills requirements.preferredSkills kind').sort({ firstSeenAt: -1 }).limit(3000).lean(),
      this.db.applications.find({ ...w, deletedAt: null }).select('title company companyNorm status appliedAt followUpAt jobId').sort({ updatedAt: -1 }).lean(),
      this.db.recruiters.find({ ...w, deletedAt: null }).select('name role company companyNorm status category lastContactedAt nextFollowUpAt').lean(),
      this.db.sources.find({ userId, enabled: true, 'options.companies': { $type: 'string' } }).select('key options').lean(),
      this.profile.get(userId),
    ]);
    const [matches, interviews]: any[][] = await Promise.all([
      this.db.matches.find({ userId, jobId: { $in: jobs.map((j: any) => j._id) } }).select('jobId score').lean(),
      // An interview can also stand on its own, with only the company's name.
      this.db.interviews.find({ userId, $or: [{ applicationId: { $in: apps.map((a: any) => a._id) } }, { applicationId: null, company: { $nin: [null, ''] } }] }).select('type scheduledAt outcome applicationId company').sort({ scheduledAt: -1 }).limit(1000).lean(),
    ]);
    const boards = sources.flatMap((s: any) => String(s.options.companies).split(',').map((slug) => ({ source: s.key as string, slug: slug.trim() })).filter((b) => b.slug));
    return { jobs, apps, contacts, boards, interviews, scores: new Map<string, number>(matches.map((m) => [String(m.jobId), m.score])), minScore: p?.preferences?.minMatchScore ?? 60 };
  }

  /** Everything recorded about one company, picked out of `load`. */
  private facts(c: any, d: Awaited<ReturnType<CompaniesService['load']>>) {
    const norms = new Set(normsOf(c));
    const names = new Set([c.name, ...(c.aliases ?? [])]);
    const mine = (x: any) => norms.has(x.companyNorm) || names.has(x.company);
    const jobs = d.jobs.filter(mine);
    const open = jobs
      .filter((j: any) => !CLOSED.includes(j.status))
      .map((j: any) => ({ ...j, score: d.scores.get(String(j._id)) ?? null }))
      .sort((a: any, b: any) => (b.score ?? -1) - (a.score ?? -1));
    const apps = d.apps.filter(mine);
    const contacts = d.contacts.filter(mine);
    const slugs = new Set([...names, ...norms].map((n) => condensed(String(n))));
    const board = d.boards.find((b: any) => slugs.has(condensed(b.slug))) ?? null;
    const fitting = open.filter((j: any) => (j.score ?? 0) >= d.minScore);
    const evidence: CompanyEvidence = { researchCount: c.research?.length ?? 0, boardFollowed: !!board, contactsReached: contacts.filter((x: any) => REACHED.includes(x.status) || x.lastContactedAt).length, fittingRoles: fitting.length, applicationStatuses: apps.map((a: any) => a.status) };
    const mineApps = new Set(apps.map((a: any) => String(a._id)));
    const interviews = d.interviews.filter((i: any) => (i.applicationId ? mineApps.has(String(i.applicationId)) : norms.has(companyKey(i.company))));
    const taken = new Set(apps.map((a: any) => String(a.jobId ?? '')));
    const live = apps.filter((a: any) => !ENDED.includes(a.status));
    const best = fitting.find((j: any) => !taken.has(String(j._id)));
    const nextStep = companyNextStep({
      id: String(c._id),
      stage: c.stage,
      interviews: interviews.filter((i: any) => i.scheduledAt && (i.outcome ?? 'pending') === 'pending').map((i: any) => ({ id: String(i._id), name: interviewName(i.type), at: i.scheduledAt })),
      followUps: [
        ...live.filter((a: any) => a.followUpAt).map((a: any) => ({ who: a.title, at: a.followUpAt, href: `/applications/${a._id}` })),
        ...contacts.filter((x: any) => x.nextFollowUpAt && !RESTING_STATUSES.includes(x.status)).map((x: any) => ({ who: x.name, at: x.nextFollowUpAt, href: `/contacts/${x._id}` })),
      ],
      newFindings: c.findings?.length ?? 0,
      role: best ? { id: String(best._id), title: best.title } : null,
      researched: !!(c.research?.length || c.researchRun?.at),
      contacts: contacts.length,
      boardFollowed: !!board,
      applied: live.some((a: any) => a.appliedAt || a.status === 'applied'),
    });
    return { jobs, open, apps, contacts, board, fitting, interviews, taken, nextStep, suggestion: suggestStage(c.stage, evidence) };
  }

  async list(userId: string) {
    const cs: any[] = await this.db.companies.find({ userId }).select('-notes -stageHistory -research.text -brief -researchRun.skipped -findings.text').sort({ updatedAt: -1 }).limit(500).lean();
    const d = await this.load(userId, cs);
    return cs.map(({ research, findings, researchRun, ...c }) => {
      const f = this.facts({ ...c, research, findings, researchRun }, d);
      const stack = techFromPosts(f.jobs.map((j: any) => ({ skills: [...(j.requirements?.requiredSkills ?? []), ...(j.requirements?.preferredSkills ?? [])] })), 3);
      return { ...c, researchCount: research?.length ?? 0, newFindings: findings?.length ?? 0, openRoles: f.open.length, fittingRoles: f.fitting.length, bestMatch: f.open[0]?.score ?? null, contacts: f.contacts.length, applications: f.apps.length, boardFollowed: !!f.board, suggestion: f.suggestion, nextStep: f.nextStep, stack: stack.map((t) => t.skill), postsSeen: f.jobs.length, lookedAt: researchRun?.at ?? c.researchedAt ?? null };
    });
  }

  /**
   * Companies already in your records that are not on the list. `recentFits` counts roles that fit you and were posted in the
   * last 60 days, open or not; from three on, `suggested` is set.
   */
  async suggestions(userId: string, now = new Date()) {
    const known = new Set(((await this.db.companies.find({ userId }).select('companyNorm aliasNorms').lean()) as any[]).flatMap(normsOf));
    const minScore = ((await this.profile.get(userId)) as any)?.preferences?.minMatchScore ?? 60;
    const since = new Date(+now - SUGGEST_DAYS * 86400_000);
    const open = { $not: [{ $in: ['$status', CLOSED] }] };
    const score = { $ifNull: [{ $max: '$m.score' }, -1] };
    const [jobs, apps]: any[][] = await Promise.all([
      this.db.jobs.aggregate([
        { $match: { userId: oid(userId), companyNorm: { $nin: [null, ''] }, hidden: { $ne: true } } },
        { $lookup: { from: 'job_matches', localField: '_id', foreignField: 'jobId', as: 'm' } },
        { $group: { _id: '$companyNorm', name: { $first: '$company' }, openRoles: { $sum: { $cond: [open, 1, 0] } }, bestMatch: { $max: { $cond: [open, score, -1] } }, recentFits: { $sum: { $cond: [{ $and: [{ $gte: [score, minScore] }, { $gte: [{ $ifNull: ['$postedAt', '$firstSeenAt'] }, since] }] }, 1, 0] } } } },
      ]),
      this.db.applications.aggregate([{ $match: { userId: oid(userId), deletedAt: null, companyNorm: { $nin: [null, ''] } } }, { $group: { _id: '$companyNorm', name: { $first: '$company' }, applications: { $sum: 1 } } }]),
    ]);
    const by = new Map<string, { name: string; openRoles: number; bestMatch: number | null; applications: number; recentFits: number }>();
    for (const j of jobs) if (j.openRoles || j.recentFits >= SUGGEST_ROLES) by.set(j._id, { name: j.name, openRoles: j.openRoles, bestMatch: j.bestMatch >= 0 ? j.bestMatch : null, applications: 0, recentFits: j.recentFits });
    for (const a of apps) by.set(a._id, { ...(by.get(a._id) ?? { name: a.name, openRoles: 0, bestMatch: null, recentFits: 0 }), applications: a.applications });
    return [...by.entries()]
      .filter(([k, v]) => !known.has(k) && v.name !== 'Unknown company')
      .map(([, v]) => ({ ...v, suggested: v.recentFits >= SUGGEST_ROLES }))
      .sort((a, b) => b.applications - a.applications || (b.bestMatch ?? -1) - (a.bestMatch ?? -1) || b.openRoles - a.openRoles)
      .slice(0, 40);
  }

  private derived(input: Partial<CompanyInput>) {
    return { ...(input.name ? { companyNorm: companyKey(input.name) } : {}), ...(input.aliases ? { aliasNorms: [...new Set(input.aliases.map(companyKey))] } : {}) };
  }

  private async assertFree(userId: string, norms: string[], exceptId?: string) {
    const dup: any = await this.db.companies.findOne({ userId, ...(exceptId ? { _id: { $ne: exceptId } } : {}), $or: [{ companyNorm: { $in: norms } }, { aliasNorms: { $in: norms } }] }).select('name').lean();
    if (dup) throw new ConflictException({ message: `${dup.name} is already on your list.`, code: 'DUPLICATE_COMPANY', existingId: String(dup._id) });
  }

  async create(userId: string, input: CompanyInput) {
    const d = this.derived(input);
    await this.assertFree(userId, [d.companyNorm!, ...(d.aliasNorms ?? [])]);
    try {
      const doc = await this.db.companies.create({ userId, ...input, ...d, stage: 'interested', stageHistory: [{ to: 'interested', at: new Date() }] });
      await this.audit.log({ userId, action: 'company.create', entity: 'company', entityId: String(doc._id) });
      return doc.toObject();
    } catch (e: any) {
      if (e?.code === 11000) throw new ConflictException({ message: 'This company is already on your list.', code: 'DUPLICATE_COMPANY' });
      throw e;
    }
  }

  async update(userId: string, id: string, input: Partial<CompanyInput>) {
    const cur = await this.one(userId, id);
    const d = this.derived(input);
    if (d.companyNorm || d.aliasNorms) await this.assertFree(userId, [d.companyNorm ?? cur.companyNorm, ...(d.aliasNorms ?? cur.aliasNorms ?? [])], id);
    return this.db.companies.findOneAndUpdate({ _id: id, userId }, { $set: { ...input, ...d } }, { new: true }).lean();
  }

  async setStage(userId: string, id: string, stage: string) {
    const cur = await this.one(userId, id);
    if (cur.stage === stage) return cur;
    const c = await this.db.companies.findOneAndUpdate({ _id: id, userId, stage: cur.stage }, { $set: { stage }, $push: { stageHistory: { from: cur.stage, to: stage, at: new Date() } } }, { new: true }).lean();
    if (!c) throw new ConflictException('This company was changed at the same time. Reload and try again.');
    await this.audit.log({ userId, action: 'company.stage', entity: 'company', entityId: id, meta: { from: cur.stage, to: stage } });
    return c;
  }

  async addResearch(userId: string, id: string, r: z.infer<typeof companyResearchSchema>) {
    const now = new Date();
    const c = await this.db.companies.findOneAndUpdate({ _id: id, userId, 'research.199': { $exists: false } }, { $push: { research: { ...r, sourceUrl: r.sourceUrl || null, recordedAt: now } }, $set: { researchedAt: now } }, { new: true }).lean();
    if (!c) {
      await this.one(userId, id);
      throw new BadRequestException('A company can hold 200 research notes. Delete some first.');
    }
    return c;
  }

  async removeResearch(userId: string, id: string, noteId: string) {
    const c = await this.db.companies.findOneAndUpdate({ _id: id, userId }, { $pull: { research: { _id: noteId } } }, { new: true }).lean();
    if (!c) throw new NotFoundException('Company not found');
    return c;
  }

  async remove(userId: string, id: string) {
    const c = await this.one(userId, id);
    await this.db.companies.deleteOne({ _id: id, userId });
    await this.kb.remove(userId, 'company', id);
    await this.audit.log({ userId, action: 'company.delete', entity: 'company', entityId: id, meta: { name: c.name } });
    return { ok: true };
  }

  private async mySkills(userId: string) {
    const xs: any[] = await this.db.items.find({ userId, type: 'skill', deletedAt: null, verification: { $in: ['verified', 'user'] } }).select('title').lean();
    return new Set(xs.map((s) => skillKey(s.title)));
  }

  private figures(f: ReturnType<CompaniesService['facts']>, skills: Set<string>) {
    const tech = techFromPosts(f.jobs.map((j: any) => ({ skills: [...(j.requirements?.requiredSkills ?? []), ...(j.requirements?.preferredSkills ?? [])] }))).map((t) => ({ ...t, mine: skills.has(skillKey(t.skill)) }));
    const pay = [...new Set(f.open.map((j: any) => extractSalary(j.salaryText ?? '') ?? (j.salary?.currency ? j.salary : null)).filter(Boolean).map(formatSalary))].slice(0, 6);
    const seen = f.jobs.map((j: any) => +new Date(j.postedAt ?? j.firstSeenAt)).filter(Boolean);
    return { postsSeen: f.jobs.length, tech, pay, workModes: count(f.open.map((j: any) => (j.workMode === 'unknown' ? null : j.workMode))), lastPostAt: seen.length ? new Date(Math.max(...seen)) : null };
  }

  async get(userId: string, id: string) {
    const c = await this.one(userId, id);
    const [d, skills, sources] = await Promise.all([this.load(userId, [c]), this.mySkills(userId), this.evidence.sources(userId)]);
    const f = this.facts(c, d);
    const figures = this.figures(f, skills);
    const app = new Map(f.apps.filter((a: any) => a.jobId).map((a: any) => [String(a.jobId), String(a._id)]));
    return {
      ...c,
      openRoles: f.open.slice(0, 50).map(({ requirements: _r, ...j }: any) => ({ ...j, applicationId: app.get(String(j._id)) ?? null, fits: (j.score ?? 0) >= d.minScore })),
      openRoleCount: f.open.length,
      fittingRoles: f.fitting.length,
      applications: f.apps,
      contacts: f.contacts,
      interviews: f.interviews,
      board: f.board,
      suggestion: f.suggestion,
      nextStep: f.nextStep,
      angle: interviewAngle({ notes: c.research ?? [], postsSeen: figures.postsSeen, tech: figures.tech, sources }),
      trend: postingTrend(f.jobs.map((j: any) => j.postedAt ?? j.firstSeenAt)),
      ...figures,
    };
  }

  async compare(userId: string, ids: string[]) {
    const cs: any[] = await this.db.companies.find({ userId, _id: { $in: ids } }).lean();
    if (cs.length !== ids.length) throw new NotFoundException('Company not found');
    const [d, skills] = await Promise.all([this.load(userId, cs), this.mySkills(userId)]);
    return ids.map((id) => {
      const c = cs.find((x) => String(x._id) === id);
      const f = this.facts(c, d);
      const g = this.figures(f, skills);
      return { _id: id, name: c.name, stage: c.stage, industry: c.industry ?? null, size: c.size ?? null, headquarters: c.headquarters ?? null, researchCount: c.research?.length ?? 0, openRoles: f.open.length, fittingRoles: f.fitting.length, bestMatch: f.open[0]?.score ?? null, contacts: f.contacts.length, applications: f.apps.length, ...g, tech: g.tech.slice(0, 10) };
    });
  }
}

const compareQuery = z.object({ ids: z.string().transform((s) => [...new Set(s.split(','))]).pipe(z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(2).max(4)) });

@ApiTags('companies')
@Controller('companies')
export class CompaniesController {
  constructor(private readonly svc: CompaniesService) {}
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Get('suggestions')
  suggestions(@CurrentUser() u: AuthUser) {
    return this.svc.suggestions(u.id);
  }
  @Get('compare')
  compare(@CurrentUser() u: AuthUser, @Query(new ZodPipe(compareQuery)) q: z.infer<typeof compareQuery>) {
    return this.svc.compare(u.id, q.ids);
  }
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(companySchema)) b: CompanyInput) {
    return this.svc.create(u.id, b);
  }
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(companyUpdateSchema)) b: Partial<CompanyInput>) {
    return this.svc.update(u.id, id, b);
  }
  @Post(':id/stage')
  stage(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(companyStageSchema)) b: z.infer<typeof companyStageSchema>) {
    return this.svc.setStage(u.id, id, b.stage);
  }
  @Post(':id/research')
  research(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(companyResearchSchema)) b: z.infer<typeof companyResearchSchema>) {
    return this.svc.addResearch(u.id, id, b);
  }
  @Delete(':id/research/:noteId')
  removeResearch(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('noteId', ObjectIdPipe) noteId: string) {
    return this.svc.removeResearch(u.id, id, noteId);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

@Module({ imports: [AiModule, EvidenceModule, KnowledgeModule, ProfileModule], providers: [CompaniesService, CompanyResearchService], controllers: [CompaniesController, CompanyResearchController], exports: [CompaniesService, CompanyResearchService] })
export class CompaniesModule {}
