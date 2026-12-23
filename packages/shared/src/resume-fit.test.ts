import { describe, expect, it } from 'vitest';
import { buildResume, checkFit, checkScores, extractRequirements, skillRows, taskRows, withIgnored, type ItemFacts, type ResumeContent, type ResumeFacts, withOwnSkills } from './index';

const role = (o: Partial<ItemFacts>): ItemFacts => ({ type: 'experience', title: 'Backend developer', organization: 'Example Ltd', startDate: '2021-01', endDate: '2023-12', bullets: ['Built payment APIs with Node.js for 40 shops.', 'Deployed services with Docker.'], verification: 'verified', ...o }) as ItemFacts;
const make = (o: Partial<ResumeContent> = {}, items: Record<string, ItemFacts> = { a: role({}) }) => {
  const facts: ResumeFacts = { person: { fullName: 'Ada Example', headline: 'Backend developer' }, items } as any;
  const content = { name: 'x', skills: ['Node.js', 'Docker'], experienceIds: Object.keys(items), projectIds: [], educationIds: [], ...o } as ResumeContent;
  return { facts, document: buildResume(content, facts, { confirmed: () => true, skills: content.skills.map((title) => ({ title })) }).document };
};
const job = (text: string, title = 'Senior Backend Developer') => ({ title, requirements: extractRequirements(title, text) });
const POST = 'Requirements:\n- 6+ years of experience\n- Node.js, PostgreSQL and Kubernetes\n- Bachelor degree\nNice to have:\n- Redis\nResponsibilities:\n- Build and maintain payment APIs for our shops\n- Mentor junior colleagues in weekly sessions';

describe('fit for a job', () => {
  it('each skill once: shown, "you have it", not confirmed, or a gap', () => {
    const rows = skillRows({ ...make(), job: { title: 'x', requirements: { requiredSkills: ['Node.js', 'node', 'PostgreSQL', 'Kubernetes'], preferredSkills: ['Redis', 'Node.js'] } }, skills: ['Postgres'], unconfirmed: ['Redis'] });
    expect(rows).toEqual([{ skill: 'Node.js', required: true, place: 'shown' }, { skill: 'PostgreSQL', required: true, place: 'have' }, { skill: 'Kubernetes', required: true, place: 'gap' }, { skill: 'Redis', required: false, place: 'unconfirmed' }]);
  });
  it('only a skill you have can be added at once; a gap says to leave it out', () => {
    const all = checkFit({ ...make(), job: job(POST), skills: ['Postgres'] });
    const f = all.flatMap((i) => i.findings);
    expect(f.find((x) => x.key === 'skill:postgresql')?.apply).toEqual({ kind: 'skill', skill: 'Postgres' });
    expect(f.find((x) => x.key === 'skill:kubernetes')).toMatchObject({ gap: true });
    expect(f.filter((x) => x.gap && x.apply)).toEqual([]);
    expect(f.map((x) => x.key)).toEqual(expect.arrayContaining(['skill:redis', 'years:less', 'degree']));
    expect(all.find((i) => i.key === 'wording')!.state).toBe('ok');
  });
  it('tasks are compared by their words', () => {
    const rows = taskRows(make().document, ['Build and maintain payment APIs for our shops', 'Mentor junior colleagues in weekly sessions']);
    expect(rows.map((r) => r.line)).toEqual(['Built payment APIs with Node.js for 40 shops.', null]);
  });
  it('repeating a keyword does not raise the score', () => {
    const j = job(POST);
    const once = checkScores(checkFit({ ...make(), job: j, skills: [] })).parts.fit;
    const often = checkScores(checkFit({ ...make({ summary: 'Node.js Node.js Node.js Docker Docker payment' }), job: j, skills: [] })).parts.fit;
    expect(often).toBe(once);
  });
  it('a nurse is checked the same way', () => {
    const items = { a: role({ title: 'Ward nurse', bullets: ['Dressed wounds and planned the rota for 24 people.'] }) };
    const all = checkFit({ ...make({ skills: ['Triage'] }, items), job: { title: 'Head Nurse', requirements: { requiredSkills: ['Triage', 'Wound care'], responsibilities: ['Plan the rota of the ward'], minYears: 2 } }, skills: ['Wound care'] });
    expect(all.filter((i) => i.findings.length).map((i) => i.key)).toEqual(['required']);
  });
  it('what you ignore with a reason counts as settled and stays visible', () => {
    const items = checkFit({ ...make(), job: job(POST), skills: ['PostgreSQL'] });
    const next = withIgnored(items, [{ key: 'degree', reason: 'I left it out on purpose' }]);
    const d = next.find((i) => i.key === 'degree')!;
    expect(d.state).toBe('ok');
    expect(d.findings[0]!.ignored).toBe('I left it out on purpose');
    expect(next.find((i) => i.key === 'required')!.state).not.toBe('ok');
  });
});

describe('skills in the words of the job', () => {
  it('finds your own skills of any profession, once, and knows what is only nice to have', () => {
    const r = withOwnSkills({ requiredSkills: ['SQL'], preferredSkills: [] }, 'Requirements\n- Wound care and SQL\nNice to have\n- Payroll\n- wound  care', ['Wound care', 'Payroll', 'SQL', 'Art', 'Care plans']);
    expect(r).toEqual({ requiredSkills: ['SQL', 'Wound care'], preferredSkills: ['Payroll'] });
  });
});
