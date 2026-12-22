'use client';

import { FileUp, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { api, qs } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Input, Select } from './ui';

export interface EvidenceLink { kind: string; id?: string | null; url?: string | null; label?: string | null; found?: boolean }
/** What the API accepts: without the looked-up state. */
export const linkInput = ({ kind, id, url, label }: EvidenceLink) => ({ kind, id: id ?? null, url: url ?? null, label: label ?? null });
const KIND: Record<string, string> = { document: 'document', github: 'repository', email: 'email', link: 'page', experience: 'role', project: 'project', certification: 'certificate', achievement: 'achievement' };
const FILES = /\.(pdf|docx|txt|md)$/i;

/** Links to your own records or a web page, numbered so other fields can point at them. A file goes to your documents and is linked at once. */
export function EvidenceLinks({ refs, onAdd, onRemove, exclude }: { refs: EvidenceLink[]; onAdd: (r: EvidenceLink) => void; onRemove: (i: number) => void; /** The record being edited: it cannot prove itself. */ exclude?: string }) {
  const [open, setOpen] = useState<'page' | 'email' | 'record' | null>(null);
  const [link, setLink] = useState('');
  const [wrong, setWrong] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const options = useApi<Array<{ kind: string; id: string; label: string }>>(['evidence-options'], '/evidence/options');
  const free = useMemo(() => (options.data ?? []).filter((o) => o.id !== exclude && !refs.some((r) => r.kind === o.kind && r.id === o.id)), [options.data, refs, exclude]);
  const emails = free.filter((o) => o.kind === 'email');
  const records = free.filter((o) => o.kind !== 'email');
  const upload = useAction((f: File) => { const fd = new FormData(); fd.append('file', f); return api<any>(`/career-documents${qs({ category: 'other', title: f.name.replace(/\.[^.]+$/, '').slice(0, 120) })}`, { form: fd }); }, {
    success: 'Saved in your documents and linked', invalidate: [['evidence-options'], ['career-docs']], onSuccess: (d) => onAdd({ kind: 'document', id: d._id, label: d.title, found: true }),
  });
  const pick = (f?: File | null) => {
    if (!f) return;
    const bad = !FILES.test(f.name) ? 'Choose a PDF, DOCX, TXT or MD file. For a picture, upload it to a page of yours and link that page.' : '';
    setWrong(bad);
    if (!bad) upload.mutate(f);
  };
  const choose = (list: typeof free, v: string) => { const o = list.find((x) => `${x.kind}:${x.id}` === v); if (o) { onAdd({ ...o, found: true }); setOpen(null); } };
  const tab = (k: 'page' | 'email' | 'record', label: string) => <Button size="sm" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>{label}</Button>;
  return (
    <div>
      {refs.length > 0 && (
        <ul className="mb-2 space-y-1">
          {refs.map((r, i) => (
            <li key={`${r.kind}${r.id ?? r.url}`} className="flex items-center justify-between gap-2 rounded-btn border border-line px-2.5 py-1.5 text-[13px]">
              <span className="min-w-0 truncate">{i + 1}. {r.label ?? r.url ?? KIND[r.kind] ?? r.kind}{r.found === false ? ' (deleted)' : ''} <span className="text-muted">{KIND[r.kind] ?? r.kind}</span></span>
              <button type="button" aria-label={`Remove evidence ${i + 1}`} onClick={() => onRemove(i)}><X className="size-3.5 text-muted" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={upload.isPending} onClick={() => file.current?.click()}><FileUp className="size-3.5" /> Upload file</Button>
        <input ref={file} type="file" accept=".pdf,.docx,.txt,.md" className="sr-only" tabIndex={-1} aria-label="Evidence file" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        {tab('page', 'Link page, PR or commit')}
        {tab('email', 'Link email')}
        {tab('record', 'Link a record')}
      </div>
      {wrong && <p className="mt-2 text-xs text-accent">{wrong}</p>}
      {open === 'page' && (
        <div className="mt-2 flex gap-2">
          <Input autoFocus aria-label="Link a page" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
          <Button disabled={!/^https:\/\/\S+\.\S+/i.test(link.trim())} onClick={() => { onAdd({ kind: 'link', url: link.trim(), label: link.trim(), found: true }); setLink(''); setOpen(null); }}>Add</Button>
        </div>
      )}
      {open === 'email' && (emails.length ? (
        <Select autoFocus className="mt-2 w-full" aria-label="Link an email" value="" onChange={(e) => choose(emails, e.target.value)}>
          <option value="">Choose an email…</option>
          {emails.map((o) => <option key={o.id} value={`${o.kind}:${o.id}`}>{o.label.replace(/^Email /, '')}</option>)}
        </Select>
      ) : <p className="mt-2 text-xs text-muted">No emails here yet. CareerOS lists the emails it sent for you, and answers when reading Gmail is switched on. You can also save an email as PDF and upload it.</p>)}
      {open === 'record' && (records.length ? (
        <Select autoFocus className="mt-2 w-full" aria-label="Link a record" value="" onChange={(e) => choose(records, e.target.value)}>
          <option value="">Choose a document, repository or profile entry…</option>
          {records.map((o) => <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>{o.label} ({KIND[o.kind] ?? o.kind})</option>)}
        </Select>
      ) : <p className="mt-2 text-xs text-muted">Nothing to link yet. Confirm an entry in your profile, or upload a file.</p>)}
    </div>
  );
}
