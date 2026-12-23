import { describe, expect, it } from 'vitest';
import { LETTER_TONES, checkedLetter, letterFromFacts, letterTone, type LetterFacts, type LetterTone } from './index';

const F: LetterFacts = {
  name: 'Mira Example', headline: 'Nurse', years: 7.9, role: { title: 'Head nurse', organization: 'Lake Clinic', current: true }, job: { title: 'Ward manager', company: 'Hill Hospital' },
  skills: ['Wound care', 'Excel'], missing: ['SQL'], work: [{ title: 'New rota', line: 'Planned the rota for 24 people.' }],
};
const tones = Object.keys(LETTER_TONES) as LetterTone[];

describe('letters', () => {
  it('four tones, four different letters, the same facts, nothing else', () => {
    const all = tones.map((t) => letterFromFacts(F, t));
    expect(new Set(all).size).toBe(4);
    for (const x of all) {
      for (const w of ['Ward manager', 'Hill Hospital', '7 years', 'Head nurse at Lake Clinic', 'Wound care', 'Planned the rota for 24 people', 'SQL', 'Mira Example']) expect(x).toContain(w);
      expect(x.match(/\d+/g)!.sort()).toEqual(['24', '7']);
      expect(x).not.toMatch(/undefined|null|\s,|\[|\.\./);
    }
    expect(letterFromFacts(F, 'concise').length).toBeLessThan(letterFromFacts(F, 'professional').length);
  });
  it('a missing fact leaves its sentence out', () => {
    for (const t of tones) {
      const x = letterFromFacts({ years: 0, job: { title: 'Baker' }, skills: [], missing: [], work: [] }, t);
      expect(x).toContain('Baker');
      expect(x).not.toMatch(/undefined|null|0 years|experience|\s,| at /);
    }
  });
  it('the old tone names still work', () => {
    expect([letterTone('warm'), letterTone('concise'), letterTone('x'), letterTone()]).toEqual(['personal', 'concise', 'professional', 'professional']);
  });
  it('a sentence of a model with a claim that nothing backs is taken out; an openly named gap stays', () => {
    const own = { all: 'Head nurse at Lake Clinic. Planned the rota for 24 people. 7 years', skills: ['Wound care'], job: { title: 'Ward manager', company: 'Hill Hospital', text: 'In Bristol. 10 years of experience, SQL and Kubernetes.' } };
    const r = checkedLetter('Dear Hiring Team at Hill Hospital,\n\nI planned the rota for 24 people. I have 10 years of experience. I know Kubernetes well. I cut costs by 40%. Your ward in Bristol interests me. I have not yet worked with SQL.\n\nSincerely,\nMira Example', own);
    expect(r.text).toBe('Dear Hiring Team at Hill Hospital,\n\nI planned the rota for 24 people. Your ward in Bristol interests me. I have not yet worked with SQL.\n\nSincerely,\nMira Example');
    expect(r.left.map((x) => x.sentence)).toEqual(['I have 10 years of experience.', 'I know Kubernetes well.', 'I cut costs by 40%.']);
  });
});
