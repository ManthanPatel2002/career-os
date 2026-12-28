import { describe, expect, it } from 'vitest';
import * as shared from './index';
import { computeMatch, extractRequirements, type MatchJobInput, type MatchProfileInput } from './index';

/** Faults 1 and 2 of docs/AI_RESEARCHER_PLAN.md. All persons and companies are invented. */
const profile: MatchProfileInput = {
  skills: ['React.js', 'Node.js', 'TypeScript', 'MongoDB'].map((name) => ({ name, evidenceCount: 2, verified: true })),
  totalYears: 4, seniority: 'mid', experienceTexts: [{ id: 'e1', label: 'FIXTURE Works', text: 'Built REST APIs with Node.js and React interfaces' }],
  projects: [{ id: 'p1', name: 'FIXTURE shop', text: 'A shop with React and Node.js', skills: ['React.js', 'Node.js'] }],
  preferredTiers: [1, 2, 3, 4, 5, 6], preferredWorkModes: ['remote', 'hybrid', 'onsite'], hasDegree: true, certifications: [], targetTitles: ['React Developer'],
};
const listing = (title: string, description: string, more: Partial<MatchJobInput> = {}): MatchJobInput => ({ title, description, locationTier: 0, workMode: 'unknown', indiaEligible: false, requirements: extractRequirements(title, description), ...more });
/** The rule for formal listings. Before the repair there was none, and every part got a middle value. */
const score = (j: MatchJobInput, company: string | null = null) => ('matchListing' in shared ? (shared as any).matchListing(profile, { ...j, company }) : computeMatch(profile, j));

describe('fault 1: words in a job title are not requirements', () => {
  it('gives no skill points for skills that stand only in the title', () => {
    const r = extractRequirements('React and Node.js Developer', 'We are hiring.');
    expect(r.requiredSkills).toEqual([]);
    expect((r as any).titleSkills).toEqual(expect.arrayContaining(['React.js', 'Node.js']));
    const m = score(listing('React and Node.js Developer', 'We are hiring.'));
    expect(m.matchedSkills).toEqual([]);
    expect(m.factors.find((f: any) => f.key === 'skills')!.points).toBe(0);
  });
  it('still counts a skill that the text itself asks for', () => {
    expect(extractRequirements('React Developer', 'You have worked with React and TypeScript.').requiredSkills).toEqual(expect.arrayContaining(['React.js', 'TypeScript']));
  });
});

describe('fault 2: a listing that says almost nothing has no score', () => {
  it('gives none instead of 44', () => {
    expect(score(listing('Developer', 'We are hiring.')).score).toBeNull();
  });
  it('gives none when only role, company and place are known: that says nothing about the work', () => {
    const m = score(listing('Developer', 'We are hiring.', { locationTier: 1, workMode: 'remote' }), 'FIXTURE GmbH');
    expect(m.score).toBeNull();
    expect(m.known.missing).toContain('skills');
  });
  it('counts years alone only for the work you do; otherwise they would fit everybody with that experience', () => {
    const m = score(listing('Service Engineer', 'This role is for one of our clients\n\nMin Experience: 2+ years\nLocation: India\nJobType: full-time', { locationTier: 4, workMode: 'onsite' }), 'FIXTURE GmbH');
    expect(m.known.facts).toContain('years');
    expect(m.score).toBeNull();
    expect(score(listing('Senior React Engineer', 'Min Experience: 3+ years', { locationTier: 4, workMode: 'onsite' }), 'FIXTURE GmbH').score).toBeGreaterThan(50);
  });
  it('gives a part that is not mentioned no points and no weight', () => {
    const m = score(listing('React Developer', 'Requirements:\n- React, Node.js, TypeScript, MongoDB\n- 3+ years of experience', { locationTier: 1, workMode: 'remote' }), 'FIXTURE GmbH');
    const pay = m.factors.find((f: any) => f.key === 'compensation');
    expect([pay.weight, pay.points]).toEqual([0, 0]);
    expect(pay.detail).toBe('The listing does not say');
    expect(m.factors.reduce((n: number, f: any) => n + f.weight, 0)).toBeCloseTo(100, 0);
    expect(m.score).toBeGreaterThan(60);
  });
});
