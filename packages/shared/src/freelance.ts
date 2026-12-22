/**
 * Independent work: reading a client's brief, a written scope, an estimate, invoices and what a project earned.
 *
 * Everything is worked out from what the client wrote and what you recorded. A brief is quoted, never completed: what it
 * does not say becomes a question. Money is only added up within one currency. None of it is legal, tax or accounting advice.
 */
import { formatAmount, roundMoney, type BriefPart, type ClientProjectStatus, type InvoiceState, type Pricing } from './constants';
import { wordingFlags, WORDING_LABELS } from './job-quality';
import { extractSkills } from './skills';

// ---------- the brief ----------


const BRIEF_RULES: Array<[BriefPart, RegExp]> = [
  ['budget', /\b(budget|fixed price|hourly rate|per hour|\/ ?hr\b|price range|willing to pay)\b|[$₹€£]\s?\d/i],
  ['deadline', /\b(deadline|due (?:by|on|date)|deliver(?:ed|y)? (?:by|before|within)|complete[d]? (?:by|before|within)|go[- ]live|launch (?:by|on|in|date)|within (?:\d+|one|two|three|four|six) (?:days?|weeks?|months?)|start(?:ing)? (?:date|on|by)|timeline|asap)\b/i],
  ['terms', /\b(nda|non[- ]disclosure|intellectual property|\bip\b rights|ownership of|source code (?:belongs|ownership|remains)|exclusiv\w+|time ?zone|meetings?|daily (?:calls?|updates?)|weekly (?:calls?|updates?)|availab\w+|overlap|milestones?|payment terms|net \d+|escrow|maintenance|support after)\b/i],
  ['deliverable', /\b(deliverables?|hand ?over|you will (?:provide|deliver)|final (?:files?|report|version|product)|source (?:files?|code)|documentation|deployment|training session|mock-?ups?|wireframes?|prototype)\b/i],
  ['requirement', /\b(must|should|need(?:s|ed|ing)?|requires?|required|requirements?|looking for|want(?:s|ed)?|has to|have to|build|create|develop|design|implement|integrat\w+|migrat\w+|fix|improve|add|write|set up|convert|automate|translate|edit|record|manage|analy[sz]e)\b/i],
];

export interface BriefLine {
  part: BriefPart;
  /** The client's own words. */
  quote: string;
}
export interface BriefRisk {
  key: string;
  label: string;
  /** What to do about it. */
  advice: string;
  quote?: string;
}
export interface BriefAnalysis {
  lines: BriefLine[];
  skills: string[];
  questions: string[];
  risks: BriefRisk[];
}

const BULLET = /^\s*(?:[-*•▪·–]|\d+[.)])\s+/;
/** Sentences and list items, as written. */
export function briefSentences(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/\n+/)
    .flatMap((l) => (BULLET.test(l) ? [l.replace(BULLET, '')] : l.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)))
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 8 && !/^[^.!?]{0,40}:$/.test(s) && !seen.has(s.toLowerCase()) && !!seen.add(s.toLowerCase()));
}

const VAGUE = /\b(etc\.?|and so on|and more|as needed|whatever (?:is )?(?:needed|required)|other (?:tasks|duties|things)|unlimited|ongoing changes|small (?:changes|tweaks|fixes)|simple (?:app|website|site|project|task)|just (?:a|some) (?:quick|small|simple))\b/i;
const RUSH = /\b(asap|urgent(?:ly)?|immediately|today|tomorrow|by (?:tonight|the weekend))\b/i;
const UNPAID = /\b(free (?:sample|trial|test|work|mock-?up)|unpaid (?:test|trial|sample|work)|test (?:project|task) (?:without|with no) pay|no upfront|pay(?:ment)? (?:only )?(?:after|upon|on) (?:completion|launch|final)|revenue share|equity (?:only|instead)|deferred pay\w*)\b/i;
const OWNERSHIP = /\b(all (?:rights|ip|intellectual property)|full ownership|own(?:s|ership of)? (?:all|the) (?:code|work|rights)|work (?:for|made for) hire)\b/i;

/** What the client asked for, in their words, plus what to ask and what to watch. */
export function analyseBrief(text: string, known: { budget?: string | null; deadline?: string | Date | null; client?: string | null } = {}): BriefAnalysis {
  const lines: BriefLine[] = [];
  const sentences = briefSentences(text);
  for (const s of sentences) {
    const hit = BRIEF_RULES.find(([, re]) => re.test(s));
    if (hit) lines.push({ part: hit[0], quote: s.length > 400 ? `${s.slice(0, 399)}…` : s });
  }
  const has = (p: BriefPart) => lines.some((l) => l.part === p);
  const questions: string[] = [];
  if (!has('deliverable')) questions.push('What exactly will you hand over at the end, and in what form?');
  if (!has('budget') && !known.budget) questions.push('What budget do they have in mind, or how do they want to be charged?');
  if (!has('deadline') && !known.deadline) questions.push('When do they need it, and is any date fixed?');
  if (!/\b(accept(?:ance|ed)?|approv(?:al|e|ed)|sign[- ]?off|done when|success (?:criteria|means|looks))\b/i.test(text)) questions.push('How will they decide that the work is finished, and who decides?');
  if (!/\b(revisions?|rounds? of (?:changes|feedback)|change requests?)\b/i.test(text)) questions.push('How many rounds of changes are included?');
  if (!/\b(existing|current(?:ly)?|already have|legacy|from scratch|new (?:build|project)|greenfield)\b/i.test(text)) questions.push('What exists already, and what access will you get?');
  if (!/\b(point of contact|contact person|report(?:ing)? to|work(?:ing)? with (?:our|the)|project manager|product owner|founder|cto)\b/i.test(text)) questions.push('Who answers questions, and how quickly?');
  if (!/\b(maintenance|support|after (?:launch|delivery)|warranty|bug ?fix(?:es)? after)\b/i.test(text)) questions.push('What happens after delivery: is support expected, and for how long?');

  const risks: BriefRisk[] = [];
  const first = (re: RegExp) => sentences.find((s) => re.test(s));
  const add = (key: string, label: string, advice: string, quote?: string) => risks.push({ key, label, advice, ...(quote ? { quote } : {}) });
  for (const f of wordingFlags(text)) add(`wording_${f.key}`, `The brief ${WORDING_LABELS[f.key]}`, 'This can be legitimate. Check who they are before you share money, documents or access.', f.quote);
  const vague = first(VAGUE);
  if (vague) add('open_ended', 'Open-ended wording', 'Turn this into a list you both agree on, so extra work is a new decision.', vague);
  const unpaid = first(UNPAID);
  if (unpaid) add('late_payment', 'Work before payment', 'Ask for a first payment before you start, or split the work into paid milestones.', unpaid);
  const rush = first(RUSH);
  if (rush) add('rush', 'Very short timeline', 'Agree what can be left out of the first delivery, before you accept the date.', rush);
  const own = first(OWNERSHIP);
  if (own) add('ownership', 'Rights over the work', 'Ask that rights pass to them once the final payment arrives, and keep the right to reuse your own tools.', own);
  if (sentences.length && text.trim().split(/\s+/).length < 40) add('thin_brief', 'Very short brief', 'There is little here to price. Get answers before you give a number.');
  return { lines, skills: extractSkills(text), questions, risks };
}

// ---------- the scope ----------

export interface ScopeInput {
  title: string;
  client?: string | null;
  summary?: string | null;
  inScope: string[];
  deliverables: string[];
  outOfScope: string[];
  assumptions: string[];
  acceptance?: string | null;
  revisions?: number | null;
}
export interface MilestoneInput {
  title: string;
  dueDate?: string | null;
  amount?: number | null;
}
export interface ScopeSection {
  title: string;
  text?: string;
  points?: string[];
}
export interface ScopeResult {
  sections: ScopeSection[];
  /** What the scope does not settle yet. */
  open: string[];
}

/** First scope from a brief: the client's own lines, sorted. You decide what stays. */
export function scopeFromBrief(title: string, client: string | null, text: string): ScopeInput {
  const a = analyseBrief(text);
  const of = (p: BriefPart) => a.lines.filter((l) => l.part === p).map((l) => l.quote);
  return { title, client, summary: null, inScope: of('requirement'), deliverables: of('deliverable'), outOfScope: [], assumptions: [], acceptance: null, revisions: null };
}

export function buildScope(s: ScopeInput, m: { milestones: MilestoneInput[]; currency?: string | null; pricing?: Pricing; price?: number | null; hourlyRate?: number | null; startDate?: string | null; deadline?: string | null }): ScopeResult {
  const sections: ScopeSection[] = [];
  const open: string[] = [];
  const list = (title: string, xs: string[], ask: string) => {
    if (xs.length) sections.push({ title, points: xs });
    else open.push(ask);
  };
  if (s.summary?.trim()) sections.push({ title: 'What this is about', text: s.summary.trim() });
  else open.push('Say in a sentence or two what the project is for.');
  list('Included', s.inScope, 'List what is included.');
  list('What you will receive', s.deliverables, 'List what the client receives at the end.');
  list('Not included', s.outOfScope, 'List what is not included. This is what prevents unpaid extra work.');
  if (m.milestones.length) {
    sections.push({ title: 'Milestones', points: m.milestones.map((x) => [x.title, x.dueDate ? `by ${x.dueDate}` : null, x.amount != null && m.currency ? formatAmount(x.amount, m.currency) : null].filter(Boolean).join(', ')) });
    const undated = m.milestones.filter((x) => !x.dueDate).length;
    if (undated) open.push(`${undated} ${undated === 1 ? 'milestone has' : 'milestones have'} no date.`);
  } else open.push('Split the work into milestones, so that progress and payment can be followed.');
  const dates = [m.startDate ? `Start: ${m.startDate}` : null, m.deadline ? `Finish: ${m.deadline}` : null].filter((x): x is string => !!x);
  if (dates.length) sections.push({ title: 'Dates', points: dates });
  if (!m.deadline) open.push('Agree on a finish date.');
  const price = m.pricing === 'hourly' ? (m.hourlyRate != null && m.currency ? `${formatAmount(m.hourlyRate, m.currency)} per hour` : null) : m.price != null && m.currency ? `${formatAmount(m.price, m.currency)}, fixed price` : null;
  if (price) sections.push({ title: 'Price', points: [price] });
  else open.push('Agree on a price or an hourly rate.');
  if (s.revisions != null) sections.push({ title: 'Changes', text: s.revisions === 0 ? 'No rounds of changes are included. Changes are priced separately before work on them starts.' : `${s.revisions} ${s.revisions === 1 ? 'round of changes is' : 'rounds of changes are'} included. Further changes are priced separately before work on them starts.` });
  else open.push('Say how many rounds of changes are included.');
  if (s.assumptions.length) sections.push({ title: 'This depends on', points: s.assumptions });
  if (s.acceptance?.trim()) sections.push({ title: 'When the work counts as finished', text: s.acceptance.trim() });
  else open.push('Say how the client confirms that the work is finished.');
  return { sections, open };
}

export const scopeText = (title: string, sections: ScopeSection[]) =>
  [`# ${title}`, ...sections.map((s) => [`## ${s.title}`, s.text, s.points?.map((p) => `- ${p}`).join('\n')].filter(Boolean).join('\n'))].join('\n\n');

// ---------- money ----------

export interface EstimateLine {
  task: string;
  lowHours: number;
  highHours: number;
}
/** Hours and, with a rate, money, as a range. A single number would hide how unsure an estimate is. */
export function estimateTotal(lines: EstimateLine[], rate: number | null | undefined, currency: string) {
  const low = lines.reduce((n, l) => n + l.lowHours, 0);
  const high = lines.reduce((n, l) => n + Math.max(l.lowHours, l.highHours), 0);
  return { lowHours: Math.round(low * 100) / 100, highHours: Math.round(high * 100) / 100, low: rate ? roundMoney(low * rate, currency) : null, high: rate ? roundMoney(high * rate, currency) : null };
}

export interface InvoiceInput {
  currency: string;
  lines: Array<{ label: string; qty: number; unitPrice: number }>;
  taxPct?: number | null;
  payments?: Array<{ date: string; amount: number }>;
  status: 'draft' | 'sent' | 'cancelled';
  dueDate?: string | null;
}

export function invoiceTotals(i: InvoiceInput, today: string) {
  const r = (n: number) => roundMoney(n, i.currency);
  const subtotal = r(i.lines.reduce((n, l) => n + r(l.qty * l.unitPrice), 0));
  const tax = r((subtotal * (i.taxPct ?? 0)) / 100);
  const total = r(subtotal + tax);
  const paid = r((i.payments ?? []).reduce((n, p) => n + p.amount, 0));
  const due = i.status === 'cancelled' ? 0 : r(Math.max(0, total - paid));
  const state: InvoiceState =
    i.status !== 'sent' ? i.status : due === 0 ? 'paid' : i.dueDate && i.dueDate < today ? 'overdue' : paid > 0 ? 'part_paid' : 'sent';
  return { subtotal, tax, total, paid, due, state };
}

export interface ProjectMoneyInput {
  currency: string;
  pricing: Pricing;
  price?: number | null;
  hourlyRate?: number | null;
  time: Array<{ hours: number }>;
  costs: Array<{ amount: number }>;
  invoices: InvoiceInput[];
}
export interface ProjectMoney {
  currency: string;
  /** Agreed amount: the fixed price, or logged hours at the hourly rate. */
  agreed: number | null;
  invoiced: number;
  received: number;
  outstanding: number;
  overdue: number;
  notInvoiced: number | null;
  /** Tax you collected inside what was received. It is passed on, so it is not income. */
  taxReceived: number;
  costs: number;
  hours: number;
  /** Received without tax, less costs. Null until money arrived or a cost was recorded. */
  earned: number | null;
  /** Earned per logged hour. Null without hours or without money. */
  perHour: number | null;
  notes: string[];
}

/** What a project earned so far, from what you recorded. Nothing is assumed about work you did not log. */
export function projectMoney(p: ProjectMoneyInput, today: string): ProjectMoney {
  const r = (n: number) => roundMoney(n, p.currency);
  const own = p.invoices.filter((i) => i.currency === p.currency && i.status !== 'cancelled');
  const totals = own.map((i) => ({ i, t: invoiceTotals(i, today) }));
  const sent = totals.filter((x) => x.i.status === 'sent');
  const hours = Math.round(p.time.reduce((n, t) => n + t.hours, 0) * 100) / 100;
  const costs = r(p.costs.reduce((n, c) => n + c.amount, 0));
  const invoiced = r(sent.reduce((n, x) => n + x.t.total, 0));
  const received = r(totals.reduce((n, x) => n + x.t.paid, 0));
  const taxReceived = r(totals.reduce((n, x) => n + (x.t.total ? (x.t.paid * x.t.tax) / x.t.total : 0), 0));
  const netInvoiced = r(sent.reduce((n, x) => n + x.t.subtotal, 0));
  const agreed = p.pricing === 'hourly' ? (p.hourlyRate != null && hours ? r(p.hourlyRate * hours) : null) : (p.price ?? null);
  const earned = received || costs ? r(received - taxReceived - costs) : null;
  const notes: string[] = [];
  const foreign = p.invoices.filter((i) => i.currency !== p.currency && i.status !== 'cancelled').length;
  if (foreign) notes.push(`${foreign} ${foreign === 1 ? 'invoice is' : 'invoices are'} in another currency and not counted here.`);
  if (received && !hours) notes.push('No hours are logged, so there is no figure per hour.');
  if (received && !costs) notes.push('No costs are recorded. If you had any, the figure is too high.');
  return {
    currency: p.currency,
    agreed,
    invoiced,
    received,
    outstanding: r(sent.reduce((n, x) => n + x.t.due, 0)),
    overdue: r(sent.filter((x) => x.t.state === 'overdue').reduce((n, x) => n + x.t.due, 0)),
    notInvoiced: agreed == null ? null : r(Math.max(0, agreed - netInvoiced)),
    taxReceived,
    costs,
    hours,
    earned,
    perHour: earned != null && received && hours ? r(earned / hours) : null,
    notes,
  };
}

/** Totals per currency. Amounts in different currencies are never added together. */
export function sumByCurrency(xs: ProjectMoney[]): Array<Pick<ProjectMoney, 'currency' | 'invoiced' | 'received' | 'outstanding' | 'overdue' | 'costs'> & { earned: number; projects: number }> {
  const out = new Map<string, ReturnType<typeof sumByCurrency>[number]>();
  for (const m of xs) {
    const cur = out.get(m.currency) ?? { currency: m.currency, invoiced: 0, received: 0, outstanding: 0, overdue: 0, costs: 0, earned: 0, projects: 0 };
    for (const k of ['invoiced', 'received', 'outstanding', 'overdue', 'costs'] as const) cur[k] = roundMoney(cur[k] + m[k], m.currency);
    cur.earned = roundMoney(cur.earned + (m.earned ?? 0), m.currency);
    cur.projects++;
    out.set(m.currency, cur);
  }
  return [...out.values()].sort((a, b) => b.projects - a.projects || a.currency.localeCompare(b.currency));
}

// ---------- project risks ----------

export interface ProjectRiskInput {
  status: ClientProjectStatus;
  deadline?: string | null;
  scopeAgreed: boolean;
  hasContract: boolean;
  milestones: Array<{ title: string; dueDate?: string | null; done?: boolean }>;
  pricing: Pricing;
  price?: number | null;
  estimateHighHours?: number | null;
  money: ProjectMoney;
  overdueInvoices: Array<{ number: string; dueDate: string }>;
}
const dayText = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Things in your own records that deserve attention, most urgent first. */
export function projectRisks(p: ProjectRiskInput, today: string): BriefRisk[] {
  const out: BriefRisk[] = [];
  const add = (key: string, label: string, advice: string) => out.push({ key, label, advice });
  for (const i of p.overdueInvoices) add('invoice_overdue', `Invoice ${i.number} was due on ${dayText(i.dueDate)}`, 'Send a short, friendly reminder with the invoice attached.');
  if (p.status === 'completed') {
    if (p.money.notInvoiced) add('not_invoiced', `${formatAmount(p.money.notInvoiced, p.money.currency)} is not invoiced yet`, 'Create the final invoice while the work is fresh.');
    return out;
  }
  if (!['planned', 'active'].includes(p.status)) return out;
  for (const m of p.milestones) if (!m.done && m.dueDate && m.dueDate < today) add('milestone_late', `“${m.title}” was due on ${dayText(m.dueDate)}`, 'Tell the client the new date before they ask, and what changed.');
  if (p.deadline && p.deadline < today) add('deadline_passed', `The finish date was ${dayText(p.deadline)}`, 'Agree a new date in writing.');
  if (p.estimateHighHours && p.money.hours > p.estimateHighHours) add('over_estimate', `${p.money.hours} hours logged against an estimate of up to ${p.estimateHighHours}`, 'Look for work that was not in the scope, and raise it with the client.');
  if (!p.scopeAgreed) add('scope_not_agreed', 'The scope is not agreed in writing', 'Send the scope and record the day the client agreed.');
  if (!p.hasContract) add('no_contract', 'No contract is recorded', 'Agree the terms in writing. Upload the signed copy to keep it with the project.');
  if (p.status === 'active' && !p.money.received) add('nothing_received', 'Work is under way and nothing has been paid', 'Ask for the first milestone to be paid before the next one starts.');
  if (!p.deadline) add('no_deadline', 'No finish date', 'Agree one, or the project can stay open for ever.');
  return out;
}
