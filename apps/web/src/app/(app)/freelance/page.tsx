'use client';

import { CalendarClock, Copy, ExternalLink, Plus, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AllInvoices } from '@/components/client-invoices';
import { BriefAnalysis, ClientProject, ClientProjects, NewProject } from '@/components/client-project';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Select, Tabs, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, FREELANCE_STATUS_LABELS } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LABEL: Record<string, string> = FREELANCE_STATUS_LABELS;
const COLUMNS: Array<{ title: string; statuses: string[] }> = [
  { title: 'New', statuses: ['discovered', 'interested', 'contacted'] },
  { title: 'Proposal', statuses: ['proposal_preparing', 'proposal_ready', 'proposal_sent'] },
  { title: 'Talking', statuses: ['discussion', 'negotiation'] },
  { title: 'Won', statuses: ['won', 'in_progress', 'completed'] },
  { title: 'Closed', statuses: ['lost', 'archived'] },
];
const TONE: Record<string, 'default' | 'brand' | 'green' | 'amber' | 'red'> = { proposal_ready: 'brand', proposal_sent: 'brand', discussion: 'amber', negotiation: 'amber', won: 'green', in_progress: 'brand', completed: 'green', lost: 'red' };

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
  const [f, setF] = useState({ title: '', client: '', platform: '', url: '', budget: '', duration: '', deadline: '', brief: '', notes: '' });
  const add = useAction(() => api('/freelance', { body: Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== '')) }), { invalidate: [['freelance']], success: 'Added', onSuccess: onClose });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title="Add a lead">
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
        <Field label="Brief" hint="what the client wrote, optional"><Textarea rows={4} value={f.brief} onChange={set('brief')} /></Field>
        <Field label="Notes"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!f.title.trim()} loading={add.isPending} onClick={() => add.mutate(undefined)}>Add</Button>
        </div>
      </div>
    </Modal>
  );
}

function Detail({ id, onClose, onProject }: { id: string; onClose: () => void; onProject: (id: string) => void }) {
  const [starting, setStarting] = useState(false);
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
  const locked = x && (!!x.sentAt || ['proposal_sent', 'won', 'in_progress', 'completed'].includes(x.status));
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
            {x.status === 'won' && <Button size="sm" variant="primary" onClick={() => setStarting(true)}>Start project</Button>}
            {x.project && <Button size="sm" variant="primary" onClick={() => onProject(x.project._id)}>Open project</Button>}
            {!x.next.length && x.status !== 'won' && !x.project && <span className="text-xs text-muted">—</span>}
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

          <Card title="Client’s brief">
            <div className="space-y-3">
              <Textarea rows={4} aria-label="Client’s brief" placeholder={x.job?.description ? 'Taken from the published post. Paste a longer brief if the client sent one.' : 'Paste what the client wrote'} defaultValue={x.brief ?? ''} onBlur={(e) => e.target.value !== (x.brief ?? '') && update.mutate({ brief: e.target.value || null })} />
              {x.analysis && <BriefAnalysis a={x.analysis} />}
            </div>
          </Card>

          <Card title="Proposal" actions={!locked && <Button size="sm" loading={gen.isPending} onClick={() => gen.mutate(undefined)}><Sparkles className="size-3.5" /> Write a proposal</Button>}>
            {variants && (
              <div className="mb-3 space-y-2">
                {variants.aiNote && <p className="text-xs text-muted">{variants.aiNote}</p>}
                <div className="grid gap-2 sm:grid-cols-2">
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
          {x.pastProposals?.length > 0 && <details className="text-xs text-muted"><summary className="cursor-pointer">Earlier proposals ({x.pastProposals.length})</summary>{x.pastProposals.map((p: any, i: number) => <div key={i} className="mt-2 rounded-lg border border-line p-2"><p>Sent {fmtDate(p.sentAt)}, ended as {LABEL[p.outcome]?.toLowerCase() ?? p.outcome}</p><p className="mt-1 whitespace-pre-line text-text">{p.text}</p></div>)}</details>}
          {!x.project && <div className="flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => del.mutate(undefined)}>Remove from pipeline</Button>
          </div>}
          {starting && <NewProject lead={x} onClose={() => setStarting(false)} onCreated={onProject} />}
        </div>
      )}
    </Modal>
  );
}

function Leads({ focus, onProject }: { focus: string | null; onProject: (id: string) => void }) {
  const list = useApi<any>(['freelance'], '/freelance');
  const [open, setOpen] = useState<string | null>(focus);
  const items: any[] = list.data?.items ?? [];
  if (list.error) return <ErrorBox error={list.error} retry={list.refetch} />;
  if (list.isLoading) return <Loading />;
  return (
    <>
      {!items.length ? (
        <Empty title="No leads yet" body={<>Use “Add to freelance pipeline” on a card in <Link href="/jobs/freelance" className="underline">Freelance Projects</Link> or <Link href="/jobs/contract" className="underline">Contract Jobs</Link>, or add one by hand.</>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {COLUMNS.map((c) => {
            const col = items.filter((x) => c.statuses.includes(x.status));
            return (
              <section key={c.title} aria-label={c.title} className="min-w-0 rounded-xl border border-line bg-panel p-3">
                <h2 className="mb-2 flex items-center justify-between text-sm font-semibold">
                  {c.title}
                  <span className="text-xs text-muted">{col.length}</span>
                </h2>
                <ul className="space-y-2">
                  {col.map((x) => (
                    <li key={x._id}>
                      <button onClick={() => setOpen(x._id)} className="w-full rounded-lg border border-line bg-panel-2 p-3 text-left hover:border-brand/50">
                        <span className="block break-words text-sm font-medium">{x.title}</span>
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
      {open && <Detail id={open} onClose={() => setOpen(null)} onProject={onProject} />}
    </>
  );
}

type Tab = 'leads' | 'projects' | 'invoices';

function Freelance() {
  const params = useSearchParams();
  const router = useRouter();
  const project = params.get('project');
  const tab = (project ? 'projects' : (params.get('tab') as Tab)) || 'leads';
  const go = (q: string) => router.replace(`/freelance${q}`, { scroll: false });
  const work = useApi<any>(['client-work', 'overview'], '/freelance/business');
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState(false);
  const openProject = (id: string) => go(`?project=${id}`);
  const count = (n?: number) => (n ? ` (${n})` : '');
  return (
    <>
      <PageHeader
        title="Freelance Work"
        subtitle="Leads, proposals, client projects and invoices. CareerOS writes drafts from your records and keeps the numbers; you send everything yourself."
        actions={tab === 'leads' && <Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" /> Add lead</Button>}
      />
      <div className="mb-4"><Tabs value={tab} onChange={(t) => go(t === 'leads' ? '' : `?tab=${t}`)} items={[{ value: 'leads', label: 'Leads' }, { value: 'projects', label: `Projects${count(work.data?.projects.length)}` }, { value: 'invoices', label: `Invoices${count(work.data?.invoices.length)}` }]} /></div>
      {tab === 'leads' ? (
        <div className="space-y-4"><UpworkCard /><Leads key={params.get('lead')} focus={params.get('lead')} onProject={openProject} /></div>
      ) : project ? (
        <ClientProject key={project} id={project} onBack={() => go('?tab=projects')} />
      ) : work.isError ? (
        <ErrorBox error={work.error} retry={work.refetch} />
      ) : !work.data ? (
        <Loading />
      ) : tab === 'invoices' ? (
        <AllInvoices data={work.data} onProject={openProject} />
      ) : work.data.projects.length ? (
        <ClientProjects data={work.data} onOpen={openProject} onNew={() => setStarting(true)} />
      ) : (
        <Empty title="No client projects yet" body="Mark a lead as won and start the project from it, or add work you already have." action={<Button variant="primary" onClick={() => setStarting(true)}><Plus className="size-4" /> New project</Button>} />
      )}
      {adding && <AddModal onClose={() => setAdding(false)} />}
      {starting && <NewProject onClose={() => setStarting(false)} onCreated={(id) => { setStarting(false); openProject(id); }} />}
    </>
  );
}

export default function FreelancePage() {
  return <Suspense fallback={<Loading />}><Freelance /></Suspense>;
}
