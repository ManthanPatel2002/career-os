'use client';

import { CalendarClock, Copy, ExternalLink, Plus, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LABEL: Record<string, string> = {
  discovered: 'Discovered',
  interested: 'Interested',
  proposal_preparing: 'Proposal preparing',
  proposal_ready: 'Proposal ready',
  proposal_sent: 'Proposal sent',
  discussion: 'Discussion',
  negotiation: 'Negotiation',
  won: 'Won',
  lost: 'Lost',
  archived: 'Archived',
};
const COLUMNS: Array<{ title: string; statuses: string[] }> = [
  { title: 'New', statuses: ['discovered', 'interested'] },
  { title: 'Proposal', statuses: ['proposal_preparing', 'proposal_ready', 'proposal_sent'] },
  { title: 'Talking', statuses: ['discussion', 'negotiation'] },
  { title: 'Closed', statuses: ['won', 'lost', 'archived'] },
];
const TONE: Record<string, 'default' | 'brand' | 'green' | 'amber' | 'red'> = { proposal_ready: 'brand', proposal_sent: 'brand', discussion: 'amber', negotiation: 'amber', won: 'green', lost: 'red' };

function UpworkCard() {
  const u = useApi<any>(['freelance', 'upwork'], '/freelance/upwork');
  if (!u.data) return null;
  const tone = u.data.state === 'connected' ? 'brand' : 'amber';
  return (
    <Notice tone={tone}>
      <span className="font-medium">Upwork (official MCP):</span> {u.data.message}{' '}
      <Link href="/mcp" className="underline">Open MCP Manager</Link>
      {u.data.tools?.length > 0 && <span className="mt-1 block text-xs">Tools: {u.data.tools.map((t: any) => `${t.name} (${t.tier}${t.enabled ? ', on' : ', off'})`).join(' · ')}</span>}
    </Notice>
  );
}

function AddModal({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ title: '', client: '', platform: '', url: '', budget: '', duration: '', deadline: '', notes: '' });
  const add = useAction(() => api('/freelance', { body: Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== '')) }), { invalidate: [['freelance']], success: 'Added', onSuccess: onClose });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title="Add a freelance project">
      <div className="space-y-3">
        <Field label="Title"><Input value={f.title} onChange={set('title')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client"><Input value={f.client} onChange={set('client')} /></Field>
          <Field label="Platform" hint="e.g. Upwork, email, referral"><Input value={f.platform} onChange={set('platform')} /></Field>
          <Field label="Budget" hint="As the client wrote it"><Input value={f.budget} onChange={set('budget')} /></Field>
          <Field label="Duration"><Input value={f.duration} onChange={set('duration')} /></Field>
          <Field label="Deadline"><Input type="date" value={f.deadline} onChange={set('deadline')} /></Field>
          <Field label="Link (https)"><Input value={f.url} onChange={set('url')} /></Field>
        </div>
        <Field label="Notes"><Textarea rows={3} value={f.notes} onChange={set('notes')} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!f.title.trim()} loading={add.isPending} onClick={() => add.mutate(undefined)}>Add</Button>
        </div>
      </div>
    </Modal>
  );
}

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const d = useApi<any>(['freelance', id], `/freelance/${id}`);
  const inv = [['freelance']];
  const [proposal, setProposal] = useState('');
  const [issues, setIssues] = useState<any[] | null>(null);
  const [variants, setVariants] = useState<any>(null);
  const [confirm, setConfirm] = useState(false);
  const x = d.data;
  useEffect(() => {
    if (x) setProposal(x.proposal ?? '');
  }, [x?._id, x?.proposal]);
  useEffect(() => {
    if (!x || !proposal.trim() || proposal === x.proposal) return;
    const t = setTimeout(() => api<any>(`/freelance/${id}/check`, { body: { body: proposal } }).then((r) => setIssues(r.issues)).catch(() => {}), 500);
    return () => clearTimeout(t);
  }, [proposal, id, x]);
  const update = useAction((b: any) => api(`/freelance/${id}`, { method: 'PATCH', body: b }), { invalidate: inv, success: 'Saved' });
  const gen = useAction(() => api<any>(`/freelance/${id}/proposal`, { body: { useAi: true } }), { invalidate: inv, onSuccess: setVariants });
  const sent = useAction(() => api(`/freelance/${id}/mark-sent`, { body: { confirmSentByUser: true } }), { invalidate: inv, success: 'Recorded as submitted by you', onSuccess: () => setConfirm(false) });
  const del = useAction(() => api(`/freelance/${id}`, { method: 'DELETE' }), { invalidate: inv, success: 'Removed', onSuccess: onClose });
  const locked = x && ['proposal_sent', 'discussion', 'negotiation', 'won'].includes(x.status);
  return (
    <Modal open onClose={onClose} title={x?.title ?? 'Project'} wide>
      {d.isLoading || !x ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={TONE[x.status] ?? 'default'}>{LABEL[x.status]}</Badge>
            {x.client && <span>{x.client}</span>}
            {x.platform && <Badge>{x.platform}</Badge>}
            {x.budget && <Badge>Budget: {x.budget}</Badge>}
            {x.duration && <Badge>{x.duration}</Badge>}
            {x.deadline && <Badge tone="amber"><CalendarClock className="mr-1 inline size-3" />Due {fmtDate(x.deadline)}</Badge>}
            {x.url && <a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-brand-2 underline">Open project <ExternalLink className="size-3" /></a>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">Move to:</span>
            {x.next.map((s: string) => (
              <Button key={s} size="sm" onClick={() => update.mutate({ status: s, ...(s === 'proposal_ready' ? { proposal } : {}) })}>{LABEL[s]}</Button>
            ))}
            {x.status === 'proposal_ready' && !confirm && <Button size="sm" variant="primary" onClick={() => setConfirm(true)}>I submitted this proposal</Button>}
          </div>
          {confirm && (
            <Notice tone="amber">
              <span className="flex flex-wrap items-center gap-2">
                Only confirm after you actually submitted it on {x.platform ?? 'the platform'}. CareerOS does not submit proposals for you.
                <Button size="sm" variant="primary" loading={sent.isPending} onClick={() => sent.mutate(undefined)}>Yes, I submitted it</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
              </span>
            </Notice>
          )}

          <Card title="Proposal" actions={!locked && <Button size="sm" loading={gen.isPending} onClick={() => gen.mutate(undefined)}><Sparkles className="size-3.5" /> Write 3 versions</Button>}>
            {variants && (
              <div className="mb-3 space-y-2">
                {variants.aiNote && <p className="text-xs text-muted">{variants.aiNote}</p>}
                <div className="grid gap-2 md:grid-cols-3">
                  {variants.variants.map((v: any) => (
                    <button key={v.variant} onClick={() => { setProposal(v.body); setIssues(v.issues); }} className="rounded-lg border border-line p-2 text-left text-xs hover:border-brand/50">
                      <span className="font-medium capitalize text-text">{v.variant}</span>
                      <span className="mt-1 block text-muted">{v.why}</span>
                      <span className="mt-1 line-clamp-4 block whitespace-pre-line">{v.body}</span>
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted">Pick a version to edit it below. No price is written for you: add your own rate if you want to.</p>
              </div>
            )}
            <Textarea rows={10} value={proposal} onChange={(e) => setProposal(e.target.value)} disabled={!!locked} aria-label="Proposal text" />
            <div className="mt-1 flex items-center justify-between text-xs text-muted">
              <span>{proposal.length} / 5000</span>
              {locked && <span>Sent proposals are locked.</span>}
            </div>
            {issues && (
              <ul className="mt-2 space-y-1 text-xs">
                {issues.length === 0 ? <li className="text-green-300">No problems found.</li> : issues.map((i, k) => <li key={k} className={i.level === 'error' ? 'text-red-300' : 'text-amber-300'}>{i.level === 'error' ? 'Must fix: ' : 'Check: '}{i.message}</li>)}
              </ul>
            )}
            {!locked && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="primary" disabled={proposal === (x.proposal ?? '')} loading={update.isPending} onClick={() => update.mutate({ proposal })}>Save proposal</Button>
                <Button size="sm" disabled={!proposal.trim()} onClick={() => navigator.clipboard.writeText(proposal).then(() => toast.success('Copied'))}><Copy className="size-3.5" /> Copy</Button>
                {x.url && <Button size="sm" disabled={!proposal.trim()} onClick={() => { navigator.clipboard.writeText(proposal).then(() => toast.success('Copied')); window.open(x.url, '_blank', 'noopener,noreferrer'); }}><ExternalLink className="size-3.5" /> Copy &amp; open</Button>}
              </div>
            )}
          </Card>

          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Your rate (optional)" hint="Only what you decide; never filled in for you">
              <Input defaultValue={x.rate ?? ''} onBlur={(e) => e.target.value !== (x.rate ?? '') && update.mutate({ rate: e.target.value || null })} />
            </Field>
            <Field label="Notes">
              <Textarea rows={2} defaultValue={x.notes ?? ''} onBlur={(e) => e.target.value !== (x.notes ?? '') && update.mutate({ notes: e.target.value || null })} />
            </Field>
          </div>
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase text-muted">History</h3>
            <ol className="space-y-1 text-xs text-muted">
              {(x.history ?? []).map((h: any, i: number) => <li key={i}>{fmtDateTime(h.at)} · {LABEL[h.status] ?? h.status}{h.note ? ` · ${h.note}` : ''}</li>)}
            </ol>
          </div>
          <div className="flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => del.mutate(undefined)}>Remove from pipeline</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function FreelancePage() {
  const list = useApi<any>(['freelance'], '/freelance');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const items: any[] = list.data?.items ?? [];
  return (
    <>
      <PageHeader
        title="Freelance Pipeline"
        subtitle="Track freelance and contract work from discovery to won or lost. Proposals are written from your verified profile with no invented numbers or prices; you submit them on the platform and confirm here."
        actions={<Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" /> Add project</Button>}
      />
      <div className="mb-4"><UpworkCard /></div>
      {list.error ? (
        <ErrorBox error={list.error} retry={list.refetch} />
      ) : list.isLoading ? (
        <Loading />
      ) : !items.length ? (
        <Empty title="No projects yet" body={<>Use “Add to freelance pipeline” on a card in <Link href="/jobs/freelance" className="underline">Freelance Projects</Link> or <Link href="/jobs/contract" className="underline">Contract Jobs</Link>, or add one by hand.</>} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-4">
          {COLUMNS.map((c) => {
            const col = items.filter((x) => c.statuses.includes(x.status));
            return (
              <section key={c.title} aria-label={c.title} className="rounded-xl border border-line bg-panel p-3">
                <h2 className="mb-2 flex items-center justify-between text-sm font-semibold">
                  {c.title}
                  <span className="text-xs text-muted">{col.length}</span>
                </h2>
                <ul className="space-y-2">
                  {col.map((x) => (
                    <li key={x._id}>
                      <button onClick={() => setOpen(x._id)} className="w-full rounded-lg border border-line bg-panel-2 p-3 text-left hover:border-brand/50">
                        <span className="block text-sm font-medium">{x.title}</span>
                        <span className="mt-1 block text-xs text-muted">{[x.client, x.platform, x.budget].filter(Boolean).join(' · ') || '—'}</span>
                        <span className="mt-2 flex flex-wrap gap-1">
                          <Badge tone={TONE[x.status] ?? 'default'}>{LABEL[x.status]}</Badge>
                          {x.deadline && <Badge tone={x.overdue ? 'red' : 'default'}>{x.overdue ? 'Deadline passed' : `Due ${fmtDate(x.deadline)}`}</Badge>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {adding && <AddModal onClose={() => setAdding(false)} />}
      {open && <Detail id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
