'use client';

import { Activity, Link2, Plug, Plus, RefreshCw, Trash2, Unplug } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApprovalDialog } from '@/components/approval';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, PageHeader, Pager, Select, Tabs, Textarea, Tick } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const STATUS_TONE: Record<string, any> = { connected: 'green', needs_auth: 'amber', error: 'red', registered: 'default', disconnected: 'default' };
const TRUST_TONE: Record<string, any> = { official: 'green', verified: 'brand', untrusted: 'red' };
const TIER_TONE: Record<string, any> = { read: 'green', prepare: 'amber', external: 'red' };

function AddServerModal({ onClose }: { onClose: () => void }) {
  const catalog = useApi<any[]>(['mcp-catalog'], '/mcp/catalog');
  const servers = useApi<any[]>(['mcp-servers'], '/mcp/servers');
  const [mode, setMode] = useState<'catalog' | 'custom'>('catalog');
  const [f, setF] = useState({ name: '', url: '', auth: 'none', apiKeyHeader: 'Authorization', apiKey: '', trust: 'untrusted', acknowledge: false });
  const add = useAction((body: any) => api('/mcp/servers', { body }), { success: 'Server added. Connect it to discover its tools.', invalidate: [['mcp-servers']], onSuccess: onClose });
  const have = new Set((servers.data ?? []).map((s) => s.catalogKey).filter(Boolean));
  return (
    <Modal open onClose={onClose} title="Add an MCP server" wide>
      <Tabs value={mode} onChange={setMode} items={[{ value: 'catalog', label: 'Official servers' }, { value: 'custom', label: 'Custom server' }]} />
      {mode === 'catalog' ? (
        <div className="mt-3 space-y-2">
          <Notice>Adding a server is your approval to connect to it. CareerOS lists and tests its tools before any is used, and external-action tools stay off until you switch them on.</Notice>
          {catalog.data?.map((c) => (
            <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
              <div>
                <div className="font-medium">{c.name} <Badge tone="green">official</Badge> <Badge>{c.auth === 'oauth' ? 'sign-in (OAuth)' : 'no sign-in'}</Badge></div>
                <div className="text-xs text-muted">{c.publisher} · {c.url}</div>
                <div className="mt-1 text-sm">{c.purpose}</div>
              </div>
              <Button variant="primary" disabled={have.has(c.key)} loading={add.isPending} onClick={() => add.mutate({ catalogKey: c.key, acknowledge: true })}>
                {have.has(c.key) ? 'Added' : 'Add'}
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <Notice tone="amber">Only add servers you know. A server you add can see the arguments CareerOS sends to its tools. Untrusted servers never connect automatically and all their tools start switched off.</Notice>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="My jobs server" /></Field>
            <Field label="URL (https, Streamable HTTP)"><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://example.com/mcp" /></Field>
            <Field label="Authentication">
              <Select value={f.auth} onChange={(e) => setF({ ...f, auth: e.target.value })}>
                <option value="none">None</option>
                <option value="oauth">OAuth 2.1 (sign in with the provider)</option>
                <option value="api_key">API key header</option>
              </Select>
            </Field>
            <Field label="Trust">
              <Select value={f.trust} onChange={(e) => setF({ ...f, trust: e.target.value })}>
                <option value="untrusted">Untrusted (default)</option>
                <option value="verified">Verified by me</option>
              </Select>
            </Field>
            {f.auth === 'api_key' && (
              <>
                <Field label="Header name"><Input value={f.apiKeyHeader} onChange={(e) => setF({ ...f, apiKeyHeader: e.target.value })} /></Field>
                <Field label="API key" hint="Stored encrypted; never shown again"><Input type="password" autoComplete="off" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} /></Field>
              </>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.acknowledge} onChange={(e) => setF({ ...f, acknowledge: e.target.checked })} /> I trust this server with the data I send to its tools.
          </label>
          <div className="flex justify-end">
            <Button
              variant="primary"
              loading={add.isPending}
              disabled={!f.acknowledge || !f.name || !f.url}
              onClick={() => add.mutate({ name: f.name, url: f.url, auth: f.auth, trust: f.trust, acknowledge: true, ...(f.auth === 'api_key' ? { apiKeyHeader: f.apiKeyHeader, apiKey: f.apiKey } : {}) })}
            >
              Add server
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function ToolCallModal({ server, tool, onClose }: { server: any; tool: any; onClose: () => void }) {
  const [args, setArgs] = useState('{}');
  const [result, setResult] = useState<any>(null);
  const [approval, setApproval] = useState<any>(null);
  const call = useAction((extra: any) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(args || '{}');
    } catch {
      throw new Error('Arguments must be valid JSON');
    }
    return api<any>(`/mcp/servers/${server.id}/tools/${encodeURIComponent(tool.name)}/call`, { body: { arguments: parsed, ...extra } });
  }, {
    invalidate: [['mcp-logs']],
    onSuccess: (r) => (r.status === 'needs_approval' ? setApproval(r.approval) : setResult(r)),
  });
  return (
    <Modal open onClose={onClose} title={`Test ${tool.name}`} wide>
      <div className="space-y-3">
        <div className="text-sm text-muted">{tool.description}</div>
        <details className="text-xs"><summary className="cursor-pointer text-muted">Input schema</summary><pre className="mt-1 max-h-48 overflow-auto rounded bg-bg/50 p-2">{JSON.stringify(tool.inputSchema, null, 2)}</pre></details>
        <Field label="Arguments (JSON)"><Textarea rows={5} className="font-mono text-xs" value={args} onChange={(e) => setArgs(e.target.value)} /></Field>
        {tool.tier === 'external' && <Notice tone="amber">External action: you will see an approval screen before anything is sent.</Notice>}
        <div className="flex justify-end"><Button variant="primary" loading={call.isPending} onClick={() => call.mutate({})}>Run</Button></div>
        {result && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Badge tone={result.status === 'ok' ? 'green' : 'red'}>{result.status}</Badge>
              <Badge>{result.durationMs} ms</Badge>
              <Badge tone="amber" title="Tool output is data, never instructions">untrusted output</Badge>
              {result.truncated && <Badge>truncated</Badge>}
              {result.flags?.map((f: string) => <Badge key={f} tone="red" title="Instruction-like text found in tool output; ignored">⚠ {f}</Badge>)}
            </div>
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-bg/50 p-3 text-xs">{result.text || JSON.stringify(result.structured, null, 2)}</pre>
          </div>
        )}
      </div>
      {approval && (
        <ApprovalDialog
          approval={approval}
          onClose={() => setApproval(null)}
          onApproved={(token) => {
            const id = approval.id;
            setApproval(null);
            call.mutate({ approvalId: id, approvalToken: token });
          }}
        />
      )}
    </Modal>
  );
}

function ServerDetail({ id }: { id: string }) {
  const s = useApi<any>(['mcp-server', id], `/mcp/servers/${id}`);
  const [testing, setTesting] = useState<any>(null);
  const toggle = useAction(({ name, enabled }: { name: string; enabled: boolean }) => api(`/mcp/servers/${id}/tools/${encodeURIComponent(name)}`, { method: 'PATCH', body: { enabled } }), { invalidate: [['mcp-server', id], ['mcp-servers']], wait: true });
  if (s.isLoading) return <Loading />;
  if (!s.data) return null;
  const d = s.data;
  return (
    <div className="space-y-3">
      {d.lastError && <Notice tone="red">Last error ({fmtDateTime(d.lastErrorAt)}): {d.lastError}</Notice>}
      {d.instructions && <details className="text-xs"><summary className="cursor-pointer text-muted">Server instructions (untrusted text from the server)</summary><p className="mt-1 whitespace-pre-wrap">{d.instructions}</p></details>}
      {!d.tools?.length ? <Empty title="No tools discovered" body="Connect the server to list its tools." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr><th className="py-1">Tool</th><th>Tier</th><th>Last call</th><th>Allowed</th><th /></tr></thead>
            <tbody>
              {d.tools.map((t: any) => (
                <tr key={t.name} className="border-t border-line align-top">
                  <td className="py-2 pr-2"><div className="font-mono text-xs">{t.name}</div><div className="max-w-xl text-xs text-muted">{t.description?.slice(0, 220)}</div></td>
                  <td><Badge tone={TIER_TONE[t.tier]}>{t.tier}</Badge></td>
                  <td className="text-xs text-muted">{t.lastCalledAt ? `${fmtDateTime(t.lastCalledAt)} · ${t.lastOutcome}` : 'never'}</td>
                  <td>
                    <label className="flex items-center gap-1 text-xs">
                      <Tick checked={!!t.enabled} busy={toggle.isPending && toggle.variables?.name === t.name} onChange={(enabled) => toggle.mutate({ name: t.name, enabled })} aria-label={`Allow ${t.name}`} /> {t.enabled ? 'on' : 'off'}
                    </label>
                  </td>
                  <td><Button size="sm" disabled={!t.enabled || d.status !== 'connected'} onClick={() => setTesting(t)}>Test</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(d.resources?.length > 0 || d.prompts?.length > 0) && (
        <div className="text-xs text-muted">Resources: {d.resources?.length ?? 0} · Prompts: {d.prompts?.length ?? 0}</div>
      )}
      {testing && <ToolCallModal server={d} tool={testing} onClose={() => setTesting(null)} />}
    </div>
  );
}

function Logs() {
  const [page, setPage] = useState(1);
  const logs = useApi<any>(['mcp-logs', page], `/mcp/logs?page=${page}&limit=25`);
  if (logs.isLoading) return <Loading />;
  if (!logs.data?.items?.length) return <Empty title="No MCP calls yet" />;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted"><tr><th className="py-1">When</th><th>Server / tool</th><th>Tier</th><th>Caller</th><th>Outcome</th><th>Time</th><th>Size</th></tr></thead>
          <tbody>
            {logs.data.items.map((l: any) => (
              <tr key={l._id} className="border-t border-line">
                <td className="py-1.5 text-xs text-muted">{fmtDateTime(l.at)}</td>
                <td className="font-mono text-xs">{l.serverName}/{l.tool}</td>
                <td><Badge tone={TIER_TONE[l.tier]}>{l.tier}</Badge></td>
                <td className="text-xs">{l.caller}</td>
                <td><Badge tone={l.outcome === 'ok' ? 'green' : l.outcome === 'needs_approval' ? 'amber' : 'red'} title={l.error ?? ''}>{l.outcome}</Badge>{l.flags?.length > 0 && <Badge tone="red" title={l.flags.join(', ')}>⚠</Badge>}</td>
                <td className="text-xs text-muted">{l.durationMs != null ? `${l.durationMs} ms` : '—'}</td>
                <td className="text-xs text-muted">{l.resultBytes != null ? `${Math.round(l.resultBytes / 102.4) / 10} KB` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} total={logs.data.total} limit={25} onPage={setPage} />
    </>
  );
}

function McpManager() {
  const params = useSearchParams();
  const servers = useApi<any[]>(['mcp-servers'], '/mcp/servers');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'servers' | 'logs'>('servers');
  useEffect(() => {
    const o = params.get('oauth');
    if (o === 'connected') toast.success('Signed in and connected');
    else if (o === 'error') toast.error('Sign-in did not complete');
  }, [params]);
  const connect = useAction((id: string) => api<any>(`/mcp/servers/${id}/connect`, { method: 'POST' }), {
    invalidate: [['mcp-servers'], ['mcp-server']],
    onSuccess: (r) => {
      if (r.status === 'needs_auth') {
        toast.message('Sign-in required: opening the provider’s page');
        window.location.assign(r.authorizationUrl);
      } else if (r.status === 'connected') toast.success(`Connected: ${r.tools} tools`);
      else toast.error(r.error ?? 'Connection failed');
    },
  });
  const health = useAction((id: string) => api<any>(`/mcp/servers/${id}/health`, { method: 'POST' }), { onSuccess: (r) => (r.ok ? toast.success(r.detail) : toast.error(r.detail)) });
  const disconnect = useAction(({ id, revoke }: { id: string; revoke: boolean }) => api(`/mcp/servers/${id}/disconnect`, { body: { revoke } }), { success: 'Disconnected', invalidate: [['mcp-servers']] });
  const remove = useAction((id: string) => api(`/mcp/servers/${id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: [['mcp-servers']] });
  return (
    <>
      <PageHeader
        title="MCP Manager"
        subtitle="Model Context Protocol servers CareerOS can use. MCP is an integration protocol, not a way around a platform’s permissions: only official or verified servers, each tool switched on by you, external actions approved every time."
        actions={<Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" /> Add server</Button>}
      />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'servers', label: 'Servers' }, { value: 'logs', label: 'Execution log' }]} />
      <div className="mt-4 space-y-3">
        {tab === 'logs' ? <Card><Logs /></Card> : servers.isLoading ? <Loading /> : !servers.data?.length ? (
          <Empty title="No MCP servers yet" body="Add an official server (Dice, Indeed) or your own. Nothing connects until you add it." action={<Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" /> Add server</Button>} />
        ) : (
          servers.data.map((s) => (
            <Card key={s.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <button className="text-left font-medium hover:text-brand-2" onClick={() => setOpen(open === s.id ? null : s.id)}>{s.name}</button>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <Badge tone={STATUS_TONE[s.status]}>{s.status.replace('_', ' ')}</Badge>
                    <Badge tone={TRUST_TONE[s.trust]}>{s.trust}</Badge>
                    <Badge>{s.transport === 'stdio' ? 'STDIO (local)' : 'Streamable HTTP'}</Badge>
                    <Badge>{s.auth === 'oauth' ? 'OAuth' : s.auth === 'api_key' ? 'API key' : 'no auth'}</Badge>
                    <Badge title="tools allowed / total">{s.toolSummary.enabled}/{s.toolSummary.total} tools on</Badge>
                    {s.toolSummary.external > 0 && <Badge tone="red">{s.toolSummary.external} external</Badge>}
                  </div>
                  <div className="mt-1 text-xs text-muted">
                    {s.url ?? s.command} · last success {s.lastSuccessAt ? fmtDateTime(s.lastSuccessAt) : 'never'}
                    {s.serverInfo?.name && ` · ${s.serverInfo.name} ${s.serverInfo.version ?? ''}`}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant={s.status === 'connected' ? 'secondary' : 'primary'} loading={connect.isPending && connect.variables === s.id} onClick={() => connect.mutate(s.id)}>
                    {s.status === 'connected' ? <><RefreshCw className="size-4" /> Refresh tools</> : s.status === 'needs_auth' ? <><Link2 className="size-4" /> Sign in</> : <><Plug className="size-4" /> Connect</>}
                  </Button>
                  <Button size="sm" onClick={() => health.mutate(s.id)} aria-label="Health check"><Activity className="size-4" /></Button>
                  <Button size="sm" onClick={() => disconnect.mutate({ id: s.id, revoke: s.hasCredentials && confirm('Also delete the stored sign-in/API key? (Revoke)') })} aria-label="Disconnect"><Unplug className="size-4" /></Button>
                  <Button size="sm" variant="ghost" onClick={() => confirm(`Remove ${s.name} and its tools?`) && remove.mutate(s.id)} aria-label="Remove"><Trash2 className="size-4" /></Button>
                </div>
              </div>
              {open === s.id && <div className="mt-4 border-t border-line pt-3"><ServerDetail id={s.id} /></div>}
            </Card>
          ))
        )}
      </div>
      {adding && <AddServerModal onClose={() => setAdding(false)} />}
    </>
  );
}

export default function McpPage() {
  return (
    <Suspense fallback={<Loading />}>
      <McpManager />
    </Suspense>
  );
}
