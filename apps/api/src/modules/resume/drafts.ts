/**
 * Drafts and fixed versions of resumes.
 *
 * A draft holds wording and a copy of the facts it uses. The copy is renewed only when the user takes a change of the profile
 * over. Approving writes a complete, append-only record; editing afterwards makes a new draft and leaves that record alone.
 */
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { buildResume, changeSummary, compareResumes, entryIds, factChanges, itemFacts, personFacts, skillKey, RESUME_ENTRY_KEYS, type ItemFacts, type LeftOut, type ProfileItemInput, type ResumeContent, type ResumeCreate, type ResumeDocument, type ResumeFacts, type ResumePatch, type ResumeVersionInput } from '@careeros/shared';
import { DEFAULT_TEMPLATE, resolveLook, type Look } from '@careeros/document-engine';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { ProfileService, TRUSTED } from '../profile/profile';

/** What a resume is put together from. Records from before the facts were copied have none. */
export interface ResumeParts { content?: ResumeContent | null; facts?: ResumeFacts | null }
const AUTOSAVE = 'autosaved';
/** Autosaves within this time are one state in the history. */
const ONE_SITTING = 10 * 60_000;
const KEEP_STATES = 40;
const KEY_OF: Record<string, (typeof RESUME_ENTRY_KEYS)[number]> = { experience: 'experienceIds', project: 'projectIds', education: 'educationIds', certification: 'certificationIds', extra: 'extraIds' };
export const contentHash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const id24 = (x: unknown) => /^[a-f0-9]{24}$/.test(String(x));

@Injectable()
export class ResumeDrafts {
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly audit: AuditService,
  ) {}

  // ---------- facts ----------

  /** The facts as they are in the profile now. */
  private async live(userId: string, ids: string[]): Promise<{ person: ReturnType<typeof personFacts>; items: Record<string, ItemFacts> }> {
    const [p, items]: any[] = await Promise.all([this.profile.get(userId), this.db.items.find({ _id: { $in: ids.filter(id24) }, userId, deletedAt: null }).lean()]);
    return { person: personFacts(p), items: Object.fromEntries(items.map((i: any) => [String(i._id), itemFacts(i)])) };
  }

  /** Copies the facts of entries the draft did not hold yet, and leaves the others as they are. */
  private async withFacts(userId: string, content: Partial<ResumeContent>, had?: ResumeFacts | null): Promise<ResumeFacts> {
    const ids = entryIds(content);
    const fresh = ids.filter((id) => !had?.items?.[id]);
    if (had && !fresh.length) return { ...had, items: Object.fromEntries(ids.map((id) => [id, had.items[id]!])) };
    const now = await this.live(userId, fresh);
    if (fresh.some((id) => !now.items[id])) throw new BadRequestException('Resume references items that are not in your profile');
    return { takenAt: had?.takenAt ?? new Date().toISOString(), person: had?.person ?? now.person, items: Object.fromEntries(ids.map((id) => [id, had?.items?.[id] ?? now.items[id]!])) };
  }

  /** The page as it would be exported, and what is left out of it because it is not confirmed. */
  async build(userId: string, r: ResumeParts, all = false): Promise<{ document: ResumeDocument; leftOut: LeftOut }> {
    const c = r.content ?? ({ name: '', skills: [], experienceIds: [], projectIds: [], educationIds: [] } as ResumeContent);
    const ids = entryIds(c);
    const [now, skills]: [Awaited<ReturnType<ResumeDrafts['live']>>, any[]] = await Promise.all([this.live(userId, ids), this.db.items.find({ userId, type: 'skill', deletedAt: null, verification: { $in: TRUSTED } }).select('title category').lean()]);
    const facts = r.facts?.items ? r.facts : { ...now };
    // Confirmed is what the profile says today; an entry that was removed there keeps the state it was copied with.
    return buildResume(c, facts, { all, skills, confirmed: (id, f) => TRUSTED.includes((now.items[id] ?? f).verification ?? '') });
  }

  // ---------- drafts ----------

  async find(userId: string, id: string): Promise<any> {
    const r: any = await this.db.resumes.findOne({ _id: id, userId, kind: 'version', deletedAt: null }).lean();
    if (!r) throw new NotFoundException('Resume not found');
    return r;
  }

  async create(userId: string, content: ResumeVersionInput, extra: Record<string, unknown> = {}) {
    const facts = await this.withFacts(userId, content as ResumeContent, extra.facts as ResumeFacts | undefined);
    const first = !(await this.db.resumes.exists({ userId, kind: 'version', deletedAt: null }));
    const doc = await this.db.resumes.create({ userId, kind: 'version', name: content.name, content, jobId: content.jobId ?? null, status: 'draft', version: 1, isDefault: first, step: 1, ...extra, facts, history: [{ at: new Date(), note: 'created', content, facts }] });
    return doc.toObject();
  }

  /** A new resume for the guided form. */
  async start(userId: string, b: ResumeCreate) {
    const { from, name, ...rest } = b;
    const items: any[] = await this.db.items.find({ userId, deletedAt: null, inApplications: { $ne: false }, verification: { $in: TRUSTED } }).sort({ order: 1, startDate: -1 }).lean();
    const p: any = await this.profile.get(userId);
    const of = (t: string) => (from === 'profile' ? items.filter((i) => i.type === t).map((i) => String(i._id)) : []);
    if (b.jobId && !(await this.db.jobs.exists({ _id: b.jobId, userId }))) throw new BadRequestException('Job not found');
    // Your settings first, then what was chosen for this one.
    const own = p.preferences?.resume ?? {};
    const design = { ...(own.design ?? {}), ...(b.design ?? {}) };
    const content: ResumeVersionInput = {
      ...rest, template: b.template ?? own.template ?? DEFAULT_TEMPLATE, language: b.language ?? own.language ?? 'en-GB', country: b.country ?? own.country ?? null, design: Object.keys(design).length ? design : null,
      name, headline: p.headline ?? null, summary: p.summary ?? null, skills: from === 'profile' ? items.filter((i) => i.type === 'skill').map((s) => s.title) : [],
      experienceIds: of('experience'), projectIds: of('project'), educationIds: of('education').slice(0, 10), certificationIds: of('certification').slice(0, 20), extraIds: of('extra'), bulletOverrides: {}, jobId: b.jobId ?? null, notes: null,
    };
    return this.create(userId, content);
  }

  /** Every change of a draft goes through here: it is saved once, kept in the history, and never touches a fixed version. */
  private async save(userId: string, r: any, next: { content: ResumeContent; facts?: ResumeFacts; step?: number }, note: string, rev?: number) {
    if (rev !== undefined && rev !== (r.rev ?? 0)) throw new ConflictException({ message: 'This resume was changed in another window. Reload it to go on.', code: 'STALE', rev: r.rev ?? 0 });
    const facts = await this.withFacts(userId, next.content, next.facts ?? r.facts);
    const last = r.history?.at(-1);
    const same = note === AUTOSAVE && last?.note === AUTOSAVE && Date.now() - +new Date(last.at) < ONE_SITTING;
    const state = { at: same ? last.at : new Date(), note, content: next.content, facts };
    const fixed: any = await this.latest(userId, r._id);
    // Back to exactly what was approved: it is approved again. Everything else is a draft.
    const unchanged = r.status === 'approved' && contentHash([next.content, facts]) === contentHash([r.content, r.facts]);
    const update: any = { $set: { content: next.content, name: next.content.name, jobId: next.content.jobId ?? null, facts, status: unchanged && fixed ? 'approved' : 'draft', ...(next.step ? { step: next.step } : {}) }, $inc: { rev: 1, ...(same || unchanged ? {} : { version: 1 }) } };
    if (same) update.$set[`history.${r.history.length - 1}`] = { ...state, _id: last._id };
    else if (!unchanged) update.$push = { history: { $each: [state], $slice: -KEEP_STATES } };
    const out = await this.db.resumes.findOneAndUpdate({ _id: r._id, userId, ...(r.rev === undefined ? { rev: { $exists: false } } : { rev: r.rev }) }, update, { new: true }).lean();
    if (!out) throw new ConflictException({ message: 'This resume was changed in another window. Reload it to go on.', code: 'STALE' });
    return out as any;
  }

  /** The complete content, as the older editor and MCP clients send it. */
  async replace(userId: string, id: string, input: ResumeVersionInput) {
    const r = await this.find(userId, id);
    return this.save(userId, r, { content: { ...input } as ResumeContent }, 'edited');
  }

  /** An autosave of the form: only the fields that changed. */
  async patch(userId: string, id: string, b: ResumePatch) {
    const r = await this.find(userId, id);
    const { rev, step, note, ...change } = b;
    if (!Object.keys(change).length) {
      if (step) await this.db.resumes.updateOne({ _id: id, userId }, { $set: { step } });
      return { ...r, step: step ?? r.step };
    }
    return this.save(userId, r, { content: { ...r.content, ...change }, step }, note ?? AUTOSAVE, rev);
  }

  async duplicate(userId: string, id: string, name?: string) {
    const r = await this.find(userId, id);
    const content = { ...r.content, name: (name?.trim() || `${r.name} (copy)`).slice(0, 160) };
    return this.create(userId, content, { parentId: r._id, facts: r.facts, step: r.step ?? 1 });
  }

  async archive(userId: string, id: string, archived: boolean) {
    const r = await this.find(userId, id);
    if (archived && r.isDefault) throw new BadRequestException('This is your default resume. Make another one the default first.');
    await this.db.resumes.updateOne({ _id: id, userId }, archived ? { $set: { archivedAt: new Date() } } : { $unset: { archivedAt: 1 } });
    return { ok: true, archived };
  }

  // ---------- entries: facts go to the profile, and from there into this resume ----------

  async addEntry(userId: string, id: string, input: ProfileItemInput) {
    const r = await this.find(userId, id);
    if (input.type === 'skill') {
      const s: any = await this.profile.createItem(userId, input);
      const has = (r.content.skills as string[]).some((x) => skillKey(x) === skillKey(s.title));
      return { item: s, resume: has ? r : await this.save(userId, r, { content: { ...r.content, skills: [...r.content.skills, s.title] } }, 'skill added') };
    }
    const key = KEY_OF[input.type];
    if (!key) throw new BadRequestException('This kind of entry does not belong on a resume.');
    const item: any = await this.profile.createItem(userId, input);
    // The newest stands first: it goes before the first entry that ended earlier. An order you chose is kept otherwise.
    const ids: string[] = [...(r.content[key] ?? [])];
    const end = (f?: { current?: boolean | null; endDate?: string | null; startDate?: string | null } | null) => (f?.current ? '9999' : (f?.endDate ?? f?.startDate ?? ''));
    const at = end(item) ? ids.findIndex((x) => end(r.facts?.items?.[x]) < end(item)) : -1;
    ids.splice(at < 0 ? ids.length : at, 0, String(item._id));
    return { item, resume: await this.save(userId, r, { content: { ...r.content, [key]: ids } }, 'entry added') };
  }

  async editEntry(userId: string, id: string, itemId: string, input: Partial<ProfileItemInput>) {
    const r = await this.find(userId, id);
    if (!entryIds(r.content).includes(itemId)) throw new BadRequestException('This entry is not part of the resume.');
    const item = await this.profile.updateItem(userId, itemId, input);
    return { item, resume: await this.takeOver(userId, id, [itemId]) };
  }

  /** Your own details, changed in the form: saved in the profile and taken over. */
  async editPerson(userId: string, id: string, input: Parameters<ProfileService['update']>[1]) {
    await this.find(userId, id);
    await this.profile.update(userId, input);
    return this.takeOver(userId, id, ['person']);
  }

  // ---------- changes of the profile ----------

  async profileChanges(userId: string, id: string) {
    const r = await this.find(userId, id);
    if (!r.facts) return { changes: [], unused: [] };
    const used = entryIds(r.content);
    const now = await this.live(userId, used);
    const changes = factChanges(r.facts, now, used).map((c) => ({ ...c, ownWording: !!r.content.bulletOverrides?.[c.id] && c.fields.some((f) => f.field === 'bullets') }));
    const unused: any[] = await this.db.items.find({ userId, deletedAt: null, type: { $in: Object.keys(KEY_OF) }, inApplications: { $ne: false }, _id: { $nin: used.filter(id24) }, createdAt: { $gt: new Date(r.facts.takenAt ?? r.createdAt) } }).select('type title organization').limit(20).lean();
    return { changes, unused: unused.map((i) => ({ id: String(i._id), type: i.type, title: i.title, organization: i.organization ?? null })) };
  }

  /** Renews the copied facts of the chosen entries. What was removed from the profile leaves the resume as well. */
  async takeOver(userId: string, id: string, ids?: string[]) {
    const r = await this.find(userId, id);
    const used = entryIds(r.content);
    const now = await this.live(userId, used);
    const chosen = ids ?? ['person', ...used];
    const gone = new Set(chosen.filter((x) => x !== 'person' && !now.items[x]));
    const content = { ...r.content };
    if (gone.size) for (const k of RESUME_ENTRY_KEYS) if (content[k]) content[k] = content[k].filter((x: string) => !gone.has(x));
    const old: ResumeFacts = r.facts ?? now;
    const facts: ResumeFacts = { takenAt: new Date().toISOString(), person: chosen.includes('person') ? now.person : old.person, items: { ...old.items, ...Object.fromEntries(chosen.filter((x) => now.items[x]).map((x) => [x, now.items[x]!])) } };
    // The summary and headline of the profile come along when the resume still has the old ones.
    if (chosen.includes('person')) for (const k of ['headline', 'summary'] as const) if ((content[k] ?? '') === (old.person?.[k] ?? '')) content[k] = now.person[k] ?? null;
    return this.save(userId, r, { content, facts }, 'profile changes taken over');
  }

  // ---------- fixed versions ----------

  latest(userId: string, resumeId: unknown): Promise<any> {
    return this.db.resumeVersions.findOne({ userId, resumeId }).sort({ number: -1 }).lean() as Promise<any>;
  }
  /** By its own id: what an application or an email holds on to. */
  async fixed(userId: string, versionId: unknown): Promise<any> {
    const v = await this.db.resumeVersions.findOne({ _id: versionId, userId }).lean();
    if (!v) throw new NotFoundException('This version is no longer there.');
    return v;
  }
  async byNumber(userId: string, id: string, n: number): Promise<any> {
    const v = await this.db.resumeVersions.findOne({ userId, resumeId: id, number: n }).lean();
    if (!v) throw new NotFoundException('This version is no longer there.');
    return v;
  }

  /** Template and settings with every value filled in, so that a later change of a template does not change an old version. */
  look(r: ResumeParts & { look?: any }): Look {
    if (r.look?.font) return r.look;
    const c = r.content;
    return resolveLook(c?.template, c?.design, c?.country ?? r.facts?.person?.country, c?.language);
  }

  /** Writes down the complete resume. The same text and look is not written twice. */
  async freeze(userId: string, r: any, reason: 'approved' | 'sent' | 'attached'): Promise<any> {
    const { document, leftOut } = await this.build(userId, r);
    const open = leftOut.entries.filter((e) => e.why === 'unconfirmed');
    if (reason === 'approved' && (open.length || leftOut.skills.length)) {
      const names = [...open.map((e) => e.title), ...leftOut.skills];
      throw new BadRequestException({ message: `Confirm or remove first: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}. ${names.length === 1 ? 'It is' : 'They are'} not confirmed in your profile.`, code: 'UNCONFIRMED', entries: open, skills: leftOut.skills });
    }
    const look = this.look(r);
    const hash = contentHash({ document, look });
    for (let attempt = 0; ; attempt++) {
      const last = await this.latest(userId, r._id);
      if (last?.contentHash === hash) return last;
      const job: any = r.jobId ? await this.db.jobs.findOne({ _id: r.jobId, userId }).select('title company').lean() : null;
      const changes = last ? compareResumes(last.document, document) : [];
      try {
        const v = await this.db.resumeVersions.create({
          userId, resumeId: r._id, number: (last?.number ?? 0) + 1, parentNumber: last?.number, name: r.name, reason, content: r.content, facts: r.facts, document, look, changes: changes.slice(0, 200),
          summary: last ? changeSummary(changes) : 'First version', jobId: r.jobId ?? undefined, target: { title: job?.title ?? r.content.targetTitle ?? undefined, company: job?.company ?? r.content.company ?? undefined }, contentHash: hash, at: new Date(),
        });
        return v.toObject();
      } catch (e: any) {
        if (e?.code !== 11000 || attempt > 2) throw e;
      }
    }
  }

  async approve(userId: string, id: string) {
    const r = await this.find(userId, id);
    const v = await this.freeze(userId, r, 'approved');
    const out = await this.db.resumes.findOneAndUpdate({ _id: id, userId, rev: r.rev ?? { $exists: false } }, { $set: { status: 'approved' } }, { new: true }).lean();
    if (!out) throw new ConflictException({ message: 'This resume was changed while you approved it. Look at it again.', code: 'STALE' });
    await this.audit.log({ userId, action: 'resume.approve', entity: 'resume', entityId: id, meta: { number: v.number } });
    return { ...(out as any), fixed: { id: String(v._id), number: v.number } };
  }

  /** The record a file or an application is made from: the approved version, or the draft written down as it is now. */
  async forUse(userId: string, r: any, reason: 'sent' | 'attached' = 'sent'): Promise<any> {
    return (r.status === 'approved' && (await this.latest(userId, r._id))) || this.freeze(userId, r, reason);
  }

  async versions(userId: string, id: string) {
    const r = await this.find(userId, id);
    const fixed: any[] = await this.db.resumeVersions.find({ userId, resumeId: id }).select('-content -facts -document').sort({ number: -1 }).lean();
    const h: any[] = r.history ?? [];
    return {
      versions: fixed.map((v) => ({ id: String(v._id), number: v.number, parentNumber: v.parentNumber ?? null, name: v.name, reason: v.reason, note: v.note ?? null, at: v.at, summary: v.summary ?? null, changes: v.changes ?? [], target: v.target ?? null, template: v.look?.template ?? null })),
      states: h.map((s, i) => ({ id: String(s._id), at: s.at, note: s.note, current: i === h.length - 1 })).reverse(),
    };
  }

  /** An earlier state or version, opened for reading. */
  async open(userId: string, id: string, which: { number?: number; state?: string }) {
    const r = await this.find(userId, id);
    if (which.number) {
      const v = await this.byNumber(userId, id, which.number);
      return { document: v.document as ResumeDocument, content: v.content, at: v.at, note: v.note ?? null };
    }
    const s = (r.history ?? []).find((x: any) => String(x._id) === which.state);
    if (!s) throw new NotFoundException('This state is no longer kept.');
    const note = s.facts ? null : 'Company, titles and dates come from today’s profile. They were not stored at that time.';
    return { document: (await this.build(userId, { content: s.content, facts: s.facts }, true)).document, content: s.content, at: s.at, note };
  }

  /** Copies an earlier state into the draft. What the draft holds now stays in the history. */
  async restore(userId: string, id: string, which: { number?: number; state?: string }) {
    const r = await this.find(userId, id);
    const src = which.number ? await this.byNumber(userId, id, which.number) : (r.history ?? []).find((x: any) => String(x._id) === which.state);
    if (!src?.content) throw new NotFoundException('This state is no longer kept.');
    // Entries that were removed from the profile meanwhile are still in the copy of that time.
    const facts = src.facts ?? (await this.withFacts(userId, await this.stillThere(userId, src.content), r.facts));
    const content = src.facts ? src.content : await this.stillThere(userId, src.content);
    const out = await this.save(userId, r, { content: { ...content, name: r.name }, facts }, which.number ? `restored from version ${which.number}` : 'restored from an earlier state');
    await this.audit.log({ userId, action: 'resume.restore', entity: 'resume', entityId: id });
    return out;
  }
  private async stillThere(userId: string, content: ResumeContent): Promise<ResumeContent> {
    const now = await this.live(userId, entryIds(content));
    return { ...content, ...Object.fromEntries(RESUME_ENTRY_KEYS.filter((k) => content[k]).map((k) => [k, content[k]!.filter((x) => now.items[x])])) } as ResumeContent;
  }

  /** Where a resume is used. A record of something sent keeps its own copy. */
  async uses(userId: string, id: string): Promise<Array<{ label: string; href: string; sent: boolean }>> {
    const [apps, emails, sessions]: any[][] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, resumeVersionId: id }).select('title company appliedAt').limit(50).lean(),
      this.db.emails.find({ userId, attachmentIds: `resume:${id}`, status: { $in: ['pending_approval', 'scheduled'] } }).select('to subject').limit(50).lean(),
      this.db.applySessions.find({ userId, resumeVersionId: id, status: { $in: ['in_progress', 'awaiting_approval'] } }).select('jobId').limit(50).lean(),
    ]);
    return [
      ...apps.map((a) => ({ label: `Application: ${a.title} at ${a.company}`, href: `/applications/${a._id}`, sent: !!a.appliedAt })),
      ...emails.map((e) => ({ label: `Email that waits: ${e.subject}`, href: '/approvals', sent: false })),
      ...sessions.map((s) => ({ label: 'An application you are preparing', href: `/apply/${s._id}`, sent: false })),
    ];
  }
}
