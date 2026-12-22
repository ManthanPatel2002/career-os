/**
 * Texts about the person and their projects (v3 M8): LinkedIn headline and About, biographies, freelance and portfolio
 * profiles, case studies and README sections.
 *
 * A draft uses confirmed records only and keeps the list of what it used. AI may word it; each paragraph is checked against
 * the records it names, and dropped when they do not back it. CareerOS posts none of these: the user copies them.
 */
import { BadRequestException, Body, Controller, Delete, Get, Injectable, NotFoundException, Param, Patch, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { checkBrief, presencePrompt, presenceSchema } from '@careeros/ai';
import { markdownBlocks, renderDocDocx, renderDocPdf } from '@careeros/document-engine';
import {
  certificateState,
  brandChecks,
  checkPresence,
  draftCaseStudy,
  draftPresence,
  draftReadme,
  extractSkills,
  normalizeSkill,
  PRESENCE_TYPES,
  presenceCurrentSchema,
  presenceDraftSchema,
  presenceTypeSchema,
  presenceUpdateSchema,
  skillKey,
  SUBJECT_TYPES,
  type BrandKeywords,
  type PresenceDraft,
  type PresenceDraftInput,
  type PresenceFacts,
  type PresenceSource,
  type PresenceType,
  type PresenceWork,
} from '@careeros/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiService } from '../ai/ai';
import { EvidenceService } from '../evidence/evidence';
import { GithubService } from '../github/github';
import { ProfileService, TRUSTED } from '../profile/profile';
import { SkillIntelligenceService } from '../skills/skills';

const KEEP = 30;
const LIMIT = 100;
const STRENGTH: Record<string, number> = { demonstrated: 2, supported: 1, self_reported: 0 };
const month = (d?: string | null) => (d ? d.slice(0, 7) : null);
const range = (i: any) => [month(i.startDate), i.current ? 'present' : month(i.endDate)].filter(Boolean).join(' to ') || null;

@Injectable()
export class PresenceService {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly profile: ProfileService,
    private readonly evidence: EvidenceService,
    private readonly audit: AuditService,
    private readonly skills: SkillIntelligenceService,
    private readonly github: GithubService,
  ) {}

  private work(i: any): PresenceWork {
    return { id: String(i._id), title: i.title, organization: i.organization ?? null, dates: range(i), current: !!i.current, description: i.description ?? null, bullets: i.bullets ?? [], skills: i.skills ?? [], url: i.url ?? null };
  }

  /** Confirmed records only. Contact details are not part of it: these texts are public. */
  private async facts(userId: string): Promise<PresenceFacts> {
    const [p, user, all, vault, skills, years, learning, settings, tz]: any[] = await Promise.all([
      this.profile.get(userId), this.db.users.findById(userId).select('name').lean(), this.profile.listItems(userId), this.profile.usableAchievements(userId), this.evidence.skills(userId), this.profile.totalYears(userId),
      this.db.learning.find({ userId, deletedAt: null, status: 'in_progress', 'skills.0': { $exists: true } }).select('title skills').sort({ updatedAt: -1 }).limit(10).lean(),
      this.db.settings.findOne({ userId }).select('githubUsername').lean(),
      this.db.timeZone(userId),
    ]);
    const items: any[] = all.filter((i: any) => TRUSTED.includes(i.verification));
    const of = (t: string) => items.filter((i) => i.type === t);
    const experience = of('experience').map((i) => this.work(i));
    const ranked = (skills.skills as any[]).filter((s) => TRUSTED.includes(s.verification) && s.verification !== 'extracted').sort((a, b) => (STRENGTH[b.strength] ?? 0) - (STRENGTH[a.strength] ?? 0) || (b.proficiency ?? 0) - (a.proficiency ?? 0));
    const name = (i: any) => [i.title, i.organization].filter(Boolean).join(', ');
    return {
      name: p.fullName?.trim() || user?.name?.trim() || null,
      role: p.headline?.split(/\s[|·•–—]\s/)[0]?.trim() || experience.find((e) => e.current)?.title || null,
      years,
      experience,
      projects: of('project').map((i) => this.work(i)),
      achievements: vault.map((a: any) => ({ id: String(a._id), title: a.title, situation: a.situation, task: a.task, action: a.action, result: a.result, skills: a.skills ?? [], about: (a.evidenceRefs ?? []).filter((r: any) => ['project', 'experience'].includes(r.kind)).map((r: any) => String(r.id)) })),
      skills: ranked.map((s) => s.name),
      education: of('education').map((i) => ({ id: String(i._id), text: name(i) })),
      certifications: of('certification').filter((i) => certificateState(i.expiresAt, new Date(), tz).state !== 'expired').map((i) => ({ id: String(i._id), text: name(i) })),
      learning: learning.map((l: any) => ({ id: String(l._id), title: l.title, skills: l.skills })),
      github: settings?.githubUsername ?? null,
    };
  }

  /** What a case study or README can be about. */
  async subjects(userId: string) {
    const [projects, repos]: any[][] = await Promise.all([
      this.db.items.find({ userId, type: 'project', deletedAt: null, verification: { $in: TRUSTED } }).select('title organization').sort({ updatedAt: -1 }).lean(),
      this.db.repos.find({ userId }).select('fullName included checks').sort({ included: -1, pushedAt: -1 }).lean(),
    ]);
    return { projects: projects.map((p) => ({ id: String(p._id), title: p.title, organization: p.organization ?? null })), repos: repos.map((r) => ({ id: String(r._id), title: r.fullName, read: !!r.checks })) };
  }

  private async subject(userId: string, type: PresenceType, id: string) {
    if (type === 'readme') {
      const r: any = await this.db.repos.findOne({ _id: id, userId }).lean();
      if (!r) throw new NotFoundException('Repository not found. Sync GitHub first.');
      return { kind: 'github' as const, title: r.fullName, repo: r, project: null };
    }
    const p: any = await this.db.items.findOne({ _id: id, userId, type: 'project', deletedAt: null }).lean();
    if (!p) throw new NotFoundException('Project not found');
    if (!TRUSTED.includes(p.verification)) throw new BadRequestException('Confirm this project in Career Profile first.');
    return { kind: 'project' as const, title: p.title, repo: await this.db.repos.findOne({ userId, projectItemId: p._id }).lean(), project: p };
  }

  private repoFacts = (r: any) => ({ id: String(r._id), name: r.name, fullName: r.fullName, description: r.description, homepage: r.homepage || null, skills: r.detectedSkills ?? [], checks: r.checks ?? null });

  private async build(userId: string, type: PresenceType, subjectId: string | undefined, voice: 'first' | 'third', useAi: boolean) {
    const f = await this.facts(userId);
    const s = SUBJECT_TYPES.includes(type) ? await this.subject(userId, type, subjectId!) : null;
    const base: PresenceDraft = type === 'readme' ? draftReadme(this.repoFacts(s!.repo)) : type === 'case_study' ? draftCaseStudy(this.work(s!.project), f.achievements, s!.repo && !(s!.repo as any).private ? this.repoFacts(s!.repo) : null) : draftPresence(type as Exclude<PresenceType, 'case_study' | 'readme'>, f, { voice });
    const subject = s ? { kind: s.kind, id: subjectId, title: s.title } : null;
    if (!useAi || type === 'readme') return { ...base, subject, generatedBy: 'rules', notice: useAi ? 'README sections come from the repository itself, so no AI is used for them.' : null };
    if (!base.sources.length) return { ...base, subject, generatedBy: 'rules', notice: 'There is nothing confirmed to write from yet.' };
    const ai = await this.reword(userId, type, base, type === 'case_study' ? base.sources : this.allSources(f), voice, f);
    return { ...base, ...ai, subject };
  }

  /** Every confirmed record as a numbered source, for the model to choose from. */
  private allSources(f: PresenceFacts): PresenceSource[] {
    const out: Array<Omit<PresenceSource, 'n'>> = [];
    const w = (x: PresenceWork) => [[x.title, x.organization, x.dates].filter(Boolean).join(', '), x.description, ...x.bullets, x.skills.length ? `Skills: ${x.skills.join(', ')}` : null, x.url].filter(Boolean).join('\n');
    out.push({ kind: 'profile', id: 'identity', label: 'Your profile', text: [f.name, f.role, `Professional experience: ${Math.floor(f.years)} years (${f.years}, overlapping jobs counted once)`].filter(Boolean).join('\n') });
    if (f.skills.length) out.push({ kind: 'profile', id: 'skills', label: 'Your confirmed skills', text: f.skills.slice(0, 40).join(', ') });
    for (const e of f.experience.slice(0, 8)) out.push({ kind: 'experience', id: e.id, label: [e.title, e.organization].filter(Boolean).join(', '), text: w(e) });
    for (const p of f.projects.slice(0, 8)) out.push({ kind: 'project', id: p.id, label: p.title, text: w(p) });
    for (const a of f.achievements.slice(0, 12)) out.push({ kind: 'achievement', id: a.id, label: a.title, text: [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n') });
    for (const e of f.education) out.push({ kind: 'education', id: e.id, label: e.text, text: e.text });
    for (const c of f.certifications) out.push({ kind: 'certification', id: c.id, label: c.text, text: c.text });
    for (const l of f.learning ?? []) out.push({ kind: 'learning', id: l.id, label: `Learning: ${l.title}`, text: `Learning now, not finished: ${l.title}. ${l.skills.join(', ')}` });
    return out.map((s, i) => ({ n: i + 1, ...s }));
  }

  private async reword(userId: string, type: PresenceType, base: PresenceDraft, sources: PresenceSource[], voice: 'first' | 'third', f: PresenceFacts) {
    if (!(await this.ai.canRun(userId, true))) return { generatedBy: 'rules', notice: 'No AI provider may read personal data, so this is put together from your own sentences.' };
    try {
      const t = PRESENCE_TYPES[type];
      const headings = type === 'case_study';
      const { data, response } = await this.ai.structured(userId, { task: 'presence_text', messages: presencePrompt(t.label, { max: t.max, voice, name: f.name, headings }, sources.map(({ n, label, text }) => ({ n, label, text }))), containsPersonalData: true, temperature: 0.4, maxTokens: 2500 }, presenceSchema);
      const text = new Map(sources.map((s) => [s.n, s.text]));
      const parts = data.paragraphs.flatMap((p) => {
        const { points } = checkBrief([{ text: p.text, refs: p.refs }], sources.map((s) => ({ n: s.n, topic: s.kind, text: s.text })));
        const kept = points[0];
        if (!kept) return [];
        const known = new Set(extractSkills(kept.refs.map((r) => text.get(r) ?? '').join('\n')).map((s) => normalizeSkill(s)));
        return extractSkills(kept.text).every((s) => known.has(normalizeSkill(s))) ? [{ ...kept, heading: headings ? p.heading?.replace(/^#+\s*/, '').trim() || null : null }] : [];
      });
      const dropped = data.paragraphs.length - parts.length;
      if (!parts.length) return { generatedBy: 'rules', notice: 'The AI text was not backed by your records, so this is put together from your own sentences.' };
      const used = [...new Set(parts.flatMap((p) => p.refs))].sort((a, b) => a - b);
      const renumber = new Map(used.map((n, i) => [n, i + 1]));
      const body = parts.map((p) => (p.heading ? `## ${p.heading}\n\n${p.text}` : p.text)).join(type === 'linkedin_headline' ? ' | ' : type === 'biography_short' || type === 'portfolio_profile' ? ' ' : '\n\n');
      return {
        text: type === 'case_study' ? `${base.text.split('\n')[0]}\n\n${body}` : body,
        sources: used.map((n) => ({ ...sources.find((s) => s.n === n)!, n: renumber.get(n)! })),
        trace: parts.map((p) => ({ text: p.text, refs: p.refs.map((r) => renumber.get(r)!) })),
        generatedBy: `llm:${response.providerId}`,
        notice: dropped ? `${dropped} AI ${dropped === 1 ? 'paragraph was' : 'paragraphs were'} dropped because your records do not back ${dropped === 1 ? 'it' : 'them'}.` : null,
      };
    } catch {
      return { generatedBy: 'rules', notice: 'The AI provider did not answer, so this is put together from your own sentences.' };
    }
  }

  // ---------- documents ----------

  async list(userId: string) {
    return this.db.presence.find({ userId, text: { $ne: '' } }).select('type subject status version generatedBy updatedAt liveVersion').sort({ updatedAt: -1 }).limit(LIMIT).lean();
  }

  private async raw(userId: string, id: string) {
    const d: any = await this.db.presence.findOne({ _id: id, userId }).lean();
    if (!d) throw new NotFoundException('Text not found');
    return d;
  }

  /** What a text is checked against. What you only learn does not count as known. */
  private records(f: PresenceFacts, sources: any[] = []) {
    return { text: [...this.allSources(f), ...sources].filter((s: any) => s.kind !== 'learning').map((s: any) => s.text).join('\n'), skills: f.skills, learning: (f.learning ?? []).flatMap((l) => l.skills) };
  }
  private async check(userId: string, d: any) {
    const f = await this.facts(userId);
    return checkPresence(d.type, d.text ?? '', this.records(f, d.sources));
  }

  // ---------- the brand page ----------

  /** The skills that posts for the first target role with saved posts name most, limited to those the records show. */
  private async keywords(userId: string, f: PresenceFacts): Promise<BrandKeywords> {
    const roles = await this.skills.roles(userId);
    const role = roles.find((r) => r.posts > 0) ?? roles[0];
    if (!role) return { role: null, posts: 0, employers: 0, skills: [] };
    if (!role.posts) return { role: role.role, posts: 0, employers: 0, skills: [] };
    const gap = await this.skills.gap(userId, role.role);
    const mine = new Set(f.skills.map(skillKey));
    return { role: role.role, posts: gap.posts, employers: gap.employers, skills: gap.rows.filter((r) => mine.has(skillKey(r.skill))).slice(0, 8).map((r) => r.skill) };
  }

  /** One tab of the brand page: your newest text of this kind, what is public today, and the checks for both. */
  async studio(userId: string, type: PresenceType) {
    if (SUBJECT_TYPES.includes(type)) throw new BadRequestException('Case studies and READMEs are about one project. Open them under “Other texts”.');
    const [d, f, p]: [any, PresenceFacts, any] = await Promise.all([this.db.presence.findOne({ userId, type }).sort({ updatedAt: -1 }).lean(), this.facts(userId), this.profile.get(userId)]);
    const keywords = await this.keywords(userId, f);
    const issues = d?.text?.trim() ? checkPresence(type, d.text, this.records(f, d.sources)) : [];
    const currentIssues = d?.original?.trim() ? checkPresence(type, d.original, this.records(f)) : [];
    const site = (u?: string | null) => (u && /^https?:\/\//.test(u) ? u : null);
    const open: Record<string, { url: string; label: string; how: string } | null> = {
      linkedin_headline: { url: site(p.links?.linkedin) ?? 'https://www.linkedin.com/in/me/', label: 'LinkedIn', how: 'On your LinkedIn profile, press the pencil next to your name and paste it into “Headline”.' },
      linkedin_about: { url: site(p.links?.linkedin) ?? 'https://www.linkedin.com/in/me/', label: 'LinkedIn', how: 'On your LinkedIn profile, press the pencil in the “About” section and paste it there.' },
      portfolio_profile: site(p.links?.portfolio) ? { url: p.links.portfolio, label: 'your site', how: 'Paste it at the top of your portfolio site.' } : null,
      github_profile: { url: f.github ? `https://github.com/${encodeURIComponent(f.github)}/${encodeURIComponent(f.github)}` : 'https://github.com/new', label: 'GitHub', how: `Open the README of your repository named ${f.github ? `“${f.github}”` : 'like your user name'}, press the pencil and paste it. If GitHub says the page does not exist, create a public repository with that name first.` },
    };
    return {
      type,
      doc: d ? { ...d, issues } : null,
      current: d?.original?.trim() ? { text: d.original, at: d.originalAt ?? null, from: d.originalFrom ?? 'pasted' } : null,
      checks: brandChecks({ type, text: d?.text ?? '', issues, current: d?.original ?? null, currentIssues, keywords }),
      keywords,
      open: open[type] ?? null,
      github: f.github ?? null,
    };
  }

  /** Keeps what is public today for this kind of text, so that it can be compared and checked. */
  async setCurrent(userId: string, type: PresenceType, text: string, from: 'pasted' | 'github' = 'pasted') {
    if (SUBJECT_TYPES.includes(type)) throw new BadRequestException('Open this text to compare it.');
    const d: any = await this.db.presence.findOne({ userId, type }).sort({ updatedAt: -1 }).select('_id').lean();
    const set = text.trim() ? { $set: { original: text.trim(), originalAt: new Date(), originalFrom: from } } : { $unset: { original: 1, originalAt: 1, originalFrom: 1 } };
    if (d) await this.db.presence.updateOne({ _id: d._id, userId }, set, { timestamps: false });
    else if (text.trim()) await this.db.presence.create({ userId, type, voice: type.startsWith('biography') ? 'third' : 'first', text: '', original: text.trim(), originalAt: new Date(), originalFrom: from });
    return this.studio(userId, type);
  }

  /** Reads the README that GitHub shows on your profile. Nothing is written to GitHub. */
  async readGithub(userId: string) {
    const r = await this.github.profileReadme(userId);
    if (!r.text?.trim()) throw new BadRequestException(r.exists ? `The repository “${r.username}” has no README that everyone can read.` : `There is no public repository named “${r.username}” yet, so your GitHub profile shows no README.`);
    return this.setCurrent(userId, 'github_profile', r.text, 'github');
  }

  /** The user says that this text is public now. CareerOS cannot see it, so the page says who said so. */
  async published(userId: string, id: string) {
    const d = await this.raw(userId, id);
    if (d.status !== 'approved') throw new BadRequestException('Approve the text first.');
    await this.db.presence.updateOne({ _id: id, userId, version: d.version }, { $set: { original: d.text, originalAt: new Date(), originalFrom: 'published', liveVersion: d.version } }, { timestamps: false });
    await this.audit.log({ userId, action: 'presence.published', entity: 'presence', entityId: id, meta: { type: d.type, version: d.version } });
    return this.get(userId, id);
  }

  async get(userId: string, id: string) {
    const d = await this.raw(userId, id);
    return { ...d, issues: await this.check(userId, d) };
  }

  async create(userId: string, input: PresenceDraftInput) {
    // The place that keeps your public text has no text of its own yet: write it there.
    const empty: any = input.subjectId ? null : await this.db.presence.findOne({ userId, type: input.type, text: '' }).sort({ updatedAt: -1 }).select('_id').lean();
    if (empty) return this.redraft(userId, String(empty._id), { useAi: input.useAi, voice: input.voice });
    if ((await this.db.presence.countDocuments({ userId })) >= LIMIT) throw new BadRequestException(`You already have ${LIMIT} texts. Delete one first.`);
    const voice = input.voice ?? (input.type.startsWith('biography') ? 'third' : 'first');
    const b = await this.build(userId, input.type, input.subjectId, voice, input.useAi);
    const doc = await this.db.presence.create({ userId, type: input.type, voice, subject: b.subject ?? undefined, text: b.text, sources: b.sources, trace: b.trace, missing: b.missing, generatedBy: b.generatedBy, notice: b.notice });
    await this.audit.log({ userId, action: 'presence.draft', entity: 'presence', entityId: String(doc._id), meta: { type: input.type, by: b.generatedBy } });
    return this.get(userId, String(doc._id));
  }

  /** Saves an edit. The text before it is kept, and an approval no longer holds. */
  private async replace(userId: string, d: any, text: string, extra: Record<string, unknown> = {}) {
    if (text === d.text && !Object.keys(extra).length) return;
    await this.db.presence.updateOne(
      { _id: d._id, userId },
      { $set: { ...extra, text, status: 'draft' }, $unset: { approvedAt: 1 }, $inc: { version: d.text?.trim() ? 1 : 0 }, ...(d.text?.trim() ? { $push: { versions: { $each: [{ version: d.version, text: d.text, at: new Date(), by: d.generatedBy }], $slice: -KEEP } } } : {}) },
    );
  }

  /** Writes it again from today's records. What you had is kept as an earlier version. */
  async redraft(userId: string, id: string, input: { useAi: boolean; voice?: 'first' | 'third' }) {
    const d = await this.raw(userId, id);
    const voice = input.voice ?? d.voice;
    const b = await this.build(userId, d.type, d.subject?.id ? String(d.subject.id) : undefined, voice, input.useAi);
    await this.replace(userId, d, b.text, { voice, sources: b.sources, trace: b.trace, missing: b.missing, generatedBy: b.generatedBy, notice: b.notice });
    return this.get(userId, id);
  }

  async update(userId: string, id: string, input: z.infer<typeof presenceUpdateSchema>) {
    const d = await this.raw(userId, id);
    if (input.original !== undefined) await this.db.presence.updateOne({ _id: id, userId }, { $set: { original: input.original, originalAt: new Date(), originalFrom: 'pasted' } });
    if (input.text !== undefined && input.text !== d.text) await this.replace(userId, d, input.text, { generatedBy: 'user' });
    return this.get(userId, id);
  }

  async restore(userId: string, id: string, version: number) {
    const d = await this.raw(userId, id);
    const v = (d.versions ?? []).find((x: any) => x.version === version);
    if (!v) throw new NotFoundException('That version is not kept any more.');
    await this.replace(userId, d, v.text, { generatedBy: v.by ?? 'user' });
    return this.get(userId, id);
  }

  async approve(userId: string, id: string) {
    const d = await this.raw(userId, id);
    const errors = (await this.check(userId, d)).filter((i) => i.level === 'error');
    if (errors.length) throw new BadRequestException({ message: `Fix this first: ${errors.map((e) => e.message).join(' ')}`, issues: errors });
    await this.db.presence.updateOne({ _id: id, userId, version: d.version }, { $set: { status: 'approved', approvedAt: new Date() } });
    await this.audit.log({ userId, action: 'presence.approved', entity: 'presence', entityId: id, meta: { type: d.type } });
    return this.get(userId, id);
  }

  async remove(userId: string, id: string) {
    await this.raw(userId, id);
    await this.db.presence.deleteOne({ _id: id, userId });
    return { ok: true };
  }

  async export(userId: string, id: string, format: 'pdf' | 'docx' | 'md') {
    const d = await this.raw(userId, id);
    if (!d.text?.trim()) throw new BadRequestException('There is no text yet.');
    const label = PRESENCE_TYPES[d.type as PresenceType].label;
    const name = `${(d.subject?.title ? `${label} ${d.subject.title}` : label).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60)}.${format}`;
    if (format === 'md') return { buf: Buffer.from(d.text), name, mime: 'text/markdown; charset=utf-8' };
    const blocks = markdownBlocks(d.text);
    const first = blocks[0];
    const own = first?.kind === 'heading' && first.level === 1;
    const doc = { title: own ? first.text : label, blocks: own ? blocks.slice(1) : blocks };
    return { buf: format === 'pdf' ? await renderDocPdf(doc) : await renderDocDocx(doc), name, mime: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }
}

const redraftSchema = z.object({ useAi: z.boolean().default(false), voice: z.enum(['first', 'third']).optional() });
const restoreSchema = z.object({ version: z.number().int().min(1) });
const exportQuery = z.object({ format: z.enum(['pdf', 'docx', 'md']).default('pdf') });

@ApiTags('presence')
@Controller('presence')
export class PresenceController {
  constructor(private readonly svc: PresenceService) {}
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @TokenScope('read')
  @Get('studio/:type')
  studio(@CurrentUser() u: AuthUser, @Param('type', new ZodPipe(presenceTypeSchema)) type: PresenceType) {
    return this.svc.studio(u.id, type);
  }
  /** Session only: what is public is for the user to say. */
  @Put('studio/:type/current')
  current(@CurrentUser() u: AuthUser, @Param('type', new ZodPipe(presenceTypeSchema)) type: PresenceType, @Body(new ZodPipe(presenceCurrentSchema)) b: { text: string }) {
    return this.svc.setCurrent(u.id, type, b.text);
  }
  @Post('studio/github_profile/read')
  readGithub(@CurrentUser() u: AuthUser) {
    return this.svc.readGithub(u.id);
  }
  @Get('subjects')
  subjects(@CurrentUser() u: AuthUser) {
    return this.svc.subjects(u.id);
  }
  @TokenScope('prepare')
  @AgentTask('portfolio', 'Draft a text about you')
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(presenceDraftSchema)) b: PresenceDraftInput) {
    return this.svc.create(u.id, b);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(presenceUpdateSchema)) b: z.infer<typeof presenceUpdateSchema>) {
    return this.svc.update(u.id, id, b);
  }
  @AgentTask('portfolio', 'Draft a text about you again')
  @Post(':id/redraft')
  redraft(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(redraftSchema)) b: z.infer<typeof redraftSchema>) {
    return this.svc.redraft(u.id, id, b);
  }
  @Post(':id/restore')
  restore(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(restoreSchema)) b: { version: number }) {
    return this.svc.restore(u.id, id, b.version);
  }
  /** Approving is the user's decision: session only. */
  @Post(':id/approve')
  approve(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.approve(u.id, id);
  }
  @Post(':id/published')
  published(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.published(u.id, id);
  }
  @Get(':id/export')
  async export(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(exportQuery)) q: { format: 'pdf' | 'docx' | 'md' }, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.export(u.id, id, q.format);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
    return new StreamableFile(f.buf);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}
