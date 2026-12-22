/**
 * Skill intelligence (v3 M3): what your target roles ask for, counted from the job posts CareerOS has saved,
 * and how your confirmed skills compare. Read-only: nothing here changes the profile.
 */
import { BadRequestException, Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { isTechnicalSkill, extractSkills, fieldsFor, inField, isRole, MIN_SAMPLE, needsRefresh, relatedSkills, risingSkills, roleDemand, roleGap, roleTokens, skillCategory, skillKey, type MySkill, type RolePost } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, TokenScope, ZodPipe } from '../../common/common';
import { DbService } from '../../database/database.module';
import { EvidenceModule, EvidenceService } from '../evidence/evidence';
import { ProfileModule, ProfileService, TRUSTED } from '../profile/profile';

const gapSchema = z.object({ role: z.string().trim().min(2, 'Name a role').max(80) });

type Post = RolePost & { id: string };

@Injectable()
export class SkillIntelligenceService {
  constructor(
    private readonly db: DbService,
    private readonly evidence: EvidenceService,
    private readonly profile: ProfileService,
  ) {}

  /** Posts seen in the last year. Closed ones count too: they still show what employers asked for. */
  private async posts(userId: string): Promise<Post[]> {
    const jobs: any[] = await this.db.jobs
      .find({ userId, hidden: { $ne: true }, kind: { $ne: 'freelance' }, firstSeenAt: { $gte: new Date(Date.now() - 365 * 86400_000) } })
      .select('title company postedAt requirements.requiredSkills requirements.preferredSkills requirements.minYears')
      .sort({ firstSeenAt: -1 })
      .limit(5000)
      .lean();
    return jobs.map((j) => ({ id: String(j._id), title: j.title, company: j.company ?? null, postedAt: j.postedAt ?? null, requiredSkills: j.requirements?.requiredSkills ?? [], preferredSkills: j.requirements?.preferredSkills ?? [], minYears: j.requirements?.minYears ?? null }));
  }

  /** The user's target titles, with spelling variants of one role listed once. */
  private async targets(userId: string): Promise<string[]> {
    const p: any = await this.profile.get(userId);
    const titles: string[] = p.preferences?.jobTitles?.length ? p.preferences.jobTitles : [p.headline].filter(Boolean);
    const seen = new Set<string>();
    return titles.filter((t) => {
      const r = roleTokens(t);
      const key = `${[...r.words].sort().join(' ')}|${r.maker}`;
      return !seen.has(key) && !!seen.add(key);
    });
  }

  private async mine(userId: string) {
    const { skills } = await this.evidence.skills(userId);
    return skills.map((s) => ({ ...s, confirmed: TRUSTED.includes(s.verification) && s.verification !== 'extracted' })) as Array<(typeof skills)[number] & MySkill>;
  }

  async roles(userId: string) {
    const [titles, posts] = await Promise.all([this.targets(userId), this.posts(userId)]);
    return titles.map((role) => {
      const d = roleDemand(posts.filter((p) => isRole(p.title, role)));
      return { role, posts: d.posts, employers: d.employers };
    });
  }

  /** Open posts per target role and how many of them match well. One post can count for more than one role. */
  async matchesByRole(userId: string, minScore: number) {
    const [titles, jobs, good]: [string[], any[], any[]] = await Promise.all([
      this.targets(userId),
      this.db.jobs.find({ userId, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } }).select('title').lean(),
      this.db.matches.find({ userId, score: { $gte: minScore } }).select('jobId').lean(),
    ]);
    const strong = new Set(good.map((m) => String(m.jobId)));
    return titles
      .map((role) => {
        const posts = jobs.filter((j) => isRole(j.title, role));
        return { role, open: posts.length, strong: posts.filter((j) => strong.has(String(j._id))).length };
      })
      .sort((a, b) => b.strong - a.strong || b.open - a.open);
  }

  async gap(userId: string, role: string) {
    const r = roleTokens(role);
    if (!r.words.size && !r.maker) throw new BadRequestException('Name the role itself, for example “Data Analyst”.');
    const [posts, mine, learning]: [Post[], Awaited<ReturnType<typeof this.mine>>, any[]] = await Promise.all([this.posts(userId), this.mine(userId), this.db.learning.find({ userId, deletedAt: null, status: { $in: ['planned', 'in_progress'] } }).select('title skills status').lean() as Promise<any[]>]);
    const learningBy = (skill: string) => {
      const l = learning.find((x) => (x.skills ?? []).some((k: string) => skillKey(k) === skillKey(skill)));
      return l ? { id: String(l._id), title: l.title, status: l.status } : null;
    };
    const matching = posts.filter((p) => isRole(p.title, role));
    const shown = new Set<string>();
    const examples = matching.filter((p) => !p.company || (!shown.has(p.company) && !!shown.add(p.company))).slice(0, 6);
    const g = roleGap(matching, mine);
    return { role, ...g, rows: g.rows.map((x) => ({ ...x, learning: learningBy(x.skill) })), examples: examples.map((p) => ({ id: p.id, title: p.title, company: p.company })) };
  }

  /** Saved posts that are for this role. */
  async postIds(userId: string, role: string): Promise<string[]> {
    return (await this.posts(userId)).filter((p) => isRole(p.title, role)).map((p) => p.id);
  }

  /** Every profile skill with its evidence, your own rating, recency, and how many target-role employers name it. */
  async matrix(userId: string) {
    const [mine, posts, targets] = await Promise.all([this.mine(userId), this.posts(userId), this.targets(userId)]);
    const demand = roleDemand(posts.filter((p) => targets.some((t) => isRole(p.title, t))), 500);
    const asked = new Map(demand.skills.map((s) => [skillKey(s.skill), s.employers]));
    const owned = new Set(mine.map((s) => skillKey(s.name)));
    return {
      employers: demand.employers,
      targets,
      skills: mine.map((s) => ({ technical: isTechnicalSkill(s.name, s.category), kinds: new Set(s.refs.map((r) => r.kind)).size, by: Object.fromEntries([...new Set(s.refs.map((r) => r.kind))].map((k) => [k, s.refs.filter((r) => r.kind === k).length])), backedBy: s.refs.slice(0, 6), spanMonths: s.spanMonths, unconfirmed: s.unconfirmed.map((r: { label: string }) => r.label), id: s.id, name: s.name, category: s.category, strength: s.strength, proficiency: s.proficiency, lastUsed: s.lastUsed, confirmed: s.confirmed, refresh: needsRefresh(s.lastUsed), employers: asked.get(skillKey(s.name)) ?? 0, related: relatedSkills(s.name).filter((x) => owned.has(skillKey(x))) })),
    };
  }

  /** Skills that your confirmed records or your newest resume name and your profile does not list. The user picks which to add. */
  async found(userId: string) {
    const [mine, sources, resume]: [any[], Awaited<ReturnType<EvidenceService['sources']>>, any] = await Promise.all([
      this.db.items.find({ userId, deletedAt: null, type: 'skill' }).select('title').lean(),
      this.evidence.sources(userId),
      this.db.resumes.findOne({ userId, kind: 'upload', deletedAt: null, extractedText: { $nin: [null, ''] } }).select('name extractedText').sort({ createdAt: -1 }).lean(),
    ]);
    const have = new Set(mine.map((s) => skillKey(s.title)));
    const out = new Map<string, { name: string; category: string; places: string[] }>();
    const add = (name: string, place: string) => {
      const k = skillKey(name);
      if (have.has(k)) return;
      const row = out.get(k) ?? { name, category: skillCategory(name) ?? 'Other', places: [] };
      if (row.places.length < 4 && !row.places.includes(place)) row.places.push(place);
      out.set(k, row);
    };
    if (resume) for (const s of extractSkills(resume.extractedText)) add(s, resume.name);
    for (const s of sources) for (const k of new Set([...s.skills, ...extractSkills(s.text)])) add(k, s.label);
    return { resume: resume?.name ?? null, skills: [...out.values()].sort((a, b) => b.places.length - a.places.length || a.name.localeCompare(b.name)).slice(0, 80) };
  }

  /** Skills that at least one in ten employers of your target roles names. Null while there are too few posts to say. */
  async targetDemand(userId: string): Promise<{ skills: string[]; posts: number } | null> {
    const [posts, targets] = await Promise.all([this.posts(userId), this.targets(userId)]);
    const d = roleDemand(posts.filter((p) => targets.some((t) => isRole(p.title, t))), 500);
    if (d.employers < MIN_SAMPLE) return null;
    return { posts: d.posts, skills: d.skills.filter((s) => s.employers >= Math.max(2, d.employers * 0.1)).map((s) => s.skill) };
  }

  /** Skills more employers in your fields name now than before. Says so when there is too little data. */
  async rising(userId: string) {
    const [posts, targets, p, mine] = await Promise.all([this.posts(userId), this.targets(userId), this.profile.get(userId) as Promise<any>, this.mine(userId)]);
    const fields = fieldsFor(targets, p.preferences?.careerFields ?? []);
    const r = risingSkills(fields.length ? posts.filter((x) => fields.some((f) => inField(f, x.title))) : posts);
    const have = new Set(mine.map((s) => skillKey(s.name)));
    return { ...r, fields: fields.map((f) => f.label), rising: r.rising.map((x) => ({ ...x, inProfile: have.has(skillKey(x.skill)) })) };
  }
}

@ApiTags('skill-intelligence')
@Controller('skill-intelligence')
export class SkillIntelligenceController {
  constructor(private readonly svc: SkillIntelligenceService) {}
  @TokenScope('read')
  @Get('roles')
  roles(@CurrentUser() u: AuthUser) {
    return this.svc.roles(u.id);
  }
  @TokenScope('read')
  @Get('gap')
  gap(@CurrentUser() u: AuthUser, @Query(new ZodPipe(gapSchema)) q: z.infer<typeof gapSchema>) {
    return this.svc.gap(u.id, q.role);
  }
  @TokenScope('read')
  @Get('matrix')
  matrix(@CurrentUser() u: AuthUser) {
    return this.svc.matrix(u.id);
  }
  @Get('found')
  found(@CurrentUser() u: AuthUser) {
    return this.svc.found(u.id);
  }
  @TokenScope('read')
  @Get('rising')
  rising(@CurrentUser() u: AuthUser) {
    return this.svc.rising(u.id);
  }
}

@Module({ imports: [EvidenceModule, ProfileModule], providers: [SkillIntelligenceService], controllers: [SkillIntelligenceController], exports: [SkillIntelligenceService] })
export class SkillIntelligenceModule {}
