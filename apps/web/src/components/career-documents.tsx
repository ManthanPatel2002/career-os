'use client';

import { Download, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api, download } from '@/lib/api';
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABELS, fmtDate } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Card, Input, Select } from './ui';

export function CareerDocuments() {
  const docs = useApi<any[]>(['career-docs'], '/career-documents');
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState('certificate');
  const [title, setTitle] = useState('');
  const inv = [['career-docs'], ['kb']];
  const upload = useAction(() => { const fd = new FormData(); fd.append('file', file!); return api(`/career-documents?category=${category}${title ? `&title=${encodeURIComponent(title)}` : ''}`, { form: fd }); }, { success: (r: any) => `Uploaded${r.chunks ? `, ${r.chunks} passages the assistant can look up` : ''}`, invalidate: inv, onSuccess: () => { setFile(null); setTitle(''); } });
  const newVersion = useAction((v: { id: string; file: File }) => { const fd = new FormData(); fd.append('file', v.file); return api<any>(`/career-documents/${v.id}/versions`, { form: fd }); }, { success: (r) => `Saved as version ${r.version}. The earlier file is kept.`, invalidate: inv });
  const remove = useAction((id: string) => api(`/career-documents/${id}`, { method: 'DELETE' }), { success: 'Deleted', invalidate: inv });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Career documents" actions={<Link href="/assistant?tab=knowledge" className="text-xs text-brand-2">Choose what the assistant can look up →</Link>}>
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          <Input type="file" accept=".pdf,.docx,.txt,.md" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="py-1.5 sm:col-span-3" />
          <Input placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{DOCUMENT_CATEGORY_LABELS[c]}</option>)}
          </Select>
          <Button variant="primary" disabled={!file} onClick={() => upload.mutate(undefined)} loading={upload.isPending}><Upload className="size-4" /> Upload</Button>
        </div>
        {docs.data?.length ? (
          <ul className="divide-y divide-line text-sm">
            {docs.data.map((d) => (
              <li key={d._id} className="flex items-center justify-between gap-2 py-2">
                <div>
                  <div>{d.title}</div>
                  <div className="text-xs text-muted">{DOCUMENT_CATEGORY_LABELS[d.category as 'other'] ?? d.category} · version {d.version ?? 1} · {fmtDate(d.createdAt)} · {Math.round(d.size / 1024)} KB {d.indexInKnowledgeBase ? '· indexed' : ''}{d.usedAsEvidence ? ` · evidence for ${d.usedAsEvidence} achievement${d.usedAsEvidence > 1 ? 's' : ''}` : ''}</div>
                  {d.previousVersions?.length > 0 && <div className="flex flex-wrap gap-2 text-xs">{d.previousVersions.map((v: any) => <button key={v.version} type="button" className="text-brand-2 hover:underline" onClick={() => download(`/career-documents/${d._id}/file?version=${v.version}`, v.fileName)}>version {v.version}</button>)}</div>}
                </div>
                <div className="flex gap-1">
                  <label className="cursor-pointer rounded-lg px-2 py-1 text-xs text-muted hover:bg-panel-2 hover:text-text">New version<input type="file" aria-label={`New version of ${d.title}`} accept=".pdf,.docx,.txt,.md" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) newVersion.mutate({ id: d._id, file }); }} /></label>
                  <Button size="sm" variant="ghost" aria-label="Download" onClick={() => download(`/career-documents/${d._id}/file`, d.fileName)}><Download className="size-3.5" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Delete" onClick={() => confirm(d.usedAsEvidence ? `Delete this document and all its versions? It is evidence for ${d.usedAsEvidence} achievement(s), which will need new proof.` : 'Delete this document and all its versions?') && remove.mutate(d._id)}><Trash2 className="size-3.5" /></Button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No documents uploaded.</p>}
      </Card>
    </div>
  );
}
