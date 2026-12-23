import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PROFILE_ITEM_TYPES, skillName, profileItemSchema, profileItemUpdateSchema, profileSchema, seniorityFromYears, skillCategory, type LocationTier, type MatchProfileInput, type ProfileInput, type ProfileItemInput, type ProfileItemType, type WorkMode, DEFAULT_LOCATION_TIERS, cleanLocationPreferences, extraKindMissing, EXTRA_KINDS, type ExtraKind, DEFAULT_LOCATION_PREFERENCES, type LocationPreferences, checkAchievement, coveredMonths, isExpired, skillEvidence, type EvidenceRef, type EvidenceSource, type ResolvedRef } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';

export const TRUSTED = ['verified', 'user'];
/** Facts whose source is kept field by field. */
export const FACT_FIELDS = ['title', 'organization', 'location', 'startDate', 'endDate', 'current', 'description', 'bullets', 'skills', 'url', 'level', 'expiresAt', 'credentialId', 'employmentType', 'details'] as const;
/** Where each filled field came from, its state and its day. Without a note of its own a field has those of the entry. */
export function fieldEvidence(i: any): Record<string, { source: string; state: string; at: Date | null }> {
  const whole = { source: i.source ?? 'manual', state: i.verification ?? 'user', at: i.verifiedAt ?? i.createdAt ?? null };
  return Object.fromEntries(FACT_FIELDS.filter((k) => i[k] != null && i[k] !== '' && !(Array.isArray(i[k]) && !i[k].length)).map((k) => { const f = i.fields?.[k]; return [k, f ? { ...f, state: whole.state === 'extracted' || f.state === 'user' ? f.state : whole.state } : whole]; }));
}

/** A profile item as evidence for skills. */
export function evidenceSource(i: any): EvidenceSource {
  return { kind: i.type, id: String(i._id), label: `${i.title}${i.organization ? ` @ ${i.organization}` : ''}`, text: [i.title, i.description, ...(i.bullets ?? [])].filter(Boolean).join('\n'), skills: i.skills ?? [], startDate: i.startDate, endDate: i.endDate, current: i.current };
}

/** An email as evidence: who wrote it and what it was about. The text stays in the inbox. */
export const emailLabel = (e: any): string => `Email ${e.direction === 'inbound' ? `from ${e.from ?? 'unknown'}` : `to ${e.to ?? 'unknown'}`}: ${e.subject || 'no subject'}`.slice(0, 200);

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
      if (!['preferences', 'links'].includes(k)) {
        set[`fieldVerification.${k}`] = 'user';
        set[`fieldSource.${k}`] = { source: 'manual', at: new Date() };
      }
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
    if (extraKindMissing(input)) throw new BadRequestException('Choose what kind of entry this is.');
    if (input.type === 'skill') {
      input.title = skillName(input.title);
      input.category = input.category || skillCategory(input.title);
      const existing = await this.db.items.findOne({ userId, type: 'skill', deletedAt: null, title: new RegExp(`^${input.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
      // You typed a skill that was only read from a CV or repository: that is you confirming it.
      if (existing && source === 'manual' && existing.verification === 'extracted') return this.updateItem(userId, String(existing._id), { verification: input.verification ?? 'user' });
      if (existing) return existing.toObject();
    }
    await this.checkProof(userId, input.evidenceRefs);
    const item = await this.db.items.create({ ...input, userId, source, verification: input.verification ?? (source === 'manual' ? 'user' : 'extracted'), ...(input.verification === 'verified' ? { verifiedAt: new Date() } : {}) });
    await this.bumpVersion(userId);
    return item.toObject();
  }

  /** What is linked to an entry as proof must be the user's own, exist, and be something other than the entry itself. */
  private async checkProof(userId: string, refs?: EvidenceRef[], itemId?: string) {
    if (!refs?.length) return;
    if (refs.some((r) => r.id && r.id === itemId)) throw new BadRequestException('An entry cannot prove itself. Link a document, page or repository.');
    const known = itemId ? new Set((((await this.db.items.findOne({ _id: itemId, userId }).select('evidenceRefs').lean()) as any)?.evidenceRefs ?? []).map((r: any) => `${r.kind}:${r.id}`)) : new Set();
    if ((await this.resolveRefs(userId, refs)).some((r) => !r.found && !known.has(`${r.kind}:${r.id}`))) throw new BadRequestException('Evidence not found');
  }

  async updateItem(userId: string, id: string, input: Partial<ProfileItemInput>) {
    if (input.type === 'skill' && input.title) input.title = skillName(input.title);
    await this.checkProof(userId, input.evidenceRefs, id);
    const before: any = await this.db.items.findOne({ _id: id, userId, deletedAt: null }).select('-evidenceRefs').lean();
    if (!before) throw new NotFoundException('Item not found');
    if (before.type === 'extra' && 'category' in input && extraKindMissing({ type: 'extra', category: input.category })) throw new BadRequestException('Choose what kind of entry this is.');
    const at = new Date();
    // What you type is confirmed by you, field by field. The rest of the entry keeps its source.
    const typed = FACT_FIELDS.filter((k) => k in input && JSON.stringify((input as any)[k] ?? null) !== JSON.stringify(before[k] ?? null));
    const set = { ...input, ...Object.fromEntries(typed.map((k) => [`fields.${k}`, { source: 'manual', state: 'user', at }])), ...(input.verification ? { verifiedAt: input.verification === 'verified' ? at : null } : {}) };
    const item = await this.db.items.findOneAndUpdate({ _id: id, userId, deletedAt: null }, { $set: set }, { new: true }).lean();
    if (!item) throw new NotFoundException('Item not found');
    // Scores worked out earlier name the projects that fit. One taken out of applications must not come back through them.
    if (input.inApplications === false) await this.db.matches.updateMany({ userId, 'result.relevantProjects.id': id }, { $pull: { 'result.relevantProjects': { id } } });
    await this.bumpVersion(userId);
    return item;
  }

  async verify(userId: string, ids: string[], state: 'verified' | 'extracted' | 'user') {
    const r = await this.db.items.updateMany({ _id: { $in: ids }, userId, deletedAt: null }, { $set: { verification: state, verifiedAt: state === 'verified' ? new Date() : null } });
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

  /** Years of professional experience: user override, else confirmed roles, with overlapping ones counted once. */
  async totalYears(userId: string, profile?: any): Promise<number> {
    const p = profile ?? (await this.get(userId));
    if (typeof p.totalYearsExperience === 'number') return p.totalYearsExperience;
    const exps = await this.db.items.find({ userId, type: 'experience', deletedAt: null, verification: { $in: TRUSTED } }).lean();
    return Math.round((coveredMonths(exps as any[]) / 12) * 10) / 10;
  }

  async completeness(userId: string) {
    const p: any = await this.get(userId);
    const items = await this.listItems(userId);
    const by = (t: string) => items.filter((i: any) => i.type === t);
    const checks: Array<{ key: string; label: string; ok: boolean; hint: string }> = [
      { key: 'headline', label: 'Professional headline', ok: !!p.headline, hint: 'Add it under Edit profile.' },
      { key: 'summary', label: 'Professional summary', ok: !!p.summary, hint: 'Write or import a summary.' },
      { key: 'contact', label: 'Contact details', ok: !!(p.email && p.phone && p.location), hint: 'Email, phone and location.' },
      { key: 'experience', label: 'Work experience', ok: by('experience').length > 0, hint: 'Add or import experience.' },
      { key: 'skills', label: 'Skills (5+)', ok: by('skill').length >= 5, hint: 'Add your technical skills.' },
      { key: 'projects', label: 'Projects', ok: by('project').length > 0, hint: 'Add projects or import from GitHub.' },
      { key: 'education', label: 'Education', ok: by('education').length > 0, hint: 'Add your degree.' },
      { key: 'links', label: 'GitHub / LinkedIn links', ok: !!(p.links?.github && p.links?.linkedin), hint: 'Add profile links.' },
      { key: 'salary', label: 'Salary expectation', ok: p.preferences?.expectedSalaryMin != null, hint: 'Set your expected pay under Edit profile.' },
      { key: 'notice', label: 'Notice period', ok: p.preferences?.noticePeriodDays != null, hint: 'Set it under Edit profile.' },
      { key: 'verified', label: 'Every entry confirmed', ok: !items.some((i: any) => i.verification === 'extracted'), hint: 'Confirm or remove what was read from your resume or GitHub.' },
    ];
    const done = checks.filter((c) => c.ok).length;
    return { percent: Math.round((done / checks.length) * 100), checks, unverifiedCount: items.filter((i: any) => i.verification === 'extracted').length };
  }

  /** Inputs for the deterministic matcher: only verified/user-entered evidence counts as verified. */
  async matchInput(userId: string): Promise<MatchProfileInput & { profileVersion: number; employmentTypes: string[] }> {
    const p: any = await this.get(userId);
    const items: any[] = await this.listItems(userId);
    const exps = items.filter((i) => i.type === 'experience');
    const projects = items.filter((i) => i.type === 'project');
    const work = [...exps, ...projects].map(evidenceSource);
    const skillItems = items.filter((i) => i.type === 'skill');
    const years = await this.totalYears(userId, p);
    return {
      profileVersion: p.profileVersion ?? 1,
      skills: skillItems.map((s) => ({
        name: s.title,
        evidenceCount: skillEvidence(s.title, work).refs.length,
        verified: TRUSTED.includes(s.verification) && s.verification !== 'extracted',
      })),
      totalYears: years,
      seniority: seniorityFromYears(years),
      experienceTexts: exps.map((e) => ({ id: String(e._id), label: `${e.title}${e.organization ? ` @ ${e.organization}` : ''}`, text: [e.title, e.description, ...(e.bullets ?? [])].join('\n') })),
      // A project kept out of applications still shows a skill, but is never named to an employer.
      projects: projects.filter((pr) => pr.inApplications !== false).map((pr) => ({ id: String(pr._id), name: pr.title, text: [pr.title, pr.description, ...(pr.bullets ?? [])].join('\n'), skills: pr.skills ?? [] })),
      preferredTiers: (p.preferences?.locationTiers ?? DEFAULT_LOCATION_TIERS) as LocationTier[],
      preferredWorkModes: (p.preferences?.workModes ?? []) as WorkMode[],
      hasDegree: items.some((i) => i.type === 'education' && /bachelor|master|b\.?e|b\.?tech|m\.?tech|degree|mca|bca/i.test(i.title)),
      certifications: items.filter((i) => i.type === 'certification' && !isExpired(i.expiresAt)).map((c) => c.title),
      expectedSalaryMin: p.preferences?.expectedSalaryMin ?? null,
      salaryCurrency: p.preferences?.salaryCurrency ?? 'INR',
      targetTitles: [...(p.preferences?.jobTitles ?? []), p.headline ?? '', ...exps.map((e) => e.title)].filter(Boolean),
      careerFields: p.preferences?.careerFields ?? [],
      employmentTypes: p.preferences?.employmentTypes ?? [],
    };
  }

  /**
   * Text block of TRUSTED facts used in AI prompts. Extracted-but-unverified items are excluded,
   * so generated documents can only use what the user has confirmed.
   */
  async profileBlock(userId: string, opts: { includeContact?: boolean } = {}): Promise<{ text: string; allowedSkills: string[]; evidenceText: string }> {
    const p: any = await this.get(userId);
    const items: any[] = (await this.listItems(userId)).filter((i) => TRUSTED.includes(i.verification) && i.inApplications !== false);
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
    sec('certification', 'Certifications', (c) => `- ${c.title}${c.organization ? `, ${c.organization}` : ''}${isExpired(c.expiresAt) ? ` (expired ${c.expiresAt})` : ''}`);
    sec('achievement', 'Achievements', (a) => `- ${a.title}${a.description ? `: ${a.description}` : ''}`);
    sec('extra', 'Languages, awards and more', (x) => `- ${EXTRA_KINDS[x.category as ExtraKind] ?? 'Other'}: ${x.title}${x.organization ? `, ${x.organization}` : ''}${x.level ? ` (${x.level})` : ''}${x.description ? `: ${x.description}` : ''}`);
    const vault = await this.usableAchievements(userId);
    if (vault.length) lines.push(`\n## Achievements with evidence\n${vault.map((a) => `[ach:${a._id}] ${a.title}: ${[a.situation, a.task, a.action, a.result].filter(Boolean).join(' ')}`).join('\n')}`);
    if (p.softSkills?.length) lines.push(`\nSoft skills: ${p.softSkills.join(', ')}`);
    const text = lines.join('\n');
    return { text, allowedSkills: items.filter((i) => i.type === 'skill').map((s) => s.title), evidenceText: text };
  }

  /** Look up evidence links. A deleted, foreign or unconfirmed record comes back as found: false. */
  async resolveRefs(userId: string, refs: EvidenceRef[]): Promise<ResolvedRef[]> {
    const ids = (...kinds: string[]) => refs.filter((r) => kinds.includes(r.kind) && r.id).map((r) => r.id as string);
    const [items, docs, repos, achievements, emails]: any[][] = await Promise.all([
      this.db.items.find({ userId, deletedAt: null, verification: { $in: TRUSTED }, _id: { $in: ids('experience', 'project', 'certification') } }).select('type title organization').lean(),
      this.db.documents.find({ userId, deletedAt: null, _id: { $in: ids('document') } }).select('title').lean(),
      this.db.repos.find({ userId, _id: { $in: ids('github') } }).select('fullName').lean(),
      this.db.achievements.find({ userId, deletedAt: null, _id: { $in: ids('achievement') } }).select('title').lean(),
      this.db.emails.find({ userId, _id: { $in: ids('email') } }).select('direction from to subject').lean(),
    ]);
    const label = new Map<string, string>([
      ...items.map((i): [string, string] => [`${i.type}:${i._id}`, `${i.title}${i.organization ? ` @ ${i.organization}` : ''}`]),
      ...docs.map((d): [string, string] => [`document:${d._id}`, d.title]),
      ...repos.map((r): [string, string] => [`github:${r._id}`, r.fullName]),
      ...achievements.map((a): [string, string] => [`achievement:${a._id}`, a.title]),
      ...emails.map((e): [string, string] => [`email:${e._id}`, emailLabel(e)]),
    ]);
    return refs.map((r) => {
      if (r.kind === 'link') return { ...r, label: r.label || r.url, found: !!r.url };
      const l = label.get(`${r.kind}:${r.id}`);
      return { ...r, label: l ?? r.label ?? null, found: l !== undefined };
    });
  }

  /** Vault achievements that may appear in applications: ready, shareable, and still passing every check. */
  async usableAchievements(userId: string): Promise<any[]> {
    const xs: any[] = await this.db.achievements.find({ userId, deletedAt: null, status: 'ready', visibility: { $in: ['shareable', 'public'] } }).sort({ date: -1, updatedAt: -1 }).limit(50).lean();
    const ok = await Promise.all(xs.map(async (a) => !checkAchievement(a, await this.resolveRefs(userId, a.evidenceRefs ?? [])).issues.some((i) => i.level === 'error')));
    return xs.filter((_, i) => ok[i]);
  }

  /** Merge a list of skill names into the profile (used by resume import and GitHub). */
  async upsertSkills(userId: string, names: Array<{ name: string; category?: string | null }>, source: string, verification: 'extracted' | 'user' | 'verified', evidence?: string) {
    const existing = await this.db.items.find({ userId, type: 'skill', deletedAt: null }).lean();
    // The same name in another spelling is the same skill. A related one, such as Jenkins beside CI/CD, is another.
    const key = (s: string) => skillName(s).toLowerCase();
    const have = new Map(existing.map((s: any) => [key(s.title), s]));
    let created = 0;
    for (const n of names) {
      const title = skillName(n.name);
      if (!title || title.length > 80) continue;
      const cur: any = have.get(key(title));
      if (cur) {
        const confirm = verification === 'verified' && cur.verification === 'extracted';
        if ((evidence && !(cur.evidence ?? []).includes(evidence)) || confirm) await this.db.items.updateOne({ _id: cur._id }, { ...(evidence ? { $addToSet: { evidence } } : {}), ...(confirm ? { $set: { verification, verifiedAt: new Date() } } : {}) });
        continue;
      }
      const doc = await this.db.items.create({ userId, type: 'skill', title, category: n.category || skillCategory(title), source, verification, evidence: evidence ? [evidence] : [] });
      have.set(key(title), doc.toObject());
      created++;
    }
    if (created) await this.bumpVersion(userId);
    return created;
  }
}

/** Skills by group, with how many roles and projects show each one. Those count most in a match score. */
function skillGroups(items: any[]) {
  const work = items.filter((i) => ['experience', 'project'].includes(i.type)).map(evidenceSource);
  const by = new Map<string, Array<{ id: string; title: string; verification: string; proof: number; core: boolean }>>();
  for (const s of items.filter((i) => i.type === 'skill')) {
    const group = s.category || skillCategory(s.title) || 'Other';
    const proof = skillEvidence(s.title, work).refs.length;
    by.set(group, [...(by.get(group) ?? []), { id: String(s._id), title: s.title, verification: s.verification, proof, core: proof > 0 && TRUSTED.includes(s.verification) }]);
  }
  return [...by].map(([name, skills]) => ({ name, skills: skills.sort((a, b) => Number(b.core) - Number(a.core) || b.proof - a.proof) })).sort((a, b) => b.skills.length - a.skills.length);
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
  @Get('skill-groups')
  async skillGroups(@CurrentUser() u: AuthUser) {
    return skillGroups(await this.svc.listItems(u.id));
  }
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
  /** Source, state and day of every field of one entry. */
  @Get('items/:id/fields')
  async fields(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    const i = (await this.svc.listItems(u.id)).find((x: any) => String(x._id) === id);
    if (!i) throw new NotFoundException('Item not found');
    return fieldEvidence(i);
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
