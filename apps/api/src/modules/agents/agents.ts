/**
 * The assistant: picks specialists for a question, runs their lookups, searches the user's records, and answers with
 * sources. With a model the answer is checked before it is shown; without one it is a plain summary of the same data.
 */
import { Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AGENTS, AGENT_KEYS, contractOf, AGENT_PROMPTS, PROMPTS, ROUTING_CASES, agentDef, chatSystemPrompt, checkAnswer, detectInjection, fitContext, routeByRules, routingPrompt, routingSchema, type AgentKey } from '@careeros/ai';
import { RESTING_STATUSES, KNOWLEDGE_SOURCES, chatSchema, dayIn, paginationSchema, type KnowledgeSource } from '@careeros/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { AgentRuns, type OpenRun } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, oid, paged } from '../../common/common';
import { csv } from '../../common/csv';
import { safetyOf } from '../../common/safety';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { AnalyticsModule } from '../analytics/analytics';
import { CompaniesModule } from '../companies/companies';
import { EvidenceModule } from '../evidence/evidence';
import { InterviewsModule } from '../interviews/interviews';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { MatchingModule } from '../matching/matching';
import { PortfolioModule } from '../portfolio/portfolio';
import { ProfileModule, ProfileService } from '../profile/profile';
import { RecruitersModule } from '../recruiters/recruiters';
import { SkillIntelligenceModule } from '../skills/skills';
import { FreelanceModule } from '../freelance/freelance';
import { GrowthModule } from '../growth/growth';
import { JournalModule } from '../journal/journal';
import { AgentTools, type AgentTool } from './tools';

const FIGURES = 7000;
const ROUTING_DEADLINE = 15_000;
const runsFilter = z.object({ agent: z.enum(AGENT_KEYS).optional(), status: z.enum(['ok', 'partial', 'failed', 'instructions']).optional() });
const runsQuery = paginationSchema.extend(runsFilter.shape);
/** How a warning starts when a record tried to give the assistant orders. */
const ORDERS = /instruction-like text/;
const FOLLOW_UP = /\b(follow[- ]?ups?|following up|chase|remind(?:er)?|nudge|get back to|heard (?:back|nothing)|no (?:answer|reply)|draft|write to|messages?)\b/i;
const MAX_CSV = 20_000;

@Injectable()
export class AgentsService {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly kb: KnowledgeService,
    private readonly profile: ProfileService,
    private readonly tools: AgentTools,
    private readonly runs: AgentRuns,
    private readonly audit: AuditService,
  ) {}

  /** Words first. A model is asked only when they find nothing or too much, and the words stand if it fails. */
  private async route(userId: string, message: string): Promise<{ agents: AgentKey[]; by: 'rules' | 'model' }> {
    const r = routeByRules(message);
    if (r.sure || !(await this.ai.canRun(userId, true))) return { agents: r.agents, by: 'rules' };
    try {
      const { data } = await this.ai.structured(userId, { task: 'agent_routing', containsPersonalData: true, temperature: 0, maxTokens: 100, deadlineMs: ROUTING_DEADLINE, messages: routingPrompt(message) }, routingSchema);
      const agents = [...new Set(data.agents)];
      return { agents: agents.length > 1 ? agents.filter((a) => a !== 'orchestrator') : agents, by: 'model' };
    } catch {
      return { agents: r.agents, by: 'rules' };
    }
  }

  private offlineAnswer(results: Array<{ tool: AgentTool; ok: boolean; data?: unknown }>, sources: Array<{ ref: string; title: string; text: string }>, why: string) {
    const out = [why, ''];
    for (const r of results) if (r.ok) out.push(...(r.tool.say?.(r.data) ?? []), '');
    if (sources.length) out.push('**From your records**', ...sources.slice(0, 4).map((x) => `- [${x.ref}] ${x.title}: ${x.text.slice(0, 160).replace(/\s+/g, ' ')}${x.text.length > 160 ? '…' : ''}`), '');
    return out.join('\n').trim();
  }

  async chat(userId: string, input: z.infer<typeof chatSchema>) {
    const conv: any = input.conversationId ? await this.db.conversations.findOne({ _id: input.conversationId, userId }).lean() : null;
    if (input.conversationId && !conv) throw new NotFoundException('Conversation not found');
    const run = this.runs.open({ userId, trigger: 'chat', task: 'Answer a question', agents: [], routedBy: 'rules' });
    try {
      const out = await this.runs.within(run, () => this.answer(userId, input, conv, run));
      await this.runs.close(run);
      return out;
    } catch (e) {
      await this.runs.close(run, e);
      throw e;
    }
  }

  private async answer(userId: string, input: z.infer<typeof chatSchema>, conv: any, run: OpenRun) {
    const { message } = input;
    const { agents, by } = await this.route(userId, message);
    run.agents = agents;
    run.routedBy = by;
    const [results, retrieved] = await Promise.all([Promise.all(this.tools.forAgents(agents).map((t) => this.tools.call(run, t.name, message))), this.kb.search(userId, message, { k: 6 }).catch(() => null)]);
    const warnings: string[] = [];
    if (!retrieved) warnings.push('Your records could not be searched just now, so this answer has no sources.');
    const failed = results.filter((r) => !r.ok).map((r) => r.tool.label.toLowerCase());
    if (failed.length) warnings.push(`This could not be looked up: ${failed.join('; ')}. The answer leaves it out.`);
    const found = (retrieved ?? []).map((r, i) => {
      if (detectInjection(r.text).length) warnings.push(`Source S${i + 1} (${r.title}) contains instruction-like text; it was treated as data only.`);
      return { ref: `S${i + 1}`, ...r };
    });

    let answer = '';
    let cited: string[] = [];
    let providerId = 'offline';
    const ready = await this.ai.canRun(userId, true);
    if (ready) {
      const block = await this.profile.profileBlock(userId);
      const records = found.map((x) => `[${x.ref}] (${x.sourceType}) ${x.title}\n${x.text}`).join('\n\n');
      const state = fitContext(results.filter((r) => r.ok).map((r) => ({ key: r.tool.name, value: r.data })), FIGURES);
      const figures = JSON.stringify(state.parts);
      // Source numbers belong to one answer; earlier ones would point at the wrong record.
      const history = (conv?.messages ?? []).slice(-8).map((m: any) => ({ role: m.role, content: String(m.content).replace(/\s*\[S\d+\]/g, '').slice(0, 2000) }));
      try {
        const r = await this.ai.chat(userId, { task: 'chat', containsPersonalData: true, temperature: 0.4, maxTokens: 1200, messages: [{ role: 'system', content: chatSystemPrompt(block.text, records, figures) }, ...history, { role: 'user', content: message }] });
        const checked = checkAnswer(r.text.trim(), found.map((x) => x.ref), [block.text, records, figures, message, ...history.map((h: any) => h.content)].join('\n'));
        if (checked.text) {
          answer = checked.text;
          cited = checked.cited;
          warnings.push(...checked.warnings);
          providerId = r.providerId;
        }
      } catch {
        warnings.push('The AI provider did not answer, so this is a plain summary of your data.');
      }
    }
    if (!answer) answer = this.offlineAnswer(results, found, ready ? 'Here is what your CareerOS data shows:' : `${await this.ai.whyNot(userId)} Here is what your CareerOS data shows:`);
    run.warnings = warnings;

    const now = new Date();
    const sources = found.map(({ text, ...x }) => ({ ...x, snippet: text.slice(0, 240), cited: cited.includes(x.ref) }));
    const used = { lookups: results.map((r) => r.tool.label), model: providerId === 'offline' ? null : providerId, ms: Date.now() - run.startedAt };
    const people = FOLLOW_UP.test(message) && agents.some((a) => ['application', 'contacts', 'outreach', 'communication', 'orchestrator'].includes(a)) ? await this.followUps(userId) : [];
    const messages = [{ role: 'user', content: message, at: now }, { role: 'assistant', content: answer, sources, agents, warnings, providerId, used, followUps: people, at: now }];
    let id: string;
    if (conv) {
      await this.db.conversations.updateOne({ _id: conv._id }, { $push: { messages: { $each: messages } } });
      id = String(conv._id);
    } else id = String((await this.db.conversations.create({ userId, title: message.slice(0, 80), messages }))._id);
    return { conversationId: id, answer, intents: agents, agents, routedBy: by, sources, actions: agents.map((a) => agentDef(a)!.page), warnings, providerId, used, followUps: people };
  }

  /** Who is due a message, from the dates in your records. The text itself is written only when you ask for it. */
  private async followUps(userId: string) {
    const soon = new Date(Date.now() + 86400_000);
    const [apps, contacts]: any[][] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, followUpAt: { $ne: null, $lte: soon }, status: { $in: ['applied', 'assessment', 'interview'] } }).select('title company followUpAt appliedAt').sort({ followUpAt: 1 }).limit(5).lean(),
      this.db.recruiters.find({ userId, deletedAt: null, nextFollowUpAt: { $ne: null, $lte: soon }, status: { $nin: RESTING_STATUSES } }).select('name company nextFollowUpAt email linkedinUrl').sort({ nextFollowUpAt: 1 }).limit(5).lean(),
    ]);
    return [
      ...apps.map((a) => ({ kind: 'application', id: String(a._id), title: a.title, company: a.company, dueAt: a.followUpAt, since: a.appliedAt ?? null })),
      ...contacts.map((c) => ({ kind: 'contact', id: String(c._id), title: c.name, company: c.company ?? null, dueAt: c.nextFollowUpAt, since: null, channel: c.email || !c.linkedinUrl ? 'email' : 'linkedin_message' })),
    ]
      .sort((a, b) => +a.dueAt - +b.dueAt)
      .slice(0, 5);
  }

  /** What a question shares, and with whom. Shown beside the conversation. */
  async sharing(userId: string) {
    const [model, rules, sources] = await Promise.all([this.ai.current(userId), safetyOf(this.db, userId), this.kb.enabled(userId)]);
    const on = (Object.keys(KNOWLEDGE_SOURCES) as KnowledgeSource[]).filter((k) => sources.has(k));
    return {
      model: 'none' in model ? null : model,
      reason: 'none' in model ? model.none : null,
      why: 'none' in model ? model.text : null,
      hidePrivate: rules.hidePrivate,
      localOnly: rules.localOnly,
      sources: on.map((k) => KNOWLEDGE_SOURCES[k].label),
      documents: !('none' in model) && on.includes('document'),
    };
  }

  /** Test the routing with fixed questions. The model is asked only about the ones words cannot settle. */
  async checkRouting(userId: string) {
    const rows = ROUTING_CASES.map((c) => ({ ...c, got: routeByRules(c.q).agents[0] as string }));
    const plain = rows.filter((r) => !r.hard);
    const hard = rows.filter((r) => r.hard);
    const model: Array<{ q: string; got: string | null; ok: boolean }> = [];
    if (await this.ai.canRun(userId, false)) {
      for (const c of hard) {
        try {
          const { data } = await this.ai.structured(userId, { task: 'agent_routing', containsPersonalData: false, temperature: 0, maxTokens: 100, deadlineMs: ROUTING_DEADLINE, messages: routingPrompt(c.q) }, routingSchema);
          model.push({ q: c.q, got: data.agents[0], ok: c.want.includes(data.agents[0]) });
        } catch {
          model.push({ q: c.q, got: null, ok: false });
        }
      }
    }
    return { rules: { asked: plain.length, right: plain.filter((r) => (r.want as string[]).includes(r.got)).length, misses: plain.filter((r) => !(r.want as string[]).includes(r.got)).map((r) => ({ q: r.q, got: r.got, want: r.want })) }, model: model.length ? { asked: model.length, right: model.filter((m) => m.ok).length, misses: model.filter((m) => !m.ok) } : null, hard: hard.length };
  }

  list(userId: string) {
    return this.db.conversations.find({ userId }).select('title createdAt updatedAt').sort({ updatedAt: -1 }).limit(50).lean();
  }

  async get(userId: string, id: string) {
    const c = await this.db.conversations.findOne({ _id: id, userId }).lean();
    if (!c) throw new NotFoundException('Conversation not found');
    return c;
  }

  async remove(userId: string, id: string) {
    await this.db.conversations.deleteOne({ _id: id, userId });
    return { ok: true };
  }

  /** The specialists, what each may do, and how they did in the last 30 days. */
  async agents(userId: string) {
    const [aiReady, rows] = await Promise.all([
      this.ai.canRun(userId, true),
      this.db.agentRuns.aggregate([
        { $match: { userId: oid(userId), createdAt: { $gte: new Date(Date.now() - 30 * 86400_000) } } },
        { $unwind: '$agents' },
        { $group: { _id: '$agents', runs: { $sum: 1 }, failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } }, last: { $max: '$createdAt' } } },
      ]) as Promise<any[]>,
    ]);
    const by = new Map(rows.map((r) => [r._id, r]));
    const levels = (key: string) => new Set(this.tools.all.filter((t) => t.agent === key).map((t) => t.level));
    return AGENTS.map((a) => ({
      /** The most an agent may do. `external` happens only after an approval. */
      may: levels(a.key).has('external') ? 'external' : levels(a.key).has('prepare') ? 'prepare' : 'read',
      prompts: (AGENT_PROMPTS[a.key] ?? []).map((name) => ({ name, version: PROMPTS[name].version })),
      key: a.key,
      name: a.name,
      role: a.role,
      contract: contractText(a.key),
      page: a.page,
      usesLlm: a.usesLlm,
      ai: a.usesLlm === 'no' ? 'not used' : aiReady ? 'on' : 'off',
      tools: [...(a.key === 'orchestrator' ? [{ name: 'knowledge.search', label: 'Search your records', level: 'read' }] : []), ...this.tools.all.filter((t) => t.agent === a.key).map((t) => ({ name: t.name, label: t.label, level: t.level }))],
      runs: by.get(a.key)?.runs ?? 0,
      failed: by.get(a.key)?.failed ?? 0,
      lastRunAt: by.get(a.key)?.last ?? null,
    }));
  }

  private filter(userId: string, q: z.infer<typeof runsFilter>) {
    return { userId, ...(q.agent ? { agents: q.agent } : {}), ...(q.status === 'instructions' ? { warnings: ORDERS } : q.status ? { status: q.status } : {}) };
  }

  /** The date where the person is. */
  async today(userId: string) {
    return dayIn(await this.db.timeZone(userId));
  }

  /** The log as a table: which agent did what, with which tools, model and prompt version. No questions or answers are in it. */
  async exportActivity(userId: string, q: z.infer<typeof runsFilter>) {
    const rows: any[] = await this.db.agentRuns.find(this.filter(userId, q)).sort({ createdAt: -1 }).limit(MAX_CSV).lean();
    await this.audit.log({ userId, action: 'agents.export', meta: { rows: rows.length } });
    const name = (k: string) => agentDef(k)?.name ?? k;
    const result = { ok: 'Done', partial: 'Partly done', failed: 'Failed' } as Record<string, string>;
    return csv(
      ['Time (UTC)', 'Agents', 'Task', 'Started by', 'Tools called', 'AI model', 'Prompt version', 'Duration (s)', 'Result', 'Notes'],
      rows.map((r) => [
        r.createdAt, (r.agents ?? []).map(name).join(', '), r.task, r.trigger === 'chat' ? 'A question' : 'A page', (r.steps ?? []).map((s: any) => `${s.tool}${s.ok ? '' : ' (failed)'}`).join(', '),
        [...new Set((r.models ?? []).map((m: any) => m.model))].join(', '), [...new Set((r.models ?? []).map((m: any) => m.prompt).filter(Boolean))].join(', '), Math.round((r.ms ?? 0) / 100) / 10, result[r.status] ?? r.status, [r.error, ...(r.warnings ?? [])].filter(Boolean).join(' '),
      ]),
    );
  }

  async activity(userId: string, q: z.infer<typeof runsQuery>) {
    const f = this.filter(userId, q);
    const [items, total] = await Promise.all([this.db.agentRuns.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.db.agentRuns.countDocuments(f)]);
    return paged(items, total, q.page, q.limit);
  }
}

@ApiTags('agents')
@Controller('agents')
export class AgentsController {
  constructor(private readonly svc: AgentsService) {}
  @Get()
  agents(@CurrentUser() u: AuthUser) {
    return this.svc.agents(u.id);
  }
  @Get('runs')
  runs(@CurrentUser() u: AuthUser, @Query(new ZodPipe(runsQuery)) q: z.infer<typeof runsQuery>) {
    return this.svc.activity(u.id, q);
  }
  @Get('runs/export')
  async exportRuns(@CurrentUser() u: AuthUser, @Query(new ZodPipe(runsFilter)) q: z.infer<typeof runsFilter>, @Res({ passthrough: true }) res: Response) {
    const buf = await this.svc.exportActivity(u.id, q);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="careeros-agent-log-${await this.svc.today(u.id)}.csv"` });
    return new StreamableFile(buf);
  }
  @Get('sharing')
  sharing(@CurrentUser() u: AuthUser) {
    return this.svc.sharing(u.id);
  }
  @Post('check-routing')
  check(@CurrentUser() u: AuthUser) {
    return this.svc.checkRouting(u.id);
  }
  @Post('chat')
  chat(@CurrentUser() u: AuthUser, @Body(new ZodPipe(chatSchema)) b: z.infer<typeof chatSchema>) {
    return this.svc.chat(u.id, b);
  }
  @Get('conversations')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Get('conversations/:id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Delete('conversations/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

/** What an agent has to do in a research, as it is written down in the code that runs it. */
function contractText(key: string) {
  const c = contractOf(key);
  return c ? { task: c.task, input: c.input, output: c.output, without: c.without, onFailure: c.onFailure, minutes: Math.max(1, Math.round(c.timeMs / 60_000)), tries: c.tries } : null;
}

@Module({
  imports: [AiModule, KnowledgeModule, ProfileModule, EvidenceModule, MatchingModule, CompaniesModule, RecruitersModule, InterviewsModule, SkillIntelligenceModule, GrowthModule, JournalModule, FreelanceModule, PortfolioModule, AnalyticsModule],
  providers: [AgentRuns, AgentTools, AgentsService],
  controllers: [AgentsController],
  exports: [AgentsService],
})
export class AgentsModule {}
