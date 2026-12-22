/**
 * Evidence Vault (v3 M1): achievements as STAR records backed by evidence, what supports each skill, and the career timeline.
 *
 * Rules:
 *  - A number needs a linked proof or a stated basis. Without one the record stays a draft.
 *  - New records are private. Only "ready" and "shareable" ones reach AI prompts, documents or the knowledge base.
 *  - The assistant sorts the user's own words into STAR and asks questions. It saves nothing and adds no facts.
 */
import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { achievementDraftPrompt, achievementDraftSchema } from '@careeros/ai';
import { achievementQuestions, achievementSchema, buildTimeline, checkAchievement, claimsIn, draftAchievement, extractSkills, isExpired, normalizeSkill, skillEvidence, unsupportedClaims, updateOf, type AchievementDraft, type AchievementInput, type EvidenceSource, type ResolvedRef } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { ProfileModule, ProfileService, TRUSTED, evidenceSource } from '../profile/profile';

const assistSchema = z.object({ note: z.string().trim().min(15, 'Write at least a sentence').max(6000) });
const readySchema = z.object({ ready: z.boolean() });
const achievementUpdateSchema = updateOf(achievementSchema);

@Injectable()
export class EvidenceService {
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly ai: AiService,
    private readonly kb: KnowledgeService,
    private readonly audit: AuditService,
  ) {}

  /** A record with its evidence looked up and its checks run now, so deleted evidence shows at once. */
  private async present(userId: string, a: any) {
    const evidenceRefs = await this.profile.resolveRefs(userId, a.evidenceRefs ?? []);
    const { issues, strength } = checkAchievement(a, evidenceRefs);
    const usable = a.status === 'ready' && a.visibility === 'shareable' && !issues.some((i) => i.level === 'error');
    return { ...a, evidenceRefs, issues, strength, usable, questions: achievementQuestions(a) };
  }

  /** New links must point at the user's own records, and metrics at links that exist. */
  private async checkInput(userId: string, input: Partial<AchievementInput>, current: any[] = []) {
    const refs = input.evidenceRefs ?? current;
    if (input.evidenceRefs?.length) {
      if (input.evidenceRefs.some((r) => r.kind === 'achievement')) throw new BadRequestException('An achievement cannot be its own kind of evidence. Link a document, repository, page or profile item.');
      // A link that was valid when saved and has since been deleted is kept and flagged, not refused.
      const known = new Set(current.map((r) => `${r.kind}:${r.id}`));
      const unknown = (await this.profile.resolveRefs(userId, input.evidenceRefs)).filter((r: ResolvedRef) => !r.found && !known.has(`${r.kind}:${r.id}`));
      if (unknown.length) throw new BadRequestException(`Evidence not found: ${unknown.map((r) => r.kind).join(', ')}`);
    }
    if (input.metrics?.some((m) => m.evidenceIndex != null && m.evidenceIndex >= refs.length)) throw new BadRequestException('A number points at evidence that is not linked.');
    if (input.skills) input.skills = [...new Set(input.skills.map(normalizeSkill))];
  }

  async list(userId: string) {
    const xs: any[] = await this.db.achievements.find({ userId, deletedAt: null }).sort({ updatedAt: -1 }).limit(300).lean();
    return Promise.all(xs.map((a) => this.present(userId, a)));
  }

  private async one(userId: string, id: string): Promise<any> {
    const a = await this.db.achievements.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!a) throw new NotFoundException('Achievement not found');
    return a;
  }

  async create(userId: string, input: AchievementInput) {
    await this.checkInput(userId, input);
    const doc = await this.db.achievements.create({ ...input, userId, status: 'draft' });
    await this.audit.log({ userId, action: 'achievement.create', entity: 'achievement', entityId: String(doc._id) });
    return this.present(userId, doc.toObject());
  }

  /** Save an edit. A ready record that no longer passes the checks goes back to draft. */
  async update(userId: string, id: string, input: Partial<AchievementInput>) {
    const cur = await this.one(userId, id);
    await this.checkInput(userId, input, cur.evidenceRefs ?? []);
    // Changing the links without the numbers would leave numbers pointing at the wrong proof.
    if (input.evidenceRefs && !input.metrics && cur.metrics?.some((m: any) => m.evidenceIndex != null)) throw new BadRequestException('Send the numbers together with the changed evidence.');
    const next = { ...cur, ...input };
    const failing = checkAchievement(next, await this.profile.resolveRefs(userId, next.evidenceRefs ?? [])).issues.some((i) => i.level === 'error');
    const saved: any = await this.db.achievements.findOneAndUpdate({ _id: id, userId, deletedAt: null }, { $set: { ...input, ...(failing ? { status: 'draft' } : {}) } }, { new: true }).lean();
    if (!saved) throw new NotFoundException('Achievement not found');
    const out = await this.present(userId, saved);
    await this.kb.syncAchievements(userId);
    await this.audit.log({ userId, action: 'achievement.update', entity: 'achievement', entityId: id, meta: { fields: Object.keys(input), backToDraft: failing && cur.status === 'ready' } });
    return out;
  }

  async setReady(userId: string, id: string, ready: boolean) {
    const p = await this.present(userId, await this.one(userId, id));
    const errors = p.issues.filter((i: any) => i.level === 'error');
    if (ready && errors.length) throw new BadRequestException({ message: `Not ready yet: ${errors[0].message}`, code: 'ACHIEVEMENT_NOT_READY', errors });
    const saved: any = await this.db.achievements.findOneAndUpdate({ _id: id, userId, deletedAt: null }, { $set: { status: ready ? 'ready' : 'draft' } }, { new: true }).lean();
    if (!saved) throw new NotFoundException('Achievement not found');
    const out = await this.present(userId, saved);
    await this.kb.syncAchievements(userId);
    await this.audit.log({ userId, action: ready ? 'achievement.ready' : 'achievement.draft', entity: 'achievement', entityId: id });
    return out;
  }

  async remove(userId: string, id: string) {
    await this.db.achievements.updateOne({ _id: id, userId }, { $set: { deletedAt: new Date() } });
    await this.kb.remove(userId, 'achievement', id);
    await this.audit.log({ userId, action: 'achievement.delete', entity: 'achievement', entityId: id });
    return { ok: true };
  }

  /**
   * Achievement Assistant. With a consented AI provider it rewrites the note; the rewrite is dropped if it
   * contains a number or skill the note does not have. Otherwise it sorts the note's own sentences.
   */
  async assist(userId: string, note: string) {
    const base = draftAchievement(note);
    let draft: AchievementDraft = base.draft;
    let generatedBy = 'rules';
    let notice: string | null = null;
    if (await this.ai.canRun(userId, true)) {
      try {
        const { data, response } = await this.ai.structured(userId, { task: 'achievement_assist', messages: achievementDraftPrompt(note), containsPersonalData: true, temperature: 0.2, maxTokens: 900 }, achievementDraftSchema);
        const text = Object.values(data).join('\n');
        const inNote = new Set(extractSkills(note));
        const added = [...unsupportedClaims(text, note), ...extractSkills(text).filter((s) => !inNote.has(s))];
        if (added.length) notice = `The AI draft was dropped because it added something you did not write: ${added.join(', ')}.`;
        else {
          draft = { ...base.draft, ...data, metrics: claimsIn(text).map((claim) => ({ claim })) } as AchievementDraft;
          generatedBy = `llm:${response.providerId}`;
        }
      } catch {
        notice = 'The AI provider did not answer, so your own sentences were sorted instead.';
      }
    }
    return { draft, questions: achievementQuestions(draft), generatedBy, notice };
  }

  /** Confirmed records that can back a skill. */
  private async sources(userId: string): Promise<EvidenceSource[]> {
    const [items, docs, repos, achievements]: any[][] = await Promise.all([
      this.db.items.find({ userId, deletedAt: null, type: { $in: ['experience', 'project', 'certification'] }, verification: { $in: TRUSTED } }).lean(),
      this.db.documents.find({ userId, deletedAt: null }).select('title tags').lean(),
      this.db.repos.find({ userId, included: true }).select('fullName description detectedSkills').lean(),
      this.db.achievements.find({ userId, deletedAt: null, status: 'ready' }).lean(),
    ]);
    return [
      ...items.map(evidenceSource),
      ...docs.map((d): EvidenceSource => ({ kind: 'document', id: String(d._id), label: d.title, text: [d.title, ...(d.tags ?? [])].join('\n'), skills: d.tags ?? [] })),
      ...repos.map((r): EvidenceSource => ({ kind: 'github', id: String(r._id), label: r.fullName, text: r.description ?? '', skills: r.detectedSkills ?? [] })),
      ...achievements.map((a): EvidenceSource => ({ kind: 'achievement', id: String(a._id), label: a.title, text: [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n'), skills: a.skills ?? [], startDate: a.date, endDate: a.date })),
    ];
  }

  /** Every profile skill with what backs it, weakest first. `unconfirmed` lists imported items that would back it once confirmed. */
  async skills(userId: string) {
    const [skills, sources, waiting] = await Promise.all([
      this.profile.listItems(userId, 'skill'),
      this.sources(userId),
      this.db.items.find({ userId, deletedAt: null, type: { $in: ['experience', 'project', 'certification'] }, verification: 'extracted' }).lean(),
    ]);
    const unconfirmed = (waiting as any[]).map(evidenceSource);
    const rank = { self_reported: 0, supported: 1, demonstrated: 2 };
    const rows = (skills as any[]).map((s) => ({ id: String(s._id), name: s.title, category: s.category ?? 'Other', verification: s.verification, verifiedAt: s.verifiedAt ?? null, proficiency: s.proficiency ?? null, ...skillEvidence(s.title, sources), unconfirmed: skillEvidence(s.title, unconfirmed).refs }));
    rows.sort((a, b) => rank[a.strength] - rank[b.strength] || a.name.localeCompare(b.name));
    return { skills: rows, counts: { demonstrated: rows.filter((r) => r.strength === 'demonstrated').length, supported: rows.filter((r) => r.strength === 'supported').length, self_reported: rows.filter((r) => r.strength === 'self_reported').length } };
  }

  async timeline(userId: string) {
    const [items, achievements]: any[][] = await Promise.all([this.db.items.find({ userId, deletedAt: null, type: { $ne: 'skill' } }).lean(), this.db.achievements.find({ userId, deletedAt: null }).select('title date status').lean()]);
    return buildTimeline([
      ...items.map((i) => ({ id: String(i._id), type: i.type, title: i.title, organization: i.organization ?? null, startDate: i.startDate ?? null, endDate: i.endDate ?? null, current: !!i.current, verification: i.verification, expired: isExpired(i.expiresAt) })),
      ...achievements.map((a) => ({ id: String(a._id), type: 'vault', title: a.title, organization: null, startDate: a.date ?? null, endDate: a.date ?? null, current: false, verification: null })),
    ]);
  }

  /** What can be linked as evidence. */
  async options(userId: string) {
    const [items, docs, repos]: any[][] = await Promise.all([
      this.db.items.find({ userId, deletedAt: null, type: { $in: ['experience', 'project', 'certification'] }, verification: { $in: TRUSTED } }).select('type title organization').lean(),
      this.db.documents.find({ userId, deletedAt: null }).select('title').lean(),
      this.db.repos.find({ userId }).select('fullName').sort({ fullName: 1 }).limit(300).lean(),
    ]);
    return [
      ...docs.map((d) => ({ kind: 'document', id: String(d._id), label: d.title })),
      ...items.map((i) => ({ kind: i.type, id: String(i._id), label: `${i.title}${i.organization ? ` @ ${i.organization}` : ''}` })),
      ...repos.map((r) => ({ kind: 'github', id: String(r._id), label: r.fullName })),
    ];
  }
}

@ApiTags('evidence')
@Controller('evidence')
export class EvidenceController {
  constructor(private readonly svc: EvidenceService) {}
  @Get('achievements')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Post('achievements')
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(achievementSchema)) b: AchievementInput) {
    return this.svc.create(u.id, b);
  }
  @Patch('achievements/:id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(achievementUpdateSchema)) b: Partial<AchievementInput>) {
    return this.svc.update(u.id, id, b);
  }
  @Post('achievements/:id/ready')
  ready(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(readySchema)) b: { ready: boolean }) {
    return this.svc.setReady(u.id, id, b.ready);
  }
  @Delete('achievements/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
  @AgentTask('evidence', 'Sort a note into an achievement')
  @Post('assist')
  assist(@CurrentUser() u: AuthUser, @Body(new ZodPipe(assistSchema)) b: { note: string }) {
    return this.svc.assist(u.id, b.note);
  }
  @Get('skills')
  skills(@CurrentUser() u: AuthUser) {
    return this.svc.skills(u.id);
  }
  @Get('timeline')
  timeline(@CurrentUser() u: AuthUser) {
    return this.svc.timeline(u.id);
  }
  @Get('options')
  options(@CurrentUser() u: AuthUser) {
    return this.svc.options(u.id);
  }
}

@Module({ imports: [AiModule, ProfileModule, KnowledgeModule], providers: [EvidenceService], controllers: [EvidenceController], exports: [EvidenceService] })
export class EvidenceModule {}
