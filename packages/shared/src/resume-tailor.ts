/**
 * A resume for one job, by rules. The order changes at once, in the new resume only. Everything that shows more, leaves something
 * out or changes words is a suggestion. What the person does not have is a gap and never becomes part of the resume.
 */
import { skillRows, type FitJob, type SkillRow } from './resume-fit';
import { shorten } from './resume-check';
import { jobFirst, linesOfEntry, type PlanInput, type Suggested } from './resume-suggest';
import type { ItemFacts, ResumeContent } from './resume';
import { namedSkills, skillKey } from './skills';

export interface TailorInput extends PlanInput {
  job: FitJob;
  unconfirmed?: string[];
  /** Confirmed projects and roles of the profile that are not on the resume. */
  others?: Array<{ id: string; type: string } & Pick<ItemFacts, 'title' | 'organization' | 'skills' | 'bullets' | 'description'>>;
}
export interface TailorPlan { content: ResumeContent; done: string[]; changes: Suggested[]; rows: SkillRow[] }

const listOf = (xs: string[]) => xs.slice(0, 4).join(', ');
export function tailorPlan({ content: c, facts, document, skills, unconfirmed, job, others = [] }: TailorInput): TailorPlan {
  const rows = skillRows({ document, job, skills, unconfirmed });
  const wanted = rows.filter((r) => r.place === 'shown' || r.place === 'have').map((r) => r.skill);
  const keys = new Set(wanted.map(skillKey));
  const names = (id: string) => { const f = facts.items[id]; return [f?.title, f?.description, c.intros?.[id], (f?.skills ?? []).join(', '), ...linesOfEntry(c, facts, id)].filter(Boolean).join('\n'); };
  const asked = (text: string, own: string[] = []) => [...new Map([...namedSkills(text), ...own].filter((s) => keys.has(skillKey(s))).map((s) => [skillKey(s), s])).values()];
  const next: ResumeContent = { ...c, bulletOverrides: { ...(c.bulletOverrides ?? {}) } };
  const done: string[] = [];
  const differs = (a: string[], b: string[]) => a.join('\n') !== b.join('\n');

  const order = [...c.skills].map((s, i) => ({ s, i, at: wanted.findIndex((w) => skillKey(w) === skillKey(s)) })).sort((a, b) => (a.at < 0 ? 99 : 0) - (b.at < 0 ? 99 : 0) || a.i - b.i).map((x) => x.s);
  if (differs(order, c.skills)) { next.skills = order; done.push('Skills the job names stand first.'); }
  const projects = jobFirst(c.projectIds, names, wanted);
  if (differs(projects, c.projectIds)) { next.projectIds = projects; done.push('Projects that show what the job asks for stand first.'); }
  let lines = 0;
  for (const id of [...c.experienceIds, ...c.projectIds]) {
    const has = linesOfEntry(c, facts, id);
    const now = jobFirst(has, (l) => l, wanted);
    if (differs(now, has)) { next.bulletOverrides![id] = now; lines++; }
  }
  if (lines) done.push(`In ${lines === 1 ? 'one entry' : `${lines} entries`}, lines that name what the job asks for stand first.`);

  const changes: Suggested[] = [];
  const listed = new Set(c.skills.map(skillKey));
  for (const r of rows) if (r.place === 'have' && !listed.has(skillKey(r.skill))) { const s = skills.find((x) => skillKey(x) === skillKey(r.skill)) ?? r.skill; changes.push({ target: { kind: 'skill', skill: s }, old: '', now: s, reason: `${r.required ? 'The job asks for it' : 'The job would like it'}, and you have it in your profile.` }); }
  for (const o of others.filter((x) => x.type === 'project' || x.type === 'experience')) {
    const hit = asked([o.title, o.description, ...(o.bullets ?? [])].filter(Boolean).join('\n'), o.skills ?? []);
    if (hit.length) changes.push({ target: { kind: 'entry', list: o.type === 'project' ? 'projectIds' : 'experienceIds', entry: o.id, show: true }, old: '', now: [o.title, o.organization].filter(Boolean).join(', '), reason: `It is in your profile and shows ${listOf(hit)}, which the job asks for.` });
  }
  const hits = c.projectIds.map((id) => ({ id, n: asked(names(id)).length }));
  if (hits.length >= 3 && hits.some((h) => h.n)) for (const h of hits.filter((x) => !x.n)) changes.push({ target: { kind: 'entry', list: 'projectIds', entry: h.id, show: false }, old: facts.items[h.id]?.title ?? 'A project', now: '', reason: `It shows nothing that “${shorten(job.title, 60)}” asks for. It is left out only here and stays in your profile.` });
  return { content: next, done, changes, rows };
}
