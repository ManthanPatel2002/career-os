/**
 * Evidence Vault (v3 M1): achievements as STAR records backed by evidence, what supports each skill, and the career timeline.
 *
 * Rules:
 *  - A number needs a linked proof or a stated basis. Without one the record stays a draft.
 *  - New records are private. Only "ready" and "shareable" ones reach AI prompts, documents or the knowledge base.
 *  - The assistant sorts the user's own words into STAR and asks questions. It saves nothing and adds no facts.
 */
import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { achievementDraftPrompt, achievementDraftSchema, achievementLinePrompt, achievementLineSchema as aiLineSchema } from '@careeros/ai';
import { formatRange, renderDocDocx, renderDocPdf, toJsonResume, type DocBlock } from '@careeros/document-engine';
import {
  achievementLine, achievementLineSchema, achievementQuestions, achievementSchema, addedToRecord, buildTimeline, checkAchievement, claimsIn, draftAchievement, entryBacking, extractSkills, isExpired, milestoneLabel, normalizeSkill, openFigures, profileChecks, roleChanges, skillEvidence, suggestAchievementCategory, unsupportedClaims, updateOf,
  type AchievementDraft, type AchievementInput, type EvidenceSource, type ResolvedRef,
} from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { ProfileModule, ProfileService, TRUSTED, emailLabel, evidenceSource } from '../profile/profile';

const assistSchema = z.object({ note: z.string().trim().min(15, 'Write at least a sentence').max(6000) });
const readySchema = z.object({ ready: z.boolean() });
const achievementUpdateSchema = updateOf(achievementSchema);
const exportSchema = z.object({ format: z.enum(['json', 'docx', 'pdf']).default('json') });
const MIME = { json: 'application/json', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
/** A line of text without the marks that a list or a sentence end adds. */
const plain = (s: string) => s.toLowerCase().replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim();

@Injectable()
export class EvidenceService {
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly ai: AiService,
    private readonly kb: KnowledgeService,
    private readonly audit: AuditService,
  ) {}

  /** Where the records are used: review drafts, texts about the person, portfolio entries and the lines of the profile. */
  private async uses(userId: string) {
    const [reviews, texts, portfolio, items]: any[][] = await Promise.all([
      this.db.reviews.find({ userId, 'sources.kind': 'achievement' }).select('title sources.kind sources.id').lean(),
      this.db.presence.find({ userId, 'sources.kind': 'achievement' }).select('type sources.kind sources.id').lean(),
      this.db.portfolio.find({ userId, status: { $ne: 'archived' } }).select('title highlights').lean(),
      this.db.items.find({ userId, deletedAt: null, type: { $in: ['experience', 'project'] } }).select('type title organization bullets').lean(),
    ]);
    return (a: any): Array<{ label: string; href: string }> => {
      const id = String(a._id);
      const cites = (x: any) => x.sources?.some((s: any) => s.kind === 'achievement' && s.id === id);
      const line = a.line ? plain(a.line) : null;
      const has = (xs?: string[]) => !!line && !!xs?.some((x) => plain(x) === line);
      return [
        ...items.filter((i) => has(i.bullets)).map((i) => ({ label: `Resume line of ${i.title}`, href: '/resume-studio' })),
        ...reviews.filter(cites).map((r) => ({ label: r.title, href: `/reviews?open=${r._id}` })),
        ...texts.filter(cites).map(() => ({ label: 'Text about you', href: '/resume-studio?tab=texts' })),
        ...portfolio.filter((p) => has(p.highlights)).map((p) => ({ label: `Portfolio: ${p.title}`, href: '/portfolio' })),
      ].filter((x, i, all) => all.findIndex((y) => y.label === x.label) === i);
    };
  }

  /** A record with its evidence looked up and its checks run now, so deleted evidence shows at once. */
  private async present(userId: string, a: any, uses?: (a: any) => Array<{ label: string; href: string }>) {
    const [evidenceRefs, linked, usedIn]: [ResolvedRef[], any[], Array<{ label: string; href: string }>] = await Promise.all([
      this.profile.resolveRefs(userId, a.evidenceRefs ?? []),
      a.employerId || a.projectId ? (this.db.items.find({ userId, deletedAt: null, _id: { $in: [a.employerId, a.projectId].filter(Boolean) } }).select('title organization').lean() as Promise<any[]>) : [],
      uses ? uses(a) : this.uses(userId).then((f) => f(a)),
    ]);
    const { issues, strength } = checkAchievement(a, evidenceRefs);
    const usable = a.status === 'ready' && a.visibility !== 'private' && !issues.some((i) => i.level === 'error');
    const item = (id: unknown) => linked.find((x) => String(x._id) === String(id));
    const employer = item(a.employerId);
    return {
      ...a, evidenceRefs, issues, strength, usable, questions: achievementQuestions(a), usedIn,
      openFigures: openFigures(a, evidenceRefs.map((r) => r.found)),
      employer: employer ? { id: String(employer._id), title: employer.title, organization: employer.organization ?? null } : null,
      project: item(a.projectId) ? { id: String(a.projectId), title: item(a.projectId).title } : null,
    };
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
    for (const [id, type] of [[input.employerId, 'experience'], [input.projectId, 'project']] as const) {
      if (id && !(await this.db.items.exists({ _id: id, userId, type, deletedAt: null }))) throw new BadRequestException(type === 'experience' ? 'Role not found' : 'Project not found');
    }
  }

  async list(userId: string) {
    const xs: any[] = await this.db.achievements.find({ userId, deletedAt: null }).sort({ updatedAt: -1 }).limit(300).lean();
    const uses = await this.uses(userId);
    return Promise.all(xs.map((a) => this.present(userId, a, uses)));
  }

  async get(userId: string, id: string) {
    return this.present(userId, await this.one(userId, id));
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
    return { draft, questions: achievementQuestions(draft), generatedBy, notice, category: suggestAchievementCategory(note) };
  }

  /**
   * One line for a resume in the chosen style. Figures without a proof or a basis are left out of it. AI wording is used only
   * when a provider may see personal data, and dropped when it says something the record does not.
   */
  async line(userId: string, input: z.infer<typeof achievementLineSchema>) {
    const { style, ...record } = { ...input, title: input.title ?? '' };
    const refs = await this.profile.resolveRefs(userId, input.evidenceRefs ?? []);
    const a = { ...record, metrics: input.metrics ?? [], skills: input.skills ?? [] };
    const open = openFigures(a, refs.map((r) => r.found));
    const own = achievementLine(a, style, open);
    if (!own) throw new BadRequestException('Fill in what you did first.');
    let notice: string | null = null;
    if (await this.ai.canRun(userId, true)) {
      try {
        const text = [['Situation', a.situation], ['Task', a.task], ['Action', a.action], ['Result', a.result], ['Skills', a.skills.join(', ')]].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
        const { data, response } = await this.ai.structured(userId, { task: 'achievement_line', messages: achievementLinePrompt(style, text), containsPersonalData: true, temperature: 0.3, maxTokens: 200 }, aiLineSchema);
        const added = [...addedToRecord(data.line, a), ...claimsIn(data.line).filter((c) => open.includes(c))];
        if (!added.length) return { line: data.line.trim(), style, open, generatedBy: `llm:${response.providerId}`, notice };
        notice = `The AI wording was dropped because it added something your record does not prove: ${added.slice(0, 4).join(', ')}.`;
      } catch {
        notice = 'The AI provider did not answer, so this line uses your own words.';
      }
    }
    return { line: own, style, open, generatedBy: 'rules', notice };
  }

  /** Put the chosen line under its role or project in the profile, where every resume takes its lines from. Asked for by the user. */
  async addLine(userId: string, id: string) {
    const a: any = await this.get(userId, id);
    if (!a.usable) throw new BadRequestException(a.visibility === 'private' ? 'This record is private. Allow it in applications first.' : 'Mark it ready first.');
    if (!a.line?.trim()) throw new BadRequestException('Choose a resume line first.');
    const target = a.projectId ?? a.employerId;
    if (!target) throw new BadRequestException('Link the role or project it belongs to first.');
    const item: any = await this.db.items.findOne({ _id: target, userId, deletedAt: null }).lean();
    if (!item) throw new NotFoundException('The linked role or project no longer exists.');
    if ((item.bullets ?? []).some((b: string) => plain(b) === plain(a.line))) return { added: false, to: item.title };
    if ((item.bullets?.length ?? 0) >= 40) throw new BadRequestException(`${item.title} already has 40 lines. Remove one first.`);
    await this.db.items.updateOne({ _id: item._id, userId }, { $push: { bullets: a.line.trim() } });
    await this.profile.bumpVersion(userId);
    await this.audit.log({ userId, action: 'achievement.line_added', entity: 'achievement', entityId: id, meta: { itemId: String(item._id) } });
    return { added: true, to: item.title };
  }

  /** Confirmed records that can back a skill. */
  async sources(userId: string): Promise<EvidenceSource[]> {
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

  /** Every dated entry of the career with where it came from and what backs it, and the checks beside it. */
  async timeline(userId: string) {
    const [items, achievements, resumes]: any[][] = await Promise.all([
      this.db.items.find({ userId, deletedAt: null, type: { $ne: 'skill' } }).lean(),
      this.db.achievements.find({ userId, deletedAt: null }).lean(),
      this.db.resumes.find({ userId, kind: 'upload' }).select('name').lean(),
    ]);
    const resume = new Map(resumes.map((r) => [String(r._id), r.name as string]));
    const proof = await Promise.all(items.map((i) => this.profile.resolveRefs(userId, i.evidenceRefs ?? [])));
    const vault = await Promise.all(achievements.map(async (a) => ({ a, strength: checkAchievement(a, await this.profile.resolveRefs(userId, a.evidenceRefs ?? [])).strength })));
    const same = (x?: string | null, y?: string | null) => !!x && !!y && x.trim().toLowerCase() === y.trim().toLowerCase();
    const about = (id: string) => vault.filter(({ a }) => String(a.employerId) === id || String(a.projectId) === id || a.evidenceRefs?.some((r: any) => r.id === id));
    const source = (i: any): string | null => (i.source === 'resume' ? (resume.get(String(i.sourceRef)) ?? 'Resume') : i.source === 'github' ? 'GitHub' : i.source === 'manual' ? 'Added by you' : null);
    const all = [
      ...items.map((i, n) => {
        const id = String(i._id);
        const mine = about(id);
        const projects = i.type === 'experience' ? items.filter((p) => p.type === 'project' && same(p.organization, i.organization)) : [];
        const shown = projects.filter((p) => p.source === 'github' || p.url).length;
        return {
          id, type: i.type as string, title: i.title as string, organization: i.organization ?? null, location: i.location ?? null, startDate: i.startDate ?? null, endDate: i.endDate ?? null, current: !!i.current,
          verification: i.verification ?? null, expired: isExpired(i.expiresAt), expiresAt: i.expiresAt ?? null, text: (i.description || i.bullets?.[0] || null) as string | null, url: i.url ?? null, skills: i.skills ?? [],
          employmentType: i.employmentType ?? null, milestone: i.type === 'milestone' ? (i.category ?? 'other') : null, evidenceRefs: proof[n], source: source(i),
          backing: entryBacking({ type: i.type, url: i.url, source: i.source, refs: proof[n], achievements: mine.filter(({ a }) => a.status === 'ready').map((x) => x.strength), shownProjects: shown }),
          achievements: mine.length, projects: projects.length, changedFrom: null as string | null,
        };
      }),
      ...vault.map(({ a, strength }) => ({
        id: String(a._id), type: 'vault', title: a.title as string, organization: null, location: null, startDate: a.date ?? null, endDate: a.date ?? null, current: false, verification: null, expired: false, expiresAt: null,
        text: (a.result || a.action || null) as string | null, url: null, skills: a.skills ?? [], employmentType: null, milestone: null, evidenceRefs: [], source: 'Evidence vault',
        backing: strength === 'proven' ? ('verified' as const) : strength === 'linked' ? ('demonstrated' as const) : ('self_reported' as const), achievements: 0, projects: 0, changedFrom: null as string | null,
      })),
    ];
    const changes = roleChanges(all);
    for (const e of all) e.changedFrom = changes.get(e.id) ?? null;
    const t = buildTimeline(all);
    return { ...t, checks: profileChecks(all.filter((e) => e.type !== 'vault'), t.gaps) };
  }

  /** The confirmed career profile as a file for the user: an open format other tools read, or a document. */
  async exportProfile(userId: string, format: z.infer<typeof exportSchema>['format']) {
    const [p, all]: [any, any[]] = await Promise.all([this.profile.get(userId), this.profile.listItems(userId)]);
    const items = all.filter((i) => TRUSTED.includes(i.verification));
    const name = `Career_profile_${(p.fullName ?? 'me').replace(/[^\w]+/g, '_').slice(0, 60)}.${format}`;
    await this.audit.log({ userId, action: 'profile.export', meta: { format, entries: items.length } });
    if (format === 'json') {
      const links = Object.entries(p.links ?? {}).filter(([, v]) => typeof v === 'string' && v).map(([network, url]) => ({ network, url: url as string }));
      const out = toJsonResume({ name: p.fullName ?? null, headline: p.headline ?? null, summary: p.summary ?? null, email: p.email ?? null, phone: p.phone ?? null, location: p.location ?? null, links, items });
      return { buf: Buffer.from(JSON.stringify(out, null, 2), 'utf8'), name, mime: MIME.json };
    }
    const of = (t: string) => items.filter((i) => i.type === t).sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0) || (b.startDate ?? '').localeCompare(a.startDate ?? ''));
    const blocks: DocBlock[] = [];
    const section = (title: string, xs: any[], line: (i: any) => string) => {
      if (!xs.length) return;
      blocks.push({ kind: 'heading', level: 1, text: title });
      for (const i of xs) {
        blocks.push({ kind: 'heading', level: 2, text: line(i) });
        const when = formatRange(i.startDate, i.endDate, i.current);
        if (when) blocks.push({ kind: 'paragraph', text: when });
        if (i.description) blocks.push({ kind: 'paragraph', text: i.description });
        if (i.bullets?.length) blocks.push({ kind: 'bullets', items: i.bullets });
      }
    };
    const titled = (i: any) => [i.title, i.organization].filter(Boolean).join(', ');
    if (p.summary) blocks.push({ kind: 'paragraph', text: p.summary });
    section('Experience', of('experience'), titled);
    section('Projects', of('project'), titled);
    section('Education', of('education'), titled);
    section('Certifications', of('certification'), titled);
    section('Milestones', of('milestone'), (i) => `${milestoneLabel(i.category)}: ${titled(i)}`);
    const skills = of('skill').map((s) => s.title).sort((a, b) => a.localeCompare(b));
    if (skills.length) blocks.push({ kind: 'heading', level: 1, text: 'Skills' }, { kind: 'paragraph', text: skills.join(', ') });
    const doc = { title: p.fullName ?? 'Career profile', subtitle: [p.headline, p.email, p.phone, p.location].filter(Boolean).join(' · ') || null, blocks };
    return { buf: format === 'pdf' ? await renderDocPdf(doc) : await renderDocDocx(doc), name, mime: MIME[format] };
  }

  /** What can be linked as evidence. */
  async options(userId: string) {
    const [items, docs, repos, emails]: any[][] = await Promise.all([
      this.db.items.find({ userId, deletedAt: null, type: { $in: ['experience', 'project', 'certification'] }, verification: { $in: TRUSTED } }).select('type title organization').lean(),
      this.db.documents.find({ userId, deletedAt: null }).select('title').lean(),
      this.db.repos.find({ userId }).select('fullName').sort({ fullName: 1 }).limit(300).lean(),
      this.db.emails.find({ userId, status: { $in: ['sent', 'received'] } }).select('direction from to subject').sort({ createdAt: -1 }).limit(50).lean(),
    ]);
    return [
      ...docs.map((d) => ({ kind: 'document', id: String(d._id), label: d.title })),
      ...items.map((i) => ({ kind: i.type, id: String(i._id), label: `${i.title}${i.organization ? ` @ ${i.organization}` : ''}` })),
      ...repos.map((r) => ({ kind: 'github', id: String(r._id), label: r.fullName })),
      ...emails.map((e) => ({ kind: 'email', id: String(e._id), label: emailLabel(e) })),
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
  @Get('achievements/:id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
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
  @AgentTask('evidence', 'Word a resume line')
  @Post('line')
  line(@CurrentUser() u: AuthUser, @Body(new ZodPipe(achievementLineSchema)) b: z.infer<typeof achievementLineSchema>) {
    return this.svc.line(u.id, b);
  }
  @Post('achievements/:id/line')
  addLine(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.addLine(u.id, id);
  }
  @Get('skills')
  skills(@CurrentUser() u: AuthUser) {
    return this.svc.skills(u.id);
  }
  @Get('timeline')
  timeline(@CurrentUser() u: AuthUser) {
    return this.svc.timeline(u.id);
  }
  @Get('timeline/export')
  async exportProfile(@CurrentUser() u: AuthUser, @Query(new ZodPipe(exportSchema)) q: z.infer<typeof exportSchema>, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.exportProfile(u.id, q.format);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name}"` });
    return new StreamableFile(f.buf);
  }
  @Get('options')
  options(@CurrentUser() u: AuthUser) {
    return this.svc.options(u.id);
  }
}

@Module({ imports: [AiModule, ProfileModule, KnowledgeModule], providers: [EvidenceService], controllers: [EvidenceController], exports: [EvidenceService] })
export class EvidenceModule {}
