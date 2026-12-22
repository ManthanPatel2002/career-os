'use client';

import { DndContext, type DragEndEvent, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ConfirmAppliedModal, type SubmissionEvidence } from '@/components/status-modal';
import { Badge, Button, Card, Empty, Field, Input, Loading, MatchRing, Modal, PageHeader, Pager, Select, Tabs } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, dayInput, fmtDate, localDay } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const COLUMNS = APPLICATION_STATUSES.filter((s) => s !== 'archived');

function CardItem({ a }: { a: any }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: a._id, data: a });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined} className={`cursor-grab rounded-lg border border-line bg-panel-2 p-2.5 text-sm active:cursor-grabbing ${isDragging ? 'z-10 opacity-80 shadow-xl' : ''}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Link href={`/applications/${a._id}`} className="line-clamp-2 font-medium hover:text-brand-2" onPointerDown={(e) => e.stopPropagation()}>{a.title}</Link>
          <div className="truncate text-xs text-muted">{a.company}</div>
        </div>
        {a.matchScore != null && <MatchRing score={a.matchScore} size={30} />}
      </div>
      {a.followUpAt && <div className={`mt-1 text-[11px] ${new Date(a.followUpAt) < new Date() ? 'text-accent' : 'text-muted'}`}>Follow up {fmtDate(a.followUpAt)}</div>}
    </div>
  );
}

function Column({ status, items }: { status: string; items: any[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div ref={setNodeRef} className={`flex w-64 shrink-0 flex-col rounded-xl border bg-panel p-2 ${isOver ? 'border-brand/60' : 'border-line'}`}>
      <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold">
        <span>{APPLICATION_STATUS_LABELS[status as 'applied']}</span>
        <Badge>{items.length}</Badge>
      </div>
      <div className="flex min-h-24 flex-col gap-2">{items.map((a) => <CardItem key={a._id} a={a} />)}</div>
    </div>
  );
}

function Board() {
  const board = useApi<Record<string, any[]>>(['app-board'], '/applications/board');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [pending, setPending] = useState<{ id: string; title: string } | null>(null);
  const move = useAction(({ id, status, confirm, evidence }: { id: string; status: string; confirm?: boolean; evidence?: SubmissionEvidence }) => api(`/applications/${id}/status`, { body: { status, confirmSubmittedByUser: confirm, ...evidence } }), { invalidate: [['app-board'], ['apps'], ['dashboard']] });
  const onDragEnd = (e: DragEndEvent) => {
    const to = e.over?.id as string | undefined;
    const a = e.active.data.current as any;
    if (!to || !a || a.status === to) return;
    if (to === 'applied') setPending({ id: a._id, title: a.title });
    else move.mutate({ id: a._id, status: to });
  };
  if (board.isLoading) return <Loading rows={4} />;
  const total = Object.values(board.data ?? {}).reduce((s, l) => s + l.length, 0);
  if (!total) return <Empty title="No applications tracked" body="Open a job and press “Track application”, or add one manually." />;
  return (
    <>
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="flex gap-3 overflow-x-auto pb-3">{COLUMNS.map((s) => <Column key={s} status={s} items={board.data?.[s] ?? []} />)}</div>
      </DndContext>
      <ConfirmAppliedModal open={!!pending} title={pending?.title ?? ''} onClose={() => setPending(null)} onConfirm={(evidence) => { move.mutate({ id: pending!.id, status: 'applied', confirm: true, evidence }); setPending(null); }} />
    </>
  );
}

function Table() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const params = { page, limit: 25, status, q };
  const list = useApi<any>(['apps', params], `/applications${qs(params)}`);
  return (
    <Card>
      <div className="mb-3 flex gap-2">
        <Input placeholder="Search…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-48" aria-label="Status">
          <option value="">All statuses</option>
          {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{APPLICATION_STATUS_LABELS[s]}</option>)}
        </Select>
      </div>
      {list.isLoading ? <Loading /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line"><th className="py-2">Role</th><th>Company</th><th>Status</th><th>Applied</th><th>Follow-up</th><th>Source</th></tr>
            </thead>
            <tbody>
              {list.data?.items.map((a: any) => (
                <tr key={a._id} className="border-b border-line/50 hover:bg-panel-2">
                  <td className="py-2"><Link href={`/applications/${a._id}`} className="hover:text-brand-2">{a.title}</Link></td>
                  <td>{a.company}</td>
                  <td><Badge>{APPLICATION_STATUS_LABELS[a.status as 'applied']}</Badge></td>
                  <td>{fmtDate(a.appliedAt)}</td>
                  <td className={a.followUpAt && new Date(a.followUpAt) < new Date() ? 'text-accent' : ''}>{fmtDate(a.followUpAt)}</td>
                  <td className="text-muted">{a.source ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.data?.items.length && <p className="py-6 text-center text-sm text-muted">No applications match.</p>}
          {list.data && <Pager page={page} total={list.data.total} limit={25} onPage={setPage} />}
        </div>
      )}
    </Card>
  );
}

function Calendar() {
  const [month, setMonth] = useState(() => localDay().slice(0, 7));
  const move = (n: number) => setMonth(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + n, 1)).toISOString().slice(0, 7));
  const first = new Date(`${month}-01T00:00:00Z`);
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  // A day more on each side: the month starts at another moment in every time zone. Each event is then put on its own day.
  const range = { from: new Date(+first - 86400_000).toISOString(), to: new Date(+first + (last + 1) * 86400_000).toISOString() };
  const ev = useApi<any[]>(['calendar', month], `/applications/calendar${qs(range)}`);
  const lead = (first.getUTCDay() + 6) % 7;
  const days = Array.from({ length: Math.ceil((lead + last) / 7) * 7 }, (_, i) => { const d = i - lead + 1; return d >= 1 && d <= last ? d : null; });
  const on = (d: number) => ev.data?.filter((e) => dayInput(e.date) === `${month}-${String(d).padStart(2, '0')}`);
  const color: Record<string, string> = { applied: 'bg-brand/30', follow_up: 'bg-warn/30', interview: 'bg-ok/30', recruiter: 'bg-brand-2/20', deadline: 'bg-accent/30' };
  const name: Record<string, string> = { applied: 'Applied', follow_up: 'Follow-up', interview: 'Interview', recruiter: 'Contact', deadline: 'Deadline' };
  return (
    <Card title={first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })} actions={<><Button size="sm" variant="ghost" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="size-4" /></Button><Button size="sm" variant="ghost" aria-label="Next month" onClick={() => move(1)}><ChevronRight className="size-4" /></Button></>}>
      <div className="grid grid-cols-7 gap-1 text-xs">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="px-1 text-muted">{d}</div>)}
        {days.map((d, i) => (
          <div key={i} className={`min-h-20 rounded-md border border-line/60 p-1 ${d ? 'bg-panel-2' : 'opacity-30'}`}>
            {d && <div className="text-muted">{d}</div>}
            {d && on(d)?.map((e, k) => <Link key={k} href={e.link} className={`mt-0.5 block truncate rounded px-1 ${color[e.type] ?? 'bg-panel'}`} title={e.title}>{e.title}</Link>)}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted">{Object.entries(color).map(([k, c]) => <span key={k} className="flex items-center gap-1"><span className={`size-2.5 rounded ${c}`} />{name[k]}</span>)}</div>
    </Card>
  );
}

function AddModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState({ title: '', company: '', url: '', source: '', status: 'shortlisted' });
  const save = useAction((force: boolean) => api(`/applications${force ? '?force=true' : ''}`, { body: { ...f, url: f.url || null, source: f.source || null } }), { success: 'Application added', invalidate: [['app-board'], ['apps']], onSuccess: () => { onClose(); setF({ title: '', company: '', url: '', source: '', status: 'shortlisted' }); } });
  return (
    <Modal open={open} onClose={onClose} title="Track an application">
      <div className="space-y-3">
        <Field label="Role"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Company"><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
        <Field label="Job URL"><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
        <Field label="Source"><Input value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="LinkedIn, Naukri, referral…" /></Field>
        <Field label="Status">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            {APPLICATION_STATUSES.filter((s) => s !== 'applied').map((s) => <option key={s} value={s}>{APPLICATION_STATUS_LABELS[s]}</option>)}
          </Select>
        </Field>
        <div className="flex justify-end"><Button variant="primary" disabled={!f.title || !f.company} loading={save.isPending} onClick={() => save.mutate(false, { onError: (e: any) => e.status === 409 && confirm(`${e.message}\nAdd anyway?`) && save.mutate(true) })}>Add</Button></div>
      </div>
    </Modal>
  );
}

export default function Applications() {
  const [tab, setTab] = useState<'board' | 'table' | 'calendar'>('board');
  const [add, setAdd] = useState(false);
  return (
    <>
      <PageHeader title="Applications" subtitle="Drag cards between stages. Moving to Applied asks you to confirm you submitted it yourself." actions={<><Tabs value={tab} onChange={setTab} items={[{ value: 'board', label: 'Kanban' }, { value: 'table', label: 'Table' }, { value: 'calendar', label: 'Calendar' }]} /><Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" /> Add</Button></>} />
      {tab === 'board' ? <Board /> : tab === 'table' ? <Table /> : <Calendar />}
      <AddModal open={add} onClose={() => setAdd(false)} />
    </>
  );
}
