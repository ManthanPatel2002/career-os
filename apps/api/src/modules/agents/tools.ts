/**
 * The tools each agent may use, and the runtime that enforces it.
 *
 * Input and output are checked against a schema, every call has a time limit, lookups are tried again once, and each call is
 * written to the run. In a chat only `read` tools run. `prepare` work starts from a button. `external` work is listed so you
 * can see it, but has no code to run here: it always goes through Approvals.
 */
import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AgentKey, ToolLevel } from '@careeros/ai';
import { CLIENT_PROJECT_STATUSES, COMPANY_STAGE_LABELS, formatAmount, FREELANCE_STATUSES, FREELANCE_STATUS_LABELS, GAP_LABELS, interviewLabel, INVOICE_STATE_LABELS, JOURNAL_KIND_LABELS, PACE_LABELS, POST_KIND_LABELS, PRESENCE_TYPES, RISK_LABELS, platformLabel, type CompanyStage, type InvoiceState, type JournalKind, type PostKind, type PresenceType, type RiskLevel } from '@careeros/shared';
import { z } from 'zod';
import type { OpenRun } from '../../common/agent-run';
import { oid } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AnalyticsService } from '../analytics/analytics';
import { CompaniesService } from '../companies/companies';
import { EvidenceService } from '../evidence/evidence';
import { ClientWorkService } from '../freelance/business';
import { GrowthService } from '../growth/growth';
import { JournalService } from '../journal/journal';
import { InterviewsService } from '../interviews/interviews';
import { MatchingService } from '../matching/matching';
import { PortfolioService } from '../portfolio/portfolio';
import { ProfileService } from '../profile/profile';
import { RecruitersService } from '../recruiters/recruiters';
import { SkillIntelligenceService } from '../skills/skills';
import { CareerInsightsService } from '../analytics/career';

export interface AgentTool {
  name: string;
  agent: AgentKey;
  level: ToolLevel;
  label: string;
  output?: z.ZodTypeAny;
  timeoutMs?: number;
  /** Only `read` tools have this. The question is passed so a tool can narrow what it returns. */
  run?: (userId: string, question: string) => Promise<unknown>;
  /** Plain sentences for an answer without AI. */
  say?: (data: any) => string[];
}

const n = z.number().int().nonnegative();
const s = z.string();
const when = (tz: string, d: Date | string) => new Date(d).toLocaleString('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const plural = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const counts = (o: Record<string, number>) => Object.entries(o).filter(([, v]) => v > 0).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(', ');
const TIMEOUT = 8000;

@Injectable()
export class AgentTools {
  readonly all: AgentTool[];
  constructor(
    private readonly db: DbService,
    profile: ProfileService,
    evidence: EvidenceService,
    matching: MatchingService,
    companies: CompaniesService,
    contacts: RecruitersService,
    interviews: InterviewsService,
    skills: SkillIntelligenceService,
    analytics: AnalyticsService,
    growth: GrowthService,
    journal: JournalService,
    clientWork: ClientWorkService,
    portfolio: PortfolioService,
    career: CareerInsightsService,
  ) {
    this.all = [
      {
        name: 'briefing.today', agent: 'orchestrator', level: 'read', label: 'See what needs attention today',
        output: z.object({ date: s, total: n, items: z.array(z.object({ title: s, when: s, day: s.nullable(), detail: s.nullable() })) }),
        // Without the work journal and client work: this can go to an AI provider.
        run: async (u) => {
          const b = await career.briefing(u, { private: false });
          return { date: b.date, total: b.total, items: b.items.slice(0, 12).map((i) => ({ title: i.title, when: i.when, day: i.day ?? null, detail: i.detail ?? null })) };
        },
        say: (d) => (d.items.length ? [`**Needs attention (${d.total}):**`, ...d.items.slice(0, 6).map((i: any) => `- ${i.title}${i.detail ? ` (${i.detail})` : ''}: ${i.when === 'open' ? 'waiting' : i.when === 'soon' ? i.day : i.when === 'now' ? 'today' : i.when}`)] : ['**Needs attention:** nothing is due.']),
      },
      {
        name: 'profile.completeness', agent: 'profile', level: 'read', label: 'Check how complete the profile is',
        output: z.object({ percent: z.number(), missing: z.array(s), unconfirmedItems: n }),
        run: async (u) => {
          const c = await profile.completeness(u);
          return { percent: c.percent, missing: c.checks.filter((x) => !x.ok).map((x) => x.label), unconfirmedItems: c.unverifiedCount };
        },
        say: (d) => [`**Profile:** ${d.percent}% complete${d.missing.length ? `; missing: ${d.missing.join(', ')}` : ''}${d.unconfirmedItems ? `; ${plural(d.unconfirmedItems, 'item')} still to confirm` : ''}.`],
      },
      {
        name: 'resume.versions', agent: 'resume', level: 'read', label: 'List resume versions',
        output: z.object({ versions: z.array(z.object({ name: s, status: s, isDefault: z.boolean(), updatedAt: s })) }),
        run: async (u) => {
          const xs: any[] = await this.db.resumes.find({ userId: u, kind: 'version', deletedAt: null }).select('name status isDefault updatedAt').sort({ updatedAt: -1 }).limit(10).lean();
          return { versions: xs.map((r) => ({ name: r.name ?? 'Untitled', status: r.status ?? 'draft', isDefault: !!r.isDefault, updatedAt: new Date(r.updatedAt).toISOString().slice(0, 10) })) };
        },
        say: (d) => (d.versions.length ? ['**Resume versions**', ...d.versions.map((v: any) => `- ${v.name}: ${v.status}${v.isDefault ? ', default' : ''}, changed ${v.updatedAt}`)] : ['No resume version yet. Create one in Resume Studio.']),
      },
      {
        name: 'check.latest', agent: 'resume_check', level: 'read', label: 'Read the latest checks of your resumes',
        output: z.object({ checks: z.array(z.object({ name: s, total: z.number().nullable(), at: s, open: z.array(s) })) }),
        run: async (u) => {
          const xs: any[] = await this.db.resumeChecks.find({ userId: u }).select('name resumeId hash total at items').sort({ at: -1 }).limit(12).lean();
          const newest = [...new Map([...xs].reverse().map((c) => [String(c.resumeId ?? c.hash), c])).values()].sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 4);
          const open = (c: any) => (c.items as any[]).filter((i) => i.state === 'bad' || i.state === 'warn').sort((a, b) => Number(b.state === 'bad') - Number(a.state === 'bad')).flatMap((i) => i.findings.filter((f: any) => !f.ignored).map((f: any) => f.text)).slice(0, 5);
          return { checks: newest.map((c) => ({ name: c.name ?? 'Untitled', total: c.total ?? null, at: new Date(c.at).toISOString().slice(0, 10), open: open(c) })) };
        },
        say: (d) => (d.checks.length ? ['**Checks of your resumes** (how well a program reads the file and what to repair, not a chance of being hired)', ...d.checks.flatMap((c: any) => [`- ${c.name}: ${c.total ?? '—'} of 100 on ${c.at}`, ...c.open.map((t: string) => `  - ${t}`)])] : ['No resume was checked yet. Open Resume studio and choose Check.']),
      },
      {
        name: 'evidence.overview', agent: 'evidence', level: 'read', label: 'Check achievements and what backs your skills',
        output: z.object({ ready: n, drafts: n, needWork: z.array(z.object({ title: s, problem: s })), skillsShownInWork: n, skillsWithoutProof: z.array(s) }),
        run: async (u) => {
          const [xs, sk] = await Promise.all([evidence.list(u), evidence.skills(u)]);
          return { ready: xs.filter((a) => a.usable).length, drafts: xs.filter((a) => a.status !== 'ready').length, needWork: xs.flatMap((a) => (a.issues.find((i: any) => i.level === 'error') ? [{ title: a.title, problem: a.issues.find((i: any) => i.level === 'error')!.message }] : [])).slice(0, 5), skillsShownInWork: sk.counts.demonstrated, skillsWithoutProof: sk.skills.filter((x) => x.strength === 'self_reported').map((x) => x.name).slice(0, 12) };
        },
        say: (d) => [
          `**Achievements:** ${d.ready} ready to use, ${plural(d.drafts, 'draft')}.`,
          ...d.needWork.map((x: any) => `- ${x.title}: ${x.problem}`),
          `**Skills:** ${d.skillsShownInWork} shown in confirmed work.${d.skillsWithoutProof.length ? ` Nothing backs these yet: ${d.skillsWithoutProof.join(', ')}.` : ''}`,
        ],
      },
      {
        name: 'jobs.latest', agent: 'discovery', level: 'read', label: 'See what the last scan found',
        output: z.object({ open: n, newIn24h: n, lastScan: z.object({ at: s, created: n, failedSources: z.array(s) }).nullable(), newest: z.array(z.object({ title: s, company: s, location: s.nullable(), score: z.number().nullable() })) }),
        run: async (u) => {
          const tz = await this.db.timeZone(u);
          const open = { userId: oid(u), hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } };
          const [total, fresh, last, jobs]: any[] = await Promise.all([
            this.db.jobs.countDocuments(open),
            this.db.jobs.countDocuments({ ...open, firstSeenAt: { $gte: new Date(Date.now() - 86400_000) } }),
            this.db.searches.findOne({ userId: u }).sort({ createdAt: -1 }).lean(),
            this.db.jobs.find(open).select('title company location').sort({ firstSeenAt: -1 }).limit(6).lean(),
          ]);
          const scores: any[] = await this.db.matches.find({ userId: u, jobId: { $in: jobs.map((j: any) => j._id) } }).select('jobId score').lean();
          const by = new Map(scores.map((m) => [String(m.jobId), m.score]));
          return { open: total, newIn24h: fresh, lastScan: last ? { at: when(tz, last.createdAt), created: last.totals?.created ?? 0, failedSources: (last.perSource ?? []).filter((r: any) => r.error).map((r: any) => String(r.source)) } : null, newest: jobs.map((j: any) => ({ title: j.title, company: j.company ?? '', location: j.location ?? null, score: by.get(String(j._id)) ?? null })) };
        },
        say: (d) => [`**Jobs:** ${d.open} open, ${d.newIn24h} new in the last 24 hours.${d.lastScan ? ` Last scan ${d.lastScan.at}${d.lastScan.failedSources.length ? `; no answer from ${d.lastScan.failedSources.join(', ')}` : ''}.` : ' No scan has run yet.'}`, ...d.newest.slice(0, 5).map((j: any) => `- ${j.title}${j.company ? `, ${j.company}` : ''}${j.location ? ` (${j.location})` : ''}${j.score != null ? `: ${j.score}/100` : ''}`)],
      },
      {
        name: 'research.saved', agent: 'planner', level: 'read', label: 'Read your saved researches',
        output: z.object({ saved: n, researches: z.array(z.object({ name: s, asks: s, daily: z.boolean(), last: s.nullable() })) }),
        run: async (u) => {
          const [tz, rows]: [string, any[]] = await Promise.all([this.db.timeZone(u), this.db.savedSearches.find({ userId: u, research: { $ne: null } }).select('name research.sentence research.scheduled research.lastRunAt').sort({ createdAt: 1 }).limit(20).lean() as Promise<any[]>]);
          return { saved: rows.length, researches: rows.map((r) => ({ name: r.name, asks: r.research.sentence || 'your profile', daily: !!r.research.scheduled, last: r.research.lastRunAt ? when(tz, r.research.lastRunAt) : null })) };
        },
        say: (d) => [d.saved ? `**Saved researches:** ${d.saved}.` : 'You have no saved research. Run one under AI Job Researcher and save it.', ...d.researches.slice(0, 6).map((r: any) => `- ${r.name}: ${r.asks}${r.daily ? ', every day' : ''}${r.last ? `. Last run ${r.last}` : ''}`)],
      },
      {
        name: 'research.latest', agent: 'report', level: 'read', label: 'Read the report of your last research',
        output: z.object({ there: z.boolean(), asks: s, at: s, status: s, lines: z.array(s), limits: z.array(s) }),
        run: async (u) => {
          const [tz, r]: [string, any] = await Promise.all([this.db.timeZone(u), this.db.researchRuns.findOne({ userId: u }).sort({ startedAt: -1 }).select('sentence startedAt status report').lean()]);
          return r ? { there: true, asks: r.sentence || 'your profile', at: when(tz, r.startedAt), status: r.status, lines: r.report?.lines ?? [], limits: r.report?.limits ?? [] } : { there: false, asks: '', at: '', status: '', lines: [], limits: [] };
        },
        say: (d) => (d.there ? [`**Last research:** ${d.asks}, ${d.at} (${d.status}).`, ...d.lines.map((l: string) => `- ${l}`), ...d.limits.slice(0, 3).map((l: string) => `- Not covered: ${l}`)] : ['You have not run a research yet. Start one under AI Job Researcher.']),
      },
      {
        name: 'web.state', agent: 'web_research', level: 'read', label: 'See whether web search is set up',
        output: z.object({ on: z.boolean(), last: s.nullable(), error: s.nullable() }),
        run: async (u) => {
          const [tz, x]: [string, any] = await Promise.all([this.db.timeZone(u), this.db.sources.findOne({ userId: u, key: 'brave_search' }).select('enabled lastStatus lastFetchAt lastError').lean()]);
          return { on: !!x?.enabled, last: x?.lastStatus === 'ok' && x.lastFetchAt ? when(tz, x.lastFetchAt) : null, error: x?.lastStatus === 'ok' ? null : x?.lastError ?? null };
        },
        say: (d) => [d.on ? `**Web search** is switched on.${d.last ? ` It last answered ${d.last}.` : ' It has not answered yet.'}${d.error ? ` Last problem: ${d.error}` : ''}` : 'Web search is off. It needs your own key for Brave Search under Job Sources. A model never searches the internet.'],
      },
      {
        name: 'posts.feed', agent: 'hiring_posts', level: 'read', label: 'See which hiring posts wait for you',
        output: z.object({ waiting: n, listed: n, posts: z.array(z.object({ platform: s, title: s, kind: s, why: s.nullable() })) }),
        run: async (u) => {
          const [waiting, listed, rows]: any[] = await Promise.all([
            this.db.records.countDocuments({ userId: u, state: 'check' }),
            this.db.records.countDocuments({ userId: u, state: 'listed', channel: { $ne: null }, reading: { $ne: null } }),
            this.db.records.find({ userId: u, state: 'check' }).select('platform reading.kind reading.openings.title reason').sort({ capturedAt: -1 }).limit(8).lean(),
          ]);
          return { waiting, listed, posts: rows.map((r: any) => ({ platform: platformLabel(r.platform) ?? 'Pasted text', title: r.reading?.openings?.[0]?.title?.value ?? 'No role found', kind: POST_KIND_LABELS[(r.reading?.kind ?? 'unclear') as PostKind], why: r.reason ?? null })) };
        },
        say: (d) => [`**Hiring posts:** ${d.waiting ? `${plural(d.waiting, 'post')} to check` : 'nothing waits for you'}, ${d.listed} led to an opening.`, ...d.posts.slice(0, 5).map((p: any) => `- ${p.title} (${p.platform}): ${p.kind.toLowerCase()}`)],
      },
      {
        name: 'risk.levels', agent: 'risk_check', level: 'read', label: 'Read what is worth checking before you answer',
        output: z.object({ checked: n, suspicious: n, high: n, openings: z.array(z.object({ title: s, company: s, level: s, reasons: z.array(s) })) }),
        run: async (u) => {
          const open = { userId: oid(u), hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } };
          const [checked, suspicious, high, rows]: any[] = await Promise.all([this.db.jobs.countDocuments({ ...open, riskLevel: { $ne: null } }), this.db.jobs.countDocuments({ ...open, riskLevel: 'suspicious' }), this.db.jobs.countDocuments({ ...open, riskLevel: 'high' }), this.db.jobs.find({ ...open, riskLevel: { $in: ['suspicious', 'high'] } }).select('title company riskLevel trust').sort({ firstSeenAt: -1 }).limit(8).lean()]);
          return { checked, suspicious, high, openings: rows.map((j: any) => ({ title: j.title, company: j.company ?? '', level: RISK_LABELS[j.riskLevel as RiskLevel], reasons: (j.trust?.reasons ?? []).slice(0, 3).map((r: any) => r.why) })) };
        },
        say: (d) => [d.openings.length ? `**Check before you answer:** ${d.high} high risk, ${d.suspicious} suspicious, of ${d.checked} open.` : `None of the ${d.checked} open jobs has a sign that usually deserves a second look. That does not prove they are genuine.`, ...d.openings.slice(0, 6).map((j: any) => `- ${j.title}${j.company ? `, ${j.company}` : ''} (${j.level.toLowerCase()}): ${j.reasons.join('; ')}`)],
      },
      {
        name: 'lifecycle.state', agent: 'lifecycle', level: 'read', label: 'See joins, reposts and what closed',
        output: z.object({ maybeSame: n, joined: n, reposted: n, closed7: n }),
        run: async (u) => {
          const mine = { userId: oid(u), mergedInto: null };
          const [maybeSame, joined, reposted, closed7] = await Promise.all([this.db.jobs.countDocuments({ ...mine, hidden: { $ne: true }, 'maybeSame.0': { $exists: true } }), this.db.jobMerges.countDocuments({ userId: u, undoneAt: null }), this.db.jobs.countDocuments({ ...mine, repostedAt: { $ne: null } }), this.db.jobs.countDocuments({ ...mine, status: { $in: ['closed', 'expired'] }, updatedAt: { $gte: new Date(Date.now() - 7 * 86400_000) } })]);
          return { maybeSame, joined, reposted, closed7 };
        },
        say: (d) => [`**Openings:** ${plural(d.maybeSame, 'opening')} may be the same as another one, for you to decide. ${d.joined} joined, ${d.reposted} posted again, ${d.closed7} closed or expired in the last 7 days.`],
      },
      {
        name: 'jobs.wording', agent: 'job_intelligence', level: 'read', label: 'Find listings with wording worth checking',
        output: z.object({ checked: n, flagged: z.array(z.object({ title: s, company: s, kinds: z.array(s) })), withPay: n }),
        run: async (u) => {
          const open = { userId: oid(u), hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } };
          const [checked, flagged, withPay]: any[] = await Promise.all([this.db.jobs.countDocuments(open), this.db.jobs.find({ ...open, 'wordingWarnings.0': { $exists: true } }).select('title company wordingWarnings').limit(8).lean(), this.db.jobs.countDocuments({ ...open, salaryText: { $nin: [null, ''] } })]);
          return { checked, flagged: flagged.map((j: any) => ({ title: j.title, company: j.company ?? '', kinds: j.wordingWarnings })), withPay };
        },
        say: (d) => [d.flagged.length ? `**Check the wording** of ${plural(d.flagged.length, 'listing')}:` : `None of the ${d.checked} open listings has wording that usually deserves a second look. That does not prove they are genuine.`, ...d.flagged.map((j: any) => `- ${j.title}${j.company ? `, ${j.company}` : ''}`), `${d.withPay} of ${d.checked} state pay. Open a job to see what else its listing leaves out.`],
      },
      {
        name: 'matching.top', agent: 'matching', level: 'read', label: 'Read your best matches',
        output: z.object({ matches: z.array(z.object({ title: s, company: s, location: s.nullable(), score: z.number(), missing: z.array(s) })) }),
        run: async (u) => {
          const top = await matching.list(u, { page: 1, limit: 8, minScore: 0 });
          return { matches: top.items.map((m: any) => ({ title: m.job.title, company: m.job.company ?? '', location: m.job.location ?? null, score: m.score, missing: (m.result?.missingSkills ?? []).slice(0, 4) })) };
        },
        say: (d) => (d.matches.length ? ['**Best matches**', ...d.matches.slice(0, 5).map((m: any) => `- ${m.score}/100: ${m.title}${m.company ? `, ${m.company}` : ''}${m.location ? ` (${m.location})` : ''}`)] : ['No scored jobs yet. Run a search in Job Research.']),
      },
      {
        name: 'companies.pipeline', agent: 'company', level: 'read', label: 'Read your target companies',
        output: z.object({ total: n, companies: z.array(z.object({ name: s, stage: s, openRoles: n, fittingRoles: n, contacts: n, researchNotes: n, findingsToReview: n })) }),
        run: async (u, q) => {
          const xs = await companies.list(u);
          const ql = q.toLowerCase();
          const named = xs.filter((c: any) => c.name.length > 2 && ql.includes(c.name.toLowerCase()));
          const pick = named.length ? named : xs.filter((c: any) => c.stage !== 'not_interested').sort((a: any, b: any) => b.fittingRoles - a.fittingRoles || b.openRoles - a.openRoles);
          return { total: xs.length, companies: pick.slice(0, 10).map((c: any) => ({ name: c.name, stage: COMPANY_STAGE_LABELS[c.stage as CompanyStage], openRoles: c.openRoles, fittingRoles: c.fittingRoles, contacts: c.contacts, researchNotes: c.researchCount, findingsToReview: c.newFindings })) };
        },
        say: (d) => (d.total ? ['**Target companies**', ...d.companies.map((c: any) => `- ${c.name} (${c.stage}): ${plural(c.openRoles, 'open role')}, ${c.fittingRoles} that fit, ${plural(c.contacts, 'contact')}, ${plural(c.researchNotes, 'research note')}${c.findingsToReview ? `, ${plural(c.findingsToReview, 'finding')} to review` : ''}`)] : ['No target companies yet. Add one in Target Companies.']),
      },
      {
        name: 'portfolio.status', agent: 'portfolio', level: 'read', label: 'Read portfolio entries and repositories',
        output: z.object({ entries: z.record(s, n), repositories: n, included: n, withoutDescription: z.array(s), health: n.nullable(), projects: n, improve: z.array(z.object({ what: s, projects: n })), texts: z.record(s, n) }),
        run: async (u) => {
          const [items, repos, texts, h]: [any[], any[], any[], Awaited<ReturnType<PortfolioService['health']>>] = await Promise.all([this.db.portfolio.find({ userId: u, status: { $ne: 'archived' } }).select('status').lean(), this.db.repos.find({ userId: u }).select('name fullName included description').lean(), this.db.presence.find({ userId: u }).select('type status').lean(), portfolio.health(u)]);
          const entries: Record<string, number> = {};
          for (const i of items) entries[i.status] = (entries[i.status] ?? 0) + 1;
          return { entries, repositories: repos.length, included: repos.filter((r) => r.included).length, withoutDescription: repos.filter((r) => r.included && !r.description).map((r) => r.fullName ?? r.name).slice(0, 6), health: h.score, projects: h.projects.length, improve: h.todo.slice(0, 4).map((t) => ({ what: t.todo, projects: t.projects.length })), texts: Object.fromEntries(texts.map((t) => [PRESENCE_TYPES[t.type as PresenceType].label, texts.filter((x) => x.type === t.type).length])) };
        },
        say: (d) => [`**Portfolio:** ${counts(d.entries) || 'no entries yet'}. **GitHub:** ${d.included} of ${plural(d.repositories, 'repository', 'repositories')} included.${d.withoutDescription.length ? ` Without a description: ${d.withoutDescription.join(', ')}.` : ''}`, ...(d.health == null ? [] : [`**Presentation:** ${d.health} of 100 over ${plural(d.projects, 'project')}. This is about how projects are shown, not about your ability.`, ...d.improve.map((i: any) => `- ${i.what} (${plural(i.projects, 'project')})`)]), ...(Object.keys(d.texts).length ? [`**Texts about you:** ${counts(d.texts)}. CareerOS never posts them.`] : [])],
      },
      {
        name: 'applications.status', agent: 'application', level: 'read', label: 'Read application statuses',
        output: z.object({ byStatus: z.record(s, n), followUpsDue: z.array(s), waiting: z.array(z.object({ title: s, company: s, days: n })) }),
        run: async (u) => {
          const [d, open]: [any, any[]] = await Promise.all([analytics.dashboard(u), this.db.applications.find({ userId: u, deletedAt: null, status: 'applied', appliedAt: { $ne: null } }).select('title company appliedAt').sort({ appliedAt: 1 }).limit(8).lean()]);
          return { byStatus: Object.fromEntries(Object.entries(d.applicationsByStatus as Record<string, number>).filter(([, v]) => v > 0)), followUpsDue: d.followUps.map((f: any) => `${f.title}, ${f.company}`), waiting: open.map((a) => ({ title: a.title, company: a.company, days: Math.floor((Date.now() - +a.appliedAt) / 86400_000) })) };
        },
        say: (d) => [`**Applications:** ${counts(d.byStatus) || 'none yet'}.`, ...(d.followUpsDue.length ? [`Follow-ups due: ${d.followUpsDue.join('; ')}.`] : []), ...d.waiting.slice(0, 5).map((w: any) => `- ${w.title}, ${w.company}: no answer for ${plural(w.days, 'day')}`)],
      },
      {
        name: 'contacts.due', agent: 'contacts', level: 'read', label: 'See who is due a follow-up',
        output: z.object({ total: n, due: z.array(z.object({ name: s, company: s.nullable() })) }),
        run: async (u) => {
          const [total, due]: any[] = await Promise.all([this.db.recruiters.countDocuments({ userId: u, deletedAt: null }), contacts.followUpsDue(u)]);
          return { total, due: due.slice(0, 8).map((r: any) => ({ name: r.name, company: r.company ?? null })) };
        },
        say: (d) => [`**Contacts:** ${d.total} saved.${d.due.length ? ` Follow up with ${d.due.map((r: any) => `${r.name}${r.company ? ` (${r.company})` : ''}`).join(', ')}.` : ' Nobody is due a follow-up.'}`],
      },
      {
        name: 'messages.drafts', agent: 'outreach', level: 'read', label: 'See your message drafts',
        output: z.object({ drafts: n, sentLast7Days: n }),
        run: async (u) => ({ drafts: await this.db.outreach.countDocuments({ userId: u, status: { $in: ['draft', 'approved'] } }), sentLast7Days: await this.db.outreach.countDocuments({ userId: u, sentAt: { $gte: new Date(Date.now() - 7 * 86400_000) } }) }),
        say: (d) => [`**Messages:** ${plural(d.drafts, 'draft')} waiting, ${d.sentLast7Days} sent in the last 7 days. Write one in the Message Generator.`],
      },
      {
        name: 'email.status', agent: 'communication', level: 'read', label: 'Check the mailbox connection and sent email',
        output: z.object({ connected: z.boolean(), sent: z.array(z.object({ subject: s, at: s })), waitingForApproval: n }),
        run: async (u) => {
          const tz = await this.db.timeZone(u);
          const [acc, sent, waiting]: any[] = await Promise.all([this.db.emailAccounts.findOne({ userId: u, provider: 'gmail' }).select('status').lean(), this.db.emails.find({ userId: u, status: 'sent' }).select('subject sentAt').sort({ sentAt: -1 }).limit(5).lean(), this.db.approvals.countDocuments({ userId: u, action: 'email.send', status: 'pending', expiresAt: { $gt: new Date() } })]);
          return { connected: acc?.status === 'connected', sent: sent.map((m: any) => ({ subject: m.subject ?? '', at: m.sentAt ? when(tz, m.sentAt) : '' })), waitingForApproval: waiting };
        },
        say: (d) => [`**Email:** Gmail is ${d.connected ? 'connected' : 'not connected. Drafts can still be copied'}.${d.waitingForApproval ? ` ${plural(d.waitingForApproval, 'message')} waiting for your approval.` : ''}`, ...d.sent.map((m: any) => `- ${m.subject} (${m.at})`)],
      },
      {
        name: 'interviews.overview', agent: 'interview', level: 'read', label: 'Read interviews and practice results',
        output: z.object({ upcoming: z.array(z.object({ company: s, title: s, type: s, at: s })), weakTopics: z.array(z.object({ topic: s, average: z.number() })) }),
        run: async (u) => {
          const tz = await this.db.timeZone(u);
          const [up, weak]: any[] = await Promise.all([interviews.list(u, true), interviews.weakAreas(u)]);
          return { upcoming: up.slice(0, 5).map((i: any) => ({ company: i.company ?? '', title: i.title ?? '', type: i.type, at: i.scheduledAt ? when(tz, i.scheduledAt) : 'no date' })), weakTopics: weak.slice(0, 5).map((w: any) => ({ topic: w.topic, average: w.avgScore })) };
        },
        say: (d) => [...(d.upcoming.length ? ['**Upcoming interviews**', ...d.upcoming.map((i: any) => `- ${[i.company, i.title].filter(Boolean).join(', ')} (${interviewLabel(i.type)}), ${i.at}`)] : ['No upcoming interviews saved.']), ...(d.weakTopics.length ? [`Practise most: ${d.weakTopics.map((w: any) => `${w.topic} (${w.average}/10)`).join(', ')}.`] : ['No practice answers yet. Start a set in Interview Prep.'])],
      },
      {
        name: 'skills.role_gap', agent: 'growth', level: 'read', label: 'Compare your skills with a target role',
        output: z.object({ role: s.nullable(), posts: n, employers: n, gaps: z.array(z.object({ skill: s, employers: n, state: s })), learnNext: z.array(s) }),
        run: async (u, q) => {
          const roles = await skills.roles(u);
          const ql = q.toLowerCase();
          const role = roles.find((r) => ql.includes(r.role.toLowerCase())) ?? roles.find((r) => r.employers >= 10) ?? [...roles].sort((a, b) => b.employers - a.employers)[0];
          if (!role) return { role: null, posts: 0, employers: 0, gaps: [], learnNext: [] };
          const g = await skills.gap(u, role.role);
          return { role: role.role, posts: role.posts, employers: role.employers, gaps: g.rows.filter((x) => x.state !== 'backed').slice(0, 10).map((x) => ({ skill: x.skill, employers: x.employers, state: GAP_LABELS[x.state] })), learnNext: g.next.learn.slice(0, 5).map((x) => x.skill) };
        },
        say: (d) => (d.role && d.employers ? [`**${d.role}**, from ${plural(d.posts, 'saved post')} by ${plural(d.employers, 'employer')}:`, ...d.gaps.slice(0, 6).map((g: any) => `- ${g.skill}: named by ${g.employers}. ${g.state}.`), ...(d.learnNext.length ? [`Worth learning next: ${d.learnNext.join(', ')}.`] : [])] : ['No saved posts for your target roles yet, so there is nothing to compare with.']),
      },
      {
        name: 'growth.goals', agent: 'growth', level: 'read', label: 'Read goals, learning and certificates',
        output: z.object({ goals: z.array(z.object({ title: s, progress: z.number().nullable(), pace: s, daysLeft: z.number().int(), open: z.array(s) })), learning: z.array(z.object({ title: s, progress: z.number().nullable(), minutesLast7Days: n })), revisionsDue: n, certificates: z.array(z.object({ title: s, state: s, daysLeft: z.number().int().nullable() })) }),
        run: async (u) => {
          const [goals, learning, certs] = await Promise.all([growth.goals(u), growth.learning(u), growth.certificates(u)]);
          return {
            goals: goals.filter((g) => g.status === 'active').slice(0, 6).map((g) => ({ title: g.title, progress: g.progress.pct, pace: PACE_LABELS[g.pace.state as keyof typeof PACE_LABELS], daysLeft: g.pace.daysLeft, open: g.criteria.filter((c: any) => c.progress < 100).slice(0, 4).map((c: any) => c.text) })),
            learning: learning.items.filter((l) => l.status === 'in_progress').slice(0, 5).map((l) => ({ title: l.title, progress: l.progress, minutesLast7Days: l.pace.minutes7d })),
            revisionsDue: learning.items.filter((l) => l.revisionDue).length,
            certificates: certs.filter((c) => c.state === 'expiring' || c.state === 'expired').slice(0, 5).map((c) => ({ title: c.title, state: c.state, daysLeft: c.daysLeft })),
          };
        },
        say: (d) => [
          ...(d.goals.length ? ['**Goals**', ...d.goals.map((g: any) => `- ${g.title}: ${g.progress === null ? 'no criteria yet' : `${g.progress}%`}, ${g.daysLeft < 0 ? `${-g.daysLeft} days past its date` : `${plural(g.daysLeft, 'day')} left`}. ${g.pace}.`)] : ['No active goals. Start one from the development plan on the Goals page.']),
          ...(d.learning.length ? ['**Learning**', ...d.learning.map((l: any) => `- ${l.title}: ${l.progress === null ? 'in progress' : `${l.progress}%`}, ${l.minutesLast7Days} minutes in the last 7 days`)] : []),
          ...(d.revisionsDue ? [`${plural(d.revisionsDue, 'finished item')} to revise.`] : []),
          ...d.certificates.map((c: any) => `- ${c.title}: ${c.state === 'expired' ? 'expired' : `expires in ${plural(c.daysLeft, 'day')}`}`),
        ],
      },
      {
        name: 'journal.recent', agent: 'journal', level: 'read', label: 'Read the last 30 days of the work journal',
        output: z.object({ shared: z.boolean(), from: s, to: s, entries: n, byKind: z.record(s, n), openActions: n, recent: z.array(z.object({ date: s, kind: s, text: s })), actions: z.array(z.object({ text: s, meeting: s, dueAt: s.nullable() })) }),
        run: (u) => journal.forAgent(u),
        say: (d) => [
          d.entries ? `**Work journal, last 30 days:** ${plural(d.entries, 'entry', 'entries')} (${Object.entries(d.byKind as Record<JournalKind, number>).map(([k, v]) => `${JOURNAL_KIND_LABELS[k as JournalKind].toLowerCase()} ${v}`).join(', ')}).` : 'Your work journal has no entries in the last 30 days.',
          ...d.recent.map((e: any) => `- ${e.date}, ${e.kind.toLowerCase()}: ${e.text}`),
          ...(d.openActions ? [`**Open actions from meetings:** ${d.openActions}`, ...d.actions.map((a: any) => `- ${a.text} (${a.meeting}${a.dueAt ? `, due ${a.dueAt}` : ''})`)] : []),
          ...(d.shared ? [] : ['The journal is private, so only counts are shown here. To let the assistant read entries, turn it on under “What it can look up”.']),
        ],
      },
      {
        name: 'freelance.pipeline', agent: 'freelance', level: 'read', label: 'Read the freelance pipeline and client projects',
        output: z.object({
          byStatus: z.record(s, n),
          deadlines: z.array(z.object({ title: s, deadline: s })),
          projects: z.array(z.object({ title: s, client: s.nullable(), status: s, deadline: s.nullable(), milestones: s, risks: z.array(s) })),
          money: z.array(z.object({ currency: s, received: s, open: s, overdue: s, projects: n })),
          openInvoices: z.array(z.object({ number: s, project: s.nullable(), state: s, due: s, dueDate: s.nullable() })),
        }),
        run: async (u) => {
          const tz = await this.db.timeZone(u);
          const [xs, b]: [any[], Awaited<ReturnType<ClientWorkService['overview']>>] = await Promise.all([this.db.freelance.find({ userId: u }).select('title status deadline').sort({ deadline: 1 }).limit(500).lean(), clientWork.overview(u)]);
          const byStatus: Record<string, number> = {};
          for (const k of FREELANCE_STATUSES) {
            const c = xs.filter((x) => x.status === k).length;
            if (c) byStatus[FREELANCE_STATUS_LABELS[k].toLowerCase()] = c;
          }
          return {
            byStatus,
            deadlines: xs.filter((x) => x.deadline && +x.deadline > Date.now() && +x.deadline < Date.now() + 14 * 86400_000).slice(0, 5).map((x) => ({ title: x.title, deadline: when(tz, x.deadline) })),
            projects: b.projects.filter((p) => ['planned', 'active', 'on_hold'].includes(p.status)).slice(0, 6).map((p) => ({ title: p.title, client: p.clientName ?? null, status: CLIENT_PROJECT_STATUSES[p.status], deadline: p.deadline ?? null, milestones: `${p.progress.done} of ${p.progress.of}`, risks: p.risks.slice(0, 3).map((r) => r.label) })),
            money: b.totals.map((t) => ({ currency: t.currency, received: formatAmount(t.received, t.currency), open: formatAmount(t.outstanding, t.currency), overdue: formatAmount(t.overdue, t.currency), projects: t.projects })),
            openInvoices: b.invoices.filter((i: any) => ['sent', 'part_paid', 'overdue'].includes(i.totals.state)).slice(0, 8).map((i: any) => ({ number: i.number, project: i.projectTitle, state: INVOICE_STATE_LABELS[i.totals.state as InvoiceState], due: formatAmount(i.totals.due, i.currency), dueDate: i.dueDate ?? null })),
          };
        },
        say: (d) => [
          `**Freelance leads:** ${counts(d.byStatus) || 'none yet'}.`,
          ...d.deadlines.map((x: any) => `- ${x.title}: due ${x.deadline}`),
          ...(d.projects.length ? ['**Client projects**', ...d.projects.map((p: any) => `- ${p.title}${p.client ? ` for ${p.client}` : ''}: ${p.status.toLowerCase()}, ${p.milestones} milestones done${p.deadline ? `, due ${p.deadline}` : ''}${p.risks.length ? `. Look at: ${p.risks.join('; ')}` : ''}`)] : []),
          ...d.money.map((m: any) => `**${m.currency}:** ${m.received} received, ${m.open} open, ${m.overdue} overdue.`),
          ...d.openInvoices.map((i: any) => `- Invoice ${i.number}${i.project ? ` (${i.project})` : ''}: ${i.due} open, ${i.state.toLowerCase()}${i.dueDate ? `, due ${i.dueDate}` : ''}`),
        ],
      },
      {
        name: 'analytics.last30', agent: 'analytics', level: 'read', label: 'Count the last 30 days',
        output: z.object({ applied: n, answered: n, interviews: n, offers: n, waiting: n, responseRate: s.nullable(), note: s.nullable() }),
        run: async (u) => {
          const o: any = await analytics.overview(u, 30);
          const r = o.rates.responseRate;
          return { applied: o.funnel.applied, answered: o.funnel.responded, interviews: o.funnel.interviewed, offers: o.funnel.offers, waiting: o.funnel.waiting, responseRate: r.pct == null ? null : `${Math.round(r.pct)}% (range ${Math.round(r.low)}–${Math.round(r.high)}%)`, note: o.note };
        },
        say: (d) => [`**Last 30 days:** ${plural(d.applied, 'application')}, ${d.answered} answered, ${plural(d.interviews, 'interview')}, ${plural(d.offers, 'offer')}, ${d.waiting} still waiting.${d.responseRate ? ` Response rate ${d.responseRate}.` : ''}`, ...(d.note ? [d.note] : [])],
      },
      {
        name: 'mcp.servers', agent: 'mcp', level: 'read', label: 'List connected MCP servers',
        output: z.object({ servers: z.array(z.object({ name: s, status: s, toolsOn: n, tools: n })) }),
        run: async (u) => {
          const [servers, tools]: any[][] = await Promise.all([this.db.mcpServers.find({ userId: u }).select('name status').lean(), this.db.mcpTools.find({ userId: u }).select('serverId enabled').lean()]);
          return { servers: servers.map((x) => ({ name: x.name, status: x.status ?? 'unknown', toolsOn: tools.filter((t) => String(t.serverId) === String(x._id) && t.enabled).length, tools: tools.filter((t) => String(t.serverId) === String(x._id)).length })) };
        },
        say: (d) => (d.servers.length ? ['**MCP servers**', ...d.servers.map((x: any) => `- ${x.name}: ${x.status}, ${x.toolsOn} of ${plural(x.tools, 'tool')} on`)] : ['No MCP servers added yet.']),
      },
      {
        name: 'automation.schedule', agent: 'automation', level: 'read', label: 'Read schedules and last runs',
        output: z.object({ rules: z.array(z.object({ name: s, on: z.boolean(), last: s.nullable(), lastStatus: s.nullable() })) }),
        run: async (u) => {
          const tz = await this.db.timeZone(u);
          const [rules, runs]: any[][] = await Promise.all([this.db.rules.find({ userId: u }).select('name enabled').lean(), this.db.runs.find({ userId: u }).select('ruleId status createdAt').sort({ createdAt: -1 }).limit(200).lean()]);
          return { rules: rules.map((r) => { const last = runs.find((x) => String(x.ruleId) === String(r._id)); return { name: r.name, on: !!r.enabled, last: last ? when(tz, last.createdAt) : null, lastStatus: last?.status ?? null }; }) };
        },
        say: (d) => (d.rules.length ? ['**Automation**', ...d.rules.map((r: any) => `- ${r.name}: ${r.on ? 'on' : 'off'}${r.last ? `, last ran ${r.last} (${r.lastStatus})` : ', has not run yet'}`)] : ['No automations are set up.']),
      },
      // Work that starts from a button on the page. Listed so each agent's reach is visible; recorded by @AgentTask.
      { name: 'check.run', agent: 'resume_check', level: 'prepare', label: 'Make the files, read them back, compare them' },
      { name: 'resume.tailor', agent: 'resume', level: 'prepare', label: 'Tailor a resume draft for a job' },
      { name: 'evidence.assist', agent: 'evidence', level: 'prepare', label: 'Sort a note into an achievement draft' },
      { name: 'research.order', agent: 'orchestrator', level: 'prepare', label: 'Put the results of a research in order' },
      { name: 'research.profile', agent: 'planner', level: 'prepare', label: 'Read your target roles and skills for a research' },
      { name: 'research.plan', agent: 'planner', level: 'prepare', label: 'Turn your sentence into a search plan' },
      { name: 'research.words', agent: 'planner', level: 'prepare', label: 'Choose the search words' },
      { name: 'research.sources', agent: 'discovery', level: 'prepare', label: 'Ask your job sources' },
      { name: 'research.posts', agent: 'hiring_posts', level: 'prepare', label: 'Ask places with hiring posts' },
      { name: 'research.web', agent: 'web_research', level: 'prepare', label: 'Search the web with your own key' },
      { name: 'research.read', agent: 'job_intelligence', level: 'prepare', label: 'Read details the rules left open, with quotes' },
      { name: 'research.match', agent: 'matching', level: 'prepare', label: 'Compare results with your record' },
      { name: 'research.explain', agent: 'matching', level: 'prepare', label: 'Say in a sentence why the best ones fit' },
      { name: 'research.duplicates', agent: 'lifecycle', level: 'prepare', label: 'Find openings that are the same' },
      { name: 'research.risk', agent: 'risk_check', level: 'prepare', label: 'Count results with warning signs' },
      { name: 'research.report', agent: 'report', level: 'prepare', label: 'Write the report from counted numbers' },
      { name: 'research.words_of_report', agent: 'report', level: 'prepare', label: 'Word a short text about the report' },
      { name: 'research.sort', agent: 'hiring_posts', level: 'prepare', label: 'Give a hint for unclear posts' },
      { name: 'posts.classify', agent: 'hiring_posts', level: 'prepare', label: 'Decide what a post is' },
      { name: 'posts.extract', agent: 'hiring_posts', level: 'prepare', label: 'Read the details of a post' },
      { name: 'risk.assess', agent: 'risk_check', level: 'prepare', label: 'Check an opening for warning signs' },
      { name: 'lifecycle.join', agent: 'lifecycle', level: 'prepare', label: 'Join openings that are the same' },
      { name: 'lifecycle.round', agent: 'lifecycle', level: 'prepare', label: 'Evening round: duplicates, reposts, expired openings' },
      { name: 'jobs.refine', agent: 'job_intelligence', level: 'prepare', label: 'Read requirements out of a job description' },
      { name: 'matching.explain', agent: 'matching', level: 'prepare', label: 'Explain a match in words' },
      { name: 'companies.research', agent: 'company', level: 'prepare', label: 'Gather public facts for you to accept' },
      { name: 'companies.brief', agent: 'company', level: 'prepare', label: 'Summarise the research you kept' },
      { name: 'portfolio.draft', agent: 'portfolio', level: 'prepare', label: 'Draft a portfolio entry' },
      { name: 'presence.draft', agent: 'portfolio', level: 'prepare', label: 'Draft a text about you from confirmed records' },
      { name: 'documents.draft', agent: 'application', level: 'prepare', label: 'Draft a cover letter or answers' },
      { name: 'messages.compose', agent: 'outreach', level: 'prepare', label: 'Draft a message in several versions' },
      { name: 'interviews.prepare', agent: 'interview', level: 'prepare', label: 'Prepare questions and review answers' },
      { name: 'growth.roadmap', agent: 'growth', level: 'prepare', label: 'Spread the development plan over weeks' },
      { name: 'journal.review', agent: 'journal', level: 'prepare', label: 'Draft a review from recorded work' },
      { name: 'freelance.proposal', agent: 'freelance', level: 'prepare', label: 'Draft a proposal' },
      { name: 'freelance.scope', agent: 'freelance', level: 'prepare', label: 'Suggest a scope from a client’s brief' },
      { name: 'email.send', agent: 'communication', level: 'external', label: 'Send an email' },
      { name: 'portfolio.publish', agent: 'portfolio', level: 'external', label: 'Open a pull request on GitHub' },
      { name: 'mcp.external_tool', agent: 'mcp', level: 'external', label: 'Use an MCP tool that changes something' },
    ];
  }

  /** Run one lookup for an agent that is part of this run. A failure is recorded and returned, never thrown. */
  async call(run: OpenRun, name: string, question: string): Promise<{ tool: AgentTool; ok: boolean; data?: unknown }> {
    const tool = this.all.find((t) => t.name === name);
    if (!tool) throw new ForbiddenException(`Unknown tool ${name}`);
    if (!run.agents.includes(tool.agent) && !run.agents.includes('orchestrator')) throw new ForbiddenException(`${name} does not belong to an agent in this run`);
    if (tool.level !== 'read' || !tool.run) throw new ForbiddenException(tool.level === 'external' ? 'This needs your approval and cannot be started by an agent.' : 'This starts from its own page, not from a question.');
    const t0 = Date.now();
    let error = '';
    for (let attempts = 1; attempts <= 2; attempts++) {
      let timer: NodeJS.Timeout | undefined;
      try {
        const limit = new Promise<never>((_r, reject) => (timer = setTimeout(() => reject(new Error('It took too long.')), tool.timeoutMs ?? TIMEOUT)));
        const data = tool.output!.parse(await Promise.race([tool.run(run.userId, question), limit]));
        run.steps.push({ agent: tool.agent, tool: name, level: tool.level, ok: true, attempts, ms: Date.now() - t0 });
        return { tool, ok: true, data };
      } catch (e) {
        error = e instanceof z.ZodError ? `Unexpected result: ${e.issues[0]?.path.join('.')} ${e.issues[0]?.message}` : (e as Error).message;
        if (attempts === 2 || error === 'It took too long.') {
          run.steps.push({ agent: tool.agent, tool: name, level: tool.level, ok: false, attempts, ms: Date.now() - t0, error: error.slice(0, 200) });
          break;
        }
      } finally {
        clearTimeout(timer);
      }
    }
    return { tool, ok: false };
  }

  /** The lookups a question needs: each chosen agent's own, or a short overview when no agent stood out. */
  forAgents(agents: string[]): AgentTool[] {
    if (agents.includes('orchestrator')) return ['briefing.today', 'matching.top', 'applications.status', 'interviews.overview', 'profile.completeness'].map((x) => this.all.find((t) => t.name === x)!);
    return agents.flatMap((a) => this.all.filter((t) => t.agent === a && t.level === 'read'));
  }
}
