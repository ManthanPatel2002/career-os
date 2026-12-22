/**
 * Pay: read a stated salary and compare it with what the user expects.
 * Nothing is guessed: currencies are never converted, and pay without a clear period is not compared.
 */
export type PayPeriod = 'year' | 'month' | 'week' | 'day' | 'hour';
export interface Salary {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: PayPeriod | null;
}

const CUR = '(?:(?:US|CA|C|AU|A|NZ|HK|SG|S)?\\$|€|£|₹|\\b(?:USD|EUR|GBP|INR|CAD|AUD|NZD|SGD|HKD|CHF|AED|SEK|NOK|DKK|PLN|JPY|ZAR|BRL)\\b|\\bRs\\.?)';
const NUM = '\\d(?:[\\d,.]*\\d)?';
const UNIT = '(?:k|lpa|l\\.p\\.a\\.?|lakhs?|lacs?|crores?|cr|million|billion|mm|bn|m|b)(?![a-z])';
const RANGE = new RegExp(`(${CUR})?\\s*(${NUM})\\s*(${UNIT})?\\s*(${CUR})?\\s*(?:-|–|—|\\bto\\b)\\s*(${CUR})?\\s*(${NUM})\\s*(${UNIT})?\\s*(${CUR})?`, 'gi');
const SINGLE = new RegExp(`(${CUR})\\s*(${NUM})\\s*(${UNIT})?(\\+)?|(${NUM})\\s*(${UNIT})?(\\+)?\\s*(${CUR}|(?=lpa))`, 'gi');

const PERIODS: Array<[PayPeriod, RegExp]> = [
  ['year', /\b(?:years?|yrs?|yearly|annum|annual(?:ly|ized)?|p\.?\s?a\b)/i],
  ['month', /\b(?:months?|monthly|mo)\b/i],
  ['week', /\b(?:weeks?|weekly|wk)\b/i],
  ['day', /\b(?:days?|daily)\b/i],
  ['hour', /\b(?:hours?|hourly|hrs?)\b|\/\s*h\b/i],
];
/** Money that is not pay. */
const NOT_PAY_BEFORE = /\b(?:rais(?:ed|ing)|funding|revenue|valuation|valued at|bonus|stipend|allowance|reimburse\w*|budget|invest\w*|savings?|arr|worth)\b[^.\n]{0,14}$/i;
const NOT_PAY_AFTER = /^\s*(?:in |of |a |per )?(?:annual |year(?:ly)? |sign(?:ing|-on) |referral |learning )*(?:bonus|stipend|allowance|reimburse\w*|funding|revenue|arr|valuation|credits?|budget)\b/i;
const PAY_BEFORE = /\b(?:salary|compensation|pay|ctc|wage|rate|remuneration|package|ote)\b[^.\n]{0,20}$/i;

function currencyOf(raw?: string): string | null {
  if (!raw) return null;
  const s = raw.toUpperCase();
  if (s === '€') return 'EUR';
  if (s === '£') return 'GBP';
  if (s === '₹' || s.startsWith('RS')) return 'INR';
  if (s.endsWith('$')) return { '': 'USD', US: 'USD', CA: 'CAD', C: 'CAD', AU: 'AUD', A: 'AUD', NZ: 'NZD', HK: 'HKD', SG: 'SGD', S: 'SGD' }[s.slice(0, -1)] ?? 'USD';
  return s;
}

/** "144,200.00", "12,00,000", "80.000" and "35,3" (decimal comma). */
function toNumber(raw: string): number {
  if (/^\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d+)?$/.test(raw)) return Number(raw.replace(/,/g, ''));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(raw)) return Number(raw.replace(/\./g, '').replace(',', '.'));
  if (/^\d+,\d{1,2}$/.test(raw)) return Number(raw.replace(',', '.'));
  return Number(raw.replace(/,/g, ''));
}

/** Multiplier for a unit; null when the amount is too large to be pay (millions). */
function multiplier(unit?: string): number | null {
  const u = (unit ?? '').toLowerCase();
  if (!u) return 1;
  if (u === 'k') return 1000;
  if (/^(l|lac)/.test(u)) return 100_000;
  if (/^cr/.test(u)) return 10_000_000;
  return null;
}
const isIndian = (unit?: string) => !!unit && /^(l|cr)/i.test(unit);

function periodOf(before: string, after: string, max: number, currency: string, indianUnit: boolean): PayPeriod | null {
  const first = PERIODS.map(([p, re]) => ({ p, at: after.search(re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at)[0];
  if (first) return first.p;
  const lead = PERIODS.find(([, re]) => re.test(before));
  if (lead) return lead[0];
  if (indianUnit) return 'year';
  if (currency === 'INR') return max >= 200_000 ? 'year' : null;
  // An amount this small is an hourly rate and one this large a yearly salary; anything between is left open.
  return max < 500 ? 'hour' : max >= 10_000 ? 'year' : null;
}

/** The first stated pay in the text, or null. */
export function extractSalary(text: string): Salary | null {
  for (const m of text.matchAll(RANGE)) {
    const [all, c1, n1, u1, c2, c3, n2, u2, c4] = m;
    const indian = isIndian(u1) || isIndian(u2);
    const currency = currencyOf(c1 ?? c2 ?? c3 ?? c4) ?? (indian ? 'INR' : null);
    if (!currency) continue;
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const after = text.slice(m.index + all.length, m.index + all.length + 30).split('\n')[0];
    if (NOT_PAY_BEFORE.test(before) || NOT_PAY_AFTER.test(after)) continue;
    const k2 = multiplier(u2);
    // "50-100k" and "8 - 12 LPA": the unit belongs to both numbers.
    const k1 = u1 ? multiplier(u1) : k2 !== null && toNumber(n1) <= toNumber(n2) ? k2 : 1;
    if (k1 === null || k2 === null) continue;
    const min = Math.round(toNumber(n1) * k1 * 100) / 100;
    const max = Math.round(toNumber(n2) * k2 * 100) / 100;
    if (!(min >= 0) || !(max >= 5) || min > max) continue;
    return { min, max, currency, period: periodOf(before, after, max, currency, indian) };
  }
  for (const m of text.matchAll(SINGLE)) {
    const all = m[0];
    const [cur, num, unit, plus] = m[1] ? [m[1], m[2], m[3], m[4]] : [m[8], m[5], m[6], m[7]];
    const k = multiplier(unit);
    const currency = currencyOf(cur) ?? (isIndian(unit) ? 'INR' : null);
    if (!currency || k === null) continue;
    const before = text.slice(Math.max(0, m.index - 40), m.index).split('\n').pop()!;
    const after = text.slice(m.index + all.length, m.index + all.length + 30).split('\n')[0];
    if (NOT_PAY_BEFORE.test(before) || NOT_PAY_AFTER.test(after)) continue;
    const near = after.slice(0, 16);
    const alone = !before.trim() && !after.trim();
    const saysPay = PAY_BEFORE.test(before) || /^\s*(?:\/|per\b|an?\b|p\.?a\b|hourly|monthly|yearly|annually)/i.test(near);
    if (!alone && !saysPay) continue;
    const v = Math.round(toNumber(num) * k * 100) / 100;
    if (!(v >= 5)) continue;
    const upTo = /\b(?:up to|maximum|max)\s*$/i.test(before);
    const from = !!plus || /\b(?:from|starting (?:at|from)|minimum|min|at least)\s*$/i.test(before);
    return { min: upTo ? null : v, max: from ? null : v, currency, period: periodOf(before, after, v, currency, isIndian(unit)) };
  }
  return null;
}

const PER_YEAR: Record<PayPeriod, number> = { year: 1, month: 12, week: 52, day: 260, hour: 2080 };

/** Pay per year for a full-time year, or null when the period is unknown. */
export function annualPay(s: Salary | null | undefined): { min: number | null; max: number | null } | null {
  if (!s?.period || (s.min == null && s.max == null)) return null;
  const k = PER_YEAR[s.period];
  return { min: s.min == null ? null : s.min * k, max: s.max == null ? null : s.max * k };
}

const amount = (n: number, currency: string | null) => n.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', { maximumFractionDigits: 2 });
export function formatSalary(s: Salary): string {
  const range = s.min != null && s.max != null ? (s.min === s.max ? amount(s.min, s.currency) : `${amount(s.min, s.currency)}–${amount(s.max, s.currency)}`) : s.max != null ? `up to ${amount(s.max, s.currency)}` : `from ${amount(s.min ?? 0, s.currency)}`;
  return `${s.currency ?? ''} ${range}${s.period ? ` a ${s.period}`.replace('a hour', 'an hour') : ''}`.trim();
}

/** The pay someone expects, in words, or null when none is recorded. Expectations are saved per year. */
export function annualRange(p: { expectedSalaryMin?: number | null; expectedSalaryMax?: number | null; salaryCurrency?: string | null }): string | null {
  if (!p.expectedSalaryMin && !p.expectedSalaryMax) return null;
  return formatSalary({ min: p.expectedSalaryMin || null, max: p.expectedSalaryMax || null, currency: p.salaryCurrency || null, period: 'year' });
}

export interface PayFit {
  /** 0–1. Unknown pay scores 0.6, so it neither helps nor hurts much. */
  score: number;
  detail: string;
  /** Set when the pay could be compared. */
  compared: boolean;
  concern: string | null;
}

export function payFit(s: Salary | null | undefined, expectedMin: number | null | undefined, currency: string | null | undefined): PayFit {
  const unknown = (detail: string): PayFit => ({ score: 0.6, detail, compared: false, concern: null });
  if (!s || (s.min == null && s.max == null)) return unknown('Pay not stated');
  if (!expectedMin) return unknown(`${formatSalary(s)}. Set your expected pay in Career Profile to compare`);
  if (!currency || s.currency !== currency) return unknown(`${formatSalary(s)}. Not compared: your expectation is in ${currency ?? 'no currency'}`);
  const year = annualPay(s);
  if (!year) return unknown(`${formatSalary(s)}. Not compared: the period is not stated`);
  const note = s.period === 'year' ? '' : ' (as a full-time year)';
  const expected = `${currency} ${amount(expectedMin, currency)}`;
  if (year.min != null && year.min >= expectedMin) return { score: 1, detail: `${formatSalary(s)} meets your minimum${note}`, compared: true, concern: null };
  if (year.max == null) return unknown(`${formatSalary(s)}. The top of the range is not stated`);
  if (year.max >= expectedMin) return { score: 0.85, detail: `${formatSalary(s)} reaches your minimum at the top of the range${note}`, compared: true, concern: null };
  const close = year.max >= expectedMin * 0.85;
  return { score: close ? 0.4 : 0.1, detail: `${formatSalary(s)} is below your minimum of ${expected}${note}`, compared: true, concern: `Stated pay (${formatSalary(s)}) is below your expected minimum of ${expected} a year.` };
}
