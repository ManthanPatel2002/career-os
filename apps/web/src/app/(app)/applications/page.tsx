'use client';

import { DndContext, type DragEndEvent, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ConfirmAppliedModal, type SubmissionEvidence } from '@/components/status-modal';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, MatchPill, Modal, PageHeader, Pager, Segmented, Select, cn, table } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, APPLY_METHOD_LABELS, ago, dayInput, fmtDate, fmtTime, localDay, shortWhen } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { short } from '@/lib/lanes';

const COLUMNS = APPLICATION_STATUSES.filter((s) => s !== 'archived');
const DOT: Record<string, string> = { discovered: 'bg-line-strong', researching: 'bg-line-strong', shortlisted: 'bg-muted', preparing: 'bg-soft', ready_for_review: 'bg-freelance', applied: 'bg-remote', assessment: 'bg-violet', interview: 'bg-brand', offer: 'bg-ok', rejected: 'bg-accent', withdrawn: 'bg-line-strong' };
const CHANNEL: Record<string, string> = { ...APPLY_METHOD_LABELS, portal: 'Portal' };
const BEFORE = ['discovered', 'shortlisted', 'preparing', 'ready_for_review'];

/** How it went out and who confirmed it, or how far the preparation is. */
function how(a: any): string | null {
  const c = a.confirmation;
  const where = CHANNEL[c?.method] ?? (a.source && !/manual/i.test(a.source) ? short(a.source, 14) : null);
  if (c?.confirmedAt || a.appliedAt) return c?.by === 'gmail_api' ? 'Email · confirmed' : `${where ? `${where} · y` : 'Y'}ou confirmed`;
  if (a.applyChannel) return CHANNEL[a.applyChannel];
  return a.status === 'shortlisted' || a.status === 'discovered' ? 'Not started' : null;
}

/** The one thing to know next. */
function next(a: any): { text: string; tone?: 'red' | 'green' } | null {
  if (a.interview) return { text: `${a.interview.name} ${shortWhen(a.interview.at).replace(/^(To|Ye)/, (x: string) => x.toLowerCase())}${dayInput(a.interview.at) === localDay() ? ' today' : ` ${fmtTime(a.interview.at)}`}`, tone: 'green' };
  if (a.followUpAt && !['rejected', 'withdrawn'].includes(a.status)) {
    const d = dayInput(a.followUpAt);
    if (d === localDay()) return { text: `Follow up today${a.appliedAt ? ` · sent ${ago(a.appliedAt)}` : ''}`, tone: 'red' };
    return d < localDay() ? { text: `Follow-up due since ${fmtDate(a.followUpAt)}`, tone: 'red' } : { text: `Follow up ${fmtDate(a.followUpAt)}` };
  }
  if (a.checklist) return { text: `Checklist ${a.checklist.done} / ${a.checklist.total}${a.checklist.done < a.checklist.total ? ' · review' : ''}`, tone: a.status === 'ready_for_review' && a.checklist.done < a.checklist.total ? 'red' : undefined };
  if (a.appliedAt) return { text: `Sent ${ago(a.appliedAt)}` };
  return BEFORE.includes(a.status) ? { text: `Added ${ago(a.createdAt)}` } : null;
}

function CardItem({ a }: { a: any }) {
  const { listeners, setNodeRef, transform, isDragging } = useDraggable({ id: a._id, data: a });
  const chip = how(a);
  const n = next(a);
  const place = a.location ? String(a.location).split(/[,(]/)[0].trim() : null;
  return (
    <div ref={setNodeRef} {...listeners} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined} className={cn('relative cursor-grab rounded-xl border border-line bg-panel px-3 py-2.5 active:cursor-grabbing', isDragging && 'z-10 opacity-85 shadow-xl')}>
      <Link href={`/applications/${a._id}`} draggable={false} className="block break-words text-sm font-semibold leading-snug hover:text-brand-2">{short(a.title, 90)}</Link>
      <div className="mt-0.5 truncate text-[13px] text-soft">{a.company}</div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {chip && <Badge className="max-w-full"><span className="truncate">{chip}</span></Badge>}
        {place && <Badge>{short(place, 20)}</Badge>}
        {BEFORE.includes(a.status) && a.matchScore != null && <MatchPill score={a.matchScore} />}
      </div>
      {n && <div className={cn('mt-2.5 border-t border-line-soft pt-2 text-xs', n.tone === 'red' ? 'font-medium text-accent' : n.tone === 'green' ? 'font-medium text-ok' : 'text-soft')}>{n.text}</div>}
    </div>
  );
}

function Column({ status, items }: { status: string; items: any[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const label = APPLICATION_STATUS_LABELS[status as 'applied'];
  return (
    <section ref={setNodeRef} aria-label={`${label}, ${items.length}`} className={cn('flex w-56 shrink-0 flex-col self-start rounded-card p-2.5', isOver ? 'bg-brand-soft ring-2 ring-brand/40' : 'bg-line-soft')}>
      <h2 className="mb-2.5 flex items-center gap-2 px-1.5 pt-0.5 text-sm font-bold"><span className={cn('size-2 shrink-0 rounded-full', DOT[status])} aria-hidden />{label}<span className="ml-auto text-[13px] font-medium text-soft">{items.length}</span></h2>
      <div className="flex min-h-10 flex-col gap-2.5">{items.map((a) => <CardItem key={a._id} a={a} />)}</div>
    </section>
  );
}

function Board() {
  const board = useApi<Record<string, any[]>>(['app-board'], '/applications/board');
  // On a touch screen a card moves after a short press, so the board can still be scrolled.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }));
  const [pending, setPending] = useState<{ id: string; title: string } | null>(null);
  const move = useAction(({ id, status, confirm, evidence }: { id: string; status: string; confirm?: boolean; evidence?: SubmissionEvidence }) => api(`/applications/${id}/status`, { body: { status, confirmSubmittedByUser: confirm, ...evidence } }), { invalidate: [['app-board'], ['apps'], ['dashboard'], ['inbox']] });
  const onDragEnd = (e: DragEndEvent) => {
    const to = e.over?.id as string | undefined;
    const a = e.active.data.current as any;
    if (!to || !a || a.status === to) return;
    if (to === 'applied') setPending({ id: a._id, title: a.title });
    else move.mutate({ id: a._id, status: to });
  };
  if (board.isLoading) return <Loading rows={4} />;
  if (board.error) return <ErrorBox error={board.error} retry={() => board.refetch()} />;
  const total = Object.values(board.data ?? {}).reduce((s, l) => s + l.length, 0);
  if (!total) return <Empty title="No applications tracked" body="Open a job and press “Track application”, or add one manually." />;
  return (
    <>
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="-mx-4 flex gap-3.5 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">{COLUMNS.filter((s) => !['discovered', 'researching'].includes(s) || board.data?.[s]?.length).map((s) => <Column key={s} status={s} items={board.data?.[s] ?? []} />)}</div>
      </DndContext>
      <ConfirmAppliedModal key={pending?.id} open={!!pending} title={pending?.title ?? ''} onClose={() => setPending(null)} onConfirm={(evidence) => { move.mutate({ id: pending!.id, status: 'applied', confirm: true, evidence }); setPending(null); }} />
    </>
  );
}

function List() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const params = { page, limit: 25, status, q };
  const list = useApi<any>(['apps', params], `/applications${qs(params)}`, { keep: true });
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2.5">
        <Input className="w-72 max-w-full" placeholder="Search role or company" aria-label="Search applications" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-48" aria-label="Status">
          <option value="">All statuses</option>
          {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{APPLICATION_STATUS_LABELS[s]}</option>)}
        </Select>
      </div>
      {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !list.data?.items.length ? <Empty title={q || status ? 'No application fits this' : 'No applications tracked'} /> : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <thead><tr>{['Role', 'Company', 'Status', 'How', 'Applied', 'Follow-up'].map((h) => <th key={h} className={table.th}>{h}</th>)}</tr></thead>
              <tbody>
                {list.data.items.map((a: any) => (
                  <tr key={a._id} className={cn(table.row, 'hover:bg-panel-2')}>
                    <td className={table.td}><Link href={`/applications/${a._id}`} className="font-semibold hover:text-brand-2">{a.title}</Link></td>
                    <td className={table.td}>{a.company}</td>
                    <td className={table.td}><Badge>{APPLICATION_STATUS_LABELS[a.status as 'applied']}</Badge></td>
                    <td className={cn(table.td, 'text-soft')}>{how(a) ?? '—'}</td>
                    <td className={cn(table.td, 'whitespace-nowrap')}>{fmtDate(a.appliedAt)}</td>
                    <td className={cn(table.td, 'whitespace-nowrap', a.followUpAt && dayInput(a.followUpAt) <= localDay() && 'font-medium text-accent')}>{fmtDate(a.followUpAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={list.data.total} limit={25} onPage={setPage} />
        </>
      )}
    </>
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
  const [tab, setTab] = useState<'board' | 'list' | 'calendar'>('board');
  const [add, setAdd] = useState(false);
  return (
    <>
      <PageHeader title="Applications" subtitle="Every application keeps the exact resume, answers and messages it used. A card only moves to Applied once submission is confirmed." />
      <div className="mb-5 flex flex-wrap gap-2.5">
        <Segmented label="View" value={tab} onChange={setTab} items={[{ value: 'board', label: 'Board' }, { value: 'list', label: 'List' }, { value: 'calendar', label: 'Calendar' }]} />
        <Button onClick={() => setAdd(true)}><Plus className="size-4" /> Add manually</Button>
      </div>
      {tab === 'board' ? <Board /> : tab === 'list' ? <List /> : <Calendar />}
      <AddModal open={add} onClose={() => setAdd(false)} />
    </>
  );
}
