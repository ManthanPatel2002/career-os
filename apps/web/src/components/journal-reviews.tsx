'use client';

import { recordBars, reviewParts } from '@careeros/shared/dist/review-text';
import { Copy, Download, Pencil, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, download } from '@/lib/api';
import { REVIEW_TYPES, fmtDateTime, fmtDay, localDay, plural, withoutMarks, type ReviewType } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, Select, Textarea, Tick, cn } from './ui';

const LINK = 'text-brand-2 hover:underline';
/** Where a source can be read. */
export const sourceHref = (s: { kind: string; id: string }): string =>
  ({ journal: `/journal?open=${s.id}`, meeting: `/journal?tab=meetings&open=${s.id}`, achievement: `/evidence/${s.id}`, goal: `/goals?open=${s.id}`, learning: '/learning' })[s.kind] ?? '/timeline';
const SOURCE: Record<string, string> = { journal: 'Journal', meeting: 'Meeting', achievement: 'Achievement', goal: 'Goal', learning: 'Learning', experience: 'Role', project: 'Project', certification: 'Certificate' };
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s);

/** The draft as it reads: sections, points, and the record behind each point. */
function Preview({ text, sources }: { text: string; sources: any[] }) {
  return (
    <div className="space-y-6">
      {reviewParts(text).map((part, i) => {
        const refs = [...new Set(part.points.flatMap((p) => p.refs))].map((n) => sources.find((s) => s.n === n)).filter(Boolean);
        const bullets = part.points.length > 1;
        return (
          <section key={i} aria-label={part.title ?? undefined}>
            {part.title && <h2 className="text-[17px] font-bold">{part.title}</h2>}
            {bullets ? <ul className="mt-1.5 space-y-1.5 text-sm leading-relaxed">{part.points.map((p, k) => <li key={k} className="ml-4 list-disc break-words">{p.text}{p.refs.length > 0 && <sup className="ml-1 text-[10px] text-muted">{p.refs.join(', ')}</sup>}</li>)}</ul> : part.points.map((p, k) => <p key={k} className="mt-1.5 break-words text-sm leading-relaxed">{p.text}</p>)}
            {refs.length > 0 && <div className="mt-2.5 flex flex-wrap gap-1.5">{refs.slice(0, 8).map((s) => <Link key={s.n} href={sourceHref(s)} title={s.text} className="inline-flex min-h-6 max-w-full items-center rounded-full bg-info-soft px-2.5 text-xs font-medium text-info hover:underline"><span className="truncate">{s.n} · {SOURCE[s.kind] ?? 'Record'}: {short(s.text, 42)}</span></Link>)}{refs.length > 8 && <span className="self-center text-xs text-muted">and {refs.length - 8} more below</span>}</div>}
          </section>
        );
      })}
    </div>
  );
}

export function ReviewDraft({ id, onGone }: { id: string; onGone: () => void }) {
  const q = useApi<any>(['reviews', id], `/journal/reviews/${id}`);
  const [text, setText] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [useAi, setUseAi] = useState(false);
  const save = useAction((v: string) => api(`/journal/reviews/${id}`, { method: 'PATCH', body: { text: v, version: true } }), { success: 'Version saved', invalidate: [['reviews']], wait: true, onSuccess: () => { setText(null); setEditing(false); } });
  const remove = useAction(() => api(`/journal/reviews/${id}`, { method: 'DELETE' }), { success: 'Draft deleted', invalidate: [['reviews']], onSuccess: onGone });
  const word = useAction((mode: 'shorter' | 'specific') => api<any>(`/journal/reviews/${id}/wording`, { body: { mode, text: text ?? q.data.text, useAi } }), {
    onSuccess: (r, mode) => {
      if (r.changed) setText(r.text);
      const nothing = mode === 'shorter' ? 'Nothing could be cut without losing content' : 'Every point already says all that its record says. Add details to the record first';
      toast(r.notice ?? (r.changed ? `${mode === 'shorter' ? 'Made shorter' : 'Details added from your records'}. Read it, then save the version.` : nothing));
    },
  });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const r = q.data;
  const now: string = text ?? r.text;
  const dirty = text !== null && text !== r.text;
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success('Copied'), () => toast.error('Copying is blocked by your browser'));
  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <p className="min-w-0 flex-1 text-[13px] text-soft">{fmtDay(r.from)} to {fmtDay(r.to)}. {r.generatedBy === 'rules' ? 'In your own words, sorted by section.' : 'Worded by your AI provider from your records. Read it before you use it.'}</p>
          <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => copy(withoutMarks(now))}><Copy className="size-3.5" /> Copy</Button><Button size="sm" variant="ghost" aria-label={`Delete draft ${r.title}`} onClick={() => confirm('Delete this draft and its versions? Your records stay.') && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button></div>
        </div>
        {r.notice && <div className="mb-4"><Notice tone="amber">{r.notice}</Notice></div>}
        {editing ? (
          <>
            <Textarea autoFocus aria-label="Draft text" rows={Math.min(28, Math.max(10, now.split('\n').length + 2))} className="text-[13px] leading-relaxed" value={now} onChange={(e) => setText(e.target.value)} />
            <p className="mt-1.5 text-xs text-muted">## starts a section, - starts a point. A number such as [3] names the source and is left out of copies and files.</p>
          </>
        ) : now.trim() ? <Preview text={now} sources={r.sources} /> : <p className="text-sm text-soft">This draft is empty.</p>}
        {!dirty && r.issues.map((x: string) => <div key={x} className="mt-4"><Notice tone="amber">{x}</Notice></div>)}
        {r.missing.length > 0 && <div className="mt-5 rounded-btn bg-warn-soft p-4 text-[13px] leading-relaxed text-warn"><b>Gaps noticed:</b>{r.missing.length === 1 ? ` ${r.missing[0]}` : <ul className="mt-1 list-disc space-y-0.5 pl-5">{r.missing.map((x: string) => <li key={x}>{x}</li>)}</ul>}</div>}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <Button disabled={!now.trim()} loading={word.isPending && word.variables === 'shorter'} onClick={() => word.mutate('shorter')}>Make it shorter</Button>
          <Button disabled={!now.trim()} loading={word.isPending && word.variables === 'specific'} onClick={() => word.mutate('specific')}>More specific</Button>
          <Button onClick={() => setEditing(!editing)}><Pencil className="size-3.5" /> {editing ? 'Show as text' : 'Edit text'}</Button>
          {dirty && <Button variant="ghost" onClick={() => { setText(null); setEditing(false); }}><Undo2 className="size-3.5" /> Undo</Button>}
          <Button variant="primary" className="ml-auto" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(now)}>Save version</Button>
        </div>
        <label className="mt-3 flex items-start gap-2.5 text-[13px]"><Tick className="mt-0.5" checked={useAi} onChange={setUseAi} /><span>Use my AI provider for the wording<span className="block text-xs text-muted">Sends the points and their records, except sensitive entries and achievements you keep private. A sentence that says more than your records is dropped.</span></span></label>
      </Card>
      {r.versions?.length > 0 && (
        <details className="rounded-card border border-line bg-panel px-5 py-4">
          <summary className="cursor-pointer text-sm font-semibold">Earlier versions ({r.versions.length})</summary>
          <ul className="mt-2 divide-y divide-line-soft text-sm">{[...r.versions].reverse().map((v: any, i: number) => <li key={i} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 truncate"><span className="text-xs text-muted">{fmtDateTime(v.at)}</span> {short(withoutMarks(v.text).replace(/#+ /g, '').replace(/\s+/g, ' '), 70)}</span><Button size="sm" className="shrink-0" onClick={() => { setText(v.text); setEditing(false); window.scrollTo({ top: 0 }); toast('This is the earlier text. Save the version to keep it.'); }}>Bring back</Button></li>)}</ul>
        </details>
      )}
      {r.sources.length > 0 && (
        <details className="rounded-card border border-line bg-panel px-5 py-4">
          <summary className="cursor-pointer text-sm font-semibold">Sources ({r.sources.length})</summary>
          <ol className="mt-3 space-y-1.5 text-sm">{r.sources.map((s: any) => <li key={s.n} className="flex gap-2"><span className="w-8 shrink-0 tabular-nums text-muted">[{s.n}]</span><span className="min-w-0 break-words">{s.text} <Link href={sourceHref(s)} className={cn('whitespace-nowrap text-xs', LINK)}>{s.date ? fmtDay(s.date) : 'Open'}</Link></span></li>)}</ol>
          <Button size="sm" variant="ghost" className="mt-2 -ml-2" onClick={() => copy(now)}>Copy the draft with source numbers</Button>
        </details>
      )}
    </div>
  );
}

export function NewReview({ first = 'self_assessment', onClose, onMade }: { first?: ReviewType; onClose: () => void; onMade: (id: string) => void }) {
  const [type, setType] = useState<ReviewType>(first);
  const [from, setFrom] = useState(localDay(-REVIEW_TYPES[first].days));
  const [to, setTo] = useState(localDay());
  const [useAi, setUseAi] = useState(false);
  const make = useAction<void, any>(() => api('/journal/reviews', { body: { type, from, to, useAi } }), { success: 'Draft ready', invalidate: [['reviews']], onSuccess: (r) => onMade(r._id) });
  return (
    <Modal open onClose={onClose} title="New draft">
      <div className="space-y-3.5">
        <Field label="What for"><Select value={type} onChange={(e) => { const t = e.target.value as ReviewType; setType(t); setTo(localDay()); setFrom(localDay(-REVIEW_TYPES[t].days)); }}>{Object.entries(REVIEW_TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
        <label className="flex items-start gap-2.5 text-sm"><Tick className="mt-0.5" checked={useAi} onChange={setUseAi} /><span>Word it with my AI provider<span className="block text-xs text-muted">Sends the entries of this period, except sensitive ones and achievements you keep private.</span></span></label>
        <p className="text-xs text-muted">A draft uses recorded work only and gives each point its source. Goals about finding another job are never included.</p>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!from || !to || from >= to} loading={make.isPending} onClick={() => make.mutate(undefined)}>Make draft</Button></div>
      </div>
    </Modal>
  );
}

export function ExportReview({ id, title }: { id: string; title: string }) {
  const [open, setOpen] = useState(false);
  const save = useAction((format: string) => download(`/journal/reviews/${id}/export?format=${format}`, `${title}.${format}`), { success: 'File saved', onSuccess: () => setOpen(false) });
  return (
    <>
      <Button onClick={() => setOpen(true)}><Download className="size-4" /> Export</Button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title={`Export ${title}`}>
          <p className="mb-3 text-[13px] text-soft">The last saved version, without the source numbers. Nothing is sent to anyone.</p>
          <div className="flex flex-wrap gap-2">{[['docx', 'Word'], ['pdf', 'PDF'], ['md', 'Plain text (Markdown)']].map(([k, l]) => <Button key={k} loading={save.isPending && save.variables === k} onClick={() => save.mutate(k)}><Download className="size-4" /> {l}</Button>)}</div>
        </Modal>
      )}
    </>
  );
}

/** How many records stand behind each area. Counts only: there is no score and no forecast. */
export function Readiness({ onOpen }: { onOpen: () => void }) {
  const q = useApi<any>(['promotion'], '/journal/promotion');
  return (
    <Card title="Promotion readiness">
      {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : (
        <>
          <p className="text-[13px] leading-relaxed text-soft">{q.data.target ? `Next level: ${q.data.target}. ` : ''}Shows where your records are thin. It can’t predict your employer’s decision.</p>
          <ul className="mt-2 divide-y divide-line-soft border-t border-line-soft">
            {q.data.areas.map((a: any) => (
              <li key={a.key} title={a.count ? undefined : a.ask} className="flex items-center gap-3 py-2.5 text-[13px]">
                <span className="min-w-0 flex-1 font-medium">{a.label}</span>
                <span aria-hidden className="inline-flex gap-1">{[1, 2, 3].map((i) => <span key={i} className={cn('h-2 w-3.5 rounded-sm', i <= recordBars(a.count) ? 'bg-brand' : 'bg-line-strong/60')} />)}</span>
                <span className="w-18 text-right text-xs text-soft">{a.count ? plural(a.count, 'record') : 'None yet'}</span>
              </li>
            ))}
          </ul>
          <button type="button" className={`mt-3 text-[13px] font-semibold ${LINK}`} onClick={onOpen}>{q.data.target ? 'Expectations and examples' : 'Set the next level and what it expects'}</button>
        </>
      )}
    </Card>
  );
}

export function TalkingPoints() {
  const q = useApi<{ from: string; to: string; points: Array<{ kind: string; text: string; refs: Array<{ kind: string; id: string }> }> }>(['talking'], '/journal/talking-points');
  return (
    <Card title="Talking points for your 1:1" actions={q.data?.points.length ? <Button size="sm" variant="ghost" aria-label="Copy the talking points" onClick={() => navigator.clipboard.writeText(q.data!.points.map((p) => `- ${p.text}`).join('\n')).then(() => toast.success('Copied'), () => toast.error('Copying is blocked by your browser'))}><Copy className="size-3.5" /></Button> : undefined}>
      {q.isLoading ? <Loading rows={2} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : q.data!.points.length ? (
        <>
          <ul className="space-y-2 text-[13px] leading-relaxed">{q.data!.points.map((p, i) => <li key={i} className="ml-4 list-disc break-words">{p.text}{p.refs[0] && <> <Link href={sourceHref(p.refs[0])} className={cn('whitespace-nowrap text-xs', LINK)}>Open</Link></>}</li>)}</ul>
          <p className="mt-3 text-xs text-muted">From your records of the last five weeks. Sensitive entries are left out.</p>
        </>
      ) : <p className="text-[13px] text-soft">Nothing to suggest yet. They come from your journal, your objectives and what the next level expects.</p>}
    </Card>
  );
}
