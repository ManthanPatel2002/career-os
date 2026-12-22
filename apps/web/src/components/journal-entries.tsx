'use client';

import { Lock, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { api, qs } from '@/lib/api';
import { JOURNAL_KIND_LABELS, fmtDay, localDay, type JournalKind } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { EvidenceLinks, linkInput, type EvidenceLink } from './evidence-links';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, Select, Textarea, cn } from './ui';

const LINK = 'text-brand-2 hover:underline';
export const JOURNAL_KEYS = [['journal'], ['promotion'], ['notifications']];
export const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const KINDS = Object.entries(JOURNAL_KIND_LABELS);

/** The goal and project an entry or meeting belongs to, and whether it must stay in the journal. */
export function JournalLinks({ value, onChange }: { value: { goalId?: string | null; projectId?: string | null; sensitive: boolean }; onChange: (v: Partial<{ goalId: string | null; projectId: string | null; sensitive: boolean }>) => void }) {
  const goals = useApi<any[]>(['goals'], '/growth/goals');
  const projects = useApi<any[]>(['items', 'project'], '/profile/items?type=project');
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Goal" hint="optional"><Select value={value.goalId ?? ''} onChange={(e) => onChange({ goalId: e.target.value || null })}><option value="">None</option>{goals.data?.map((g) => <option key={g._id} value={g._id}>{g.title}</option>)}</Select></Field>
        <Field label="Project" hint="optional"><Select value={value.projectId ?? ''} onChange={(e) => onChange({ projectId: e.target.value || null })}><option value="">None</option>{projects.data?.map((p) => <option key={p._id} value={p._id}>{p.title}</option>)}</Select></Field>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-brand" checked={value.sensitive} onChange={(e) => onChange({ sensitive: e.target.checked })} /><span>Sensitive<span className="block text-xs text-muted">Stays in the journal. Never searched by the assistant, sent to an AI provider or used in a draft.</span></span></label>
    </>
  );
}

function EntryEditor({ entry, onClose }: { entry: any; onClose: () => void }) {
  const [f, setF] = useState({ kind: entry.kind as string, date: entry.date as string, text: entry.text as string, result: entry.result ?? '', goalId: entry.goal ? entry.goalId : null, projectId: entry.project ? entry.projectId : null, sensitive: !!entry.sensitive });
  const [skills, setSkills] = useState((entry.skills ?? []).join(', '));
  const [people, setPeople] = useState((entry.people ?? []).join(', '));
  const [refs, setRefs] = useState<EvidenceLink[]>((entry.evidenceRefs ?? []).filter((r: EvidenceLink) => r.found !== false));
  const set = (v: Partial<typeof f>) => setF((x) => ({ ...x, ...v }));
  const save = useAction(() => api(`/journal/${entry._id}`, { method: 'PATCH', body: { ...f, result: f.result || null, skills: list(skills), people: list(people), evidenceRefs: refs.map(linkInput) } }), { success: 'Entry saved', invalidate: JOURNAL_KEYS, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Edit entry" wide>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Kind"><Select value={f.kind} onChange={(e) => set({ kind: e.target.value })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Day"><Input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        </div>
        <Field label="What you did"><Textarea autoFocus rows={3} value={f.text} onChange={(e) => set({ text: e.target.value })} maxLength={4000} /></Field>
        <Field label="What changed because of it" hint="optional"><Textarea rows={2} value={f.result} onChange={(e) => set({ result: e.target.value })} maxLength={2000} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Skills used" hint="comma separated"><Input value={skills} onChange={(e) => setSkills(e.target.value)} /></Field>
          <Field label="With whom" hint="comma separated"><Input value={people} onChange={(e) => setPeople(e.target.value)} /></Field>
        </div>
        <Field label="Evidence" hint="a document, repository or page that shows it" group><EvidenceLinks refs={refs} onAdd={(r) => setRefs((x) => [...x, r])} onRemove={(i) => setRefs((x) => x.filter((_, k) => k !== i))} /></Field>
        <JournalLinks value={f} onChange={set} />
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={f.text.trim().length < 3 || !f.date} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save entry</Button></div>
      </div>
    </Modal>
  );
}

function QuickAdd() {
  const [kind, setKind] = useState('accomplishment');
  const [date, setDate] = useState(localDay());
  const [text, setText] = useState('');
  const [result, setResult] = useState('');
  const [sensitive, setSensitive] = useState(false);
  const add = useAction(() => api('/journal', { body: { kind, date, text, result: result || null, sensitive } }), { success: 'Added to your journal', invalidate: JOURNAL_KEYS, onSuccess: () => { setText(''); setResult(''); setSensitive(false); } });
  return (
    <Card title="Add an entry">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }}>
        <Field label="What did you do?"><Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Rewrote the onboarding guide with the support team" maxLength={4000} /></Field>
        <Field label="What changed because of it?" hint="optional, you can add it later"><Input value={result} onChange={(e) => setResult(e.target.value)} placeholder="New colleagues start answering tickets in week 2" maxLength={2000} /></Field>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Kind"><Select className="w-48" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Day"><Input type="date" className="w-40" value={date} max={localDay()} onChange={(e) => setDate(e.target.value)} /></Field>
          <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" className="accent-brand" checked={sensitive} onChange={(e) => setSensitive(e.target.checked)} />Sensitive</label>
          <Button type="submit" variant="primary" className="ml-auto" disabled={text.trim().length < 3 || !date} loading={add.isPending}>Add entry</Button>
        </div>
      </form>
    </Card>
  );
}

function WeekCard() {
  const [shift, setShift] = useState(0);
  const q = useApi<any>(['journal', 'week', shift], `/journal/week?date=${localDay(shift * 7)}`);
  const w = q.data;
  return (
    <Card title={shift === 0 ? 'This week' : shift === -1 ? 'Last week' : `${-shift} weeks ago`} actions={<><Button size="sm" variant="ghost" onClick={() => setShift(shift - 1)}>Earlier</Button>{shift < 0 && <Button size="sm" variant="ghost" onClick={() => setShift(shift + 1)}>Later</Button>}</>}>
      {q.isLoading ? <Loading rows={2} /> : q.isError ? <ErrorBox error={q.error} /> : (
        <div className="space-y-2 text-sm">
          <p className="text-xs text-muted">{fmtDay(w.from)} to {fmtDay(w.to)}</p>
          {w.entries ? (
            <>
              <ul className="space-y-1">{KINDS.filter(([k]) => w.byKind[k]).map(([k, l]) => <li key={k} className="flex justify-between gap-2"><span>{l}</span><span className="tabular-nums text-muted">{w.byKind[k]}</span></li>)}</ul>
              {w.withoutResult.length > 0 && <p className="text-xs text-muted">{w.withoutResult.length} of {w.entries} without a result. Add what changed while you still remember it.</p>}
              {w.unproven.length > 0 && <p className="text-xs text-muted">Figures with no evidence linked: {w.unproven.join(', ')}.</p>}
              {w.skills.length > 0 && <div className="flex flex-wrap gap-1.5">{w.skills.map((s: string) => <Badge key={s}>{s}</Badge>)}</div>}
            </>
          ) : <p className="text-muted">No entries.</p>}
        </div>
      )}
    </Card>
  );
}

function Entry({ e, focus, onEdit }: { e: any; focus: boolean; onEdit: () => void }) {
  const remove = useAction(() => api(`/journal/${e._id}`, { method: 'DELETE' }), { success: 'Entry deleted', invalidate: JOURNAL_KEYS });
  const vault = useAction<void, any>(() => api(`/journal/${e._id}/achievement`, { body: {} }), { success: (r) => (r.created ? 'Draft added to your Evidence Vault' : 'Already in your Evidence Vault'), invalidate: [...JOURNAL_KEYS, ['achievements']] });
  const label = e.text.length > 40 ? `${e.text.slice(0, 40)}…` : e.text;
  const facts = [e.goal && `Goal: ${e.goal}`, e.project && `Project: ${e.project}`, e.people?.length && `With ${e.people.join(', ')}`].filter(Boolean);
  return (
    <li className={cn('rounded-lg border border-line p-3 text-sm', focus && 'ring-2 ring-brand/60')}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted"><span>{fmtDay(e.date)}</span><Badge>{JOURNAL_KIND_LABELS[e.kind as JournalKind]}</Badge>{e.sensitive && <Badge tone="amber"><Lock className="size-3" /> Sensitive</Badge>}</div>
        <div className="flex shrink-0"><Button size="sm" variant="ghost" aria-label={`Edit entry: ${label}`} onClick={onEdit}><Pencil className="size-3.5" /></Button><Button size="sm" variant="ghost" aria-label={`Delete entry: ${label}`} onClick={() => confirm('Delete this entry? This cannot be undone.') && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button></div>
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words">{e.text}</p>
      {e.result ? <p className="mt-1 whitespace-pre-wrap break-words"><span className="text-muted">Result: </span>{e.result}</p> : ['accomplishment', 'project', 'problem'].includes(e.kind) && <button type="button" className={cn('mt-1 text-xs', LINK)} onClick={onEdit}>Add what changed because of it</button>}
      {(facts.length > 0 || e.skills?.length > 0 || e.evidenceRefs?.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          {facts.length > 0 && <span className="mr-1">{facts.join('. ')}</span>}
          {e.skills?.map((s: string) => <Badge key={s}>{s}</Badge>)}
          {e.evidenceRefs?.map((r: any, i: number) => (r.url ? <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" className={cn('max-w-full truncate', LINK)}>{r.label ?? r.url}</a> : <span key={i}>{r.found === false ? 'Deleted evidence' : `Evidence: ${r.label ?? r.kind}`}</span>))}
        </div>
      )}
      {!e.sensitive && <div className="mt-2 text-xs">{e.achievement ? <Link href="/evidence" className={LINK}>In your Evidence Vault{e.achievement.status === 'draft' && ' (draft)'}</Link> : <Button size="sm" variant="ghost" className="-ml-2" loading={vault.isPending} onClick={() => vault.mutate(undefined)}>Turn into achievement</Button>}</div>}
    </li>
  );
}

const weekStart = (iso: string) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

export function JournalEntries({ focus }: { focus: string | null }) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [limit, setLimit] = useState(focus ? 1000 : 60); // a linked entry can be an old one
  const [edit, setEdit] = useState<any>(null);
  const text = useDeferredValue(q);
  const r = useApi<any>(['journal', 'list', text, kind, limit], `/journal${qs({ q: text || undefined, kind: kind || undefined, limit })}`);
  const weeks = new Map<string, any[]>();
  for (const e of r.data?.items ?? []) { const w = weekStart(e.date); weeks.set(w, [...(weeks.get(w) ?? []), e]); }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <QuickAdd />
        {(r.data?.ever > 0 || q || kind) && (
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Search the journal" className="min-w-48 flex-1" placeholder="Search entries, results, skills, people" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select aria-label="Show kind" className="w-48" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All kinds</option>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          </div>
        )}
        {r.isLoading ? <Loading rows={4} /> : r.isError ? <ErrorBox error={r.error} retry={() => r.refetch()} /> : !r.data.items.length ? (
          r.data.ever ? <Empty title="No entry matches" body="Try another word or kind." /> : <Empty title="Your journal is empty" body="Write down what you finish, decide or solve. A line a day gives you the facts for your next review." />
        ) : (
          <>
            {[...weeks].map(([w, xs]) => (
              <section key={w} aria-label={`Week of ${fmtDay(w)}`}>
                <h2 className="mb-2 text-xs font-medium text-muted">Week of {fmtDay(w)}</h2>
                <ul className="space-y-2">{xs.map((e) => <Entry key={e._id} e={e} focus={e._id === focus} onEdit={() => setEdit(e)} />)}</ul>
              </section>
            ))}
            {r.data.total > r.data.items.length && limit < 1000 && <Button onClick={() => setLimit(Math.min(1000, limit + 100))}>Show earlier entries</Button>}
          </>
        )}
      </div>
      <div className="min-w-0 space-y-4">
        <WeekCard />
        <Notice>Nothing here is recorded for you. Only you see it: the assistant can read the journal only if you turn it on, and never an entry marked sensitive. Your employer may have rules about what you keep outside its systems.</Notice>
      </div>
      {edit && <EntryEditor entry={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
