'use client';

import { ArrowLeft, Check, Copy, Download, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, download } from '@/lib/api';
import { fmtDateTime, PRESENCE_TYPES, SUBJECT_TYPES, type PresenceType } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Notice, Select, Textarea, cn } from './ui';

const KEYS = [['presence']];
const TYPES = Object.entries(PRESENCE_TYPES) as Array<[PresenceType, (typeof PRESENCE_TYPES)[PresenceType]]>;
const byLine = (g: string) => (g.startsWith('llm:') ? 'worded with AI, checked against your records' : g === 'user' ? 'edited by you' : 'put together from your records');

function NewText({ start, onCreated }: { start: { type?: string | null; subject?: string | null }; onCreated: (id: string) => void }) {
  const [type, setType] = useState<PresenceType>(start.type && start.type in PRESENCE_TYPES ? (start.type as PresenceType) : 'linkedin_about');
  const [subject, setSubject] = useState(start.subject ?? '');
  const [voice, setVoice] = useState<'' | 'first' | 'third'>('');
  const about = SUBJECT_TYPES.includes(type);
  const subjects = useApi<any>(['presence', 'subjects'], about ? '/presence/subjects' : null);
  const create = useAction<boolean, any>((useAi) => api('/presence', { body: { type, ...(about ? { subjectId: subject } : {}), ...(voice && !about ? { voice } : {}), useAi } }), { invalidate: KEYS, onSuccess: (d) => onCreated(d._id) });
  const options: any[] = type === 'readme' ? (subjects.data?.repos ?? []) : (subjects.data?.projects ?? []);
  const ready = !about || options.some((o) => o.id === subject);
  return (
    <Card title="Write a text">
      <div className="space-y-3">
        <Field label="Kind of text"><Select value={type} onChange={(e) => { setType(e.target.value as PresenceType); setSubject(''); }}>{TYPES.map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</Select></Field>
        <p className="text-xs text-muted">{PRESENCE_TYPES[type].hint}</p>
        {about && (subjects.isLoading ? <Loading rows={1} /> : options.length ? (
          <Field label={type === 'readme' ? 'Repository' : 'Project'}><Select value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">Choose</option>{options.map((o) => <option key={o.id} value={o.id}>{o.title}{o.organization ? `, ${o.organization}` : ''}</option>)}</Select></Field>
        ) : <Notice tone="amber">{type === 'readme' ? <>No repository is synced. <Link href="/portfolio?settings=github" className="underline">Open GitHub</Link></> : <>No confirmed project yet. <Link href="/profile" className="underline">Open Career profile</Link></>}</Notice>)}
        {!about && <Field label="Written as"><Select value={voice} onChange={(e) => setVoice(e.target.value as typeof voice)}><option value="">Usual for this text</option><option value="first">I …</option><option value="third">Your name …</option></Select></Field>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!ready} loading={create.isPending && !create.variables} onClick={() => create.mutate(false)}>Write from my records</Button>
          {type !== 'readme' && <Button disabled={!ready} loading={create.isPending && !!create.variables} onClick={() => create.mutate(true)}><Sparkles className="size-4" /> Word it with AI</Button>}
        </div>
        <p className="text-xs text-muted">Only confirmed records are used, and nothing is posted for you. With AI, a paragraph your records do not back is dropped.</p>
      </div>
    </Card>
  );
}

function TextEditor({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useApi<any>(['presence', id], `/presence/${id}`);
  const d = q.data;
  const [text, setText] = useState('');
  const [original, setOriginal] = useState('');
  const [compare, setCompare] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (d) { setText(d.text); setOriginal(d.original ?? ''); } }, [d?._id, d?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useAction((v: { path?: string; method?: string; body?: object }) => api(`/presence/${id}${v.path ?? ''}`, { method: v.method ?? 'POST', body: v.body }), { success: 'Saved', invalidate: KEYS });
  const remove = useAction(() => api(`/presence/${id}`, { method: 'DELETE' }), { success: 'Text deleted', invalidate: [['presence', 'list']], onSuccess: onBack });
  const back = <Button size="sm" variant="ghost" onClick={onBack}><ArrowLeft className="size-4" /> All texts</Button>;
  if (q.isError) return <div className="space-y-3">{back}<ErrorBox error={q.error} retry={() => q.refetch()} /></div>;
  if (!d) return <Loading rows={6} />;
  const t = PRESENCE_TYPES[d.type as PresenceType];
  const dirty = text !== d.text;
  const errors = d.issues.filter((i: any) => i.level === 'error');
  const two = compare || !!d.original;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {back}
        <h2 className="min-w-0 break-words text-lg font-semibold">{t.label}{d.subject?.title && `: ${d.subject.title}`}</h2>
        <Badge tone={d.status === 'approved' ? 'green' : 'default'}>{d.status === 'approved' ? 'Approved' : 'Draft'}</Badge>
        <span className="text-xs text-muted">version {d.version}, {byLine(d.generatedBy)}</span>
      </div>
      {d.notice && <Notice tone="amber">{d.notice}</Notice>}
      <div className={cn('grid items-start gap-4', two ? 'lg:grid-cols-2' : 'lg:grid-cols-[2fr_1fr]')}>
        {two && (
          <Card title="What is published now">
            <Textarea aria-label="Published text" rows={16} value={original} onChange={(e) => setOriginal(e.target.value)} placeholder="Paste your current text here to compare" />
            <div className="mt-2 flex items-center justify-between text-xs text-muted"><span>{original.length} characters</span><Button size="sm" disabled={original === (d.original ?? '')} loading={act.isPending} onClick={() => act.mutate({ method: 'PATCH', body: { original: original || null } })}>Keep for comparison</Button></div>
          </Card>
        )}
        <Card title="New text" actions={!two && <Button size="sm" variant="ghost" onClick={() => setCompare(true)}>Compare with my current text</Button>}>
          <Textarea aria-label="New text" rows={16} value={text} onChange={(e) => setText(e.target.value)} />
          <p className={cn('mt-1 text-xs', text.length > t.max ? 'text-accent' : 'text-muted')}>{text.length.toLocaleString('en-US')} of {t.max.toLocaleString('en-US')} characters</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" disabled={!dirty || !text.trim()} loading={act.isPending} onClick={() => act.mutate({ method: 'PATCH', body: { text } })}>Save</Button>
            {!dirty && d.status !== 'approved' && <Button disabled={!!errors.length || !d.text.trim()} loading={act.isPending} onClick={() => act.mutate({ path: '/approve' })}><Check className="size-4" /> Approve</Button>}
            <Button disabled={!text.trim()} onClick={() => navigator.clipboard.writeText(text).then(() => toast.success('Copied. Paste it where you publish it.'))}><Copy className="size-4" /> Copy</Button>
            {!dirty && !!d.text.trim() && (['pdf', 'docx', 'md'] as const).map((f) => <Button key={f} size="sm" className="h-9" onClick={() => download(`/presence/${id}/export?format=${f}`, `text.${f}`)}><Download className="size-3.5" /> {{ pdf: 'PDF', docx: 'Word', md: 'Markdown' }[f]}</Button>)}
          </div>
          {!dirty && d.issues.length > 0 && <ul className="mt-3 space-y-1 text-xs">{d.issues.map((i: any, k: number) => <li key={k} className={i.level === 'error' ? 'text-accent' : 'text-warn'}>{i.level === 'error' ? 'Must fix: ' : 'Check: '}{i.message}</li>)}</ul>}
          {!dirty && !d.issues.length && !!d.text.trim() && <p className="mt-3 text-xs text-ok">No figure or skill in it is missing from your records.</p>}
        </Card>
        <div className={cn('space-y-4', two && 'lg:col-span-2 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0')}>
          {d.missing.length > 0 && <Card title="What would make it better"><ul className="list-disc space-y-1 pl-4 text-sm">{d.missing.map((m: string) => <li key={m}>{m}</li>)}</ul></Card>}
          <Card title="Based on">
            {d.sources.length ? <ul className="space-y-1.5 text-sm">{d.sources.map((s: any) => <li key={s.n}><details><summary className="cursor-pointer">[{s.n}] {s.label}</summary><p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted">{s.text}</p></details></li>)}</ul> : <p className="text-sm text-muted">Nothing confirmed yet.</p>}
            {d.trace.length > 0 && d.generatedBy !== 'user' && <details className="mt-3 text-sm"><summary className="cursor-pointer text-muted">Which record is behind which sentence</summary><ul className="mt-2 space-y-1.5 text-xs">{d.trace.map((x: any, i: number) => <li key={i} className="break-words">{x.text} <span className="text-muted">{x.refs.map((r: number) => `[${r}]`).join(' ')}</span></li>)}</ul></details>}
          </Card>
          <Card title="Versions">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ path: '/redraft', body: { useAi: false } })}><RefreshCw className="size-3.5" /> Write again from my records</Button>
              {d.type !== 'readme' && <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ path: '/redraft', body: { useAi: true } })}><Sparkles className="size-3.5" /> With AI</Button>}
            </div>
            {d.versions?.length > 0 && <ul className="mt-3 space-y-2 text-xs">{[...d.versions].reverse().map((v: any) => <li key={v.version} className="rounded-lg border border-line p-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-muted">Version {v.version}, until {fmtDateTime(v.at)}</span><Button size="sm" aria-label={`Restore version ${v.version}`} loading={act.isPending} onClick={() => act.mutate({ path: '/restore', body: { version: v.version } })}>Restore</Button></div><p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words">{v.text}</p></li>)}</ul>}
          </Card>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 text-sm">{asking ? <>Delete this text and its versions? <Button size="sm" variant="primary" loading={remove.isPending} onClick={() => remove.mutate(undefined)}>Yes, delete it</Button><Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Back</Button></> : <Button size="sm" variant="ghost" onClick={() => setAsking(true)}><Trash2 className="size-3.5" /> Delete</Button>}</div>
    </div>
  );
}

/** Texts about you and your projects that you publish yourself. */
export function ProfileTexts({ focus, start, onOpen }: { focus: string | null; start: { type?: string | null; subject?: string | null }; onOpen: (id: string | null) => void }) {
  const q = useApi<any[]>(['presence', 'list'], '/presence');
  if (focus) return <TextEditor key={focus} id={focus} onBack={() => onOpen(null)} />;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_2fr]">
      <NewText key={`${start.type}-${start.subject}`} start={start} onCreated={onOpen} />
      <Card title="Your texts">
        {q.isLoading ? <Loading /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !q.data!.length ? <Empty title="No texts yet" body="Choose one on the left. It is written from your confirmed records, and you decide what to change and where to publish it." /> : (
          <ul className="divide-y divide-line">{q.data!.map((d) => (
            <li key={d._id}><button className="flex w-full flex-wrap items-center justify-between gap-2 py-2.5 text-left hover:text-brand-2" onClick={() => onOpen(d._id)}>
              <span className="min-w-0 break-words text-sm font-medium">{PRESENCE_TYPES[d.type as PresenceType].label}{d.subject?.title && `: ${d.subject.title}`}</span>
              <span className="flex items-center gap-2 text-xs text-muted"><Badge tone={d.status === 'approved' ? 'green' : 'default'}>{d.status === 'approved' ? 'Approved' : 'Draft'}</Badge>version {d.version}, {fmtDateTime(d.updatedAt)}</span>
            </button></li>
          ))}</ul>
        )}
      </Card>
    </div>
  );
}
