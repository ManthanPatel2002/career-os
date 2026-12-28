/** Rules about leads, projects and invoices. Two calls at the same moment are sent where a rule says "never". */
import { expect } from '../fixtures/qa.mjs';
import { rule } from '../fixtures/rule.mjs';
import { day, JOB } from '../fixtures/furnish.mjs';

const lead = async (me, more = {}) => (await me.ok('POST', '/freelance', { title: 'qa_opportunity_003 web shop', platform: 'direct', description: 'A small web shop.', ...more }))._id;
const project = async (me, more = {}) => (await me.ok('POST', '/freelance/projects', { title: 'qa Web shop', clientName: 'qa_client_001', currency: 'USD', price: 1000, ...more }))._id;
const invoice = (me, projectId, more = {}) => me.ok('POST', '/freelance/invoices', { projectId, lines: [{ label: 'Work', qty: 1, unitPrice: 100 }], ...more });
const sent = async (me, projectId, more) => { const i = await invoice(me, projectId, more); await me.ok('POST', `/freelance/invoices/${i._id}/sent`, { on: day(), confirmSentByUser: true }); return i; };
const money = async (me, p) => (await me.ok('GET', `/freelance/projects/${p}`)).money;

rule('FRE-1', async ({ me }) => {
  const id = await lead(me);
  for (const status of ['won', 'lost', 'negotiation', 'proposal_ready']) expect((await me.call('PATCH', `/freelance/${id}`, { status })).status, `New lead → ${status} is refused`).toBe(400);
  expect((await me.ok('GET', `/freelance/${id}`)).status, 'The lead stays where it was').toBe('discovered');
  await me.ok('PATCH', `/freelance/${id}`, { status: 'contacted' });
  const x = await me.ok('GET', `/freelance/${id}`);
  expect(x.history.map((h) => h.status), 'Every move stands in the history').toEqual(['discovered', 'contacted']);
});
rule('FRE-2', async ({ me }) => {
  const id = await lead(me);
  for (const status of ['in_progress', 'completed']) expect((await me.call('PATCH', `/freelance/${id}`, { status })).status).toBe(400);
});
rule('FRE-3', async ({ me }) => {
  const id = await lead(me);
  const text = 'Hello, I read your post about the web shop and would like to help. Which pages do you need first?';
  await me.ok('PATCH', `/freelance/${id}`, { proposal: text });
  if ((await me.ok('GET', `/freelance/${id}`)).status === 'discovered') await me.ok('PATCH', `/freelance/${id}`, { status: 'proposal_preparing' });
  await me.ok('PATCH', `/freelance/${id}`, { status: 'proposal_ready' });
  expect((await me.call('POST', `/freelance/${id}/mark-sent`, {})).status, 'Without your word nothing counts as sent').toBe(400);
  await me.ok('POST', `/freelance/${id}/mark-sent`, { confirmSentByUser: true });
  expect((await me.call('PATCH', `/freelance/${id}`, { proposal: 'Another text for the same proposal, written later.' })).status).toBe(400);
  expect(JSON.stringify(await me.ok('GET', `/freelance/${id}`))).toContain(text);
});
rule('FRE-4', async ({ me }) => {
  const job = await me.ok('POST', '/jobs/import', { ...JOB, kind: 'freelance' }); const jobId = job._id ?? job.id ?? job.job?._id;
  await Promise.all([me.call('POST', '/freelance', { jobId }), me.call('POST', '/freelance', { jobId })]);
  await me.call('POST', '/freelance', { jobId });
  expect((await me.ok('GET', '/freelance')).items.length, 'Three clicks, one lead').toBe(1);
});
rule('FRE-5', async ({ me }) => {
  await me.ok('POST', '/profile/items', { type: 'skill', title: 'React.js' });
  const id = await lead(me, { budget: '500 USD', duration: '4 weeks' });
  const p = await me.ok('POST', `/freelance/${id}/proposal`, {});
  expect(p.variants.length).toBeGreaterThan(1);
  for (const v of p.variants) expect(v.body, `The version “${v.variant}”`).not.toMatch(/\b\d[\d,.]*\s?(USD|EUR|INR|\$|days?|weeks?|months?)\b|[$€₹]\s?\d/i);
});
rule('FRE-6', async ({ me }) => {
  const p = await project(me, { scope: { inScope: ['Shop page'], deliverables: ['Source code'] } });
  await me.ok('POST', `/freelance/projects/${p}/scope/agreed`, { on: day(-1), confirmAgreedByClient: true });
  await me.ok('PATCH', `/freelance/projects/${p}`, { scope: { inScope: ['Shop page', 'Newsletter'], deliverables: ['Source code'] } });
  const x = await me.ok('GET', `/freelance/projects/${p}`);
  expect(x.scopeVersions.at(-1).text, 'The agreed text is kept').toContain('Shop page');
  expect(x.scopeVersions.at(-1).text).not.toContain('Newsletter');
  expect(x.risks.map((r) => r.key), 'A new agreement is asked for').toContain('scope_not_agreed');
});
rule('INV-1', async ({ me, db }) => {
  const p = await project(me);
  await invoice(me, p, { number: '2026-014' });
  expect((await me.call('POST', '/freelance/invoices', { projectId: p, number: '2026-014', lines: [{ label: 'x', qty: 1, unitPrice: 1 }] })).status).toBe(409);
  const two = await Promise.all([1, 2, 3, 4].map(() => me.call('POST', '/freelance/invoices', { projectId: p, lines: [{ label: 'x', qty: 1, unitPrice: 1 }] })));
  expect(two.every((r) => r.status === 201 || r.status === 409), `Clear answers: ${two.map((r) => r.status)}`).toBe(true);
  const numbers = (await me.ok('GET', '/freelance/business')).invoices.map((i) => i.number);
  expect(new Set(numbers).size, `Numbers: ${numbers}`).toBe(numbers.length);
  void db;
});
rule('INV-2', async ({ me }) => {
  const p = await project(me);
  await invoice(me, p, { number: 'QA-2026-014' });
  expect((await invoice(me, p)).number).toBe('QA-2026-015');
  await invoice(me, p, { number: 'QA-2026-099' });
  expect((await invoice(me, p)).number, 'After 99 comes 100').toBe('QA-2026-100');
});
rule('INV-3', async ({ me }) => {
  const i = await sent(me, await project(me));
  const pay = (amount) => me.call('POST', `/freelance/invoices/${i._id}/payments`, { date: day(), amount });
  expect((await pay(100.01)).status, 'One cent too much').toBe(400);
  expect((await pay(0)).status).toBe(400);
  expect((await pay(-5)).status).toBe(400);
  await me.ok('POST', `/freelance/invoices/${i._id}/payments`, { date: day(), amount: 40 });
  const both = await Promise.all([pay(60), pay(60), pay(60)]);
  expect(both.filter((r) => r.status < 300).length, `Three payments of the rest at the same moment: ${both.map((r) => r.status)}`).toBe(1);
  const t = (await me.ok('GET', '/freelance/business')).invoices[0].totals;
  expect(t).toMatchObject({ total: 100, paid: 100, due: 0, state: 'paid' });
});
rule('INV-4', async ({ me }) => {
  const p = await project(me); const i = await sent(me, p);
  expect((await me.call('PATCH', `/freelance/invoices/${i._id}`, { lines: [{ label: 'Work', qty: 1, unitPrice: 900 }] })).status).toBe(409);
  expect((await me.call('DELETE', `/freelance/invoices/${i._id}`)).status).toBe(409);
  await me.ok('POST', `/freelance/invoices/${i._id}/cancel`);
  expect((await money(me, p)).invoiced, 'A cancelled invoice counts nowhere').toBe(0);
  const draft = await invoice(me, p);
  await me.ok('DELETE', `/freelance/invoices/${draft._id}`);
});
rule('INV-5', async ({ me }) => {
  const p = await project(me); const i = await sent(me, p, { taxLabel: 'VAT', taxPct: 25 });
  expect(await money(me, p)).toMatchObject({ invoiced: 125, outstanding: 125, received: 0 });
  await me.ok('POST', `/freelance/invoices/${i._id}/payments`, { date: day(), amount: 62.5 });
  await me.ok('POST', `/freelance/projects/${p}/log`, { kind: 'cost', date: day(), amount: 10, label: 'qa Hosting' });
  await me.ok('POST', `/freelance/projects/${p}/log`, { kind: 'time', date: day(), hours: 4, note: 'qa Work' });
  // 62.50 received, a fifth of it (12.50) is tax, 10 are costs: 40 earned in 4 hours.
  expect(await money(me, p)).toMatchObject({ received: 62.5, outstanding: 62.5, taxReceived: 12.5, costs: 10, earned: 40, hours: 4, perHour: 10 });
});
rule('INV-6', async ({ me }) => {
  for (const currency of ['USD', 'INR']) await sent(me, await project(me, { currency, title: `qa in ${currency}` }));
  const t = (await me.ok('GET', '/freelance/business')).totals;
  expect(t.length, 'One line for each currency').toBe(2);
  for (const x of t) expect(x.outstanding).toBe(100);
});
