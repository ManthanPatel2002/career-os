/** Takes the phone number and pay figures out of a text before it goes to an AI model. */

export interface PrivateFacts {
  phone?: string | null;
  /** Current and expected pay from the profile. */
  amounts?: Array<number | null | undefined>;
}

const SEP = '[\\s().,/-]*';
const digits = (s: string) => s.replace(/\D/g, '');
/** A long number as a person writes a phone number. Not a date, a year range, an id or a price. */
const PHONE = /(?<![\w:/.#-])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,5}\)[\s.-]?)?\d{2,5}(?:[\s.-]?\d{2,5}){1,4}(?![\w/]|[.,]\d)/g;
const PAY = /\b((?:current|expected|present|last|desired|annual|my)\s+(?:ctc|salary|compensation|pay|package|rate)\b[^\d\n]{0,24})(\d[\d.,]*(?:\s*(?:-|–|to)\s*\d[\d.,]*)?(?:\s?(?:lpa|lakhs?|lacs?|crores?|cr|k|per (?:month|year|annum|hour)|p\.?a\.?)\b)?)/gi;

function looksLikePhone(s: string): boolean {
  const n = digits(s).length;
  if (n < 10 || n > 15) return false;
  // 2019-2021 2022-2024, or 2024-05-01 2025: years and dates.
  if (/^(?:(?:19|20)\d{2}[\s.-]?){2,}$/.test(s) || /\b(?:19|20)\d{2}-\d{2}-\d{2}\b/.test(s)) return false;
  return true;
}

/**
 * Puts a marker such as [phone-1] in the place of every phone number and pay figure, and puts the real text back in the answer.
 * So the model can still write "call me on [phone-1]" without ever seeing the number.
 */
export class PrivateText {
  private readonly marks = new Map<string, string>();
  private readonly count = { phone: 0, pay: 0 };
  constructor(private readonly facts: PrivateFacts = {}) {}

  private mark(kind: 'phone' | 'pay', value: string): string {
    for (const [m, v] of this.marks) if (v === value) return m;
    const m = `[${kind}-${++this.count[kind]}]`;
    this.marks.set(m, value);
    return m;
  }

  hide(text: string): string {
    // Pay first: "1200000-1500000" also looks like a long number.
    let out = text.replace(PAY, (_, before: string, amount: string) => {
      const value = amount.replace(/[.,]+$/, '');
      return `${before}${this.mark('pay', value)}${amount.slice(value.length)}`;
    });
    for (const a of this.facts.amounts ?? []) if (a && a >= 10_000) out = out.replace(new RegExp(`(?<![\\d.])${String(Math.round(a)).split('').join('[, ]?')}(?!\\d)`, 'g'), (m) => this.mark('pay', m));
    const own = digits(this.facts.phone ?? '');
    // The number may be written with or without the country code, and with any separators.
    if (own.length >= 7) for (const n of new Set([own, own.slice(-10)])) if (n.length >= 7) out = out.replace(new RegExp(`(?<!\\d)[+(]*${n.split('').join(SEP)}(?!\\d)`, 'g'), (m) => this.mark('phone', m));
    return out.replace(PHONE, (m) => (looksLikePhone(m) ? this.mark('phone', m) : m));
  }

  /** The real text back in place of the markers, in a text or anywhere inside a structured answer. */
  show<T>(value: T): T {
    if (!this.marks.size) return value;
    if (typeof value === 'string') return value.replace(/\[(?:phone|pay)-\d+\]/g, (m) => this.marks.get(m) ?? m) as T;
    if (Array.isArray(value)) return value.map((v) => this.show(v)) as T;
    return value && typeof value === 'object' ? (Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.show(v)])) as T) : value;
  }
}

export interface PersonWords { fullName?: string | null; email?: string | null; phone?: string | null; location?: string | null; address?: string | null; links?: Array<string | null | undefined> }
const MARK = /\[(?:name|email|phone|address|link)(?:-\d+)?\]/g;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
/**
 * Name, email, phone and address out of a text that goes to a model, whatever the settings say: a better wording does not need
 * them. `show` puts them back.
 */
export function withoutPerson(p: PersonWords): { hide: (text: string) => string; show: <T>(v: T) => T; reserve: (text: string) => void } {
  const marks = new Map<string, string>();
  const known: Array<[string, string]> = [];
  /** Markers that were in the text before. They belong to somebody else and are never filled in here. */
  const taken = new Set<string>();
  const reserve = (text: string) => { for (const m of text.match(MARK) ?? []) if (!marks.has(m)) taken.add(m); };
  const name = p.fullName?.trim();
  if (name) { known.push(['[name]', name]); for (const part of name.split(/\s+/)) if (part.length > 3) known.push(['[name]', part]); }
  for (const [m, v] of [['[email]', p.email], ['[phone]', p.phone], ['[address]', p.address], ['[address]', p.location], ...(p.links ?? []).map((l) => ['[link]', l])] as Array<[string, string | null | undefined]>) if (v?.trim()) known.push([m, v.trim()]);
  const put = (kind: string, value: string) => {
    for (const [m, v] of marks) if (v === value) return m;
    let m = kind;
    for (let i = 2; marks.has(m) || taken.has(m); i++) m = kind.replace(']', `-${i}]`);
    marks.set(m, value);
    return m;
  };
  const hide = (text: string) => {
    let out = text;
    for (const [m, v] of known.sort((a, b) => b[1].length - a[1].length)) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), (x) => put(m, x));
    out = out.replace(EMAIL, (x) => put('[email]', x));
    return out.replace(PHONE, (x) => (looksLikePhone(x) ? put('[phone]', x) : x));
  };
  const back = (s: string) => s.replace(MARK, (m) => marks.get(m) ?? m);
  const show = <T>(v: T): T => (typeof v === 'string' ? back(v) : Array.isArray(v) ? v.map(show) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, show(x)])) : v) as T;
  return { hide, show, reserve };
}
