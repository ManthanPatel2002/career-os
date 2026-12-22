import { Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PROFILE_ITEM_TYPES, normalizeSkill, profileItemSchema, profileItemUpdateSchema, profileSchema, seniorityFromYears, skillCategory, skillKey, type LocationTier, type MatchProfileInput, type ProfileInput, type ProfileItemInput, type ProfileItemType, type WorkMode, DEFAULT_LOCATION_TIERS, cleanLocationPreferences, DEFAULT_LOCATION_PREFERENCES, type LocationPreferences } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';

const TRUSTED = ['verified', 'user'];

function monthsBetween(start?: string | null, end?: string | null): number {
  if (!start) return 0;
  const s = new Date(start.length === 4 ? `${start}-01-01` : `${start.slice(0, 7)}-01`);
  const e = end ? new Date(end.length === 4 ? `${end}-12-01` : `${end.slice(0, 7)}-01`) : new Date();
  return Math.max(0, (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth()));
}

@Injectable()
export class ProfileService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async get(userId: string) {
    let p = await this.db.profiles.findOne({ userId }).lean();
    if (!p) p = (await this.db.profiles.create({ userId })).toObject();
    return p;
  }

  async update(userId: string, input: ProfileInput) {
    const set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
      if (v === undefined) continue;
      if ((k === 'preferences' || k === 'links') && v && typeof v === 'object') {
        for (const [kk, vv] of Object.entries(v)) if (vv !== undefined) set[`${k}.${kk}`] = vv;
      } else set[k] = v;
      if (!['preferences', 'links'].includes(k)) set[`fieldVerification.${k}`] = 'user';
    }
    const p = await this.db.profiles.findOneAndUpdate({ userId }, { $set: set, $inc: { profileVersion: 1 } }, { new: true, upsert: true }).lean();
    await this.audit.log({ userId, action: 'profile.update', meta: { fields: Object.keys(input) } });
    return p;
  }

  /** The user's location preferences, or the editable defaults when none are saved. */
  async locationPrefs(userId: string): Promise<LocationPreferences> {
    const p: any = await this.get(userId);
    return p.preferences?.locations ? cleanLocationPreferences(p.preferences.locations) : DEFAULT_LOCATION_PREFERENCES;
  }

  async bumpVersion(userId: string) {
    await this.db.profiles.updateOne({ userId }, { $inc: { profileVersion: 1 } });
  }

  async listItems(userId: string, type?: ProfileItemType) {
    const q: Record<string, unknown> = { userId, deletedAt: null };
    if (type) q.type = type;
    return this.db.items.find(q).sort({ type: 1, order: 1, startDate: -1, createdAt: 1 }).limit(500).lean();
  }

  async createItem(userId: string, input: ProfileItemInput, source = 'manual') {
    if (input.type === 'skill') {
      input.title = normalizeSkill(input.title);
      input.category = input.category || skillCategory(input.title);
      const existing = await this.db.items.findOne({ userId, type: 'skill', deletedAt: null, title: new RegExp(`^${input.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
      if (existing) return existing.toObject();
    }
    const item = await this.db.items.create({ ...input, userId, source, verification: input.verification ?? (source === 'manual' ? 'user' : 'extracted') });
    await this.bumpVersion(userId);
    return item.toObject();
  }

  async updateItem(userId: string, id: string, input: Partial<ProfileItemInput>) {
    if (input.type === 'skill' && input.title) input.title = normalizeSkill(input.title);
    const item = await this.db.items.findOneAndUpdate({ _id: id, userId, deletedAt: null }, { $set: input }, { new: true }).lean();
    if (!item) throw new NotFoundException('Item not found');
    await this.bumpVersion(userId);
    return item;
  }

  async verify(userId: string, ids: string[], state: 'verified' | 'extracted' | 'user') {
    const r = await this.db.items.updateMany({ _id: { $in: ids }, userId, deletedAt: null }, { $set: { verification: state } });
    await this.bumpVersion(userId);
    await this.audit.log({ userId, action: 'profile.verify', meta: { count: r.modifiedCount, state } });
    return { updated: r.modifiedCount };
  }

  async removeItem(userId: string, id: string) {
    const r = await this.db.items.updateOne({ _id: id, userId, deletedAt: null }, { $set: { deletedAt: new Date() } });
    if (!r.matchedCount) throw new NotFoundException('Item not found');
    await this.bumpVersion(userId);
    return { ok: true };
  }

  async reorder(userId: string, ids: string[]) {
    await Promise.all(ids.map((id, i) => this.db.items.updateOne({ _id: id, userId }, { $set: { order: i } })));
    return { ok: true };
  }

  /** Years of professional experience: user override, else sum of non-overlapping verified experience. */
  async totalYears(userId: string, profile?: any): Promise<number> {
    const p = profile ?? (await this.get(userId));
    if (typeof p.totalYearsExperience === 'number') return p.totalYearsExperience;
    const exps = await this.db.items.find({ userId, type: 'experience', deletedAt: null, verification: { $in: TRUSTED } }).lean();
    const months = exps.reduce((a: number, e: any) => a + monthsBetween(e.startDate, e.current ? null : e.endDate), 0);
    return Math.round((months / 12) * 10) / 10;
  }

  async completeness(userId: string) {
    const p: any = await this.get(userId);
    const items = await this.listItems(userId);
    const by = (t: string) => items.filter((i: any) => i.type === t);
    const checks: Array<{ key: string; label: string; ok: boolean; hint: string }> = [
      { key: 'headline', label: 'Professional headline', ok: !!p.headline, hint: 'Add a headline in Career Profile.' },
      { key: 'summary', label: 'Professional summary', ok: !!p.summary, hint: 'Write or import a summary.' },
      { key: 'contact', label: 'Contact details', ok: !!(p.email && p.phone && p.location), hint: 'Email, phone and location.' },
      { key: 'experience', label: 'Work experience', ok: by('experience').length > 0, hint: 'Add or import experience.' },
      { key: 'skills', label: 'Skills (5+)', ok: by('skill').length >= 5, hint: 'Add your technical skills.' },
      { key: 'projects', label: 'Projects', ok: by('project').length > 0, hint: 'Add projects or import from GitHub.' },
      { key: 'education', label: 'Education', ok: by('education').length > 0, hint: 'Add your degree.' },
      { key: 'links', label: 'GitHub / LinkedIn links', ok: !!(p.links?.github && p.links?.linkedin), hint: 'Add profile links.' },
      { key: 'salary', label: 'Salary expectation', ok: p.preferences?.expectedSalaryMin != null, hint: 'Set expected CTC in Preferences.' },
      { key: 'notice', label: 'Notice period', ok: p.preferences?.noticePeriodDays != null, hint: 'Set notice period in Preferences.' },
      { key: 'verified', label: 'All extracted items reviewed', ok: !items.some((i: any) => i.verification === 'extracted'), hint: 'Review items marked "AI-extracted" in Verification.' },
    ];
    const done = checks.filter((c) => c.ok).length;
    return { percent: Math.round((done / checks.length) * 100), checks, unverifiedCount: items.filter((i: any) => i.verification === 'extracted').length };
  }

  /** Inputs for the deterministic matcher: only verified/user-entered evidence counts as verified. */
  async matchInput(userId: string): Promise<MatchProfileInput & { profileVersion: number }> {
    const p: any = await this.get(userId);
    const items: any[] = await this.listItems(userId);
    const exps = items.filter((i) => i.type === 'experience');
    const projects = items.filter((i) => i.type === 'project');
    const evidenceText = [...exps, ...projects].map((i) => [i.title, i.description, ...(i.bullets ?? []), ...(i.skills ?? [])].join(' ')).join('\n').toLowerCase();
    const skillItems = items.filter((i) => i.type === 'skill');
    const years = await this.totalYears(userId, p);
    return {
      profileVersion: p.profileVersion ?? 1,
      skills: skillItems.map((s) => ({
        name: s.title,
        evidenceCount: evidenceText.split(s.title.toLowerCase()).length - 1,
        verified: TRUSTED.includes(s.verification) && s.verification !== 'extracted',
      })),
      totalYears: years,
      seniority: seniorityFromYears(years),
      experienceTexts: exps.map((e) => ({ id: String(e._id), label: `${e.title}${e.organization ? ` @ ${e.organization}` : ''}`, text: [e.title, e.description, ...(e.bullets ?? [])].join('\n') })),
      projects: projects.map((pr) => ({ id: String(pr._id), name: pr.title, text: [pr.title, pr.description, ...(pr.bullets ?? [])].join('\n'), skills: pr.skills ?? [] })),
      preferredTiers: (p.preferences?.locationTiers ?? DEFAULT_LOCATION_TIERS) as LocationTier[],
      preferredWorkModes: (p.preferences?.workModes ?? []) as WorkMode[],
      hasDegree: items.some((i) => i.type === 'education' && /bachelor|master|b\.?e|b\.?tech|m\.?tech|degree|mca|bca/i.test(i.title)),
      certifications: items.filter((i) => i.type === 'certification').map((c) => c.title),
      expectedSalaryMin: p.preferences?.expectedSalaryMin ?? null,
      salaryCurrency: p.preferences?.salaryCurrency ?? 'INR',
      targetTitles: [...(p.preferences?.jobTitles ?? []), p.headline ?? '', ...exps.map((e) => e.title)].filter(Boolean),
      careerFields: p.preferences?.careerFields ?? [],
    };
  }

  /**
   * Text block of TRUSTED facts used in AI prompts. Extracted-but-unverified items are excluded,
   * so generated documents can only use what the user has confirmed.
   */
  async profileBlock(userId: string, opts: { includeContact?: boolean } = {}): Promise<{ text: string; allowedSkills: string[]; evidenceText: string }> {
    const p: any = await this.get(userId);
    const items: any[] = (await this.listItems(userId)).filter((i) => TRUSTED.includes(i.verification));
    const years = await this.totalYears(userId, p);
    const lines: string[] = [];
    lines.push(`Name: ${p.fullName ?? 'n/a'}`);
    if (p.headline) lines.push(`Headline: ${p.headline}`);
    lines.push(`Total professional experience: ${years} years`);
    if (opts.includeContact) lines.push(`Contact: ${[p.email, p.phone, p.location].filter(Boolean).join(' | ')}`);
    if (p.location) lines.push(`Location: ${p.location}`);
    if (p.summary) lines.push(`Summary: ${p.summary}`);
    const sec = (t: string, title: string, fmt: (i: any) => string) => {
      const list = items.filter((i) => i.type === t);
      if (list.length) lines.push(`\n## ${title}\n${list.map(fmt).join('\n')}`);
    };
    sec('experience', 'Experience', (e) => `[exp:${e._id}] ${e.title}${e.organization ? `, ${e.organization}` : ''}${e.location ? `, ${e.location}` : ''} (${e.startDate ?? '?'} – ${e.current ? 'Present' : (e.endDate ?? '?')})\n${(e.bullets ?? []).map((b: string) => `  - ${b}`).join('\n')}${e.description ? `\n  ${e.description}` : ''}`);
    sec('project', 'Projects', (pr) => `[proj:${pr._id}] ${pr.title}${pr.organization ? ` (${pr.organization})` : ''}${pr.url ? ` ${pr.url}` : ''}\n  Tech: ${(pr.skills ?? []).join(', ')}\n${(pr.bullets ?? []).map((b: string) => `  - ${b}`).join('\n')}${pr.description ? `\n  ${pr.description}` : ''}`);
    sec('skill', 'Skills', (s) => `- ${s.title}${s.category ? ` (${s.category})` : ''}`);
    sec('education', 'Education', (e) => `- ${e.title}${e.organization ? `, ${e.organization}` : ''} (${e.startDate ?? ''}–${e.endDate ?? ''})${e.level ? ` ${e.level}` : ''}${e.description ? ` ${e.description}` : ''}`);
    sec('certification', 'Certifications', (c) => `- ${c.title}${c.organization ? `, ${c.organization}` : ''}`);
    sec('achievement', 'Achievements', (a) => `- ${a.title}${a.description ? `: ${a.description}` : ''}`);
    if (p.softSkills?.length) lines.push(`\nSoft skills: ${p.softSkills.join(', ')}`);
    const text = lines.join('\n');
    return { text, allowedSkills: items.filter((i) => i.type === 'skill').map((s) => s.title), evidenceText: text };
  }

  /** Merge a list of skill names into the profile (used by resume import and GitHub). */
  async upsertSkills(userId: string, names: Array<{ name: string; category?: string | null }>, source: string, verification: 'extracted' | 'user' | 'verified', evidence?: string) {
    const existing = await this.db.items.find({ userId, type: 'skill', deletedAt: null }).lean();
    const have = new Map(existing.map((s: any) => [skillKey(s.title), s]));
    let created = 0;
    for (const n of names) {
      const title = normalizeSkill(n.name);
      if (!title || title.length > 80) continue;
      const cur: any = have.get(skillKey(title));
      if (cur) {
        if (evidence && !(cur.evidence ?? []).includes(evidence)) await this.db.items.updateOne({ _id: cur._id }, { $addToSet: { evidence } });
        continue;
      }
      const doc = await this.db.items.create({ userId, type: 'skill', title, category: n.category || skillCategory(title), source, verification, evidence: evidence ? [evidence] : [] });
      have.set(skillKey(title), doc.toObject());
      created++;
    }
    if (created) await this.bumpVersion(userId);
    return created;
  }
}

const verifySchema = z.object({ ids: z.array(z.string().max(40)).min(1).max(500), state: z.enum(['verified', 'extracted', 'user']).default('verified') });
const reorderSchema = z.object({ ids: z.array(z.string().max(40)).max(500) });
const typeQuery = z.object({ type: z.enum(PROFILE_ITEM_TYPES).optional() });

@ApiTags('profile')
@Controller('profile')
export class ProfileController {
  constructor(private readonly svc: ProfileService) {}

  @TokenScope('read')

  @Get()
  get(@CurrentUser() u: AuthUser) {
    return this.svc.get(u.id);
  }
  @Put()
  update(@CurrentUser() u: AuthUser, @Body(new ZodPipe(profileSchema)) body: ProfileInput) {
    return this.svc.update(u.id, body);
  }
  @TokenScope('read')
  @Get('completeness')
  completeness(@CurrentUser() u: AuthUser) {
    return this.svc.completeness(u.id);
  }
  @TokenScope('read')
  @Get('summary')
  async summary(@CurrentUser() u: AuthUser) {
    const m = await this.svc.matchInput(u.id);
    return { totalYears: m.totalYears, seniority: m.seniority, skills: m.skills.length, verifiedSkills: m.skills.filter((s) => s.verified).length, projects: m.projects.length, experiences: m.experienceTexts.length };
  }
  @TokenScope('read')
  @Get('items')
  items(@CurrentUser() u: AuthUser, @Query(new ZodPipe(typeQuery)) q: { type?: ProfileItemType }) {
    return this.svc.listItems(u.id, q.type);
  }
  @Post('items')
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(profileItemSchema)) body: ProfileItemInput) {
    return this.svc.createItem(u.id, body);
  }
  @Patch('items/:id')
  updateItem(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(profileItemUpdateSchema)) body: Partial<ProfileItemInput>) {
    return this.svc.updateItem(u.id, id, body);
  }
  @Delete('items/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.removeItem(u.id, id);
  }
  @Post('items/verify')
  verify(@CurrentUser() u: AuthUser, @Body(new ZodPipe(verifySchema)) body: z.infer<typeof verifySchema>) {
    return this.svc.verify(u.id, body.ids, body.state);
  }
  @Post('items/reorder')
  reorder(@CurrentUser() u: AuthUser, @Body(new ZodPipe(reorderSchema)) body: z.infer<typeof reorderSchema>) {
    return this.svc.reorder(u.id, body.ids);
  }
}

/** Convenience REST resources required by the API design (/projects, /skills ...). */
function typedController(type: ProfileItemType, path: string) {
  @ApiTags('profile')
  @Controller(path)
  class TypedItemsController {
    constructor(readonly svc: ProfileService) {}
    @Get()
    list(@CurrentUser() u: AuthUser) {
      return this.svc.listItems(u.id, type);
    }
    @Post()
    create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(profileItemSchema.omit({ type: true }))) body: Omit<ProfileItemInput, 'type'>) {
      return this.svc.createItem(u.id, { ...body, type });
    }
    @Patch(':id')
    update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(profileItemUpdateSchema)) body: Partial<ProfileItemInput>) {
      return this.svc.updateItem(u.id, id, { ...body, type });
    }
    @Delete(':id')
    remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
      return this.svc.removeItem(u.id, id);
    }
  }
  Object.defineProperty(TypedItemsController, 'name', { value: `${path[0].toUpperCase()}${path.slice(1)}Controller` });
  return TypedItemsController;
}

@Module({
  providers: [ProfileService],
  controllers: [
    ProfileController,
    typedController('experience', 'experience'),
    typedController('skill', 'skills'),
    typedController('education', 'education'),
    typedController('certification', 'certifications'),
    typedController('project', 'projects'),
    typedController('achievement', 'achievements'),
  ],
  exports: [ProfileService],
})
export class ProfileModule {}
