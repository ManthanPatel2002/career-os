'use client';

import { Download, ExternalLink, GitPullRequest, RefreshCw, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApprovalDialog } from '@/components/approval';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { api, download } from '@/lib/api';
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABELS, fmtDate } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const STATUS_TONE: Record<string, any> = { draft: 'default', reviewed: 'brand', pr_requested: 'amber', pr_open: 'amber', published: 'green' };
const STATUS_LABEL: Record<string, string> = { draft: 'draft', reviewed: 'reviewed', pr_requested: 'awaiting approval', pr_open: 'pull request open', published: 'published' };

function PublishTarget() {
  const s = useApi<any>(['portfolio-settings'], '/portfolio/settings');
  const [f, setF] = useState({ repo: '', branch: '', path: 'data/projects.json', format: 'json' });
  const [check, setCheck] = useState<any>(null);
  useEffect(() => {
    if (s.data?.repo) setF({ repo: s.data.repo, branch: s.data.branch ?? '', path: s.data.path, format: s.data.format });
  }, [s.data]);
  const save = useAction(() => api('/portfolio/settings', { method: 'PUT', body: { ...f, branch: f.branch || null } }), { success: 'Saved', invalidate: [['portfolio-settings']], onSuccess: () => setCheck(null) });
  const test = useAction(() => api<any>('/portfolio/target'), { onSuccess: setCheck });
  return (
    <Card title="Where entries are published">
      <div className="space-y-3">
        <p className="text-xs text-muted">CareerOS proposes changes to one file in your portfolio repository as a pull request. You review and merge it on GitHub. CareerOS never merges and never pushes to your main branch.</p>
        <Field label="Repository" hint="owner/name"><Input value={f.repo} onChange={(e) => setF({ ...f, repo: e.target.value })} placeholder="your-username/portfolio" /></Field>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Base branch" hint="blank = default branch"><Input value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })} /></Field>
          <Field label="Format">
            <Select value={f.format} onChange={(e) => setF({ ...f, format: e.target.value, path: e.target.value === 'json' ? f.path.replace(/\.(md|mdx|markdown)$/, '.json') : f.path.replace(/\.json$/, '.md') })}>
              <option value="json">JSON list</option>
              <option value="markdown">Markdown section</option>
            </Select>
          </Field>
        </div>
        <Field label="File path" hint={f.format === 'json' ? 'a JSON list, or an object with a "projects" list; other entries are kept' : 'only the block between CareerOS markers is changed'}><Input value={f.path} onChange={(e) => setF({ ...f, path: e.target.value })} /></Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!f.repo || !f.path} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button>
          <Button disabled={!s.data?.repo} loading={test.isPending} onClick={() => test.mutate(undefined)}>Check access</Button>
        </div>
        {check && (check.ok ? <Notice>Ready: CareerOS can open pull requests on {check.repo} against {check.branch}.</Notice> : <Notice tone="amber">{check.reason}{/token/i.test(check.reason) && <> <Link className="underline" href="/github">Open GitHub settings</Link></>}</Notice>)}
        {!s.data?.tokenConfigured && <p className="text-xs text-muted">No GitHub token saved yet. Publishing needs one with Contents and Pull requests write access to this repository only (a fine-grained token). Save it on the <Link className="underline" href="/github">GitHub</Link> page.</p>}
      </div>
    </Card>
  );
}

function linesToLinks(t: string) {
  return t.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [label, ...rest] = l.split('|'); return { label: label.trim(), url: rest.join('|').trim() }; });
}

function EntryEditor({ item, onClose }: { item: any; onClose: () => void }) {
  const locked = ['pr_requested', 'pr_open'].includes(item.status);
  const [f, setF] = useState({ title: item.title, summary: item.summary ?? '', highlights: (item.highlights ?? []).join('\n'), techStack: (item.techStack ?? []).join(', '), links: (item.links ?? []).map((l: any) => `${l.label} | ${l.url}`).join('\n') });
  const [issues, setIssues] = useState<any[]>(item.issues ?? []);
  const inv = [['portfolio-items']];
  const save = useAction(() => api<any>(`/portfolio/items/${item._id}`, { method: 'PATCH', body: { title: f.title, summary: f.summary, highlights: f.highlights.split('\n').map((x: string) => x.trim()).filter(Boolean), techStack: f.techStack.split(',').map((x: string) => x.trim()).filter(Boolean), links: linesToLinks(f.links) } }), { success: 'Saved', invalidate: inv, onSuccess: (r) => setIssues(r.issues ?? []) });
  const review = useAction(() => api(`/portfolio/items/${item._id}/review`, { method: 'POST' }), { success: 'Marked as reviewed', invalidate: inv, onSuccess: onClose });
  const archive = useAction(() => api(`/portfolio/items/${item._id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: inv, onSuccess: onClose });
  const errors = issues.filter((i) => i.level === 'error');
  return (
    <Modal open onClose={onClose} title={item.title} wide>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status] ?? item.status}</Badge>
          <span>Built from {item.sourceType === 'profile' ? 'a verified profile project' : item.repoFullName}. Only facts from there are allowed.</span>
        </div>
        {locked && <Notice tone="amber">Locked while it is {STATUS_LABEL[item.status]}. {item.prUrl && <a className="underline" href={item.prUrl} target="_blank" rel="noopener noreferrer">Open the pull request</a>}</Notice>}
        <Field label="Title"><Input value={f.title} disabled={locked} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Summary"><Textarea rows={3} value={f.summary} disabled={locked} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
        <Field label="Highlights" hint="one per line; no numbers the repository or profile does not show. If your site gives each highlight a title, write: Title: description"><Textarea rows={4} value={f.highlights} disabled={locked} onChange={(e) => setF({ ...f, highlights: e.target.value })} /></Field>
        <Field label="Tech stack" hint="comma separated"><Input value={f.techStack} disabled={locked} onChange={(e) => setF({ ...f, techStack: e.target.value })} /></Field>
        <Field label="Links" hint="one per line: Label | https://… (this repository, its homepage, or links in your profile)"><Textarea rows={2} value={f.links} disabled={locked} onChange={(e) => setF({ ...f, links: e.target.value })} /></Field>
        {issues.length > 0 && (
          <ul className="space-y-1 text-sm" aria-label="Checks">
            {issues.map((i, k) => <li key={k} className={i.level === 'error' ? 'text-accent' : 'text-amber-300'}>{i.level === 'error' ? 'Fix: ' : 'Note: '}{i.message}</li>)}
          </ul>
        )}
        {!locked && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => confirm('Remove this entry from CareerOS? Anything already merged in your portfolio stays.') && archive.mutate(undefined)}><Trash2 className="size-4" /> Remove</Button>
            <Button onClick={() => save.mutate(undefined)} loading={save.isPending}>Save</Button>
            <Button variant="primary" disabled={errors.length > 0 || item.status === 'reviewed'} loading={review.isPending} onClick={() => review.mutate(undefined)}>I reviewed this entry</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function PortfolioEntries() {
  const items = useApi<any>(['portfolio-items'], '/portfolio/items');
  const repos = useApi<any[]>(['gh-repos'], '/github/repos');
  const projects = useApi<any[]>(['items', 'project'], '/profile/items?type=project');
  const [source, setSource] = useState('');
  const [open, setOpen] = useState<any>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [approval, setApproval] = useState<any>(null);
  const inv = [['portfolio-items']];
  const generate = useAction(() => { const [kind, id] = source.split(':'); return api<any>('/portfolio/items', { body: kind === 'repo' ? { repoId: id } : { profileItemId: id } }); }, { success: 'Draft created from facts', invalidate: inv, onSuccess: (r) => { setSource(''); setOpen(r); } });
  const publish = useAction(() => api<any>('/portfolio/publish', { body: { itemIds: picked } }), { invalidate: inv, onSuccess: (r) => setApproval(r.approval) });
  const execute = useAction((v: { id: string; token: string }) => api<any>('/portfolio/publish/execute', { body: { approvalId: v.id, approvalToken: v.token } }), { invalidate: [...inv, ['approvals']], onSuccess: (r) => { setPicked([]); toast.success(`Pull request #${r.prNumber} opened. Review and merge it on GitHub.`); } });
  const refresh = useAction(() => api<any>('/portfolio/refresh', { method: 'POST' }), { success: (r: any) => `Checked ${r.checked}: ${r.published} merged, ${r.closed} closed`, invalidate: inv });
  const verifiedProjects = (projects.data ?? []).filter((p) => ['verified', 'user'].includes(p.verification));
  const list: any[] = items.data?.items ?? [];
  return (
    <Card title="Portfolio entries" actions={<Button size="sm" onClick={() => refresh.mutate(undefined)} loading={refresh.isPending}><RefreshCw className="size-3.5" /> Refresh pull requests</Button>}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Select aria-label="Create from" value={source} onChange={(e) => setSource(e.target.value)} className="min-w-64 flex-1">
          <option value="">Create an entry from…</option>
          {(repos.data ?? []).length > 0 && <optgroup label="GitHub repositories">{repos.data!.map((r) => <option key={r._id} value={`repo:${r._id}`}>{r.fullName}{r.private ? ' (private)' : ''}</option>)}</optgroup>}
          {verifiedProjects.length > 0 && <optgroup label="Verified profile projects">{verifiedProjects.map((p) => <option key={p._id} value={`item:${p._id}`}>{p.title}</option>)}</optgroup>}
        </Select>
        <Button variant="primary" disabled={!source} loading={generate.isPending} onClick={() => generate.mutate(undefined)}>Create draft</Button>
      </div>
      {!repos.data?.length && !verifiedProjects.length && <p className="mb-3 text-xs text-muted">Sync repositories on the <Link className="underline" href="/github">GitHub</Link> page, or verify a project in Career Profile, to create entries. Unreviewed CV extracts are never published.</p>}
      {items.isLoading ? <Loading /> : !list.length ? <Empty title="No portfolio entries yet" body="Entries are built only from your repositories and verified projects. You review each one, then publish reviewed entries as a pull request you approve." /> : (
        <ul className="divide-y divide-line">
          {list.map((it) => (
            <li key={it._id} className="flex flex-wrap items-center gap-2 py-2">
              <input type="checkbox" aria-label={`Select ${it.title}`} disabled={it.status !== 'reviewed'} checked={picked.includes(it._id)} onChange={(e) => setPicked(e.target.checked ? [...picked, it._id] : picked.filter((x) => x !== it._id))} />
              <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(it)}>
                <div className="truncate font-medium">{it.title}</div>
                <div className="truncate text-xs text-muted">{it.summary}</div>
                {it.note && <div className="text-xs text-amber-300">{it.note}</div>}
              </button>
              {(it.issues ?? []).some((i: any) => i.level === 'error') && <Badge tone="red">needs fixes</Badge>}
              <Badge tone={STATUS_TONE[it.status]}>{STATUS_LABEL[it.status] ?? it.status}</Badge>
              {it.prUrl && <a href={it.prUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-2 hover:underline" aria-label="Pull request"><ExternalLink className="inline size-3.5" /> #{it.prNumber}</a>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
        <span className="text-xs text-muted">Select reviewed entries to publish. You will see the exact file change before anything is sent to GitHub.</span>
        <Button className="shrink-0 whitespace-nowrap" variant="primary" disabled={!picked.length} loading={publish.isPending} onClick={() => publish.mutate(undefined)}><GitPullRequest className="size-4" /> Propose as pull request</Button>
      </div>
      {open && <EntryEditor item={open} onClose={() => setOpen(null)} />}
      {approval && <ApprovalDialog approval={approval} onClose={() => { setApproval(null); items.refetch(); }} onApproved={(token) => { const id = approval.id; setApproval(null); execute.mutate({ id, token }); }} />}
    </Card>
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
  const newVersion = useAction((v: { id: string; file: File }) => { const fd = new FormData(); fd.append('file', v.file); return api<any>(`/career-documents/${v.id}/versions`, { form: fd }); }, { success: (r) => `Saved as version ${r.version}. The earlier file is kept.`, invalidate: inv });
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
      <PageHeader title="Portfolio" subtitle="Portfolio entries from your repositories and verified projects, published only as a pull request you approve. Plus your career documents and knowledge base." />
      <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2"><PortfolioEntries /></div>
          <PublishTarget />
        </div>
        <DocumentsAndKnowledge />
      </div>
    </>
  );
}
