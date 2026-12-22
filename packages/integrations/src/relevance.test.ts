import { describe, expect, it } from 'vitest';
import { keywords, titleRelevant } from './adapters';

describe('relevance follows the target titles (not only software)', () => {
  it('software targets keep the developer filter and stack keywords', () => {
    const t = ['Full Stack Engineer', 'Node.js Developer'];
    expect(titleRelevant('Senior React Developer', t)).toBe(true);
    expect(titleRelevant('Account Executive', t)).toBe(false);
    expect(keywords(t)).toEqual(expect.arrayContaining(['full stack', 'node']));
    expect(titleRelevant('Backend Engineer')).toBe(true); // no targets: previous behaviour
  });
  it('a designer keeps design roles and searches by their own titles', () => {
    const t = ['UX Designer', 'Product Designer'];
    expect(titleRelevant('Senior Product Designer', t)).toBe(true);
    expect(titleRelevant('UX Researcher', t)).toBe(true);
    expect(titleRelevant('Backend Engineer', t)).toBe(false);
    expect(keywords(t)).toEqual(['ux designer', 'product designer']);
  });
  it('an accountant keeps finance roles', () => {
    expect(titleRelevant('Senior Accountant (Remote)', ['Accountant'])).toBe(true);
    expect(titleRelevant('Financial Controller', ['Accountant'])).toBe(true);
    expect(titleRelevant('React Developer', ['Accountant'])).toBe(false);
  });
});
