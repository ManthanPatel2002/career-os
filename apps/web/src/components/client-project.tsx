'use client';

import { ArrowLeft, Copy, Download, Plus, Sparkles, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, download } from '@/lib/api';
import { BRIEF_PARTS, CLIENT_PROJECT_STATUSES, CURRENCIES, fmtDay, formatAmount, localDay, PRICING_LABELS, type BriefPart, type Pricing } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { ProjectInvoices, WORK_KEYS } from './client-invoices';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, Progress, Select, Textarea } from './ui';

const LINK = 'text-brand-2 hover:underline';
const toLines = (s: string) => s.split('\n').map((x) => x.replace(/^\s*[-*•]\s+/, '').trim()).filter((x) => x.length > 1);
const numOr = (s: string) => (s.trim() === '' ? null : Number(s));

/** The client's own words, sorted, with what is missing and what to watch. Used for leads and for projects. */
export function BriefAnalysis({ a }: { a: any }) {
  if (!a) return null;
  const parts = (Object.keys(BRIEF_PARTS) as BriefPart[]).map((p) => ({ p, lines: a.lines.filter((l: any) => l.part === p) })).filter((x) => x.lines.length);
  return (
    <div className="space-y-3 text-sm">
      {parts.length > 0 && <div className="grid gap-3 md:grid-cols-2">{parts.map(({ p, lines }) => <div key={p}><h4 className="mb-1 text-xs font-medium text-muted">{BRIEF_PARTS[p]}</h4><ul className="space-y-1">{lines.map((l: any, i: number) => <li key={i} className="break-words">“{l.quote}”</li>)}</ul></div>)}</div>}
      {a.skills.length > 0 && <div className="flex flex-wrap gap-1">{a.skills.map((s: string) => <Badge key={s}>{s}</Badge>)}</div>}
      {a.questions.length > 0 && <div><h4 className="mb-1 text-xs font-medium text-muted">Ask the client</h4><ul className="list-disc space-y-1 pl-4">{a.questions.map((q: string) => <li key={q}>{q}</li>)}</ul></div>}
      {a.risks.length > 0 && <div><h4 className="mb-1 text-xs font-medium text-muted">Watch out for</h4><ul className="space-y-1.5">{a.risks.map((r: any) => <li key={r.key}><span className="font-medium">{r.label}</span>{r.quote && <span className="text-muted"> “{r.quote}”</span>}<span className="block text-xs text-muted">{r.advice}</span></li>)}</ul></div>}
    </div>
  );
}

export function NewProject({ lead, onClose, onCreated }: { lead?: any; onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ title: lead?.title ?? '', clientName: lead?.client ?? '', pricing: 'fixed' as Pricing, currency: 'USD', price: '', hourlyRate: '', deadline: lead?.deadline ? String(lead.deadline).slice(0, 10) : '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value } as typeof f);
  const save = useAction(
    () => api<any>('/freelance/projects', { body: { title: f.title, clientName: f.clientName || null, leadId: lead?._id, pricing: f.pricing, currency: f.currency, price: f.pricing === 'fixed' ? numOr(f.price) : null, hourlyRate: numOr(f.hourlyRate), deadline: f.deadline || null, status: 'active' } }),
    { success: 'Project started', invalidate: WORK_KEYS, onSuccess: (p) => onCreated(p._id) },
  );
  return (
    <Modal open onClose={onClose} title="Start a client project">
      <div className="space-y-3">
        {lead && <Notice>The client’s brief{lead.proposal ? ' and your proposal stay' : ' stays'} linked. Fill in what you agreed.</Notice>}
        <Field label="Project"><Input autoFocus value={f.title} onChange={set('title')} maxLength={300} /></Field>
        <Field label="Client"><Input value={f.clientName} onChange={set('clientName')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Priced"><Select value={f.pricing} onChange={set('pricing')}>{Object.entries(PRICING_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Currency"><Select value={f.currency} onChange={set('currency')}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          {f.pricing === 'fixed' && <Field label="Agreed price" hint="without tax"><Input type="number" min="0" step="any" value={f.price} onChange={set('price')} /></Field>}
          <Field label="Hourly rate" hint={f.pricing === 'fixed' ? 'optional, for your estimate' : undefined}><Input type="number" min="0" step="any" value={f.hourlyRate} onChange={set('hourlyRate')} /></Field>
          <Field label="Finish date"><Input type="date" value={f.deadline} onChange={set('deadline')} /></Field>
        </div>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={f.title.trim().length < 2} loading={save.isPending} onClick={() => save.mutate(undefined)}>Start project</Button></div>
      </div>
    </Modal>
  );
}

function Figure({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <div className="min-w-0 rounded-lg border border-line bg-panel-2 p-3"><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 break-words text-sm font-semibold">{children}</dd>{hint && <dd className="mt-0.5 text-xs text-muted">{hint}</dd>}</div>;
}

function Money({ p }: { p: any }) {
  const m = p.money;
  const amount = (n: number | null) => (n == null ? '—' : formatAmount(n, m.currency));
  return (
    <Card title="Money and hours">
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Figure label="Agreed" hint={p.pricing === 'hourly' ? 'logged hours × rate' : 'without tax'}>{amount(m.agreed)}</Figure>
        <Figure label="Invoiced">{amount(m.invoiced)}</Figure>
        <Figure label="Received">{amount(m.received)}</Figure>
        <Figure label="Open" hint={m.overdue > 0 ? `${amount(m.overdue)} overdue` : undefined}>{amount(m.outstanding)}</Figure>
        <Figure label="Costs">{amount(m.costs)}</Figure>
        <Figure label="Hours logged" hint={p.estimate.highHours ? `estimate ${p.estimate.lowHours}–${p.estimate.highHours}` : undefined}>{m.hours || '—'}</Figure>
        <Figure label="Earned so far" hint="received, less tax and costs">{amount(m.earned)}</Figure>
        <Figure label="Earned per hour">{amount(m.perHour)}</Figure>
      </dl>
      {m.notes.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted">{m.notes.map((n: string) => <li key={n}>{n}</li>)}</ul>}
    </Card>
  );
}

function useSave(id: string, success = 'Saved', onSuccess?: () => void) {
  return useAction<object, any>((body) => api(`/freelance/projects/${id}`, { method: 'PATCH', body }), { success, invalidate: WORK_KEYS, onSuccess });
}

function Details({ p }: { p: any }) {
  const from = () => ({ title: p.title, clientName: p.clientName ?? '', pricing: p.pricing as Pricing, currency: p.currency, price: p.price != null ? String(p.price) : '', hourlyRate: p.hourlyRate != null ? String(p.hourlyRate) : '', startDate: p.startDate ?? '', deadline: p.deadline ?? '', signedOn: p.contract?.signedOn ?? '', documentId: p.contract?.documentId ?? '', contractNote: p.contract?.note ?? '', notes: p.notes ?? '' });
  const [f, setF] = useState(from);
  const docs = useApi<any[]>(['career-docs'], '/career-documents');
  const set = (k: keyof ReturnType<typeof from>) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value } as typeof f);
  const save = useSave(p._id);
  const dirty = JSON.stringify(f) !== JSON.stringify(from());
  return (
    <Card title="Terms and contract">
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Project"><Input value={f.title} onChange={set('title')} /></Field>
          <Field label="Client"><Input value={f.clientName} onChange={set('clientName')} /></Field>
          <Field label="Priced"><Select value={f.pricing} onChange={set('pricing')}>{Object.entries(PRICING_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Currency"><Select value={f.currency} onChange={set('currency')}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Agreed price" hint="without tax"><Input type="number" min="0" step="any" value={f.price} onChange={set('price')} /></Field>
          <Field label="Hourly rate"><Input type="number" min="0" step="any" value={f.hourlyRate} onChange={set('hourlyRate')} /></Field>
          <Field label="Start"><Input type="date" value={f.startDate} onChange={set('startDate')} /></Field>
          <Field label="Finish date"><Input type="date" value={f.deadline} onChange={set('deadline')} /></Field>
          <Field label="Contract signed on"><Input type="date" value={f.signedOn} onChange={set('signedOn')} /></Field>
          <Field label="Signed copy" hint="from Portfolio → documents"><Select value={f.documentId} onChange={set('documentId')}><option value="">Not linked</option>{(docs.data ?? []).map((d) => <option key={d._id} value={d._id}>{d.title}</option>)}</Select></Field>
        </div>
        <Field label="Payment and contract terms" hint="as agreed"><Textarea rows={2} value={f.contractNote} onChange={set('contractNote')} maxLength={1000} /></Field>
        <Field label="Notes for yourself"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
        <Button variant="primary" disabled={!dirty || f.title.trim().length < 2} loading={save.isPending} onClick={() => save.mutate({ title: f.title, clientName: f.clientName || null, pricing: f.pricing, currency: f.currency, price: numOr(f.price), hourlyRate: numOr(f.hourlyRate), startDate: f.startDate || null, deadline: f.deadline || null, contract: { signedOn: f.signedOn || null, documentId: f.documentId || null, note: f.contractNote || null }, notes: f.notes || null })}>Save terms</Button>
        <p className="text-xs text-muted">{p.note}</p>
      </div>
    </Card>
  );
}

const SCOPE_LISTS = [['inScope', 'Included'], ['deliverables', 'What you hand over'], ['outOfScope', 'Not included'], ['assumptions', 'Assumptions']] as const;

function Scope({ p }: { p: any }) {
  const from = (s: any) => ({ summary: s.summary ?? '', inScope: s.inScope.join('\n'), deliverables: s.deliverables.join('\n'), outOfScope: s.outOfScope.join('\n'), assumptions: s.assumptions.join('\n'), acceptance: s.acceptance ?? '', revisions: s.revisions != null ? String(s.revisions) : '' });
  const saved = from(p.scope);
  const [f, setF] = useState(saved);
  const [brief, setBrief] = useState<string>(p.brief ?? '');
  const [suggested, setSuggested] = useState<any>(null);
  const [agreeOn, setAgreeOn] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useSave(p._id);
  const suggest = useAction<boolean, any>((useAi) => api(`/freelance/projects/${p._id}/scope/suggest`, { body: { useAi } }), { onSuccess: (r) => { setSuggested(r); setF({ ...from(r.scope), acceptance: r.scope.acceptance ?? f.acceptance, revisions: r.scope.revisions != null ? String(r.scope.revisions) : f.revisions }); } });
  const agree = useAction(() => api(`/freelance/projects/${p._id}/scope/agreed`, { body: { on: agreeOn, confirmAgreedByClient: true } }), { success: 'Recorded', invalidate: WORK_KEYS, onSuccess: () => setAgreeOn(null) });
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const milestones: string[] = (suggested?.milestones ?? []).filter((t: string) => !p.milestones.some((m: any) => m.title === t));
  const text = p.scopeDoc.sections.map((s: any) => [s.title, s.text, ...(s.points ?? []).map((x: string) => `- ${x}`)].filter(Boolean).join('\n')).join('\n\n');
  return (
    <Card title="Brief and scope of work">
      <div className="space-y-4">
        <Field label="Client’s brief" hint="paste it as they wrote it"><Textarea rows={5} value={brief} onChange={(e) => setBrief(e.target.value)} /></Field>
        {brief !== (p.brief ?? '') ? <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate({ brief: brief || null })}>Save brief</Button> : p.brief && <div className="flex flex-wrap gap-2"><Button size="sm" loading={suggest.isPending && !suggest.variables} onClick={() => suggest.mutate(false)}>Start the scope from the brief</Button><Button size="sm" loading={suggest.isPending && !!suggest.variables} onClick={() => suggest.mutate(true)}><Sparkles className="size-3.5" /> Suggest with AI</Button></div>}
        {p.analysis && <details><summary className="cursor-pointer text-sm text-muted">What the brief says, what to ask, what to watch</summary><div className="mt-3"><BriefAnalysis a={p.analysis} /></div></details>}
        {suggested && dirty && <Notice>{suggested.notice ?? (suggested.generatedBy === 'rules' ? 'These are the client’s own lines, sorted.' : 'Every line under “Included” and “What you hand over” quotes the brief.')} Check it, then save. Nothing is stored yet.</Notice>}
        {milestones.length > 0 && <div className="text-sm">Suggested milestones: {milestones.join(' · ')} <Button size="sm" loading={save.isPending} onClick={() => save.mutate({ milestones: [...p.milestones.map(toMilestone), ...milestones.map((title) => ({ title }))] })}>Add them</Button></div>}
        <Field label="What this is about"><Textarea rows={2} value={f.summary} onChange={set('summary')} /></Field>
        <div className="grid gap-3 md:grid-cols-2">
          {SCOPE_LISTS.map(([k, label]) => <Field key={k} label={label} hint="one per line"><Textarea rows={4} value={f[k]} onChange={set(k)} /></Field>)}
          <Field label="Done when" hint="how the client checks it"><Textarea rows={2} value={f.acceptance} onChange={set('acceptance')} /></Field>
          <Field label="Rounds of changes included"><Input type="number" min="0" max="50" value={f.revisions} onChange={set('revisions')} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate({ scope: { summary: f.summary || null, inScope: toLines(f.inScope), deliverables: toLines(f.deliverables), outOfScope: toLines(f.outOfScope), assumptions: toLines(f.assumptions), acceptance: f.acceptance || null, revisions: numOr(f.revisions) } }, { onSuccess: (r: any) => { setF(from(r.scope)); } })}>Save scope</Button>
          {!dirty && p.scopeDoc.sections.length > 0 && (
            <>
              <Button size="sm" onClick={() => download(`/freelance/projects/${p._id}/scope/export?format=pdf`, 'scope.pdf')}><Download className="size-3.5" /> PDF</Button>
              <Button size="sm" onClick={() => download(`/freelance/projects/${p._id}/scope/export?format=docx`, 'scope.docx')}><Download className="size-3.5" /> Word</Button>
              <Button size="sm" onClick={() => navigator.clipboard.writeText(text).then(() => toast.success('Copied'))}><Copy className="size-3.5" /> Copy</Button>
              {!p.scopeAgreed && agreeOn === null && <Button size="sm" onClick={() => setAgreeOn(localDay())}>The client agreed</Button>}
            </>
          )}
        </div>
        {p.scopeAgreed?.at && <p className="text-sm">The client agreed on {fmtDay(p.scopeAgreed.at)}. {dirty && <span className="text-amber-300">Saving a change means they have to agree again. The agreed text is kept.</span>}</p>}
        {agreeOn !== null && <div className="flex flex-wrap items-end gap-2"><Field label="Agreed on"><Input type="date" className="w-40" max={localDay()} value={agreeOn} onChange={(e) => setAgreeOn(e.target.value)} /></Field><Button size="sm" variant="primary" disabled={!agreeOn} loading={agree.isPending} onClick={() => agree.mutate(undefined)}>Yes, they agreed in writing</Button><Button size="sm" variant="ghost" onClick={() => setAgreeOn(null)}>Back</Button></div>}
        {!dirty && p.scopeDoc.open.length > 0 && <div className="text-sm"><h4 className="mb-1 text-xs font-medium text-muted">Not settled yet</h4><ul className="list-disc space-y-1 pl-4">{p.scopeDoc.open.map((o: string) => <li key={o}>{o}</li>)}</ul></div>}
        {p.scopeVersions?.length > 0 && <details><summary className="cursor-pointer text-sm text-muted">Earlier agreed scopes ({p.scopeVersions.length})</summary>{p.scopeVersions.map((v: any, i: number) => <div key={i} className="mt-2 rounded-lg border border-line p-3 text-xs"><p className="mb-1 text-muted">Agreed on {fmtDay(v.agreedAt)}</p><p className="whitespace-pre-wrap break-words">{v.text}</p></div>)}</details>}
      </div>
    </Card>
  );
}

const toMilestone = (m: any) => ({ id: m._id, title: m.title, dueDate: m.dueDate ?? null, amount: m.amount ?? null, doneAt: m.doneAt ?? null });

function Milestones({ p }: { p: any }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const save = useSave(p._id, 'Saved', () => setRows(null));
  const row = (i: number, v: object) => setRows(rows!.map((r, k) => (k === i ? { ...r, ...v } : r)));
  return (
    <Card title="Milestones" actions={!rows && <Button size="sm" onClick={() => setRows(p.milestones.length ? p.milestones.map(toMilestone) : [{ title: '' }])}>{p.milestones.length ? 'Edit' : 'Add milestones'}</Button>}>
      {rows ? (
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input aria-label={`Milestone ${i + 1}`} className="w-44 min-w-0 flex-1" value={r.title} onChange={(e) => row(i, { title: e.target.value })} />
              <Input aria-label={`Due date of milestone ${i + 1}`} type="date" className="w-40" value={r.dueDate ?? ''} onChange={(e) => row(i, { dueDate: e.target.value || null })} />
              <Input aria-label={`Amount of milestone ${i + 1}`} type="number" min="0" step="any" className="w-28" placeholder={p.currency} value={r.amount ?? ''} onChange={(e) => row(i, { amount: numOr(e.target.value) })} />
              <button type="button" aria-label={`Remove milestone ${i + 1}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}><X className="size-4 text-muted" /></button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => setRows([...rows, { title: '' }])}><Plus className="size-3.5" /> Add</Button><Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate({ milestones: rows.filter((r) => r.title.trim().length > 1) })}>Save milestones</Button><Button size="sm" variant="ghost" onClick={() => setRows(null)}>Cancel</Button></div>
        </div>
      ) : !p.milestones.length ? <p className="text-sm text-muted">Split the work into parts with a date and a payment. You are reminded before a date.</p> : (
        <div className="space-y-3">
          <Progress pct={Math.round((p.progress.done / p.progress.of) * 100)} label="Milestones done" />
          <ul className="space-y-2 text-sm">{p.milestones.map((m: any) => (
            <li key={m._id} className="flex flex-wrap items-start justify-between gap-x-3">
              <label className="flex min-w-0 items-start gap-2"><input type="checkbox" className="mt-1 accent-brand" checked={!!m.doneAt} disabled={save.isPending} onChange={(e) => save.mutate({ milestones: p.milestones.map((x: any) => ({ ...toMilestone(x), ...(x._id === m._id ? { doneAt: e.target.checked ? localDay() : null } : {}) })) })} /><span className={m.doneAt ? 'text-muted line-through' : ''}>{m.title}</span></label>
              <span className="text-xs text-muted">{[m.doneAt ? `done ${fmtDay(m.doneAt)}` : m.dueDate && `due ${fmtDay(m.dueDate)}`, m.amount != null && formatAmount(m.amount, p.currency)].filter(Boolean).join(' · ')}</span>
            </li>
          ))}</ul>
        </div>
      )}
    </Card>
  );
}

function Estimate({ p }: { p: any }) {
  const [rows, setRows] = useState<Array<{ task: string; lowHours: string; highHours: string }> | null>(null);
  const save = useSave(p._id, 'Saved', () => setRows(null));
  const row = (i: number, v: object) => setRows(rows!.map((r, k) => (k === i ? { ...r, ...v } : r)));
  const saved: any[] = p.estimateLines;
  return (
    <Card title="Estimate" actions={!rows && <Button size="sm" onClick={() => setRows(saved.length ? saved.map((e) => ({ task: e.task, lowHours: String(e.lowHours), highHours: String(e.highHours) })) : [{ task: '', lowHours: '', highHours: '' }])}>{saved.length ? 'Edit' : 'Add estimate'}</Button>}>
      {rows ? (
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input aria-label={`Task ${i + 1}`} className="w-44 min-w-0 flex-1" value={r.task} onChange={(e) => row(i, { task: e.target.value })} />
              <Input aria-label={`Lowest hours for task ${i + 1}`} type="number" min="0" step="any" className="w-24" placeholder="from h" value={r.lowHours} onChange={(e) => row(i, { lowHours: e.target.value })} />
              <Input aria-label={`Highest hours for task ${i + 1}`} type="number" min="0" step="any" className="w-24" placeholder="to h" value={r.highHours} onChange={(e) => row(i, { highHours: e.target.value })} />
              <button type="button" aria-label={`Remove task ${i + 1}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}><X className="size-4 text-muted" /></button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => setRows([...rows, { task: '', lowHours: '', highHours: '' }])}><Plus className="size-3.5" /> Add</Button><Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate({ estimate: rows.filter((r) => r.task.trim().length > 1).map((r) => ({ task: r.task, lowHours: Number(r.lowHours) || 0, highHours: Math.max(Number(r.highHours) || 0, Number(r.lowHours) || 0) })) })}>Save estimate</Button><Button size="sm" variant="ghost" onClick={() => setRows(null)}>Cancel</Button></div>
        </div>
      ) : !saved.length ? <p className="text-sm text-muted">Hours per task, from lowest to highest. A range shows how sure you are.</p> : (
        <div className="space-y-2 text-sm">
          <ul className="space-y-1">{saved.map((e, i) => <li key={i} className="flex justify-between gap-3"><span className="min-w-0 break-words">{e.task}</span><span className="shrink-0 text-muted">{e.lowHours}–{e.highHours} h</span></li>)}</ul>
          <p className="border-t border-line pt-2 font-medium">{p.estimate.lowHours}–{p.estimate.highHours} hours{p.estimate.low != null && <> · {formatAmount(p.estimate.low, p.currency)} to {formatAmount(p.estimate.high, p.currency)}</>}</p>
          {p.estimate.low == null && <p className="text-xs text-muted">Add an hourly rate under Terms to see it as money.</p>}
        </div>
      )}
    </Card>
  );
}

function Log({ p }: { p: any }) {
  const [t, setT] = useState({ date: localDay(), hours: '', note: '' });
  const [c, setC] = useState({ date: localDay(), label: '', amount: '' });
  const [fb, setFb] = useState({ date: localDay(), text: '', mayQuote: false });
  const add = useAction((body: object) => api(`/freelance/projects/${p._id}/log`, { body }), { success: 'Added', invalidate: WORK_KEYS });
  const drop = useAction((v: { kind: string; id: string }) => api(`/freelance/projects/${p._id}/log/${v.kind}/${v.id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: WORK_KEYS });
  const x = (kind: string, id: string, label: string) => <button type="button" className="shrink-0" aria-label={`Remove ${label}`} disabled={drop.isPending} onClick={() => drop.mutate({ kind, id })}><X className="size-3.5 text-muted" /></button>;
  const last = (xs: any[]) => [...xs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  return (
    <>
      <Card title="Hours">
        <div className="space-y-2">
          <div className="flex gap-2"><Input aria-label="Day worked" type="date" className="min-w-0 flex-1" value={t.date} onChange={(e) => setT({ ...t, date: e.target.value })} /><Input aria-label="Hours worked" type="number" min="0" step="any" className="w-20" placeholder="h" value={t.hours} onChange={(e) => setT({ ...t, hours: e.target.value })} /></div>
          <Input aria-label="What you worked on" placeholder="What you worked on" value={t.note} onChange={(e) => setT({ ...t, note: e.target.value })} />
          <Button size="sm" disabled={!(Number(t.hours) > 0) || !t.date} loading={add.isPending} onClick={() => add.mutate({ kind: 'time', date: t.date, hours: Number(t.hours), note: t.note || null }, { onSuccess: () => setT({ ...t, hours: '', note: '' }) })}>Log hours</Button>
          <ul className="space-y-1 text-xs">{last(p.time ?? []).map((e) => <li key={e._id} className="flex justify-between gap-2"><span className="min-w-0 break-words">{fmtDay(e.date)} · {e.hours} h{e.note && ` · ${e.note}`}</span>{x('time', e._id, `${e.hours} hours on ${fmtDay(e.date)}`)}</li>)}</ul>
        </div>
      </Card>
      <Card title="Costs">
        <div className="space-y-2">
          <div className="flex gap-2"><Input aria-label="Day of the cost" type="date" className="min-w-0 flex-1" value={c.date} onChange={(e) => setC({ ...c, date: e.target.value })} /><Input aria-label="Cost" type="number" min="0" step="any" className="w-24" placeholder={p.currency} value={c.amount} onChange={(e) => setC({ ...c, amount: e.target.value })} /></div>
          <Input aria-label="What you paid for" placeholder="What you paid for" value={c.label} onChange={(e) => setC({ ...c, label: e.target.value })} />
          <Button size="sm" disabled={!(Number(c.amount) > 0) || c.label.trim().length < 2 || !c.date} loading={add.isPending} onClick={() => add.mutate({ kind: 'cost', date: c.date, label: c.label, amount: Number(c.amount) }, { onSuccess: () => setC({ ...c, label: '', amount: '' }) })}>Add cost</Button>
          <ul className="space-y-1 text-xs">{last(p.costs ?? []).map((e) => <li key={e._id} className="flex justify-between gap-2"><span className="min-w-0 break-words">{fmtDay(e.date)} · {e.label} · {formatAmount(e.amount, p.currency)}</span>{x('cost', e._id, `cost ${e.label}`)}</li>)}</ul>
        </div>
      </Card>
      <Card title="Client feedback">
        <div className="space-y-2">
          <Input aria-label="Day of the feedback" type="date" value={fb.date} onChange={(e) => setFb({ ...fb, date: e.target.value })} />
          <Textarea aria-label="What the client said" rows={2} placeholder="In the client’s words" value={fb.text} onChange={(e) => setFb({ ...fb, text: e.target.value })} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="accent-brand" checked={fb.mayQuote} onChange={(e) => setFb({ ...fb, mayQuote: e.target.checked })} /> They allowed me to quote this</label>
          <Button size="sm" disabled={fb.text.trim().length < 3 || !fb.date} loading={add.isPending} onClick={() => add.mutate({ kind: 'feedback', ...fb }, { onSuccess: () => setFb({ ...fb, text: '', mayQuote: false }) })}>Add feedback</Button>
          <ul className="space-y-2 text-xs">{last(p.feedback ?? []).map((e) => <li key={e._id} className="flex justify-between gap-2"><span className="min-w-0 break-words">“{e.text}” <span className="text-muted">{fmtDay(e.date)} · {e.mayQuote ? 'may be quoted' : 'private'}</span></span>{x('feedback', e._id, `feedback of ${fmtDay(e.date)}`)}</li>)}</ul>
        </div>
      </Card>
    </>
  );
}

export function ClientProject({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useApi<any>(['client-work', id], `/freelance/projects/${id}`);
  const save = useSave(id);
  const [asking, setAsking] = useState(false);
  const remove = useAction(() => api(`/freelance/projects/${id}`, { method: 'DELETE' }), { success: 'Project deleted', invalidate: [['freelance'], ['client-work', 'overview']], onSuccess: onBack });
  const back = <Button size="sm" variant="ghost" onClick={onBack}><ArrowLeft className="size-4" /> All projects</Button>;
  if (q.isError) return <div className="space-y-3">{back}<ErrorBox error={q.error} retry={() => q.refetch()} /></div>;
  if (!q.data) return <Loading rows={6} />;
  const p = q.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {back}
        <h2 className="min-w-0 break-words text-lg font-semibold">{p.title}</h2>
        <Select aria-label="Project status" className="w-36" value={p.status} onChange={(e) => save.mutate({ status: e.target.value })}>{Object.entries(CLIENT_PROJECT_STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <span className="text-sm text-muted">{p.contact ? <Link className={LINK} href={`/contacts/${p.contactId}`}>{p.contact.name}</Link> : p.clientName}{p.deadline && <> · finish {fmtDay(p.deadline)}</>}{p.lead && <> · from the lead “{p.lead.title}”</>}</span>
      </div>
      {p.risks.length > 0 && <Notice tone="amber"><h3 className="mb-1 font-medium">Needs attention</h3><ul className="space-y-1.5">{p.risks.map((r: any) => <li key={r.label}>{r.label}<span className="block text-xs text-muted">{r.advice}</span></li>)}</ul></Notice>}
      <Money p={p} />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Scope p={p} />
          <Details key={JSON.stringify([p.title, p.clientName, p.pricing, p.currency, p.price, p.hourlyRate, p.startDate, p.deadline, p.contract, p.notes])} p={p} />
        </div>
        <div className="order-first min-w-0 space-y-4 xl:order-none">
          <Milestones p={p} />
          <Card title="Invoices"><ProjectInvoices project={p} /></Card>
          <Log p={p} />
          <Estimate p={p} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 text-sm">{asking ? <>Delete the project with its hours, costs and draft invoices? <Button size="sm" variant="primary" loading={remove.isPending} onClick={() => remove.mutate(undefined)}>Yes, delete it</Button><Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Back</Button></> : <Button size="sm" variant="ghost" onClick={() => setAsking(true)}><Trash2 className="size-3.5" /> Delete project</Button>}</div>
    </div>
  );
}

export function ClientProjects({ data, onOpen, onNew }: { data: any; onOpen: (id: string) => void; onNew: () => void }) {
  return (
    <div className="space-y-4">
      {data.totals.length > 0 && (
        <Card title="Totals by currency">
          <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-sm">
            <thead><tr className="text-left text-xs text-muted">{['Currency', 'Invoiced', 'Received', 'Open', 'Overdue', 'Costs', 'Earned'].map((h, i) => <th key={h} className={`py-1 font-medium ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody>{data.totals.map((t: any) => <tr key={t.currency} className="border-t border-line"><td className="py-1.5">{t.currency} <span className="text-xs text-muted">{t.projects} {t.projects === 1 ? 'project' : 'projects'}</span></td>{[t.invoiced, t.received, t.outstanding, t.overdue, t.costs, t.earned].map((n: number, i: number) => <td key={i} className="py-1.5 text-right tabular-nums">{formatAmount(n, t.currency).slice(4)}</td>)}</tr>)}</tbody>
          </table></div>
          <p className="mt-2 text-xs text-muted">Only what you recorded. Currencies are never added together. Earned is what you received, less tax and costs.</p>
        </Card>
      )}
      <div className="flex justify-end"><Button variant="primary" onClick={onNew}><Plus className="size-4" /> New project</Button></div>
      <ul className="grid gap-3 lg:grid-cols-2">
        {data.projects.map((p: any) => (
          <li key={p._id}>
            <button onClick={() => onOpen(p._id)} className="h-full w-full rounded-xl border border-line bg-panel p-4 text-left hover:border-brand/50">
              <span className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words font-medium">{p.title}</span><Badge tone={p.status === 'active' ? 'brand' : p.status === 'completed' ? 'green' : 'default'}>{CLIENT_PROJECT_STATUSES[p.status as keyof typeof CLIENT_PROJECT_STATUSES]}</Badge></span>
              <span className="mt-1 block text-xs text-muted">{[p.clientName ?? 'No client named', p.deadline && `finish ${fmtDay(p.deadline)}`, p.progress.of > 0 && `${p.progress.done} of ${p.progress.of} milestones`].filter(Boolean).join(' · ')}</span>
              <span className="mt-2 block text-sm">{formatAmount(p.money.received, p.currency)} received{p.money.outstanding > 0 && <> · {formatAmount(p.money.outstanding, p.currency)} open</>}{p.money.hours > 0 && <> · {p.money.hours} h</>}</span>
              {p.risks.length > 0 && <span className="mt-1 block text-xs text-amber-300">{p.risks[0].label}{p.risks.length > 1 && ` and ${p.risks.length - 1} more`}</span>}
            </button>
          </li>
        ))}
      </ul>
      {data.clients.length > 0 && <Card title="Clients"><ul className="space-y-1 text-sm">{data.clients.map((c: any) => <li key={c.name} className="flex flex-wrap justify-between gap-x-3"><span>{c.contactId ? <Link className={LINK} href={`/contacts/${c.contactId}`}>{c.name}</Link> : c.name}</span><span className="text-xs text-muted">{c.projects} {c.projects === 1 ? 'project' : 'projects'}, {c.open} open</span></li>)}</ul></Card>}
      <p className="text-xs text-muted">{data.note}</p>
    </div>
  );
}
