/**
 * What a target role asks for, counted from job posts, and how your profile compares.
 * A post naming a skill shows demand, and a profile listing it shows a claim. Neither shows how good anyone is at it.
 */
import type { SkillStrength } from './evidence';
import { monthIndex } from './evidence';
import { median } from './outcomes';
import { prerequisites, similarSkills } from './skill-graph';
import { normalizeSkill, skillCategory, skillKey } from './skills';
import { clearlyHigher, rateOf } from './stats';

const DROP = new Set(['senior', 'junior', 'jr', 'sr', 'lead', 'principal', 'staff', 'associate', 'intern', 'mid', 'level', 'remote', 'the', 'and', 'of', 'for', 'with', 'in', 'a', 'an', 'to', 'i', 'ii', 'iii', 'iv', 'm', 'w', 'd', 'f', 'x', 'js', 'contract', 'freelance', 'hybrid', 'onsite', 'full-time', 'part-time']);
const MAKER = new Set(['developer', 'engineer', 'programmer', 'sde', 'dev', 'development', 'engineering', 'entwickler']);

/** Words that define a role, with spelling variants folded: "Fullstack", "Full-Stack" and "full stack" are the same. */
export function roleTokens(title: string): { words: Set<string>; maker: boolean } {
  const t = title
    .toLowerCase()
    .replace(/\bfull[\s-]*stack\b/g, 'fullstack')
    .replace(/\bfront[\s-]*end\b/g, 'frontend')
    .replace(/\bback[\s-]*end\b/g, 'backend')
    .replace(/\b(react|node|next|nest|vue|express)[\s.-]*js\b/g, '$1')
    .replace(/\breact native\b/g, 'reactnative');
  const all = t.split(/[^a-z0-9+#]+/).filter((w) => w && !DROP.has(w));
  return { words: new Set(all.filter((w) => !MAKER.has(w))), maker: all.some((w) => MAKER.has(w)) };
}

/** Does this job title name the role? Every defining word of the role must be there. */
export function isRole(jobTitle: string, role: string): boolean {
  const r = roleTokens(role);
  const j = roleTokens(jobTitle);
  if (!r.words.size) return r.maker && j.maker && !j.words.size;
  return (!r.maker || j.maker) && [...r.words].every((w) => j.words.has(w));
}

export interface RolePost {
  title: string;
  company: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  minYears?: number | null;
  postedAt?: Date | string | null;
}

export interface RoleDemand {
  posts: number;
  /** One employer's posts often repeat the same text, so demand is counted per employer. Posts without a company count one each. */
  employers: number;
  /** Middle value of the years asked for, and how many posts say it. */
  years: { median: number | null; posts: number };
  skills: Array<{ skill: string; employers: number; required: number; pct: number }>;
}

/** Skill → employers naming it, and those that require it. */
function countByEmployer(posts: RolePost[]) {
  const all = new Set<string>();
  const by = new Map<string, { skill: string; named: Set<string>; required: Set<string> }>();
  posts.forEach((p, i) => {
    const who = p.company ? p.company.toLowerCase().trim() : `#${i}`;
    all.add(who);
    for (const [list, required] of [[p.requiredSkills, true], [p.preferredSkills, false]] as const) {
      for (const s of list) {
        const e = by.get(skillKey(s)) ?? { skill: normalizeSkill(s), named: new Set<string>(), required: new Set<string>() };
        e.named.add(who);
        if (required) e.required.add(who);
        by.set(skillKey(s), e);
      }
    }
  });
  return { employers: all.size, by };
}

/** Skills named by at least two employers and 5% of them, most requested first. */
export function roleDemand(posts: RolePost[], limit = 40): RoleDemand {
  const { employers, by } = countByEmployer(posts);
  const years = posts.map((p) => p.minYears).filter((y): y is number => y != null);
  return {
    posts: posts.length,
    employers,
    years: { median: median(years), posts: years.length },
    skills: [...by.values()]
      .map((s) => ({ skill: s.skill, employers: s.named.size, required: s.required.size, pct: Math.round((s.named.size / employers) * 100) }))
      .filter((s) => s.employers >= 2 && s.employers / employers >= 0.05)
      .sort((a, b) => b.employers - a.employers || b.required - a.required || a.skill.localeCompare(b.skill))
      .slice(0, limit),
  };
}

export interface MySkill {
  name: string;
  /** Confirmed by the user, not only imported. */
  confirmed: boolean;
  strength: SkillStrength;
  proficiency: number | null;
  /** "present", "YYYY-MM" or null. */
  lastUsed: string | null;
}

/** Months after which a skill counts as due for a refresh. */
export const REFRESH_AFTER_MONTHS = 12;
export function needsRefresh(lastUsed: string | null, now = new Date()): boolean {
  if (!lastUsed || lastUsed === 'present') return false;
  const m = monthIndex(lastUsed);
  return m != null && now.getUTCFullYear() * 12 + now.getUTCMonth() - m > REFRESH_AFTER_MONTHS;
}

export type GapState = 'backed' | 'refresh' | 'claimed' | 'unconfirmed' | 'missing';
export interface GapRow {
  skill: string;
  employers: number;
  required: number;
  pct: number;
  state: GapState;
  proficiency: number | null;
  /** Skills you have that make this one easier to learn. */
  helpedBy: string[];
  /** Usually learned first, and not in your profile. */
  learnFirst: string[];
}

export interface RoleGap extends RoleDemand {
  rows: GapRow[];
  covered: number;
  backed: number;
  /** What to do next, most requested first. Industries such as healthcare are listed above but are not something to learn next. */
  next: { learn: GapRow[]; prove: GapRow[]; refresh: GapRow[] };
}

export function roleGap(posts: RolePost[], mine: MySkill[], now = new Date()): RoleGap {
  const demand = roleDemand(posts);
  const have = new Map(mine.map((s) => [skillKey(s.name), s]));
  const confirmed = (s: string) => !!have.get(skillKey(s))?.confirmed;
  const rows = demand.skills.map((d): GapRow => {
    const m = have.get(skillKey(d.skill));
    const state: GapState = !m ? 'missing' : !m.confirmed ? 'unconfirmed' : m.strength !== 'demonstrated' ? 'claimed' : needsRefresh(m.lastUsed, now) ? 'refresh' : 'backed';
    const before = prerequisites(d.skill);
    return { ...d, state, proficiency: m?.proficiency ?? null, helpedBy: state === 'missing' ? [...new Set([...before, ...similarSkills(d.skill)])].filter(confirmed) : [], learnFirst: state === 'missing' ? before.filter((s) => !have.has(skillKey(s))) : [] };
  });
  return {
    ...demand,
    rows,
    covered: rows.filter((r) => r.state !== 'missing' && r.state !== 'unconfirmed').length,
    backed: rows.filter((r) => r.state === 'backed').length,
    next: { learn: rows.filter((r) => r.state === 'missing' && skillCategory(r.skill) !== 'Domain').slice(0, 8), prove: rows.filter((r) => r.state === 'claimed' || r.state === 'unconfirmed').slice(0, 8), refresh: rows.filter((r) => r.state === 'refresh').slice(0, 8) },
  };
}

/** Employers needed in each period before a change is reported. */
export const TREND_MIN_EMPLOYERS = 30;

/** Skills named by clearly more employers in the last 30 days than in the 90 days before. */
export function risingSkills(posts: RolePost[], now = new Date()): { recent: number; earlier: number; enough: boolean; rising: Array<{ skill: string; recentPct: number; earlierPct: number; /** Employers that name it in each period. */ recentN: number; earlierN: number }> } {
  const age = (p: RolePost) => (p.postedAt ? (+now - +new Date(p.postedAt)) / 86400_000 : NaN);
  const recent = countByEmployer(posts.filter((p) => age(p) >= 0 && age(p) <= 30));
  const earlier = countByEmployer(posts.filter((p) => age(p) > 30 && age(p) <= 120));
  const enough = recent.employers >= TREND_MIN_EMPLOYERS && earlier.employers >= TREND_MIN_EMPLOYERS;
  const rising = !enough
    ? []
    : [...recent.by]
        .map(([k, r]) => ({ skill: r.skill, a: rateOf(r.named.size, recent.employers), b: rateOf(earlier.by.get(k)?.named.size ?? 0, earlier.employers) }))
        .filter((x) => clearlyHigher(x.a, x.b))
        .sort((x, y) => y.a.pct! - y.b.pct! - (x.a.pct! - x.b.pct!))
        .slice(0, 10)
        .map((x) => ({ skill: x.skill, recentPct: Math.round(x.a.pct!), earlierPct: Math.round(x.b.pct!), recentN: x.a.k, earlierN: x.b.k }));
  return { recent: recent.employers, earlier: earlier.employers, enough, rising };
}
