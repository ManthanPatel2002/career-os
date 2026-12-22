import { describe, expect, it } from 'vitest';
import { annualPay, extractSalary, formatSalary, payFit } from './salary';

const usd = (min: number | null, max: number | null, period: string | null = 'year') => ({ min, max, currency: 'USD', period });

describe('reading stated pay', () => {
  // Formats seen in real postings.
  it.each([
    ['USD 144,200.00 - 288,400.00 per year', usd(144200, 288400)],
    ['$250000-300000 / year', usd(250000, 300000)],
    ['USD 140000-190000', usd(140000, 190000)],
    ['$35,3k- $52k', usd(35300, 52000)],
    ['$50-$75 /hour', usd(50, 75, 'hour')],
    ['$60 - $80', usd(60, 80, 'hour')],
    ['$65', usd(65, 65, 'hour')],
    ['OTE $25k - $35k', usd(25000, 35000)],
    ['$50-100k', usd(50000, 100000)],
    ['The base salary range is $120,000 - $150,000 plus bonus', usd(120000, 150000)],
    ['Salary up to $90k per year', usd(null, 90000)],
    ['Pay: $100k+ annually', usd(100000, null)],
    ['CTC 8 - 12 LPA', { min: 800000, max: 1200000, currency: 'INR', period: 'year' }],
    ['₹12,00,000 to ₹18,00,000 per annum', { min: 1200000, max: 1800000, currency: 'INR', period: 'year' }],
    ['₹40,000 - ₹60,000 per month', { min: 40000, max: 60000, currency: 'INR', period: 'month' }],
    ['£45,000 – £55,000', { min: 45000, max: 55000, currency: 'GBP', period: 'year' }],
    ['60.000 - 75.000 € per year', { min: 60000, max: 75000, currency: 'EUR', period: 'year' }],
    ['CA$90,000 to CA$110,000', { min: 90000, max: 110000, currency: 'CAD', period: 'year' }],
  ])('%s', (text, expected) => expect(extractSalary(text)).toEqual(expected));

  it.each(['Depends on Experience', '60 - 70', '140000 - 150000', 'We raised $20-30 million', 'Raised $50M in Series B', '$5,000 signing bonus', 'A $1,000 per year learning stipend', '3-5 years of experience, 401k', 'Budget of $500 - $1000', 'Manage $2M in revenue', 'Shift 9 to 5'])('ignores: %s', (text) =>
    expect(extractSalary(text)).toBeNull());

  it('leaves the period open when it is unclear', () => {
    expect(extractSalary('₹40,000 - ₹60,000')?.period).toBeNull();
    expect(extractSalary('$3000 - $4000')?.period).toBeNull();
  });
});

describe('comparing pay', () => {
  const s = (t: string) => extractSalary(t);
  it('compares only the same currency and a known period', () => {
    expect(payFit(s('$120k - $150k'), 100000, 'USD')).toMatchObject({ score: 1, compared: true });
    expect(payFit(s('$120k - $150k'), 140000, 'USD')).toMatchObject({ score: 0.85, compared: true, concern: null });
    expect(payFit(s('$120k - $150k'), 160000, 'USD')).toMatchObject({ score: 0.4, compared: true });
    expect(payFit(s('$50 - $60 per hour'), 300000, 'USD')).toMatchObject({ score: 0.1, compared: true });
    expect(payFit(s('$120k - $150k'), 1000000, 'INR')).toMatchObject({ score: 0.6, compared: false, concern: null });
    expect(payFit(s('$3000 - $4000'), 30000, 'USD').compared).toBe(false);
    expect(payFit(null, 100000, 'USD').detail).toBe('Pay not stated');
    expect(payFit(s('$120k - $150k'), null, 'USD').compared).toBe(false);
  });
  it('annualises and formats', () => {
    expect(annualPay({ min: 50, max: 75, currency: 'USD', period: 'hour' })).toEqual({ min: 104000, max: 156000 });
    expect(formatSalary({ min: 1200000, max: 1800000, currency: 'INR', period: 'year' })).toBe('INR 12,00,000–18,00,000 a year');
    expect(formatSalary({ min: 50, max: 75, currency: 'USD', period: 'hour' })).toBe('USD 50–75 an hour');
  });
});
