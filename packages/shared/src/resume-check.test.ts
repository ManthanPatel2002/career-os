import { describe, expect, it } from 'vitest';
import { buildResume, type ItemFacts, type ResumeContent } from './resume';
import { checkContent, checkScores, stepsDone } from './resume-check';

const now = new Date('2026-12-23T00:00:00Z');
const c = (o: Partial<ResumeContent> = {}): ResumeContent => ({ name: 'R', template: 'minimalist', skills: ['Care'], experienceIds: ['a', 'b'], projectIds: [], educationIds: ['e'], ...o });
const role = (o: Partial<ItemFacts>): ItemFacts => ({ type: 'experience', title: 'Nurse', organization: 'City Hospital', startDate: '2020-01', endDate: '2022-01', bullets: ['Cut waiting time.', 'Planned the rota.'], verification: 'user', ...o });
const run = (items: Record<string, ItemFacts>, content = c(), person: any = { fullName: 'Ada Example', headline: 'Nurse', email: 'ada@example.com', phone: '+1', location: 'Rome', summary: 'Nurse with six years in intensive care, two of them as the person who plans the rota and trains new colleagues.' }) => {
  const facts = { person, items: { e: { type: 'education', title: 'Diploma', verification: 'user' }, ...items } };
  const { document, leftOut } = buildResume(content, facts, { confirmed: (_, f) => f.verification === 'user', skills: [{ title: 'Care' }] });
  const list = checkContent({ document, content, facts, leftOut, now });
  return { list, keys: list.flatMap((i) => i.findings.map((f) => f.key)), document };
};

describe('content rules', () => {
  it('finds nothing in a resume that is in order', () => {
    const { list } = run({ a: role({}), b: role({ title: 'Head nurse', startDate: '2022-02', endDate: null, current: true, bullets: ['Trained 12 colleagues.', 'Led the night shift.'] }) });
    expect(list.filter((i) => i.state !== 'ok')).toEqual([]);
    expect(checkScores(list)).toEqual({ parts: { content: 100 }, total: 100 });
  });
  it('gaps and overlaps; a part-time job may overlap', () => {
    const two = (o: Partial<ItemFacts>) => run({ a: role({}), b: role({ title: 'B', ...o }) }).keys.filter((k) => /gap|overlap/.test(k));
    expect(two({ startDate: '2022-08', endDate: '2023-01' })).toEqual([]);
    expect(two({ startDate: '2022-09', endDate: '2023-01' })).toEqual(['gap:b']);
    expect(two({ startDate: '2021-06', endDate: '2023-01' })).toEqual(['overlap:b']);
    expect(two({ startDate: '2021-06', endDate: '2023-01', employmentType: 'part_time' })).toEqual([]);
  });
  it('names what is missing, with the step where it is repaired', () => {
    const { list } = run({ a: role({ organization: null, startDate: null, bullets: [] }), b: role({ verification: 'extracted' }) }, c({ skills: [] }), { headline: null });
    const f = (k: string) => list.flatMap((i) => i.findings).find((x) => x.key === k)?.place?.step;
    expect([f('contact:name'), f('contact:email'), f('summary:missing'), f('role:a:company'), f('role:a:lines'), f('date:a:start'), f('section:skills'), f('left-out:b')]).toEqual([2, 2, 3, 4, 4, 4, 5, 4]);
    expect(checkScores(list).parts.content).toBeLessThan(60);
  });
  it('repeating a keyword is a warning and never raises the score', () => {
    const one = run({ a: role({}), b: role({ title: 'B', startDate: '2022-02', endDate: '2024-01', bullets: ['Led the ward.', 'Taught two students.'] }) });
    const many = run({ a: role({ bullets: ['Care care care care care.', 'Improved care, care and care.'] }), b: role({ title: 'B', startDate: '2022-02', endDate: '2024-01', bullets: ['Led care and care.', 'Taught care, care, care.'] }) });
    expect(many.keys).toContain('stuffed:care');
    expect(checkScores(many.list).total!).toBeLessThan(checkScores(one.list).total!);
  });
  it('style words are only looked for in English', () => {
    const de = run({ a: role({ bullets: ['Responsible for the ward.', 'Did it.'] }), b: role({ title: 'B', startDate: '2022-02', endDate: '2024-01' }) }, c({ language: 'de' }));
    expect(de.keys.filter((k) => k.startsWith('weak'))).toEqual([]);
  });
  it('steps: a section that is switched off counts as done', () => {
    const { document } = run({ a: role({}), b: role({}) });
    expect(stepsDone(document, c())).toEqual([true, true, true, true, true, false, true, false, false, true]);
    expect(stepsDone(document, c({ hidden: ['projects', 'certifications', 'award'] })).every(Boolean)).toBe(true);
  });
});
