import { BadRequestException, Body, Controller, Get, Injectable, Logger, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { extractRequirements, extractSkills, normalizeSkill, skillKey, stripHtml, type RepoChecks } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope } from '../../common/common';
import { CryptoService } from '../../common/crypto.service';
import { config } from '../../config';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { ProfileModule, ProfileService } from '../profile/profile';

const LANGUAGE_SKILLS: Record<string, string> = {
  TypeScript: 'TypeScript',
  JavaScript: 'JavaScript',
  Python: 'Python',
  Go: 'Go',
  Java: 'Java',
  PHP: 'PHP',
  'C#': 'C#',
  HTML: 'HTML',
  CSS: 'CSS',
  SCSS: 'CSS',
  Dockerfile: 'Docker',
  Shell: 'Linux',
};

/** Dependency name -> canonical skill (npm + PyPI). */
export const DEP_SKILLS: Record<string, string> = {
  react: 'React.js',
  next: 'Next.js',
  express: 'Express.js',
  '@nestjs/core': 'NestJS',
  mongoose: 'Mongoose',
  mongodb: 'MongoDB',
  prisma: 'Prisma',
  '@prisma/client': 'Prisma',
  sequelize: 'Sequelize',
  typeorm: 'TypeORM',
  pg: 'PostgreSQL',
  'psycopg[binary]': 'PostgreSQL',
  psycopg: 'PostgreSQL',
  'psycopg2-binary': 'PostgreSQL',
  sqlalchemy: 'SQL',
  mysql2: 'MySQL',
  redis: 'Redis',
  ioredis: 'Redis',
  bullmq: 'BullMQ',
  kafkajs: 'Kafka',
  'socket.io': 'WebSockets',
  ws: 'WebSockets',
  tailwindcss: 'Tailwind CSS',
  zod: 'Zod',
  '@tanstack/react-query': 'TanStack Query',
  redux: 'Redux',
  '@reduxjs/toolkit': 'Redux',
  'react-hook-form': 'React Hook Form',
  'react-router': 'React Router',
  'react-router-dom': 'React Router',
  vite: 'Vite',
  jest: 'Jest',
  vitest: 'Vitest',
  '@playwright/test': 'Playwright',
  playwright: 'Playwright',
  cypress: 'Cypress',
  graphql: 'GraphQL',
  fastapi: 'FastAPI',
  django: 'Django',
  'qdrant-client': 'Qdrant',
  fastembed: 'RAG',
  anthropic: 'LLM Integration',
  '@anthropic-ai/sdk': 'LLM Integration',
  openai: 'LLM Integration',
  langchain: 'LangChain',
  '@langchain/core': 'LangChain',
  '@langchain/langgraph': 'LangGraph',
  langgraph: 'LangGraph',
  twilio: 'Twilio',
  pytest: 'Unit Testing',
  'ag-grid-react': 'AG Grid',
  helmet: 'REST APIs',
};

const settingsSchema = z.object({
  username: z.string().trim().regex(/^[A-Za-z0-9-]{1,39}$/, 'Invalid GitHub username'),
  token: z.string().trim().max(300).optional().nullable(),
  includePrivate: z.boolean().default(false),
});

const LIMIT = Symbol('limit');
const limitReached = () => [LIMIT, null, null, null] as any[];

/** What a repository contains, from its file list and README. Only what is there: nothing is judged here. */
export function repoChecks(i: { readme: string; paths: string[]; scripts: string[]; licence: string | null }): RepoChecks {
  const text = i.readme.replace(/<!--[\s\S]*?-->/g, '');
  const outside = text.replace(/```[\s\S]*?```/g, '');
  const has = (re: RegExp) => i.paths.some((p) => re.test(p));
  // Badges are pictures too, but they do not show the project.
  const images = [...outside.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g), ...outside.matchAll(/<img[^>]+src=["']([^"']+)/gi)].filter((m) => !/shields\.io|badge|\/workflows\/|codecov|vercel\.com\/button/i.test(m[1]));
  return {
    readmeChars: stripHtml(outside).replace(/[#*`>|]/g, ' ').replace(/\s+/g, ' ').trim().length,
    readmeHeadings: [...outside.matchAll(/^\s{0,3}#{1,4}\s+(.+?)\s*#*$/gm)].map((m) => m[1].replace(/[*_`]/g, '').trim().slice(0, 120)).slice(0, 60),
    readmeImages: images.length,
    licence: i.licence ?? (has(/^(licen[cs]e|copying)(\.\w+)?$/i) ? 'Licence file' : null),
    hasTests: has(/(^|\/)(tests?|__tests__|e2e|spec|specs|cypress)\/|\.(test|spec|e2e-spec|cy)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb)$|Tests?\.(java|kt|cs)$/i),
    hasCi: has(/^\.github\/workflows\/[^/]+\.ya?ml$|^\.gitlab-ci\.yml$|^\.circleci\/|^Jenkinsfile$|^azure-pipelines\.yml$/i),
    hasEnvExample: has(/^\.env\.(example|sample|template)$/i),
    scripts: i.scripts,
    packageManager: has(/^pnpm-lock\.yaml$/) ? 'pnpm' : has(/^yarn\.lock$/) ? 'yarn' : has(/^bun\.lockb?$/) ? 'bun' : has(/^package\.json$/) ? 'npm' : null,
  };
}

/** Commits on the default branch, as GitHub counts them. It shows activity on GitHub and nothing about employment. */
export function contributionsOf(people: any[], username: string) {
  const n = (x: any) => Number(x.contributions) || 0;
  return { mine: people.filter((p) => String(p.login).toLowerCase() === username.toLowerCase()).reduce((a, p) => a + n(p), 0), total: people.reduce((a, p) => a + n(p), 0), contributors: people.length };
}

@Injectable()
export class GithubService {
  private readonly logger = new Logger('GitHub');
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly profile: ProfileService,
    private readonly audit: AuditService,
  ) {}

  private async creds(userId: string) {
    const s: any = await this.db.settings.findOne({ userId }).select('+githubTokenEnc').lean();
    return { username: s?.githubUsername as string | undefined, token: this.crypto.decrypt(s?.githubTokenEnc) ?? config().GITHUB_TOKEN ?? null };
  }

  private async gh(path: string, token: string | null, accept = 'application/vnd.github+json'): Promise<any> {
    const res = await fetch(`https://api.github.com${path}`, {
      headers: { accept, 'user-agent': config().HTTP_USER_AGENT, 'x-github-api-version': '2022-11-28', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const remaining = res.headers.get('x-ratelimit-remaining');
      throw new BadRequestException(`GitHub API ${res.status}${remaining === '0' ? ' (rate limit reached; add a token)' : ''}: ${(await res.text()).slice(0, 200)}`);
    }
    return accept.includes('raw') ? res.text() : res.json();
  }

  /** A read that may fail without stopping the sync (an empty repository has no file list). Running out of quota does stop it. */
  private soft(path: string, token: string | null, accept?: string): Promise<any> {
    return this.gh(path, token, accept).catch((e: Error) => {
      if (/rate limit/i.test(e.message)) throw e;
      return null;
    });
  }

  /** The README GitHub shows on the user's profile: the one of the public repository named like the user. Null when there is none. */
  async profileReadme(userId: string): Promise<{ username: string; text: string | null; exists: boolean }> {
    const { username, token } = await this.creds(userId);
    if (!username) throw new BadRequestException('Add your GitHub user name in the GitHub settings first.');
    const at = `/repos/${encodeURIComponent(username)}/${encodeURIComponent(username)}`;
    const repo = await this.gh(at, token);
    if (!repo || repo.private) return { username, text: null, exists: !!repo };
    const text = await this.gh(`${at}/readme`, token, 'application/vnd.github.raw');
    return { username, text: typeof text === 'string' ? text.slice(0, 20000) : null, exists: true };
  }

  /** The user's own saved token only (never the server's fallback): used for anything that writes. */
  async userToken(userId: string): Promise<string | null> {
    const s: any = await this.db.settings.findOne({ userId }).select('+githubTokenEnc').lean();
    return this.crypto.decrypt(s?.githubTokenEnc) ?? null;
  }

  /**
   * A GitHub API call for an approved action. Returns { status, data } and never throws on a
   * GitHub error, so the caller can report exactly what GitHub said. The token is never logged.
   */
  async call(token: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown): Promise<{ status: number; data: any }> {
    const res = await fetch(`https://api.github.com${path}`, {
      method,
      headers: { accept: 'application/vnd.github+json', 'user-agent': config().HTTP_USER_AGENT, 'x-github-api-version': '2022-11-28', authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    let data: any = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* keep text */
    }
    return { status: res.status, data };
  }

  async saveSettings(userId: string, input: z.infer<typeof settingsSchema>) {
    const set: Record<string, unknown> = { githubUsername: input.username };
    if (input.token !== undefined) set.githubTokenEnc = input.token ? this.crypto.encrypt(input.token) : null;
    await this.db.settings.updateOne({ userId }, { $set: set }, { upsert: true });
    await this.db.profiles.updateOne({ userId }, { $set: { 'links.github': `https://github.com/${input.username}` } });
    await this.audit.log({ userId, action: 'github.settings', meta: { username: input.username, tokenSet: !!input.token, includePrivate: input.includePrivate } });
    return { ok: true };
  }

  async sync(userId: string, includePrivate = false) {
    const { username, token } = await this.creds(userId);
    if (!username) throw new BadRequestException('Set your GitHub username first');
    const path = token && includePrivate ? '/user/repos?per_page=100&sort=pushed&affiliation=owner' : `/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed&type=owner`;
    const repos: any[] = (await this.gh(path, token)) ?? [];
    let synced = 0;
    for (const r of repos.slice(0, 100)) {
      if (r.private && !includePrivate) continue;
      const [languages, readme, tree, people] = await Promise.all([
        this.soft(`/repos/${r.full_name}/languages`, token),
        this.soft(`/repos/${r.full_name}/readme`, token, 'application/vnd.github.raw'),
        this.soft(`/repos/${r.full_name}/git/trees/${encodeURIComponent(r.default_branch ?? 'HEAD')}?recursive=1`, token),
        this.soft(`/repos/${r.full_name}/contributors?per_page=100`, token),
      ]).catch(limitReached);
      // Without quota the answers would be empty. Keep what the last sync read instead of blanking it.
      if (languages === LIMIT) return { synced, total: repos.length, note: `GitHub’s request limit was reached after ${synced} of ${repos.length} repositories. The rest stay as they were. ${token ? 'Try again in an hour.' : 'Save a GitHub token to raise the limit, or try again in an hour.'}` };
      const paths: string[] | null = Array.isArray(tree?.tree) ? tree.tree.filter((x: any) => x.type === 'blob').map((x: any) => String(x.path)) : null;
      const manifests = await this.manifests(r.full_name, token, paths).catch(() => null);
      if (!manifests) return { synced, total: repos.length, note: `GitHub’s request limit was reached after ${synced} of ${repos.length} repositories. The rest stay as they were.` };
      const { deps, scripts } = manifests;
      const readmeText = typeof readme === 'string' ? stripHtml(readme).replace(/[#*`>|]/g, ' ').replace(/\s+/g, ' ').slice(0, 4000) : '';
      const skills = new Set<string>();
      for (const lang of Object.keys(languages ?? {})) if (LANGUAGE_SKILLS[lang]) skills.add(LANGUAGE_SKILLS[lang]);
      for (const d of deps) if (DEP_SKILLS[d]) skills.add(DEP_SKILLS[d]);
      for (const s of extractSkills(`${r.description ?? ''} ${(r.topics ?? []).join(' ')}`)) skills.add(s);
      // README mentions are weaker evidence: only add well-known framework names
      for (const s of extractSkills(readmeText)) if (!['Agile', 'CRM', 'SaaS', 'Real-time Systems'].includes(s)) skills.add(s);
      const total = Object.values(languages ?? {}).reduce((a: number, b: any) => a + Number(b), 0) || 1;
      const langPct = Object.fromEntries(Object.entries(languages ?? {}).map(([k, v]) => [k, Math.round((Number(v) / total) * 1000) / 10]));
      const summary = this.describe(r, [...skills], readmeText);
      await this.db.repos.updateOne(
        { userId, repoId: r.id },
        {
          $set: {
            fullName: r.full_name,
            name: r.name,
            description: r.description,
            htmlUrl: r.html_url,
            homepage: r.homepage,
            private: r.private,
            fork: r.fork,
            archived: r.archived,
            languages: langPct,
            topics: r.topics ?? [],
            stars: r.stargazers_count,
            pushedAt: r.pushed_at,
            readmeExcerpt: readmeText.slice(0, 1500),
            manifestDeps: deps.slice(0, 80),
            ...(paths ? { checks: repoChecks({ readme: typeof readme === 'string' ? readme : '', paths, scripts, licence: r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : (r.license?.name ?? null) }) } : {}),
            ...(Array.isArray(people) ? { contributions: contributionsOf(people, username) } : {}),
            detectedSkills: [...skills].sort(),
            summary,
            lastSyncedAt: new Date(),
          },
          $setOnInsert: { userId, repoId: r.id, included: false },
        },
        { upsert: true },
      );
      synced++;
    }
    await this.activity(userId, username, token);
    await this.audit.log({ userId, action: 'github.sync', meta: { synced, includePrivate } });
    return { synced, total: repos.length };
  }

  /** The contribution calendar of the last twelve months. GitHub gives it only to someone who is signed in, so it needs a token. */
  private async activity(userId: string, login: string, token: string | null) {
    if (!token) return;
    const query = 'query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}';
    const r = await this.call(token, 'POST', '/graphql', { query, variables: { login } }).catch(() => null);
    const cal = r?.data?.data?.user?.contributionsCollection?.contributionCalendar;
    if (!cal) return; // what was read before stays, with its date
    const months = new Map<string, number>();
    for (const w of cal.weeks ?? []) for (const d of w.contributionDays ?? []) months.set(String(d.date).slice(0, 7), (months.get(String(d.date).slice(0, 7)) ?? 0) + (Number(d.contributionCount) || 0));
    await this.db.settings.updateOne({ userId }, { $set: { githubActivity: { at: new Date(), login, total: Number(cal.totalContributions) || 0, months: [...months].sort().map(([month, n]) => ({ month, n })) } } });
  }

  /** Asks GitHub who the token belongs to, or, without one, whether the username exists. */
  async test(userId: string): Promise<{ ok: boolean; detail: string }> {
    const token = await this.userToken(userId);
    const { username } = await this.creds(userId);
    if (!username) return { ok: false, detail: 'Save your GitHub username first.' };
    if (!token) {
      const u = await this.gh(`/users/${encodeURIComponent(username)}`, null);
      return u ? { ok: true, detail: `GitHub knows ${u.login}: ${u.public_repos} public repositories. No token saved, so only public data is read.` } : { ok: false, detail: `GitHub has no user called ${username}.` };
    }
    const r = await this.call(token, 'GET', '/user');
    if (r.status === 401) return { ok: false, detail: 'GitHub no longer accepts the saved token (expired or revoked). Save a new one.' };
    if (r.status !== 200) return { ok: false, detail: `GitHub answered ${r.status}.` };
    return { ok: true, detail: `The token works for ${r.data.login}.${String(r.data.login).toLowerCase() === username.toLowerCase() ? '' : ` Your saved username is ${username}.`}` };
  }

  /** Dependencies and the root package.json's commands. Only files the repository has are read. */
  private async manifests(fullName: string, token: string | null, paths: string[] | null): Promise<{ deps: string[]; scripts: string[] }> {
    const out = new Set<string>();
    let scripts: string[] = [];
    const tryFile = async (p: string) => (paths && !paths.includes(p) ? null : this.soft(`/repos/${fullName}/contents/${p}`, token, 'application/vnd.github.raw'));
    const pkgPaths = ['package.json', 'apps/web/package.json', 'apps/api/package.json', 'frontend/package.json', 'backend/package.json'];
    for (const p of pkgPaths) {
      const txt = await tryFile(p);
      if (typeof txt !== 'string') continue;
      try {
        const j = JSON.parse(txt);
        for (const k of Object.keys({ ...(j.dependencies ?? {}), ...(j.devDependencies ?? {}) })) out.add(k);
        if (p === 'package.json') scripts = Object.keys(j.scripts ?? {}).slice(0, 40);
      } catch {
        /* ignore */
      }
    }
    const py = (await tryFile('pyproject.toml')) ?? (await tryFile('requirements.txt'));
    if (typeof py === 'string') for (const m of py.matchAll(/^\s*"?([A-Za-z0-9_.\-[\]]+)\s*(?:[=<>~!]=|>|<|\[|"|$)/gm)) out.add(m[1].toLowerCase());
    return { deps: [...out], scripts };
  }

  /** Deterministic description built only from repository facts. */
  describe(r: any, skills: string[], readme: string): string {
    const first = readme.split(/(?<=\.)\s/).find((s) => s.length > 40 && s.length < 300) ?? '';
    const parts = [r.description || first || `${r.name} repository`];
    if (skills.length) parts.push(`Built with ${skills.slice(0, 10).join(', ')}.`);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  list(userId: string) {
    return this.db.repos.find({ userId }).sort({ included: -1, pushedAt: -1 }).limit(200).lean();
  }

  async include(userId: string, id: string, include: boolean) {
    const repo: any = await this.db.repos.findOne({ _id: id, userId });
    if (!repo) throw new NotFoundException('Repository not found');
    if (!include) {
      await this.db.repos.updateOne({ _id: id }, { included: false });
      return { ok: true };
    }
    const data = {
      type: 'project',
      title: repo.name,
      organization: 'Personal project (GitHub)',
      description: repo.summary,
      bullets: repo.description ? [repo.description] : [],
      skills: repo.detectedSkills,
      url: repo.private ? null : repo.htmlUrl,
      source: 'github',
      sourceRef: String(repo.repoId),
      evidence: [`github:${repo.fullName}`],
    };
    let itemId = repo.projectItemId;
    const existing = itemId ? await this.db.items.findOne({ _id: itemId, userId, deletedAt: null }) : null;
    if (existing) await this.db.items.updateOne({ _id: itemId }, { $set: { skills: data.skills, url: data.url } });
    else itemId = (await this.db.items.create({ userId, ...data, verification: 'extracted' }))._id;
    await this.db.repos.updateOne({ _id: id }, { included: true, projectItemId: itemId });
    // Code-level evidence (languages + manifest dependencies) supports these skills.
    await this.profile.upsertSkills(userId, repo.detectedSkills.map((n: string) => ({ name: n })), 'github', 'extracted', `github:${repo.fullName}`);
    await this.profile.bumpVersion(userId);
    return { ok: true, projectItemId: String(itemId) };
  }

  /** Which job requirements have code evidence in included repositories. */
  async gaps(userId: string, jobId: string) {
    const job: any = await this.db.jobs.findOne({ _id: jobId, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    const req = job.requirements ?? extractRequirements(job.title, job.description ?? '');
    const repos: any[] = await this.db.repos.find({ userId, included: true }).lean();
    const all = [...req.requiredSkills, ...req.preferredSkills];
    return all.map((s: string) => {
      const ev = repos.filter((r) => (r.detectedSkills ?? []).some((x: string) => skillKey(x) === skillKey(s)));
      return { skill: normalizeSkill(s), required: req.requiredSkills.includes(s), evidence: ev.map((r) => ({ repo: r.fullName, url: r.private ? null : r.htmlUrl })) };
    });
  }
}

const syncSchema = z.object({ includePrivate: z.boolean().default(false) });
const includeSchema = z.object({ include: z.boolean() });

@ApiTags('github')
@Controller('github')
export class GithubController {
  constructor(
    private readonly svc: GithubService,
    private readonly db: DbService,
  ) {}
  @TokenScope('read')
  @Get('status')
  async status(@CurrentUser() u: AuthUser) {
    const s: any = await this.db.settings.findOne({ userId: u.id }).select('+githubTokenEnc').lean();
    return { username: s?.githubUsername ?? null, tokenConfigured: !!s?.githubTokenEnc, repos: await this.db.repos.countDocuments({ userId: u.id }), included: await this.db.repos.countDocuments({ userId: u.id, included: true }) };
  }
  @Put('settings')
  settings(@CurrentUser() u: AuthUser, @Body(new ZodPipe(settingsSchema)) body: z.infer<typeof settingsSchema>) {
    return this.svc.saveSettings(u.id, body);
  }
  @AgentTask('portfolio', 'Read GitHub repositories')
  @Post('sync')
  sync(@CurrentUser() u: AuthUser, @Body(new ZodPipe(syncSchema)) body: z.infer<typeof syncSchema>) {
    return this.svc.sync(u.id, body.includePrivate);
  }
  @TokenScope('read')
  @Get('repos')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Post('repos/:id/include')
  include(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(includeSchema)) body: z.infer<typeof includeSchema>) {
    return this.svc.include(u.id, id, body.include);
  }
  @Get('gaps')
  gaps(@CurrentUser() u: AuthUser, @Query('jobId', ObjectIdPipe) jobId: string) {
    return this.svc.gaps(u.id, jobId);
  }
}

@Module({ imports: [ProfileModule], providers: [GithubService], controllers: [GithubController], exports: [GithubService] })
export class GithubModule {}
