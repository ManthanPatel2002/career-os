'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, Select } from './ui';

const TYPES = {
  rss: 'RSS / Atom feed',
  json_feed: 'JSON feed (map the fields)',
  career_page: 'Company careers page (schema.org job data)',
  mcp_tool: 'MCP tool (read-only, from a connected server)',
} as const;
type T = keyof typeof TYPES;
const FIELDS = ['title', 'url', 'id', 'company', 'location', 'description', 'postedAt', 'remote', 'salary'] as const;

/** Add a user-defined source. Preview shows exactly what would be stored, before saving. */
export function AddSourceModal({ onClose }: { onClose: () => void }) {
  const servers = useApi<any[]>(['mcp-servers'], '/mcp/servers');
  const [type, setType] = useState<T>('rss');
  const [f, setF] = useState<any>({ label: '', url: '', company: '', defaultLocation: '', remoteOnly: false, kind: 'job', itemsPath: '', serverId: '', tool: '', args: '{}', fields: { title: 'title', url: 'url' } });
  const [preview, setPreview] = useState<any>(null);
  const tools = useApi<any>(['mcp-server', f.serverId], f.serverId ? `/mcp/servers/${f.serverId}` : null);
  const body = () => {
    const base = { type, label: f.label, remoteOnly: f.remoteOnly, defaultLocation: f.defaultLocation || null, kind: f.kind };
    if (type === 'rss') return { ...base, url: f.url };
    if (type === 'career_page') return { ...base, url: f.url, company: f.company || null };
    const fields = Object.fromEntries(Object.entries(f.fields).filter(([, v]) => v));
    if (type === 'json_feed') return { ...base, url: f.url, itemsPath: f.itemsPath, fields };
    let args = {};
    try {
      args = JSON.parse(f.args || '{}');
    } catch {
      throw new Error('Tool arguments must be valid JSON');
    }
    return { ...base, serverId: f.serverId, tool: f.tool, args, itemsPath: f.itemsPath, fields };
  };
  const test = useAction(() => api<any>('/job-sources/custom/preview', { body: body() }), { onSuccess: setPreview });
  const save = useAction(() => api('/job-sources/custom', { body: body() }), { success: 'Source added (disabled until you enable it)', invalidate: [['sources']], onSuccess: onClose });
  const readTools = (tools.data?.tools ?? []).filter((t: any) => t.tier === 'read' && t.enabled);
  return (
    <Modal open onClose={onClose} title="Add your own job source" wide>
      <div className="space-y-3">
        <Notice>Add only sources whose owner allows automated reading. CareerOS fetches the single https address you give (never internal addresses), once per run, and links back to each listing.</Notice>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type"><Select value={type} onChange={(e) => { setType(e.target.value as T); setPreview(null); }}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Name"><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="e.g. Acme careers" /></Field>
          {type !== 'mcp_tool' && <Field label="URL (https)"><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…" /></Field>}
          {type === 'career_page' && <Field label="Company (if the page does not say)"><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>}
          {type === 'mcp_tool' && (
            <>
              <Field label="MCP server"><Select value={f.serverId} onChange={(e) => setF({ ...f, serverId: e.target.value, tool: '' })}><option value="">Choose…</option>{(servers.data ?? []).filter((s) => s.status === 'connected').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
              <Field label="Tool (read tier, switched on)"><Select value={f.tool} onChange={(e) => setF({ ...f, tool: e.target.value })}><option value="">Choose…</option>{readTools.map((t: any) => <option key={t.name} value={t.name}>{t.name}</option>)}</Select></Field>
              <Field label="Tool arguments (JSON)"><Input className="font-mono text-xs" value={f.args} onChange={(e) => setF({ ...f, args: e.target.value })} /></Field>
            </>
          )}
          {(type === 'json_feed' || type === 'mcp_tool') && <Field label="Path to the list of jobs" hint="Dot path, e.g. data or results.items (empty = top level)"><Input value={f.itemsPath} onChange={(e) => setF({ ...f, itemsPath: e.target.value })} /></Field>}
          <Field label="Location when a listing has none" hint="Leave empty unless the whole source is one place"><Input value={f.defaultLocation} onChange={(e) => setF({ ...f, defaultLocation: e.target.value })} /></Field>
          <Field label="Kind"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="job">Jobs</option><option value="contract">Contract</option><option value="freelance">Freelance</option></Select></Field>
        </div>
        {(type === 'json_feed' || type === 'mcp_tool') && (
          <div>
            <div className="mb-1 text-xs text-muted">Field map: which key in each item holds each value (dot paths allowed). Title and URL are required.</div>
            <div className="grid gap-2 sm:grid-cols-3">
              {FIELDS.map((k) => (
                <label key={k} className="text-xs">
                  <span className="text-muted">{k}</span>
                  <Input aria-label={`Field ${k}`} value={f.fields[k] ?? ''} onChange={(e) => setF({ ...f, fields: { ...f.fields, [k]: e.target.value } })} />
                </label>
              ))}
            </div>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.remoteOnly} onChange={(e) => setF({ ...f, remoteOnly: e.target.checked })} /> Every listing in this source is remote (the source says so)</label>
        {preview && (
          <div className="rounded-lg border border-line p-3 text-sm">
            {preview.ok ? <div className="mb-2"><Badge tone="green">{preview.count} listings readable</Badge></div> : <Notice tone="red">{preview.error}</Notice>}
            <ul className="space-y-1 text-xs">
              {preview.sample?.map((j: any, i: number) => <li key={i}><b>{j.title}</b> · {j.company ?? 'company not given'} · {j.location ?? 'location not given'}{j.remote ? ' · remote' : ''}</li>)}
            </ul>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={() => test.mutate(undefined)} loading={test.isPending} disabled={!f.label}>Preview</Button>
          <Button variant="primary" onClick={() => save.mutate(undefined)} loading={save.isPending} disabled={!preview?.ok}>Add source</Button>
        </div>
      </div>
    </Modal>
  );
}

export function CustomSources() {
  const q = useApi<any[]>(['sources'], '/job-sources');
  const [adding, setAdding] = useState(false);
  const remove = useAction((key: string) => api(`/job-sources/custom/${key}`, { method: 'DELETE' }), { success: 'Removed', invalidate: [['sources']] });
  const toggle = useAction((v: { key: string; enabled: boolean }) => api(`/job-sources/${v.key}`, { method: 'PUT', body: { enabled: v.enabled } }), { invalidate: [['sources']] });
  const mine = (q.data ?? []).filter((s) => s.custom);
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" /> Add source</Button></div>
      {q.isLoading ? <Loading /> : !mine.length ? <Empty title="No sources of your own yet" body="Add an RSS/JSON feed, a company careers page, or a read-only MCP tool. It then runs like a built-in source." /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {mine.map((s) => (
            <Card key={s.key} title={<span className="flex flex-wrap items-center gap-x-2 gap-y-1">{s.label}<Badge>{s.custom.type.replace('_', ' ')}</Badge></span>}>
              <div className="mb-2 break-all text-xs text-muted">{s.website}</div>
              <div className="mb-2 text-xs">Last run: {s.lastRunAt ? `${s.lastStatus} · ${s.lastCount ?? 0} jobs` : 'never'}{s.lastError && <span className="text-accent"> · {s.lastError}</span>}</div>
              <div className="flex gap-2">
                <Button size="sm" variant={s.enabled ? 'secondary' : 'primary'} onClick={() => toggle.mutate({ key: s.key, enabled: !s.enabled })}>{s.enabled ? 'Disable' : 'Enable'}</Button>
                <Button size="sm" variant="ghost" onClick={() => confirm(`Remove ${s.label}?`) && remove.mutate(s.key)}><Trash2 className="size-3.5" /> Remove</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {adding && <AddSourceModal onClose={() => setAdding(false)} />}
    </div>
  );
}

export function BoardSuggestions() {
  const q = useApi<any[]>(['board-suggestions'], '/job-sources/board-suggestions');
  const act = useAction((v: { provider: string; slug: string; follow: boolean }) => api('/job-sources/follow-board', { body: v }), { success: (r: any) => (r.followed ? `Following ${r.slug} on ${r.provider}` : 'Dismissed'), invalidate: [['board-suggestions'], ['sources']] });
  if (q.isLoading) return <Loading />;
  if (!q.data?.length) return <Empty title="No new company boards found" body="When a listing links to a company’s Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee or Personio board, it shows up here so you can follow that company directly." />;
  return (
    <Card>
      <p className="mb-3 text-sm text-muted">These companies publish jobs on a public board that CareerOS can read directly. Following one adds it to that board source and enables it.</p>
      <ul className="divide-y divide-line">
        {q.data.map((b) => (
          <li key={`${b.provider}:${b.slug}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div><span className="font-medium">{b.company ?? b.slug}</span> <Badge>{b.provider}</Badge> <span className="text-xs text-muted">/{b.slug} · seen in {b.seen} listing{b.seen === 1 ? '' : 's'}</span></div>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => act.mutate({ provider: b.provider, slug: b.slug, follow: true })}>Follow</Button>
              <Button size="sm" variant="ghost" onClick={() => act.mutate({ provider: b.provider, slug: b.slug, follow: false })}>Dismiss</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
