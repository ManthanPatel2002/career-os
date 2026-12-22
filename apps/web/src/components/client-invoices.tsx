'use client';

import { Download, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { api, download } from '@/lib/api';
import { fmtDay, formatAmount, INVOICE_STATE_LABELS, localDay, roundMoney, type InvoiceState } from '@/lib/constants';
import { useAction } from '@/lib/hooks';
import { Badge, Button, Empty, Field, Input, Modal, Notice, Textarea } from './ui';

export const WORK_KEYS = [['client-work'], ['freelance']];
const TONE: Record<InvoiceState, 'default' | 'brand' | 'green' | 'amber' | 'red'> = { draft: 'default', sent: 'brand', part_paid: 'amber', paid: 'green', overdue: 'red', cancelled: 'default' };
interface Line { label: string; qty: string; unitPrice: string }
const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

function InvoiceEditor({ projectId, currency, invoice, onClose }: { projectId: string; currency: string; invoice?: any; onClose: () => void }) {
  const [f, setF] = useState({ number: invoice?.number ?? '', issueDate: invoice?.issueDate ?? localDay(), dueDate: invoice?.dueDate ?? localDay(14), from: invoice?.from ?? '', billTo: invoice?.billTo ?? '', taxLabel: invoice?.taxLabel ?? '', taxPct: invoice?.taxPct != null ? String(invoice.taxPct) : '', notes: invoice?.notes ?? '' });
  const [lines, setLines] = useState<Line[]>(invoice?.lines?.map((l: any) => ({ label: l.label, qty: String(l.qty), unitPrice: String(l.unitPrice) })) ?? [{ label: '', qty: '1', unitPrice: '' }]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const line = (i: number, v: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...v } : l)));
  const good = lines.filter((l) => l.label.trim() && num(l.qty) > 0 && num(l.unitPrice) >= 0);
  const subtotal = roundMoney(good.reduce((n, l) => n + roundMoney(num(l.qty) * num(l.unitPrice), currency), 0), currency);
  const tax = roundMoney((subtotal * (Number(f.taxPct) || 0)) / 100, currency);
  const save = useAction(
    () => api(invoice ? `/freelance/invoices/${invoice._id}` : '/freelance/invoices', { method: invoice ? 'PATCH' : 'POST', body: {
      ...(invoice ? {} : { projectId }), ...(f.number.trim() ? { number: f.number } : {}), issueDate: f.issueDate, dueDate: f.dueDate || null, ...(f.from.trim() || invoice ? { from: f.from || null } : {}), ...(f.billTo.trim() || invoice ? { billTo: f.billTo || null } : {}),
      taxLabel: f.taxLabel || null, taxPct: f.taxPct.trim() ? Number(f.taxPct) : null, notes: f.notes || null, lines: good.map((l) => ({ label: l.label, qty: num(l.qty), unitPrice: num(l.unitPrice) })),
    } }),
    { success: 'Invoice saved', invalidate: WORK_KEYS, onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={invoice ? `Edit invoice ${invoice.number}` : 'New invoice'} wide>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Number" hint={invoice ? undefined : 'empty = next number'}><Input value={f.number} onChange={set('number')} maxLength={40} /></Field>
          <Field label="Invoice date"><Input type="date" value={f.issueDate} onChange={set('issueDate')} /></Field>
          <Field label="Due date"><Input type="date" value={f.dueDate} onChange={set('dueDate')} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From" hint={invoice ? undefined : 'empty = as on your last invoice'}><Textarea rows={3} value={f.from} onChange={set('from')} placeholder={'Your name\nAddress\nTax number if you need one'} /></Field>
          <Field label="Bill to" hint={invoice ? undefined : 'empty = the client’s name'}><Textarea rows={3} value={f.billTo} onChange={set('billTo')} /></Field>
        </div>
        <div role="group" aria-label="Invoice lines">
          <div className="mb-1 flex items-center justify-between text-sm font-medium">Lines<Button size="sm" onClick={() => setLines([...lines, { label: '', qty: '1', unitPrice: '' }])}><Plus className="size-3.5" /> Add line</Button></div>
          <ul className="space-y-2">
            {lines.map((l, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Input aria-label={`Line ${i + 1}`} className="w-52 min-w-0 flex-1" placeholder="What it is for" value={l.label} onChange={(e) => line(i, { label: e.target.value })} />
                <Input aria-label={`Quantity of line ${i + 1}`} type="number" min="0" step="any" className="w-20" value={l.qty} onChange={(e) => line(i, { qty: e.target.value })} />
                <Input aria-label={`Unit price of line ${i + 1}`} type="number" min="0" step="any" className="w-28" placeholder={currency} value={l.unitPrice} onChange={(e) => line(i, { unitPrice: e.target.value })} />
                <button type="button" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} className="disabled:opacity-40" onClick={() => setLines(lines.filter((_, k) => k !== i))}><X className="size-4 text-muted" /></button>
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tax name" hint="e.g. VAT or GST"><Input value={f.taxLabel} onChange={set('taxLabel')} maxLength={40} /></Field>
          <Field label="Tax %" hint="CareerOS does not know which rate applies to you"><Input type="number" min="0" max="100" step="any" value={f.taxPct} onChange={set('taxPct')} /></Field>
        </div>
        <Field label="Note on the invoice" hint="payment details, for example"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm" aria-live="polite">Subtotal {formatAmount(subtotal, currency)}{tax > 0 && <> · tax {formatAmount(tax, currency)}</>} · <span className="font-semibold">total {formatAmount(roundMoney(subtotal + tax, currency), currency)}</span></p>
          <div className="flex gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!good.length || good.length !== lines.length} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save invoice</Button></div>
        </div>
      </div>
    </Modal>
  );
}

function InvoiceRow({ i, showProject, onProject }: { i: any; showProject?: boolean; onProject?: (id: string) => void }) {
  const [mode, setMode] = useState<null | 'edit' | 'sent' | 'pay' | 'cancel' | 'delete'>(null);
  const [on, setOn] = useState(localDay());
  const [amount, setAmount] = useState('');
  const done = () => setMode(null);
  const full = useAction<void, any>(() => api(`/freelance/projects/${i.projectId}`), {});
  const act = useAction((v: { path: string; body?: object; method?: string }) => api(`/freelance/invoices/${i._id}${v.path}`, { method: v.method ?? 'POST', body: v.body }), { success: 'Saved', invalidate: WORK_KEYS, onSuccess: done });
  const [editing, setEditing] = useState<any>(null);
  const state = i.totals.state as InvoiceState;
  const get = (format: string) => download(`/freelance/invoices/${i._id}/export?format=${format}`, `invoice-${i.number}.${format}`);
  return (
    <li className="rounded-lg border border-line bg-panel-2 p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{i.number}</span><Badge tone={TONE[state]}>{INVOICE_STATE_LABELS[state]}</Badge>{showProject && i.projectTitle && <button className="text-brand-2 hover:underline" onClick={() => onProject?.(i.projectId)}>{i.projectTitle}</button>}</div>
          <div className="mt-1 text-xs text-muted">{fmtDay(i.issueDate)}{i.dueDate && <> · due {fmtDay(i.dueDate)}</>}{i.sentOn && <> · sent {fmtDay(i.sentOn)}</>}</div>
        </div>
        <div className="text-right"><div className="font-medium">{formatAmount(i.totals.total, i.currency)}</div>{i.status === 'sent' && i.totals.due > 0 && <div className="text-xs text-muted">{formatAmount(i.totals.due, i.currency)} open</div>}</div>
      </div>
      {i.payments?.length > 0 && <ul className="mt-2 space-y-1 text-xs text-muted">{i.payments.map((p: any) => <li key={p._id}>Received {formatAmount(p.amount, i.currency)} on {fmtDay(p.date)}{p.note && ` · ${p.note}`} <button className="underline hover:text-text" aria-label={`Remove payment of ${formatAmount(p.amount, i.currency)} from invoice ${i.number}`} disabled={act.isPending} onClick={() => act.mutate({ path: `/payments/${p._id}`, method: 'DELETE' })}>remove</button></li>)}</ul>}
      {!mode && (
        <div className="mt-2 flex flex-wrap gap-2">
          {i.status === 'draft' && <><Button size="sm" variant="primary" onClick={() => setMode('sent')}>I sent this invoice</Button><Button size="sm" loading={full.isPending} onClick={() => full.mutate(undefined, { onSuccess: (p: any) => setEditing(p.invoices.find((x: any) => x._id === i._id)) })}>Edit</Button></>}
          {i.status === 'sent' && i.totals.due > 0 && <Button size="sm" variant="primary" onClick={() => { setAmount(String(i.totals.due)); setMode('pay'); }}>Record a payment</Button>}
          <Button size="sm" onClick={() => get('pdf')}><Download className="size-3.5" /> PDF</Button>
          <Button size="sm" onClick={() => get('docx')}><Download className="size-3.5" /> Word</Button>
          {i.status === 'draft' && <Button size="sm" variant="ghost" onClick={() => setMode('delete')}>Delete</Button>}
          {i.status === 'sent' && !i.payments?.length && <Button size="sm" variant="ghost" onClick={() => setMode('cancel')}>Cancel invoice</Button>}
        </div>
      )}
      {(mode === 'sent' || mode === 'pay') && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <Field label={mode === 'sent' ? 'Sent on' : 'Received on'}><Input type="date" className="w-40" max={localDay()} value={on} onChange={(e) => setOn(e.target.value)} /></Field>
          {mode === 'pay' && <Field label={`Amount in ${i.currency}`}><Input type="number" min="0" step="any" className="w-32" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>}
          <Button size="sm" variant="primary" loading={act.isPending} disabled={!on || (mode === 'pay' && !(Number(amount) > 0))} onClick={() => act.mutate(mode === 'sent' ? { path: '/sent', body: { on, confirmSentByUser: true } } : { path: '/payments', body: { date: on, amount: Number(amount) } })}>{mode === 'sent' ? 'Yes, I sent it' : 'Save payment'}</Button>
          <Button size="sm" variant="ghost" onClick={done}>Back</Button>
          {mode === 'sent' && <p className="basis-full text-xs text-muted">CareerOS does not send it for you. After this, the invoice can no longer be changed.</p>}
        </div>
      )}
      {(mode === 'cancel' || mode === 'delete') && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {mode === 'cancel' ? 'It stays in your records as cancelled. Tell the client too.' : 'Delete this draft?'}
          <Button size="sm" variant="primary" loading={act.isPending} onClick={() => act.mutate(mode === 'cancel' ? { path: '/cancel' } : { path: '', method: 'DELETE' })}>{mode === 'cancel' ? 'Yes, cancel it' : 'Yes, delete it'}</Button>
          <Button size="sm" variant="ghost" onClick={done}>Back</Button>
        </div>
      )}
      {editing && <InvoiceEditor projectId={i.projectId} currency={i.currency} invoice={editing} onClose={() => setEditing(null)} />}
    </li>
  );
}

export function InvoiceList({ items, showProject, onProject }: { items: any[]; showProject?: boolean; onProject?: (id: string) => void }) {
  return <ul className="space-y-2">{items.map((i) => <InvoiceRow key={i._id} i={i} showProject={showProject} onProject={onProject} />)}</ul>;
}

export function ProjectInvoices({ project }: { project: any }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-3">
      {project.invoices.length ? <InvoiceList items={project.invoices} /> : <Empty title="No invoices yet" body="Create one, download it, and send it yourself." />}
      <Button onClick={() => setAdding(true)}><Plus className="size-4" /> New invoice</Button>
      {adding && <InvoiceEditor projectId={project._id} currency={project.currency} onClose={() => setAdding(false)} />}
    </div>
  );
}

export function AllInvoices({ data, onProject }: { data: any; onProject: (id: string) => void }) {
  if (!data.invoices.length) return <Empty title="No invoices yet" body="Open a client project and create an invoice there." />;
  return <div className="space-y-3"><InvoiceList items={data.invoices} showProject onProject={onProject} /><Notice>{data.note}</Notice></div>;
}
