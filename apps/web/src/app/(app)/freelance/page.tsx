'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useRef, useState } from 'react';
import { AllInvoices } from '@/components/client-invoices';
import { ClientProject, ClientProjects, NewProject } from '@/components/client-project';
import { LeadDetail } from '@/components/freelance-lead';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, LinkButton, Loading, Modal, Notice, PageHeader, Progress, Select, Textarea, cn, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { FREELANCE_STATUS_LABELS, INVOICE_STATE_LABELS, fmtDate, fmtDay, fmtDateTime, plural, type InvoiceState } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LABEL: Record<string, string> = FREELANCE_STATUS_LABELS;
const CLOSED = ['lost', 'archived'];
const PROPOSAL: Record<string, string> = { proposal_preparing: 'Draft', proposal_ready: 'Ready', proposal_sent: 'Sent' };
const INVOICE_TONE: Record<string, Tone> = { paid: 'green', overdue: 'red', sent: 'amber', part_paid: 'amber' };

function UpworkCard() {
  const u = useApi<any>(['freelance', 'upwork'], '/freelance/upwork');
  if (!u.data) return null;
  return (
    <Notice tone={u.data.state === 'connected' ? 'brand' : 'amber'}>
      <span className="font-semibold">Upwork (official MCP):</span> {u.data.message}{' '}
      <Link href="/mcp" className="underline">Open MCP Manager</Link>
      {u.data.tools?.length > 0 && <span className="mt-1 block text-xs">Tools: {u.data.tools.map((t: any) => `${t.name} (${t.tier}${t.enabled ? ', on' : ', off'})`).join(' · ')}</span>}
    </Notice>
  );
}

/** A new lead, or (`proposal`) a proposal for a lead you have or for a new client. */
function AddModal({ proposal, leads, onClose, onOpen }: { proposal: boolean; leads: any[]; onClose: () => void; onOpen: (id: string) => void }) {
  const [f, setF] = useState({ title: '', client: '', platform: '', url: '', budget: '', duration: '', deadline: '', brief: '', notes: '' });
  const [lead, setLead] = useState('');
  const add = useAction(() => api<any>('/freelance', { body: Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== '')) }), { invalidate: [['freelance']], success: 'Added', onSuccess: (r) => onOpen(r._id) });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={proposal ? 'New proposal' : 'Add a lead'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (lead) onOpen(lead); else add.mutate(undefined); }}>
        {proposal && leads.length > 0 && <Field label="For"><Select value={lead} onChange={(e) => setLead(e.target.value)}><option value="">A new client</option>{leads.map((l) => <option key={l._id} value={l._id}>{l.title}{l.client ? `, ${l.client}` : ''}</option>)}</Select></Field>}
        {!lead && (
          <>
            <Field label="Title"><Input value={f.title} onChange={set('title')} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Client"><Input value={f.client} onChange={set('client')} /></Field>
              <Field label="Platform" hint="e.g. Upwork, email, referral"><Input value={f.platform} onChange={set('platform')} /></Field>
              <Field label="Budget" hint="as the client wrote it"><Input value={f.budget} onChange={set('budget')} /></Field>
              <Field label="Duration"><Input value={f.duration} onChange={set('duration')} /></Field>
              <Field label="Deadline"><Input type="date" value={f.deadline} onChange={set('deadline')} /></Field>
              <Field label="Link (https)"><Input value={f.url} onChange={set('url')} /></Field>
            </div>
            <Field label="Brief" hint="what the client wrote, optional"><Textarea rows={4} value={f.brief} onChange={set('brief')} /></Field>
            <Field label="Notes"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!lead && !f.title.trim()} loading={add.isPending}>{proposal ? 'Continue' : 'Add'}</Button>
        </div>
      </form>
    </Modal>
  );
}

interface BoardCard { key: string; title: string; line: string; statuses: string[]; late?: string; lead?: string; project?: string }
const hoursOf = (hours: number, high?: number | null, done = 0, of = 0) => [high ? `${hours} / ${high} hrs` : hours ? `${hours} hrs` : null, of ? `${done} of ${of} milestones` : null].filter(Boolean).join(' · ') || 'Nothing logged yet';

function leadCard(x: any): BoardCard {
  const line = x.nextStep?.text
    ? `${x.nextStep.text}${x.nextStep.at ? ` · ${fmtDateTime(x.nextStep.at)}` : ''}`
    : x.project ? hoursOf(x.project.hours, x.project.highHours, x.project.done, x.project.of)
    : PROPOSAL[x.status] ? (x.status === 'proposal_sent' ? `Sent ${fmtDate(x.sentAt)}` : `${PROPOSAL[x.status]}${x.version ? ` v${x.version}` : ''}`)
    : [x.client, x.platform, x.budget].filter(Boolean).join(' · ') || 'No client named';
  return { key: x._id, lead: x._id, title: x.title, line, statuses: [x.status], late: x.overdue ? 'Deadline passed' : x.nextStep?.at && new Date(x.nextStep.at) < new Date() ? 'Next step is late' : undefined };
}

function Board({ stages, cards, open, onOpen }: { stages: any[]; cards: BoardCard[]; open: string | null; onOpen: (c: BoardCard) => void }) {
  return (
    <div className="overflow-x-auto pb-1">
      <div className="grid min-w-[62rem] grid-cols-7 gap-2.5">
        {stages.map((s) => {
          const mine = cards.filter((c) => c.statuses.some((x) => s.statuses.includes(x)));
          return (
            <section key={s.key} aria-label={s.label} className="flex min-w-0 flex-col rounded-card bg-line-soft p-2.5">
              <h2 className="mb-2 flex items-center justify-between gap-2 text-[13px] font-semibold"><span>{s.label}</span><span className="text-xs text-soft">{mine.length}</span></h2>
              <ul className="max-h-80 space-y-2 overflow-y-auto">
                {mine.map((c) => (
                  <li key={c.key}>
                    <button type="button" aria-current={open === c.lead && !!c.lead ? true : undefined} onClick={() => onOpen(c)} className={cn('w-full rounded-btn border bg-panel px-2.5 py-2.5 text-left transition hover:border-brand/50', open === c.lead && c.lead ? 'border-brand' : 'border-line')}>
                      <span className="block break-words text-[13px] font-semibold leading-snug">{c.title}</span>
                      <span className="mt-1 block break-words text-xs text-soft">{c.line}</span>
                      {c.late && <span className="mt-1 block text-xs font-semibold text-accent">{c.late}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** Work under way and the latest invoices, beside the proposal. */
function Side({ work, onProject, onAll, onNew }: { work: any; onProject: (id: string) => void; onAll: (tab: 'projects' | 'invoices') => void; onNew: () => void }) {
  const active: any[] = work.projects.filter((p: any) => p.status === 'active');
  const link = 'text-[13px] font-semibold text-brand-2 hover:underline';
  return (
    <div className="min-w-0 space-y-4">
      <Card title={active.length > 1 ? 'Active projects' : 'Active project'}>
        {active.length ? (
          <ul className="space-y-4">
            {active.slice(0, 3).map((p) => {
              const high = p.estimate.highHours;
              const pct = high ? Math.round((p.money.hours / high) * 100) : p.progress.of ? Math.round((p.progress.done / p.progress.of) * 100) : null;
              return (
                <li key={p._id}>
                  <button type="button" onClick={() => onProject(p._id)} className="break-words text-left text-sm font-semibold hover:text-brand-2">{[p.title, p.clientName].filter(Boolean).join(' · ')}</button>
                  {pct !== null && <div className="mt-2"><Progress pct={Math.min(100, pct)} label={high ? `Hours used on ${p.title}` : `Milestones done on ${p.title}`} bare /></div>}
                  <p className={cn('mt-1.5 text-xs', pct !== null && pct > 100 ? 'font-semibold text-accent' : 'text-soft')}>{[high ? `${p.money.hours} of ${high} hours logged` : p.progress.of ? `${p.progress.done} of ${p.progress.of} milestones done` : `${p.money.hours} hours logged`, p.nextMilestone && `${p.nextMilestone.title} due ${fmtDay(p.nextMilestone.dueDate)}`].filter(Boolean).join(' · ')}</p>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-muted">No project is running. Mark a lead as won and start it from there, or add work you already have.</p>}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">{work.projects.length > 0 && <button type="button" className={link} onClick={() => onAll('projects')}>{work.projects.length === 1 ? 'Project and totals' : `All ${work.projects.length} projects`}</button>}<button type="button" className={link} onClick={onNew}>New project</button></div>
      </Card>
      <Card title="Invoices">
        {work.invoices.length ? (
          <>
            <ul className="divide-y divide-line-soft">
              {work.invoices.slice(0, 5).map((i: any) => (
                <li key={i._id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <button type="button" className="min-w-0 break-words text-left hover:text-brand-2" onClick={() => onProject(i.projectId)}>{i.number}{i.projectTitle ? ` · ${i.projectTitle}` : ''}</button>
                  <Badge tone={INVOICE_TONE[i.totals.state] ?? 'default'}>{i.totals.state === 'sent' && i.dueDate ? `Due ${fmtDay(i.dueDate)}` : INVOICE_STATE_LABELS[i.totals.state as InvoiceState]}</Badge>
                </li>
              ))}
            </ul>
            <button type="button" className={cn(link, 'mt-2')} onClick={() => onAll('invoices')}>{work.invoices.length > 5 ? `All ${work.invoices.length} invoices` : 'Open invoices'}</button>
          </>
        ) : <p className="text-sm text-muted">None yet. Create one inside a client project.</p>}
        <p className="mt-3 text-xs text-muted">Profit per project is shown once you log costs and hours.</p>
      </Card>
    </div>
  );
}

function Freelance() {
  const params = useSearchParams();
  const router = useRouter();
  const project = params.get('project');
  const tab = project ? 'projects' : params.get('tab');
  const go = (q: string) => router.replace(`/freelance${q}`, { scroll: false });
  const list = useApi<any>(['freelance'], '/freelance');
  const work = useApi<any>(['client-work', 'overview'], '/freelance/business');
  const [adding, setAdding] = useState<'lead' | 'proposal' | null>(null);
  const [starting, setStarting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const dirty = useRef(false);
  const onDirty = useCallback((d: boolean) => { dirty.current = d; }, []);
  const detail = useRef<HTMLDivElement>(null);
  const openProject = (id: string) => go(`?project=${id}`);
  const back = { href: '/freelance', label: 'Freelance CRM' };
  if (tab === 'projects' || tab === 'invoices') {
    return (
      <>
        <PageHeader back={back} title={tab === 'invoices' ? 'Invoices' : project ? 'Client project' : 'Client projects'} subtitle="Hours, costs, invoices and payments as you recorded them. You send everything yourself." />
        {project ? <ClientProject key={project} id={project} onBack={() => go('?tab=projects')} />
          : work.isError ? <ErrorBox error={work.error} retry={work.refetch} />
          : !work.data ? <Loading />
          : tab === 'invoices' ? <AllInvoices data={work.data} onProject={openProject} />
          : work.data.projects.length ? <ClientProjects data={work.data} onOpen={openProject} onNew={() => setStarting(true)} />
          : <Empty title="No client projects yet" body="Mark a lead as won and start the project from it, or add work you already have." action={<Button variant="primary" onClick={() => setStarting(true)}><Plus className="size-4" /> New project</Button>} />}
        {starting && <NewProject onClose={() => setStarting(false)} onCreated={(id) => { setStarting(false); openProject(id); }} />}
      </>
    );
  }
  const items: any[] = list.data?.items ?? [];
  const live = items.filter((x) => !CLOSED.includes(x.status));
  const closed = items.filter((x) => CLOSED.includes(x.status));
  // Work that never was a lead stands on the board too.
  const own: BoardCard[] = (work.data?.projects ?? []).filter((p: any) => !p.leadId && ['active', 'on_hold', 'completed'].includes(p.status)).map((p: any) => ({ key: p._id, project: p._id, title: p.title, line: hoursOf(p.money.hours, p.estimate.highHours, p.progress.done, p.progress.of), statuses: [p.status === 'completed' ? 'completed' : 'in_progress'] }));
  const wanted = params.get('lead');
  const newest = [...live].sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
  const chosen: string | null = wanted ?? (newest.find((x) => PROPOSAL[x.status] && !x.sentAt) ?? newest[0])?._id ?? null;
  const leave = () => !dirty.current || confirm('Leave without saving this version of the proposal?');
  const openLead = (id: string, edit = false) => {
    if (!leave()) return;
    setEditing(edit ? id : null);
    go(`?lead=${id}`);
    setTimeout(() => detail.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50);
  };
  return (
    <>
      <PageHeader
        title="Freelance CRM"
        subtitle="Leads, proposals, projects and payments for your independent work."
        actions={
          <>
            <LinkButton href="/jobs/freelance">Find leads</LinkButton>
            <Button onClick={() => setAdding('lead')}><Plus className="size-4" /> Add lead</Button>
            <Button variant="primary" onClick={() => setAdding('proposal')}><Plus className="size-4" /> New proposal</Button>
          </>
        }
      />
      {list.isError ? <ErrorBox error={list.error} retry={list.refetch} /> : list.isLoading ? <Loading /> : (
        <div className="space-y-5">
          {items.length || own.length
            ? <Board stages={list.data.stages} cards={[...live.map(leadCard), ...own]} open={chosen} onOpen={(c) => (c.lead ? openLead(c.lead) : leave() && openProject(c.project!))} />
            : <Empty title="No leads yet" body={<>Use “Add to freelance pipeline” on a card in <Link href="/jobs/freelance" className="underline">Freelance leads</Link> or <Link href="/jobs/contract" className="underline">Contract Jobs</Link>, or add one by hand.</>} />}
          {closed.length > 0 && <details className="text-sm"><summary className="cursor-pointer text-[13px] font-semibold text-brand-2">Closed ({closed.length})</summary><ul className="mt-2 flex flex-wrap gap-2">{closed.map((x) => <li key={x._id}><button type="button" onClick={() => openLead(x._id)} className="rounded-btn border border-line bg-panel px-3 py-2 text-left text-[13px] hover:border-brand/50"><span className="font-semibold">{x.title}</span> <span className="text-soft">· {LABEL[x.status]}</span></button></li>)}</ul></details>}
          <div ref={detail} className="grid scroll-mt-4 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
            {chosen ? <LeadDetail key={chosen} id={chosen} editing={editing === chosen} onEdit={(on) => { setEditing(on ? chosen : null); if (!wanted) go(`?lead=${chosen}`); }} onDirty={onDirty} onProject={openProject} onRemoved={() => go('')} /> : <Card title="Proposal"><p className="text-sm text-muted">Choose or add a lead to write a proposal: scope, milestones, price and message in one place, with every version kept.</p></Card>}
            {work.isError ? <ErrorBox error={work.error} retry={work.refetch} /> : !work.data ? <Loading rows={3} /> : <Side work={work.data} onProject={(id) => leave() && openProject(id)} onAll={(t) => leave() && go(`?tab=${t}`)} onNew={() => setStarting(true)} />}
          </div>
          <UpworkCard />
        </div>
      )}
      {adding && <AddModal proposal={adding === 'proposal'} leads={live.filter((x) => !x.sentAt)} onClose={() => setAdding(null)} onOpen={(id) => { const edit = adding === 'proposal'; setAdding(null); openLead(id, edit); }} />}
      {starting && <NewProject onClose={() => setStarting(false)} onCreated={(id) => { setStarting(false); openProject(id); }} />}
    </>
  );
}

export default function FreelancePage() {
  return <Suspense fallback={<Loading />}><Freelance /></Suspense>;
}
