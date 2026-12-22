/**
 * Goals, learning and the development plan. Progress always comes from something counted: a criterion that is met, a number
 * you entered, or a skill your confirmed work shows. Nobody types a percentage.
 */
import type { CompetencyRow } from './competencies';
import { GOAL_HORIZONS, type GoalHorizon, type GoalStatus, type LearningStatus, type LearningType, PACE_LABELS } from './constants';
import type { GapRow, RoleGap } from './role-profile';
import { similarSkills, prerequisites } from './skill-graph';
import { extractSkills, skillKey } from './skills';
import { unsupportedClaims } from './evidence';
import { calendarDay, dayIn } from './time';

const DAY = 86400_000;
const at = (d: Date | string) => +new Date(d);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

// ---------- Goals ----------

export interface Criterion {
  /** `check`: you tick it. `number`: from start to target. `skill`: met when confirmed work shows the skill. */
  kind: 'check' | 'number' | 'skill';
  text: string;
  done?: boolean | null;
  start?: number | null;
  target?: number | null;
  current?: number | null;
  unit?: string | null;
  skill?: string | null;
}

export interface GoalLike {
  status: GoalStatus;
  horizon: GoalHorizon;
  startDate: Date | string;
  targetDate: Date | string;
  criteria: Criterion[];
  tasks: Array<{ done?: boolean | null }>;
  reviews?: Array<{ at: Date | string }>;
}

/** How far one criterion is, 0–100. `backed` holds the keys of skills that confirmed work shows. */
export function criterionProgress(c: Criterion, backed: Set<string> = new Set()): number {
  if (c.kind === 'skill') return c.skill && backed.has(skillKey(c.skill)) ? 100 : 0;
  if (c.kind === 'number') {
    const start = c.start ?? 0;
    if (c.target == null || c.target === start) return 0;
    return Math.round(Math.min(1, Math.max(0, ((c.current ?? start) - start) / (c.target - start))) * 100);
  }
  return c.done ? 100 : 0;
}

export interface GoalProgress {
  /** Average over the criteria; without criteria, the share of finished tasks; null when there is neither. */
  pct: number | null;
  basis: 'criteria' | 'tasks' | null;
  met: number;
  total: number;
  tasksDone: number;
}

export function goalProgress(g: GoalLike, backed?: Set<string>): GoalProgress {
  const each = g.criteria.map((c) => criterionProgress(c, backed));
  const tasksDone = g.tasks.filter((t) => t.done).length;
  const base = { met: each.filter((p) => p >= 100).length, total: each.length, tasksDone };
  if (each.length) return { ...base, basis: 'criteria', pct: Math.floor(each.reduce((a, b) => a + b, 0) / each.length) };
  if (g.tasks.length) return { ...base, basis: 'tasks', pct: Math.floor((tasksDone / g.tasks.length) * 100) };
  return { ...base, basis: null, pct: null };
}

export interface GoalPace {
  state: keyof typeof PACE_LABELS;
  /** Days to the target date; negative once it has passed. */
  daysLeft: number;
  elapsedPct: number;
}

/** Points behind the calendar before a goal is called behind. */
const LAG = 25;

/**
 * Compare progress with the time used. A goal with a single tick box jumps from 0 to 100 at the end, so "behind" is said only
 * when there is a number to follow or at least four things to finish.
 */
export function goalPace(g: GoalLike, p: GoalProgress, now = new Date(), tz = 'UTC'): GoalPace {
  const span = Math.max(DAY, at(g.targetDate) - at(g.startDate));
  const elapsedPct = Math.round(Math.min(1, Math.max(0, (+now - at(g.startDate)) / span)) * 100);
  // Whole days on the calendar where the person lives: a goal for today is due today until midnight there.
  const daysLeft = daysBetween(dayIn(tz, now), calendarDay(g.targetDate, tz));
  const base = { daysLeft, elapsedPct };
  if (g.status !== 'active') return { ...base, state: 'closed' };
  if (p.pct === null) return { ...base, state: daysLeft < 0 ? 'overdue' : 'not_measured' };
  if (daysLeft < 0 && p.pct < 100) return { ...base, state: 'overdue' };
  const steady = g.criteria.some((c) => c.kind === 'number') || g.criteria.length + g.tasks.length >= 4;
  const all = g.criteria.length + g.tasks.length;
  // Finished tasks count too, so work that has not moved a criterion yet is not called behind.
  const done = Math.max(p.pct, all ? ((p.met + p.tasksDone) / all) * 100 : 0);
  return { ...base, state: steady && elapsedPct >= 20 && done + LAG < elapsedPct ? 'behind' : 'on_track' };
}

export function nextReview(g: GoalLike): Date {
  const last = g.reviews?.length ? Math.max(...g.reviews.map((r) => at(r.at))) : at(g.startDate);
  return new Date(last + GOAL_HORIZONS[g.horizon].reviewEvery * DAY);
}

export function targetFor(horizon: GoalHorizon, start = new Date()): Date | null {
  const days = GOAL_HORIZONS[horizon].days;
  return days ? new Date(+start + days * DAY) : null;
}

// ---------- Learning ----------

export interface LearningLike {
  status: LearningStatus;
  total?: number | null;
  done?: number | null;
  unit?: string | null;
  targetDate?: Date | string | null;
  weeklyMinutes?: number | null;
  sessions?: Array<{ at: Date | string; minutes?: number | null }>;
}

export function learningProgress(l: LearningLike): number | null {
  if (l.status === 'done') return 100;
  return l.total ? Math.floor(Math.min(1, (l.done ?? 0) / l.total) * 100) : null;
}

export interface LearningPace {
  /** Minutes logged in the last seven days. */
  minutes7d: number;
  /** Units left, and how many a week it takes to finish by the target date. */
  left: number | null;
  perWeek: number | null;
  overdue: boolean;
  /** Days since the last session; null when there is none. */
  idleDays: number | null;
}

export function learningPace(l: LearningLike, now = new Date()): LearningPace {
  const sessions = l.sessions ?? [];
  const last = sessions.length ? Math.max(...sessions.map((s) => at(s.at))) : null;
  const open = l.status === 'planned' || l.status === 'in_progress';
  const left = open && l.total ? Math.max(0, l.total - (l.done ?? 0)) : null;
  const days = l.targetDate ? (at(l.targetDate) - +now) / DAY : null;
  return {
    minutes7d: sessions.filter((s) => +now - at(s.at) < 7 * DAY && at(s.at) <= +now).reduce((n, s) => n + (s.minutes ?? 0), 0),
    left,
    perWeek: left && days !== null && days > 0 ? Math.ceil((left / Math.max(1, days / 7)) * 10) / 10 : null,
    overdue: open && days !== null && days < 0,
    idleDays: last === null ? null : Math.max(0, Math.floor((+now - last) / DAY)),
  };
}

/** The study days a person chose: 1 is Monday, 7 is Sunday. */
export interface StudyDay {
  weekday: number;
  minutes: number;
}
export interface WeekRow {
  /** YYYY-MM-DD */
  date: string;
  kind: 'study' | 'revision';
  /** Null for the revisions of a day, which are counted together. */
  id: string | null;
  title: string;
  minutes: number | null;
  /** Minutes logged for it on that day. */
  logged: number;
  count?: number;
}
export interface LearningWeek {
  from: string;
  to: string;
  minutes: number;
  /** Minutes the person planned for a week. 0 when nothing is planned. */
  planned: number;
  rows: WeekRow[];
}
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
/** Monday to Sunday around a day (YYYY-MM-DD). */
export function weekOf(day: string): string[] {
  const d = Date.parse(`${day}T00:00:00Z`);
  const monday = d - ((new Date(d).getUTCDay() + 6) % 7) * DAY;
  return Array.from({ length: 7 }, (_, i) => isoDay(new Date(monday + i * DAY)));
}

type WeekItem = LearningLike & { id: string; title: string; days?: StudyDay[] | null; revision?: { dueAt?: Date | string | null } | null };
/** This week from Monday: what is planned on which day, what was logged, and which revisions fall in it. `dayOf` gives a time its day where the person lives. */
export function learningWeek(items: WeekItem[], today: string, dayOf: (d: Date | string) => string): LearningWeek {
  const days = weekOf(today);
  const [from, to] = [days[0], days[6]];
  const open = items.filter((l) => l.status === 'planned' || l.status === 'in_progress');
  const logged = (l: WeekItem, date: string) => (l.sessions ?? []).filter((s) => dayOf(s.at) === date).reduce((n, s) => n + (s.minutes ?? 0), 0);
  const rows: WeekRow[] = open.flatMap((l) => (l.days ?? []).map((d) => ({ date: days[d.weekday - 1], kind: 'study' as const, id: l.id, title: l.title, minutes: d.minutes, logged: logged(l, days[d.weekday - 1]) })));
  const due = new Map<string, WeekItem[]>();
  for (const l of items) {
    if (l.status !== 'done' || !l.revision?.dueAt) continue;
    // What waited since an earlier day is for today.
    const day = [dayOf(l.revision.dueAt), today].sort()[1];
    if (day <= to) due.set(day, [...(due.get(day) ?? []), l]);
  }
  for (const [date, ls] of due) rows.push({ date, kind: 'revision', id: ls.length === 1 ? ls[0].id : null, title: ls.length === 1 ? `Revise ${ls[0].title}` : `Revise ${ls.length} topics`, minutes: null, logged: 0, count: ls.length });
  return {
    from,
    to,
    minutes: items.flatMap((l) => l.sessions ?? []).filter((s) => { const d = dayOf(s.at); return d >= from && d <= to; }).reduce((n, s) => n + (s.minutes ?? 0), 0),
    planned: open.reduce((n, l) => n + (l.status === 'in_progress' || l.days?.length ? (l.weeklyMinutes ?? 0) : 0), 0),
    rows: rows.sort((a, b) => a.date.localeCompare(b.date) || Number(a.kind === 'revision') - Number(b.kind === 'revision')),
  };
}
/** The study days decide the minutes a week, so that the two never say different things. */
export const minutesOf = (days?: StudyDay[] | null): number | null => (days?.length ? days.reduce((n, d) => n + d.minutes, 0) : null);

/** First day of the quarter a day is in, and its name. */
export function quarterOf(day: string): { from: string; label: string } {
  const q = Math.floor((Number(day.slice(5, 7)) - 1) / 3);
  return { from: `${day.slice(0, 4)}-${String(q * 3 + 1).padStart(2, '0')}-01`, label: `Q${q + 1} ${day.slice(0, 4)}` };
}

/** Days between revisions. Remembering moves on to the next one; forgetting starts again. */
export const REVISION_DAYS = [7, 21, 60, 120] as const;
export function nextRevision(step: number, from = new Date()): Date | null {
  const d = REVISION_DAYS[step];
  return d ? new Date(+from + d * DAY) : null;
}

/** Home pages of official documentation. No courses: CareerOS cannot know which are good, current or still offered. */
export const OFFICIAL_DOCS: Record<string, string> = {
  Angular: 'https://angular.dev',
  AWS: 'https://docs.aws.amazon.com',
  Azure: 'https://learn.microsoft.com/azure',
  CSS: 'https://developer.mozilla.org/docs/Web/CSS',
  Django: 'https://docs.djangoproject.com',
  Docker: 'https://docs.docker.com',
  Elasticsearch: 'https://www.elastic.co/docs',
  'Express.js': 'https://expressjs.com',
  FastAPI: 'https://fastapi.tiangolo.com',
  Flutter: 'https://docs.flutter.dev',
  'GitHub Actions': 'https://docs.github.com/actions',
  GCP: 'https://cloud.google.com/docs',
  Git: 'https://git-scm.com/doc',
  Go: 'https://go.dev/doc',
  GraphQL: 'https://graphql.org/learn',
  HTML: 'https://developer.mozilla.org/docs/Web/HTML',
  Java: 'https://docs.oracle.com/en/java',
  JavaScript: 'https://developer.mozilla.org/docs/Web/JavaScript',
  Kafka: 'https://kafka.apache.org/documentation',
  Kubernetes: 'https://kubernetes.io/docs',
  LangChain: 'https://docs.langchain.com',
  Laravel: 'https://laravel.com/docs',
  MongoDB: 'https://www.mongodb.com/docs',
  MySQL: 'https://dev.mysql.com/doc',
  NestJS: 'https://docs.nestjs.com',
  'Next.js': 'https://nextjs.org/docs',
  'Node.js': 'https://nodejs.org/docs',
  PHP: 'https://www.php.net/docs.php',
  PostgreSQL: 'https://www.postgresql.org/docs',
  Prisma: 'https://www.prisma.io/docs',
  Python: 'https://docs.python.org/3',
  PyTorch: 'https://pytorch.org/docs',
  'React Native': 'https://reactnative.dev',
  'React.js': 'https://react.dev',
  Redis: 'https://redis.io/docs',
  Rust: 'https://www.rust-lang.org/learn',
  Swift: 'https://www.swift.org/documentation',
  'Tailwind CSS': 'https://tailwindcss.com/docs',
  TensorFlow: 'https://www.tensorflow.org/learn',
  Terraform: 'https://developer.hashicorp.com/terraform/docs',
  TypeScript: 'https://www.typescriptlang.org/docs',
  'Vue.js': 'https://vuejs.org',
};
export const officialDocs = (skill: string): string | null => OFFICIAL_DOCS[skill] ?? null;

// ---------- Certificates ----------

/** The last day something dated `2027`, `2027-04` or `2027-04-15` is still valid. */
export function lastValidDay(expiresAt: string | null | undefined): Date | null {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(expiresAt ?? '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), m[2] ? Number(m[2]) : 12, m[3] ? Number(m[3]) : 0];
  return new Date(m[3] ? Date.UTC(y, mo - 1, d) : Date.UTC(y, mo, 0));
}

/** Days before a certificate runs out at which to say so. */
export const EXPIRY_NOTICE = [60, 30, 7] as const;

export interface CertificateState {
  state: 'valid' | 'expiring' | 'expired' | 'no_expiry';
  daysLeft: number | null;
  /** The notice this falls under: 60, 30, 7, or 0 once it has run out. */
  notice: number | null;
}
export function certificateState(expiresAt: string | null | undefined, now = new Date(), tz = 'UTC'): CertificateState {
  const end = lastValidDay(expiresAt);
  if (!end) return { state: 'no_expiry', daysLeft: null, notice: null };
  const daysLeft = daysBetween(dayIn(tz, now), isoDay(end));
  if (daysLeft < 0) return { state: 'expired', daysLeft, notice: 0 };
  const notice = [...EXPIRY_NOTICE].reverse().find((d) => daysLeft <= d) ?? null;
  return { state: notice ? 'expiring' : 'valid', daysLeft, notice };
}

// ---------- Development plan ----------

export interface PlanSkill {
  skill: string;
  employers: number;
  why: string;
  docs: string | null;
}
export interface PlanProject {
  title: string;
  why: string;
  skills: string[];
  /** Your own project that it builds on. */
  projectId?: string | null;
}
export interface DevelopmentPlan {
  role: string;
  posts: number;
  employers: number;
  strengths: Array<{ skill: string; employers: number }>;
  learn: PlanSkill[];
  prove: PlanSkill[];
  refresh: PlanSkill[];
  /** Asked for beyond tools and shown, or not shown, by your records. */
  shown: CompetencyRow[];
  notShown: CompetencyRow[];
  projects: PlanProject[];
  phases: PlanPhase[];
  goal: { title: string; description: string; criteria: Criterion[]; tasks: string[]; skills: string[] };
}
export interface PlanPhase {
  title: string;
  /** Days from the start. */
  from: number;
  to: number;
  actions: string[];
  milestone: string;
}

export interface PlanMilestone {
  /** YYYY-MM-DD */
  by: string;
  title: string;
  proof: string;
}
/** The phases as dated milestones, counted from the day the plan is looked at. */
export const planMilestones = (p: Pick<DevelopmentPlan, 'phases'>, today: string): PlanMilestone[] =>
  p.phases.map((x) => ({ by: new Date(Date.parse(`${today}T00:00:00Z`) + x.to * DAY).toISOString().slice(0, 10), title: x.title, proof: x.milestone }));

/** The plan as Markdown, for a file. */
export function planMarkdown(p: DevelopmentPlan & { from?: string | null; evidenceGaps?: string[] }, milestones: PlanMilestone[]): string {
  const part = (title: string, rows: string[], empty: string) => `## ${title}\n\n${rows.length ? rows.map((r) => `- ${r}`).join('\n') : empty}`;
  return [
    `From ${p.posts} saved job posts by ${p.employers} employers, compared with your confirmed records.`,
    part('Strengths to lead with', p.strengths.map((s) => `${s.skill} (${s.employers} of ${p.employers} employers name it)`), 'Nothing yet. Confirm your experience first.'),
    part('Skills to learn', [...p.learn.map((s) => `${s.skill}. ${s.why}${s.docs ? ` Official documentation: ${s.docs}` : ''}`), ...p.refresh.map((s) => `${s.skill}. ${s.why}`)], 'Every skill these employers name is in your profile.'),
    part('Design and leadership', p.notShown.map((c) => `${c.label}: ${c.employers} of ${c.of} employers mention it. ${c.idea}.`), 'Nothing they ask for is missing from your records.'),
    part('Evidence to add', [...p.prove.map((s) => `${s.skill}. ${s.why}`), ...(p.evidenceGaps ?? [])], 'Your confirmed work shows what you claim.'),
    part('Work that would show it', p.projects.map((x) => `${x.title}. ${x.why}`), 'No gap that needs a project.'),
    `## Steps\n\n${p.phases.map((x) => `### ${x.title}\n\n${x.actions.map((a) => `- ${a}`).join('\n')}`).join('\n\n')}`,
    part('Milestones', milestones.map((m) => `By ${m.by}: ${m.title}. Proof: ${m.proof}`), 'None'),
  ].join('\n\n');
}

const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : (xs[0] ?? ''));

/** Work that would show missing skills: your own project where one is close, otherwise a small new one. */
function projectIdeas(learn: GapRow[], mine: Array<{ id?: string; title: string; skills: string[] }>): PlanProject[] {
  const left = new Map(learn.map((r) => [skillKey(r.skill), r]));
  const out: PlanProject[] = [];
  const scored = mine
    .map((p) => {
      const have = new Set(p.skills.map(skillKey));
      const adds = learn.filter((r) => !have.has(skillKey(r.skill))).map((r) => ({ r, via: [...prerequisites(r.skill), ...similarSkills(r.skill)].filter((s) => have.has(skillKey(s))) }));
      return { p, adds: adds.filter((a) => a.via.length) };
    })
    .filter((x) => x.adds.length)
    .sort((a, b) => b.adds.length - a.adds.length);
  for (const { p, adds } of scored) {
    const use = adds.filter((a) => left.has(skillKey(a.r.skill))).slice(0, 2);
    if (!use.length || out.length >= 2) continue;
    use.forEach((a) => left.delete(skillKey(a.r.skill)));
    out.push({ title: `Add ${list(use.map((a) => a.r.skill))} to ${p.title}`, why: `It already uses ${list([...new Set(use.flatMap((a) => a.via))].slice(0, 3))}, so the new part is small and the result is real work you can show.`, skills: use.map((a) => a.r.skill), projectId: p.id ?? null });
  }
  const rest = [...left.values()].slice(0, 2);
  if (rest.length && out.length < 3) out.push({ title: `Do one small piece of work that uses ${list(rest.map((r) => r.skill))}`, why: `None of your recorded projects is close to ${rest.length > 1 ? 'these' : 'it'}. Keep it small enough to finish.`, skills: rest.map((r) => r.skill) });
  return out;
}

/** A plan from what employers ask for and what your confirmed records show. Uses no model and names no course. */
export function developmentPlan(i: { role: string; gap: RoleGap; competencies: CompetencyRow[]; projects: Array<{ id?: string; title: string; skills: string[] }>; horizon: GoalHorizon }): DevelopmentPlan {
  const { gap, role } = i;
  const of = gap.employers;
  const toSkill = (why: (r: GapRow) => string) => (r: GapRow): PlanSkill => ({ skill: r.skill, employers: r.employers, why: why(r), docs: officialDocs(r.skill) });
  const learn = gap.next.learn.slice(0, 5);
  const prove = gap.next.prove.slice(0, 4);
  const refresh = gap.next.refresh.slice(0, 3);
  const notShown = i.competencies.filter((c) => !c.shown.length).slice(0, 4);
  const projects = projectIdeas(learn.slice(0, 4), i.projects);
  const days = GOAL_HORIZONS[i.horizon].days ?? 90;
  // What fits depends on the time: about one new skill a month, never more than four.
  const fits = Math.max(1, Math.min(4, Math.round(days / 30)));
  const focus = learn.slice(0, fits);
  const a = Math.round(days * 0.2);
  const b = Math.round(days * 0.75);
  const phases: PlanPhase[] = [
    {
      title: 'Show what you already do',
      from: 0,
      to: a,
      actions: [...prove.map((r) => (r.state === 'unconfirmed' ? `Confirm ${r.skill} in your profile if it is right` : `Record where you used ${r.skill}`)), ...refresh.map((r) => `Use ${r.skill} again in something small`)].slice(0, 5),
      milestone: prove.length ? `${prove.length === 1 ? `${prove[0].skill} is` : `${prove.length} more skills are`} shown by confirmed work` : 'Your records are up to date',
    },
    {
      title: focus.length ? `Learn ${list(focus.map((r) => r.skill))}` : 'Go deeper in what you know',
      from: a,
      to: b,
      actions: [...focus.map((r) => (r.learnFirst.length ? `Learn ${list(r.learnFirst)} first, then ${r.skill}` : `Learn ${r.skill} from a source you choose`)), ...projects.slice(0, 2).map((p) => p.title)].slice(0, 6),
      milestone: focus.length ? `One finished piece of work that uses ${focus[0].skill}` : 'One finished piece of work you can show',
    },
    {
      title: 'Prove it and use it',
      from: b,
      to: days,
      actions: [...notShown.slice(0, 2).map((c) => c.idea), 'Record the results in the Evidence Vault', `Practise interview questions for ${role}`].slice(0, 5),
      milestone: notShown.length ? `One achievement that shows “${notShown[0].label.toLowerCase()}”` : 'One new achievement marked ready',
    },
  ].filter((p) => p.actions.length);
  return {
    role,
    posts: gap.posts,
    employers: of,
    strengths: gap.rows.filter((r) => r.state === 'backed').slice(0, 8).map((r) => ({ skill: r.skill, employers: r.employers })),
    learn: learn.map(toSkill((r) => [`${r.employers} of ${of} employers name it.`, r.learnFirst.length ? `Usually after ${list(r.learnFirst)}.` : '', r.helpedBy.length ? `Knowing ${list(r.helpedBy.slice(0, 3))} helps.` : ''].filter(Boolean).join(' '))),
    prove: prove.map(toSkill((r) => (r.state === 'unconfirmed' ? 'Imported and not confirmed yet.' : 'In your profile, but no confirmed work shows it.'))),
    refresh: refresh.map(toSkill(() => 'Your work last shows it more than a year ago.')),
    shown: i.competencies.filter((c) => c.shown.length),
    notShown,
    projects,
    phases,
    goal: {
      title: `Get ready for ${role} roles`,
      description: `Based on ${gap.posts} saved posts by ${of} employers.`,
      criteria: [...focus, ...prove.slice(0, 2)].map((r) => ({ kind: 'skill' as const, text: `${r.skill} is shown by confirmed work`, skill: r.skill })).concat(notShown.slice(0, 1).map((c) => ({ kind: 'check', text: `One achievement shows ${c.label.toLowerCase()}` }) as never)),
      tasks: phases.flatMap((p) => p.actions).slice(0, 10),
      skills: focus.map((r) => r.skill),
    },
  };
}

export interface LearningStep {
  type: LearningType;
  title: string;
  why: string;
  url: string | null;
  skills: string[];
  projectId: string | null;
}
/**
 * Steps to learn what the plan found missing: official documentation where CareerOS knows the address, then work that uses it.
 * No course is named: the person adds the ones they trust.
 */
export function learningSteps(p: Pick<DevelopmentPlan, 'learn' | 'refresh' | 'projects'>): LearningStep[] {
  const left = new Map(p.learn.map((s) => [skillKey(s.skill), s]));
  const out: LearningStep[] = [];
  const read = (key: string) => {
    const s = left.get(key);
    if (!s) return;
    left.delete(key);
    out.push(
      s.docs
        ? { type: 'documentation', title: `${s.skill}: read the official documentation`, why: s.why, url: s.docs, skills: [s.skill], projectId: null }
        : { type: 'other', title: `${s.skill}: choose a source you trust`, why: `${s.why} CareerOS knows no official page for it, so add your own course, book or person to learn from.`, url: null, skills: [s.skill], projectId: null },
    );
  };
  for (const x of p.projects) {
    x.skills.forEach((s) => read(skillKey(s)));
    out.push({ type: 'experiment', title: x.title, why: x.why, url: null, skills: x.skills, projectId: x.projectId ?? null });
  }
  for (const k of [...left.keys()]) read(k);
  for (const s of p.refresh) out.push({ type: 'experiment', title: `Use ${s.skill} again in something small`, why: s.why, url: null, skills: [s.skill], projectId: null });
  return out;
}

/**
 * Check a roadmap a model wrote. It may only reword the plan: links, figures and skills that are not in the plan are refused.
 * Returns what is wrong, or an empty list.
 */
export function checkRoadmap(text: string, allowed: string): string[] {
  const known = new Set(extractSkills(allowed));
  return [
    ...(/\bhttps?:\/\/|\bwww\.|\b[\w-]+\.(?:com|org|io|dev|net)\b(?!\w)/i.test(text.replace(/\b(?:Node|React|Next|Vue|Nest|Express)\.js\b/gi, '')) ? ['a link'] : []),
    ...(/\b(?:udemy|coursera|edx|udacity|pluralsight|linkedin learning|skillshare|codecademy|freecodecamp|khan academy|simplilearn|nptel)\b/i.test(text) ? ['a course provider'] : []),
    ...unsupportedClaims(text, allowed).map((c) => `“${c}”`),
    ...extractSkills(text).filter((s) => !known.has(s)),
  ];
}
