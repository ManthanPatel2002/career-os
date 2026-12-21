import { describe, expect, it } from 'vitest';
import { recommendationFor } from './index';
describe('recommendation bands', () => {
  it('maps scores to bands deterministically', () => {
    expect(recommendationFor(85)?.key).toBe('excellent');
    expect(recommendationFor(65)?.key).toBe('strong');
    expect(recommendationFor(50)?.key).toBe('possible');
    expect(recommendationFor(40)?.key).toBe('low');
    expect(recommendationFor(10)?.key).toBe('not_recommended');
    expect(recommendationFor(null)).toBeNull();
  });
});
