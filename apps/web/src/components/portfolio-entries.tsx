'use client';

import { ExternalLink, GitPullRequest, RefreshCw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useDraft } from '@/lib/draft';
import { useAction, useApi } from '@/lib/hooks';
import { ApprovalDialog } from './approval';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, Select, Textarea, type Tone } from './ui';

export const STATUS_TONE: Record<string, Tone> = { draft: 'default', reviewed: 'brand', pr_requested: 'amber', pr_open: 'amber', published: 'green' };
export const STATUS_LABEL: Record<string, string> = { draft: 'draft', reviewed: 'reviewed', pr_requested: 'awaiting approval', pr_open: 'pull request open', published: 'published' };

const NO_TARGET = { repo: '', branch: '', path: 'data/projects.json', format: 'json' };

export function PublishTarget() {
  const s = useApi<any>(['portfolio-settings'], '/portfolio/settings');
  const [form, setF] = useDraft<any, typeof NO_TARGET>(s.data, (d) => (d.repo ? { repo: d.repo, branch: d.branch ?? '', path: d.path, format: d.format } : NO_TARGET));
  const f = form ?? NO_TARGET;
  const [check, setCheck] = useState<any>(null);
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
        {check && (check.ok ? <Notice>Ready: CareerOS can open pull requests on {check.repo} against {check.branch}.</Notice> : <Notice tone="amber">{check.reason}{/token/i.test(check.reason) && <> <Link className="underline" href="/portfolio?settings=github">Open GitHub settings</Link></>}</Notice>)}
        {!s.data?.tokenConfigured && <p className="text-xs text-muted">No GitHub token saved yet. Publishing needs one with Contents and Pull requests write access to this repository only (a fine-grained token). Save it in <Link className="underline" href="/portfolio?settings=github">GitHub settings</Link>.</p>}
      </div>
    </Card>
  );
}

function linesToLinks(t: string) {
  return t.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [label, ...rest] = l.split('|'); return { label: label.trim(), url: rest.join('|').trim() }; });
}

export function EntryEditor({ item, onClose }: { item: any; onClose: () => void }) {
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
            {issues.map((i, k) => <li key={k} className={i.level === 'error' ? 'text-accent' : 'text-warn'}>{i.level === 'error' ? 'Fix: ' : 'Note: '}{i.message}</li>)}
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

/** Reviewed entries become one pull request: you see the exact file change and approve it, then GitHub gets it. */
export function usePublish(onDone?: () => void) {
  const [approval, setApproval] = useState<any>(null);
  const inv = [['portfolio-items'], ['approvals']];
  const prepare = useAction((itemIds: string[]) => api<any>('/portfolio/publish', { body: { itemIds } }), { invalidate: inv, onSuccess: (r) => setApproval(r.approval) });
  const execute = useAction((v: { id: string; token: string }) => api<any>('/portfolio/publish/execute', { body: { approvalId: v.id, approvalToken: v.token } }), { invalidate: inv, onSuccess: (r) => { onDone?.(); toast.success(`Pull request #${r.prNumber} opened. Review and merge it on GitHub.`); } });
  return {
    start: (ids: string[]) => prepare.mutate(ids),
    pending: prepare.isPending || execute.isPending,
    dialog: approval && <ApprovalDialog approval={approval} onClose={() => setApproval(null)} onApproved={(token) => { const id = approval.id; setApproval(null); execute.mutate({ id, token }); }} />,
  };
}

export function PortfolioEntries() {
  const items = useApi<any>(['portfolio-items'], '/portfolio/items');
  const repos = useApi<any[]>(['gh-repos'], '/github/repos');
  const projects = useApi<any[]>(['items', 'project'], '/profile/items?type=project');
  const [source, setSource] = useState('');
  const [open, setOpen] = useState<any>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const publish = usePublish(() => setPicked([]));
  const inv = [['portfolio-items']];
  const generate = useAction(() => { const [kind, id] = source.split(':'); return api<any>('/portfolio/items', { body: kind === 'repo' ? { repoId: id } : { profileItemId: id } }); }, { success: 'Draft created from facts', invalidate: inv, onSuccess: (r) => { setSource(''); setOpen(r); } });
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
      {!repos.data?.length && !verifiedProjects.length && <p className="mb-3 text-xs text-muted">Sync <Link className="underline" href="/portfolio?settings=github">GitHub</Link>, or verify a project in Career Profile, to create entries. Unreviewed CV extracts are never published.</p>}
      {items.isLoading ? <Loading /> : !list.length ? <Empty title="No portfolio entries yet" body="Entries are built only from your repositories and verified projects. You review each one, then publish reviewed entries as a pull request you approve." /> : (
        <ul className="divide-y divide-line">
          {list.map((it) => (
            <li key={it._id} className="flex flex-wrap items-center gap-2 py-2">
              <input type="checkbox" aria-label={`Select ${it.title}`} disabled={it.status !== 'reviewed'} checked={picked.includes(it._id)} onChange={(e) => setPicked(e.target.checked ? [...picked, it._id] : picked.filter((x) => x !== it._id))} />
              <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(it)}>
                <div className="truncate font-medium">{it.title}</div>
                <div className="truncate text-xs text-muted">{it.summary}</div>
                {it.note && <div className="text-xs text-warn">{it.note}</div>}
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
        <Button className="shrink-0 whitespace-nowrap" variant="primary" disabled={!picked.length} loading={publish.pending} onClick={() => publish.start(picked)}><GitPullRequest className="size-4" /> Propose as pull request</Button>
      </div>
      {open && <EntryEditor item={open} onClose={() => setOpen(null)} />}
      {publish.dialog}
    </Card>
  );
}
