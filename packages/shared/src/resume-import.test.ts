import { describe, expect, it } from 'vitest';
import { compareImport, fitParsed, importDoubts, namedSkills, parsedResumeSchema, skillName } from './index';

const job = (o: object) => ({ title: 'Teacher', organization: 'Example School', location: null, startDate: '2020-02', endDate: null, current: true, bullets: ['Taught maths.'], ...o });
const read = (o: object) => fitParsed({ fullName: 'Ada Example', experiences: [], skills: [], ...o });

describe('what was read from a file', () => {
  it('names what is doubtful, with its place', () => {
    const d = importDoubts(read({ fullName: 'Resume2024', phone: '12345', experiences: [job({}), job({ organization: null, startDate: '2019', endDate: '2017-04', current: false }), job({ startDate: null, current: false, bullets: [] })], extras: [{ kind: 'language', title: 'Hindi' }] }), new Date('2026-01-01'));
    expect(d['experiences.0']).toBeUndefined();
    expect(d['experiences.1']).toEqual(['No employer was found.', 'It ends before it starts.', 'Only the year was found, not the month.']);
    expect(d['experiences.2']).toEqual(['No lines were found for this role.', 'No dates were found.']);
    expect(d['extras.0']).toEqual(['No level was found.']);
    expect(Object.keys(d)).toEqual(expect.arrayContaining(['fullName', 'phone']));
  });
  it('compares with the profile: same, different by field, new; an empty value is no difference', () => {
    const items = [
      { _id: 'a', type: 'experience', title: 'Teacher', organization: 'Example School', startDate: '2020-02', current: true, bullets: ['Taught maths.'], verification: 'verified' },
      { _id: 'b', type: 'experience', title: 'Tutor', organization: 'Example Club', startDate: '2018-01', endDate: '2019-01', bullets: [], verification: 'extracted' },
      { _id: 'c', type: 'skill', title: 'CI/CD' },
    ];
    const p = read({ headline: 'Maths teacher', email: 'ADA@example.com', experiences: [job({ startDate: '2020' }), job({ title: 'Senior tutor', organization: 'Example Club', startDate: '2018-01', endDate: '2019-06', current: false, bullets: ['Helped 9 pupils.'] }), job({ title: 'Driver', organization: 'Example Cabs' })], skills: [{ name: 'Jenkins' }, { name: 'ci/cd' }] });
    const c = compareImport(p, { headline: 'Teacher', email: 'ada@example.com', fieldVerification: { headline: 'user' } }, items, (s) => skillName(s).toLowerCase());
    expect(c.fields.headline).toEqual({ state: 'different', current: 'Teacher', confirmed: true });
    expect(c.fields.email!.state).toBe('same');
    expect(c.fields.fullName!.state).toBe('new');
    expect(c.entries['experiences.0']).toMatchObject({ state: 'same', id: 'a', confirmed: true });
    expect(c.entries['experiences.1']).toMatchObject({ state: 'different', id: 'b', confirmed: false });
    expect(c.entries['experiences.1']!.fields.map((f) => [f.field, f.old, f.now])).toEqual([['title', 'Tutor', 'Senior tutor'], ['endDate', '2019-01', '2019-06'], ['bullets', null, 'Helped 9 pupils.']]);
    expect(c.entries['experiences.2']!.state).toBe('new');
    expect(c.skills).toEqual({ Jenkins: 'new', 'ci/cd': 'same' });
  });
  it('two roles with one title are kept apart by their dates', () => {
    const items = [{ _id: 'a', type: 'experience', title: 'Nurse', organization: 'X', startDate: '2015-01', endDate: '2016-01' }, { _id: 'b', type: 'experience', title: 'Nurse', organization: 'X', startDate: '2020-01', endDate: '2021-01' }];
    const c = compareImport(read({ experiences: [job({ title: 'Nurse', organization: 'X', startDate: '2020-01' })] }), {}, items, (s) => s);
    expect(c.entries['experiences.0']!.id).toBe('b');
  });
  it('cuts what is too long, and what comes out can be sent back', () => {
    const p = fitParsed({ fullName: 'x'.repeat(500), experiences: [{ title: 'y'.repeat(900), startDate: 'soon', bullets: ['z'.repeat(5000)] }, { title: ' ' }, null], skills: [{ name: '' }, { name: 'React' }] });
    expect(p.experiences).toHaveLength(1);
    expect(p.experiences[0]).toMatchObject({ startDate: null });
    expect(parsedResumeSchema.parse(p)).toEqual(p);
  });
  it('a skill keeps the name the text uses', () => {
    const s = namedSkills('Built pipelines with Jenkins and GitHub Actions. Used reactjs and k8s. Deployment to production. We excel at sales. React Native app.');
    expect(s).toEqual(expect.arrayContaining(['Jenkins', 'GitHub Actions', 'React.js', 'Kubernetes']));
    for (const no of ['CI/CD', 'Microsoft Excel', 'Deployment']) expect(s).not.toContain(no);
  });
});
