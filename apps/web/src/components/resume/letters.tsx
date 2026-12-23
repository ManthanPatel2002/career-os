'use client';

import { CheckCircle2, Copy, Download } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { api, download } from '@/lib/api';
import { LETTER_TONES, fmtDateTime, letterTone, plural, type LetterTone } from '@/lib/constants';
import { useDraft } from '@/lib/draft';
import { useAction, useApi } from '@/lib/hooks';
import { JobPicker } from '@/components/job-picker';
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal, Notice, Segmented, Select, Textarea, cn } from '@/components/ui';
import { DownloadHistory } from './downloads';
import { useStudio } from './start';

const TONES = Object.entries(LETTER_TONES).map(([value, label]) => ({ value: value as LetterTone, label }));
const by = (g?: string | null) => (!g ? 'written by you' : g.startsWith('llm:') ? 'AI draft' : 'from fixed sentences');

function ResumeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const s = useStudio();
  return <Field label="Goes with this resume" hint="its roles and projects are used"><Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">My whole profile</option>{value && !s.data?.versions.some((r) => r.id === value) && <option value={value}>{s.data ? 'A resume that was deleted' : '…'}</option>}{s.data?.versions.filter((r) => !r.archived || r.id === value).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>;
}

/** A new letter for a saved job. */
export function NewLetter({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [tone, setTone] = useState<LetterTone>('professional');
  const [resume, setResume] = useState('');
  const make = useAction((jobId: string) => api('/application-documents/cover-letter', { body: { jobId, tone, baseResumeVersionId: resume || null } }), { success: 'Letter drafted', invalidate: [['app-docs']], onSuccess: (d: any) => { onClose(); router.push(`/resume-studio?doc=${d._id}`); } });
  return (
    <JobPicker title="Write a letter for which job?" onClose={onClose} pending={make.isPending} onPick={(jobId: string) => make.mutate(jobId)} extra={
      <div className="mb-3 space-y-3">
        <div><div className="mb-1.5 text-[13px] font-semibold">Tone</div><Segmented label="Tone" value={tone} onChange={setTone} items={TONES} /></div>
        <ResumeSelect value={resume} onChange={setResume} />
      </div>
    } />
  );
}

function Letter({ d, onGone }: { d: any; onGone: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const isLetter = d.type === 'cover_letter';
  const [typed, setContent, saved] = useDraft<any, any>(d, (x) => x.content, d._id);
  const content = typed ?? '';
  const changed = JSON.stringify(content) !== JSON.stringify(d.content);
  const [tone, setTone] = useState<LetterTone>(letterTone(d.tone));
  const [resume, setResume] = useState<string>(d.resumeId ?? '');
  const [ask, setAsk] = useState<'' | 'rewrite' | 'delete' | 'versions'>('');
  const [busy, setBusy] = useState('');
  const apps = useApi<any>(['applications', 'for-letter'], '/applications');
  const inv = [['app-docs'], ['app-doc', d._id], ['applications']];
  /** Another text takes the place of the one on the screen. */
  const take = (t: unknown) => { setContent(t); saved(t); };
  const save = useAction((v: { content: any; applicationId?: string | null }) => api(`/application-documents/${d._id}`, { method: 'PUT', body: v }), { success: 'Saved', invalidate: inv, onSuccess: (_, v) => { saved(v.content); setAsk(''); } });
  const approve = useAction(async () => { if (changed) { await api(`/application-documents/${d._id}`, { method: 'PUT', body: { content } }); saved(content); } return api(`/application-documents/${d._id}/approve`, { method: 'POST' }); }, { success: 'Approved', invalidate: inv });
  const rewrite = useAction(() => api(`/application-documents/${d._id}/rewrite`, { body: { tone, resumeId: resume || null } }), { success: 'Written again. The text before is kept.', invalidate: inv, onSuccess: (r: any) => { take(r.content); setAsk(''); } });
  const copy = useAction(() => api(`/application-documents/${d._id}/copy`, { method: 'POST' }), { success: 'Copy made', invalidate: inv, onSuccess: (r: any) => router.push(`/resume-studio?doc=${r._id}`) });
  const remove = useAction(() => api(`/application-documents/${d._id}`, { method: 'DELETE' }), { success: 'Deleted', invalidate: [['app-docs']], onSuccess: onGone });
  const file = async (f: 'pdf' | 'docx') => { setBusy(f); await download(`/application-documents/${d._id}/export?format=${f}`, `letter.${f}`).catch((e) => toast.error(e.message)); setBusy(''); void qc.invalidateQueries({ queryKey: ['resume-exports'] }); };
  const rows: any[] = Array.isArray(apps.data) ? apps.data : (apps.data?.items ?? []);
  const older: any[] = [...(d.previousVersions ?? [])].reverse();
  const locked = !!d.sent;
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 flex-1 basis-60 break-words text-base font-bold">{d.title}</h2>
          <Badge tone={locked ? 'blue' : d.status === 'approved' ? 'green' : 'amber'}>{locked ? 'Sent' : d.status === 'approved' ? 'Approved' : 'Draft'}</Badge>
          <Badge>{by(d.generatedBy)}</Badge>
        </div>
        <div className="space-y-3">
          {locked && <Notice>Sent with <Link className="font-semibold underline" href={`/applications/${d.sent.applicationId}`}>{[d.sent.title, d.sent.company].filter(Boolean).join(', ')}</Link> on {fmtDateTime(d.sent.at)}. It stays as it was sent. <button type="button" className="font-semibold underline" onClick={() => copy.mutate(undefined)}>Make a copy to change it</button></Notice>}
          {d.notice && <Notice tone="amber">{d.notice}</Notice>}
          {d.groundingIssues?.length > 0 && <Notice tone="amber"><div className="mb-1 font-medium">Look at this before you approve:</div><ul className="list-disc pl-5 text-[13px]">{d.groundingIssues.map((i: any, k: number) => <li key={k}>{i.message}</li>)}</ul></Notice>}
          {typeof content === 'string' ? (
            <Textarea aria-label="Text of the letter" rows={22} readOnly={locked} value={content} onChange={(e) => setContent(e.target.value)} className="font-[inherit] leading-relaxed" />
          ) : (
            Object.entries(content ?? {}).map(([k, val]) => <Field key={k} label={k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase())}><Textarea rows={4} readOnly={locked} value={String(val)} onChange={(e) => setContent({ ...content, [k]: e.target.value })} /></Field>)
          )}
          {!locked && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => approve.mutate(undefined)} loading={approve.isPending} disabled={d.status === 'approved' && !changed}><CheckCircle2 className="size-4" /> Approve</Button>
              <Button onClick={() => save.mutate({ content })} loading={save.isPending} disabled={!changed}>Save edit</Button>
              <span role="status" className="text-[13px] text-muted">{changed ? 'Not saved yet' : ''}</span>
              <button type="button" className="ml-auto text-[13px] font-semibold text-accent hover:underline" onClick={() => setAsk('delete')}>Delete</button>
            </div>
          )}
        </div>
      </Card>
      <div className="min-w-0 space-y-4">
        {isLetter && d.jobId && !locked && (
          <Card title="Write it again">
            <div className="space-y-3">
              <div role="radiogroup" aria-label="Tone" className="grid grid-cols-2 gap-1.5">{TONES.map((t) => <button key={t.value} type="button" role="radio" aria-checked={tone === t.value} onClick={() => setTone(t.value)} className={cn('min-h-9 rounded-btn border px-2 text-[13px] font-semibold', tone === t.value ? 'border-brand bg-brand-soft text-brand-2' : 'border-line-strong hover:bg-panel-2')}>{t.label}</button>)}</div>
              <ResumeSelect value={resume} onChange={setResume} />
              <Button className="w-full" loading={rewrite.isPending} onClick={() => (changed ? setAsk('rewrite') : rewrite.mutate(undefined))}>Write in this tone</Button>
              <p className="text-xs text-muted">Only facts that you confirmed are used. The present text is kept.</p>
            </div>
          </Card>
        )}
        <Card title="Files">
          {isLetter && <div className="mb-3 flex flex-wrap gap-2"><Button size="sm" disabled={changed} loading={busy === 'pdf'} onClick={() => void file('pdf')}><Download className="size-3.5" /> PDF</Button><Button size="sm" disabled={changed} loading={busy === 'docx'} onClick={() => void file('docx')}><Download className="size-3.5" /> Word</Button></div>}
          {isLetter && changed && <p className="mb-2 text-xs text-muted">Save the text first.</p>}
          <Button size="sm" onClick={() => void navigator.clipboard.writeText(typeof content === 'string' ? content : Object.values(content).join('\n\n')).then(() => toast.success('Copied'), () => toast.error('Could not copy'))}><Copy className="size-3.5" /> Copy text</Button>
          {isLetter && <div className="mt-3 border-t border-line-soft pt-2"><DownloadHistory query={`documentId=${d._id}`} /></div>}
        </Card>
        <Card title="Kept with">
          <Select aria-label="Application" disabled={locked || changed || save.isPending} value={d.applicationId ?? ''} onChange={(e) => save.mutate({ content: d.content, applicationId: e.target.value || null })}>
            <option value="">No application</option>
            {rows.map((a) => <option key={a._id} value={a._id}>{[a.title, a.company].filter(Boolean).join(', ')}</option>)}
          </Select>
          {d.applicationId && <Link className="mt-2 inline-block text-[13px] font-semibold text-brand-2 hover:underline" href={`/applications/${d.applicationId}`}>Open the application</Link>}
        </Card>
        {older.length > 0 && <button type="button" className="text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => setAsk('versions')}>{plural(older.length, 'earlier text')}</button>}
      </div>
      {ask === 'rewrite' && <Modal open title="Write it again?" onClose={() => setAsk('')}><p className="text-sm">What you typed is not saved yet and would be lost.</p><div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={() => setAsk('')}>Go back</Button><Button variant="primary" loading={rewrite.isPending} onClick={() => rewrite.mutate(undefined)}>Write it again</Button></div></Modal>}
      {ask === 'delete' && <Modal open title="Delete this text?" onClose={() => setAsk('')}><p className="text-sm">“{d.title}” and its earlier texts are deleted.</p><div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={() => setAsk('')}>Keep it</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(undefined)}>Delete</Button></div></Modal>}
      {ask === 'versions' && (
        <Modal open wide title="Earlier texts" onClose={() => setAsk('')}>
          <ul className="space-y-3">{older.map((v, i) => (
            <li key={i} className="rounded-xl border border-line p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted"><span>{fmtDateTime(v.at)}{v.tone ? ` · ${LETTER_TONES[letterTone(v.tone)]}` : ''}</span>{!locked && <Button size="sm" loading={save.isPending} onClick={() => save.mutate({ content: v.content }, { onSuccess: () => take(v.content) })}>Bring this back</Button>}</div>
              <p className="max-h-56 overflow-auto whitespace-pre-wrap break-words text-sm" tabIndex={0}>{typeof v.content === 'string' ? v.content : Object.values(v.content ?? {}).join('\n\n')}</p>
            </li>
          ))}</ul>
        </Modal>
      )}
    </div>
  );
}

/** Letters and answers: all of them, and one open for editing. */
export function Letters({ focus }: { focus?: string | null }) {
  const router = useRouter();
  const list = useApi<any[]>(['app-docs'], '/application-documents');
  const sel = focus ?? null;
  const doc = useApi<any>(['app-doc', sel], sel ? `/application-documents/${sel}` : null);
  const [making, setMaking] = useState(false);
  const dialog = making && <NewLetter onClose={() => setMaking(false)} />;
  if (list.isError) return <ErrorBox error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading />;
  const add = <Button variant="primary" size="sm" onClick={() => setMaking(true)}>New letter</Button>;
  if (!list.data.length) return <><Empty title="No cover letters or answers yet" body="A letter is drafted from your confirmed facts for one saved job. You change it and approve it." action={add} />{dialog}</>;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
      <Card title="Letters and answers" actions={add} className={cn(sel && 'max-lg:order-2')}>
        <ul className="max-h-[60vh] space-y-1 overflow-auto">
          {list.data.map((x) => (
            <li key={x._id}>
              <Link href={`/resume-studio?doc=${x._id}`} scroll={false} aria-current={sel === x._id ? 'true' : undefined} className={cn('block rounded-lg px-2 py-1.5 text-sm', sel === x._id ? 'bg-brand-soft text-brand-2' : 'hover:bg-panel-2')}>
                <span className="line-clamp-2 break-words">{x.title}</span>
                <span className="block text-xs text-muted">{x.type === 'cover_letter' ? (x.tone ? LETTER_TONES[letterTone(x.tone)] : 'Letter') : 'Answers'} · {x.status === 'approved' ? 'approved' : 'draft'} · {fmtDateTime(x.updatedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <div className="min-w-0">
        {!sel ? <p className="text-sm text-muted">Choose a letter from the list.</p> : doc.isError ? <ErrorBox error={doc.error} retry={() => doc.refetch()} /> : !doc.data ? <Loading rows={8} /> : <Letter key={doc.data._id} d={doc.data} onGone={() => router.push('/resume-studio?tab=docs')} />}
      </div>
      {dialog}
    </div>
  );
}
