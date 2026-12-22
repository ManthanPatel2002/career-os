/**
 * Portfolio health: how well each project is presented, on seven checks anyone can verify by looking. A check that could
 * not be made is left out of the score and said so. The score describes presentation. It says nothing about your ability,
 * and activity in a repository does not prove employment.
 */
import { HEALTH_CHECKS, type HealthCheckKey } from './constants';
import { readmeHas, type RepoChecks } from './presence';
import { normalizeSkill } from './skills';

export type CheckState = 'ok' | 'part' | 'missing' | 'unknown' | 'na';
export interface HealthCheck {
  key: HealthCheckKey;
  label: string;
  state: CheckState;
  /** What was found. */
  detail: string;
  /** What would improve it. */
  todo?: string;
}
export interface ProjectForHealth {
  id: string;
  title: string;
  description?: string | null;
  bullets: string[];
  skills: string[];
  /** A link where the project can be used or seen, not its source code. */
  liveUrl?: string | null;
  /** Achievements in the Evidence Vault that say what changed because of this project. */
  results: number;
  repo?: { fullName: string; private?: boolean | null; fork?: boolean | null; archived?: boolean | null; topics: string[]; checks?: RepoChecks | null } | null;
}
/** Skills that posts for your target roles ask for. Null when too few posts are saved to say. */
export type Demand = { skills: string[]; posts: number } | null;

const POINTS: Partial<Record<CheckState, number>> = { ok: 1, part: 0.5, missing: 0 };
const key = (s: string) => normalizeSkill(s).toLowerCase();
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function projectHealth(p: ProjectForHealth, demand: Demand): { score: number | null; checked: number; checks: HealthCheck[] } {
  const checks: HealthCheck[] = [];
  const add = (k: HealthCheckKey, state: CheckState, detail: string, todo?: string) => checks.push({ key: k, label: HEALTH_CHECKS[k], state, detail, ...(todo && state !== 'ok' ? { todo } : {}) });
  const c = p.repo?.checks ?? null;
  const notRead = 'The repository was not read in detail yet.';
  const resync = 'Sync GitHub to check this.';

  const d = p.description?.trim() ?? '';
  add('description', d.length >= 60 ? 'ok' : d ? 'part' : 'missing', d ? `${d.length} characters.` : 'There is no description.', d ? 'Say who it is for and what it solves, in one or two full sentences.' : 'Write one or two sentences: who it is for and what it solves.');

  if (!p.repo) add('documentation', 'na', 'No repository is linked.');
  else if (!c) add('documentation', 'unknown', notRead, resync);
  else if (!c.readmeChars) add('documentation', 'missing', 'There is no README.', 'Write a README: what it does, how to run it, and what it is built with.');
  else {
    const setup = readmeHas(c, 'setup');
    const long = c.readmeChars >= 600;
    add('documentation', setup && long ? 'ok' : 'part', `README of ${c.readmeChars.toLocaleString('en-US')} characters, ${setup ? 'with' : 'without'} instructions to run it.`, setup ? 'The README is short. Add what the project does and how it is built.' : 'Add how to install and run it.');
  }

  const live = p.liveUrl && /^https?:\/\//.test(p.liveUrl) ? p.liveUrl : null;
  if (live) add('demo', 'ok', `Live at ${live.replace(/^https?:\/\//, '').replace(/\/$/, '')}.`);
  else if (c?.readmeImages) add('demo', 'part', `No live link. The README has ${count(c.readmeImages, 'picture')}.`, 'Add a link where people can try it, if it can run in public.');
  else add('demo', 'missing', 'No live link and no pictures.', 'Add a live link. If it cannot run in public, add screenshots or a short recording.');

  if (!p.repo) add('organisation', 'na', 'No repository is linked.');
  else if (!c) add('organisation', 'unknown', notRead, resync);
  else {
    const have = [c.licence ? `licence (${c.licence})` : null, p.repo.topics.length >= 3 ? count(p.repo.topics.length, 'topic') : null].filter(Boolean);
    const lack = [c.licence ? null : 'a licence', p.repo.topics.length >= 3 ? null : 'at least three topics'].filter(Boolean);
    add('organisation', !lack.length ? 'ok' : have.length ? 'part' : 'missing', have.length ? `Has ${have.join(' and ')}.` : 'No licence and fewer than three topics.', `Add ${lack.join(' and ')} on GitHub.`);
  }

  if (!demand) add('relevance', 'unknown', 'Too few saved posts for your target roles to compare with.', 'Set target roles and collect jobs, so that CareerOS can compare.');
  else {
    const want = new Set(demand.skills.map(key));
    const hit = p.skills.filter((s) => want.has(key(s)));
    add('relevance', hit.length >= 3 ? 'ok' : hit.length ? 'part' : 'missing', hit.length ? `Uses ${hit.slice(0, 6).join(', ')}, which posts for your target roles ask for.` : `None of its technologies is among those asked for in ${count(demand.posts, 'post')} for your target roles.`, hit.length ? 'List every technology it really uses.' : 'It can still be worth showing. Put projects closer to your target roles first.');
  }

  if (!p.repo) add('functionality', live ? 'part' : 'unknown', live ? 'It can be tried live. No repository is linked.' : 'No repository is linked, so tests cannot be checked.', 'Link the repository, or an achievement with proof.');
  else if (!c) add('functionality', live ? 'part' : 'unknown', live ? `It can be tried live. ${notRead}` : notRead, resync);
  else {
    const have = [c.hasTests ? 'tests' : null, c.hasCi ? 'automatic checks on GitHub' : null, live ? 'a live version' : null].filter(Boolean);
    add('functionality', c.hasTests && (c.hasCi || live) ? 'ok' : have.length ? 'part' : 'missing', have.length ? `Has ${have.join(', ')}.` : 'No tests, no automatic checks and no live version.', !c.hasTests ? 'Add tests for the main path.' : 'Run the tests automatically on GitHub.');
  }

  const part = p.bullets.filter((x) => x.trim().length >= 20).length;
  add('completeness', part >= 2 && p.results ? 'ok' : part || p.results ? 'part' : 'missing', `${count(part, 'line')} about your part, ${count(p.results, 'recorded result')}.`, !p.results ? 'Record in the Evidence Vault what changed because of it, and link the project.' : 'Add two or three lines about what you did yourself.');

  const known = checks.filter((x) => POINTS[x.state] !== undefined);
  return { score: known.length ? Math.round((known.reduce((n, x) => n + POINTS[x.state]!, 0) / known.length) * 100) : null, checked: known.length, checks };
}

export interface PortfolioHealth {
  /** Average over the projects, or null without any. */
  score: number | null;
  projects: Array<{ id: string; title: string; score: number | null; checked: number; checks: HealthCheck[]; notes: string[] }>;
  /** What would help most: the same improvement counted over all projects. */
  todo: Array<{ key: HealthCheckKey; label: string; todo: string; projects: string[] }>;
}

export function portfolioHealth(projects: ProjectForHealth[], demand: Demand): PortfolioHealth {
  const rows = projects.map((p) => {
    const notes: string[] = [];
    if (p.repo?.private) notes.push('The repository is private, so visitors cannot open it.');
    if (p.repo?.fork) notes.push('This is a fork. Say clearly which part is yours.');
    if (p.repo?.archived) notes.push('The repository is archived on GitHub.');
    return { id: p.id, title: p.title, ...projectHealth(p, demand), notes };
  });
  const scored = rows.filter((r) => r.score != null);
  const groups = new Map<string, PortfolioHealth['todo'][number] & { gain: number }>();
  for (const r of rows)
    for (const c of r.checks) {
      if (!c.todo || !['missing', 'part'].includes(c.state)) continue;
      const id = `${c.key}:${c.todo}`;
      const g = groups.get(id) ?? { key: c.key, label: c.label, todo: c.todo, projects: [], gain: 0 };
      g.projects.push(r.title);
      g.gain += c.state === 'missing' ? 1 : 0.5;
      groups.set(id, g);
    }
  return {
    score: scored.length ? Math.round(scored.reduce((n, r) => n + r.score!, 0) / scored.length) : null,
    projects: rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)),
    todo: [...groups.values()].sort((a, b) => b.gain - a.gain).slice(0, 8).map(({ gain: _g, ...g }) => g),
  };
}

export interface ProjectForJob {
  id: string;
  title: string;
  skills: string[];
  results: number;
  liveUrl?: string | null;
}
/** Projects worth showing for one job: those that share skills the post asks for, required ones first. */
export function projectsForJob<P extends ProjectForJob>(projects: P[], job: { required: string[]; preferred: string[] }, limit = 3): Array<P & { required: string[]; preferred: string[] }> {
  const req = new Map(job.required.map((s) => [key(s), s]));
  const pref = new Map(job.preferred.filter((s) => !req.has(key(s))).map((s) => [key(s), s]));
  const pick = (p: P, m: Map<string, string>) => [...new Set(p.skills.map(key))].flatMap((k) => (m.has(k) ? [m.get(k)!] : []));
  return projects
    .map((p) => ({ ...p, required: pick(p, req), preferred: pick(p, pref) }))
    .filter((p) => p.required.length || p.preferred.length)
    .sort((a, b) => b.required.length - a.required.length || b.preferred.length - a.preferred.length || Number(!!b.results) - Number(!!a.results) || Number(!!b.liveUrl) - Number(!!a.liveUrl))
    .slice(0, limit);
}
