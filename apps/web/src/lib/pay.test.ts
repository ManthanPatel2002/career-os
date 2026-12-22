import { describe, expect, it } from 'vitest';
import { payText, rateText } from './pay';

describe('pay', () => {
  it('is written the way people say it in their country', () => {
    expect(payText(1_200_000, 1_500_000, 'INR')).toBe('₹12–15 LPA');
    expect(payText(1_250_000, null, 'INR')).toBe('from ₹12.5 LPA');
    expect(payText(80_000, 100_000, 'USD')).toBe('$80,000–$100,000 a year');
    expect(payText(null, 45_000, 'GBP')).toBe('up to £45,000 a year');
    expect(payText(45_000, 45_000, 'EUR')).toBe('€45,000 a year');
  });
  it('says nothing where nothing is known', () => {
    expect(payText(null, null)).toBeNull();
    expect(payText(0, 0)).toBeNull();
    expect(rateText(null)).toBeNull();
    expect(rateText(40, 'GBP')).toBe('£40 / hour');
  });
});
