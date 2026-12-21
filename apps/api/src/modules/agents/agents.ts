import { Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { chatSystemPrompt, detectInjection } from '@careeros/ai';
import { chatSchema } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { AnalyticsModule, AnalyticsService } from '../analytics/analytics';
import { InterviewsModule, InterviewsService } from '../interviews/interviews';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { MatchingModule, MatchingService } from '../matching/matching';
import { ProfileModule, ProfileService } from '../profile/profile';

export type Intent = 'jobs' | 'matching' | 'resume' | 'applications' | 'interview' | 'outreach' | 'analytics' | 'profile' | 'general';

/** The specialist agents. Each is a bounded service in this API; the orchestrator routes to them. */
export const AGENTS = [
  { key: 'orchestrator', name: 'Career Researcher (Orchestrator)', role: 'Understands your request, routes it to specialists, and answers with sources.', module: 'agents', usesLlm: 'optional', intents: ['general'] },
  { key: 'profile', name: 'Profile Agent', role: 'Parses resumes, imports GitHub, tracks verification of every fact.', module: 'profile / resume / github', usesLlm: 'optional', intents: ['profile'] },
  { key: 'discovery', name: 'Job Discovery Agent', role: 'Runs permitted job sources, normalizes and de-duplicates listings.', module: 'job-sources / jobs', usesLlm: 'no', intents: ['jobs'] },
  { key: 'matching', name: 'Matching Agent', role: 'Deterministic weighted match score with explanations and skill gaps.', module: 'matching', usesLlm: 'explanations only', intents: ['matching'] },
  { key: 'resume', name: 'Resume Agent', role: 'Builds and tailors resume versions from verified items only.', module: 'resume / documents', usesLlm: 'optional', intents: ['resume'] },
  { key: 'application', name: 'Application Agent', role: 'Cover letters, application answers, tracker and follow-ups. Never submits.', module: 'documents / applications', usesLlm: 'optional', intents: ['applications'] },
  { key: 'outreach', name: 'Outreach Agent', role: 'Recruiter CRM and drafts. Nothing is sent without your approval.', module: 'recruiters / email', usesLlm: 'optional', intents: ['outreach'] },
  { key: 'interview', name: 'Interview Agent', role: 'Question bank, job-specific prep, mock answers with feedback.', module: 'interviews', usesLlm: 'optional', intents: ['interview'] },
  { key: 'analytics', name: 'Analytics Agent', role: 'Funnel, response rates, source performance, daily/weekly reports.', module: 'analytics', usesLlm: 'no', intents: ['analytics'] },
  { key: 'automation', name: 'Automation Agent', role: 'Scheduled research, match refresh, expiry checks and reminders.', module: 'automation', usesLlm: 'no', intents: [] },
] as const;

const INTENT_KEYWORDS: Record<Exclude<Intent, 'general'>, RegExp> = {
  jobs: /\b(jobs?|openings?|vacanc|listing|roles?|hiring|freelance|gig|search|find|ahmedabad|gandhinagar|remote)\b/i,
  matching: /\b(match|score|fit|suitable|gap|missing skills?|best)\b/i,
  resume: /\b(resume|cv|tailor|bullet|ats)\b/i,
  applications: /\b(appl(y|ied|ication)s?|cover letter|follow[- ]?ups?|status|tracker|pipeline)\b/i,
  interview: /\b(interviews?|mock|prepar|questions?|system design|hr round)\b/i,
  outreach: /\b(recruiters?|outreach|message|email|linkedin|connect|referral)\b/i,
  analytics: /\b(analytics|stats?|response rate|report|how many|progress|week|month)\b/i,
  profile: /\b(profile|skills?|experience|projects?|education|github|verify|verified)\b/i,
};

/** Deterministic intent routing (works with no LLM). */
export function classifyIntents(message: string): Intent[] {
  const hits = (Object.keys(INTENT_KEYWORDS) as Array<Exclude<Intent, 'general'>>).filter((k) => INTENT_KEYWORDS[k].test(message));
  return hits.length ? hits.slice(0, 3) : ['general'];
}

@Injectable()
export class AgentsService {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly kb: KnowledgeService,
    private readonly profile: ProfileService,
    private readonly matching: MatchingService,
    private readonly analytics: AnalyticsService,
    private readonly interviews: InterviewsService,
  ) {}

  /** Each specialist contributes structured, factual state from the database. */
  private async gather(userId: string, intents: Intent[]) {
    const out: Record<string, unknown> = {};
    const want = (i: Intent) => intents.includes(i) || intents.includes('general');
    if (want('jobs') || want('matching')) {
      const top = await this.matching.list(userId, { page: 1, limit: 8, minScore: 0 });
      out.topMatches = top.items.map((m: any) => ({ jobId: String(m.job._id), title: m.job.title, company: m.job.company, location: m.job.location, tier: m.job.locationTier, kind: m.job.kind, score: m.score, missing: m.result?.missingSkills?.slice(0, 4) }));
    }
    if (want('matching') || want('profile') || want('resume')) out.skillGaps = (await this.matching.skillGaps(userId)).slice(0, 10);
    if (want('profile') || want('resume')) {
      const c = await this.profile.completeness(userId);
      out.profileCompleteness = { percent: c.percent, missing: c.checks.filter((x) => !x.ok).map((x) => x.label), unverifiedItems: c.unverifiedCount };
    }
    if (want('applications') || want('analytics')) {
      const d = await this.analytics.dashboard(userId);
      out.applications = { byStatus: d.applicationsByStatus, followUpsDue: d.followUps.map((f: any) => `${f.title} @ ${f.company}`) };
    }
    if (want('analytics')) {
      const o = await this.analytics.overview(userId, 30);
      out.last30Days = { funnel: o.funnel, rates: o.rates, note: o.note };
    }
    if (want('interview')) {
      out.upcomingInterviews = (await this.interviews.list(userId, true)).slice(0, 5).map((i: any) => ({ company: i.company, title: i.title, type: i.type, at: i.scheduledAt }));
      out.weakAreas = (await this.interviews.weakAreas(userId)).slice(0, 5);
    }
    if (want('outreach')) {
      out.recruitersDue = await this.db.recruiters.find({ userId, deletedAt: null, nextFollowUpAt: { $lte: new Date() }, status: { $nin: ['do_not_contact', 'cold'] } }).select('name company nextFollowUpAt').limit(8).lean();
    }
    return out;
  }

  private suggestions(intents: Intent[]): Array<{ label: string; href: string }> {
    const map: Record<Intent, { label: string; href: string }> = {
      jobs: { label: 'Open Job Discovery', href: '/jobs' },
      matching: { label: 'Open AI Job Matches', href: '/matches' },
      resume: { label: 'Open Resume Studio', href: '/resume-studio' },
      applications: { label: 'Open Application Tracker', href: '/applications' },
      interview: { label: 'Open Interview Prep', href: '/interviews' },
      outreach: { label: 'Open Recruiter CRM', href: '/recruiters' },
      analytics: { label: 'Open Analytics', href: '/analytics' },
      profile: { label: 'Open Career Profile', href: '/profile' },
      general: { label: 'Open Dashboard', href: '/dashboard' },
    };
    return intents.map((i) => map[i]);
  }

  /** Offline answer: a transparent summary of the specialists' data, no generated claims. */
  private offlineAnswer(intents: Intent[], state: Record<string, any>, sources: any[]) {
    const lines: string[] = ['No AI provider is configured (or allowed to see profile data), so here is what your CareerOS data shows:'];
    if (state.topMatches?.length) lines.push('', '**Top matches**', ...state.topMatches.slice(0, 5).map((m: any) => `- ${m.score}/100 — ${m.title}${m.company ? ` @ ${m.company}` : ''} (${m.location ?? 'location n/a'})`));
    else if (intents.includes('jobs') || intents.includes('matching')) lines.push('', 'No scored jobs yet. Run a job search from Job Discovery.');
    if (state.skillGaps?.length) lines.push('', `**Most requested skills you have not verified:** ${state.skillGaps.slice(0, 6).map((g: any) => `${g.skill} (${g.jobs})`).join(', ')}`);
    if (state.profileCompleteness) lines.push('', `**Profile completeness:** ${state.profileCompleteness.percent}%${state.profileCompleteness.missing.length ? `; missing: ${state.profileCompleteness.missing.join(', ')}` : ''}`);
    if (state.applications) {
      const s = Object.entries(state.applications.byStatus).filter(([, n]) => (n as number) > 0);
      lines.push('', `**Applications:** ${s.length ? s.map(([k, n]) => `${k} ${n}`).join(', ') : 'none yet'}`);
      if (state.applications.followUpsDue.length) lines.push(`Follow-ups due: ${state.applications.followUpsDue.join('; ')}`);
    }
    if (state.last30Days) lines.push('', `**Last 30 days:** applied ${state.last30Days.funnel.applied}, responses ${state.last30Days.funnel.responded}, interviews ${state.last30Days.funnel.interviewed}.`);
    if (state.upcomingInterviews?.length) lines.push('', '**Upcoming interviews**', ...state.upcomingInterviews.map((i: any) => `- ${i.company ?? ''} ${i.type} — ${new Date(i.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`));
    if (state.weakAreas?.length) lines.push(`Weakest practice topics: ${state.weakAreas.map((w: any) => `${w.topic} (${w.avgScore}/10)`).join(', ')}`);
    if (state.recruitersDue?.length) lines.push('', `**Recruiters to follow up:** ${state.recruitersDue.map((r: any) => `${r.name}${r.company ? ` (${r.company})` : ''}`).join(', ')}`);
    if (sources.length) lines.push('', '**Relevant items from your knowledge base**', ...sources.slice(0, 4).map((s: any, i: number) => `- [S${i + 1}] ${s.title}: ${s.text.slice(0, 160).replace(/\s+/g, ' ')}…`));
    lines.push('', 'Configure a local Ollama model in Settings → AI to get conversational answers.');
    return lines.join('\n');
  }

  async chat(userId: string, input: z.infer<typeof chatSchema>) {
    const conv: any = input.conversationId ? await this.db.conversations.findOne({ _id: input.conversationId, userId }).lean() : null;
    if (input.conversationId && !conv) throw new NotFoundException('Conversation not found');
    const intents = classifyIntents(input.message);
    const agents = AGENTS.filter((a) => a.intents.some((i) => (intents as string[]).includes(i))).map((a) => a.key);
    const [state, retrieved] = await Promise.all([this.gather(userId, intents), this.kb.search(userId, input.message, { k: 6 })]);
    const warnings: string[] = [];
    const sources = retrieved.map((r, i) => {
      const inj = detectInjection(r.text);
      if (inj.length) warnings.push(`Source S${i + 1} (${r.title}) contains instruction-like text; it was treated as data only.`);
      return { ref: `S${i + 1}`, id: r.id, sourceType: r.sourceType, sourceId: r.sourceId, title: r.title, text: r.text, score: Math.round(r.score * 1000) / 1000 };
    });
    let answer: string;
    let providerId: string | null = null;
    if (await this.ai.canRun(userId, true)) {
      const block = await this.profile.profileBlock(userId);
      const retrievedText = sources.map((s) => `[${s.ref}] (${s.sourceType}) ${s.title}\n${s.text}`).join('\n\n');
      const history = (conv?.messages ?? []).slice(-8).map((m: any) => ({ role: m.role, content: m.content }));
      const r = await this.ai.chat(userId, {
        task: 'chat',
        containsPersonalData: true,
        temperature: 0.4,
        maxTokens: 1200,
        messages: [{ role: 'system', content: chatSystemPrompt(block.text, retrievedText, JSON.stringify(state).slice(0, 6000)) }, ...history, { role: 'user', content: input.message }],
      });
      answer = r.text.trim();
      providerId = r.providerId;
    } else {
      answer = this.offlineAnswer(intents, state as any, sources);
    }
    const now = new Date();
    const userMsg = { role: 'user', content: input.message, at: now };
    const botMsg = { role: 'assistant', content: answer, sources: sources.map(({ text, ...s }) => ({ ...s, snippet: text.slice(0, 240) })), agents, providerId: providerId ?? 'offline', at: now };
    let id: string;
    if (conv) {
      await this.db.conversations.updateOne({ _id: conv._id }, { $push: { messages: { $each: [userMsg, botMsg] } } });
      id = String(conv._id);
    } else {
      const c = await this.db.conversations.create({ userId, title: input.message.slice(0, 80), messages: [userMsg, botMsg] });
      id = String(c._id);
    }
    return { conversationId: id, answer, intents, agents, sources: botMsg.sources, actions: this.suggestions(intents), warnings, providerId: providerId ?? 'offline' };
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

  async agents(userId: string) {
    const aiReady = await this.ai.canRun(userId, true);
    const runs: any[] = await this.db.runs.find({ userId }).sort({ createdAt: -1 }).limit(1).lean();
    return AGENTS.map((a) => ({ ...a, status: a.usesLlm === 'no' ? 'ready' : aiReady ? 'ready (AI enabled)' : 'ready (offline mode: deterministic/template output)', lastAutomationRun: a.key === 'automation' ? (runs[0] ?? null) : undefined }));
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

@Module({ imports: [AiModule, KnowledgeModule, ProfileModule, MatchingModule, AnalyticsModule, InterviewsModule], providers: [AgentsService], controllers: [AgentsController] })
export class AgentsModule {}
