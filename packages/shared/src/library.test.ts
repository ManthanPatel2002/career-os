import { describe, expect, it } from 'vitest';
import { DOCUMENT_CATEGORIES, LIBRARY_GROUPS, LIBRARY_GROUP_OF, snippet, textsOf } from './index';

describe('documents list', () => {
  it('every kind of upload has a group', () => {
    for (const c of DOCUMENT_CATEGORIES) expect(Object.keys(LIBRARY_GROUPS)).toContain(LIBRARY_GROUP_OF[c]);
  });
  it('shows the words around a hit', () => {
    expect(snippet('one two three four', 'THREE', 4)).toBe('…two three fou…');
    expect(snippet('split\nover  lines', 'split over lines')).toBe('split over lines');
    expect(snippet('nothing here', 'absent')).toBeNull();
    expect(snippet('a.c abc', 'a.c')).toBe('a.c abc');
  });
  it('collects texts without ids', () => {
    expect(textsOf({ _id: 'x1', jobId: 'x2', answers: [{ question: 'Why?', answer: 'Because' }], n: 3, at: new Date() })).toBe('Why?\nBecause');
  });
});
