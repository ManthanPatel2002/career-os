/**
 * Job listing quality (spec §9): what the listing tells you, what it leaves out, and wording worth a second look.
 *
 * It never calls an employer fraudulent. A warning quotes the sentence it is about, and needs the request itself in that
 * sentence: a bare word like "WhatsApp" or "application fee" is usually a product name or an anti-scam notice.
 */
import type { ExtractedRequirements } from './requirements';
import { formatSalary, type Salary } from './salary';

export type SignalState = 'good' | 'unknown' | 'warn';
export interface QualitySignal {
  key: 'completeness' | 'freshness' | 'employer' | 'pay' | 'wording' | 'duplicates' | 'link';
  label: string;
  state: SignalState;
  detail: string;
  quotes?: string[];
}

export interface WordingFlag {
  key: 'fee' | 'chat_only' | 'personal_email' | 'sensitive_data' | 'cheque' | 'guaranteed_income';
  quote: string;
}

const sentences = (text: string) => text.split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9"“(•-])/).map((s) => s.replace(/^[-•*·\s]+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
const cut = (s: string, n = 220) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** A sentence that denies or warns about the practice is not the practice. */
const DENIES = /\b(no|not|never|without|don['’]?t|doesn['’]?t|won['’]?t|cannot|can['’]?t|nor|neither|beware|scams?|scammers?|fraud\w*|impersonat\w*|phishing)\b/i;

const FLAGS: Array<{ key: WordingFlag['key']; label: string; test: (s: string) => boolean }> = [
  { key: 'fee', label: 'asks for a payment', test: (s) => /\b(registration|application|training|processing|onboarding|security|refundable|joining|enrol?lment) (fees?|deposits?|charges?)\b/i.test(s) && /\b(pay|paid|payable|deposit|send|transfer|refundable|required|charge[ds]?|applies)\b/i.test(s) },
  { key: 'chat_only', label: 'asks you to apply through a chat app', test: (s) => /\b(whats ?app|telegram|signal app)\b/i.test(s) && /\b(send|share|message|text|dm|contact|reach|apply|ping)\b[^.]{0,60}\b(cv|resume|résumé|us|me|hr|recruiter|details|application|at|on|to|via)\b/i.test(s) && /(\+?\d[\d\s()-]{7,}\d|t\.me\/|wa\.me\/|\b(cv|resume|résumé|application)\b)/i.test(s) },
  { key: 'personal_email', label: 'uses a personal email address for applications', test: (s) => /[\w.+-]+@(gmail|yahoo|hotmail|outlook|live|proton(mail)?|rediffmail|aol)\.[a-z.]{2,}/i.test(s) },
  { key: 'sensitive_data', label: 'asks for bank or identity details', test: (s) => /\b(send|provide|share|submit|upload|email|give)\b[^.]{0,80}\b(bank (account )?(details|number|information)|aadhaar|aadhar|pan card|passport (copy|number|scan)|credit card|social security number|ssn)\b/i.test(s) },
  { key: 'cheque', label: 'asks you to deposit a cheque or buy equipment', test: (s) => /\b(cashier['’]?s? che(ck|que)|deposit (the|a|our) che(ck|que)|purchase (your )?(own )?(equipment|laptop|materials) (from|through) our (vendor|supplier))\b/i.test(s) },
  { key: 'guaranteed_income', label: 'promises guaranteed earnings', test: (s) => /\b(guaranteed (daily |weekly |monthly )?(income|earnings|returns?)|earn (up to )?[$₹€£]\s?\d[\d,.]*k? ?(\+ ?)?(per|a|every|\/) ?(day|week)\b)/i.test(s) },
];
export const WORDING_LABELS = Object.fromEntries(FLAGS.map((f) => [f.key, f.label])) as Record<WordingFlag['key'], string>;

/** Requests in the text that are worth checking, one quote each. */
export function wordingFlags(text: string): WordingFlag[] {
  const out: WordingFlag[] = [];
  for (const s of sentences(text)) {
    if (DENIES.test(s)) continue;
    for (const f of FLAGS) if (!out.some((o) => o.key === f.key) && f.test(s)) out.push({ key: f.key, quote: cut(s) });
  }
  return out;
}

const HOST = (u: string | null | undefined) => {
  try {
    return new URL(u ?? '').hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};
/** Job boards that employers run themselves. A listing there was posted by the employer's own account. */
const EMPLOYER_BOARD_HOSTS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|personio\.(de|com)|myworkdayjobs\.com|bamboohr\.com|teamtailor\.com|breezy\.hr)$/i;
export const EMPLOYER_BOARDS = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio'];

export interface JobQualityInput {
  title: string;
  company: string | null;
  location: string | null;
  description: string;
  requirements: Pick<ExtractedRequirements, 'requiredSkills' | 'responsibilities'> | null;
  salary: Salary | null;
  postedAt: Date | string | null;
  expiresAt?: Date | string | null;
  status: string | null;
  /** When a source or an open check last saw the listing live. */
  lastConfirmedAt: Date | string | null;
  importedManually?: boolean;
  url: string | null;
  applyUrl: string | null;
  sources: string[];
  /** The company's own site, if the user saved it. */
  companyWebsite?: string | null;
  /** Other open listings with the same company and title. */
  similar?: number;
  now?: Date;
}

export function jobQuality(i: JobQualityInput): { signals: QualitySignal[]; good: number; warnings: number } {
  const now = i.now ?? new Date();
  const days = (d: Date | string | null | undefined) => (d ? Math.floor((+now - +new Date(d)) / 86400_000) : null);
  const ago = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
  const signals: QualitySignal[] = [];

  const missing = [
    !i.company && 'the company name',
    !i.location && 'the location',
    i.description.length < 600 && 'a full description',
    !i.requirements?.requiredSkills.length && 'specific skills',
    !i.requirements?.responsibilities.length && 'what you would do',
  ].filter((x): x is string => !!x);
  signals.push({ key: 'completeness', label: 'Description', state: missing.length ? (missing.length > 2 ? 'warn' : 'unknown') : 'good', detail: missing.length ? `Does not give ${missing.join(', ')}.` : 'Names the company, location, skills and responsibilities.' });

  const age = days(i.postedAt);
  const expired = (i.expiresAt && +new Date(i.expiresAt) < +now) || ['expired', 'closed'].includes(i.status ?? '');
  signals.push(
    expired
      ? { key: 'freshness', label: 'Freshness', state: 'warn', detail: 'The listing has closed or passed its end date.' }
      : age == null
        ? { key: 'freshness', label: 'Freshness', state: 'unknown', detail: 'No posting date is given.' }
        : { key: 'freshness', label: 'Freshness', state: age <= 30 ? 'good' : age <= 60 ? 'unknown' : 'warn', detail: `Posted ${ago(age)}.${age > 60 ? ' Older listings are often filled: check it is still open.' : ''}` },
  );

  const link = i.applyUrl ?? i.url;
  const host = HOST(link);
  const site = HOST(i.companyWebsite);
  const board = i.sources.find((s) => EMPLOYER_BOARDS.includes(s));
  signals.push(
    board || (host && EMPLOYER_BOARD_HOSTS.test(host))
      ? { key: 'employer', label: 'Employer', state: 'good', detail: `Listed on the employer’s own job board${host ? ` (${host})` : ''}.` }
      : site && host && (host === site || host.endsWith(`.${site}`))
        ? { key: 'employer', label: 'Employer', state: 'good', detail: `The link goes to the company’s own site (${host}).` }
        : { key: 'employer', label: 'Employer', state: 'unknown', detail: `Seen through ${i.importedManually ? 'your import' : 'a job site'}, not the employer’s own board. Confirm the role on the company’s site.` },
  );

  signals.push(i.salary ? { key: 'pay', label: 'Pay', state: 'good', detail: `Stated: ${formatSalary(i.salary)}.` } : { key: 'pay', label: 'Pay', state: 'unknown', detail: 'Not stated.' });

  const flags = wordingFlags(i.description);
  signals.push(
    flags.length
      ? { key: 'wording', label: 'Wording', state: 'warn', detail: `The post ${flags.map((f) => WORDING_LABELS[f.key]).join(', and ')}. This can be legitimate. Check the employer before you share money or documents.`, quotes: flags.map((f) => f.quote) }
      : { key: 'wording', label: 'Wording', state: 'good', detail: 'No request for money, bank details or off-platform contact was found.' },
  );

  const copies = Math.max(0, new Set(i.sources).size - 1);
  signals.push({ key: 'duplicates', label: 'Duplicates', state: i.similar ? 'unknown' : 'good', detail: i.similar ? `${i.similar} other open listing${i.similar > 1 ? 's' : ''} here with the same company and title. They may be different openings or reposts.` : copies ? `The same job was seen in ${copies + 1} sources and merged.` : 'No other listing with this company and title.' });

  const seen = days(i.lastConfirmedAt);
  signals.push(
    !link
      ? { key: 'link', label: 'Link', state: 'warn', detail: 'No link to the listing. You cannot check it at the source.' }
      : i.importedManually
        ? { key: 'link', label: 'Link', state: 'unknown', detail: `Goes to ${host}. You added it yourself, so CareerOS has not confirmed it is open.` }
        : { key: 'link', label: 'Link', state: seen != null && seen <= 7 ? 'good' : 'unknown', detail: `Goes to ${host}. ${seen == null ? 'Not confirmed open yet.' : `Last seen open ${ago(seen)}.`}` },
  );
  return { signals, good: signals.filter((s) => s.state === 'good').length, warnings: signals.filter((s) => s.state === 'warn').length };
}

// ---------- what the post says ----------

export type FactTopic = 'team' | 'growth' | 'stability' | 'apply';
export const FACT_LABELS: Record<FactTopic, string> = { team: 'Team', growth: 'Growth', stability: 'Stability', apply: 'How to apply' };
const FACTS: Array<{ topic: FactTopic; re: RegExp }> = [
  { topic: 'team', re: /\b(team of (about |around |over |up to )?(\d+|two|three|four|five|six|seven|eight|nine|ten)|report(ing|s)? (directly )?to (the|our|an?|your)\b|you(['’]ll| will) (lead|manage|mentor) (a|the|our)\b|\bteam of [\d,]+)/i },
  { topic: 'growth', re: /\b(career (growth|progression|advancement|path)|learning (budget|stipend|allowance)|(professional|personal) development (budget|stipend|allowance|program\w*)|education (budget|stipend)|conference (budget|stipend)|mentorship program\w*|opportunit(y|ies) for (growth|advancement|promotion))/i },
  { topic: 'stability', re: /\b(series [a-f]\b|profitable|bootstrapped|publicly (traded|listed)|raised [$€£₹]\s?\d|backed by|founded in \d{4}|\d+[- ]month (contract|engagement|project)|contract[- ]to[- ]hire|fixed[- ]term|layoffs?)/i },
  { topic: 'apply', re: /\b(please (include|attach|submit|send)|cover letter|portfolio (link|url|required)|include (a|your) (link|portfolio|cover letter|github)|applications? (close|deadline|must be)|take[- ]home|coding (test|challenge|assessment)|interview process)/i },
];
/** Equal-opportunity and legal text mentions promotion and development without promising either. */
const BOILERPLATE = /\b(regardless|discriminat\w*|equal[- ]opportunit\w*|protected (class|characteristic|veteran)|race|gender|religion|sexual orientation|disabilit(y|ies))\b/i;

/** Sentences from the post itself, at most two per topic. Nothing is concluded from their absence. */
export function postFacts(text: string): Array<{ topic: FactTopic; quote: string }> {
  const out: Array<{ topic: FactTopic; quote: string }> = [];
  for (const s of sentences(text)) {
    // Headings, legal text, and duties towards your own reports are not offers.
    if (s.length < 24 || BOILERPLATE.test(s)) continue;
    const f = FACTS.find((x) => x.re.test(s) && !(x.topic === 'apply' && DENIES.test(s)) && !(x.topic === 'growth' && /\b(direct reports|your team|team members)\b/i.test(s)) && out.filter((o) => o.topic === x.topic).length < 2);
    if (!f) continue;
    // Long sentences are cut around the part that matters.
    const m = f.re.exec(s)!;
    const from = s.length > 220 ? Math.max(0, m.index - 80) : 0;
    out.push({ topic: f.topic, quote: `${from ? '…' : ''}${cut(s.slice(from))}` });
  }
  return out;
}

/** Questions worth asking because the post leaves them open. */
export function questionsToClarify(i: { salary: Salary | null; workMode: string; eligible: boolean; homeCountry: string; employmentType: string; minYears: number | null; responsibilities: string[]; missingSkills: string[]; facts: Array<{ topic: FactTopic }>; employerKnown: boolean }): string[] {
  const has = (t: FactTopic) => i.facts.some((f) => f.topic === t);
  return [
    !i.salary && 'What is the pay range for this role?',
    i.salary && !i.salary.period && 'Is the stated pay per year, month or hour?',
    i.workMode === 'unknown' && 'Is the role remote, hybrid or on-site, and how many days in the office?',
    i.workMode === 'remote' && !i.eligible && `Can the role be done from ${i.homeCountry}, and as an employee or a contractor?`,
    i.employmentType === 'unknown' && 'Is this a permanent, contract or freelance role?',
    i.missingSkills.length > 0 && `How much ${i.missingSkills.slice(0, 2).join(' and ')} experience is needed from day one, and what can be learned on the job?`,
    !i.responsibilities.length && 'What would the first three months look like?',
    !has('team') && 'How big is the team, and who does the role report to?',
    !i.employerKnown && 'Who is the hiring company?',
    !has('apply') && 'What are the interview steps and the expected timeline?',
  ].filter((x): x is string => !!x).slice(0, 7);
}

// ---------- how to apply ----------

export interface StrategyInput {
  score: number | null;
  closed: boolean;
  company: string | null;
  employerDirect: boolean;
  wordingWarning: boolean;
  /** Days since posting. */
  age: number | null;
  /** Your strongest matching work, best first. */
  lead: Array<{ name: string; skills: string[] }>;
  missing: Array<{ skill: string; similarOwned: string[] }>;
  contacts: Array<{ id: string; name: string }>;
  applied: boolean;
}
export interface Strategy {
  headline: string;
  steps: Array<{ text: string; href?: string }>;
}

/** A suggested approach built from the facts above. It never sends anything. */
export function applicationStrategy(i: StrategyInput): Strategy {
  if (i.applied) return { headline: 'You already applied. Prepare for the next step instead of applying again.', steps: [] };
  if (i.closed) return { headline: 'This listing looks closed.', steps: [{ text: `Look for a similar role on ${i.company ?? 'the employer'}’s careers page before you spend time on it.` }] };
  const headline = i.score == null ? 'Not scored yet.' : i.score >= 65 ? 'Apply with a resume tailored to this job.' : i.score >= 50 ? 'Worth applying if you can show related experience.' : 'Low fit on paper. Apply only if this company matters to you.';
  const steps: Strategy['steps'] = [];
  if (i.wordingWarning) steps.push({ text: 'Check the employer first. The post contains wording worth a second look.' });
  if (i.age != null && i.age > 60) steps.push({ text: 'Confirm the role is still open. It was posted more than two months ago.' });
  if (i.lead[0]) steps.push({ text: `Lead with “${i.lead[0].name}”${i.lead[0].skills.length ? `. It shows ${i.lead[0].skills.slice(0, 4).join(', ')}` : ''}.` });
  for (const m of i.missing.slice(0, 2)) steps.push({ text: m.similarOwned.length ? `Say how your ${m.similarOwned[0]} experience carries over to ${m.skill}.` : `${m.skill} is not in your profile. Add it if you have it. If not, be ready to say how you would learn it.` });
  for (const c of i.contacts.slice(0, 2)) steps.push({ text: `You know ${c.name} at ${i.company ?? 'this company'}. Ask about the role before you apply.`, href: `/contacts/${c.id}` });
  steps.push({ text: i.employerDirect ? 'Apply on the employer’s own page.' : 'Look for the role on the company’s own site and apply there if it is listed.' });
  return { headline, steps };
}
