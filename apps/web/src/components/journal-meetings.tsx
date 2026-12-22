'use client';

import { FileUp, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { api, qs } from '@/lib/api';
import { fmtDay, localDay } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { JOURNAL_KEYS, JournalLinks, list } from './journal-entries';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, Textarea, Tick, cn } from './ui';

const LINK = 'text-brand-2 hover:underline';
interface Action { id?: string; text: string; owner?: string | null; dueAt?: string | null }
interface Form { _id?: string; title: string; date: string; participants: string; notes: string; decisions: string[]; actions: Action[]; followUpAt: string; goalId?: string | null; projectId?: string | null; sensitive: boolean }
const NEW: Form = { title: '', date: '', participants: '', notes: '', decisions: [], actions: [], followUpAt: '', sensitive: false };
const toForm = (m: any): Form => ({
  _id: m._id, title: m.title, date: m.date ?? '', participants: (m.participants ?? []).map((p: any) => p.name ?? p).join(', '), notes: m.notes ?? '', decisions: m.decisions ?? [],
  actions: (m.actions ?? []).map((a: any) => ({ id: a._id, text: a.text, owner: a.owner, dueAt: a.dueAt })), followUpAt: m.followUpAt ?? '', goalId: m.goalId, projectId: m.projectId, sensitive: !!m.sensitive,
});

function MeetingEditor({ meeting, imported, onClose }: { meeting: Form; imported?: boolean; onClose: () => void }) {
  const [f, setF] = useState<Form>(meeting);
  const set = (v: Partial<Form>) => setF((x) => ({ ...x, ...v }));
  const action = (i: number, v: Partial<Action>) => set({ actions: f.actions.map((a, k) => (k === i ? { ...a, ...v } : a)) });
  const save = useAction(
    () => api(f._id ? `/journal/meetings/${f._id}` : '/journal/meetings', { method: f._id ? 'PATCH' : 'POST', body: {
      title: f.title, date: f.date || localDay(), participants: list(f.participants), notes: f.notes || null, decisions: f.decisions.map((d) => d.trim()).filter((d) => d.length > 1),
      actions: f.actions.filter((a) => a.text.trim().length > 1).map((a) => ({ ...a, owner: a.owner?.trim() || null, dueAt: a.dueAt || null })), followUpAt: f.followUpAt || null, goalId: f.goalId || null, projectId: f.projectId || null, sensitive: f.sensitive,
    } }),
    { success: 'Meeting saved', invalidate: JOURNAL_KEYS, onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={f._id ? 'Edit meeting' : 'Meeting notes'} wide>
      <div className="space-y-4">
        {imported && <Notice>Sorted from your text. Check it, then save. Nothing is stored until you do.</Notice>}
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
          <Field label="Meeting"><Input autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Release planning" maxLength={200} /></Field>
          <Field label="Day"><Input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        </div>
        <Field label="Who was there" hint="comma separated"><Input value={f.participants} onChange={(e) => set({ participants: e.target.value })} /></Field>
        <Field label="Notes" hint="optional"><Textarea rows={5} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        <div role="group" aria-label="Decisions">
          <div className="mb-1 flex items-center justify-between text-sm font-medium">Decisions<Button size="sm" onClick={() => set({ decisions: [...f.decisions, ''] })}><Plus className="size-3.5" /> Add decision</Button></div>
          <ul className="space-y-2">{f.decisions.map((d, i) => <li key={i} className="flex items-center gap-2"><Input aria-label={`Decision ${i + 1}`} value={d} onChange={(e) => set({ decisions: f.decisions.map((x, k) => (k === i ? e.target.value : x)) })} /><button type="button" aria-label={`Remove decision ${i + 1}`} onClick={() => set({ decisions: f.decisions.filter((_, k) => k !== i) })}><X className="size-4 text-muted" /></button></li>)}</ul>
        </div>
        <div role="group" aria-label="Actions">
          <div className="mb-1 flex items-center justify-between text-sm font-medium">Actions<Button size="sm" onClick={() => set({ actions: [...f.actions, { text: '' }] })}><Plus className="size-3.5" /> Add action</Button></div>
          <p className="mb-2 text-xs text-muted">Leave the person empty for your own. You are reminded of those before they are due.</p>
          <ul className="space-y-2">
            {f.actions.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Input aria-label={`Action ${i + 1}`} className="w-52 min-w-0 flex-1" value={a.text} onChange={(e) => action(i, { text: e.target.value })} />
                <Input aria-label={`Person for action ${i + 1}`} className="w-28" placeholder="Me" value={a.owner ?? ''} onChange={(e) => action(i, { owner: e.target.value })} />
                <Input aria-label={`Due date of action ${i + 1}`} type="date" className="w-40" value={a.dueAt ?? ''} onChange={(e) => action(i, { dueAt: e.target.value })} />
                <button type="button" aria-label={`Remove action ${i + 1}`} onClick={() => set({ actions: f.actions.filter((_, k) => k !== i) })}><X className="size-4 text-muted" /></button>
              </li>
            ))}
          </ul>
        </div>
        <Field label="Follow up on" hint="optional, you get a reminder"><Input type="date" className="w-40" value={f.followUpAt} onChange={(e) => set({ followUpAt: e.target.value })} /></Field>
        <JournalLinks value={f} onChange={set} />
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={f.title.trim().length < 2} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save meeting</Button></div>
      </div>
    </Modal>
  );
}

function ImportDialog({ onParsed, onClose }: { onParsed: (f: Form) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const parse = useAction<void, any>(() => api('/journal/meetings/parse', { body: { text } }), { onSuccess: (p) => onParsed({ ...NEW, ...toForm(p), _id: undefined, date: p.date ?? localDay() }) });
  const read = async (file?: File) => {
    if (!file) return;
    if (file.size > 200_000) { toast.error('This file is too large for meeting notes (200 KB at most)'); return; }
    setText((await file.text()).slice(0, 60_000));
  };
  return (
    <Modal open onClose={onClose} title="Paste or import notes" wide>
      <div className="space-y-3">
        <Field label="Notes" hint="headings such as Decisions and Actions are recognised"><Textarea autoFocus rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Release planning\nAttendees: Asha, Ben\n\nDecisions\n- Ship on Thursday\n\nActions\n- Ben: write the changelog by Wednesday'} /></Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-panel-2 focus-within:ring-2 focus-within:ring-brand"><FileUp className="size-4" /> Choose a text file<input type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" className="sr-only" onChange={(e) => read(e.target.files?.[0])} /></label>
          <Button variant="primary" disabled={text.trim().length < 10} loading={parse.isPending} onClick={() => parse.mutate(undefined)}>Sort into fields</Button>
        </div>
        <p className="text-xs text-muted">CareerOS never records or joins a meeting. Use notes you are allowed to keep.</p>
      </div>
    </Modal>
  );
}

function MeetingCard({ m, focus, onEdit }: { m: any; focus: boolean; onEdit: () => void }) {
  const tick = useAction((v: { id: string; done: boolean }) => api(`/journal/meetings/${m._id}/actions/${v.id}`, { body: { done: v.done } }), { invalidate: JOURNAL_KEYS, wait: true });
  const remove = useAction(() => api(`/journal/meetings/${m._id}`, { method: 'DELETE' }), { success: 'Meeting deleted', invalidate: JOURNAL_KEYS });
  return (
    <Card className={cn('min-w-0', focus && 'ring-2 ring-brand/60')} title={m.title} actions={<><Button size="sm" variant="ghost" aria-label={`Edit meeting ${m.title}`} onClick={onEdit}><Pencil className="size-3.5" /></Button><Button size="sm" variant="ghost" aria-label={`Delete meeting ${m.title}`} onClick={() => confirm(`Delete “${m.title}” and its notes? This cannot be undone.`) && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button></>}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>{fmtDay(m.date)}</span>
          {m.sensitive && <Badge tone="amber"><Lock className="size-3" /> Sensitive</Badge>}
          {m.participants.length > 0 && <span>With {m.participants.map((p: any, i: number) => <span key={p.name}>{i > 0 && ', '}{p.contactId ? <Link href={`/contacts/${p.contactId}`} className={LINK}>{p.name}</Link> : p.name}</span>)}</span>}
          {m.followUpAt && <span>Follow up {fmtDay(m.followUpAt)}</span>}
        </div>
        {m.decisions.length > 0 && <div><h3 className="mb-1 font-medium">Decisions</h3><ul className="list-disc space-y-1 pl-4">{m.decisions.map((d: string, i: number) => <li key={i}>{d}</li>)}</ul></div>}
        {m.actions.length > 0 && (
          <div>
            <h3 className="mb-1 font-medium">Actions</h3>
            <ul className="space-y-1.5">{m.actions.map((a: any) => <li key={a._id}><label className="flex items-start gap-2"><Tick className="mt-0.5" checked={!!a.done} busy={tick.isPending && tick.variables?.id === a._id} onChange={(done) => tick.mutate({ id: a._id, done })} /><span className={cn('min-w-0', a.done && 'text-muted line-through')}>{a.owner && <span className="text-muted">{a.owner}: </span>}{a.text}{a.dueAt && !a.done && <span className={cn('ml-2 whitespace-nowrap text-xs', a.dueAt < localDay() ? 'text-warn' : 'text-muted')}>{a.dueAt < localDay() ? 'was due' : 'due'} {fmtDay(a.dueAt)}</span>}</span></label></li>)}</ul>
          </div>
        )}
        {m.notes && <details><summary className="cursor-pointer text-muted">Notes</summary><p className="mt-2 whitespace-pre-wrap break-words">{m.notes}</p></details>}
      </div>
    </Card>
  );
}

export function JournalMeetings({ focus }: { focus: string | null }) {
  const [search, setSearch] = useState('');
  const text = useDeferredValue(search);
  const q = useApi<any[]>(['journal', 'meetings', text], `/journal/meetings${qs({ q: text || undefined })}`);
  const mine = useApi<any[]>(['journal', 'actions'], '/journal/actions');
  const [form, setForm] = useState<{ f: Form; imported?: boolean } | null>(null);
  const [paste, setPaste] = useState(false);
  const meetings = [...(q.data ?? [])].sort((a, b) => Number(b._id === focus) - Number(a._id === focus));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Search meetings" className="min-w-48 flex-1" placeholder="Search titles, notes, decisions, people" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button onClick={() => setPaste(true)}><FileUp className="size-4" /> Paste or import</Button>
        <Button variant="primary" onClick={() => setForm({ f: { ...NEW, date: localDay() } })}><Plus className="size-4" /> New meeting</Button>
      </div>
      {!!mine.data?.length && (
        <Card title={`Your open actions (${mine.data.length})`}>
          <ul className="space-y-1 text-sm">{mine.data.slice(0, 10).map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-x-3"><span className="min-w-0">{a.text} <span className="text-xs text-muted">{a.meeting}</span></span>{a.dueAt && <span className={cn('whitespace-nowrap text-xs', a.dueAt < localDay() ? 'text-warn' : 'text-muted')}>{a.dueAt < localDay() ? 'was due' : 'due'} {fmtDay(a.dueAt)}</span>}</li>)}</ul>
        </Card>
      )}
      {q.isLoading ? <Loading rows={4} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !meetings.length ? (
        text ? <Empty title="No meeting matches" body="Try another word." /> : <Empty title="No meeting notes yet" body="Write down what was decided and who does what, or paste notes you already have." />
      ) : <div className="grid items-start gap-4 xl:grid-cols-2">{meetings.map((m) => <MeetingCard key={m._id} m={m} focus={m._id === focus} onEdit={() => setForm({ f: toForm(m) })} />)}</div>}
      {paste && <ImportDialog onClose={() => setPaste(false)} onParsed={(f) => { setPaste(false); setForm({ f, imported: true }); }} />}
      {form && <MeetingEditor meeting={form.f} imported={form.imported} onClose={() => setForm(null)} />}
    </div>
  );
}

/** The last meetings, for the side of the journal. */
export function RecentMeetings({ onAll }: { onAll: () => void }) {
  const q = useApi<any[]>(['journal', 'meetings', ''], '/journal/meetings');
  const mine = useApi<any[]>(['journal', 'actions'], '/journal/actions');
  const [add, setAdd] = useState(false);
  const day = localDay();
  return (
    <Card title="Recent meeting notes" actions={<Button size="sm" onClick={() => setAdd(true)}><Plus className="size-3.5" /> Add</Button>}>
      {q.isLoading ? <Loading rows={2} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : (
        <>
          {q.data!.length ? (
            <ul className="divide-y divide-line-soft">
              {q.data!.slice(0, 3).map((m) => {
                const todo = (mine.data ?? []).filter((a) => a.meetingId === m._id);
                const due = todo.map((a) => a.dueAt).filter(Boolean).sort()[0];
                const line = [m.participants.length && `With ${m.participants.map((p: any) => p.name).join(', ')}`, m.decisions[0] && `Decision: ${m.decisions[0]}`].filter(Boolean).join(' · ');
                return (
                  <li key={m._id} className="py-3 first:pt-0 text-[13px]">
                    <div className="flex items-baseline justify-between gap-3"><Link href={`/journal?tab=meetings&open=${m._id}`} className="min-w-0 break-words text-sm font-semibold hover:text-brand-2">{m.title}</Link><span className="whitespace-nowrap text-xs text-muted">{fmtDay(m.date)}</span></div>
                    {line && <p className="mt-0.5 line-clamp-2 text-soft">{line}</p>}
                    {todo.length > 0 && <p className="mt-0.5 text-xs font-semibold text-warn">{todo.length} {todo.length === 1 ? 'action' : 'actions'} for you{due && ` · ${due < day ? 'was due' : 'due'} ${fmtDay(due)}`}</p>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-[13px] text-soft">No meeting notes yet.</p>}
          <p className="mt-2 text-xs leading-relaxed text-muted">You type or paste the notes. CareerOS never records meetings. <button type="button" className={LINK} onClick={onAll}>{q.data!.length ? 'All meetings' : 'Meetings & decisions'}</button></p>
        </>
      )}
      {add && <MeetingEditor meeting={{ ...NEW, date: day }} onClose={() => setAdd(false)} />}
    </Card>
  );
}
