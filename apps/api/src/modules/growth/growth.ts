/**
 * Goals, learning, certificates and the development plan (v3 M6).
 *
 * Rules:
 *  - Progress is worked out on read from criteria, tasks and confirmed skills. It is never typed or stored.
 *  - A goal is "achieved" only when its criteria are met. Dropping one needs a reason.
 *  - Finishing a course proves nothing by itself: the skill counts once confirmed work or a certificate shows it.
 *  - CareerOS names no courses. Links and titles are the user's own; it adds only official documentation home pages.
 */
import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { roadmapPrompt, roadmapSchema } from '@careeros/ai';
import { markdownBlocks, renderDocDocx, renderDocPdf } from '@careeros/document-engine';
import {
  GOAL_HORIZONS, calendarDay, certificateState, checkRoadmap, competencyGaps, criterionProgress, dayIn, developmentPlan, goalPace, goalProgress, goalReviewSchema, goalSchema, goalStatusSchema, goalTickSchema, goalUpdateSchema, learnedSkillSchema, learningOrderSchema, learningPace, learningPlanSchema, learningProgress, learningSchema, learningSessionSchema, learningSteps, learningUpdateSchema, learningWeek, minutesOf, nextReview, nextRevision, normalizeSkill, planExportSchema, planMarkdown, planMilestones, planQuerySchema, quarterOf, revisionSchema, skillKey, targetFor,
  type GoalInput, type GoalStatus, type LearningInput,
} from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe, toDate } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { EvidenceModule, EvidenceService } from '../evidence/evidence';
import { NotificationsModule, NotificationsService } from '../notifications/notifications';
import { ProfileModule, ProfileService, TRUSTED } from '../profile/profile';
import { SkillIntelligenceModule, SkillIntelligenceService } from '../skills/skills';

const DAY = 86400_000;
const names = (xs: string[]) => [...new Set(xs.map(normalizeSkill))];
const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

@Injectable()
export class GrowthService {
  constructor(
    private readonly db: DbService,
    private readonly profile: ProfileService,
    private readonly evidence: EvidenceService,
    private readonly skills: SkillIntelligenceService,
    private readonly ai: AiService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Goals ----------

  /** Skills that confirmed work shows; a skill you only listed does not count. */
  private async backed(userId: string): Promise<Set<string>> {
    const { skills } = await this.evidence.skills(userId);
    return new Set(skills.filter((s) => s.strength !== 'self_reported' && TRUSTED.includes(s.verification)).map((s) => skillKey(s.name)));
  }

  private present(g: any, backed: Set<string>, tz: string, learning: any[] = [], projects: any[] = [], now = new Date()) {
    const progress = goalProgress(g, backed);
    const review = nextReview(g);
    return {
      ...g,
      criteria: (g.criteria ?? []).map((c: any) => ({ ...c, progress: criterionProgress(c, backed) })),
      progress,
      pace: goalPace(g, progress, now, tz),
      nextReviewAt: review,
      reviewDue: g.status === 'active' && review <= now,
      learning: learning.filter((l) => String(l.goalId) === String(g._id)).map((l) => ({ id: String(l._id), title: l.title, status: l.status, progress: learningProgress(l) })),
      projects: projects.filter((p) => (g.projectIds ?? []).some((id: unknown) => String(id) === String(p._id))).map((p) => ({ id: String(p._id), title: p.title })),
    };
  }

  async goals(userId: string) {
    const [goals, learning, backed, projects, tz]: [any[], any[], Set<string>, any[], string] = await Promise.all([
      this.db.goals.find({ userId, deletedAt: null }).sort({ targetDate: 1 }).limit(200).lean() as Promise<any[]>,
      this.db.learning.find({ userId, deletedAt: null, goalId: { $ne: null } }).lean() as Promise<any[]>,
      this.backed(userId),
      this.db.items.find({ userId, deletedAt: null, type: 'project' }).select('title').lean() as Promise<any[]>,
      this.db.timeZone(userId),
    ]);
    const rank: Record<GoalStatus, number> = { active: 0, paused: 1, achieved: 2, dropped: 3 };
    return goals.sort((a, b) => rank[a.status as GoalStatus] - rank[b.status as GoalStatus]).map((g) => this.present(g, backed, tz, learning, projects));
  }

  async goal(userId: string, id: string) {
    const g = (await this.goals(userId)).find((x) => String(x._id) === id);
    if (!g) throw new NotFoundException('Goal not found');
    return g;
  }

  private async raw(userId: string, id: string): Promise<any> {
    const g = await this.db.goals.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!g) throw new NotFoundException('Goal not found');
    return g;
  }

  /** Dates, linked records and list items of an input, checked and ready to save. */
  private async goalFields(userId: string, input: Partial<GoalInput>, cur?: any): Promise<Record<string, unknown>> {
    const set: Record<string, unknown> = { ...input };
    if (input.startDate !== undefined || input.targetDate !== undefined || input.horizon !== undefined || !cur) {
      const horizon = input.horizon ?? cur?.horizon ?? '90d';
      const start = toDate(input.startDate) ?? cur?.startDate ?? new Date();
      const same = cur && horizon === cur.horizon && input.startDate === undefined;
      const target = toDate(input.targetDate) ?? (same ? cur.targetDate : targetFor(horizon, start)) ?? cur?.targetDate;
      if (!target) throw new BadRequestException('Choose a target date.');
      if (+target <= +start) throw new BadRequestException('The target date must be after the start date.');
      Object.assign(set, { horizon, startDate: start, targetDate: target });
    }
    if (input.projectIds?.length && (await this.db.items.countDocuments({ userId, type: 'project', deletedAt: null, _id: { $in: input.projectIds } })) !== new Set(input.projectIds).size) throw new BadRequestException('Project not found');
    if (input.skills) set.skills = names(input.skills);
    // An edit sends the whole list. What it leaves out (progress so far) is taken from the saved entry.
    const merge = (list: any[], saved: any[] = []) =>
      list.map(({ id, ...x }) => {
        const old = saved.find((o) => String(o._id) === id);
        return { ...(old ?? {}), ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) };
      });
    if (input.criteria) set.criteria = merge(input.criteria, cur?.criteria).map((c) => ({ ...c, ...(c.kind === 'skill' ? { skill: normalizeSkill(c.skill) } : {}), ...(c.kind === 'number' ? { start: c.start ?? 0, current: c.current ?? c.start ?? 0 } : {}) }));
    if (input.tasks) set.tasks = merge(input.tasks, cur?.tasks).map((t) => ({ ...t, ...(t.dueAt !== undefined ? { dueAt: toDate(t.dueAt as any) ?? t.dueAt ?? null } : {}) }));
    return set;
  }

  async createGoal(userId: string, input: GoalInput) {
    const doc = await this.db.goals.create({ ...(await this.goalFields(userId, input)), userId, status: 'active' });
    await this.audit.log({ userId, action: 'goal.create', entity: 'goal', entityId: String(doc._id) });
    return this.goal(userId, String(doc._id));
  }

  async updateGoal(userId: string, id: string, input: Partial<GoalInput>) {
    const cur = await this.raw(userId, id);
    await this.db.goals.updateOne({ _id: id, userId }, { $set: await this.goalFields(userId, input, cur) });
    return this.goal(userId, id);
  }

  async setStatus(userId: string, id: string, status: GoalStatus, note?: string | null) {
    const g = await this.goal(userId, id);
    if (status === 'achieved') {
      const open = g.criteria.filter((c: any) => c.progress < 100).map((c: any) => c.text);
      if (open.length) throw new BadRequestException(`Not reached yet: ${open.slice(0, 3).join('; ')}. Update these first, or change the criteria.`);
      if (!g.criteria.length && !note?.trim()) throw new BadRequestException('This goal has no criteria. Say in a sentence what you reached.');
    }
    if (status === 'dropped' && !note?.trim()) throw new BadRequestException('Say in a sentence why you are dropping it. It helps when you look back.');
    const closed = status === 'achieved' || status === 'dropped';
    await this.db.goals.updateOne({ _id: id, userId }, { $set: { status, closedAt: closed ? new Date() : null }, $push: { reviews: { at: new Date(), note: note?.trim() || undefined, pct: g.progress.pct, status } } });
    await this.audit.log({ userId, action: `goal.${status}`, entity: 'goal', entityId: id });
    return this.goal(userId, id);
  }

  /** A review keeps the progress of that day. Moving the date is recorded, so slipping stays visible. */
  async review(userId: string, id: string, input: z.infer<typeof goalReviewSchema>) {
    const g = await this.goal(userId, id);
    const to = toDate(input.targetDate);
    if (to && +to <= +new Date(g.startDate)) throw new BadRequestException('The target date must be after the start date.');
    const moved = to && +to !== +new Date(g.targetDate);
    await this.db.goals.updateOne({ _id: id, userId }, { $push: { reviews: { at: new Date(), note: input.note, pct: g.progress.pct, ...(moved ? { movedFrom: g.targetDate, movedTo: to } : {}) } }, ...(moved ? { $set: { targetDate: to } } : {}) });
    return this.goal(userId, id);
  }

  async tick(userId: string, id: string, t: z.infer<typeof goalTickSchema>) {
    const g = await this.raw(userId, id);
    const now = new Date();
    if (t.taskId) {
      if (!g.tasks.some((x: any) => String(x._id) === t.taskId)) throw new NotFoundException('Task not found');
      await this.db.goals.updateOne({ _id: id, userId, 'tasks._id': t.taskId }, { $set: { 'tasks.$.done': t.done, 'tasks.$.doneAt': t.done ? now : null } });
    } else {
      const c = g.criteria.find((x: any) => String(x._id) === t.criterionId);
      if (!c) throw new NotFoundException('Criterion not found');
      if (c.kind === 'skill') throw new BadRequestException(`This is met when confirmed work shows ${c.skill}. Add the work to your profile or Evidence Vault.`);
      if (c.kind === 'number' && t.current === undefined) throw new BadRequestException('Enter the current number.');
      if (c.kind === 'check' && t.done === undefined) throw new BadRequestException('Say whether it is done.');
      await this.db.goals.updateOne({ _id: id, userId, 'criteria._id': t.criterionId }, { $set: { 'criteria.$.updatedAt': now, ...(c.kind === 'number' ? { 'criteria.$.current': t.current } : { 'criteria.$.done': t.done }) } });
    }
    return this.goal(userId, id);
  }

  async removeGoal(userId: string, id: string) {
    await this.raw(userId, id);
    await this.db.goals.updateOne({ _id: id, userId }, { $set: { deletedAt: new Date() } });
    await this.db.learning.updateMany({ userId, goalId: id }, { $unset: { goalId: 1 } });
    await this.audit.log({ userId, action: 'goal.delete', entity: 'goal', entityId: id });
    return { ok: true };
  }

  // ---------- Development plan ----------

  async plan(userId: string, role: string, horizon: z.infer<typeof planQuerySchema>['horizon']) {
    const [gap, ids, work, today, vault, projects] = await Promise.all([
      this.skills.gap(userId, role),
      this.skills.postIds(userId, role),
      this.evidence.sources(userId),
      this.db.timeZone(userId).then((tz) => dayIn(tz)),
      this.evidence.list(userId),
      this.db.items.find({ userId, deletedAt: null, type: 'project', verification: { $in: TRUSTED } }).select('title skills').lean() as Promise<any[]>,
    ]);
    const posts: any[] = await this.db.jobs.find({ userId, _id: { $in: ids.slice(0, 400) } }).select('company description').lean();
    const competencies = competencyGaps(posts.map((p) => ({ company: p.company ?? null, text: p.description ?? '' })), work.filter((w) => w.kind !== 'document').map((w) => ({ kind: w.kind, id: w.id, label: w.label, text: w.text })));
    const plan = developmentPlan({ role, gap, competencies, projects: projects.map((p) => ({ id: String(p._id), title: p.title, skills: p.skills ?? [] })), horizon });
    const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    const bare = vault.filter((a) => a.strength === 'self_reported').length;
    const open = vault.filter((a) => a.openFigures.length).length;
    const evidenceGaps = [...(bare ? [`${count(bare, 'achievement has', 'achievements have')} no evidence linked`] : []), ...(open ? [`${count(open, 'achievement gives a figure', 'achievements give figures')} without proof`] : [])];
    return { ...plan, horizon, milestones: planMilestones(plan, today), evidenceGaps };
  }

  async exportPlan(userId: string, q: z.infer<typeof planExportSchema>) {
    const plan = await this.plan(userId, q.role, q.horizon);
    if (!plan.posts) throw new BadRequestException('There are no saved posts for this role yet, so there is nothing to export.');
    const md = planMarkdown(plan, plan.milestones);
    const title = `Development plan: ${q.role}`;
    const name = `Development_plan_${q.role.replace(/[^\w]+/g, '_').slice(0, 60)}.${q.format}`;
    if (q.format === 'md') return { buf: Buffer.from(`# ${title}\n\n${md}\n`, 'utf8'), name, mime: 'text/markdown; charset=utf-8' };
    const doc = { title, blocks: markdownBlocks(md) };
    return q.format === 'pdf' ? { buf: await renderDocPdf(doc), name, mime: 'application/pdf' } : { buf: await renderDocDocx(doc), name, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }

  /** The same plan spread over weeks by a model, when one is allowed. Anything it adds makes the whole answer unusable. */
  async roadmap(userId: string, role: string, horizon: z.infer<typeof planQuerySchema>['horizon']) {
    const plan = await this.plan(userId, role, horizon);
    if (!plan.posts) throw new BadRequestException('There are no saved posts for this role yet, so there is nothing to plan from.');
    if (!(await this.ai.canRun(userId, true))) throw new BadRequestException('Turn on an AI provider and allow it to use personal data in Settings. The plan itself works without it.');
    const facts = JSON.stringify({ phases: plan.phases, learn: plan.learn.map((l) => `${l.skill}: ${l.why}`), projects: plan.projects, competencies: plan.notShown.map((c) => c.idea), strengths: plan.strengths.map((s) => s.skill) });
    const weeks = Math.round((GOAL_HORIZONS[horizon].days ?? 90) / 7);
    const { data, response } = await this.ai.structured(userId, { task: 'development_roadmap', messages: roadmapPrompt(role, weeks, facts), containsPersonalData: true, temperature: 0.3, maxTokens: 1200 }, roadmapSchema);
    const wrong = checkRoadmap(data.steps.map((s) => s.task).join('\n'), `${facts}\n${role}\n${weeks} weeks`);
    if (wrong.length) return { steps: [], generatedBy: `llm:${response.providerId}`, notice: `The AI answer was dropped because it added something that is not in your plan: ${wrong.slice(0, 4).join(', ')}.` };
    return { steps: data.steps, generatedBy: `llm:${response.providerId}`, notice: null };
  }

  // ---------- Learning ----------

  private async presentLearning(userId: string, xs: any[], now = new Date()) {
    const [refs, goals, projects, repos, skills] = await Promise.all([
      this.profile.resolveRefs(userId, xs.flatMap((x) => x.evidenceRefs ?? [])),
      this.db.goals.find({ userId, deletedAt: null, _id: { $in: xs.map((x) => x.goalId).filter(Boolean) } }).select('title').lean() as Promise<any[]>,
      this.db.items.find({ userId, deletedAt: null, _id: { $in: xs.map((x) => x.projectId).filter(Boolean) } }).select('title').lean() as Promise<any[]>,
      this.db.repos.find({ userId, projectItemId: { $in: xs.map((x) => x.projectId).filter(Boolean) } }).select('fullName htmlUrl projectItemId').lean() as Promise<any[]>,
      this.evidence.skills(userId),
    ]);
    const strength = new Map(skills.skills.map((s) => [skillKey(s.name), s.strength]));
    let at = 0;
    return xs.map((x) => {
      const n = x.evidenceRefs?.length ?? 0;
      const evidenceRefs = refs.slice(at, (at += n));
      const repo = repos.find((r) => String(r.projectItemId) === String(x.projectId));
      const states = (x.skills ?? []).map((name: string) => ({ name, state: strength.get(skillKey(name)) ?? 'not_in_profile' }));
      return {
        ...x,
        days: x.days ?? [],
        evidenceRefs,
        /** Proof you linked, or work and documents that show every skill of it. */
        proven: evidenceRefs.some((r: any) => r.found) || (states.length > 0 && states.every((v: any) => ['demonstrated', 'supported'].includes(v.state))),
        repo: repo ? { name: repo.fullName, url: repo.htmlUrl ?? `https://github.com/${repo.fullName}` } : null,
        progress: learningProgress(x),
        pace: learningPace(x, now),
        goal: goals.find((g) => String(g._id) === String(x.goalId))?.title ?? null,
        project: projects.find((p) => String(p._id) === String(x.projectId))?.title ?? null,
        revisionDue: x.status === 'done' && !!x.revision?.dueAt && x.revision.dueAt <= now,
        // Whether the skill is in the profile, and whether anything shows it.
        skillStates: states,
      };
    });
  }

  async learning(userId: string) {
    const xs: any[] = await this.db.learning.find({ userId, deletedAt: null }).sort({ updatedAt: -1 }).limit(300).lean();
    const rank: Record<string, number> = { in_progress: 0, planned: 1, done: 2, dropped: 3 };
    const [shown, tz] = await Promise.all([this.presentLearning(userId, xs), this.db.timeZone(userId)]);
    const items = shown.sort((a, b) => Number(b.revisionDue) - Number(a.revisionDue) || rank[a.status] - rank[b.status]);
    const today = dayIn(tz);
    const quarter = quarterOf(today);
    // A skill counts once you finished learning it in this quarter and something shows it.
    const strengthened = [...new Map(items.filter((i) => i.status === 'done' && i.completedAt && calendarDay(i.completedAt, tz) >= quarter.from).flatMap((i) => i.skillStates.filter((s: any) => ['demonstrated', 'supported'].includes(s.state) || i.evidenceRefs.some((r: any) => r.found)).map((s: any) => [skillKey(s.name), s.name] as const))).values()];
    return { items, plans: await this.learningPlans(userId, items), week: learningWeek(items.map((i) => ({ ...i, id: String(i._id) })), today, (d) => calendarDay(d, tz)), today, strengthened: { skills: strengthened, quarter: quarter.label }, minutes7d: items.reduce((n, i) => n + i.pace.minutes7d, 0), plannedMinutes: items.filter((i) => i.status === 'in_progress').reduce((n, i) => n + (i.weeklyMinutes ?? 0), 0) };
  }

  /** Goals with something to learn, the nearest date first. Each lists its steps in the order the user gave them. */
  private async learningPlans(userId: string, items: any[]) {
    const goals: any[] = await this.db.goals.find({ userId, deletedAt: null, status: { $in: ['active', 'paused'] }, _id: { $in: items.map((i) => i.goalId).filter(Boolean) } }).select('title targetDate status targetRole').sort({ status: 1, targetDate: 1 }).lean();
    return goals.map((g) => {
      const steps = items.filter((i) => String(i.goalId) === String(g._id) && i.status !== 'dropped').sort((a, b) => (a.order ?? 1e6) - (b.order ?? 1e6) || +a.createdAt - +b.createdAt);
      return { goalId: String(g._id), title: g.title, targetDate: g.targetDate, status: g.status, fromGaps: steps.find((s) => s.gapRole)?.gapRole ?? null, skills: [...new Set(steps.flatMap((s) => s.skills ?? []))], steps: steps.map((s) => String(s._id)), done: steps.filter((s) => s.status === 'done').length };
    }).filter((p) => p.steps.length);
  }

  /** What the skill gaps for a role suggest to learn. Nothing is saved. */
  async suggestLearning(userId: string, role: string, horizon: z.infer<typeof planQuerySchema>['horizon']) {
    const plan = await this.plan(userId, role, horizon);
    const steps = plan.posts ? learningSteps(plan) : [];
    const open: any[] = await this.db.learning.find({ userId, deletedAt: null, status: { $in: ['planned', 'in_progress'] } }).select('title skills').lean();
    const has = (t: string) => open.some((o) => sameTitle(o.title, t));
    const goal: any = await this.db.goals.findOne({ userId, deletedAt: null, status: 'active', title: plan.goal.title }).select('title').lean();
    return { role: plan.role, posts: plan.posts, employers: plan.employers, steps: steps.map((s) => ({ ...s, already: has(s.title) })), goal: { title: plan.goal.title, id: goal ? String(goal._id) : null } };
  }

  /** Saves the chosen steps under a goal. The same goal and the same steps are not made twice. */
  async planLearning(userId: string, input: z.infer<typeof learningPlanSchema>) {
    const ids = [...new Set(input.steps.map((s) => s.projectId).filter((x): x is string => !!x))];
    if (ids.length && (await this.db.items.countDocuments({ userId, type: 'project', deletedAt: null, _id: { $in: ids } })) !== ids.length) throw new BadRequestException('Project not found');
    const { goal: g } = await this.plan(userId, input.role, input.horizon);
    let goalId = input.goalId ?? null;
    if (goalId) {
      if (!(await this.db.goals.exists({ _id: goalId, userId, deletedAt: null, status: { $in: ['active', 'paused'] } }))) throw new BadRequestException('Goal not found');
    } else {
      const same: any = await this.db.goals.findOne({ userId, deletedAt: null, status: 'active', title: g.title }).select('_id').lean();
      goalId = same ? String(same._id) : null;
    }
    const madeGoal = !goalId;
    // The steps carry the work, so the goal keeps its criteria and no second list of tasks.
    if (!goalId) goalId = String((await this.createGoal(userId, goalSchema.parse({ kind: 'role', title: g.title, description: g.description, horizon: input.horizon, targetRole: input.role, criteria: g.criteria, skills: g.skills })))._id);
    const had: any[] = await this.db.learning.find({ userId, goalId, deletedAt: null }).select('title order').lean();
    let order = Math.max(-1, ...had.map((h, i) => h.order ?? i)) + 1;
    const added: string[] = [];
    for (const s of input.steps) {
      if (had.some((h) => sameTitle(h.title, s.title)) || added.some((t) => sameTitle(t, s.title))) continue;
      added.push(s.title);
      await this.db.learning.create({ userId, type: s.type, title: s.title, url: s.url || null, status: 'planned', skills: names(s.skills), goalId, projectId: s.projectId ?? undefined, estimateMinutes: s.estimateMinutes ?? undefined, revise: ['documentation', 'course', 'book', 'tutorial', 'other'].includes(s.type), order: order++, gapRole: input.role });
    }
    await this.audit.log({ userId, action: 'learning.plan', entity: 'goal', entityId: goalId, meta: { steps: added.length } });
    return { goalId, madeGoal, added: added.length, skipped: input.steps.length - added.length };
  }

  /** The order of the steps in one plan. Items of other plans are left alone. */
  async orderLearning(userId: string, ids: string[]) {
    const xs: any[] = await this.db.learning.find({ userId, deletedAt: null, _id: { $in: ids } }).select('goalId').lean();
    if (xs.length !== new Set(ids).size) throw new NotFoundException('Learning item not found');
    if (new Set(xs.map((x) => String(x.goalId ?? ''))).size > 1) throw new BadRequestException('These steps belong to different goals.');
    await Promise.all(ids.map((id, order) => this.db.learning.updateOne({ _id: id, userId }, { $set: { order } }, { timestamps: false })));
    return { ok: true };
  }

  private async learningOne(userId: string, id: string): Promise<any> {
    const x = await this.db.learning.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!x) throw new NotFoundException('Learning item not found');
    return x;
  }
  private async shown(userId: string, id: string) {
    return (await this.presentLearning(userId, [await this.learningOne(userId, id)]))[0];
  }

  private async learningFields(userId: string, input: Partial<LearningInput>, cur?: any): Promise<Record<string, unknown>> {
    const set: Record<string, unknown> = { ...input };
    if (input.goalId && !(await this.db.goals.exists({ _id: input.goalId, userId, deletedAt: null }))) throw new BadRequestException('Goal not found');
    if (input.projectId && !(await this.db.items.exists({ _id: input.projectId, userId, type: 'project', deletedAt: null }))) throw new BadRequestException('Project not found');
    if (input.evidenceRefs?.length) {
      const known = new Set((cur?.evidenceRefs ?? []).map((r: any) => `${r.kind}:${r.id}`));
      if ((await this.profile.resolveRefs(userId, input.evidenceRefs)).some((r) => !r.found && !known.has(`${r.kind}:${r.id}`))) throw new BadRequestException('Evidence not found');
    }
    if (input.skills) set.skills = names(input.skills);
    if (input.url === '') set.url = null;
    if (input.targetDate !== undefined) set.targetDate = toDate(input.targetDate);
    const total = input.total !== undefined ? input.total : cur?.total;
    const done = input.done !== undefined ? input.done : cur?.done;
    if (total && done && done > total) throw new BadRequestException(`That is more than the ${total} ${input.unit ?? cur?.unit ?? 'parts'} it has.`);
    const planned = minutesOf(input.days ?? cur?.days);
    if (planned) set.weeklyMinutes = planned;
    return { ...set, ...this.statusDates(input.status ?? cur?.status ?? 'planned', cur, input.revise ?? cur?.revise) };
  }

  /** Start and finish dates follow the status, and the first revision is planned when something is finished. */
  private statusDates(status: string, cur: any, revise?: boolean): Record<string, unknown> {
    const now = new Date();
    const started = status !== 'planned' ? { startedAt: cur?.startedAt ?? now } : {};
    if (status !== 'done') return { ...started, completedAt: null, revision: null };
    const revision = !revise ? null : cur?.revision?.dueAt || cur?.revision?.step != null ? cur.revision : { step: 0, dueAt: nextRevision(0, now) };
    return { ...started, completedAt: cur?.completedAt ?? now, revision };
  }

  async createLearning(userId: string, input: LearningInput) {
    const doc = await this.db.learning.create({ ...(await this.learningFields(userId, input)), userId });
    return this.shown(userId, String(doc._id));
  }

  async updateLearning(userId: string, id: string, input: Partial<LearningInput>) {
    const cur = await this.learningOne(userId, id);
    await this.db.learning.updateOne({ _id: id, userId }, { $set: await this.learningFields(userId, input, cur) });
    return this.shown(userId, id);
  }

  async removeLearning(userId: string, id: string) {
    await this.learningOne(userId, id);
    await this.db.learning.updateOne({ _id: id, userId }, { $set: { deletedAt: new Date() } });
    return { ok: true };
  }

  async session(userId: string, id: string, s: z.infer<typeof learningSessionSchema>) {
    const cur = await this.learningOne(userId, id);
    const at = toDate(s.at) ?? new Date();
    if (+at > Date.now() + DAY) throw new BadRequestException('Sessions are for time already spent.');
    if (s.done != null && cur.total && s.done > cur.total) throw new BadRequestException(`That is more than the ${cur.total} ${cur.unit ?? 'parts'} it has.`);
    const status = cur.status === 'planned' ? 'in_progress' : cur.status;
    await this.db.learning.updateOne({ _id: id, userId }, { $push: { sessions: { $each: [{ at, minutes: s.minutes, done: s.done ?? undefined, note: s.note || undefined }], $slice: -500 } }, $set: { status, startedAt: cur.startedAt ?? at, ...(s.done != null ? { done: s.done } : {}) } });
    return this.shown(userId, id);
  }

  /** You remembered: the next revision comes later. You did not: start again at a week. */
  async revise(userId: string, id: string, remembered: boolean) {
    const cur = await this.learningOne(userId, id);
    if (cur.status !== 'done' || !cur.revision) throw new BadRequestException('There is no revision planned for this.');
    const step = remembered ? (cur.revision.step ?? 0) + 1 : 0;
    await this.db.learning.updateOne({ _id: id, userId }, { $set: { revision: { step, dueAt: nextRevision(step), lastAt: new Date(), remembered } } });
    return this.shown(userId, id);
  }

  /** Add a finished skill to the profile, because the user said so. It stays "self-reported" until something shows it. */
  async addSkill(userId: string, id: string, input: z.infer<typeof learnedSkillSchema>) {
    const cur = await this.learningOne(userId, id);
    if (!cur.skills?.some((s: string) => skillKey(s) === skillKey(input.skill))) throw new BadRequestException('This is not one of its skills.');
    await this.profile.createItem(userId, { type: 'skill', title: input.skill, proficiency: input.proficiency ?? undefined, verification: 'user' } as never);
    await this.audit.log({ userId, action: 'learning.skill_added', entity: 'learning', entityId: id });
    return this.shown(userId, id);
  }

  // ---------- Certificates ----------

  async certificates(userId: string) {
    const xs: any[] = await this.db.items.find({ userId, type: 'certification', deletedAt: null }).lean();
    const tz = await this.db.timeZone(userId);
    const rank = { expired: 0, expiring: 1, valid: 2, no_expiry: 3 };
    return xs
      .map((c) => ({ id: String(c._id), title: c.title, issuer: c.organization ?? null, issued: c.startDate ?? null, expiresAt: c.expiresAt ?? null, credentialId: c.credentialId ?? null, url: c.url ?? null, verification: c.verification, ...certificateState(c.expiresAt, new Date(), tz) }))
      .sort((a, b) => rank[a.state] - rank[b.state] || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || a.title.localeCompare(b.title));
  }

  // ---------- Reminders ----------

  /** Once a day. Each reminder has a key, so the same thing is never announced twice. */
  async remind(userId: string, now = new Date()) {
    const [goals, learning, certificates] = await Promise.all([this.goals(userId), this.learning(userId), this.certificates(userId)]);
    const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
    const sent = { goals: 0, tasks: 0, learning: 0, certificates: 0 };
    const tell = async (what: keyof typeof sent, title: string, body: string, link: string, key: string) => {
      if (await this.notifications.notify(userId, { type: what === 'certificates' ? 'certification' : 'growth', title, body, link, dedupeKey: key })) sent[what]++;
    };
    for (const g of goals.filter((x) => x.status === 'active')) {
      const link = `/goals?open=${g._id}`;
      const left = g.pace.daysLeft;
      if (g.pace.state === 'overdue') await tell('goals', `Past its date: ${g.title}`, 'Mark it achieved, move the date in a review, or drop it.', link, `goal_over:${g._id}:${day(g.targetDate)}`);
      else if (left >= 0 && left <= 7 && g.progress.pct !== 100) await tell('goals', `${left === 0 ? 'Due today' : left === 1 ? 'Due tomorrow' : `${left} days left`}: ${g.title}`, g.progress.pct === null ? 'It has no criteria yet.' : `${g.progress.pct}% so far.`, link, `goal_due:${g._id}:${day(g.targetDate)}`);
      else if (g.reviewDue) await tell('goals', `Time to look at your goal: ${g.title}`, 'Note how it is going and what comes next.', link, `goal_review:${g._id}:${day(g.nextReviewAt)}`);
      for (const t of g.tasks ?? []) if (!t.done && t.dueAt && +new Date(t.dueAt) <= +now + DAY) await tell('tasks', `Task due: ${t.text}`, g.title, link, `goal_task:${t._id}:${day(t.dueAt)}`);
    }
    for (const l of learning.items) {
      if (l.revisionDue) await tell('learning', `Do you still remember: ${l.title}?`, 'Look at your notes for a few minutes, then say how it went.', '/learning', `learn_rev:${l._id}:${day(l.revision.dueAt)}`);
      const quiet = l.pace.idleDays ?? (l.startedAt ? Math.floor((+now - +new Date(l.startedAt)) / DAY) : 0);
      if (l.status === 'in_progress' && l.weeklyMinutes && quiet >= 10) await tell('learning', `No time logged for ${quiet} days: ${l.title}`, 'Log a session, or set it aside on purpose.', '/learning', `learn_idle:${l._id}:${day(l.sessions?.at(-1)?.at ?? l.startedAt ?? now)}`);
    }
    for (const c of certificates) {
      if (c.notice === null) continue;
      // Long gone when CareerOS first sees it: that is history, not news.
      if (c.daysLeft! < -30) continue;
      await tell('certificates', c.state === 'expired' ? `Expired: ${c.title}` : `Expires in ${c.daysLeft} ${c.daysLeft === 1 ? 'day' : 'days'}: ${c.title}`, `${c.issuer ? `${c.issuer}. ` : ''}Renew it with the issuer, then update the date here.`, '/learning?tab=certificates', `cert:${c.id}:${c.expiresAt}:${c.notice}`);
    }
    return sent;
  }
}

@ApiTags('growth')
@Controller('growth')
export class GrowthController {
  constructor(private readonly svc: GrowthService) {}
  @TokenScope('read')
  @Get('goals')
  goals(@CurrentUser() u: AuthUser) {
    return this.svc.goals(u.id);
  }
  @Get('goals/:id')
  goal(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.goal(u.id, id);
  }
  @Post('goals')
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(goalSchema)) b: GoalInput) {
    return this.svc.createGoal(u.id, b);
  }
  @Patch('goals/:id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(goalUpdateSchema)) b: Partial<GoalInput>) {
    return this.svc.updateGoal(u.id, id, b);
  }
  @Post('goals/:id/status')
  status(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(goalStatusSchema)) b: z.infer<typeof goalStatusSchema>) {
    return this.svc.setStatus(u.id, id, b.status, b.note);
  }
  @Post('goals/:id/reviews')
  review(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(goalReviewSchema)) b: z.infer<typeof goalReviewSchema>) {
    return this.svc.review(u.id, id, b);
  }
  /** Tick a task or criterion, or enter the current number. */
  @Post('goals/:id/tick')
  tick(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(goalTickSchema)) b: z.infer<typeof goalTickSchema>) {
    return this.svc.tick(u.id, id, b);
  }
  @Delete('goals/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.removeGoal(u.id, id);
  }
  /** What to show, learn and practise for a role, from saved posts and your confirmed records. */
  @TokenScope('read')
  @Get('plan')
  plan(@CurrentUser() u: AuthUser, @Query(new ZodPipe(planQuerySchema)) q: z.infer<typeof planQuerySchema>) {
    return this.svc.plan(u.id, q.role, q.horizon);
  }
  @Get('plan/export')
  async exportPlan(@CurrentUser() u: AuthUser, @Query(new ZodPipe(planExportSchema)) q: z.infer<typeof planExportSchema>, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.exportPlan(u.id, q);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name}"` });
    return new StreamableFile(f.buf);
  }
  @AgentTask('growth', 'Spread the development plan over weeks')
  @Post('plan/roadmap')
  roadmap(@CurrentUser() u: AuthUser, @Body(new ZodPipe(planQuerySchema)) b: z.infer<typeof planQuerySchema>) {
    return this.svc.roadmap(u.id, b.role, b.horizon);
  }
  @TokenScope('read')
  @Get('learning')
  learning(@CurrentUser() u: AuthUser) {
    return this.svc.learning(u.id);
  }
  @TokenScope('read')
  @Get('learning/suggest')
  suggestLearning(@CurrentUser() u: AuthUser, @Query(new ZodPipe(planQuerySchema)) q: z.infer<typeof planQuerySchema>) {
    return this.svc.suggestLearning(u.id, q.role, q.horizon);
  }
  @Post('learning/plan')
  planLearning(@CurrentUser() u: AuthUser, @Body(new ZodPipe(learningPlanSchema)) b: z.infer<typeof learningPlanSchema>) {
    return this.svc.planLearning(u.id, b);
  }
  @Post('learning/order')
  orderLearning(@CurrentUser() u: AuthUser, @Body(new ZodPipe(learningOrderSchema)) b: { ids: string[] }) {
    return this.svc.orderLearning(u.id, b.ids);
  }
  @Post('learning')
  addLearning(@CurrentUser() u: AuthUser, @Body(new ZodPipe(learningSchema)) b: LearningInput) {
    return this.svc.createLearning(u.id, b);
  }
  @Patch('learning/:id')
  editLearning(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(learningUpdateSchema)) b: Partial<LearningInput>) {
    return this.svc.updateLearning(u.id, id, b);
  }
  @Delete('learning/:id')
  removeLearning(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.removeLearning(u.id, id);
  }
  @Post('learning/:id/sessions')
  session(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(learningSessionSchema)) b: z.infer<typeof learningSessionSchema>) {
    return this.svc.session(u.id, id, b);
  }
  @Post('learning/:id/revision')
  revise(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(revisionSchema)) b: { remembered: boolean }) {
    return this.svc.revise(u.id, id, b.remembered);
  }
  /** Add one of its skills to the profile as self-reported. */
  @Post('learning/:id/skills')
  addSkill(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(learnedSkillSchema)) b: z.infer<typeof learnedSkillSchema>) {
    return this.svc.addSkill(u.id, id, b);
  }
  @TokenScope('read')
  @Get('certificates')
  certificates(@CurrentUser() u: AuthUser) {
    return this.svc.certificates(u.id);
  }
}

@Module({ imports: [AiModule, ProfileModule, EvidenceModule, SkillIntelligenceModule, NotificationsModule], providers: [GrowthService], controllers: [GrowthController], exports: [GrowthService] })
export class GrowthModule {}
