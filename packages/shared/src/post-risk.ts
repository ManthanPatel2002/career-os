/**
 * What in an opening is worth checking before you answer. It never says that somebody is a fraud, and it never says that a post
 * is safe. Each reason quotes the words it is about. The level says nothing about how well the work fits you.
 */
import { wordingFlags } from './job-quality';
import { plainPost } from './posts';
import { annualPay, formatSalary, type Salary } from './salary';

export const RISK_LEVELS = ['low', 'check', 'suspicious', 'high'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export const RISK_LABELS: Record<RiskLevel, string> = { low: 'Low risk', check: 'Needs verification', suspicious: 'Suspicious', high: 'High risk' };
/** From these levels on, a document goes out only after an extra question. */
export const ASK_FIRST: readonly RiskLevel[] = ['suspicious', 'high'];
/** Pay is compared only with at least this many openings of yours that state theirs. */
export const PAY_SAMPLE = 10;

export type RiskKey = 'payment' | 'sensitive_data' | 'cheque' | 'guaranteed_income' | 'no_interview' | 'pay_unusual' | 'domain' | 'imitation' | 'repeated_text' | 'no_company' | 'personal_email' | 'chat_only' | 'contradiction' | 'pressure' | 'reported';
export interface RiskReason { key: RiskKey; why: string; quote: string | null; weight: 1 | 2 | 3 }
export interface RiskInput {
  text: string;
  company?: string | null;
  /** Posted by an agency for a client that is not named: a missing company is then usual. */
  agency?: boolean;
  email?: string | null;
  links?: string[];
  pay?: Salary | null;
  /** Yearly pay of comparable openings, in the same currency. */
  comparable?: number[];
  /** The same words were posted under another name. */
  sameTextElsewhere?: number;
  /** You marked it yourself. */
  reported?: boolean;
  /** A formal listing. Its long legal text is read only for clear requests, so an employer is not marked for a standard sentence. */
  listing?: boolean;
  now?: Date;
}

const DENIES = /\b(?:no|not|never|without|don't|doesn't|won't|cannot|can't|nor|neither|beware|scams?|scammers?|fraud\w*|fake|free of)\b/i;
const FREE_MAIL = /@(?:gmail|yahoo|hotmail|outlook|live|icloud|proton(?:mail)?|rediffmail|aol|gmx|mail)\.[a-z.]{2,}$/i;
const SHORT = /^(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|cutt\.ly|rb\.gy|is\.gd|shorturl\.at|ow\.ly|rebrand\.ly|tiny\.cc)$/i;
const ODD_END = /\.(?:xyz|top|click|icu|buzz|rest|gq|cf|tk|ml|ga|loan|win|work|live)$/i;
const CHAT = /^(?:t\.me|telegram\.me|wa\.me|chat\.whatsapp\.com)$/i;
const sentences = (t: string) => t.split(/\n+|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
const cut = (s: string) => (s.length > 200 ? `${s.slice(0, 199)}…` : s);
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; } };
const plain = (s: string) => s.toLowerCase().replace(/\b(?:private|pvt|limited|ltd|llp|inc|llc|gmbh|corp|technologies|technology|solutions|software|labs|group)\b/g, '').replace(/[^a-z0-9]/g, '');

export function assessRisk(i: RiskInput): { level: RiskLevel; reasons: RiskReason[] } {
  const t = plainPost(i.text);
  const reasons: RiskReason[] = [];
  const add = (key: RiskKey, weight: RiskReason['weight'], why: string, quote: string | null = null) => { if (!reasons.some((r) => r.key === key)) reasons.push({ key, why, quote: quote && cut(quote), weight }); };
  const all = i.listing ? [] : sentences(t);
  const said = (re: RegExp, deny = true) => all.find((s) => re.test(s) && !(deny && DENIES.test(s)));

  const flags = new Map(wordingFlags(t).map((f) => [f.key, f.quote]));
  const pays = flags.get('fee') ?? said(/\b(?:registration|training|processing|onboarding|security|joining|documentation|verification|laptop|kit|id card|course|placement)\s?(?:fees?|charges?|deposits?|amount)\b/i) ?? said(/\b(?:pay|deposit|transfer|send)\b[^.\n]{0,25}(?:rs\.?|₹|inr|\$|usd|€|£)\s?\d[\d,]*[^.\n]{0,40}\b(?:to (?:start|join|register|apply|confirm|book|get)|before (?:joining|the interview)|refundable|for (?:the )?(?:training|registration|kit|laptop|id))\b/i);
  if (pays) add('payment', 3, 'It asks you to pay something', pays);
  const data = flags.get('sensitive_data') ?? said(/\b(?:send|share|provide|submit|upload|give|need)\b[^.\n]{0,60}\b(?:otp|one[- ]time password|cvv|upi pin|bank (?:login|details|account)|aadha?ar|pan (?:card|number)|passport (?:copy|scan|number)|net ?banking)\b/i);
  if (data) add('sensitive_data', 3, 'It asks for bank or identity details', data);
  if (flags.get('cheque')) add('cheque', 3, 'It asks you to handle a cheque or to buy equipment from a given seller', flags.get('cheque')!);
  const income = flags.get('guaranteed_income') ?? said(/\b(?:unlimited (?:income|earnings?)|guaranteed (?:income|salary|job|earnings?)|earn (?:up to )?(?:rs\.?|₹|\$|€|£)\s?\d[\d,.]*k?\s?(?:daily|per day|a day|per hour from home)|be your own boss)\b/i);
  if (income) add('guaranteed_income', 2, 'It promises certain or unlimited earnings', income);
  const easy = said(/\b(?:no interview|without (?:an )?interview|direct joining|instant (?:job|joining letter)|offer letter (?:in|within) \d+ (?:minutes|hours?))\b/i, false);
  if (easy) add('no_interview', 2, 'It offers work without an interview', easy);

  if (i.pay && (i.comparable?.length ?? 0) >= PAY_SAMPLE) {
    const year = annualPay(i.pay);
    const sorted = [...i.comparable!].sort((a, b) => a - b);
    const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
    const v = year?.min ?? year?.max;
    if (v != null && v > at(0.9) * 1.8 && v > at(0.5) * 2.5) add('pay_unusual', 2, `The pay is far above ${sorted.length} comparable openings in your list`, formatSalary(i.pay));
  }
  const hosts = (i.links ?? []).map((u) => ({ u, h: host(u) })).filter((x): x is { u: string; h: string } => !!x.h);
  const odd = hosts.find(({ h }) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h) || h.includes('xn--') || ODD_END.test(h));
  if (odd) add('domain', 2, 'The link goes to an unusual address', odd.u);
  else { const s = hosts.find(({ h }) => SHORT.test(h)); if (s) add('domain', 1, 'The link hides where it goes', s.u); }

  const mail = i.email?.toLowerCase() ?? null;
  const co = i.company ? plain(i.company) : '';
  if (mail && co.length >= 4) {
    const [name, domain] = mail.split('@') as [string, string];
    const label = domain.split('.').slice(0, -1).join('');
    // The company name before the @ of a free mail service, or "bluefin-careers.xyz": the company's name at an address that need not be theirs.
    if (FREE_MAIL.test(mail) && plain(name).includes(co)) add('imitation', 2, 'The address uses the company’s name at a free mail service', mail);
    else if (ODD_END.test(domain) || (plain(label) !== co && plain(label).includes(co) && /(?:job|career|hr|hiring|recruit|offer)s?/.test(plain(label).replace(co, '')))) add('imitation', 2, 'The address looks like the company’s, with words added', mail);
  }
  if (mail && FREE_MAIL.test(mail) && !reasons.some((r) => r.key === 'imitation')) add('personal_email', 1, 'Applications go to a personal mail address', mail);
  const chat = flags.get('chat_only') ?? hosts.find(({ h }) => CHAT.test(h))?.u;
  if (chat && !mail) add('chat_only', 1, 'The only way to apply is a chat app', chat);
  if (!i.company && !i.agency) add('no_company', 1, 'It does not name the company');
  const clash = i.listing ? null : contradiction(t);
  if (clash) add('contradiction', 1, clash.why, clash.quote);
  const push = said(/\b(?:limited (?:seats|slots)|hurry|act (?:now|fast)|only (?:\d+ )?(?:hours|seats|slots) left|before it'?s too late|last chance)\b/i);
  if (push) add('pressure', 1, 'It puts you under time pressure', push);
  if ((i.sameTextElsewhere ?? 0) > 0) add('repeated_text', reasons.some((r) => r.weight > 1) ? 2 : 1, `The same text was posted under ${i.sameTextElsewhere === 1 ? 'another name' : `${i.sameTextElsewhere} other names`}`);
  if (i.reported) add('reported', 3, 'You marked it as suspicious');

  const top = Math.max(0, ...reasons.map((r) => r.weight));
  const small = reasons.filter((r) => r.weight === 1 && r.key !== 'no_company').length;
  const level: RiskLevel = top === 3 ? 'high' : top === 2 || small >= 3 ? 'suspicious' : top === 1 ? 'check' : 'low';
  return { level, reasons: reasons.sort((a, b) => b.weight - a.weight) };
}

function contradiction(t: string): { why: string; quote: string } | null {
  const pick = (a: RegExp, b: RegExp) => { const [x, y] = [t.match(a), t.match(b)]; return x && y ? `${x[0].trim()} … ${y[0].trim()}` : null; };
  const office = pick(/\b(?:100% |fully |permanent )(?:remote|work from home)\b/i, /\b(?:on-?site only|work from office only|wfo only|no remote)\b/i);
  if (office) return { why: 'It says remote and office only', quote: office };
  const fresh = pick(/\bfreshers? only\b/i, /\b(?:[3-9]|1\d)\s?\+?\s?(?:years|yrs)(?: of)? experience\b/i);
  if (fresh) return { why: 'It asks for beginners and for years of experience', quote: fresh };
  const fee = t.match(/\bno (?:registration |joining |hidden )?(?:fees?|charges?)\b/i);
  const pay = t.match(/\b(?:refundable|security) deposit\b/i);
  if (fee && pay) return { why: 'It says there is no fee and asks for a deposit', quote: `${fee[0]} … ${pay[0]}` };
  return null;
}
