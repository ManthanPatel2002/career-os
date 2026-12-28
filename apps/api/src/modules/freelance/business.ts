/**
 * Work for clients (v3 M8): projects, scope, estimate, milestones, hours, costs, invoices and payments, as records.
 *
 * Totals, profit and risks are worked out from these records on every read; nothing derived is stored. CareerOS sends no
 * scope, invoice or reminder: the user sends it and says so. None of it is legal, tax or accounting advice, and each
 * export says that too.
 */
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, NotFoundException, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { briefScopePrompt, briefScopeSchema, checkBriefScope } from '@careeros/ai';
import { markdownBlocks, renderDocDocx, renderDocPdf, type PlainDocument } from '@careeros/document-engine';
import {
  analyseBrief,
  buildScope,
  CLIENT_PROJECT_STATUSES,
  clientProjectSchema,
  clientProjectUpdateSchema,
  dayIn,
  estimateTotal,
  formatAmount,
  INVOICE_STATE_LABELS,
  invoiceSchema,
  invoiceTotals,
  invoiceUpdateSchema,
  NOT_ADVICE,
  paymentSchema,
  planFigures,
  projectLogSchema,
  projectMoney,
  projectRisks,
  scopeFromBrief,
  scopeText,
  shiftDay,
  sumByCurrency,
  type ClientProjectInput,
  type ClientProjectStatus,
  type InvoiceFields,
  type InvoiceInput,
  type ProjectLogInput,
} from '@careeros/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe, fileHeader } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiService } from '../ai/ai';
import { NotificationsService } from '../notifications/notifications';
import { planOf } from './proposal-doc';

const DAY = 86400_000;
const LOG = { time: 'time', cost: 'costs', feedback: 'feedback' } as const;
const MIME = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' } as const;
const plainScope = (s: any) => ({ summary: s?.summary ?? null, inScope: s?.inScope ?? [], deliverables: s?.deliverables ?? [], outOfScope: s?.outOfScope ?? [], assumptions: s?.assumptions ?? [], acceptance: s?.acceptance ?? null, revisions: s?.revisions ?? null });

@Injectable()
export class ClientWorkService {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------- reading ----------

  private async raw(userId: string, id: string) {
    const p: any = await this.db.clientProjects.findOne({ _id: id, userId }).lean();
    if (!p) throw new NotFoundException('Project not found');
    return p;
  }

  /** Today, or the day of `at`, where the person is (YYYY-MM-DD). */
  private async today(userId: string, at?: Date) {
    return dayIn(await this.db.timeZone(userId), at);
  }

  private invoiceOut(i: any, today: string) {
    return { ...i, totals: invoiceTotals(i as InvoiceInput, today) };
  }

  /** Everything that follows from the records of one project. */
  private derive(p: any, invoices: any[], today: string) {
    const money = projectMoney({ currency: p.currency, pricing: p.pricing, price: p.price, hourlyRate: p.hourlyRate, time: p.time ?? [], costs: p.costs ?? [], invoices }, today);
    const estimate = estimateTotal(p.estimate ?? [], p.hourlyRate, p.currency);
    const overdueInvoices = invoices.filter((i) => invoiceTotals(i, today).state === 'overdue').map((i) => ({ number: i.number, dueDate: i.dueDate }));
    const risks = projectRisks(
      {
        status: p.status,
        deadline: p.deadline,
        scopeAgreed: !!p.scopeAgreed?.at,
        hasContract: !!(p.contract?.signedOn || p.contract?.documentId),
        milestones: (p.milestones ?? []).map((m: any) => ({ title: m.title, dueDate: m.dueDate, done: !!m.doneAt })),
        pricing: p.pricing,
        price: p.price,
        estimateHighHours: estimate.highHours || null,
        money,
        overdueInvoices,
      },
      today,
    );
    const ms = p.milestones ?? [];
    return { money, estimate, risks, progress: { done: ms.filter((m: any) => m.doneAt).length, of: ms.length }, nextMilestone: ms.filter((m: any) => !m.doneAt && m.dueDate).sort((a: any, b: any) => a.dueDate.localeCompare(b.dueDate))[0] ?? null };
  }

  /** All projects and invoices with totals per currency. */
  async overview(userId: string) {
    const [projects, invoices]: any[][] = await Promise.all([this.db.clientProjects.find({ userId }).select('-scopeVersions').sort({ updatedAt: -1 }).limit(500).lean(), this.db.invoices.find({ userId }).select('-from -billTo -notes').sort({ issueDate: -1, _id: -1 }).limit(2000).lean()]);
    const today = await this.today(userId);
    const by = new Map<string, any[]>();
    for (const i of invoices) by.set(String(i.projectId), [...(by.get(String(i.projectId)) ?? []), i]);
    const rows = projects.map((p) => {
      const d = this.derive(p, by.get(String(p._id)) ?? [], today);
      return { _id: p._id, title: p.title, clientName: p.clientName, contactId: p.contactId, leadId: p.leadId ?? null, updatedAt: p.updatedAt, status: p.status as ClientProjectStatus, currency: p.currency, pricing: p.pricing, deadline: p.deadline, ...d };
    });
    const title = new Map(projects.map((p) => [String(p._id), p.title]));
    const clients = new Map<string, { name: string; contactId: string | null; projects: number; open: number }>();
    for (const p of projects) {
      const name = p.clientName?.trim() || 'No client named';
      const c = clients.get(name.toLowerCase()) ?? { name, contactId: null, projects: 0, open: 0 };
      c.projects++;
      if (['planned', 'active', 'on_hold'].includes(p.status)) c.open++;
      c.contactId ??= p.contactId ? String(p.contactId) : null;
      clients.set(name.toLowerCase(), c);
    }
    return {
      projects: rows,
      invoices: invoices.map((i) => ({ ...this.invoiceOut(i, today), projectTitle: title.get(String(i.projectId)) ?? null })),
      totals: sumByCurrency(rows.map((r) => r.money)),
      clients: [...clients.values()].sort((a, b) => b.open - a.open || b.projects - a.projects),
      note: NOT_ADVICE,
    };
  }

  /** Hours and milestones of the project that grew out of each lead, for the board. */
  async progressByLead(userId: string) {
    const ps: any[] = await this.db.clientProjects.find({ userId, leadId: { $ne: null } }).select('title leadId status time.hours estimate milestones.doneAt').lean();
    return new Map(ps.map((p) => {
      const ms = p.milestones ?? [];
      return [String(p.leadId), { id: String(p._id), title: p.title, status: p.status as ClientProjectStatus, hours: Math.round((p.time ?? []).reduce((n: number, t: any) => n + t.hours, 0) * 100) / 100, highHours: (p.estimate ?? []).reduce((n: number, e: any) => n + (e.highHours ?? 0), 0) || null, done: ms.filter((m: any) => m.doneAt).length, of: ms.length }];
    }));
  }

  async get(userId: string, id: string) {
    const p = await this.raw(userId, id);
    const [invoices, contact, lead, doc]: any[] = await Promise.all([
      this.db.invoices.find({ userId, projectId: p._id }).sort({ issueDate: -1, _id: -1 }).lean(),
      p.contactId ? this.db.recruiters.findOne({ _id: p.contactId, userId, deletedAt: null }).select('name company').lean() : null,
      p.leadId ? this.db.freelance.findOne({ _id: p.leadId, userId }).select('title status proposal sentAt').lean() : null,
      p.contract?.documentId ? this.db.documents.findOne({ _id: p.contract.documentId, userId, deletedAt: null }).select('title').lean() : null,
    ]);
    const scope = plainScope(p.scope);
    const today = await this.today(userId);
    return {
      ...p,
      scope,
      estimateLines: p.estimate ?? [],
      ...this.derive(p, invoices, today),
      invoices: invoices.map((i: any) => this.invoiceOut(i, today)),
      contact,
      lead,
      contractDocument: doc,
      scopeDoc: buildScope({ title: p.title, client: p.clientName, ...scope }, p),
      analysis: p.brief ? analyseBrief(p.brief, { deadline: p.deadline, budget: p.price != null ? String(p.price) : null }) : null,
      note: NOT_ADVICE,
    };
  }

  // ---------- writing ----------

  private async checkLinks(userId: string, x: { contactId?: string | null; contract?: { documentId?: string | null } }) {
    if (x.contactId && !(await this.db.recruiters.exists({ _id: x.contactId, userId, deletedAt: null }))) throw new BadRequestException('That contact does not exist.');
    if (x.contract?.documentId && !(await this.db.documents.exists({ _id: x.contract.documentId, userId, deletedAt: null }))) throw new BadRequestException('That document does not exist.');
  }

  /** A project entered by hand, or from a lead you won. The lead moves to "In progress". */
  async create(userId: string, input: ClientProjectInput) {
    await this.checkLinks(userId, input);
    let base: Record<string, unknown> = {};
    if (input.leadId) {
      const lead: any = await this.db.freelance.findOne({ _id: input.leadId, userId }).lean();
      if (!lead) throw new NotFoundException('Lead not found');
      // Claim the lead first: two clicks must not make two projects.
      const claimed = await this.moveLead(userId, input.leadId, 'won', 'in_progress', 'Project started');
      if (!claimed.modifiedCount) throw new BadRequestException(['in_progress', 'completed'].includes(lead.status) ? 'This lead already has a project.' : 'Mark the lead as won first.');
      const job: any = lead.brief ? null : lead.jobId ? await this.db.jobs.findOne({ _id: lead.jobId, userId }).select('description').lean() : null;
      const plan = planOf(lead);
      const start = input.startDate ?? (await this.today(userId));
      const priced = input.pricing === 'fixed' && input.price != null ? planFigures({ ...plan, total: input.price, currency: input.currency }).amounts : [];
      base = {
        clientName: lead.client ?? null, contactId: lead.contactId ?? null, brief: lead.brief || job?.description?.slice(0, 40000) || null,
        // What the proposal said becomes the plan of the project: weeks turn into days, shares into amounts of the agreed price.
        ...(lead.plan ? { scope: plan.scope, milestones: plan.milestones.map((m, i) => ({ title: m.title, dueDate: m.week ? shiftDay(start, m.week * 7) : null, amount: priced[i] ?? null })) } : {}),
      };
    }
    const own = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length)));
    const doc = await this.db.clientProjects.create({ userId, ...base, ...own });
    await this.audit.log({ userId, action: 'client_project.created', entity: 'client_project', entityId: String(doc._id), meta: { fromLead: !!input.leadId } });
    return this.get(userId, String(doc._id));
  }

  private moveLead(userId: string, id: string, from: string, to: string, note: string) {
    return this.db.freelance.updateOne({ _id: id, userId, status: from }, { $set: { status: to }, $push: { history: { status: to, at: new Date(), note } } });
  }

  async update(userId: string, id: string, input: Partial<ClientProjectInput>) {
    const p = await this.raw(userId, id);
    const { leadId: _lead, milestones, scope, ...rest } = input;
    await this.checkLinks(userId, rest);
    const set: Record<string, unknown> = { ...rest };
    const unset: Record<string, 1> = {};
    if (input.currency && input.currency !== p.currency && (await this.db.invoices.exists({ userId, projectId: p._id, status: { $ne: 'cancelled' } }))) throw new ConflictException('This project has invoices in its current currency. Cancel them first, or start a new project.');
    if (milestones) set.milestones = milestones.map(({ id: mid, ...m }) => ({ ...m, ...(mid ? { _id: mid } : {}) }));
    const push: Record<string, unknown> = {};
    if (scope && JSON.stringify(plainScope(scope)) !== JSON.stringify(plainScope(p.scope))) {
      set.scope = scope;
      // What the client agreed to is kept; the changed scope has to be agreed again.
      if (p.scopeAgreed?.at) {
        push.scopeVersions = { $each: [this.scopeSnapshot(p)], $slice: -20 };
        unset.scopeAgreed = 1;
      }
    }
    if (input.status && input.status !== p.status) set.completedAt = input.status === 'completed' ? new Date() : null;
    await this.db.clientProjects.updateOne({ _id: id, userId }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}), ...(Object.keys(push).length ? { $push: push } : {}) });
    if (p.leadId && input.status === 'completed') await this.moveLead(userId, String(p.leadId), 'in_progress', 'completed', 'Project completed');
    else if (p.leadId && p.status === 'completed' && input.status && input.status !== 'cancelled') await this.moveLead(userId, String(p.leadId), 'completed', 'in_progress', 'Project reopened');
    return this.get(userId, id);
  }

  private scopeSnapshot(p: any) {
    return { at: new Date(), agreedAt: p.scopeAgreed?.at ?? null, text: scopeText(p.title, buildScope({ title: p.title, client: p.clientName, ...plainScope(p.scope) }, p).sections) };
  }

  async remove(userId: string, id: string) {
    const p = await this.raw(userId, id);
    const n = await this.db.invoices.countDocuments({ userId, projectId: p._id, status: { $ne: 'draft' } });
    if (n) throw new ConflictException(`This project has ${n} sent or cancelled ${n === 1 ? 'invoice' : 'invoices'}. Keep it as a record and mark it completed or cancelled.`);
    await this.db.invoices.deleteMany({ userId, projectId: p._id });
    await this.db.clientProjects.deleteOne({ _id: id, userId });
    if (p.leadId) await this.moveLead(userId, String(p.leadId), 'in_progress', 'won', 'Project deleted');
    await this.audit.log({ userId, action: 'client_project.deleted', entity: 'client_project', entityId: id });
    return { ok: true };
  }

  async log(userId: string, id: string, input: ProjectLogInput) {
    const { kind, ...entry } = input;
    const r = await this.db.clientProjects.updateOne({ _id: id, userId }, { $push: { [LOG[kind]]: { $each: [entry], $slice: -2000 } } });
    if (!r.matchedCount) throw new NotFoundException('Project not found');
    return this.get(userId, id);
  }

  async unlog(userId: string, id: string, kind: keyof typeof LOG, entryId: string) {
    const r = await this.db.clientProjects.updateOne({ _id: id, userId }, { $pull: { [LOG[kind]]: { _id: entryId } } });
    if (!r.matchedCount) throw new NotFoundException('Project not found');
    return this.get(userId, id);
  }

  // ---------- scope ----------

  /**
   * A suggested scope from the client's brief. Nothing is saved. With AI, what the brief is said to ask for must be quoted
   * from it, or it is dropped.
   */
  async suggestScope(userId: string, id: string, useAi: boolean) {
    const p = await this.raw(userId, id);
    return this.scopeOf(userId, { title: p.title, client: p.clientName, brief: p.brief }, useAi);
  }

  async scopeOf(userId: string, p: { title: string; client: string | null; brief?: string | null }, useAi: boolean) {
    if (!p.brief?.trim()) throw new BadRequestException('Paste the client’s brief first.');
    const { title: _t, client: _c, ...rules } = scopeFromBrief(p.title, p.client, p.brief);
    if (!useAi) return { scope: rules, milestones: [] as string[], generatedBy: 'rules', notice: null as string | null };
    if (!(await this.ai.canRun(userId, true))) return { scope: rules, milestones: [], generatedBy: 'rules', notice: `This uses the client’s own lines. ${await this.ai.whyNot(userId)}` };
    try {
      const { data, response } = await this.ai.structured(userId, { task: 'brief_scope', messages: briefScopePrompt(p.title, p.brief), containsPersonalData: true, temperature: 0.2, maxTokens: 2000 }, briefScopeSchema);
      const { scope, dropped } = checkBriefScope(data, p.brief);
      const { milestones, ...rest } = scope;
      return {
        scope: { ...rules, ...rest, inScope: rest.inScope.length ? rest.inScope : rules.inScope, deliverables: rest.deliverables.length ? rest.deliverables : rules.deliverables },
        milestones,
        generatedBy: `llm:${response.providerId}`,
        notice: dropped ? `${dropped} AI ${dropped === 1 ? 'line was' : 'lines were'} dropped because the brief does not say it.` : null,
      };
    } catch {
      return { scope: rules, milestones: [], generatedBy: 'rules', notice: 'The AI provider did not answer, so this uses the client’s own lines.' };
    }
  }

  /** Recorded when the user says that the client agreed. */
  async agreeScope(userId: string, id: string, input: { on: string; note?: string | null }) {
    const p = await this.raw(userId, id);
    const s = plainScope(p.scope);
    if (!s.inScope.length && !s.deliverables.length) throw new BadRequestException('Write the scope first.');
    if (input.on > (await this.today(userId))) throw new BadRequestException('The date is in the future.');
    await this.db.clientProjects.updateOne({ _id: id, userId }, { $set: { scopeAgreed: { at: input.on, note: input.note ?? null } } });
    await this.audit.log({ userId, action: 'client_project.scope_agreed', entity: 'client_project', entityId: id, meta: { on: input.on } });
    return this.get(userId, id);
  }

  async exportScope(userId: string, id: string, format: 'pdf' | 'docx') {
    const p = await this.raw(userId, id);
    const { sections } = buildScope({ title: p.title, client: p.clientName, ...plainScope(p.scope) }, p);
    if (!sections.length) throw new BadRequestException('Write the scope first.');
    const doc: PlainDocument = { title: `Scope of work: ${p.title}`, subtitle: [p.clientName ? `For ${p.clientName}` : null, await this.today(userId)].filter(Boolean).join(' · '), blocks: markdownBlocks(scopeText(p.title, sections)).slice(1), footer: 'A summary of the agreed work. It is not a contract and not legal advice.' };
    return { buf: format === 'pdf' ? await renderDocPdf(doc) : await renderDocDocx(doc), name: `scope-${fileName(p.title)}.${format}`, mime: MIME[format] };
  }

  // ---------- invoices ----------

  private async invoice(userId: string, id: string) {
    const i: any = await this.db.invoices.findOne({ _id: id, userId }).lean();
    if (!i) throw new NotFoundException('Invoice not found');
    return i;
  }

  /** The highest number used so far, plus one. Keeps the wording around it: "2026-014" becomes "2026-015". */
  private async nextNumber(userId: string) {
    const last: any[] = await this.db.invoices.find({ userId }).select('number').sort({ _id: -1 }).limit(500).lean();
    const taken = new Set(last.map((x) => x.number));
    const m = /^(.*?)(\d+)$/.exec(last[0]?.number ?? '');
    const [prefix, width] = m ? [m[1], m[2].length] : [`${(await this.today(userId)).slice(0, 4)}-`, 3];
    for (let n = m ? Number(m[2]) + 1 : 1; ; n++) {
      const x = `${prefix}${String(n).padStart(width, '0')}`;
      if (!taken.has(x)) return x;
    }
  }

  async createInvoice(userId: string, input: InvoiceFields) {
    const p = await this.raw(userId, input.projectId);
    const prev: any = await this.db.invoices.findOne({ userId }).sort({ _id: -1 }).select('from taxLabel').lean();
    const issueDate = input.issueDate ?? (await this.today(userId));
    if (input.dueDate && input.dueDate < issueDate) throw new BadRequestException('The due date is before the invoice date.');
    try {
      const doc = await this.db.invoices.create({ ...input, userId, projectId: p._id, currency: p.currency, number: input.number ?? (await this.nextNumber(userId)), issueDate, from: input.from ?? prev?.from ?? null, billTo: input.billTo ?? p.clientName ?? null, status: 'draft' });
      await this.audit.log({ userId, action: 'invoice.created', entity: 'invoice', entityId: String(doc._id) });
      return this.invoiceOut(doc.toObject(), await this.today(userId));
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw new ConflictException('You already used this invoice number.');
      throw e;
    }
  }

  async updateInvoice(userId: string, id: string, input: Partial<InvoiceFields>) {
    const i = await this.invoice(userId, id);
    // A sent invoice is a record. Only the note to yourself stays editable.
    if (i.status !== 'draft' && Object.keys(input).some((k) => k !== 'notes')) throw new ConflictException('This invoice was sent. Cancel it and create a new one instead of changing it.');
    const issue = input.issueDate ?? i.issueDate;
    const due = input.dueDate === undefined ? i.dueDate : input.dueDate;
    if (due && due < issue) throw new BadRequestException('The due date is before the invoice date.');
    try {
      await this.db.invoices.updateOne({ _id: id, userId }, { $set: input });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw new ConflictException('You already used this invoice number.');
      throw e;
    }
    return this.invoiceOut(await this.invoice(userId, id), await this.today(userId));
  }

  /** CareerOS does not send invoices. This records that the user did. */
  async invoiceSent(userId: string, id: string, on: string) {
    const i = await this.invoice(userId, id);
    if (i.status !== 'draft') throw new ConflictException(`This invoice is already ${i.status}.`);
    if (on > (await this.today(userId))) throw new BadRequestException('The date is in the future.');
    await this.db.invoices.updateOne({ _id: id, userId, status: 'draft' }, { $set: { status: 'sent', sentOn: on } });
    await this.audit.log({ userId, action: 'invoice.sent_by_user', entity: 'invoice', entityId: id, meta: { on } });
    return this.invoiceOut(await this.invoice(userId, id), await this.today(userId));
  }

  cancelInvoice(userId: string, id: string) {
    return oneAtATime(`invoice:${id}`, () => this.cancel(userId, id));
  }

  private async cancel(userId: string, id: string) {
    const i = await this.invoice(userId, id);
    if (i.status !== 'sent') throw new ConflictException(i.status === 'draft' ? 'Delete the draft instead.' : 'This invoice is already cancelled.');
    if (i.payments?.length) throw new ConflictException('Payments are recorded on this invoice. Remove them first if they were entered by mistake.');
    await this.db.invoices.updateOne({ _id: id, userId }, { $set: { status: 'cancelled' } });
    await this.audit.log({ userId, action: 'invoice.cancelled', entity: 'invoice', entityId: id });
    return this.invoiceOut(await this.invoice(userId, id), await this.today(userId));
  }

  async deleteInvoice(userId: string, id: string) {
    const i = await this.invoice(userId, id);
    if (i.status !== 'draft') throw new ConflictException('A sent invoice stays as a record. Cancel it instead.');
    await this.db.invoices.deleteOne({ _id: id, userId, status: 'draft' });
    return { ok: true };
  }

  /** One at a time per invoice, so that two payments at the same moment never add up to more than the open amount. */
  pay(userId: string, id: string, input: z.infer<typeof paymentSchema>) {
    return oneAtATime(`invoice:${id}`, () => this.addPayment(userId, id, input));
  }

  private async addPayment(userId: string, id: string, input: z.infer<typeof paymentSchema>) {
    const i = await this.invoice(userId, id);
    if (i.status !== 'sent') throw new ConflictException('Record the invoice as sent before you add a payment.');
    const { due } = invoiceTotals(i as InvoiceInput, await this.today(userId));
    if (input.amount > due) throw new BadRequestException(due ? `Only ${formatAmount(due, i.currency)} is open on this invoice.` : 'This invoice is already paid.');
    if (input.date > (await this.today(userId))) throw new BadRequestException('The date is in the future.');
    await this.db.invoices.updateOne({ _id: id, userId }, { $push: { payments: input } });
    await this.audit.log({ userId, action: 'invoice.payment', entity: 'invoice', entityId: id });
    return this.invoiceOut(await this.invoice(userId, id), await this.today(userId));
  }

  async unpay(userId: string, id: string, paymentId: string) {
    await this.invoice(userId, id);
    await this.db.invoices.updateOne({ _id: id, userId }, { $pull: { payments: { _id: paymentId } } });
    await this.audit.log({ userId, action: 'invoice.payment_removed', entity: 'invoice', entityId: id });
    return this.invoiceOut(await this.invoice(userId, id), await this.today(userId));
  }

  async exportInvoice(userId: string, id: string, format: 'pdf' | 'docx') {
    const i = await this.invoice(userId, id);
    const t = invoiceTotals(i as InvoiceInput, await this.today(userId));
    const m = (n: number) => formatAmount(n, i.currency);
    const doc: PlainDocument = {
      title: `Invoice ${i.number}`,
      subtitle: [`Date: ${i.issueDate}`, i.dueDate ? `Due: ${i.dueDate}` : null, i.status === 'draft' ? 'DRAFT' : i.status === 'cancelled' ? 'CANCELLED' : null].filter(Boolean).join(' · '),
      blocks: [
        ...(i.from ? [{ kind: 'heading' as const, level: 2 as const, text: 'From' }, ...String(i.from).split('\n').filter((l: string) => l.trim()).map((text: string) => ({ kind: 'paragraph' as const, text }))] : []),
        ...(i.billTo ? [{ kind: 'heading' as const, level: 2 as const, text: 'To' }, ...String(i.billTo).split('\n').filter((l: string) => l.trim()).map((text: string) => ({ kind: 'paragraph' as const, text }))] : []),
        {
          kind: 'table' as const,
          head: ['Description', 'Quantity', 'Unit price', 'Amount'],
          rows: [
            ...i.lines.map((l: any) => [l.label, String(l.qty), m(l.unitPrice), m(l.qty * l.unitPrice)]),
            ...(i.taxPct ? [['Subtotal', '', '', m(t.subtotal)], [`${i.taxLabel || 'Tax'} ${i.taxPct}%`, '', '', m(t.tax)]] : []),
            ['Total', '', '', m(t.total)],
            ...(t.paid ? [['Paid', '', '', m(t.paid)], ['Open', '', '', m(t.due)]] : []),
          ],
          right: [1, 2, 3],
        },
        ...(i.notes ? [{ kind: 'paragraph' as const, text: i.notes }] : []),
      ],
    };
    return { buf: format === 'pdf' ? await renderDocPdf(doc) : await renderDocDocx(doc), name: `invoice-${fileName(i.number)}.${format}`, mime: MIME[format] };
  }

  // ---------- reminders ----------

  /** Overdue invoices, milestones due within two days, next steps you planned, and proposals without an answer for a week. Once per date. */
  async remind(userId: string, now = new Date()) {
    const today = await this.today(userId, now);
    const soon = await this.today(userId, new Date(+now + 2 * DAY));
    const [invoices, projects, waiting, planned]: any[][] = await Promise.all([
      this.db.invoices.find({ userId, status: 'sent', dueDate: { $ne: null, $lt: today } }).lean(),
      this.db.clientProjects.find({ userId, status: { $in: ['planned', 'active'] }, milestones: { $elemMatch: { dueDate: { $ne: null, $lte: soon }, doneAt: null } } }).select('title milestones').lean(),
      this.db.freelance.find({ userId, status: 'proposal_sent', sentAt: { $lte: new Date(+now - 7 * DAY), $gte: new Date(+now - 45 * DAY) } }).select('title client sentAt').lean(),
      this.db.freelance.find({ userId, status: { $nin: ['lost', 'archived', 'completed'] }, 'nextStep.at': { $gte: new Date(+now - 7 * DAY), $lte: new Date(+now + DAY) } }).select('title nextStep').lean(),
    ]);
    const sent = { invoices: 0, milestones: 0, proposals: 0, nextSteps: 0 };
    const tell = async (what: keyof typeof sent, title: string, body: string, link: string, dedupeKey: string) => {
      if (await this.notifications.notify(userId, { type: 'freelance', title, body, link, dedupeKey })) sent[what]++;
    };
    for (const i of invoices) {
      const t = invoiceTotals(i as InvoiceInput, today);
      if (t.state === 'overdue') await tell('invoices', `Invoice ${i.number} is overdue`, `${formatAmount(t.due, i.currency)} was due on ${i.dueDate}. Send the client a short reminder, or record the payment.`, `/freelance?project=${i.projectId}`, `inv_due:${i._id}:${i.dueDate}`);
    }
    for (const p of projects)
      for (const m of p.milestones ?? [])
        if (!m.doneAt && m.dueDate && m.dueDate <= soon) await tell('milestones', `${m.dueDate < today ? 'Late' : m.dueDate === today ? 'Due today' : 'Due soon'}: ${m.title}`, p.title, `/freelance?project=${p._id}`, `ms_due:${m._id}:${m.dueDate}`);
    for (const l of planned) {
      const day = await this.today(userId, l.nextStep.at);
      await tell('nextSteps', `${day < today ? 'Still open' : day === today ? 'Today' : 'Tomorrow'}: ${l.nextStep.text}`, l.title, `/freelance?lead=${l._id}`, `lead_next:${l._id}:${+new Date(l.nextStep.at)}`);
    }
    for (const l of waiting) await tell('proposals', `No answer yet: ${l.title}`, `You sent the proposal${l.client ? ` to ${l.client}` : ''} on ${await this.today(userId, l.sentAt)}. Ask once, politely, or mark it as lost.`, `/freelance?lead=${l._id}`, `prop_wait:${l._id}`);
    return sent;
  }
}

const fileName = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60).toLowerCase() || 'document';
const exportQuery = z.object({ format: z.enum(['pdf', 'docx']).default('pdf') });
const dayInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const agreeSchema = z.object({ on: dayInput, note: z.string().trim().max(500).optional().nullable(), confirmAgreedByClient: z.literal(true) });
const sentSchema = z.object({ on: dayInput, confirmSentByUser: z.literal(true) });
const briefSchema = z.object({ text: z.string().trim().min(10, 'Paste the brief').max(40000) });
const kindPipe = new ZodPipe(z.enum(['time', 'cost', 'feedback']));
function file(res: Response, f: { buf: Buffer; name: string; mime: string }) {
  res.set({ 'Content-Type': f.mime, 'Content-Disposition': fileHeader(f.name) });
  return new StreamableFile(f.buf);
}

@ApiTags('freelance')
@Controller('freelance')
export class ClientWorkController {
  constructor(private readonly svc: ClientWorkService) {}
  @TokenScope('read')
  @Get('business')
  overview(@CurrentUser() u: AuthUser) {
    return this.svc.overview(u.id);
  }
  /** Reads a pasted brief. Nothing is stored. */
  @Post('brief/analyse')
  analyse(@Body(new ZodPipe(briefSchema)) b: { text: string }) {
    return analyseBrief(b.text);
  }
  @Post('projects')
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(clientProjectSchema)) b: ClientProjectInput) {
    return this.svc.create(u.id, b);
  }
  @TokenScope('read')
  @Get('projects/:id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Patch('projects/:id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(clientProjectUpdateSchema)) b: Partial<ClientProjectInput>) {
    return this.svc.update(u.id, id, b);
  }
  @Delete('projects/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
  @TokenScope('prepare')
  @Post('projects/:id/log')
  log(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(projectLogSchema)) b: ProjectLogInput) {
    return this.svc.log(u.id, id, b);
  }
  @Delete('projects/:id/log/:kind/:entry')
  unlog(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('kind', kindPipe) kind: 'time' | 'cost' | 'feedback', @Param('entry', ObjectIdPipe) entry: string) {
    return this.svc.unlog(u.id, id, kind, entry);
  }
  @AgentTask('freelance', 'Suggest a scope from a brief')
  @Post('projects/:id/scope/suggest')
  suggest(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(z.object({ useAi: z.boolean().default(false) }))) b: { useAi: boolean }) {
    return this.svc.suggestScope(u.id, id, b.useAi);
  }
  @Post('projects/:id/scope/agreed')
  agree(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(agreeSchema)) b: z.infer<typeof agreeSchema>) {
    return this.svc.agreeScope(u.id, id, b);
  }
  @Get('projects/:id/scope/export')
  async exportScope(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(exportQuery)) q: { format: 'pdf' | 'docx' }, @Res({ passthrough: true }) res: Response) {
    return file(res, await this.svc.exportScope(u.id, id, q.format));
  }

  @Post('invoices')
  createInvoice(@CurrentUser() u: AuthUser, @Body(new ZodPipe(invoiceSchema)) b: InvoiceFields) {
    return this.svc.createInvoice(u.id, b);
  }
  @Patch('invoices/:id')
  updateInvoice(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(invoiceUpdateSchema)) b: Partial<InvoiceFields>) {
    return this.svc.updateInvoice(u.id, id, b);
  }
  @Post('invoices/:id/sent')
  sent(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(sentSchema)) b: z.infer<typeof sentSchema>) {
    return this.svc.invoiceSent(u.id, id, b.on);
  }
  @Post('invoices/:id/cancel')
  cancel(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.cancelInvoice(u.id, id);
  }
  @Delete('invoices/:id')
  deleteInvoice(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.deleteInvoice(u.id, id);
  }
  @Post('invoices/:id/payments')
  pay(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(paymentSchema)) b: z.infer<typeof paymentSchema>) {
    return this.svc.pay(u.id, id, b);
  }
  @Delete('invoices/:id/payments/:payment')
  unpay(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('payment', ObjectIdPipe) payment: string) {
    return this.svc.unpay(u.id, id, payment);
  }
  @Get('invoices/:id/export')
  async exportInvoice(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(exportQuery)) q: { format: 'pdf' | 'docx' }, @Res({ passthrough: true }) res: Response) {
    return file(res, await this.svc.exportInvoice(u.id, id, q.format));
  }
}
