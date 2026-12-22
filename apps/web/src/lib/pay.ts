const money = (n: number, currency: string) => new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, maximumFractionDigits: 0, currencyDisplay: 'narrowSymbol' }).format(n);
const lakh = (n: number) => String(Number((n / 100_000).toFixed(1)));

/** Yearly pay the way people say it: "₹12–15 LPA" in India, "$80,000–$100,000 a year" elsewhere. */
export function payText(min: number | null | undefined, max: number | null | undefined, currency = 'INR'): string | null {
  const [a, b] = [min || null, max || null];
  if (a == null && b == null) return null;
  const lpa = currency === 'INR' && (a ?? b)! >= 100_000;
  const one = (n: number) => (lpa ? `₹${lakh(n)}` : money(n, currency));
  const text = a != null && b != null && a !== b ? `${one(a)}–${lpa ? lakh(b) : one(b)}` : a != null ? (b === a ? one(a) : `from ${one(a)}`) : `up to ${one(b!)}`;
  return `${text} ${lpa ? 'LPA' : 'a year'}`;
}

export const rateText = (n: number | null | undefined, currency = 'INR') => (n ? `${money(n, currency)} / hour` : null);
