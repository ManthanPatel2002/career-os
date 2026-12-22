'use client';

import { Copy, Download, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { REVIEW_TYPES, fmtDate, fmtDay, localDay, withoutMarks, type ReviewType } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Notice, Select, Textarea, cn } from './ui';

const LINK = 'text-brand-2 hover:underline';
/** Where a source can be read. */
export const sourceHref = (s: { kind: string; id: string }): string =>
  ({ journal: `/journal?open=${s.id}`, meeting: `/journal?tab=meetings&open=${s.id}`, achievement: '/evidence', goal: `/goals?open=${s.id}`, learning: '/learning' })[s.kind] ?? '/profile';

function Draft({ id, onGone }: { id: string; onGone: () => void }) {
  const q = useApi<any>(['reviews', id], `/journal/reviews/${id}`);
  const [text, setText] = useState<string | null>(null);
  const save = useAction((v: string) => api(`/journal/reviews/${id}`, { method: 'PATCH', body: { text: v } }), { success: 'Draft saved', invalidate: [['reviews']], onSuccess: () => setText(null) });
  const remove = useAction(() => api(`/journal/reviews/${id}`, { method: 'DELETE' }), { success: 'Draft deleted', invalidate: [['reviews']], onSuccess: onGone });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const r = q.data;
  const now = text ?? r.text;
  const dirty = text !== null && text !== r.text;
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success('Copied'), () => toast.error('Copying is blocked by your browser'));
  const file = () => {
    const url = URL.createObjectURL(new Blob([`# ${r.title}\n\n${withoutMarks(now)}\n`], { type: 'text/markdown' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${r.title.replace(/[^\w-]+/g, '-').toLowerCase()}.md` });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-4">
      <Card title={r.title} actions={<Button size="sm" variant="ghost" aria-label={`Delete draft ${r.title}`} onClick={() => confirm('Delete this draft? Your records stay.') && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button>}>
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted">{r.generatedBy === 'rules' ? 'In your own words, sorted by section.' : 'Worded by your AI provider from the sources below. Read it before you use it.'}</p>
          {r.notice && <Notice tone="amber">{r.notice}</Notice>}
          <Textarea aria-label="Draft text" rows={Math.min(28, Math.max(10, now.split('\n').length + 2))} className="font-mono text-xs leading-relaxed" value={now} onChange={(e) => setText(e.target.value)} />
          {!dirty && r.issues.map((x: string) => <Notice key={x} tone="amber">{x}</Notice>)}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(now)}>Save changes</Button>
            <Button size="sm" onClick={() => copy(withoutMarks(now))}><Copy className="size-3.5" /> Copy</Button>
            <Button size="sm" variant="ghost" onClick={() => copy(now)}>Copy with source numbers</Button>
            <Button size="sm" variant="ghost" onClick={file}><Download className="size-3.5" /> Download</Button>
          </div>
        </div>
      </Card>
      {r.missing.length > 0 && <Card title="What would make it stronger"><ul className="list-disc space-y-1 pl-4 text-sm">{r.missing.map((x: string) => <li key={x}>{x}</li>)}</ul></Card>}
      {r.sources.length > 0 && <Card title={`Sources (${r.sources.length})`}><ol className="space-y-1.5 text-sm">{r.sources.map((s: any) => <li key={s.n} className="flex gap-2"><span className="w-8 shrink-0 tabular-nums text-muted">[{s.n}]</span><span className="min-w-0 break-words">{s.text} <Link href={sourceHref(s)} className={cn('whitespace-nowrap text-xs', LINK)}>{s.date ? fmtDay(s.date) : 'Open'}</Link></span></li>)}</ol></Card>}
    </div>
  );
}

export function JournalReviews() {
  const all = useApi<any[]>(['reviews'], '/journal/reviews');
  const [type, setType] = useState<ReviewType>('self_assessment');
  const [from, setFrom] = useState(localDay(-REVIEW_TYPES.self_assessment.days));
  const [to, setTo] = useState(localDay());
  const [useAi, setUseAi] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const make = useAction<void, any>(() => api('/journal/reviews', { body: { type, from, to, useAi } }), { success: 'Draft ready', invalidate: [['reviews']], onSuccess: (r) => setPicked(r._id) });
  const open = picked ?? all.data?.[0]?._id ?? null;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="min-w-0 space-y-4">
        <Card title="New draft">
          <div className="space-y-3">
            <Field label="What for"><Select value={type} onChange={(e) => { const t = e.target.value as ReviewType; setType(t); setTo(localDay()); setFrom(localDay(-REVIEW_TYPES[t].days)); }}>{Object.entries(REVIEW_TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-2"><Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-brand" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /><span>Word it with my AI provider<span className="block text-xs text-muted">Sends the entries of this period, except sensitive ones and achievements you keep private.</span></span></label>
            <Button variant="primary" disabled={!from || !to || from >= to} loading={make.isPending} onClick={() => make.mutate(undefined)}>Make draft</Button>
          </div>
        </Card>
        {!!all.data?.length && (
          <Card title="Saved drafts"><ul className="space-y-1">{all.data.map((r) => <li key={r._id}><button type="button" aria-current={r._id === open} onClick={() => setPicked(r._id)} className={cn('flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-panel-2', r._id === open && 'bg-brand/15')}><span className="min-w-0 truncate">{r.title}</span>{r.generatedBy !== 'rules' ? <Badge>AI</Badge> : <span className="whitespace-nowrap text-xs text-muted">{fmtDate(r.updatedAt)}</span>}</button></li>)}</ul></Card>
        )}
        <p className="text-xs text-muted">A draft uses recorded work only and gives each point its source. Goals about finding another job are never included.</p>
      </div>
      <div className="min-w-0">{all.isLoading ? <Loading rows={6} /> : all.isError ? <ErrorBox error={all.error} /> : open ? <Draft key={open} id={open} onGone={() => setPicked(null)} /> : <Empty title="No drafts yet" body="Choose what it is for and the period. CareerOS sorts what you recorded, and tells you what is missing." />}</div>
    </div>
  );
}
