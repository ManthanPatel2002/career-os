'use client';

import { Download, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, Field, Input, Loading, Notice, PageHeader, Select } from '@/components/ui';
import { api, download } from '@/lib/api';
import { ago, fmtDate } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

function GitHub() {
  const status = useApi<any>(['gh-status'], '/github/status');
  const repos = useApi<any[]>(['gh-repos'], '/github/repos');
  const [username, setUsername] = useState('');
  const [token, setToken] = useState('');
  useEffect(() => {
    if (status.data?.username) setUsername(status.data.username);
  }, [status.data]);
  const inv = [['gh-status'], ['gh-repos'], ['items']];
  const saveSettings = useAction(() => api('/github/settings', { method: 'PUT', body: { username, token: token || undefined } }), { success: 'GitHub settings saved', invalidate: inv, onSuccess: () => setToken('') });
  const sync = useAction((includePrivate: boolean) => api('/github/sync', { body: { includePrivate } }), { success: (r: any) => `Synced ${r.synced} of ${r.total} repositories`, invalidate: inv });
  const include = useAction(({ id, include }: { id: string; include: boolean }) => api(`/github/repos/${id}/include`, { body: { include } }), { success: 'Updated', invalidate: inv });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="GitHub account">
        <div className="space-y-3">
          <Field label="Username"><Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="manthanpatel2002" /></Field>
          <Field label="Personal access token" hint={status.data?.tokenConfigured ? 'saved (encrypted) — leave blank to keep' : 'optional; read-only, for private repos'}>
            <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
          </Field>
          <div className="flex gap-2">
            <Button onClick={() => saveSettings.mutate(undefined)} disabled={!username} loading={saveSettings.isPending}>Save</Button>
            <Button variant="primary" onClick={() => sync.mutate(false)} disabled={!status.data?.username} loading={sync.isPending}><RefreshCw className="size-4" /> Sync public</Button>
            {status.data?.tokenConfigured && <Button onClick={() => sync.mutate(true)}>+ private</Button>}
          </div>
          <p className="text-xs text-muted">{status.data?.repos ?? 0} repositories synced · {status.data?.included ?? 0} included in your profile. Skills are detected from languages and dependency manifests, then added as AI-extracted until you verify them.</p>
        </div>
      </Card>
      <div className="lg:col-span-2">
        <Card title="Repositories">
          {repos.isLoading ? <Loading /> : !repos.data?.length ? (
            <Empty title="No repositories synced" body="Save your GitHub username and press Sync. Your existing projects from the public repos are already in Career Profile → Projects." />
          ) : (
            <div className="space-y-2">
              {repos.data.map((r) => (
                <div key={r._id} className="rounded-lg border border-line bg-panel-2 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <a href={r.htmlUrl} target="_blank" rel="noopener noreferrer" className="font-medium hover:text-brand-2">{r.fullName}</a>
                      <div className="text-xs text-muted">{r.description ?? 'No description'} · pushed {ago(r.pushedAt)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.private && <Badge tone="amber">private</Badge>}
                      {r.fork && <Badge>fork</Badge>}
                      <Button size="sm" variant={r.included ? 'secondary' : 'primary'} onClick={() => include.mutate({ id: r._id, include: !r.included })}>{r.included ? 'Remove from profile' : 'Add to profile'}</Button>
                    </div>
                  </div>
                  {r.detectedSkills?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{r.detectedSkills.map((s: string) => <Badge key={s}>{s}</Badge>)}</div>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function DocumentsAndKnowledge() {
  const docs = useApi<any[]>(['career-docs'], '/career-documents');
  const kb = useApi<any[]>(['kb-stats'], '/knowledge/stats');
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState('certificate');
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<any[] | null>(null);
  const inv = [['career-docs'], ['kb-stats']];
  const upload = useAction(() => { const fd = new FormData(); fd.append('file', file!); return api(`/career-documents?category=${category}${title ? `&title=${encodeURIComponent(title)}` : ''}`, { form: fd }); }, { success: (r: any) => `Uploaded${r.chunks ? `, ${r.chunks} chunks indexed` : ''}`, invalidate: inv, onSuccess: () => { setFile(null); setTitle(''); } });
  const remove = useAction((id: string) => api(`/career-documents/${id}`, { method: 'DELETE' }), { success: 'Deleted', invalidate: inv });
  const reindex = useAction(() => api('/knowledge/reindex', { method: 'POST' }), { success: (r: any) => `Index rebuilt: ${r.total} chunks (${r.newChunks} new, ${r.removed} removed)`, invalidate: inv });
  const search = useAction(() => api('/knowledge/search', { body: { query, k: 6 } }), { onSuccess: (r: any) => setHits(r) });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Career documents" actions={<span className="text-xs text-muted">certificates, references, portfolio, interview notes</span>}>
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          <Input type="file" accept=".pdf,.docx,.txt,.md" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="py-1.5 sm:col-span-3" />
          <Input placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="certificate">Certificate</option>
            <option value="portfolio">Portfolio</option>
            <option value="reference">Reference</option>
            <option value="interview_material">Interview material</option>
            <option value="other">Other</option>
          </Select>
          <Button variant="primary" disabled={!file} onClick={() => upload.mutate(undefined)} loading={upload.isPending}><Upload className="size-4" /> Upload</Button>
        </div>
        {docs.data?.length ? (
          <ul className="divide-y divide-line text-sm">
            {docs.data.map((d) => (
              <li key={d._id} className="flex items-center justify-between gap-2 py-2">
                <div>
                  <div>{d.title}</div>
                  <div className="text-xs text-muted">{d.category} · {fmtDate(d.createdAt)} · {Math.round(d.size / 1024)} KB {d.indexInKnowledgeBase ? '· indexed' : ''}</div>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label="Download" onClick={() => download(`/career-documents/${d._id}/file`, d.fileName)}><Download className="size-3.5" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Delete" onClick={() => confirm('Delete this document and its file?') && remove.mutate(d._id)}><Trash2 className="size-3.5" /></Button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No documents uploaded.</p>}
      </Card>
      <Card title="Knowledge base (RAG)" actions={<Button size="sm" onClick={() => reindex.mutate(undefined)} loading={reindex.isPending}><RefreshCw className="size-3.5" /> Rebuild index</Button>}>
        <p className="mb-2 text-sm text-muted">The Career AI Assistant retrieves from: verified profile items, included GitHub repos, approved documents and uploads. {kb.data ? `${kb.data.reduce((a, r) => a + r.chunks, 0)} chunks indexed.` : ''}</p>
        {kb.data && kb.data.length > 0 && <div className="mb-3 flex flex-wrap gap-1">{kb.data.map((r) => <Badge key={r.sourceType + r.embeddingModel} title={r.embeddingModel}>{r.sourceType}: {r.chunks}</Badge>)}</div>}
        <div className="flex gap-2">
          <Input placeholder="Test a search, e.g. “RAG project with Qdrant”" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && query && search.mutate(undefined)} />
          <Button onClick={() => search.mutate(undefined)} disabled={!query}>Search</Button>
        </div>
        {hits && (
          <ul className="mt-3 space-y-2 text-sm">
            {hits.length ? hits.map((h) => (
              <li key={h.id} className="rounded-lg border border-line bg-panel-2 p-2">
                <div className="flex justify-between text-xs text-muted"><span>{h.sourceType} · {h.title}</span><span>{h.score.toFixed(3)}</span></div>
                <div className="line-clamp-3">{h.text}</div>
              </li>
            )) : <li className="text-muted">No results — rebuild the index first.</li>}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function Portfolio() {
  return (
    <>
      <PageHeader title="Portfolio & GitHub" subtitle="Evidence for your skills: repositories, documents and the searchable knowledge base." />
      <div className="mb-4"><Notice>Repositories become projects marked “AI-extracted”. Verify them in Career Profile before they count as verified evidence for matching.</Notice></div>
      <div className="space-y-4">
        <GitHub />
        <DocumentsAndKnowledge />
      </div>
    </>
  );
}
