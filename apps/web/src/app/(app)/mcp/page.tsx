'use client';

import { Link2, Plug, Plus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApprovalDialog } from '@/components/approval';
import { Badge, Button, Card, Empty, ErrorBox, Fact, Field, Input, Loading, Modal, Notice, PageHeader, Pager, Select, Split, Tabs, Textarea, cn, table } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtDateTime, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const STATUS: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | 'default'; dot: string }> = {
  connected: { label: 'Connected', tone: 'green', dot: 'bg-brand' }, needs_auth: { label: 'Sign-in needed', tone: 'amber', dot: 'bg-warn' }, error: { label: 'Error', tone: 'red', dot: 'bg-accent' },
  registered: { label: 'Not connected', tone: 'default', dot: 'bg-line-strong' }, disconnected: { label: 'Not connected', tone: 'default', dot: 'bg-line-strong' },
};
const TRUST: Record<string, { label: string; tone: 'default' | 'red' }> = { official: { label: 'Official', tone: 'default' }, verified: { label: 'Verified by you', tone: 'default' }, untrusted: { label: 'Untrusted', tone: 'red' } };
const KIND = { read: 'Read', write: 'Write', destructive: 'Destructive' } as const;
const MAY = { allowed: { label: 'Allowed', tone: 'text-ok bg-brand-soft! border-transparent!' }, ask: { label: 'Ask every time', tone: 'text-warn bg-warn-soft! border-transparent!' }, blocked: { label: 'Blocked', tone: 'text-accent bg-accent-soft! border-transparent!' } } as const;
const TIER: Record<string, string> = { read: 'Read', prepare: 'Prepare', external: 'Changes something' };
const transport = (s: any) => (s.transport === 'stdio' ? 'On this computer' : 'HTTP');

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
    invalidate: [['mcp-logs'], ['mcp-server', server.id]],
    onSuccess: (r) => (r.status === 'needs_approval' ? setApproval(r.approval) : setResult(r)),
  });
  return (
    <Modal open onClose={onClose} title={`Try ${tool.name}`} wide>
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

/** What one tool may do. A tool that changes something can never be more than "Ask every time". */
function Permission({ t, busy, onChange }: { t: any; busy: boolean; onChange: (on: boolean) => void }) {
  const on = t.tier === 'external' ? 'ask' : 'allowed';
  return (
    <Select aria-label={`Permission for ${t.name}`} className={cn('h-8 w-36 rounded-full! py-0 text-xs!', MAY[t.permission as 'ask'].tone)} value={t.permission} disabled={busy} onChange={(e) => onChange(e.target.value !== 'blocked')}>
      <option value={on}>{MAY[on].label}</option><option value="blocked">Blocked</option>
    </Select>
  );
}

function ServerDetail({ id, onRemoved }: { id: string; onRemoved: () => void }) {
  const q = useApi<any>(['mcp-server', id], `/mcp/servers/${id}`);
  const [trying, setTrying] = useState<any>(null);
  const inv = [['mcp-server', id], ['mcp-servers'], ['mcp-logs'], ['accounts']];
  const toggle = useAction(({ name, enabled }: { name: string; enabled: boolean }) => api(`/mcp/servers/${id}/tools/${encodeURIComponent(name)}`, { method: 'PATCH', body: { enabled } }), { invalidate: inv, wait: true });
  const connect = useAction(() => api<any>(`/mcp/servers/${id}/connect`, { method: 'POST' }), {
    invalidate: inv,
    onSuccess: (r) => {
      if (r.status === 'needs_auth') {
        toast.message('Sign-in needed: the page of the service opens');
        window.location.assign(r.authorizationUrl);
      } else if (r.status === 'connected') toast.success(`Connected: ${plural(r.tools, 'tool')}`);
      else toast.error(r.error ?? 'Connection failed');
    },
  });
  const test = useAction(() => api<any>(`/mcp/servers/${id}/test`, { method: 'POST' }), { invalidate: inv, onSuccess: (r) => (r.ok ? toast.success(`It answers. ${r.detail}`) : toast.error(r.detail)) });
  const disconnect = useAction((revoke: boolean) => api(`/mcp/servers/${id}/disconnect`, { body: { revoke } }), { success: (_r, revoke) => (revoke ? 'Disconnected. The stored sign-in was deleted.' : 'Disconnected'), invalidate: inv });
  const remove = useAction(() => api(`/mcp/servers/${id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: [['mcp-servers'], ['accounts']], onSuccess: onRemoved });
  if (q.isLoading) return <Card><Loading rows={6} /></Card>;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const st = STATUS[d.status] ?? STATUS.registered;
  const live = d.status === 'connected';
  return (
    <Card title={d.name} actions={<><Badge tone={TRUST[d.trust]?.tone}>{TRUST[d.trust]?.label ?? d.trust}</Badge><Badge tone={st.tone}>{st.label}</Badge></>}>
      <div className="space-y-4">
        <p className="-mt-2 break-all text-xs text-muted">{d.url ?? d.command}{d.serverInfo?.name && ` · ${d.serverInfo.name} ${d.serverInfo.version ?? ''}`}</p>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Fact label="Transport">{transport(d)}</Fact>
          <Fact label="Sign-in">{d.auth === 'oauth' ? 'With the service (OAuth)' : d.auth === 'api_key' ? 'Key' : 'None needed'}</Fact>
          <Fact label="Token">{d.credential ? <>Encrypted on disk{d.credential.hint && <> · <code className="text-xs">{d.credential.hint}</code></>}</> : 'None stored'}</Fact>
          <Fact label="Last tested">{d.test ? <span className={d.test.ok ? '' : 'text-accent'}>{fmtDateTime(d.test.at)}{d.test.ok ? '' : ', no answer'}</span> : 'Never'}</Fact>
        </dl>
        {d.lastError && d.status === 'error' && <Notice tone="red">Last error ({fmtDateTime(d.lastErrorAt)}): {d.lastError}</Notice>}
        {d.test && !d.test.ok && <Notice tone="red">{d.test.detail}</Notice>}
        {d.instructions && <details className="text-xs"><summary className="cursor-pointer text-muted">What the server says about itself (not followed as instructions)</summary><p className="mt-1 whitespace-pre-wrap">{d.instructions}</p></details>}
        {!d.tools.length ? <Empty title="No tools yet" body="Connect the server to see its tools." /> : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead><tr>{['Tool', 'Kind', 'Permission', 'Calls (7 d)', ''].map((h) => <th key={h} className={cn(table.th, h.startsWith('Calls') && 'max-md:hidden')}>{h || <span className="sr-only">Try</span>}</th>)}</tr></thead>
              <tbody>
                {d.tools.map((t: any) => (
                  <tr key={t.name} className={table.row}>
                    <td className={cn(table.td, 'min-w-40')}><code className="break-all text-xs font-semibold">{t.name}</code>{t.description && <span className="mt-0.5 line-clamp-2 block max-w-md text-xs text-muted" title={t.description.slice(0, 600)}>{t.description}</span>}</td>
                    <td className={table.td}>{KIND[t.kind as 'read']}</td>
                    <td className={table.td}><Permission t={t} busy={toggle.isPending && toggle.variables?.name === t.name} onChange={(enabled) => toggle.mutate({ name: t.name, enabled })} /></td>
                    <td className={cn(table.td, 'tabular-nums max-md:hidden')} title={t.lastCalledAt ? `Last: ${fmtDateTime(t.lastCalledAt)}, ${t.lastOutcome}` : 'Never called'}>{t.calls7d}</td>
                    <td className={table.td}><Button size="sm" variant="ghost" disabled={!t.enabled || !live} aria-label={`Try ${t.name}`} onClick={() => setTrying(t)}>Try</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="rounded-btn bg-panel-2 p-3.5 text-[13px] text-soft"><b className="text-text">Safety:</b> text returned by any tool (job posts, emails, web pages, READMEs) is treated as data. Instructions inside it are ignored and logged.</p>
        {(d.resources?.length > 0 || d.prompts?.length > 0) && <p className="text-xs text-muted">It also offers {plural(d.resources?.length ?? 0, 'resource')} and {plural(d.prompts?.length ?? 0, 'prompt')}.</p>}
        <div className="flex flex-wrap gap-2">
          {!live && <Button variant="primary" loading={connect.isPending} onClick={() => connect.mutate(undefined)}>{d.status === 'needs_auth' ? <><Link2 className="size-4" /> Sign in</> : <><Plug className="size-4" /> Connect</>}</Button>}
          <Button loading={test.isPending} disabled={!live} onClick={() => test.mutate(undefined)}>Test connection</Button>
          {live && <Button loading={connect.isPending} onClick={() => connect.mutate(undefined)}>Refresh tool list</Button>}
          <span className="ml-auto flex flex-wrap gap-2">
            {(live || d.hasCredentials) && <Button variant="danger" loading={disconnect.isPending} onClick={() => confirm(d.hasCredentials ? `Disconnect ${d.name} and delete its stored sign-in? You sign in again to use it later.` : `Disconnect ${d.name}?`) && disconnect.mutate(d.hasCredentials)}>{d.hasCredentials ? 'Disconnect & revoke' : 'Disconnect'}</Button>}
            <Button variant="danger" loading={remove.isPending} onClick={() => confirm(`Remove ${d.name} and its tools from CareerOS?`) && remove.mutate(undefined)}>Remove</Button>
          </span>
        </div>
      </div>
      {trying && <ToolCallModal server={d} tool={trying} onClose={() => setTrying(null)} />}
    </Card>
  );
}

const OUTCOME: Record<string, { label: string; tone: 'green' | 'amber' | 'red' }> = { ok: { label: 'Done', tone: 'green' }, needs_approval: { label: 'Waiting for approval', tone: 'amber' }, denied: { label: 'Not allowed', tone: 'red' }, error: { label: 'Failed', tone: 'red' } };
const CALLER: Record<string, string> = { user: 'You', source: 'Job search', agent: 'Assistant', automation: 'Automation' };

function Logs({ servers }: { servers: any[] }) {
  const [f, setF] = useState({ page: 1, serverId: '' });
  const logs = useApi<any>(['mcp-logs', f], `/mcp/logs${qs({ ...f, limit: 25 })}`, { keep: true });
  return (
    <Card flush title="Tool calls" actions={<Select aria-label="Server" className="w-52" value={f.serverId} onChange={(e) => setF({ page: 1, serverId: e.target.value })}><option value="">All servers</option>{servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}>
      {logs.isLoading ? <div className="px-5 pb-5"><Loading /></div> : logs.isError ? <div className="px-5 pb-5"><ErrorBox error={logs.error} retry={() => logs.refetch()} /></div> : !logs.data.items.length ? <div className="px-5 pb-5"><Empty title="No calls yet" /></div> : (
        <table className={table.table}>
          <thead><tr>{['Time', 'Tool', 'Kind', 'Started by', 'Result', 'Duration', 'Size'].map((h) => <th key={h} className={cn(table.th, ['Kind', 'Duration', 'Size'].includes(h) && 'max-md:hidden')}>{h}</th>)}</tr></thead>
          <tbody>
            {logs.data.items.map((l: any) => (
              <tr key={l._id} className={table.row}>
                <td className={cn(table.td, 'whitespace-nowrap')}>{fmtDateTime(l.at)}</td>
                <td className={table.td}><code className="break-all text-xs">{l.tool}</code><span className="block text-xs text-muted">{l.serverName}</span></td>
                <td className={cn(table.td, 'max-md:hidden')}>{TIER[l.tier] ?? l.tier}</td>
                <td className={table.td}>{CALLER[l.caller] ?? l.caller}</td>
                <td className={table.td}><Badge tone={OUTCOME[l.outcome]?.tone} title={l.error ?? ''}>{OUTCOME[l.outcome]?.label ?? l.outcome}</Badge>{l.flags?.length > 0 && <Badge tone="red" className="ml-1" title={l.flags.join(', ')}>Instructions ignored</Badge>}</td>
                <td className={cn(table.td, 'max-md:hidden')}>{l.durationMs != null ? `${l.durationMs} ms` : '—'}</td>
                <td className={cn(table.td, 'max-md:hidden')}>{l.resultBytes != null ? `${Math.round(l.resultBytes / 102.4) / 10} KB` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {logs.data && <div className="px-5 pb-4"><Pager page={f.page} total={logs.data.total} limit={25} onPage={(page) => setF({ ...f, page })} /></div>}
    </Card>
  );
}

function McpManager() {
  const params = useSearchParams();
  const servers = useApi<any[]>(['mcp-servers'], '/mcp/servers');
  const [adding, setAdding] = useState(false);
  /** Null: the first one, and on a phone the list. */
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'servers' | 'logs'>('servers');
  useEffect(() => {
    const o = params.get('oauth');
    if (o === 'connected') toast.success('Signed in and connected');
    else if (o === 'error') toast.error('Sign-in did not complete');
  }, [params]);
  const list = servers.data ?? [];
  const cur = list.find((s) => s.id === open) ?? list[0];
  const add = <Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" /> Add server</Button>;
  return (
    <>
      <PageHeader title="MCP manager" subtitle="Every MCP server CareerOS can use, what its tools may do, and a log of each call. New servers are only added by you, never automatically." actions={add} />
      <Tabs label="MCP" value={tab} onChange={setTab} items={[{ value: 'servers', label: 'Servers' }, { value: 'logs', label: 'Tool calls' }]} />
      <div className="mt-5">
        {servers.isLoading ? <Loading rows={6} /> : servers.isError ? <ErrorBox error={servers.error} retry={() => servers.refetch()} /> : tab === 'logs' ? <Logs servers={list} /> : !list.length ? (
          <Empty title="No MCP servers yet" body="Add an official server (Dice, Indeed) or your own. Nothing connects until you add it." action={add} />
        ) : (
          <Split
            open={!!open}
            onBack={() => setOpen(null)}
            back="All servers"
            list={
              <ul className="rounded-card border border-line bg-panel p-2">
                {list.map((s) => {
                  const st = STATUS[s.status] ?? STATUS.registered;
                  return (
                    <li key={s.id}>
                      <button type="button" aria-current={cur?.id === s.id ? 'true' : undefined} onClick={() => setOpen(s.id)} className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left', cur?.id === s.id ? 'lg:bg-brand-soft' : 'hover:bg-panel-2')}>
                        <span aria-hidden className={cn('size-2 shrink-0 rounded-full', st.dot)} />
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{s.name}</span><span className="block text-xs text-muted">{TRUST[s.trust]?.label ?? s.trust} · {transport(s)} · {s.toolSummary.total ? `${s.toolSummary.enabled} of ${plural(s.toolSummary.total, 'tool')} on` : 'no tools yet'}</span></span>
                        <span className="shrink-0 text-xs text-soft">{st.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            }
            detail={cur && <ServerDetail key={cur.id} id={cur.id} onRemoved={() => setOpen(null)} />}
          />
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
