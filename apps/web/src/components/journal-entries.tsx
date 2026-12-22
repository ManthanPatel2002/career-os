'use client';

import { Lock, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { api, qs } from '@/lib/api';
import { JOURNAL_KIND_LABELS, fmtDay, localDay, type JournalKind } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { EvidenceLinks, linkInput, type EvidenceLink } from './evidence-links';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Select, Textarea, Tick, cn } from './ui';

const LINK = 'text-brand-2 hover:underline';
export const JOURNAL_KEYS = [['journal'], ['promotion'], ['talking'], ['capture'], ['notifications']];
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
      <label className="flex items-start gap-2.5 text-sm"><Tick className="mt-0.5" checked={value.sensitive} onChange={(sensitive) => onChange({ sensitive })} /><span>Sensitive<span className="block text-xs text-muted">Stays in the journal. Never searched by the assistant, sent to an AI provider or used in a draft.</span></span></label>
    </>
  );
}

/** A saved entry, or a new one of any kind. */
function EntryEditor({ entry, onClose }: { entry: any; onClose: () => void }) {
  const [f, setF] = useState({ kind: entry.kind as string, date: entry.date as string, text: entry.text as string, result: entry.result ?? '', goalId: entry.goal ? entry.goalId : null, projectId: entry.project ? entry.projectId : null, sensitive: !!entry.sensitive });
  const [skills, setSkills] = useState((entry.skills ?? []).join(', '));
  const [people, setPeople] = useState((entry.people ?? []).join(', '));
  const [refs, setRefs] = useState<EvidenceLink[]>((entry.evidenceRefs ?? []).filter((r: EvidenceLink) => r.found !== false));
  const set = (v: Partial<typeof f>) => setF((x) => ({ ...x, ...v }));
  const save = useAction(() => api(entry._id ? `/journal/${entry._id}` : '/journal', { method: entry._id ? 'PATCH' : 'POST', body: { ...f, result: f.result || null, skills: list(skills), people: list(people), evidenceRefs: refs.map(linkInput) } }), { success: 'Entry saved', invalidate: JOURNAL_KEYS, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={entry._id ? 'Edit entry' : 'Add an entry'} wide>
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

interface Day { date: string | null; did: string; result: string; decisions: string; learned: string; blockers: string; sensitive: boolean; projectId: string | null; goalId: string | null }
const EMPTY: Day = { date: null, did: '', result: '', decisions: '', learned: '', blockers: '', sensitive: false, projectId: null, goalId: null };
const PARTS = [['did', 'What I did', 'Finished, fixed, reviewed…'], ['decisions', 'Decisions & problems solved', 'Why you chose this over that'], ['learned', 'Learned', 'One thing'], ['blockers', 'Blockers', 'Optional'], ['result', 'What changed because of it', 'Optional, you can add it later']] as const;
/** What the server takes: no day means today, so a draft left open overnight is saved on the day it is sent. */
const dayBody = ({ date, ...d }: Day) => ({ ...d, ...(date ? { date } : {}) });

/** One form for the day. What is typed is kept as a draft on the server, so nothing is lost when the page is left. */
function DayForm({ start }: { start: Day | null }) {
  const router = useRouter();
  const [f, setF] = useState<Day>({ ...EMPTY, ...start });
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'failed'>(start ? 'saved' : '');
  const [other, setOther] = useState(false);
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; body: Day } | null>(null);
  const send = useCallback(() => {
    if (!waiting.current) return Promise.resolve();
    clearTimeout(waiting.current.timer);
    const { body } = waiting.current;
    waiting.current = null;
    return api('/journal/draft', { method: 'PUT', body: dayBody(body) }).then((r) => setState((s) => (waiting.current ? s : r.savedAt ? 'saved' : '')), () => setState('failed'));
  }, []);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') void send(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); void send(); };
  }, [send]);
  const set = (v: Partial<Day>) => {
    const next = { ...f, ...v };
    setF(next);
    setState('saving');
    if (waiting.current) clearTimeout(waiting.current.timer);
    waiting.current = { body: next, timer: setTimeout(() => void send(), 700) };
  };
  const save = useAction(async (suggest: boolean) => {
    // The draft on its way must not come after the entry, or the text would stand in the form again.
    if (waiting.current) { clearTimeout(waiting.current.timer); waiting.current = null; }
    const r = await api<{ added: number; items: any[] }>('/journal/day', { body: dayBody(f) });
    const about = suggest && !f.sensitive ? (r.items.find((i) => i.kind === 'accomplishment') ?? r.items.find((i) => i.kind === 'problem')) : null;
    const made = about ? await api<{ achievementId: string }>(`/journal/${about._id}/achievement`, { body: {} }) : null;
    return { ...r, to: made?.achievementId ?? null };
  }, {
    success: (r) => (r.to ? 'Saved, and a draft added to your Evidence vault' : r.added ? 'Added to your journal' : 'This is already in your journal'), invalidate: [...JOURNAL_KEYS, ['achievements']],
    onSuccess: (r) => { setF({ ...EMPTY }); setState(''); if (r.to) router.push(`/evidence/${r.to}`); },
  });
  const ready = [f.did, f.decisions, f.learned, f.blockers].some((x) => x.trim().length >= 3);
  const heading = !f.date || f.date === localDay() ? `Today · ${fmtDay(localDay())}` : fmtDay(f.date);
  return (
    <Card title={heading} actions={<span role="status" className="min-h-6">{state === 'saved' ? <Badge>Auto-saved</Badge> : state === 'saving' ? <Badge>Saving…</Badge> : state === 'failed' ? <Badge tone="amber" title="CareerOS could not be reached. Your text is still here.">Not saved yet</Badge> : null}</span>}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {PARTS.map(([k, label, hint]) => <Field key={k} label={label}><Textarea rows={2} className="min-h-16" value={f[k]} placeholder={hint} maxLength={k === 'result' ? 2000 : 4000} onChange={(e) => set({ [k]: e.target.value })} /></Field>)}
        </div>
        <details className="mt-3 text-sm" open={!!(f.date || f.projectId || f.goalId || f.sensitive) || undefined}>
          <summary className="cursor-pointer text-[13px] font-semibold text-soft">Another day, project, goal, sensitive</summary>
          <div className="mt-3 space-y-3">
            <Field label="Day"><Input type="date" className="w-44" value={f.date ?? localDay()} max={localDay()} onChange={(e) => set({ date: e.target.value && e.target.value !== localDay() ? e.target.value : null })} /></Field>
            <JournalLinks value={f} onChange={set} />
          </div>
        </details>
        <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
          <Button type="submit" variant="primary" disabled={!ready || save.isPending} loading={save.isPending && !save.variables}>Save entry</Button>
          <Button disabled={!ready || save.isPending || f.sensitive || !(f.did.trim() || f.decisions.trim())} loading={save.isPending && save.variables} title={f.sensitive ? 'A sensitive entry stays in the journal' : 'Saves the entry and starts a draft in your Evidence vault'} onClick={() => save.mutate(true)}>Save + suggest achievement</Button>
          <button type="button" className="ml-auto text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => setOther(true)}>Add another kind of entry</button>
        </div>
      </form>
      {other && <EntryEditor entry={{ kind: 'collaboration', date: localDay(), text: '' }} onClose={() => setOther(false)} />}
    </Card>
  );
}

function Today() {
  const q = useApi<{ draft: Day | null }>(['journal-draft'], '/journal/draft');
  // Never fill the form from an older answer kept in memory: it could be behind what was typed last.
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  return q.isFetchedAfterMount ? <DayForm start={q.data!.draft} /> : <Loading rows={2} />;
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
  const box = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focus) box.current?.scrollIntoView({ block: 'center' }); }, [focus]);
  const remove = useAction(() => api(`/journal/${e._id}`, { method: 'DELETE' }), { success: 'Entry deleted', invalidate: JOURNAL_KEYS });
  const vault = useAction<void, any>(() => api(`/journal/${e._id}/achievement`, { body: {} }), { success: (r) => (r.created ? 'Draft added to your Evidence vault' : 'Already in your Evidence vault'), invalidate: [...JOURNAL_KEYS, ['achievements']] });
  const label = e.text.length > 40 ? `${e.text.slice(0, 40)}…` : e.text;
  const facts = [e.goal && `Goal: ${e.goal}`, e.people?.length && `With ${e.people.join(', ')}`].filter(Boolean);
  return (
    <li ref={box} className={cn('text-sm', focus && 'rounded-btn ring-2 ring-brand/60 ring-offset-4')}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 whitespace-pre-wrap break-words leading-relaxed">{e.kind !== 'accomplishment' && <span className="font-semibold text-soft">{JOURNAL_KIND_LABELS[e.kind as JournalKind]}: </span>}{e.text}{e.sensitive && <Badge tone="amber" className="ml-2 align-middle"><Lock className="size-3" /> Sensitive</Badge>}</p>
        <div className="-mt-1 flex shrink-0"><Button size="sm" variant="ghost" aria-label={`Edit entry: ${label}`} onClick={onEdit}><Pencil className="size-3.5" /></Button><Button size="sm" variant="ghost" aria-label={`Delete entry: ${label}`} onClick={() => confirm('Delete this entry? This cannot be undone.') && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button></div>
      </div>
      {e.result && <p className="mt-1 whitespace-pre-wrap break-words text-[13px] text-soft">Result: {e.result}</p>}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
        {facts.length > 0 && <span>{facts.join('. ')}</span>}
        {e.skills?.length > 0 && <span>Skills: {e.skills.join(', ')}</span>}
        {e.evidenceRefs?.map((r: any, i: number) => (r.url ? <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" className={cn('max-w-full truncate', LINK)}>{r.label ?? r.url}</a> : <span key={i}>{r.found === false ? 'Deleted evidence' : `Evidence: ${r.label ?? r.kind}`}</span>))}
        {!e.result && ['accomplishment', 'project', 'problem'].includes(e.kind) && <button type="button" className={LINK} onClick={onEdit}>Add what changed because of it</button>}
        {!e.sensitive && !e.achievement && <button type="button" className={LINK} disabled={vault.isPending} onClick={() => vault.mutate(undefined)}>Turn into achievement</button>}
        {e.achievement && <Link href={`/evidence/${e.achievement._id}`} className={LINK}>In your Evidence vault{e.achievement.status === 'draft' && ' (draft)'}</Link>}
      </div>
    </li>
  );
}

function DayCard({ date, entries, focus, onEdit }: { date: string; entries: any[]; focus: string | null; onEdit: (e: any) => void }) {
  const projects = [...new Set(entries.map((e) => e.project).filter(Boolean))];
  return (
    <section aria-label={fmtDay(date)} className="rounded-card border border-line bg-panel p-4.5">
      <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="font-sans text-sm font-bold tracking-normal">{fmtDay(date)}</h2>{projects.map((p) => <Badge key={p}>{p}</Badge>)}{entries.some((e) => e.achievement) && <Badge tone="green">Became an achievement</Badge>}</div>
      <ul className="space-y-3">{entries.map((e) => <Entry key={e._id} e={e} focus={e._id === focus} onEdit={() => onEdit(e)} />)}</ul>
    </section>
  );
}

export function JournalEntries({ focus, side }: { focus: string | null; /** Meetings and objectives, next to the entries. */ side?: React.ReactNode }) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [limit, setLimit] = useState(focus ? 1000 : 60); // a linked entry can be an old one
  const [edit, setEdit] = useState<any>(null);
  const text = useDeferredValue(q);
  const r = useApi<any>(['journal', 'list', text, kind, limit], `/journal${qs({ q: text || undefined, kind: kind || undefined, limit })}`);
  const days = new Map<string, any[]>();
  for (const e of r.data?.items ?? []) days.set(e.date, [e, ...(days.get(e.date) ?? [])]); // newest day first, within a day in the order it was written
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-3.5">
        <Today />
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
            {[...days].map(([d, xs]) => <DayCard key={d} date={d} entries={xs} focus={focus} onEdit={setEdit} />)}
            {r.data.total > r.data.items.length && limit < 1000 && <Button onClick={() => setLimit(Math.min(1000, limit + 100))}>Show earlier entries</Button>}
          </>
        )}
      </div>
      <div className="min-w-0 space-y-4">
        {side}
        <WeekCard />
        <p className="px-1 text-xs leading-relaxed text-muted">Nothing here is recorded for you. Only you see it: the assistant can read the journal only if you turn it on, and never an entry marked sensitive. Your employer may have rules about what you keep outside its systems.</p>
      </div>
      {edit && <EntryEditor entry={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
