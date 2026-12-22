import { describe, expect, it } from 'vitest';
import { keywordMatch, textOf } from './keywords';

describe('keyword match', () => {
  const resume = { summary: 'Ward nurse with React hobby', experience: [{ id: 'node', bullets: ['Built a tool with NodeJS'], url: 'https://docker.example' }] };
  it('reads nested text but not ids and links', () => {
    expect(textOf(resume)).toBe('Ward nurse with React hobby\nBuilt a tool with NodeJS');
  });
  it('knows other names of a skill and counts each skill once', () => {
    const m = keywordMatch(resume, ['React.js', 'react', 'Node.js', 'Docker']);
    expect(m.missing).toEqual(['Docker']);
    expect(m.total).toBe(3);
    expect(m.pct).toBe(67);
  });
  it('gives no number when the post names no skill', () => expect(keywordMatch(resume, []).pct).toBeNull());
  it('finds skills outside the built-in list as whole words', () => {
    expect(keywordMatch('Wound care and triage', ['Wound care', 'Tri']).found).toEqual(['Wound care']);
  });
});
