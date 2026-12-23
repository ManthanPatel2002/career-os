'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Plus, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApproveAndRun } from '@/components/approval';
import { ScopeFields, numOr, scopeBody, scopeForm } from '@/components/scope-fields';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, Select, Textarea, cn, table, type Tone } from '@/components/ui';
import { api, download } from '@/lib/api';
import { CURRENCIES, fmtDate, fmtDateTime, formatAmount } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const inv = [['freelance'], ['approvals']];
export const isSent = (x: any) => !!x.sentAt || ['proposal_sent', 'won', 'in_progress', 'completed'].includes(x.status);
const hasPlan = (p: any) => !!(p.scope.summary || p.scope.inScope.length || p.scope.deliverables.length || p.milestones.length || p.total != null);

function badge(x: any): [string, Tone] {
  const v = x.version ? ` · v${x.sentVersion ?? x.version}` : '';
  if (x.request) return [`${x.request.status === 'scheduled' ? 'Scheduled' : 'Waits for your approval'}${v}`, 'amber'];
  if (x.sentAt) return [`Sent${v}`, 'green'];
  if (x.status === 'proposal_ready') return [`Ready${v}`, 'brand'];
  return x.proposal || hasPlan(x.plan) ? [`Draft${v}`, 'amber'] : ['Not started', 'default'];
}

/** What changed between two versions. A sign stands before each line, so colour is not the only hint. */
function Compare({ lead, onClose }: { lead: any; onClose: () => void }) {
  const all: number[] = lead.versions.map((v: any) => v.v);
  const [from, setFrom] = useState(all[1]!);
  const [to, setTo] = useState(all[0]!);
  const q = useApi<any>(['freelance', lead._id, 'compare', from, to], `/freelance/${lead._id}/proposal/compare?from=${from}&to=${to}`);
  const pick = (label: string, value: number, set: (n: number) => void) => <Field label={label}><Select value={value} onChange={(e) => set(Number(e.target.value))}>{lead.versions.map((v: any) => <option key={v.v} value={v.v}>v{v.v} · {fmtDateTime(v.at)}</option>)}</Select></Field>;
  return (
    <Modal open onClose={onClose} title="Compare versions" wide>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">{pick('From', from, setFrom)}{pick('To', to, setTo)}</div>
        {q.isLoading ? <Loading rows={2} /> : q.isError ? <ErrorBox error={q.error} /> : !q.data.changes.length ? <p className="text-sm text-muted">These two versions are the same.</p> : q.data.changes.map((c: any) => (
          <section key={c.part}>
            <h3 className="mb-1.5 text-[13px] font-semibold">{c.part}</h3>
            <ul className="overflow-hidden rounded-lg border border-line text-[13px]">
              {c.lines.map((l: any, i: number) => <li key={i} className={cn('flex gap-2 break-words px-3 py-1.5', l.kind === 'added' ? 'bg-brand-soft' : l.kind === 'removed' ? 'bg-accent-soft' : 'text-muted')}><span className="w-3 shrink-0 font-bold" aria-label={l.kind === 'added' ? 'Added' : l.kind === 'removed' ? 'Removed' : 'Same'}>{l.kind === 'added' ? '+' : l.kind === 'removed' ? '−' : ''}</span><span className="min-w-0">{l.text}</span></li>)}
            </ul>
          </section>
        ))}
        <div className="flex justify-end"><Button onClick={() => download(`/freelance/${lead._id}/proposal/export?format=pdf&v=${from}`, 'proposal.pdf').catch((e) => toast.error(e.message))}><Download className="size-4" /> v{from} as PDF</Button></div>
      </div>
    </Modal>
  );
}

/** The way out: by email after an approval, or by hand on the platform. */
function Send({ lead: x, onClose, onApproval }: { lead: any; onClose: () => void; onApproval: (id: string) => void }) {
  const [subject, setSubject] = useState(`Proposal: ${x.title}`);
  const [attach, setAttach] = useState(true);
  const send = useAction(() => api<any>(`/freelance/${x._id}/proposal/send`, { body: { subject, attach, baseVersion: x.version } }), { invalidate: inv, onSuccess: (r) => onApproval(r.approvalId) });
  const sent = useAction(() => api(`/freelance/${x._id}/mark-sent`, { body: { confirmSentByUser: true } }), { invalidate: inv, success: 'Recorded as submitted by you', onSuccess: onClose });
  const own = useAction(async () => {
    if (x.status !== 'proposal_ready') await api(`/freelance/${x._id}`, { method: 'PATCH', body: { status: 'proposal_ready' } });
    await navigator.clipboard.writeText(x.proposal);
    if (x.url) window.open(x.url, '_blank', 'noopener,noreferrer');
  }, { invalidate: inv, success: x.url ? 'Copied. Paste it on the page that opened.' : 'Copied. Paste and send it yourself.' });
  const mail = x.contact?.email;
  return (
    <Modal open onClose={onClose} title="Send this proposal" wide>
      <div className="space-y-5">
        <section className="space-y-3">
          <h3 className="text-sm font-bold">By email, with your approval</h3>
          {!mail ? (
            <p className="text-sm text-soft">{x.contact ? <>No email address is known for <Link href={`/contacts/${x.contact._id}`} className="text-brand-2 underline">{x.contact.name}</Link>. Add it there if they gave it to you.</> : 'Choose the client’s contact on this lead first. The address comes from there; CareerOS never guesses one.'}</p>
          ) : (
            <>
              <p className="text-sm text-soft">To <span className="font-semibold text-text">{x.contact.name}, {mail}</span>. You see the whole email once more before anything goes out.</p>
              <Field label="Subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
              {x.version > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> Attach the proposal as PDF (v{x.version})</label>}
              <Button variant="primary" disabled={subject.trim().length < 3} loading={send.isPending} onClick={() => send.mutate(undefined)}>Continue to my approval</Button>
            </>
          )}
        </section>
        <section className="space-y-3 border-t border-line pt-4">
          <h3 className="text-sm font-bold">On {x.platform ?? 'the platform'}, yourself</h3>
          <p className="text-sm text-soft">CareerOS copies the text{x.url ? ' and opens the page' : ''}. You paste and send it, then confirm here.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => own.mutate(undefined)} loading={own.isPending}>{x.url ? <ExternalLink className="size-4" /> : <Copy className="size-4" />} {x.url ? 'Copy & open' : 'Copy the text'}</Button>
            {x.status === 'proposal_ready' && <Button loading={sent.isPending} onClick={() => sent.mutate(undefined)}>I submitted this proposal</Button>}
          </div>
        </section>
      </div>
    </Modal>
  );
}

interface Row { title: string; week: string; sharePct: string }
const toRow = (m: any): Row => ({ title: m.title ?? '', week: m.week != null ? String(m.week) : '', sharePct: m.sharePct != null ? String(m.sharePct) : '' });

/** Text, scope, milestones and price of the next version. Nothing is stored before "Save". */
export function ProposalEditor({ lead: x, onDone, onDirty }: { lead: any; onDone: () => void; onDirty: (dirty: boolean) => void }) {
  const [text, setText] = useState<string>(x.proposal ?? '');
  const [scope, setScope] = useState(scopeForm(x.plan.scope));
  const [rows, setRows] = useState<Row[]>(x.plan.milestones.map(toRow));
  const [currency, setCurrency] = useState<string>(x.plan.currency ?? '');
  const [total, setTotal] = useState(x.plan.total != null ? String(x.plan.total) : '');
  const [issues, setIssues] = useState<any[] | null>(null);
  const [variants, setVariants] = useState<any>(null);
  const [hint, setHint] = useState<string | null>(null);
  // The version this edit started from; the lead may be read again meanwhile.
  const [base] = useState<number>(x.version);
  const plan = { scope: scopeBody(scope), milestones: rows.filter((r) => r.title.trim().length > 1).map((r) => ({ title: r.title.trim(), week: numOr(r.week), sharePct: numOr(r.sharePct) })), currency: currency || null, total: numOr(total) };
  const now = JSON.stringify([text, plan]);
  const [before] = useState(now);
  const dirty = now !== before;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => {
    if (!text.trim() || text === x.proposal) return;
    const t = setTimeout(() => api<any>(`/freelance/${x._id}/check`, { body: { body: text } }).then((r) => setIssues(r.issues)).catch(() => {}), 500);
    return () => clearTimeout(t);
  }, [text, x._id, x.proposal]);
  const qc = useQueryClient();
  const [clash, setClash] = useState(false);
  const save = useAction((over: number) => api(`/freelance/${x._id}`, { method: 'PATCH', body: { proposal: text, plan, baseVersion: over } }).catch(async (e) => {
    if (e.body?.code === 'PROPOSAL_CHANGED') { await qc.invalidateQueries({ queryKey: ['freelance'] }); setClash(true); }
    throw e;
  }), { invalidate: inv, success: 'Saved as a new version', onSuccess: onDone });
  const gen = useAction(() => api<any>(`/freelance/${x._id}/proposal`, { body: { useAi: true } }), { invalidate: inv, onSuccess: setVariants });
  const suggest = useAction((useAi: boolean) => api<any>(`/freelance/${x._id}/plan/suggest`, { body: { useAi } }), {
    onSuccess: (r) => {
      setScope({ ...scopeForm(r.scope), acceptance: r.scope.acceptance ?? scope.acceptance, revisions: r.scope.revisions != null ? String(r.scope.revisions) : scope.revisions });
      if (!rows.length && r.milestones.length) setRows(r.milestones.map(toRow));
      setHint(`${r.notice ?? (r.generatedBy === 'rules' ? 'These are the client’s own lines, sorted.' : 'Every line under “Included” and “What you hand over” quotes the brief.')} Check them. Nothing is stored yet.`);
    },
  });
  const row = (i: number, v: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...v } : r)));
  const share = Math.round(plan.milestones.reduce((n, m) => n + (m.sharePct ?? 0), 0) * 100) / 100;
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">Message to the client</h3><Button size="sm" loading={gen.isPending} onClick={() => gen.mutate(undefined)}><Sparkles className="size-3.5" /> Write a proposal</Button></div>
        {variants && (
          <div className="space-y-2">
            {variants.aiNote && <p className="text-xs text-muted">{variants.aiNote}</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {variants.variants.map((v: any) => (
                <button key={v.variant} type="button" onClick={() => { setText(v.body); setIssues(v.issues); }} className="rounded-lg border border-line p-2.5 text-left text-xs transition hover:border-brand/50">
                  <span className="font-semibold capitalize">{v.variant}</span>
                  <span className="mt-1 block text-muted">{v.why}</span>
                  <span className="mt-1 line-clamp-4 block whitespace-pre-line">{v.body}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-muted">Pick a version to edit it below. No price is written for you: add your own if you want to.</p>
          </div>
        )}
        <Textarea rows={9} value={text} maxLength={5000} onChange={(e) => setText(e.target.value)} aria-label="Proposal text" />
        <p className="text-xs text-muted">{text.length} / 5000</p>
        {issues && <ul className="space-y-1 text-xs">{issues.length === 0 ? <li className="text-ok">No problems found.</li> : issues.map((i, k) => <li key={k} className={i.level === 'error' ? 'text-accent' : 'text-warn'}>{i.level === 'error' ? 'Must fix: ' : 'Check: '}{i.message}</li>)}</ul>}
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">Scope</h3>
          <div className="flex flex-wrap gap-2"><Button size="sm" loading={suggest.isPending && !suggest.variables} onClick={() => suggest.mutate(false)}>Start from the brief</Button><Button size="sm" loading={suggest.isPending && !!suggest.variables} onClick={() => suggest.mutate(true)}><Sparkles className="size-3.5" /> Sort it with AI</Button></div>
        </div>
        {hint && <Notice>{hint}</Notice>}
        <ScopeFields f={scope} onChange={setScope} />
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="text-sm font-bold">Milestones and price</h3>
        {rows.length > 0 && (
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Input aria-label={`Milestone ${i + 1}`} placeholder="What is ready" className="min-w-40 flex-1" value={r.title} onChange={(e) => row(i, { title: e.target.value })} />
                <span className="flex items-center gap-1.5 text-[13px] text-soft">Week <Input aria-label={`Week of milestone ${i + 1}`} type="number" min="1" max="260" className="w-18" value={r.week} onChange={(e) => row(i, { week: e.target.value })} /></span>
                <span className="flex items-center gap-1.5 text-[13px] text-soft"><Input aria-label={`Payment share of milestone ${i + 1}`} type="number" min="0" max="100" step="any" className="w-20" value={r.sharePct} onChange={(e) => row(i, { sharePct: e.target.value })} /> %</span>
                <button type="button" aria-label={`Remove milestone ${i + 1}`} className="grid size-8 place-items-center rounded-btn hover:bg-panel-2" onClick={() => setRows(rows.filter((_, k) => k !== i))}><X className="size-4 text-muted" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-3"><Button size="sm" onClick={() => setRows([...rows, { title: '', week: '', sharePct: '' }])}><Plus className="size-3.5" /> Add milestone</Button>{rows.length > 0 && <span className={cn('text-xs', share && share !== 100 ? 'text-warn' : 'text-muted')}>Payments add up to {share}%</span>}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Your price" hint="without tax; never filled in for you"><Input type="number" min="0" step="any" value={total} onChange={(e) => setTotal(e.target.value)} /></Field>
          <Field label="Currency"><Select value={currency} onChange={(e) => setCurrency(e.target.value)}><option value="">Choose</option>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        </div>
        {total !== '' && !currency && <p className="text-xs text-warn">Choose a currency, so that the price can be shown.</p>}
      </section>
      {clash && x.version > base && (
        <Notice tone="amber">
          <p>This proposal was saved somewhere else as v{x.version} while you were writing. What you wrote here is not saved yet. Every version is kept, so nothing gets lost either way.</p>
          <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" loading={save.isPending} onClick={() => save.mutate(x.version)}>Save mine as the newest version</Button><Button size="sm" variant="ghost" onClick={() => confirm('Drop what you wrote here?') && onDone()}>Show v{x.version} instead</Button></div>
        </Notice>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={() => (!dirty || confirm('Leave without saving this version?')) && onDone()}>Cancel</Button>
        <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(base)}>Save proposal</Button>
      </div>
    </div>
  );
}

/** The price as saved. Without a currency the number still shows, with what is missing. */
export function Estimate({ total, currency }: { total: number | null; currency: string | null }) {
  if (total == null) return <span className="font-normal text-muted">not set</span>;
  return currency ? <>{formatAmount(total, currency)}</> : <>{total.toLocaleString('en')} <span className="font-normal text-warn">no currency chosen</span></>;
}

/** One proposal as the client would read it, with what is still open and the way to send it. */
export function ProposalCard({ lead: x, editing, onEdit, onDirty }: { lead: any; editing: boolean; onEdit: (on: boolean) => void; onDirty: (dirty: boolean) => void }) {
  const [compare, setCompare] = useState(false);
  const [send, setSend] = useState(false);
  const [approval, setApproval] = useState<string | null>(null);
  const [state, tone] = badge(x);
  const sent = isSent(x);
  const { scope, milestones, currency, total } = x.plan;
  const started = !!x.proposal || hasPlan(x.plan);
  const project = new Map<string, any>((x.project?.milestones ?? []).map((m: any) => [m.title, m]));
  const save = (format: 'pdf' | 'docx') => download(`/freelance/${x._id}/proposal/export?format=${format}`, `proposal.${format}`).catch((e) => toast.error(e.message));
  return (
    <Card className="min-w-0">
      <div className="space-y-4">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="min-w-0 break-words text-lg font-bold">Proposal: {x.title}</h2><Badge tone={tone}>{state}</Badge></div>
          <p className="mt-1.5 break-words text-[13px] text-soft">{[x.client || x.contact ? `For ${[...new Set([x.client ?? x.contact.name, x.contact?.company].filter(Boolean))].join(', ')}` : 'No client named yet', x.platform && `from ${x.platform}`, x.budget && `budget “${x.budget}”`, x.deadline && `wanted by ${fmtDate(x.deadline)}`].filter(Boolean).join(' · ')}</p>
        </div>
        {editing ? <ProposalEditor lead={x} onDone={() => onEdit(false)} onDirty={onDirty} /> : (
          <>
            {x.request && <Notice tone="amber">{x.request.status === 'scheduled' ? 'Approved and scheduled' : 'Waits for your approval'}: email to {x.request.to}. {x.request.status === 'scheduled' ? <Link href="/approvals" className="font-semibold underline">Open approvals</Link> : <button type="button" className="font-semibold text-brand-2 underline" onClick={() => setApproval(x.request.approvalId)}>Review and decide</button>}</Notice>}
            {!started && <p className="text-sm text-soft">Nothing written yet. Start from the client’s brief, or write it yourself. CareerOS never fills in a price.</p>}
            {(scope.summary || scope.inScope.length > 0) && (
              <section className="space-y-1.5 text-sm leading-relaxed">
                <h3 className="text-xs font-semibold text-soft">Scope</h3>
                {scope.summary && <p className="break-words">{scope.summary}</p>}
                {scope.inScope.length > 0 && <ul className="list-disc space-y-0.5 pl-5">{scope.inScope.map((s: string) => <li key={s} className="break-words">{s}</li>)}</ul>}
                {scope.outOfScope.length > 0 && <p className="break-words"><span className="font-semibold">Not included:</span> {scope.outOfScope.join(', ')}.</p>}
              </section>
            )}
            {(milestones.length > 0 || total != null) && (
              <div className={table.wrap}>
                <table className={table.table}>
                  <thead><tr>{['Milestone', 'Due', 'Payment', 'Status'].map((h) => <th key={h} className={cn(table.th, h === 'Status' && 'max-sm:hidden')}>{h}</th>)}</tr></thead>
                  <tbody>
                    {milestones.map((m: any, i: number) => {
                      const p = project.get(m.title);
                      return (
                        <tr key={i} className={table.row}>
                          <td className={cn(table.td, 'break-words')}>{m.title}</td>
                          <td className={cn(table.td, 'whitespace-nowrap')}>{m.week ? `Week ${m.week}` : '—'}</td>
                          <td className={table.td}>{m.sharePct != null ? `${m.sharePct}%` : '—'}{x.figures.amounts[i] != null && <span className="block text-xs text-muted">{formatAmount(x.figures.amounts[i], currency)}</span>}</td>
                          <td className={cn(table.td, 'max-sm:hidden')}><Badge tone={p?.doneAt ? 'green' : 'default'}>{p?.doneAt ? 'Done' : 'Planned'}</Badge></td>
                        </tr>
                      );
                    })}
                    <tr className={table.row}><th scope="row" className={cn(table.td, 'bg-head text-left text-xs font-semibold text-soft')}>Total estimate</th><td className={cn(table.td, 'font-bold')} colSpan={1}><Estimate total={total} currency={currency} /></td><td className={table.td}>{x.figures.share ? `${x.figures.share}%` : '—'}</td><td className={cn(table.td, 'max-sm:hidden')} /></tr>
                  </tbody>
                </table>
              </div>
            )}
            {x.proposal && <details open={!hasPlan(x.plan)}><summary className="cursor-pointer text-[13px] font-semibold text-brand-2">Message to the client</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{x.proposal}</p></details>}
            {!sent && x.risks.length > 0 && (started || x.brief) && (
              <section className="rounded-card bg-panel-2 p-4 text-[13px]">
                <h3 className="mb-1.5 text-xs font-semibold text-soft">Risks spotted</h3>
                <ul className="list-disc space-y-1 pl-5">{x.risks.slice(0, 8).map((r: any) => <li key={r.key} className="break-words">{r.quote && <>“{r.quote}” · </>}{r.label}. <span className="text-soft">{r.advice}</span></li>)}</ul>
              </section>
            )}
            <p className="text-xs text-muted">Draft help only. Not legal or tax advice; check contract terms yourself.</p>
            <div className="flex flex-wrap items-center gap-2.5">
              {started && <><Button onClick={() => save('pdf')}>Export PDF</Button><Button onClick={() => save('docx')}>Word</Button></>}
              {x.versions.length > 1 && <Button onClick={() => setCompare(true)}>Compare with v{x.versions[1].v}</Button>}
              {x.proposal && <Button variant="ghost" onClick={() => navigator.clipboard.writeText(x.proposal).then(() => toast.success('Copied'))}><Copy className="size-4" /> Copy</Button>}
              {!sent && <Button variant={started ? 'secondary' : 'primary'} onClick={() => onEdit(true)}>{started ? 'Edit' : 'Write the proposal'}</Button>}
              {!sent && started && !x.request && <Button variant="primary" className="ml-auto" disabled={!x.proposal?.trim() || !['proposal_preparing', 'proposal_ready'].includes(x.status)} title={x.proposal?.trim() ? undefined : 'Write the message to the client first'} onClick={() => setSend(true)}>Send for my approval</Button>}
            </div>
            {sent && x.sentAt && <p className="text-xs text-muted">Sent {fmtDateTime(x.sentAt)}. A sent proposal is locked.</p>}
          </>
        )}
      </div>
      {compare && <Compare lead={x} onClose={() => setCompare(false)} />}
      {send && <Send lead={x} onClose={() => setSend(false)} onApproval={(id) => { setSend(false); setApproval(id); }} />}
      {approval && <ApproveAndRun id={approval} onClose={() => setApproval(null)} onDone={() => setApproval(null)} />}
    </Card>
  );
}
