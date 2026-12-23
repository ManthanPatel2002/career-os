import { describe, expect, it } from 'vitest';
import { buildResume, formatDate, sectionOrder, type ResumeContent, type ResumeFacts } from './resume';

import { skillName } from './skills';
const facts: ResumeFacts = { person: { fullName: 'Ada Fixture' }, items: { a: { type: 'experience', title: 'Cook', organization: 'Fixture Inn', startDate: '2020-03', current: true, bullets: ['Cooked.'] } } };
const content = (c: Partial<ResumeContent>): ResumeContent => ({ name: 'R', skills: [], experienceIds: [], projectIds: [], educationIds: [], ...c });
const build = (c: Partial<ResumeContent>, skills: string[]) => buildResume(content(c), facts, { confirmed: () => true, skills: skills.map((title) => ({ title })) });
const names = (r: ReturnType<typeof build>) => r.document.skills.flatMap((g) => g.items);

describe('building a resume', () => {
  it('prints a skill as the profile has it, never as a related one', () => {
    expect(names(build({ skills: ['GitHub Actions', 'Jenkins', 'React'] }, ['GitHub Actions', 'Jenkins', 'React']))).toEqual(expect.arrayContaining(['GitHub Actions', 'Jenkins', 'React']));
    // "Jenkins" is not in the profile. What is there is printed, not the other tool.
    expect(names(build({ skills: ['Jenkins'] }, ['GitHub Actions']))).toEqual(['GitHub Actions']);
    expect(names(build({ skills: ['reactjs', 'React'] }, ['React']))).toEqual(['React']);
  });
  it('leaves out and names a skill the profile does not have', () => {
    const r = build({ skills: ['Baking', 'Rocketry'] }, ['Baking']);
    expect(names(r)).toEqual(['Baking']);
    expect(r.leftOut.skills).toEqual(['Rocketry']);
  });
  it('own groups come first and hold only chosen skills', () => {
    const r = build({ skills: ['Baking', 'Icing'], skillGroups: [{ name: 'Kitchen', items: ['Icing', 'Frying'] }] }, ['Baking', 'Icing', 'Frying']);
    expect(r.document.skills[0]).toEqual({ category: 'Kitchen', items: ['Icing'] });
    expect(names(r)).not.toContain('Frying');
  });
  it('dates in every style and language', () => {
    expect(['long', 'short', 'number', 'year'].map((s) => formatDate('2020-03', s as 'long'))).toEqual(['March 2020', 'Mar 2020', '03/2020', '2020']);
    expect(formatDate('2020-03', 'long', 'de')).toBe('März 2020');
    expect(build({ experienceIds: ['a'], language: 'fr' }, []).document.experience[0]!.dates).toMatch(/2020 – aujourd'hui$/);
  });
  it('a hidden section stays in the resume and out of the page', () => {
    const c = content({ experienceIds: ['a'], hidden: ['experience'] });
    const r = build(c, []);
    expect(sectionOrder(r.document)).toEqual([]);
    expect(c.experienceIds).toEqual(['a']);
  });
});

describe('skillName', () => {
  it('tidies the spelling and never stores another skill', () => {
    expect(['reactjs', 'React', 'nodejs', 'k8s', 'postgres', 'JS'].map(skillName)).toEqual(['React.js', 'React.js', 'Node.js', 'Kubernetes', 'PostgreSQL', 'JavaScript']);
    for (const s of ['Jenkins', 'GitHub Actions', 'Laravel', 'PRINCE2', 'GitHub', 'PyTorch', 'Zendesk', 'Baking']) expect(skillName(s)).toBe(s);
  });
});
