'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useDeferredValue, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, LinkButton, Loading, Modal, Notice, PageHeader, Select, Split, Tabs, cn, table } from '@/components/ui';
import { api, download, qs } from '@/lib/api';
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABELS, LIBRARY_GROUPS, ago, fmtDate, plural, type LibraryGroup } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
const KEYS = [['library'], ['career-docs'], ['kb'], ['presence'], ['resume-versions'], ['resumes'], ['achievements']];
const TYPES = '.pdf,.docx,.txt,.md';
const ORIGIN: Record<string, string> = { generated: 'Made here', uploaded: 'Uploaded', written: 'Written here' };
const TONE = { private: 'default', assistant: 'default', public: 'blue' } as const;
const sizeOf = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
type Row = { kind: string; id: string; name: string; group: LibraryGroup; origin: string; version: number; versions: number; tags: string[]; size: number | null; updatedAt: string; status: string | null; usedIn: Array<{ label: string; href: string | null }>; access: { key: keyof typeof TONE; label: string }; found?: string | null };

/** "2 applications", or the one place it is used in. */
function usedText(u: Row['usedIn']): string {
  if (!u.length) return '—';
  if (u.every((x) => x.label.startsWith('Application'))) return plural(u.length, 'application');
  return u.length === 1 ? u[0].label : `${plural(u.length, 'place')}`;
}
const tagsOf = (s: string) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))];

function Upload({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ title: '', category: 'certificate', tags: '', index: true });
  const save = useAction(async () => {
    const fd = new FormData();
    fd.append('file', file!);
    const d = await api<any>(`/career-documents${qs({ category: f.category, title: f.title.trim() || undefined, index: String(f.index) })}`, { form: fd });
    if (tagsOf(f.tags).length) await api(`/career-documents/${d._id}`, { method: 'PATCH', body: { tags: tagsOf(f.tags) } });
    return d;
  }, { success: 'Stored on this computer', invalidate: KEYS, onSuccess: (d) => onDone(d._id) });
  return (
    <Modal open onClose={onClose} title="Upload a file">
      <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); if (file) save.mutate(undefined); }}>
        <Field label="File" hint="PDF, Word, text or Markdown, up to 25 MB"><Input type="file" accept={TYPES} className="py-1.5" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" hint="empty: the file name"><Input maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Kind"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{DOCUMENT_CATEGORY_LABELS[c]}</option>)}</Select></Field>
        </div>
        <Field label="Tags" hint="separate with commas"><Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.index} onChange={(e) => setF({ ...f, index: e.target.checked })} /> The assistant may look things up in it</label>
        <p className="text-xs text-muted">For a resume, use <Link href="/profile?tab=import" className={LINK}>Import a resume</Link>: it also fills your career profile.</p>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!file} loading={save.isPending}>Upload</Button></div>
      </form>
    </Modal>
  );
}

function Edit({ d, onClose }: { d: any; onClose: () => void }) {
  const [f, setF] = useState({ title: d.name as string, category: d.category as string, tags: d.tags.join(', ') as string, on: d.assistant.on as boolean });
  const save = useAction(() => api(`/career-documents/${d.id}`, { method: 'PATCH', body: { title: f.title.trim(), category: f.category, tags: tagsOf(f.tags), indexInKnowledgeBase: f.on } }), { success: 'Saved', invalidate: KEYS, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Edit details">
      <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); if (f.title.trim()) save.mutate(undefined); }}>
        <Field label="Title"><Input required maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Kind"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{DOCUMENT_CATEGORY_LABELS[c]}</option>)}</Select></Field>
        <Field label="Tags" hint="separate with commas"><Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
        {d.assistant.readable ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.on} onChange={(e) => setF({ ...f, on: e.target.checked })} /> The assistant may look things up in it</label> : <p className="text-[13px] text-soft">This file has no readable text, so the assistant cannot use it.</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!f.title.trim()} loading={save.isPending}>Save</Button></div>
      </form>
    </Modal>
  );
}

function Remove({ d, onClose, onDone }: { d: any; onClose: () => void; onDone: () => void }) {
  const remove = useAction(() => api(d.remove.path, { method: 'DELETE' }), { success: 'Deleted', invalidate: KEYS, onSuccess: onDone });
  return (
    <Modal open onClose={onClose} title={d.remove.path ? `Delete “${d.name}”?` : 'This file stays with its lead'}>
      <div className="space-y-3 text-sm">
        {d.remove.path ? (
          <>
            <p>It goes with {d.versions > 1 ? `all its ${d.versions} versions` : 'its text'}. This cannot be undone here; a backup you made before still has it.</p>
            {d.remove.warnings.length > 0 && <Notice tone="amber"><ul className="list-disc space-y-1 pl-4">{d.remove.warnings.map((w: string) => <li key={w}>{w}</li>)}</ul></Notice>}
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Keep it</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(undefined)}>Delete</Button></div>
          </>
        ) : <><p>{d.remove.why}</p><div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Close</Button><LinkButton href={d.open}>Open the lead</LinkButton></div></>}
      </div>
    </Modal>
  );
}

function Panel({ kind, id, onGone }: { kind: string; id: string; onGone: () => void }) {
  const [version, setVersion] = useState<number | null>(null);
  const [dialog, setDialog] = useState<'text' | 'history' | 'edit' | 'delete' | null>(null);
  const q = useApi<any>(['library', kind, id, version], `/library/${kind}/${id}${qs({ version: version ?? undefined })}`);
  const again = useAction((file: File) => { const fd = new FormData(); fd.append('file', file); return api<any>(`/career-documents/${id}/versions`, { form: fd }); }, { success: (r) => `Saved as version ${r.version}. The file before is kept.`, invalidate: KEYS, onSuccess: () => setVersion(null) });
  const get = (path: string, name: string) => download(path, name).catch((e: Error) => toast.error(e.message));
  if (q.isLoading) return <Card><Loading rows={5} /></Card>;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const main = d.downloads[0];
  return (
    <section aria-label="File" className="rounded-card border border-line bg-panel p-5">
      {d.text ? <div className="relative h-64 rounded-btn border border-line bg-head hover:border-brand/50">
        <div aria-hidden="true" className="h-full overflow-hidden whitespace-pre-wrap break-words p-4 text-[11px] leading-relaxed text-soft [mask-image:linear-gradient(#000_80%,transparent)]">{d.text.slice(0, 1800)}</div>
        <button type="button" onClick={() => setDialog('text')} aria-label="Read the whole text" className="absolute inset-0 rounded-btn" />
      </div> : <div className="grid h-32 place-items-center rounded-btn border border-line bg-head px-4 text-center text-[13px] text-soft">No readable text in this file. Download it to see it.</div>}
      <h2 className="mt-3.5 break-words text-[17px] font-bold">{d.name}</h2>
      {d.shown !== d.version && <div className="mt-2"><Notice tone="amber">You see version {d.shown} of {d.version}. <button type="button" className="font-semibold underline" onClick={() => setVersion(null)}>Show the newest</button></Notice></div>}
      <dl className="mt-2.5 space-y-1.5 text-[13px] text-text [&_dt]:inline [&_dt]:text-soft [&_dd]:inline">
        <div><dt>Made from: </dt><dd>{d.madeFrom.length ? d.madeFrom.map((x: any, i: number) => <span key={i}>{i > 0 && ' + '}{x.href ? <Link href={x.href} className={LINK}>{x.label}</Link> : x.label}</span>) : 'not recorded'}</dd></div>
        <div><dt>Stored at: </dt><dd className="break-all">{d.storedAt}</dd></div>
        <div><dt>Versions: </dt><dd>{d.history.length ? [...d.history].slice(0, 4).reverse().map((v: any) => `v${v.version} (${fmtDate(v.at)})`).join(', ') : `v${d.version}`}</dd></div>
        <div><dt>Used in: </dt><dd>{d.usedIn.length ? d.usedIn.map((x: any, i: number) => <span key={i}>{i > 0 && ', '}{x.href ? <Link href={x.href} className={LINK}>{x.label}</Link> : x.label}</span>) : 'nothing yet'}</dd></div>
        <div><dt>Access: </dt><dd>{d.access.label}</dd></div>
      </dl>
      <p className="mt-2.5 text-[13px] text-soft">{['resume', 'cv', 'letter'].includes(kind) ? 'Old versions are kept: each application keeps the exact file it sent.' : 'Old versions are kept.'} Files on this computer are not encrypted by CareerOS; your backups are.</p>
      <div className="mt-3.5 flex flex-wrap gap-2">
        {main && d.shown === d.version && <Button size="sm" onClick={() => get(main.path, d.fileName ?? d.name)}>Download{d.downloads.length > 1 ? ` ${main.label}` : ''}</Button>}
        {d.shown === d.version && d.downloads.slice(1).map((x: any) => <Button key={x.label} size="sm" onClick={() => get(x.path, d.name)}>{x.label}</Button>)}
        <Button size="sm" onClick={() => setDialog('history')}>History</Button>
        {d.open && <LinkButton size="sm" href={d.open}>Open</LinkButton>}
        {kind === 'upload' && <><Button size="sm" onClick={() => setDialog('edit')}>Edit</Button><label className={cn('inline-flex h-8.5 cursor-pointer items-center rounded-btn border border-line-strong bg-panel px-3 text-[13px] font-semibold hover:bg-panel-2 focus-within:outline-2 focus-within:outline-brand', again.isPending && 'pointer-events-none opacity-50')}>New version<input type="file" aria-label={`New version of ${d.name}`} accept={TYPES} className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) again.mutate(file); }} /></label></>}
        <Button size="sm" onClick={() => setDialog('delete')}>Delete…</Button>
      </div>
      <Modal open={dialog === 'text'} onClose={() => setDialog(null)} title={d.name} wide><p className="whitespace-pre-wrap break-words text-sm">{d.text}</p>{d.cut && <p className="mt-3 text-xs text-muted">The text goes on. Download the file to read all of it.</p>}</Modal>
      <Modal open={dialog === 'history'} onClose={() => setDialog(null)} title="History" wide>
        <ul className="divide-y divide-line-soft">{d.history.map((v: any) => (
          <li key={v.version} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
            <span className="min-w-0"><span className="font-semibold">Version {v.version}</span>{v.current && <Badge tone="green" className="ml-2">Newest</Badge>}<span className="block text-xs text-muted">{fmtDate(v.at)}{v.note && ` · ${v.note}`}</span></span>
            <span className="flex gap-2">{v.version !== d.shown && <Button size="sm" aria-label={`Show version ${v.version}`} onClick={() => { setVersion(v.current ? null : v.version); setDialog(null); }}>Show</Button>}{v.file && <Button size="sm" aria-label={`Download version ${v.version}`} onClick={() => get(v.file, d.fileName ?? d.name)}>Download</Button>}</span>
          </li>
        ))}</ul>
      </Modal>
      {dialog === 'edit' && <Edit d={d} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <Remove d={d} onClose={() => setDialog(null)} onDone={onGone} />}
    </section>
  );
}

function Library() {
  const params = useSearchParams();
  const router = useRouter();
  const [text, setText] = useState('');
  const search = useDeferredValue(text.trim());
  const [group, setGroup] = useState<'all' | LibraryGroup>('all');
  const [uploading, setUploading] = useState(false);
  const q = useApi<{ rows: Row[]; groups: Record<LibraryGroup, number>; total: number }>(['library', 'list', search], `/library${qs({ q: search || undefined })}`);
  const [kind, id] = (params.get('open') ?? '').split(':');
  const go = (open?: string) => router.replace(open ? `/documents?open=${open}` : '/documents', { scroll: false });
  // The last answer stays on the page while the next search runs.
  const [seen, setSeen] = useState(q.data);
  useEffect(() => { if (q.data) setSeen(q.data); }, [q.data]);
  const data = q.data ?? seen;
  const rows = (data?.rows ?? []).filter((r) => group === 'all' || r.group === group);
  const groups = (Object.keys(LIBRARY_GROUPS) as LibraryGroup[]).filter((g) => data?.groups[g]);
  const pick = id ? { kind, id } : rows[0];
  return (
    <>
      <PageHeader title="Documents" subtitle="Every career file, versioned and stored on this computer. Nothing here is public unless you share it." actions={<><label className="relative block w-full sm:w-60"><span className="sr-only">Search files and text</span><Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted" /><Input type="search" className="pl-9" placeholder="Search files and text" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} /></label><Button variant="primary" onClick={() => setUploading(true)}>Upload</Button></>} />
      {q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !data ? <Loading rows={6} /> : !data.total ? (
        <Empty title="No files yet" body="Resumes, letters and texts made in CareerOS appear here by themselves. You can also upload certificates, references and other files." action={<Button variant="primary" onClick={() => setUploading(true)}>Upload a file</Button>} />
      ) : (
        <div className="space-y-5">
          <Tabs label="Kind of file" value={group} onChange={setGroup} items={[{ value: 'all' as const, label: 'All files', count: data.total }, ...groups.map((g) => ({ value: g, label: LIBRARY_GROUPS[g], count: data.groups[g] }))]} />
          <Split
            side
            open={!!id}
            onBack={() => go()}
            back="All files"
            detail={pick ? <Panel key={`${pick.kind}:${pick.id}`} kind={pick.kind} id={pick.id} onGone={() => go()} /> : null}
            list={rows.length ? (
              <div className={cn(table.wrap, q.isFetching && 'opacity-70')}>
                <table className={table.table}>
                  <thead><tr>{['Name', 'Version', 'Tags', 'Used in', 'Access'].map((h, i) => <th key={h} scope="col" className={cn(table.th, [2, 3].includes(i) && 'max-md:hidden')}>{h}</th>)}</tr></thead>
                  <tbody>
                    {rows.map((r) => {
                      const on = pick?.kind === r.kind && pick.id === r.id;
                      return (
                        <tr key={`${r.kind}:${r.id}`} className={cn(table.row, on && 'bg-brand-soft/50')}>
                          <th scope="row" className={cn(table.td, 'min-w-44 text-left font-normal')}>
                            <button type="button" aria-pressed={on} onClick={() => go(`${r.kind}:${r.id}`)} className="break-words text-left font-semibold hover:text-brand-2">{r.name}</button>
                            <span className="block text-xs text-muted">{[ORIGIN[r.origin] ?? r.origin, ago(r.updatedAt), r.size && sizeOf(r.size)].filter(Boolean).join(' · ')}</span>
                            {r.found && <span className="mt-0.5 line-clamp-2 text-xs text-soft">“{r.found}”</span>}
                          </th>
                          <td className={cn(table.td, 'whitespace-nowrap')}>v{r.version}{r.versions > 1 && ` of ${r.versions}`}{r.status && <span className="block text-xs text-muted">{r.status}</span>}</td>
                          <td className={cn(table.td, 'max-md:hidden')}><span className="flex flex-wrap gap-1">{(r.tags.length ? r.tags : [LIBRARY_GROUPS[r.group]]).slice(0, 3).map((t) => <Badge key={t}>{t}</Badge>)}</span></td>
                          <td className={cn(table.td, 'max-w-48 break-words text-[13px] max-md:hidden')}>{usedText(r.usedIn)}</td>
                          <td className={table.td}><Badge tone={TONE[r.access.key]} className="max-md:whitespace-normal max-md:rounded-lg">{r.access.label}</Badge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <Empty title={search ? `Nothing found for “${search}”` : 'No file of this kind'} body={search ? 'The search looks at names, tags and the text inside each file.' : undefined} />}
          />
        </div>
      )}
      {uploading && <Upload onClose={() => setUploading(false)} onDone={(x) => { setUploading(false); setGroup('all'); setText(''); go(`upload:${x}`); }} />}
    </>
  );
}

export default function DocumentsPage() {
  return <Suspense><Library /></Suspense>;
}
