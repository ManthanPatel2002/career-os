import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Estimate } from './freelance-proposal';

const text = (total: number | null, currency: string | null) => render(<Estimate total={total} currency={currency} />).container.textContent;

describe('the total of a proposal', () => {
  it('shows a price that was saved without a currency, and says what is missing', () => {
    expect(text(1000, null)).toBe('1,000 no currency chosen');
    expect(text(0, null)).toBe('0 no currency chosen');
  });
  it('shows the amount with its currency, and “not set” only without a price', () => {
    expect(text(2000, 'EUR')).toBe('EUR 2,000.00');
    expect(text(null, 'EUR')).toBe('not set');
  });
});
