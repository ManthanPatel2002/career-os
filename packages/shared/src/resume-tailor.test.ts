import { describe, expect, it } from 'vitest';
import { buildResume, tailorPlan } from './index';

describe('a resume for one job, by rules', () => {
  const facts: any = { person: {}, items: {
    e: { type: 'experience', title: 'Developer', bullets: ['Wrote manuals.', 'Built APIs with Node.js.'], skills: [] },
    p1: { type: 'project', title: 'Garden plan', bullets: ['Drew beds.'], skills: [] },
    p2: { type: 'project', title: 'Shop', bullets: ['Sells.'], skills: ['Redis'] },
    p3: { type: 'project', title: 'Diary', bullets: ['Notes.'], skills: [] },
  } };
  const content: any = { name: 'x', skills: ['Excel', 'Node.js'], experienceIds: ['e'], projectIds: ['p1', 'p2', 'p3'], educationIds: [] };
  const { document } = buildResume(content, facts, { confirmed: () => true, skills: [] } as any);
  const job: any = { title: 'Backend developer', requirements: { requiredSkills: ['Node.js', 'Kubernetes', 'Docker'], preferredSkills: ['Redis'] } };
  const r = tailorPlan({ content, facts, document, job, skills: ['Excel', 'Node.js', 'Redis', 'Docker'], unconfirmed: [], others: [{ id: 'p4', type: 'project', title: 'Images', skills: ['Docker'] }] });
  it('changes the order at once and nothing else', () => {
    expect(r.content.skills).toEqual(['Node.js', 'Excel']);
    expect(r.content.projectIds).toEqual(['p2', 'p1', 'p3']);
    expect(r.content.bulletOverrides).toEqual({ e: ['Built APIs with Node.js.', 'Wrote manuals.'] });
    expect(r.done).toHaveLength(3);
    expect(content.skills).toEqual(['Excel', 'Node.js']);
  });
  it('offers what you have, and to leave out what does not fit; a gap is never offered', () => {
    expect(r.changes.map((x) => [x.target.kind, x.now || x.old])).toEqual(expect.arrayContaining([['skill', 'Docker'], ['entry', 'Images'], ['entry', 'Garden plan'], ['entry', 'Diary']]));
    expect(JSON.stringify([r.content, r.changes])).not.toContain('Kubernetes');
    expect(r.rows.find((x) => x.skill === 'Kubernetes')?.place).toBe('gap');
  });
});
