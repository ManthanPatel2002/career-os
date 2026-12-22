/**
 * Portfolio publishing (v2 M11).
 *
 *   generate  — a draft entry from a synced GitHub repository or a verified profile project,
 *               built only from those facts (no invented outcomes, metrics or links).
 *   edit      — the user edits; checks run on every save.
 *   review    — the user marks it reviewed (only with no blocking issue).
 *   publish   — CareerOS reads the target file in the user's portfolio repository, merges the
 *               reviewed entries, and opens an approval showing the exact new file. Only after the
 *               user approves does it create a branch, commit that file and open a pull request.
 *               CareerOS never merges: the user merges on GitHub, and a refresh records it.
 *
 * Writes use only the token the user saved in CareerOS (never the server's fallback token).
 */
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PORTFOLIO_FORMATS, checkPortfolioEntry, entryFromRepo, portfolioPrBody, portfolioSlug, renderPortfolioFile, repoEvidenceText, type PortfolioEntry, type PortfolioIssue } from '@careeros/ai';
import { portfolioHealth, projectsForJob, type ProjectForHealth } from '@careeros/shared';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { ApprovalsModule, ApprovalsService } from '../approvals/approvals';
import { AiModule } from '../ai/ai';
import { EvidenceModule } from '../evidence/evidence';
import { GithubModule, GithubService } from '../github/github';
import { ProfileModule, ProfileService, TRUSTED } from '../profile/profile';
import { SkillIntelligenceModule, SkillIntelligenceService } from '../skills/skills';
import { PresenceController, PresenceService } from './presence';

export const PUBLISH_ACTION = 'portfolio.open_pr';
const LOCKED = ['pr_requested', 'pr_open'];

const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
/** Git branch names that cannot step out of the API path (no "..", no leading/trailing slash, no "//"). */
const BRANCH_RE = /^(?!\/)(?!.*\.\.)(?!.*\/\/)(?!.*\/$)[A-Za-z0-9._\-/]{1,100}$/;
const PATH_RE = /^(?!\/)(?!.*\.\.)(?!\.git\/)[A-Za-z0-9._\-/]{1,200}\.(json|md|mdx|markdown)$/;

export const portfolioSettingsSchema = z
  .object({
    repo: z.string().trim().regex(REPO_RE, 'Use owner/repository'),
    branch: z.string().trim().regex(BRANCH_RE, 'A branch name (letters, digits, . _ - /), without ".."').optional().nullable(),
    path: z.string().trim().regex(PATH_RE, 'A relative path ending in .json, .md, .mdx or .markdown, without ".."'),
    format: z.enum(PORTFOLIO_FORMATS),
  })
  .refine((s) => (s.format === 'json') === s.path.endsWith('.json'), { message: 'Use a .json path for JSON and a markdown path for Markdown', path: ['path'] });

const generateSchema = z.union([z.object({ repoId: z.string().regex(/^[a-f0-9]{24}$/) }), z.object({ profileItemId: z.string().regex(/^[a-f0-9]{24}$/) })]);
const linkSchema = z.object({ label: z.string().trim().min(1).max(40), url: z.string().trim().max(300) });
const updateSchema = z.object({
  title: z.string().trim().max(100).optional(),
  summary: z.string().trim().max(600).optional(),
  highlights: z.array(z.string().trim().min(1).max(200)).max(8).optional(),
  techStack: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  links: z.array(linkSchema).max(5).optional(),
});
const useSchema = z
  .object({ repoId: z.string().regex(/^[a-f0-9]{24}$/).optional(), projectId: z.string().regex(/^[a-f0-9]{24}$/).optional(), use: z.boolean() })
  .refine((b) => !!b.repoId || !!b.projectId, 'Name a repository or a project');
const publishSchema = z.object({ itemIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(20) });
const executeSchema = z.object({ approvalId: z.string().regex(/^[a-f0-9]{24}$/), approvalToken: z.string().min(10).max(200) });

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

@Injectable()
export class PortfolioService {
  constructor(
    private readonly db: DbService,
    private readonly github: GithubService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly profile: ProfileService,
    private readonly skills: SkillIntelligenceService,
  ) {}

  // ---------- settings ----------

  async settings(userId: string) {
    const s: any = await this.db.settings.findOne({ userId }).select('+githubTokenEnc').lean();
    return { ...(s?.portfolio ?? {}), tokenConfigured: !!s?.githubTokenEnc, githubUsername: s?.githubUsername ?? null };
  }

  async saveSettings(userId: string, input: z.infer<typeof portfolioSettingsSchema>) {
    await this.db.settings.updateOne({ userId }, { $set: { portfolio: { repo: input.repo, branch: input.branch || null, path: input.path, format: input.format } } }, { upsert: true });
    await this.audit.log({ userId, action: 'portfolio.settings', meta: { repo: input.repo, path: input.path, format: input.format } });
    return this.settings(userId);
  }

  /**
   * Checks the target repository with the saved token: it exists, the token can push, and the
   * base branch resolves. Read-only on GitHub.
   */
  async checkTarget(userId: string) {
    const st: any = await this.settings(userId);
    if (!st.repo) return { ok: false, reason: 'Choose your portfolio repository first.' };
    const token = await this.github.userToken(userId);
    if (!token) return { ok: false, reason: 'Save a GitHub token in GitHub settings first. It needs write access to Contents and Pull requests on this repository only.' };
    const repo = await this.github.call(token, 'GET', `/repos/${st.repo}`);
    if (repo.status === 404) return { ok: false, reason: `GitHub says ${st.repo} does not exist or this token cannot see it.` };
    if (repo.status === 401) return { ok: false, reason: 'GitHub rejected the saved token (expired or revoked). Save a new one.' };
    if (repo.status !== 200) return { ok: false, reason: `GitHub returned ${repo.status}.` };
    if (repo.data.archived) return { ok: false, reason: 'This repository is archived.' };
    if (!repo.data.permissions?.push) return { ok: false, reason: 'The saved token cannot push to this repository. Give it Contents and Pull requests write access to it.' };
    const branch = st.branch || repo.data.default_branch;
    if (!BRANCH_RE.test(branch)) return { ok: false, reason: `Branch name ${branch} is not supported.` };
    const ref = await this.github.call(token, 'GET', `/repos/${st.repo}/git/ref/heads/${branch.split('/').map(encodeURIComponent).join('/')}`);
    if (ref.status !== 200) return { ok: false, reason: `Branch ${branch} was not found.` };
    return { ok: true, repo: st.repo, branch, baseSha: ref.data.object.sha as string, path: st.path, format: st.format, private: !!repo.data.private, token };
  }

  // ---------- items ----------

  private async allowedLinks(userId: string, extra: (string | null | undefined)[]) {
    const p: any = await this.db.profiles.findOne({ userId }).lean();
    return [...Object.values(p?.links ?? {}), ...extra].filter((x): x is string => typeof x === 'string' && !!x);
  }

  /** Evidence and allowed links for an item, from the record it was built from. */
  private async context(userId: string, item: any) {
    if (item.sourceType === 'profile') {
      const pi: any = item.sourceId ? await this.db.items.findOne({ _id: item.sourceId, userId }).lean() : null;
      const ev = pi ? [pi.title, pi.organization, pi.description, ...(pi.bullets ?? []), ...(pi.skills ?? []), pi.url].filter(Boolean).join('\n') : '';
      return { evidenceText: ev, allowedLinks: await this.allowedLinks(userId, [pi?.url]), privateRepo: false };
    }
    const r: any = item.sourceId ? await this.db.repos.findOne({ _id: item.sourceId, userId }).lean() : null;
    return { evidenceText: r ? repoEvidenceText(r) : '', allowedLinks: await this.allowedLinks(userId, r && !r.private ? [r.htmlUrl, r.homepage] : [r?.homepage]), privateRepo: !!r?.private };
  }

  private async withIssues(userId: string, item: any) {
    const issues: PortfolioIssue[] = checkPortfolioEntry(item, await this.context(userId, item));
    await this.db.portfolio.updateOne({ _id: item._id }, { $set: { issues } });
    return { ...item, issues };
  }

  /** Items whose approval was rejected, expired or failed go back to "reviewed". */
  private async reconcile(userId: string) {
    const waiting: any[] = await this.db.portfolio.find({ userId, status: 'pr_requested' }).lean();
    for (const it of waiting) {
      const a: any = it.approvalId ? await this.db.approvals.findOne({ _id: it.approvalId, userId }).lean() : null;
      const expired = a?.status === 'pending' && a.expiresAt && a.expiresAt < new Date();
      if (!a || ['rejected', 'expired', 'failed'].includes(a.status) || expired) {
        await this.db.portfolio.updateOne({ _id: it._id }, { $set: { status: 'reviewed', note: a?.status === 'failed' ? (a.result?.error ?? 'The pull request could not be opened.') : 'The publish request was not approved.' }, $unset: { approvalId: 1 } });
      }
    }
  }

  async list(userId: string) {
    await this.reconcile(userId);
    const items = await this.db.portfolio.find({ userId, status: { $ne: 'archived' } }).sort({ updatedAt: -1 }).limit(200).lean();
    const counts: Record<string, number> = {};
    for (const i of items as any[]) counts[i.status] = (counts[i.status] ?? 0) + 1;
    return { items, counts };
  }

  async get(userId: string, id: string) {
    const it: any = await this.db.portfolio.findOne({ _id: id, userId }).lean();
    if (!it) throw new NotFoundException('Portfolio entry not found');
    return it;
  }

  async generate(userId: string, input: z.infer<typeof generateSchema>) {
    let draft: PortfolioEntry & { evidence: string[] };
    let source: { sourceType: 'github' | 'profile'; sourceId: unknown; repoFullName?: string };
    if ('repoId' in input) {
      const r: any = await this.db.repos.findOne({ _id: input.repoId, userId }).lean();
      if (!r) throw new NotFoundException('Repository not found. Sync GitHub first.');
      draft = entryFromRepo(r);
      source = { sourceType: 'github', sourceId: r._id, repoFullName: r.fullName };
    } else {
      const p: any = await this.db.items.findOne({ _id: input.profileItemId, userId, type: 'project', deletedAt: null }).lean();
      if (!p) throw new NotFoundException('Project not found');
      if (!['verified', 'user'].includes(p.verification)) throw new BadRequestException('Verify this project in Career Profile first. Unreviewed CV extracts are not published.');
      draft = {
        slug: portfolioSlug(p.title),
        title: p.title,
        summary: (p.description || p.bullets?.[0] || '').slice(0, 600),
        // Achievements the user marked public for this project come first, then the lines of the project itself.
        highlights: [...new Set([...(await this.publicLines(userId, String(p._id))), ...(p.bullets ?? [])].map((b: string) => b.trim().slice(0, 200)))].slice(0, 6),
        techStack: (p.skills ?? []).slice(0, 12),
        links: p.url && /^https:\/\//.test(p.url) ? [{ label: 'Project', url: p.url }] : [],
        repo: null,
        evidence: [`profile:${p._id}`],
      };
      source = { sourceType: 'profile', sourceId: p._id };
    }
    const slugTaken = await this.db.portfolio.findOne({ userId, slug: draft.slug, status: { $ne: 'archived' } }).lean();
    if (slugTaken) throw new ConflictException(`You already have a portfolio entry for “${draft.title}”.`);
    const doc = await this.db.portfolio.create({ userId, ...source, slug: draft.slug, title: draft.title, summary: draft.summary, highlights: draft.highlights, techStack: draft.techStack, links: draft.links, evidence: draft.evidence, status: 'draft' });
    await this.audit.log({ userId, action: 'portfolio.generated', entity: 'portfolio', entityId: String(doc._id), meta: source });
    return this.withIssues(userId, doc.toObject());
  }

  private async publicLines(userId: string, projectId: string): Promise<string[]> {
    const xs = (await this.profile.usableAchievements(userId)).filter((a) => a.visibility === 'public' && String(a.projectId) === projectId);
    return xs.map((a) => (a.line?.trim() || [a.action, a.result].filter(Boolean).join(' ')).trim()).filter(Boolean);
  }

  async update(userId: string, id: string, input: z.infer<typeof updateSchema>) {
    const it = await this.get(userId, id);
    if (LOCKED.includes(it.status)) throw new ConflictException('This entry is waiting for approval or in an open pull request. Close the pull request on GitHub first, then refresh.');
    const set: Record<string, unknown> = { ...input };
    if (it.status === 'reviewed' || it.status === 'published') set.status = 'draft'; // edited content needs a new review
    await this.db.portfolio.updateOne({ _id: id }, { $set: set, $unset: { note: 1 } });
    return this.withIssues(userId, await this.get(userId, id));
  }

  async review(userId: string, id: string) {
    const it = await this.withIssues(userId, await this.get(userId, id));
    if (LOCKED.includes(it.status)) throw new ConflictException('Already in a publish request.');
    const errors = it.issues.filter((i: PortfolioIssue) => i.level === 'error');
    if (errors.length) throw new BadRequestException({ message: 'Fix these first', issues: errors });
    await this.db.portfolio.updateOne({ _id: id }, { $set: { status: 'reviewed', reviewedAt: new Date() }, $unset: { note: 1 } });
    await this.audit.log({ userId, action: 'portfolio.reviewed', entity: 'portfolio', entityId: id });
    return this.get(userId, id);
  }

  async archive(userId: string, id: string) {
    const it = await this.get(userId, id);
    if (LOCKED.includes(it.status)) throw new ConflictException('This entry is in a publish request.');
    await this.db.portfolio.updateOne({ _id: id }, { $set: { status: 'archived' } });
    return { ok: true, note: 'Removed from CareerOS. Anything already merged into your portfolio stays there.' };
  }

  // ---------- publish ----------

  /** Builds the exact file change and opens an approval for it. Nothing is written on GitHub. */
  async preparePublish(userId: string, itemIds: string[], requestedBy: 'user' | 'ai' = 'user') {
    const items: any[] = await this.db.portfolio.find({ _id: { $in: itemIds }, userId }).lean();
    if (items.length !== new Set(itemIds).size) throw new NotFoundException('Some entries were not found');
    for (const it of items) {
      if (it.status !== 'reviewed') throw new BadRequestException(`“${it.title}” is ${it.status}. Only reviewed entries can be published.`);
      const errs = checkPortfolioEntry(it, await this.context(userId, it)).filter((i) => i.level === 'error');
      if (errs.length) throw new BadRequestException(`“${it.title}”: ${errs[0].message}`);
    }
    const t = await this.checkTarget(userId);
    if (!t.ok) throw new BadRequestException(t.reason);
    const file = await this.github.call(t.token!, 'GET', `/repos/${t.repo}/contents/${t.path}?ref=${encodeURIComponent(t.branch!)}`);
    if (file.status !== 200 && file.status !== 404) throw new BadRequestException(`Could not read ${t.path} (GitHub ${file.status}).`);
    if (file.status === 200 && (Array.isArray(file.data) || file.data.type !== 'file')) throw new BadRequestException(`${t.path} is not a file.`);
    // GitHub returns no content for files over 1 MB: never treat that as an empty file.
    if (file.status === 200 && (file.data.encoding !== 'base64' || typeof file.data.content !== 'string' || (file.data.size ?? 0) > 1_000_000)) throw new BadRequestException(`${t.path} is too large for CareerOS to edit safely (over 1 MB). Choose a smaller file.`);
    const existing = file.status === 200 ? Buffer.from(String(file.data.content ?? ''), 'base64').toString('utf8') : null;
    const entries: PortfolioEntry[] = items.map((i) => ({ slug: i.slug, title: i.title, summary: i.summary, highlights: i.highlights ?? [], techStack: i.techStack ?? [], links: (i.links ?? []).map((l: any) => ({ label: l.label, url: l.url })), repo: i.sourceType === 'github' ? (i.repoFullName ?? null) : null }));
    let rendered;
    try {
      rendered = renderPortfolioFile(t.format, existing, entries);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (existing !== null && rendered.content === existing) throw new BadRequestException('Your portfolio file already has exactly these entries. Nothing to publish.');
    const day = new Date().toISOString().slice(0, 10);
    const payload = {
      repo: t.repo,
      base: t.branch,
      baseSha: t.baseSha,
      branch: `careeros/portfolio-${day}-${randomBytes(3).toString('hex')}`,
      path: t.path,
      fileSha: file.status === 200 ? file.data.sha : null,
      commitMessage: `Portfolio: ${rendered.added.length ? `add ${rendered.added.join(', ')}` : ''}${rendered.added.length && rendered.updated.length ? '; ' : ''}${rendered.updated.length ? `update ${rendered.updated.join(', ')}` : ''}`.slice(0, 200),
      prTitle: `Portfolio: ${entries.map((e) => e.title).join(', ')}`.slice(0, 200),
      prBody: portfolioPrBody(entries, rendered, t.path!),
      added: rendered.added,
      updated: rendered.updated,
      content: rendered.content,
      itemIds: items.map((i) => String(i._id)).sort(),
    };
    const approval = await this.approvals.request(userId, {
      action: PUBLISH_ACTION,
      tier: 'external',
      platform: 'github',
      target: t.repo,
      summary: `Open a pull request on ${t.repo} that ${rendered.added.length ? `adds ${rendered.added.length}` : ''}${rendered.added.length && rendered.updated.length ? ' and ' : ''}${rendered.updated.length ? `updates ${rendered.updated.length}` : ''} portfolio ${entries.length === 1 ? 'entry' : 'entries'} in ${t.path}`,
      payload,
      requestedBy,
    });
    await this.db.portfolio.updateMany({ _id: { $in: items.map((i) => i._id) } }, { $set: { status: 'pr_requested', approvalId: approval.id }, $unset: { note: 1 } });
    return { approval, before: existing, after: rendered.content, added: rendered.added, updated: rendered.updated };
  }

  /** Runs an approved publish: branch → commit → pull request. Never merges. */
  async executePublish(userId: string, approvalId: string, approvalToken: string) {
    const a: any = await this.db.approvals.findOne({ _id: approvalId, userId }).lean();
    if (!a || a.action !== PUBLISH_ACTION) throw new NotFoundException('Approval not found');
    const p = a.payload;
    // Check everything that does not change GitHub before using the one-time approval up.
    await this.approvals.verify(userId, approvalId, approvalToken, p, PUBLISH_ACTION);
    const token = await this.github.userToken(userId);
    if (!token) throw new BadRequestException('The saved GitHub token was removed. Save it again and prepare the publish again.');
    const items: any[] = await this.db.portfolio.find({ _id: { $in: p.itemIds }, userId }).lean();
    if (items.length !== p.itemIds.length || items.some((i) => String(i.approvalId) !== approvalId || i.status !== 'pr_requested')) throw new ConflictException('These entries changed after the approval was requested. Prepare the publish again.');
    await this.approvals.consume(userId, approvalId, approvalToken, p, PUBLISH_ACTION);

    const fail = async (step: string, r: { status: number; data: any }) => {
      const error = `${step} failed: GitHub ${r.status}${r.data?.message ? ` (${String(r.data.message).slice(0, 160)})` : ''}`;
      await this.approvals.recordResult(userId, approvalId, false, { error, branch: p.branch });
      await this.db.portfolio.updateMany({ _id: { $in: p.itemIds }, userId }, { $set: { status: 'reviewed', note: error }, $unset: { approvalId: 1 } });
      throw new BadRequestException(error);
    };
    const ref = await this.github.call(token, 'POST', `/repos/${p.repo}/git/refs`, { ref: `refs/heads/${p.branch}`, sha: p.baseSha });
    if (ref.status !== 201) return fail('Creating the branch', ref);
    const put = await this.github.call(token, 'PUT', `/repos/${p.repo}/contents/${p.path}`, { message: p.commitMessage, content: b64(p.content), branch: p.branch, ...(p.fileSha ? { sha: p.fileSha } : {}) });
    if (put.status !== 200 && put.status !== 201) return fail('Committing the file', put);
    const pr = await this.github.call(token, 'POST', `/repos/${p.repo}/pulls`, { title: p.prTitle, head: p.branch, base: p.base, body: p.prBody, maintainer_can_modify: true });
    if (pr.status !== 201) return fail('Opening the pull request', pr);
    const result = { prUrl: pr.data.html_url as string, prNumber: pr.data.number as number, branch: p.branch, commit: put.data?.commit?.sha ?? null };
    await this.approvals.recordResult(userId, approvalId, true, result);
    await this.db.portfolio.updateMany({ _id: { $in: p.itemIds }, userId }, { $set: { status: 'pr_open', prUrl: result.prUrl, prNumber: result.prNumber, prRepo: p.repo } });
    await this.audit.log({ userId, action: 'portfolio.pr_opened', entity: 'approval', entityId: approvalId, meta: { repo: p.repo, pr: result.prNumber } });
    return { status: 'pr_open', ...result, note: 'Pull request opened. Review and merge it on GitHub; CareerOS never merges. Then press Refresh.' };
  }

  // ---------- health ----------

  /** One row per project: a profile project, its repository and its portfolio entry are the same project. */
  /** `every`: also repositories that are neither on the portfolio nor in the profile. */
  private async projects(userId: string, every = false): Promise<Array<ProjectForHealth & { entryId: string | null; repoId: string | null; projectId: string | null; contributions: { mine: number; total: number; contributors: number } | null; shown: boolean; used: boolean }>> {
    const [items, repos, entries, vault]: any[][] = await Promise.all([
      this.db.items.find({ userId, type: 'project', deletedAt: null, verification: { $in: TRUSTED } }).lean(),
      this.db.repos.find({ userId }).lean(),
      this.db.portfolio.find({ userId, status: { $ne: 'archived' } }).lean(),
      this.profile.usableAchievements(userId),
    ]);
    const results = (ids: string[]) => vault.filter((a) => a.result?.trim() && (a.evidenceRefs ?? []).some((r: any) => r.id && ids.includes(String(r.id)))).length;
    const row = (item: any, repo: any, entry: any) => {
      const link = (entry?.links ?? []).find((l: any) => !/github\.com|gitlab\.com|bitbucket\.org/i.test(l.url))?.url;
      const own = item?.url && !/github\.com|gitlab\.com|bitbucket\.org/i.test(item.url) ? item.url : null;
      return {
        id: String((entry ?? item ?? repo)._id),
        title: entry?.title ?? item?.title ?? repo.name,
        description: entry?.summary || item?.description || repo?.description || null,
        bullets: item?.bullets?.length ? item.bullets : (entry?.highlights ?? []).filter((h: string) => !/^(Written mainly in|Uses|Topics:) /.test(h)),
        skills: [...new Set([...(entry?.techStack ?? []), ...(item?.skills ?? []), ...(repo?.detectedSkills ?? [])])] as string[],
        liveUrl: link ?? repo?.homepage ?? own ?? null,
        results: results([item, repo].filter(Boolean).map((x) => String(x._id))),
        repo: repo ? { fullName: repo.fullName, private: repo.private, fork: repo.fork, archived: repo.archived, topics: repo.topics ?? [], checks: repo.checks ?? null } : null,
        entryId: entry ? String(entry._id) : null,
        repoId: repo ? String(repo._id) : null,
        projectId: item ? String(item._id) : null,
        contributions: repo?.contributions?.total ? repo.contributions : null,
        shown: !!entry || !!repo?.included,
        used: item?.inApplications !== false,
      };
    };
    const rows = [];
    const done = new Set<string>();
    const entryOf = (...ids: unknown[]) => entries.find((e) => ids.some((x) => x && String(e.sourceId) === String(x)));
    for (const item of items) {
      const repo = repos.find((r) => String(r.projectItemId) === String(item._id));
      const entry = entryOf(item._id, repo?._id);
      for (const x of [repo, entry]) if (x) done.add(String(x._id));
      rows.push(row(item, repo, entry));
    }
    for (const repo of repos) {
      if (done.has(String(repo._id))) continue;
      const entry = entryOf(repo._id);
      if (!entry && !repo.included && !every) continue;
      if (entry) done.add(String(entry._id));
      rows.push(row(null, repo, entry));
    }
    for (const entry of entries) if (!done.has(String(entry._id))) rows.push(row(null, null, entry));
    return rows;
  }

  /**
   * How well the projects are presented, on checks a visitor could make. Counts what the portfolio shows: entries and included
   * repositories. Someone without either sees their confirmed projects instead.
   */
  async health(userId: string) {
    const [all, demand] = await Promise.all([this.projects(userId), this.skills.targetDemand(userId)]);
    const shown = all.filter((p) => p.shown);
    const used = shown.length ? shown : all;
    const h = portfolioHealth(used, demand);
    const by = new Map(all.map((p) => [p.id, p]));
    return {
      ...h,
      projects: h.projects.map((p) => {
        const x = by.get(p.id)!;
        return { ...p, entryId: x.entryId, repoId: x.repoId, projectId: x.projectId, fullName: x.repo?.fullName ?? null, contributions: x.contributions };
      }),
      basis: shown.length ? 'portfolio' : 'projects',
      demandPosts: demand?.posts ?? 0,
      others: shown.length ? all.filter((p) => !p.shown).map((p) => ({ projectId: p.projectId, title: p.title })) : [],
      notRead: used.filter((p) => p.repo && !p.repo.checks).length,
    };
  }

  /**
   * Everything the page shows: the GitHub account, the site, a year of activity, and one card per project with its two
   * switches. A project from GitHub or a CV that nobody confirmed yet can be put in neither place without a look first.
   */
  async overview(userId: string) {
    const [settings, profile, repos, items, entries, rows, demand]: any[] = await Promise.all([
      this.db.settings.findOne({ userId }).select('+githubTokenEnc').lean(),
      this.db.profiles.findOne({ userId }).select('links').lean(),
      this.db.repos.find({ userId }).sort({ pushedAt: -1 }).limit(200).lean(),
      this.db.items.find({ userId, type: 'project', deletedAt: null }).sort({ order: 1, createdAt: 1 }).lean(),
      this.db.portfolio.find({ userId, status: { $ne: 'archived' } }).lean(),
      this.projects(userId, true),
      this.skills.targetDemand(userId),
    ]);
    // One tip per card: the first thing a visitor would miss.
    const todo = new Map<string, string>();
    const checked = new Map(portfolioHealth(rows, demand).projects.map((p) => [p.id, p.checks]));
    for (const r of rows) {
      const xs = (checked.get(r.id) ?? []).filter((c) => c.todo);
      const tip = (xs.find((c) => c.state === 'missing') ?? xs.find((c) => c.state === 'part'))?.todo;
      if (tip) for (const id of [r.repoId, r.projectId, r.entryId]) if (id) todo.set(id, tip);
    }
    const itemOf = (r: any) => items.find((i: any) => String(i._id) === String(r.projectItemId));
    const entryOf = (...ids: unknown[]) => entries.find((e: any) => ids.some((x) => x && String(e.sourceId) === String(x)));
    const card = (repo: any, item: any) => {
      const entry = entryOf(item?._id, repo?._id);
      const tip = [repo?._id, item?._id, entry?._id].map((x) => x && todo.get(String(x))).find(Boolean) ?? null;
      return {
        id: String((repo ?? item)._id),
        repoId: repo ? String(repo._id) : null,
        projectId: item ? String(item._id) : null,
        name: item?.title ?? repo.name,
        description: entry?.summary || item?.description || repo?.description || null,
        text: item ? { description: item.description ?? null, bullets: item.bullets ?? [], skills: item.skills ?? [] } : null,
        stack: [...new Set([...(item?.skills ?? []), ...(repo?.detectedSkills ?? [])])].slice(0, 8),
        url: repo ? repo.htmlUrl : (item?.url ?? null),
        private: !!repo?.private, fork: !!repo?.fork, archived: !!repo?.archived,
        stars: repo?.stars ?? null, pushedAt: repo?.pushedAt ?? null,
        tip,
        entry: entry ? { id: String(entry._id), status: entry.status } : null,
        /** on: may be named to employers. confirm: on once you say the text is true. */
        use: !item ? 'off' : item.inApplications === false ? 'off' : TRUSTED.includes(item.verification) ? 'on' : 'confirm',
      };
    };
    const linked = new Set(repos.map((r: any) => String(r.projectItemId ?? '')).filter(Boolean));
    const projects = [...repos.map((r: any) => card(r, itemOf(r))), ...items.filter((i: any) => !linked.has(String(i._id))).map((i: any) => card(null, i))];
    const yearAgo = Date.now() - 365 * 86400_000;
    const recent = repos.filter((r: any) => r.pushedAt && +new Date(r.pushedAt) >= yearAgo && !r.fork);
    const share = new Map<string, number>();
    for (const r of recent) for (const [lang, pct] of Object.entries(r.languages ?? {})) share.set(lang, (share.get(lang) ?? 0) + Number(pct) / recent.length);
    const n = (...s: string[]) => entries.filter((e: any) => s.includes(e.status)).length;
    const a = settings?.githubActivity;
    return {
      github: { username: settings?.githubUsername ?? null, tokenConfigured: !!settings?.githubTokenEnc, repos: repos.length, syncedAt: repos.reduce((m: Date | null, r: any) => (r.lastSyncedAt && (!m || r.lastSyncedAt > m) ? r.lastSyncedAt : m), null) },
      site: {
        url: profile?.links?.portfolio || profile?.links?.website || null,
        repo: settings?.portfolio?.repo ?? null,
        publishedAt: entries.reduce((m: Date | null, e: any) => (e.publishedAt && (!m || e.publishedAt > m) ? e.publishedAt : m), null),
        drafts: n('draft'), ready: n('reviewed'), waiting: n('pr_requested', 'pr_open'), published: n('published'),
        readyIds: entries.filter((e: any) => e.status === 'reviewed').map((e: any) => String(e._id)),
      },
      activity: a?.at && a.login === settings?.githubUsername ? { at: a.at, total: a.total, months: a.months } : null,
      languages: [...share].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([name, pct]) => ({ name, pct: Math.round(pct) })),
      activeRepos: recent.length,
      projects,
    };
  }

  /** May this project be named in resumes, messages and answers to employers? A repository joins the profile first, unconfirmed. */
  async use(userId: string, b: z.infer<typeof useSchema>) {
    const repo: any = b.repoId ? await this.db.repos.findOne({ _id: b.repoId, userId }).lean() : null;
    if (b.repoId && !repo) throw new NotFoundException('Repository not found. Sync GitHub first.');
    const id = b.projectId ?? (repo?.projectItemId ? String(repo.projectItemId) : null);
    let item: any = id ? await this.db.items.findOne({ _id: id, userId, type: 'project', deletedAt: null }).lean() : null;
    if (b.projectId && !item) throw new NotFoundException('Project not found');
    if (b.use && repo) {
      const r: any = await this.github.include(userId, String(repo._id), true);
      item = await this.db.items.findOne({ _id: r.projectItemId, userId }).lean();
    }
    if (!item) return { use: 'off', projectId: null };
    item = await this.profile.updateItem(userId, String(item._id), { inApplications: b.use });
    if (repo && !b.use) await this.github.include(userId, String(repo._id), false);
    return { use: !b.use ? 'off' : TRUSTED.includes(item.verification) ? 'on' : 'confirm', projectId: String(item._id) };
  }

  /** Projects worth showing for one job, with the skills they share with the post. */
  async forJob(userId: string, jobId: string) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).select('title requirements.requiredSkills requirements.preferredSkills').lean();
    if (!job) throw new NotFoundException('Job not found');
    const asked = { required: job.requirements?.requiredSkills ?? [], preferred: job.requirements?.preferredSkills ?? [] };
    const xs = projectsForJob((await this.projects(userId)).filter((p) => p.used), asked);
    return { asked: asked.required.length + asked.preferred.length, projects: xs.map((p) => ({ id: p.id, title: p.title, required: p.required, preferred: p.preferred, results: p.results, liveUrl: p.liveUrl ?? null, repo: p.repo && !p.repo.private ? p.repo.fullName : null, projectId: p.projectId })) };
  }

  /** Reads each open pull request's state from GitHub (merged → published; closed → reviewed). */
  async refresh(userId: string) {
    const open: any[] = await this.db.portfolio.find({ userId, status: 'pr_open' }).lean();
    if (!open.length) return { checked: 0, published: 0, closed: 0 };
    const token = await this.github.userToken(userId);
    if (!token) throw new BadRequestException('Save your GitHub token to check pull requests.');
    let published = 0;
    let closed = 0;
    const seen = new Map<string, any>();
    for (const it of open) {
      const key = `${it.prRepo}#${it.prNumber}`;
      if (!seen.has(key)) seen.set(key, await this.github.call(token, 'GET', `/repos/${it.prRepo}/pulls/${it.prNumber}`));
      const r = seen.get(key);
      if (r.status !== 200) continue;
      if (r.data.merged) {
        await this.db.portfolio.updateOne({ _id: it._id }, { $set: { status: 'published', publishedAt: new Date(r.data.merged_at) } });
        published++;
      } else if (r.data.state === 'closed') {
        await this.db.portfolio.updateOne({ _id: it._id }, { $set: { status: 'reviewed', note: `Pull request #${it.prNumber} was closed without merging.` }, $unset: { approvalId: 1 } });
        closed++;
      }
    }
    return { checked: open.length, published, closed };
  }
}

@ApiTags('portfolio')
@Controller('portfolio')
export class PortfolioController {
  constructor(private readonly svc: PortfolioService) {}
  @TokenScope('read')
  @Get('items')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @TokenScope('read')
  @Get('items/:id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @TokenScope('prepare')
  @AgentTask('portfolio', 'Prepare a portfolio entry')
  @Post('items')
  generate(@CurrentUser() u: AuthUser, @Body(new ZodPipe(generateSchema)) b: z.infer<typeof generateSchema>) {
    return this.svc.generate(u.id, b);
  }
  @TokenScope('prepare')
  @Patch('items/:id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(updateSchema)) b: z.infer<typeof updateSchema>) {
    return this.svc.update(u.id, id, b);
  }
  /** Reviewing is the user's decision: session only. */
  @Post('items/:id/review')
  review(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.review(u.id, id);
  }
  @Delete('items/:id')
  archive(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.archive(u.id, id);
  }
  @Get('overview')
  overview(@CurrentUser() u: AuthUser) {
    return this.svc.overview(u.id);
  }
  @Put('use')
  use(@CurrentUser() u: AuthUser, @Body(new ZodPipe(useSchema)) b: z.infer<typeof useSchema>) {
    return this.svc.use(u.id, b);
  }
  @TokenScope('read')
  @Get('health')
  health(@CurrentUser() u: AuthUser) {
    return this.svc.health(u.id);
  }
  @TokenScope('read')
  @Get('for-job/:jobId')
  forJob(@CurrentUser() u: AuthUser, @Param('jobId', ObjectIdPipe) jobId: string) {
    return this.svc.forJob(u.id, jobId);
  }
  @Get('settings')
  settings(@CurrentUser() u: AuthUser) {
    return this.svc.settings(u.id);
  }
  @Put('settings')
  saveSettings(@CurrentUser() u: AuthUser, @Body(new ZodPipe(portfolioSettingsSchema)) b: z.infer<typeof portfolioSettingsSchema>) {
    return this.svc.saveSettings(u.id, b);
  }
  @Get('target')
  async target(@CurrentUser() u: AuthUser) {
    const { token: _t, ...rest } = (await this.svc.checkTarget(u.id)) as any;
    return rest;
  }
  @TokenScope('prepare')
  @Post('publish')
  publish(@CurrentUser() u: AuthUser, @Body(new ZodPipe(publishSchema)) b: z.infer<typeof publishSchema>) {
    return this.svc.preparePublish(u.id, b.itemIds, u.via === 'token' ? 'ai' : 'user');
  }
  /** Runs only with the one-time code from approving in the web app. */
  @Post('publish/execute')
  execute(@CurrentUser() u: AuthUser, @Body(new ZodPipe(executeSchema)) b: z.infer<typeof executeSchema>) {
    return this.svc.executePublish(u.id, b.approvalId, b.approvalToken);
  }
  @Post('refresh')
  refresh(@CurrentUser() u: AuthUser) {
    return this.svc.refresh(u.id);
  }
}

@Module({ imports: [GithubModule, ApprovalsModule, AiModule, EvidenceModule, ProfileModule, SkillIntelligenceModule], providers: [PortfolioService, PresenceService], controllers: [PortfolioController, PresenceController], exports: [PortfolioService, PresenceService] })
export class PortfolioModule {}
