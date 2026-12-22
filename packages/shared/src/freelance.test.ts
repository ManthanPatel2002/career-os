import { describe, expect, it } from 'vitest';
import { roundMoney } from './constants';
import { analyseBrief, briefSentences, buildScope, estimateTotal, invoiceTotals, projectMoney, projectRisks, scopeFromBrief, scopeText, sumByCurrency, type InvoiceInput } from './freelance';

const TODAY = '2026-12-22';
const BRIEF = `We are a clinic looking for a booking page.
- Patients must be able to book and cancel a visit
- Integrate Stripe payments
You will deliver the source code and a short training session. Deadline is 15 January. Budget: $2,000 fixed.
We may need small changes, etc. We need this asap. Payment after completion.`;

describe('reading a brief', () => {
  it('quotes the client and sorts each line once', () => {
    const a = analyseBrief(BRIEF);
    const of = (p: string) => a.lines.filter((l) => l.part === p).map((l) => l.quote);
    expect(of('requirement')).toEqual(expect.arrayContaining(['Patients must be able to book and cancel a visit', 'Integrate Stripe payments']));
    expect(of('deliverable')).toEqual(['You will deliver the source code and a short training session.']);
    expect(of('budget')).toEqual(['Budget: $2,000 fixed.']);
    expect(of('deadline')).toEqual(expect.arrayContaining(['Deadline is 15 January.', 'We need this asap.']));
    for (const l of a.lines) expect(BRIEF.replace(/\s+/g, ' ')).toContain(l.quote);
    expect(new Set(a.lines.map((l) => l.quote)).size).toBe(a.lines.length);
  });
  it('asks only for what the brief leaves out', () => {
    const q = analyseBrief(BRIEF).questions.join('\n');
    expect(q).toMatch(/finished, and who decides/);
    expect(q).toMatch(/rounds of changes/);
    expect(q).not.toMatch(/What budget|When do they need|hand over at the end/);
    expect(analyseBrief('Build an app for our shop.', { budget: '$500', deadline: '2027-01-01' }).questions.join()).not.toMatch(/What budget|When do they need/);
  });
  it('names risks with the sentence they rest on', () => {
    const r = analyseBrief(BRIEF).risks;
    expect(r.map((x) => x.key)).toEqual(expect.arrayContaining(['open_ended', 'late_payment', 'rush']));
    for (const x of r) if (x.quote) expect(BRIEF.replace(/\s+/g, ' ')).toContain(x.quote);
    expect(analyseBrief('Build an app.').risks.map((x) => x.key)).toEqual(['thin_brief']);
    expect(analyseBrief('').risks).toEqual([]);
  });
  it('keeps list items whole and drops headings and repeats', () => {
    expect(briefSentences('What you do:\n1. Write the docs. Then review them.\n1. Write the docs. Then review them.\n• Fix it now')).toEqual(['Write the docs. Then review them.', 'Fix it now']);
  });
});

describe('scope', () => {
  it('starts from the client’s own lines and says what is still open', () => {
    const s = scopeFromBrief('Booking page', 'FIXTURE Clinic', BRIEF);
    expect(s.inScope).toContain('Integrate Stripe payments');
    expect(s.outOfScope).toEqual([]);
    const r = buildScope(s, { milestones: [] });
    expect(r.open.join('\n')).toMatch(/not included/);
    expect(r.open.join('\n')).toMatch(/milestones/);
    expect(r.open.join('\n')).toMatch(/price or an hourly rate/);
    expect(r.sections.map((x) => x.title)).toEqual(['Included', 'What you will receive']);
  });
  it('is complete when everything is filled in', () => {
    const r = buildScope(
      { title: 'T', summary: 'A booking page.', inScope: ['Booking'], deliverables: ['Source code'], outOfScope: ['Hosting'], assumptions: ['Access to Stripe'], acceptance: 'The clinic books a test visit.', revisions: 1 },
      { milestones: [{ title: 'First version', dueDate: '2027-01-10', amount: 1000 }], currency: 'USD', pricing: 'fixed', price: 2000, startDate: '2027-01-02', deadline: '2027-01-15' },
    );
    expect(r.open).toEqual([]);
    const t = scopeText('T', r.sections);
    expect(t).toContain('- First version, by 2027-01-10, USD 1,000.00');
    expect(t).toContain('USD 2,000.00, fixed price');
    expect(t).toContain('1 round of changes is included.');
  });
});

describe('money', () => {
  const inv = (x: Partial<InvoiceInput> = {}): InvoiceInput => ({ currency: 'USD', status: 'sent', dueDate: '2026-12-31', lines: [{ label: 'Work', qty: 10, unitPrice: 50 }], taxPct: 10, payments: [], ...x });
  it('gives estimates as a range', () => {
    expect(estimateTotal([{ task: 'a', lowHours: 4, highHours: 8 }, { task: 'b', lowHours: 2.5, highHours: 2 }], 40, 'USD')).toEqual({ lowHours: 6.5, highHours: 10.5, low: 260, high: 420 });
    expect(estimateTotal([], null, 'USD')).toEqual({ lowHours: 0, highHours: 0, low: null, high: null });
  });
  it('rounds to the smallest unit of the currency', () => {
    expect(roundMoney(1.005, 'USD')).toBe(1.01);
    expect(roundMoney(0.1 + 0.2, 'USD')).toBe(0.3);
    expect(roundMoney(1234.5, 'JPY')).toBe(1235);
    const t = invoiceTotals(inv({ lines: [{ label: 'x', qty: 3, unitPrice: 33.335 }], taxPct: 18 }), TODAY);
    expect(t).toMatchObject({ subtotal: 100.01, tax: 18, total: 118.01 });
  });
  it('works out the state of an invoice from dates and payments', () => {
    expect(invoiceTotals(inv(), TODAY)).toMatchObject({ total: 550, paid: 0, due: 550, state: 'sent' });
    expect(invoiceTotals(inv({ payments: [{ date: '2026-12-20', amount: 200 }] }), TODAY)).toMatchObject({ due: 350, state: 'part_paid' });
    expect(invoiceTotals(inv({ dueDate: '2026-12-21', payments: [{ date: '2026-12-20', amount: 200 }] }), TODAY).state).toBe('overdue');
    expect(invoiceTotals(inv({ dueDate: TODAY }), TODAY).state).toBe('sent');
    expect(invoiceTotals(inv({ dueDate: '2026-01-01', payments: [{ date: '2026-12-20', amount: 550 }] }), TODAY).state).toBe('paid');
    expect(invoiceTotals(inv({ status: 'draft', dueDate: '2026-01-01' }), TODAY).state).toBe('draft');
    expect(invoiceTotals(inv({ status: 'cancelled' }), TODAY)).toMatchObject({ due: 0, state: 'cancelled' });
  });
  it('counts what a project earned without tax, and per hour only when hours exist', () => {
    const m = projectMoney({ currency: 'USD', pricing: 'fixed', price: 1000, time: [{ hours: 10 }, { hours: 6 }], costs: [{ amount: 100 }], invoices: [inv({ payments: [{ date: '2026-12-20', amount: 550 }] }), inv({ status: 'draft' }), inv({ status: 'cancelled' }), inv({ currency: 'EUR' })] }, TODAY);
    expect(m).toMatchObject({ agreed: 1000, invoiced: 550, received: 550, outstanding: 0, notInvoiced: 500, taxReceived: 50, costs: 100, hours: 16, earned: 400, perHour: 25 });
    expect(m.notes.join()).toMatch(/1 invoice is in another currency/);
    const none = projectMoney({ currency: 'USD', pricing: 'hourly', hourlyRate: 40, time: [], costs: [], invoices: [] }, TODAY);
    expect(none).toMatchObject({ agreed: null, earned: null, perHour: null, notes: [] });
    expect(projectMoney({ currency: 'USD', pricing: 'hourly', hourlyRate: 40, time: [{ hours: 2.5 }], costs: [], invoices: [] }, TODAY)).toMatchObject({ agreed: 100, notInvoiced: 100 });
  });
  it('never adds different currencies together', () => {
    const p = (currency: string, amount: number) => projectMoney({ currency, pricing: 'fixed', price: amount, time: [], costs: [], invoices: [{ currency, status: 'sent', lines: [{ label: 'x', qty: 1, unitPrice: amount }], payments: [{ date: TODAY, amount }] }] }, TODAY);
    expect(sumByCurrency([p('USD', 100), p('INR', 5000), p('USD', 50)]).map((x) => [x.currency, x.received, x.projects])).toEqual([['USD', 150, 2], ['INR', 5000, 1]]);
  });
});

describe('project risks', () => {
  const money = projectMoney({ currency: 'USD', pricing: 'fixed', price: 1000, time: [{ hours: 30 }], costs: [], invoices: [] }, TODAY);
  const base = { status: 'active' as const, deadline: '2027-01-15', scopeAgreed: true, hasContract: true, milestones: [], pricing: 'fixed' as const, money: { ...money, received: 100 }, overdueInvoices: [] };
  it('finds late milestones, overdue invoices and missing agreements', () => {
    expect(projectRisks(base, TODAY)).toEqual([]);
    const r = projectRisks({ ...base, scopeAgreed: false, hasContract: false, estimateHighHours: 20, money, milestones: [{ title: 'M1', dueDate: '2026-12-01' }, { title: 'M2', dueDate: '2026-12-01', done: true }], overdueInvoices: [{ number: '7', dueDate: '2026-12-01' }] }, TODAY);
    expect(r.map((x) => x.key)).toEqual(['invoice_overdue', 'milestone_late', 'over_estimate', 'scope_not_agreed', 'no_contract', 'nothing_received']);
  });
  it('a finished project only has open money', () => {
    expect(projectRisks({ ...base, status: 'completed', scopeAgreed: false, money }, TODAY).map((x) => x.key)).toEqual(['not_invoiced']);
    expect(projectRisks({ ...base, status: 'cancelled', scopeAgreed: false }, TODAY)).toEqual([]);
  });
});
