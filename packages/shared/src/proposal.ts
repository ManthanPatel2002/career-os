/**
 * Freelance proposals: scope, milestones with a week and a share of the price, what is still open, and what changed between
 * two versions. Prices come from the user only. None of it is legal, tax or accounting advice.
 */
import { formatAmount, roundMoney } from './constants';
import { analyseBrief, buildScope, type BriefRisk, type ScopeInput, type ScopeSection } from './freelance';

export interface ProposalMilestone {
  title: string;
  /** Counted from the start of the work: 1 is the end of the first week. */
  week?: number | null;
  /** Part of the price due with it, in percent. */
  sharePct?: number | null;
}
export type ProposalScope = Omit<ScopeInput, 'title' | 'client'>;
export interface ProposalPlan {
  scope: ProposalScope;
  milestones: ProposalMilestone[];
  currency?: string | null;
  /** What the user asks for, without tax. */
  total?: number | null;
}
export const emptyPlan = (): ProposalPlan => ({ scope: { summary: null, inScope: [], deliverables: [], outOfScope: [], assumptions: [], acceptance: null, revisions: null }, milestones: [], currency: null, total: null });

export function planFigures(p: Pick<ProposalPlan, 'milestones' | 'currency' | 'total'>) {
  const share = Math.round(p.milestones.reduce((n, m) => n + (m.sharePct ?? 0), 0) * 100) / 100;
  const cur = p.currency ?? 'USD';
  const priced = p.total != null && !!p.currency;
  const amounts = p.milestones.map((m) => (priced && m.sharePct != null ? roundMoney((p.total! * m.sharePct) / 100, cur) : null));
  // Rounding must not lose or add a cent: the last share takes the difference.
  if (priced && share === 100) {
    const last = amounts.reduce<number>((k, a, i) => (a !== null ? i : k), -1);
    if (last >= 0) amounts[last] = roundMoney(p.total! - amounts.reduce<number>((n, a, i) => (i === last ? n : n + (a ?? 0)), 0), cur);
  }
  const weeks = p.milestones.map((m) => m.week ?? 0);
  return { share, amounts, weeks: weeks.length ? Math.max(...weeks) || null : null };
}

/** What the brief leaves open and what the proposal does not settle, most costly first. */
export function proposalRisks(brief: string | null | undefined, p: ProposalPlan, known: { budget?: string | null; deadline?: Date | string | null } = {}, now = new Date()): BriefRisk[] {
  const out: BriefRisk[] = brief?.trim() ? analyseBrief(brief, known).risks.filter((r) => !(r.key === 'open_ended' && p.scope.outOfScope.length)) : [];
  const add = (key: string, label: string, advice: string) => out.push({ key, label, advice });
  const f = planFigures(p);
  if (!p.scope.inScope.length && !p.scope.deliverables.length) add('no_scope', 'The scope is not written down', 'List what is included before you give a price.');
  else if (!p.scope.outOfScope.length) add('no_limits', 'Nothing is listed as not included', 'Name what is left out. This is what prevents unpaid extra work.');
  if (!p.milestones.length) add('no_milestones', 'No milestones', 'Split the work, so that progress and payment can be followed.');
  else {
    if (f.share && f.share !== 100) add('shares', `The payments add up to ${f.share}%`, 'They should add up to 100%.');
    if (!f.share) add('no_payments', 'No milestone has a payment', 'Say how much is due with each part.');
    const last = p.milestones[p.milestones.length - 1]!;
    if (p.milestones.length > 1 && (last.sharePct ?? 0) > 50) add('late_money', `${last.sharePct}% is paid only at the end`, 'Move part of it to an earlier milestone.');
    const undated = p.milestones.filter((m) => !m.week).length;
    if (undated) add('no_dates', `${undated} ${undated === 1 ? 'milestone has' : 'milestones have'} no week`, 'Say when each part is ready.');
    const end = known.deadline ? new Date(known.deadline) : null;
    if (end && f.weeks && +end < +now + f.weeks * 7 * 86400_000) add('deadline', `${f.weeks} ${f.weeks === 1 ? 'week' : 'weeks'} of work do not fit before the client’s date`, 'Offer less for the first delivery, or agree on a later date.');
  }
  if (!p.scope.acceptance?.trim()) add('no_acceptance', 'No one is named who approves each part', 'Say who checks the work and how.');
  if (p.scope.revisions == null) add('no_rounds', 'The number of change rounds is open', 'Say how many are included.');
  if (p.total == null) add('no_price', 'No price yet', 'Only you can set it. CareerOS never fills in a price.');
  return out;
}

export interface ProposalDocument {
  title: string;
  text: string;
  sections: ScopeSection[];
  milestones: Array<{ title: string; due: string; payment: string }>;
  total: string | null;
}
/** The parts of a proposal in the order a client reads them. */
export function proposalDocument(x: { title: string; client?: string | null; text?: string | null; plan: ProposalPlan }): ProposalDocument {
  const { plan } = x;
  const { sections } = buildScope({ title: x.title, client: x.client, ...plan.scope }, { milestones: [], currency: null, pricing: 'fixed', price: null });
  const f = planFigures(plan);
  return {
    title: x.title,
    text: x.text?.trim() ?? '',
    sections,
    milestones: plan.milestones.map((m, i) => ({ title: m.title, due: m.week ? `Week ${m.week}` : '—', payment: [m.sharePct != null ? `${m.sharePct}%` : null, f.amounts[i] != null ? formatAmount(f.amounts[i]!, plan.currency!) : null].filter(Boolean).join(' · ') || '—' })),
    total: plan.total != null && plan.currency ? formatAmount(plan.total, plan.currency) : null,
  };
}

// ---------- comparing versions ----------

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}
/** What differs between two lists of lines, in reading order. */
export function diffLines(a: string[], b: string[]): DiffLine[] {
  const [n, m] = [a.length, b.length];
  const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const out: DiffLine[] = [];
  let [i, j] = [0, 0];
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { out.push({ kind: 'same', text: a[i]! }); i++; j++; }
    else if (i < n && (j >= m || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) out.push({ kind: 'removed', text: a[i++]! });
    else out.push({ kind: 'added', text: b[j++]! });
  }
  return out;
}
/** Sentences and lines, so that one changed word does not mark a whole paragraph. */
const pieces = (s?: string | null) => (s ?? '').split(/\n+/).flatMap((l) => l.split(/(?<=[.!?])\s+(?=\p{Lu})/u)).map((l) => l.trim()).filter(Boolean);
export interface ProposalSnapshot {
  text?: string | null;
  plan?: ProposalPlan | null;
}
export interface ProposalChange {
  part: string;
  lines: DiffLine[];
}
/** Only the parts that changed. */
export function compareProposals(a: ProposalSnapshot, b: ProposalSnapshot): ProposalChange[] {
  const [p, q] = [a.plan ?? emptyPlan(), b.plan ?? emptyPlan()];
  const milestones = (x: ProposalPlan) => proposalDocument({ title: '', plan: x }).milestones.map((m) => [m.title, m.due === '—' ? null : m.due, m.payment === '—' ? null : m.payment].filter(Boolean).join(', '));
  const total = (x: ProposalPlan) => (x.total != null ? [x.currency ? formatAmount(x.total, x.currency) : String(x.total)] : []);
  const parts: Array<[string, string[], string[]]> = [
    ['Price', total(p), total(q)],
    ['Milestones', milestones(p), milestones(q)],
    ['What this is about', pieces(p.scope.summary), pieces(q.scope.summary)],
    ['Included', p.scope.inScope, q.scope.inScope],
    ['What they receive', p.scope.deliverables, q.scope.deliverables],
    ['Not included', p.scope.outOfScope, q.scope.outOfScope],
    ['This depends on', p.scope.assumptions, q.scope.assumptions],
    ['Done when', pieces(p.scope.acceptance), pieces(q.scope.acceptance)],
    ['Rounds of changes', p.scope.revisions == null ? [] : [String(p.scope.revisions)], q.scope.revisions == null ? [] : [String(q.scope.revisions)]],
    ['Message to the client', pieces(a.text), pieces(b.text)],
  ];
  return parts.map(([part, x, y]) => ({ part, lines: diffLines(x, y) })).filter((c) => c.lines.some((l) => l.kind !== 'same'));
}
