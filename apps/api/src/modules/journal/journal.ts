/**
 * Work journal, meeting notes, review drafts and the promotion case (v3 M7).
 *
 * Rules:
 *  - Private. An access token can add an entry but not read one. The knowledge base gets entries only when the user turns the
 *    source on, and `sensitive` entries are left out of drafts, search and every AI request.
 *  - A draft uses recorded work only, in the user's words, and each point names its record. AI wording is asked for each time,
 *    and a point with a figure or skill its records do not contain is dropped.
 *  - Job-search goals never appear in a review: it may be read by the current employer.
 *  - CareerOS does not record meetings. Notes are typed, pasted, or sent by a tool the user connected.
 */
import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { checkBrief, reviewWordingPrompt, reviewWordingSchema as aiWordingSchema, workReviewPrompt, workReviewSchema } from '@careeros/ai';
import { markdownBlocks, renderDocDocx, renderDocPdf } from '@careeros/document-engine';
import {
  JOURNAL_KIND_LABELS, PROMOTION_AREAS, REVIEW_TYPES, buildReview, calendarDay, checkReviewText, dayIn, draftAchievement, extractSkills, journalDaySchema, journalDraftSchema, journalEntrySchema, journalEntryUpdateSchema, journalQuerySchema, meetingSchema, meetingTextSchema, meetingUpdateSchema, mondayOf, normalizeSkill, parseMeetingNotes, promotionAreas, promotionSchema, recordLine, reviewDraftSchema, reviewParts, reviewText, reviewTextSchema, reviewWordingSchema, rewordPoints, shiftDay, shortenReview, specifyReview, suggestFor, talkingPoints, unsupportedClaims, weekSummary, withoutSources,
  type JournalDayInput, type JournalEntryInput, type JournalKind, type MeetingInput, type PlanLine, type PromotionInput, type ReviewSection, type ReviewType, type WorkRecord,
} from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { EvidenceModule, EvidenceService } from '../evidence/evidence';
import { GrowthModule, GrowthService } from '../growth/growth';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { NotificationsModule, NotificationsService } from '../notifications/notifications';
import { ProfileModule, ProfileService, TRUSTED } from '../profile/profile';

const DAY = 86400_000;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ALWAYS: [string, string] = ['0000-01-01', '9999-12-31'];
/** Goals that may appear in a work review. The others can show that someone is looking for another job. */
const WORK_GOALS: Record<'review' | 'growth', string[]> = { review: ['work'], growth: ['work', 'skill', 'leadership'] };
const weekQuerySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const doneSchema = z.object({ done: z.boolean() });
const reviewExportSchema = z.object({ format: z.enum(['docx', 'pdf', 'md']).default('docx') });
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** Earlier texts of one draft that are kept. */
const MAX_VERSIONS = 30;
/** The parts of the day form and the kind of entry each becomes. */
const DAY_PARTS: Array<[keyof JournalDayInput, (text: string) => JournalKind]> = [
  ['did', () => 'accomplishment'],
  // The words say which of the two it is. Without a word about trouble it is a decision.
  ['decisions', (t) => (/\b(?:fix(?:ed|ing)?|sol(?:ved|ving)|resolv\w+|repair\w*|debug\w*|bugs?|problems?|issues?|faults?|broken?|errors?|complaints?|outage)\b/i.test(t) && !/\b(decid\w+|decision|chose|chosen|agreed|picked|settled on|went with)\b/i.test(t) ? 'problem' : 'decision')],
  ['learned', () => 'learning'],
  ['blockers', () => 'challenge'],
];

@Injectable()
export class JournalService {
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly evidence: EvidenceService,
    private readonly growth: GrowthService,
    private readonly ai: AiService,
    private readonly kb: KnowledgeService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private async today(userId: string) {
    return dayIn(await this.db.timeZone(userId));
  }

  // ---------- Entries ----------

  /** Linked records must be the user's own. */
  private async checkLinks(userId: string, input: { projectId?: string | null; goalId?: string | null; evidenceRefs?: any[] }) {
    if (input.projectId && !(await this.db.items.exists({ _id: input.projectId, userId, type: 'project', deletedAt: null }))) throw new BadRequestException('Project not found');
    if (input.goalId && !(await this.db.goals.exists({ _id: input.goalId, userId, deletedAt: null }))) throw new BadRequestException('Goal not found');
    if (input.evidenceRefs?.length && (await this.profile.resolveRefs(userId, input.evidenceRefs)).some((r) => !r.found)) throw new BadRequestException('Evidence not found');
  }

  private async presentEntries(userId: string, xs: any[]) {
    const ids = (f: string) => xs.map((x) => x[f]).filter(Boolean);
    const [refs, goals, projects, achievements] = await Promise.all([
      this.profile.resolveRefs(userId, xs.flatMap((x) => x.evidenceRefs ?? [])),
      this.db.goals.find({ userId, deletedAt: null, _id: { $in: ids('goalId') } }).select('title').lean() as Promise<any[]>,
      this.db.items.find({ userId, deletedAt: null, _id: { $in: ids('projectId') } }).select('title').lean() as Promise<any[]>,
      this.db.achievements.find({ userId, deletedAt: null, _id: { $in: ids('achievementId') } }).select('title status').lean() as Promise<any[]>,
    ]);
    const title = (list: any[], id: unknown) => list.find((x) => String(x._id) === String(id))?.title ?? null;
    let at = 0;
    return xs.map((x) => ({
      ...x,
      evidenceRefs: refs.slice(at, (at += x.evidenceRefs?.length ?? 0)),
      goal: title(goals, x.goalId),
      project: title(projects, x.projectId),
      achievement: achievements.find((a) => String(a._id) === String(x.achievementId)) ?? null,
    }));
  }

  async list(userId: string, q: z.infer<typeof journalQuerySchema>) {
    const date: Record<string, string> = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
    const re = q.q ? new RegExp(escapeRe(q.q), 'i') : null;
    const filter = { userId, ...(q.kind ? { kind: q.kind } : {}), ...(Object.keys(date).length ? { date } : {}), ...(re ? { $or: [{ text: re }, { result: re }, { skills: re }, { people: re }] } : {}) };
    const [xs, total, ever]: [any[], number, number] = await Promise.all([this.db.journal.find(filter).sort({ date: -1, _id: -1 }).limit(q.limit).lean() as Promise<any[]>, this.db.journal.countDocuments(filter), this.db.journal.countDocuments({ userId })]);
    return { items: await this.presentEntries(userId, xs), total, ever };
  }

  // ---------- The day form ----------

  /** What was typed and not saved yet. A project or goal that has been deleted since is left out. */
  async draft(userId: string) {
    const d: any = await this.db.journalDrafts.findOne({ userId }).lean();
    if (!d) return null;
    const [project, goal] = await Promise.all([d.projectId ? this.db.items.exists({ _id: d.projectId, userId, type: 'project', deletedAt: null }) : null, d.goalId ? this.db.goals.exists({ _id: d.goalId, userId, deletedAt: null }) : null]);
    return { date: d.date ?? null, did: d.did ?? '', result: d.result ?? '', decisions: d.decisions ?? '', learned: d.learned ?? '', blockers: d.blockers ?? '', sensitive: !!d.sensitive, projectId: project ? String(d.projectId) : null, goalId: goal ? String(d.goalId) : null, savedAt: d.updatedAt };
  }

  async saveDraft(userId: string, input: JournalDayInput) {
    await this.checkLinks(userId, input);
    if (![input.did, input.result, input.decisions, input.learned, input.blockers].some((x) => x.trim())) {
      await this.db.journalDrafts.deleteOne({ userId });
      return { savedAt: null };
    }
    const d: any = await this.db.journalDrafts.findOneAndUpdate({ userId }, { $set: { ...input, date: input.date ?? null, projectId: input.projectId ?? null, goalId: input.goalId ?? null } }, { upsert: true, new: true }).lean();
    return { savedAt: d.updatedAt };
  }

  /** Each filled part becomes an entry of its own kind. The same words on the same day are saved once, however often it is sent. */
  saveDay(userId: string, input: JournalDayInput) {
    return oneAtATime(`journal:${userId}`, () => this.addDay(userId, input));
  }
  private async addDay(userId: string, input: JournalDayInput) {
    await this.checkLinks(userId, input);
    const date = input.date ?? (await this.today(userId));
    const parts = DAY_PARTS.map(([k, kind]) => ({ kind, text: String(input[k] ?? '').trim() })).filter((x) => x.text.length >= 3).map((x) => ({ kind: x.kind(x.text), text: x.text }));
    const out: any[] = [];
    let added = 0;
    for (const { kind, text } of parts) {
      const same = await this.db.journal.findOne({ userId, date, kind, text }).lean();
      if (same) {
        out.push(same);
        continue;
      }
      const doc = await this.db.journal.create({ userId, date, kind, text, result: kind === 'accomplishment' ? input.result.trim() || undefined : undefined, skills: extractSkills(text).slice(0, 15), people: [], evidenceRefs: [], projectId: input.projectId || undefined, goalId: input.goalId || undefined, sensitive: input.sensitive });
      out.push(doc.toObject());
      added++;
    }
    await this.db.journalDrafts.deleteOne({ userId });
    return { added, items: await this.presentEntries(userId, out) };
  }

  /** This week's entries that could become an achievement: something done or solved, not sensitive, not used yet. */
  async candidates(userId: string) {
    const from = mondayOf(await this.today(userId));
    const xs: any[] = await this.db.journal.find({ userId, date: { $gte: shiftDay(from, -7) }, kind: { $in: ['accomplishment', 'outcome', 'problem', 'project'] }, sensitive: { $ne: true } }).sort({ date: -1, _id: -1 }).limit(60).lean();
    const made = new Set(((await this.db.achievements.find({ userId, deletedAt: null, _id: { $in: xs.map((x) => x.achievementId).filter(Boolean) } }).select('_id').lean()) as any[]).map((a) => String(a._id)));
    return xs.filter((x) => !made.has(String(x.achievementId))).sort((a, b) => Number(!!b.result) - Number(!!a.result)).slice(0, 5).map((x) => ({ id: String(x._id), date: x.date, text: x.text, result: x.result ?? null }));
  }

  private async entry(userId: string, id: string): Promise<any> {
    const e = await this.db.journal.findOne({ _id: id, userId }).lean();
    if (!e) throw new NotFoundException('Entry not found');
    return e;
  }

  async create(userId: string, input: JournalEntryInput) {
    await this.checkLinks(userId, input);
    const doc = await this.db.journal.create({ ...input, userId, date: input.date ?? (await this.today(userId)), skills: [...new Set(input.skills.map(normalizeSkill))] });
    return (await this.presentEntries(userId, [doc.toObject()]))[0];
  }

  async update(userId: string, id: string, input: Partial<JournalEntryInput>) {
    await this.entry(userId, id);
    await this.checkLinks(userId, input);
    await this.db.journal.updateOne({ _id: id, userId }, { $set: { ...input, ...(input.skills ? { skills: [...new Set(input.skills.map(normalizeSkill))] } : {}) } });
    // A sensitive entry must leave the index at once, not at the next search.
    if (input.sensitive) await this.kb.remove(userId, 'journal', id);
    return (await this.presentEntries(userId, [await this.entry(userId, id)]))[0];
  }

  async remove(userId: string, id: string) {
    await this.entry(userId, id);
    await this.db.journal.deleteOne({ _id: id, userId });
    await this.kb.remove(userId, 'journal', id);
    await this.audit.log({ userId, action: 'journal.delete', entity: 'journal', entityId: id });
    return { ok: true };
  }

  /** Start an Evidence Vault record from an entry. It begins as a private draft and still has to pass the vault's checks. */
  toAchievement(userId: string, id: string) {
    return oneAtATime(`journal:${userId}`, () => this.makeAchievement(userId, id));
  }
  private async makeAchievement(userId: string, id: string) {
    const e = await this.entry(userId, id);
    if (e.sensitive) throw new BadRequestException('This entry is marked sensitive. Change that first if it may leave the journal.');
    if (e.achievementId && (await this.db.achievements.exists({ _id: e.achievementId, userId, deletedAt: null }))) return { achievementId: String(e.achievementId), created: false };
    const { draft } = draftAchievement([e.text, e.result].filter(Boolean).join(' '));
    const evidenceRefs = (e.evidenceRefs ?? []).filter((r: any) => r.kind !== 'achievement').map((r: any) => ({ kind: r.kind, id: r.id ?? null, url: r.url ?? null, label: r.label ?? null }));
    const a: any = await this.evidence.create(userId, {
      title: draft.title.length >= 3 ? draft.title.slice(0, 200) : JOURNAL_KIND_LABELS[e.kind as JournalKind],
      situation: draft.situation, task: draft.task, action: draft.action,
      result: e.result || draft.result,
      metrics: (draft.metrics ?? []).slice(0, 20), evidenceRefs, date: e.date, visibility: 'private',
      skills: [...new Set([...(e.skills ?? []), ...(draft.skills ?? [])])].slice(0, 30),
    });
    await this.db.journal.updateOne({ _id: id, userId }, { $set: { achievementId: a._id } });
    return { achievementId: String(a._id), created: true };
  }

  async week(userId: string, date?: string) {
    const from = mondayOf(date ?? (await this.today(userId)));
    const to = shiftDay(from, 6);
    const xs: any[] = await this.db.journal.find({ userId, date: { $gte: from, $lte: to } }).lean();
    return { from, to, ...weekSummary(xs.map((x) => ({ id: String(x._id), kind: x.kind, text: x.text, result: x.result, skills: x.skills, proof: !!x.evidenceRefs?.length }))) };
  }

  // ---------- Meetings ----------

  private async presentMeetings(userId: string, xs: any[]) {
    const names = [...new Set(xs.flatMap((x) => x.participants ?? []))];
    const contacts: any[] = names.length ? await this.db.recruiters.find({ userId, deletedAt: null, name: { $in: names } }).select('name').lean() : [];
    const by = new Map(contacts.map((c) => [c.name, String(c._id)]));
    return xs.map((x) => ({ ...x, participants: (x.participants ?? []).map((name: string) => ({ name, contactId: by.get(name) ?? null })) }));
  }

  async meetings(userId: string, q?: string) {
    const re = q?.trim() ? new RegExp(escapeRe(q.trim().slice(0, 100)), 'i') : null;
    const xs: any[] = await this.db.meetings.find({ userId, ...(re ? { $or: [{ title: re }, { notes: re }, { decisions: re }, { participants: re }, { 'actions.text': re }] } : {}) }).sort({ date: -1, _id: -1 }).limit(200).lean();
    return this.presentMeetings(userId, xs);
  }

  private async meeting(userId: string, id: string): Promise<any> {
    const m = await this.db.meetings.findOne({ _id: id, userId }).lean();
    if (!m) throw new NotFoundException('Meeting not found');
    return m;
  }

  async parse(userId: string, text: string) {
    const p: any = await this.db.profiles.findOne({ userId }).select('fullName').lean();
    const name = p?.fullName?.trim();
    return parseMeetingNotes(text, name ? [name, name.split(/\s+/)[0]] : []);
  }

  private meetingFields(input: Partial<MeetingInput>, cur?: any): Record<string, unknown> {
    if (!input.actions) return { ...input };
    const saved = new Map<string, any>((cur?.actions ?? []).map((a: any) => [String(a._id), a]));
    // An edit sends the whole list; when an action was finished is kept.
    return { ...input, actions: input.actions.map(({ id, ...a }) => { const old = id ? saved.get(id) : undefined; const done = a.done ?? old?.done ?? false; return { ...(old ? { _id: old._id } : {}), ...a, owner: a.owner || undefined, done, doneAt: done ? (old?.doneAt ?? new Date()) : undefined }; }) };
  }

  async createMeeting(userId: string, input: MeetingInput) {
    await this.checkLinks(userId, input);
    const doc = await this.db.meetings.create({ ...this.meetingFields(input), userId, date: input.date ?? (await this.today(userId)) });
    return (await this.presentMeetings(userId, [doc.toObject()]))[0];
  }

  async updateMeeting(userId: string, id: string, input: Partial<MeetingInput>) {
    const cur = await this.meeting(userId, id);
    await this.checkLinks(userId, input);
    await this.db.meetings.updateOne({ _id: id, userId }, { $set: this.meetingFields(input, cur) });
    if (input.sensitive) await this.kb.remove(userId, 'journal', id);
    return (await this.presentMeetings(userId, [await this.meeting(userId, id)]))[0];
  }

  async tickAction(userId: string, id: string, actionId: string, done: boolean) {
    const r = await this.db.meetings.updateOne({ _id: id, userId, 'actions._id': actionId }, { $set: { 'actions.$.done': done, 'actions.$.doneAt': done ? new Date() : null } });
    if (!r.matchedCount) throw new NotFoundException('Action not found');
    return (await this.presentMeetings(userId, [await this.meeting(userId, id)]))[0];
  }

  async removeMeeting(userId: string, id: string) {
    await this.meeting(userId, id);
    await this.db.meetings.deleteOne({ _id: id, userId });
    await this.kb.remove(userId, 'journal', id);
    await this.audit.log({ userId, action: 'meeting.delete', entity: 'meeting', entityId: id });
    return { ok: true };
  }

  /** The user's own open actions, nearest date first; those without a date last. */
  async openActions(userId: string, opts: { sensitive: boolean } = { sensitive: true }) {
    const xs: any[] = await this.db.meetings.find({ userId, actions: { $elemMatch: { done: { $ne: true } } }, ...(opts.sensitive ? {} : { sensitive: { $ne: true } }) }).select('title date actions').sort({ date: -1 }).limit(200).lean();
    return xs
      .flatMap((m) => (m.actions ?? []).filter((a: any) => !a.done && !a.owner).map((a: any) => ({ id: String(a._id), meetingId: String(m._id), meeting: m.title, text: a.text, dueAt: a.dueAt ?? null })))
      .sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999'));
  }

  // ---------- Records ----------

  /**
   * Recorded work of a period. `forAi` leaves out achievements that are not marked shareable. Sensitive entries are left out
   * always.
   */
  private async records(userId: string, from: string, to: string, opts: { profile?: boolean; forAi?: boolean } = {}): Promise<WorkRecord[]> {
    const tz = await this.db.timeZone(userId);
    const date = { $gte: from, $lte: to };
    const [entries, meetings, achievements, learning, certificates, items]: any[][] = await Promise.all([
      this.db.journal.find({ userId, date, sensitive: { $ne: true } }).limit(3000).lean(),
      this.db.meetings.find({ userId, date, sensitive: { $ne: true }, 'decisions.0': { $exists: true } }).select('title date decisions').limit(1000).lean(),
      opts.forAi ? this.profile.usableAchievements(userId) : this.db.achievements.find({ userId, deletedAt: null, status: 'ready' }).lean(),
      this.db.learning.find({ userId, deletedAt: null, status: 'done', completedAt: { $ne: null } }).select('title provider completedAt skills evidenceRefs').lean(),
      this.db.items.find({ userId, deletedAt: null, type: 'certification', verification: { $in: TRUSTED }, startDate: { $ne: null } }).select('title organization startDate').lean(),
      opts.profile ? this.db.items.find({ userId, deletedAt: null, type: { $in: ['experience', 'project'] }, verification: { $in: TRUSTED } }).select('type title organization startDate current skills').lean() : Promise.resolve([]),
    ]);
    const within = (d?: string | null) => !!d && d.slice(0, 10) <= to && (d.length < 10 ? `${d}-31` : d) >= from;
    const vault = achievements.filter((a) => within(a.date));
    const inVault = new Set(vault.map((a) => String(a._id)));
    return [
      // An entry that became an achievement is told once, by the achievement.
      ...entries.filter((e) => !inVault.has(String(e.achievementId))).map((e): WorkRecord => ({ kind: 'journal', id: String(e._id), type: e.kind, date: e.date, text: e.text, result: e.result, skills: e.skills ?? [], proof: !!e.evidenceRefs?.length })),
      ...meetings.flatMap((m) => m.decisions.map((d: string): WorkRecord => ({ kind: 'meeting', id: String(m._id), type: 'decision', date: m.date, text: `Decided in “${m.title}”: ${d}`, skills: [] }))),
      ...vault.map((a): WorkRecord => ({ kind: 'achievement', id: String(a._id), type: 'achievement', date: a.date.length < 10 ? `${a.date}-01`.slice(0, 10) : a.date.slice(0, 10), text: a.action || a.title, result: a.result, skills: a.skills ?? [], proof: !!a.evidenceRefs?.length })),
      ...learning.map((l): WorkRecord => ({ kind: 'learning', id: String(l._id), type: 'learning', date: calendarDay(l.completedAt, tz), text: `Finished “${l.title}”${l.provider ? ` (${l.provider})` : ''}`, skills: l.skills ?? [], proof: !!l.evidenceRefs?.length })).filter((l) => within(l.date)),
      ...certificates.filter((c) => within(c.startDate)).map((c): WorkRecord => ({ kind: 'certification', id: String(c._id), type: 'certification', date: `${c.startDate}-01`.slice(0, 10), text: `Earned “${c.title}”${c.organization ? ` from ${c.organization}` : ''}`, proof: true })),
      ...items.filter((i) => i.type === 'project' || i.current).map((i): WorkRecord => ({ kind: i.type, id: String(i._id), type: i.type, date: null, text: `${i.title}${i.organization ? ` at ${i.organization}` : ''}${i.startDate ? `, since ${i.startDate}` : ''}`, skills: i.skills ?? [] })),
    ];
  }

  // ---------- Review drafts ----------

  /** Objectives of the period with today's progress, and their open steps. */
  private async objectives(userId: string, type: ReviewType, from: string, to: string): Promise<PlanLine[]> {
    const tz = await this.db.timeZone(userId);
    const kinds = WORK_GOALS[type === 'growth_plan' ? 'growth' : 'review'];
    const goals = (await this.growth.goals(userId)).filter((g: any) => kinds.includes(g.kind) && g.status !== 'dropped' && calendarDay(g.startDate, tz) <= to && calendarDay(g.closedAt ?? g.targetDate, tz) >= from);
    return goals.map((g: any) => {
      const done = g.status === 'achieved';
      const state = done ? `achieved${g.closedAt ? ` on ${calendarDay(g.closedAt, tz)}` : ''}` : g.progress.basis === 'criteria' ? `${g.progress.met} of ${g.progress.total} key results reached` : g.progress.pct === null ? 'no key results set' : `${g.progress.tasksDone} of ${g.tasks.length} steps done`;
      return { id: String(g._id), text: `Objective: ${g.title}. ${state.charAt(0).toUpperCase()}${state.slice(1)}`, open: done ? [] : (g.tasks ?? []).filter((t: any) => !t.done).map((t: any) => t.text) };
    });
  }

  async createReview(userId: string, input: z.infer<typeof reviewDraftSchema>) {
    const { type, from, to, useAi } = input;
    if (useAi && !(await this.ai.canRun(userId, true))) throw new BadRequestException('Turn on an AI provider and allow it to use personal data in Settings, or make the draft without AI.');
    const promo = type === 'promotion';
    const [records, goals, actions, kase] = await Promise.all([
      this.records(userId, from, to, { profile: promo, forAi: useAi }),
      this.objectives(userId, type, from, to),
      this.openActions(userId, { sensitive: false }),
      promo ? this.caseOf(userId) : null,
    ]);
    const base = buildReview({ type, from, to, records, goals, next: [...goals.flatMap((g) => g.open), ...actions.map((a) => a.text)], expectations: kase?.expectations ?? [] });
    let sections = base.sections;
    let generatedBy = 'rules';
    let notice: string | null = null;
    if (useAi && base.sources.length) {
      const r = await this.reword(userId, type, base.sections, base.sources.map((s) => ({ ...s, topic: s.kind })));
      sections = r.sections;
      generatedBy = r.generatedBy;
      notice = r.notice;
    }
    const doc = await this.db.reviews.create({ userId, type, from, to, title: base.title, text: reviewText({ sections }), sources: base.sources, missing: base.missing, generatedBy, notice });
    await this.audit.log({ userId, action: 'review.create', entity: 'review', entityId: String(doc._id), meta: { type, ai: useAi } });
    return this.review(userId, String(doc._id));
  }

  /** AI wording of the same points. What it cannot back with its own sources is dropped; a section left empty keeps the original. */
  private async reword(userId: string, type: ReviewType, sections: ReviewSection[], sources: Array<{ n: number; topic: string; text: string; date: string | null }>): Promise<{ sections: ReviewSection[]; generatedBy: string; notice: string | null }> {
    const cited = sections.filter((s) => s.points.some((p) => p.refs.length));
    try {
      const { data, response } = await this.ai.structured(userId, { task: 'work_review', messages: workReviewPrompt(REVIEW_TYPES[type].label, cited.map((s) => ({ key: s.key, title: s.title, refs: [...new Set(s.points.flatMap((p) => p.refs))] })), sources), containsPersonalData: true, temperature: 0.2, maxTokens: 2500 }, workReviewSchema);
      const text = new Map(sources.map((s) => [s.n, s.text]));
      let dropped = 0;
      const out = sections.map((s) => {
        const mine = data.sections.find((x) => x.key === s.key);
        if (!mine) return s;
        const own = new Set(s.points.flatMap((p) => p.refs));
        const { points, dropped: d } = checkBrief(mine.points.map((p) => ({ text: p.text, refs: p.refs.filter((r) => own.has(r)) })), sources);
        const kept = points.filter((p) => { const known = new Set(p.refs.flatMap((r) => extractSkills(text.get(r) ?? ''))); return extractSkills(p.text).every((k) => known.has(k)); });
        dropped += d + points.length - kept.length;
        return kept.length ? { ...s, points: kept } : s;
      });
      return { sections: out, generatedBy: `llm:${response.providerId}`, notice: dropped ? `${dropped} AI ${dropped === 1 ? 'point was' : 'points were'} dropped because your records do not contain what ${dropped === 1 ? 'it' : 'they'} said.` : null };
    } catch {
      return { sections, generatedBy: 'rules', notice: 'The AI provider did not answer, so this draft uses your own sentences.' };
    }
  }

  async reviewList(userId: string) {
    return this.db.reviews.find({ userId }).select('type from to title generatedBy createdAt updatedAt').sort({ updatedAt: -1 }).limit(100).lean();
  }

  async review(userId: string, id: string) {
    const r: any = await this.db.reviews.findOne({ _id: id, userId }).lean();
    if (!r) throw new NotFoundException('Draft not found');
    return { ...r, issues: checkReviewText(r.text, r.sources) };
  }

  /** Save the text. With `version`, the text as it was before is kept and can be brought back. */
  async saveReview(userId: string, id: string, { version, ...input }: z.infer<typeof reviewTextSchema>) {
    const cur: any = await this.db.reviews.findOne({ _id: id, userId }).select('text').lean();
    if (!cur) throw new NotFoundException('Draft not found');
    const keep = version && cur.text?.trim() && input.text !== undefined && input.text !== cur.text;
    await this.db.reviews.updateOne({ _id: id, userId }, { $set: input, ...(keep ? { $push: { versions: { $each: [{ at: new Date(), text: cur.text }], $slice: -MAX_VERSIONS } } } : {}) });
    return this.review(userId, id);
  }

  /**
   * Shorter or more specific wording of the text on screen. Saves nothing. The rules only cut or add back what the cited record
   * says; an AI wording of a point is dropped when it contains a figure or skill that neither the point nor its records have.
   */
  async wording(userId: string, id: string, { mode, text, useAi }: z.infer<typeof reviewWordingSchema>) {
    const r = await this.review(userId, id);
    const rules = mode === 'shorter' ? shortenReview(text) : { ...specifyReview(text, r.sources), left: 0 };
    if (!useAi) return { ...rules, generatedBy: 'rules', notice: null };
    if (!(await this.ai.canRun(userId, true))) throw new BadRequestException('Turn on an AI provider and allow it to use personal data in Settings, or do it without AI.');
    // An achievement that may not leave the vault is not sent, so its points keep the wording of the rules.
    const open = new Set((await this.profile.usableAchievements(userId)).map((a) => String(a._id)));
    const source = new Map<number, string>(r.sources.filter((s: any) => s.kind !== 'achievement' || open.has(s.id)).map((s: any) => [s.n, s.text]));
    const all = reviewParts(rules.text).flatMap((p) => p.points).map((p, i) => ({ i, text: p.text, refs: p.refs }));
    const points = all.filter((p) => p.refs.length && p.refs.every((n) => source.has(n))).slice(0, 60).map((p) => ({ i: p.i, text: p.text, sources: p.refs.map((n) => source.get(n)!) }));
    if (!points.length) return { ...rules, generatedBy: 'rules', notice: 'No point here may be sent to AI, so only the rules were used.' };
    try {
      const { data, response } = await this.ai.structured(userId, { task: 'review_wording', messages: reviewWordingPrompt(mode, points), containsPersonalData: true, temperature: 0.2, maxTokens: 2500 }, aiWordingSchema);
      const words = new Map<number, string>();
      let dropped = 0;
      for (const n of data.points) {
        const p = points.find((x) => x.i === n.i);
        if (!p) continue;
        const known = `${p.text}\n${p.sources.join('\n')}`;
        const skills = new Set(extractSkills(known));
        if (unsupportedClaims(n.text, known).length || extractSkills(n.text).some((k) => !skills.has(k)) || (mode === 'shorter' && n.text.length > p.text.length)) dropped++;
        else words.set(p.i, n.text);
      }
      const next = rewordPoints(rules.text, words);
      return { text: next, changed: next !== text.trim(), left: rules.left, generatedBy: `llm:${response.providerId}`, notice: dropped ? `${dropped} AI ${dropped === 1 ? 'sentence was' : 'sentences were'} dropped because ${dropped === 1 ? 'it' : 'they'} said more than your records.` : null };
    } catch {
      return { ...rules, generatedBy: 'rules', notice: 'The AI provider did not answer, so only the rules were used.' };
    }
  }

  /** A file to hand in: without the source marks, which only make sense inside CareerOS. */
  async exportReview(userId: string, id: string, format: z.infer<typeof reviewExportSchema>['format']) {
    const r = await this.review(userId, id);
    const text = withoutSources(r.text ?? '');
    const name = `${r.title.replace(/[^\w]+/g, '_').slice(0, 80)}.${format}`;
    await this.audit.log({ userId, action: 'review.export', entity: 'review', entityId: id, meta: { format } });
    if (format === 'md') return { buf: Buffer.from(`# ${r.title}\n\n${text}\n`, 'utf8'), name, mime: 'text/markdown; charset=utf-8' };
    const doc = { title: r.title, blocks: markdownBlocks(text) };
    return format === 'pdf' ? { buf: await renderDocPdf(doc), name, mime: 'application/pdf' } : { buf: await renderDocDocx(doc), name, mime: DOCX };
  }

  /** For the next one-to-one, from the last five weeks. Goals about looking for another job are left out. */
  async talking(userId: string) {
    const to = await this.today(userId);
    const [records, goals, promo] = await Promise.all([this.records(userId, shiftDay(to, -35), to), this.growth.goals(userId), this.promotion(userId)]);
    const behind = goals.filter((g: any) => WORK_GOALS.growth.includes(g.kind) && ['behind', 'overdue'].includes(g.pace.state)).map((g: any) => ({ id: String(g._id), title: g.title }));
    return { from: shiftDay(to, -35), to, points: talkingPoints({ recent: records, behind, expectations: promo.expectations.map((e) => ({ text: e.text, linked: e.records.filter((r) => r.found).length })), target: promo.target, emptyAreas: promo.areas.filter((a) => !a.count).map((a) => a.key) }) };
  }

  async removeReview(userId: string, id: string) {
    const r = await this.db.reviews.deleteOne({ _id: id, userId });
    if (!r.deletedCount) throw new NotFoundException('Draft not found');
    return { ok: true };
  }

  // ---------- Promotion case ----------

  private async caseOf(userId: string): Promise<{ target: string | null; expectations: Array<{ _id: unknown; text: string; refs: Array<{ kind: string; id: string }> }> }> {
    const c: any = await this.db.promotions.findOne({ userId }).lean();
    return { target: c?.target ?? null, expectations: c?.expectations ?? [] };
  }

  /** Recorded work by area, and the user's expectations with the records they chose. There is no score: the employer decides. */
  async promotion(userId: string) {
    const to = await this.today(userId);
    const from = shiftDay(to, -730);
    const [c, records] = await Promise.all([this.caseOf(userId), this.records(userId, ...ALWAYS, { profile: true })]);
    const show = (r: WorkRecord) => ({ kind: r.kind, id: r.id, date: r.date, text: recordLine(r) });
    const find = (x: { kind: string; id: string }) => records.find((r) => r.kind === x.kind && r.id === x.id);
    const recent = records.filter((r) => !r.date || r.date >= from);
    return {
      from, to, target: c.target,
      expectations: c.expectations.map((e) => {
        const chosen = new Set(e.refs.map((r) => `${r.kind}:${r.id}`));
        return { _id: e._id, text: e.text, records: e.refs.map((r) => { const hit = find(r); return hit ? { ...show(hit), found: true } : { ...r, date: null, text: 'This record was deleted or marked sensitive.', found: false }; }), suggestions: suggestFor(e.text, recent.filter((r) => !chosen.has(`${r.kind}:${r.id}`))).map(show) };
      }),
      areas: promotionAreas(recent, c.expectations).map((a) => ({ key: a.key, label: a.label, ask: PROMOTION_AREAS[a.key].ask, count: a.records.length, records: a.records.slice(0, 5).map(show) })),
    };
  }

  async savePromotion(userId: string, input: PromotionInput) {
    const refs = input.expectations.flatMap((e) => e.refs);
    if (refs.length) {
      const before = new Set((await this.caseOf(userId)).expectations.flatMap((e) => e.refs.map((r) => `${r.kind}:${r.id}`)));
      const own = new Set((await this.records(userId, ...ALWAYS, { profile: true })).map((r) => `${r.kind}:${r.id}`));
      // A record that was linked before and has since been deleted is kept and shown as such.
      if (refs.some((r) => !own.has(`${r.kind}:${r.id}`) && !before.has(`${r.kind}:${r.id}`))) throw new BadRequestException('Record not found');
    }
    await this.db.promotions.updateOne({ userId }, { $set: { target: input.target ?? null, expectations: input.expectations.map(({ id, ...e }) => ({ ...(id ? { _id: id } : {}), ...e })) } }, { upsert: true });
    return this.promotion(userId);
  }

  // ---------- Reminders ----------

  /** Own actions that are due, and follow-ups on their date. Titles only, so a notification shows little of the content. */
  async remind(userId: string) {
    const tomorrow = shiftDay(await this.today(userId), 1);
    const due = (await this.openActions(userId)).filter((a) => a.dueAt && a.dueAt <= tomorrow);
    for (const a of due) await this.notifications.notify(userId, { type: 'follow_up', title: `Action due: ${a.text}`, body: a.meeting, link: `/journal?tab=meetings&open=${a.meetingId}`, dedupeKey: `mt_act:${a.id}:${a.dueAt}` });
    const follow: any[] = await this.db.meetings.find({ userId, followUpAt: { $ne: null, $lte: tomorrow, $gte: shiftDay(tomorrow, -15) } }).select('title followUpAt').lean();
    for (const m of follow) await this.notifications.notify(userId, { type: 'follow_up', title: `Follow up on: ${m.title}`, link: `/journal?tab=meetings&open=${m._id}`, dedupeKey: `mt_fu:${m._id}:${m.followUpAt}` });
    return { actions: due.length, meetings: follow.length };
  }

  /** The week in one notification. Someone who does not keep a journal hears nothing, unless they asked to be asked. */
  async weekly(userId: string, ask = false) {
    if (!ask && !(await this.db.journal.exists({ userId, date: { $gte: shiftDay(await this.today(userId), -60) } }))) return { skipped: 'The journal is not in use' };
    const w = await this.week(userId);
    const parts = (Object.keys(JOURNAL_KIND_LABELS) as JournalKind[]).filter((k) => w.byKind[k]).map((k) => `${w.byKind[k]} × ${JOURNAL_KIND_LABELS[k].toLowerCase()}`);
    const open = w.withoutResult.length;
    await this.notifications.notify(userId, {
      type: 'growth',
      title: w.entries ? `Your work week: ${w.entries} ${w.entries === 1 ? 'entry' : 'entries'}` : ask ? 'What did you finish this week?' : 'Nothing in your work journal this week',
      body: w.entries ? `${parts.join(', ')}.${open ? ` ${open} ${open === 1 ? 'has' : 'have'} no result yet.` : ''}` : 'Two lines about what you finished are enough.',
      link: ask ? '/evidence' : '/journal',
      dedupeKey: `journal_week:${w.from}`,
    });
    return { entries: w.entries, withoutResult: open };
  }

  /** What an agent may see: numbers always, text only when the user turned the journal on as a knowledge source. */
  async forAgent(userId: string) {
    const to = await this.today(userId);
    const from = shiftDay(to, -30);
    const on = (await this.kb.enabled(userId)).has('journal');
    const xs: any[] = await this.db.journal.find({ userId, date: { $gte: from, $lte: to } }).sort({ date: -1, _id: -1 }).lean();
    const actions = await this.openActions(userId, { sensitive: false });
    return {
      shared: on, from, to, entries: xs.length,
      byKind: weekSummary(xs.map((x) => ({ id: '', kind: x.kind, text: '' }))).byKind,
      openActions: actions.length,
      recent: on ? xs.filter((x) => !x.sensitive).slice(0, 12).map((x) => ({ date: x.date, kind: JOURNAL_KIND_LABELS[x.kind as JournalKind], text: [x.text, x.result].filter(Boolean).join(' ').slice(0, 300) })) : [],
      actions: on ? actions.slice(0, 8).map((a) => ({ text: a.text, meeting: a.meeting, dueAt: a.dueAt })) : [],
    };
  }
}

@ApiTags('journal')
@Controller('journal')
export class JournalController {
  constructor(private readonly svc: JournalService) {}

  @Get('draft')
  async draft(@CurrentUser() u: AuthUser) {
    return { draft: await this.svc.draft(u.id) };
  }
  @Put('draft')
  saveDraft(@CurrentUser() u: AuthUser, @Body(new ZodPipe(journalDraftSchema)) b: JournalDayInput) {
    return this.svc.saveDraft(u.id, b);
  }
  @Post('day')
  saveDay(@CurrentUser() u: AuthUser, @Body(new ZodPipe(journalDaySchema)) b: JournalDayInput) {
    return this.svc.saveDay(u.id, b);
  }
  @Get('talking-points')
  talking(@CurrentUser() u: AuthUser) {
    return this.svc.talking(u.id);
  }
  @Get('week')
  week(@CurrentUser() u: AuthUser, @Query(new ZodPipe(weekQuerySchema)) q: { date?: string }) {
    return this.svc.week(u.id, q.date);
  }
  @Get('actions')
  actions(@CurrentUser() u: AuthUser) {
    return this.svc.openActions(u.id);
  }

  @Get('meetings')
  meetings(@CurrentUser() u: AuthUser, @Query('q') q?: string) {
    return this.svc.meetings(u.id, typeof q === 'string' ? q : undefined);
  }
  @TokenScope('prepare')
  @Post('meetings')
  createMeeting(@CurrentUser() u: AuthUser, @Body(new ZodPipe(meetingSchema)) b: MeetingInput) {
    return this.svc.createMeeting(u.id, b);
  }
  /** Sorts pasted notes into fields. Saves nothing. */
  @Post('meetings/parse')
  parse(@CurrentUser() u: AuthUser, @Body(new ZodPipe(meetingTextSchema)) b: { text: string }) {
    return this.svc.parse(u.id, b.text);
  }
  @Patch('meetings/:id')
  updateMeeting(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(meetingUpdateSchema)) b: Partial<MeetingInput>) {
    return this.svc.updateMeeting(u.id, id, b);
  }
  @Post('meetings/:id/actions/:actionId')
  tick(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('actionId', ObjectIdPipe) actionId: string, @Body(new ZodPipe(doneSchema)) b: { done: boolean }) {
    return this.svc.tickAction(u.id, id, actionId, b.done);
  }
  @Delete('meetings/:id')
  removeMeeting(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.removeMeeting(u.id, id);
  }

  @Get('reviews')
  reviews(@CurrentUser() u: AuthUser) {
    return this.svc.reviewList(u.id);
  }
  @AgentTask('journal', 'Draft a review')
  @Post('reviews')
  createReview(@CurrentUser() u: AuthUser, @Body(new ZodPipe(reviewDraftSchema)) b: z.infer<typeof reviewDraftSchema>) {
    return this.svc.createReview(u.id, b);
  }
  @Get('reviews/:id')
  review(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.review(u.id, id);
  }
  @AgentTask('journal', 'Word a review draft')
  @Post('reviews/:id/wording')
  wording(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(reviewWordingSchema)) b: z.infer<typeof reviewWordingSchema>) {
    return this.svc.wording(u.id, id, b);
  }
  @Get('reviews/:id/export')
  async exportReview(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(reviewExportSchema)) q: z.infer<typeof reviewExportSchema>, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.exportReview(u.id, id, q.format);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name}"` });
    return new StreamableFile(f.buf);
  }
  @Patch('reviews/:id')
  saveReview(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(reviewTextSchema)) b: z.infer<typeof reviewTextSchema>) {
    return this.svc.saveReview(u.id, id, b);
  }
  @Delete('reviews/:id')
  removeReview(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.removeReview(u.id, id);
  }

  @Get('promotion')
  promotion(@CurrentUser() u: AuthUser) {
    return this.svc.promotion(u.id);
  }
  @Put('promotion')
  savePromotion(@CurrentUser() u: AuthUser, @Body(new ZodPipe(promotionSchema)) b: PromotionInput) {
    return this.svc.savePromotion(u.id, b);
  }

  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(journalQuerySchema)) q: z.infer<typeof journalQuerySchema>) {
    return this.svc.list(u.id, q);
  }
  @TokenScope('prepare')
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(journalEntrySchema)) b: JournalEntryInput) {
    return this.svc.create(u.id, b);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(journalEntryUpdateSchema)) b: Partial<JournalEntryInput>) {
    return this.svc.update(u.id, id, b);
  }
  @Post(':id/achievement')
  toAchievement(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.toAchievement(u.id, id);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

@Module({ imports: [AiModule, EvidenceModule, GrowthModule, KnowledgeModule, NotificationsModule, ProfileModule], providers: [JournalService], controllers: [JournalController], exports: [JournalService] })
export class JournalModule {}
