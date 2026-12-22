'use client';

import { Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { fmtDay } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { sourceHref } from './journal-reviews';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Notice, cn } from './ui';

const LINK = 'text-brand-2 hover:underline';
type Rec = { kind: string; id: string; date: string | null; text: string; found?: boolean };
type Expectation = { _id: string; text: string; records: Rec[]; suggestions: Rec[] };

export function JournalPromotion({ onDraft }: { onDraft: () => void }) {
  const q = useApi<any>(['promotion'], '/journal/promotion');
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  return <Case p={q.data} onDraft={onDraft} />;
}

function Case({ p, onDraft }: { p: any; onDraft: () => void }) {
  const [target, setTarget] = useState(p.target ?? '');
  const [text, setText] = useState('');
  const save = useAction((v: { target?: string; expectations?: Array<{ _id?: string; text: string; records: Rec[] }> }) => api('/journal/promotion', { method: 'PUT', body: {
    target: (v.target ?? target).trim() || null,
    expectations: (v.expectations ?? p.expectations).map((e: any) => ({ ...(e._id ? { id: e._id } : {}), text: e.text, refs: e.records.map(({ kind, id }: Rec) => ({ kind, id })) })),
  } }), { invalidate: [['promotion']] });
  const xs: Expectation[] = p.expectations;
  const change = (e: Expectation, records: Rec[]) => save.mutate({ expectations: xs.map((x) => (x === e ? { ...x, records } : x)) });
  const when = (r: Rec) => (r.date ? fmtDay(r.date) : 'Open');
  return (
    <div className="space-y-4">
      <Notice>This helps you collect examples. CareerOS cannot tell whether your employer will promote you, so there is no score here.</Notice>
      <Card title="What the next level expects">
        <div className="space-y-4 text-sm">
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ target }); }}>
            <Field label="Role you are aiming for"><Input className="w-72 max-w-full" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Senior ward manager" maxLength={200} /></Field>
            <Button type="submit" disabled={target.trim() === (p.target ?? '')} loading={save.isPending}>Save</Button>
          </form>
          {xs.length > 0 && (
            <ul className="space-y-3">
              {xs.map((e) => (
                <li key={e._id} className="rounded-lg border border-line p-3">
                  <div className="flex items-start justify-between gap-2"><span className="font-medium">{e.text}</span><span className="flex shrink-0 items-center gap-2">{e.records.length ? <Badge tone="green">{e.records.length} {e.records.length === 1 ? 'example' : 'examples'}</Badge> : <Badge tone="amber">No example yet</Badge>}<button type="button" aria-label={`Remove expectation: ${e.text}`} onClick={() => save.mutate({ expectations: xs.filter((x) => x !== e) })}><X className="size-4 text-muted" /></button></span></div>
                  {e.records.length > 0 && <ul className="mt-2 space-y-1">{e.records.map((r) => <li key={`${r.kind}${r.id}`} className="flex items-start justify-between gap-2"><span className={cn('min-w-0', r.found === false && 'text-muted')}>{r.text} {r.found !== false && <Link href={sourceHref(r)} className={cn('whitespace-nowrap text-xs', LINK)}>{when(r)}</Link>}</span><button type="button" className="shrink-0 text-xs text-muted hover:text-text" aria-label={`Unlink: ${r.text}`} onClick={() => change(e, e.records.filter((x) => x !== r))}>Unlink</button></li>)}</ul>}
                  {e.suggestions.length > 0 && <div className="mt-2"><p className="mb-1 text-xs text-muted">Entries with the same words. Link one if it really shows this.</p><ul className="space-y-1">{e.suggestions.map((r) => <li key={`${r.kind}${r.id}`} className="flex items-start justify-between gap-2 text-muted"><span className="min-w-0">{r.text}</span><Button size="sm" variant="ghost" aria-label={`Link: ${r.text}`} onClick={() => change(e, [...e.records, r])}>Link</Button></li>)}</ul></div>}
                </li>
              ))}
            </ul>
          )}
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim().length > 2) save.mutate({ expectations: [...xs, { text: text.trim(), records: [] }] }, { onSuccess: () => setText('') }); }}>
            <div className="min-w-0 flex-1"><Field label="Add an expectation" hint="from your career ladder, or what your manager told you"><Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Leads projects that involve several teams" maxLength={500} /></Field></div>
            <Button type="submit" disabled={text.trim().length < 3} loading={save.isPending}><Plus className="size-4" /> Add</Button>
          </form>
        </div>
      </Card>
      <Card title="What your records show" actions={<Button size="sm" onClick={onDraft}>Draft a promotion packet</Button>}>
        <p className="mb-3 text-xs text-muted">The last two years, sorted by wording. An entry can appear in several areas.</p>
        <ul className="grid gap-4 md:grid-cols-2">
          {p.areas.filter((a: any) => a.key !== 'next_level').map((a: any) => (
            <li key={a.key} className="min-w-0 text-sm">
              <h3 className="flex items-center justify-between gap-2 font-medium">{a.label}<span className="text-xs font-normal tabular-nums text-muted">{a.count} {a.count === 1 ? 'record' : 'records'}</span></h3>
              {a.count ? <ul className="mt-1 list-disc space-y-1 pl-4">{a.records.map((r: Rec) => <li key={`${r.kind}${r.id}`} className="break-words">{r.text} <Link href={sourceHref(r)} className={cn('whitespace-nowrap text-xs', LINK)}>{when(r)}</Link></li>)}</ul> : <p className="mt-1 text-muted">{a.ask}</p>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
