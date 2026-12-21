'use client';

import { Copy, Cpu, Download, KeyRound, LogOut, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Pager, Select, Tabs } from '@/components/ui';
import { api, download } from '@/lib/api';
import { DEFAULT_MATCH_WEIGHTS, NOTIFICATION_TYPES, fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

type Tab = 'ai' | 'matching' | 'notifications' | 'security' | 'mcp' | 'data';
const KIND_DEFAULTS: Record<string, { baseUrl: string; model: string }> = {
  ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:7b-instruct' },
  openai_compatible: { baseUrl: 'https://api.openai.com/v1', model: '' },
  anthropic: { baseUrl: '', model: '' },
};

function ProviderModal({ p, onClose }: { p?: any; onClose: () => void }) {
  const [f, setF] = useState({
    id: p?.id ?? '', kind: p?.kind ?? 'ollama', label: p?.label ?? 'Local Ollama', baseUrl: p?.baseUrl ?? KIND_DEFAULTS.ollama.baseUrl, model: p?.model ?? KIND_DEFAULTS.ollama.model,
    embeddingModel: p?.embeddingModel ?? '', apiKey: '', enabled: p?.enabled ?? true, allowPersonalData: p?.allowPersonalData ?? false, inputCostPerMTok: p?.inputCostPerMTok ?? 0, outputCostPerMTok: p?.outputCostPerMTok ?? 0,
  });
  const hosted = f.kind !== 'ollama';
  const body: any = { kind: f.kind, label: f.label, baseUrl: f.baseUrl || null, model: f.model, embeddingModel: f.embeddingModel || null, enabled: f.enabled, allowPersonalData: f.allowPersonalData, inputCostPerMTok: Number(f.inputCostPerMTok), outputCostPerMTok: Number(f.outputCostPerMTok) };
  if (f.apiKey) body.apiKey = f.apiKey;
  const save = useAction(() => (p ? api(`/settings/ai/providers/${p.id}`, { method: 'PUT', body }) : api('/settings/ai/providers', { body: { ...body, id: f.id } })), { success: 'Provider saved', invalidate: [['settings']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={p ? `Edit ${p.label}` : 'Add AI provider'}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Id" hint="lowercase letters, digits, dashes"><Input value={f.id} disabled={!!p} onChange={(e) => setF({ ...f, id: e.target.value.toLowerCase() })} placeholder="local-ollama" /></Field>
          <Field label="Kind">
            <Select value={f.kind} disabled={!!p} onChange={(e) => setF({ ...f, kind: e.target.value, ...KIND_DEFAULTS[e.target.value], allowPersonalData: e.target.value === 'ollama' ? f.allowPersonalData : false })}>
              <option value="ollama">Ollama (local)</option><option value="openai_compatible">OpenAI-compatible (OpenAI, Groq, OpenRouter, LM Studio, vLLM…)</option><option value="anthropic">Anthropic</option>
            </Select>
          </Field>
        </div>
        <Field label="Label"><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        {f.kind !== 'anthropic' && <Field label="Base URL"><Input value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Chat model"><Input value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} placeholder="model name exactly as the provider lists it" /></Field>
          <Field label="Embedding model (optional)"><Input value={f.embeddingModel} onChange={(e) => setF({ ...f, embeddingModel: e.target.value })} placeholder={f.kind === 'ollama' ? 'nomic-embed-text' : ''} /></Field>
        </div>
        {hosted && <Field label="API key" hint={p?.hasApiKey ? `Saved: ${p.apiKeyMasked} (leave empty to keep)` : 'Encrypted at rest; never returned to the browser.'}><Input type="password" autoComplete="off" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} /></Field>}
        {hosted && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Input cost $/M tokens"><Input type="number" min={0} step="0.01" value={f.inputCostPerMTok} onChange={(e) => setF({ ...f, inputCostPerMTok: Number(e.target.value) })} /></Field>
            <Field label="Output cost $/M tokens"><Input type="number" min={0} step="0.01" value={f.outputCostPerMTok} onChange={(e) => setF({ ...f, outputCostPerMTok: Number(e.target.value) })} /></Field>
          </div>
        )}
        <label className="flex items-start gap-2 rounded-lg border border-line p-3 text-sm">
          <input type="checkbox" className="mt-1" checked={f.allowPersonalData} onChange={(e) => setF({ ...f, allowPersonalData: e.target.checked })} />
          <span><b>Allow personal data</b> (resume, profile, applications) to be sent to this provider.{hosted ? <span className="block text-xs text-warn">This is a hosted service: your data leaves your machine and is handled under the provider’s terms. Without this consent, CareerOS only sends non-personal tasks to it.</span> : <span className="block text-xs text-muted">Local provider: data stays on this machine.</span>}</span>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Enabled</label>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.id || !f.model} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

function AiTab({ s }: { s: any }) {
  const [edit, setEdit] = useState<any>(null);
  const hw = useApi<any>(['hardware'], '/settings/ai/hardware');
  const usage = useApi<any[]>(['ai-usage'], '/settings/ai/usage');
  const remove = useAction((id: string) => api(`/settings/ai/providers/${id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: [['settings']] });
  const test = useAction((id: string) => api<any>(`/settings/ai/providers/${id}/test`, { method: 'POST' }), { invalidate: [['ai-usage']], onSuccess: (r) => (r.ok ? toast.success(`OK${r.sample ? `: “${r.sample}”` : ''}`) : toast.error(r.detail ?? 'Unreachable')) });
  const setDefault = useAction((v: { defaultProviderId?: string | null; fallbackProviderIds?: string[] }) => api('/settings/ai', { method: 'PUT', body: v }), { success: 'Saved', invalidate: [['settings']] });
  const providers: any[] = s.ai.providers;
  return (
    <div className="space-y-4">
      <Card title="Providers" actions={<Button size="sm" variant="primary" onClick={() => setEdit({})}><Plus className="size-4" /> Add</Button>}>
        {!providers.length ? <Notice>No AI provider configured. Matching, parsing and drafting still work with deterministic templates. Add a local Ollama for private AI features.</Notice> : (
          <ul className="divide-y divide-line">
            {providers.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{p.label} {s.ai.defaultProviderId === p.id && <Badge tone="brand">default</Badge>} {!p.enabled && <Badge>disabled</Badge>}</div>
                  <div className="text-xs text-muted">{p.kind} · {p.model}{p.baseUrl ? ` · ${p.baseUrl}` : ''} · {p.allowPersonalData ? <span className="text-warn">personal data allowed</span> : 'no personal data'}</div>
                </div>
                <Button size="sm" onClick={() => test.mutate(p.id)} loading={test.isPending && test.variables === p.id}>Test</Button>
                {s.ai.defaultProviderId !== p.id && <Button size="sm" variant="ghost" onClick={() => setDefault.mutate({ defaultProviderId: p.id })}>Make default</Button>}
                <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>Edit</Button>
                <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => confirm(`Remove ${p.label}?`) && remove.mutate(p.id)}><Trash2 className="size-3.5" /></Button>
              </li>
            ))}
          </ul>
        )}
        {providers.length > 1 && (
          <div className="mt-3 text-sm">
            <Field label="Fallback order (if the default fails)" group>
              <div className="flex flex-wrap gap-3">{providers.filter((p) => p.id !== s.ai.defaultProviderId).map((p) => (
                <label key={p.id} className="flex items-center gap-1.5"><input type="checkbox" checked={s.ai.fallbackProviderIds.includes(p.id)} onChange={(e) => setDefault.mutate({ fallbackProviderIds: e.target.checked ? [...s.ai.fallbackProviderIds, p.id] : s.ai.fallbackProviderIds.filter((x: string) => x !== p.id) })} />{p.label}</label>
              ))}</div>
            </Field>
          </div>
        )}
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><Cpu className="size-4" /> This server’s hardware</span>}>
          {hw.data && (
            <div className="space-y-2 text-sm">
              <div className="text-xs text-muted">{hw.data.cpu} · {hw.data.cores} cores · {hw.data.ramGb} GB RAM ({hw.data.freeGb} GB free) · disk free {hw.data.diskFreeGb ?? '?'} GB</div>
              <Notice>{hw.data.recommendation.reason}{hw.data.recommendation.model && <> Suggested: <code>ollama pull {hw.data.recommendation.model}</code> and <code>ollama pull {hw.data.recommendation.embeddingModel}</code>.</>}</Notice>
              <p className="text-xs text-muted">{hw.data.gpu}</p>
            </div>
          )}
        </Card>
        <Card title="Usage, last 30 days">
          {!usage.data?.length ? <p className="text-sm text-muted">No provider calls yet.</p> : (
            <table className="w-full text-xs"><thead className="text-left text-muted"><tr><th>Provider</th><th>Task</th><th>Calls</th><th>Fail</th><th>Tokens in/out</th><th>Cost</th></tr></thead>
              <tbody>{usage.data.map((r, i) => <tr key={i} className="border-t border-line"><td className="py-1">{r.providerId}</td><td>{r.task}</td><td>{r.calls}</td><td>{r.failures}</td><td>{r.inputTokens ?? 0}/{r.outputTokens ?? 0}</td><td>${(r.costUsd ?? 0).toFixed(4)}</td></tr>)}</tbody></table>
          )}
        </Card>
      </div>
      {edit && <ProviderModal p={edit.id ? edit : undefined} onClose={() => setEdit(null)} />}
    </div>
  );
}

const WEIGHT_LABELS: Record<string, string> = { skills: 'Skills', experience: 'Experience', projects: 'Projects', responsibilities: 'Responsibilities', seniority: 'Seniority', location: 'Location', other: 'Other (type, salary, mode)' };

function MatchingTab({ s }: { s: any }) {
  const [w, setW] = useState<Record<string, number>>(s.matchWeights);
  const total = Object.values(w).reduce((a, b) => a + Number(b), 0);
  const save = useAction((weights: Record<string, number>) => api('/settings/ai', { method: 'PUT', body: { matchWeights: weights } }), { success: 'Weights saved. Recompute matches to apply them.', invalidate: [['settings']] });
  const recompute = useAction(() => api('/job-matches/recompute', { body: { force: true } }), { success: 'Matches recomputed', invalidate: [['matches']] });
  return (
    <Card title="Match score weights">
      <p className="mb-3 text-sm text-muted">The match score is a deterministic, explainable fit between your verified profile and the job text. It is <b>not</b> a probability of being hired. Weights are normalized to 100.</p>
      <div className="space-y-3">
        {Object.keys(DEFAULT_MATCH_WEIGHTS).map((k) => (
          <div key={k} className="flex items-center gap-3 text-sm">
            <span className="w-48">{WEIGHT_LABELS[k]}</span>
            <input type="range" min={0} max={60} value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} className="flex-1 accent-[#8b5cf6]" aria-label={WEIGHT_LABELS[k]} />
            <span className="w-16 text-right tabular-nums">{w[k]} <span className="text-xs text-muted">({total ? Math.round((w[k] / total) * 100) : 0}%)</span></span>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" disabled={!total} loading={save.isPending} onClick={() => save.mutate(w)}>Save weights</Button>
        <Button onClick={() => setW({ ...DEFAULT_MATCH_WEIGHTS })}>Reset to default (30/20/15/15/10/5/5)</Button>
        <Button variant="ghost" loading={recompute.isPending} onClick={() => recompute.mutate(undefined)}>Recompute all matches</Button>
      </div>
    </Card>
  );
}

const NOTIF_LABELS: Record<string, string> = { high_match: 'High match found', freelance: 'New freelance project', daily_report: 'Daily / weekly report', follow_up: 'Follow-up due', interview: 'Interview reminder', recruiter: 'Recruiter follow-up', integration_failure: 'Integration failure', system: 'System' };

function NotificationsTab({ s }: { s: any }) {
  const n = s.notifications ?? {};
  const [f, setF] = useState({ inApp: n.inApp ?? true, browser: n.browser ?? false, highMatchThreshold: n.highMatchThreshold ?? 75, types: Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, n.types?.[t] ?? true])) as Record<string, boolean> });
  const [perm, setPerm] = useState<string>('default');
  useEffect(() => {
    setPerm(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  }, []);
  const save = useAction(async () => {
    if (f.browser && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      const r = await Notification.requestPermission();
      setPerm(r);
      if (r !== 'granted') throw new Error('The browser blocked notifications. Allow them for this site and try again.');
    }
    localStorage.setItem('cos_browser_notif', f.browser ? '1' : '0');
    return api('/settings/notifications', { method: 'PUT', body: f });
  }, { success: 'Notification settings saved', invalidate: [['settings']] });
  return (
    <Card title="Notifications">
      <div className="space-y-3 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.inApp} onChange={(e) => setF({ ...f, inApp: e.target.checked })} /> In-app notifications (bell)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.browser} onChange={(e) => setF({ ...f, browser: e.target.checked })} /> Browser notifications while CareerOS is open <span className="text-xs text-muted">(permission: {perm})</span></label>
        <Field label="High-match threshold"><Input type="number" min={0} max={100} className="w-28" value={f.highMatchThreshold} onChange={(e) => setF({ ...f, highMatchThreshold: Number(e.target.value) })} /></Field>
        <div className="grid gap-1.5 sm:grid-cols-2">{NOTIFICATION_TYPES.map((t) => <label key={t} className="flex items-center gap-2"><input type="checkbox" checked={f.types[t]} onChange={(e) => setF({ ...f, types: { ...f.types, [t]: e.target.checked } })} /> {NOTIF_LABELS[t] ?? t}</label>)}</div>
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button>
      </div>
    </Card>
  );
}

function SecurityTab() {
  const sessions = useApi<any[]>(['sessions'], '/auth/sessions');
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const change = useAction(() => api('/auth/change-password', { body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } }), { success: 'Password changed. Other sessions were signed out.', invalidate: [['sessions']], onSuccess: () => setPw({ currentPassword: '', newPassword: '', confirm: '' }) });
  const revoke = useAction((id: string) => api(`/auth/sessions/${id}`, { method: 'DELETE' }), { success: 'Session revoked', invalidate: [['sessions']] });
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Change password">
        <div className="space-y-3">
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
          <Field label="New password" hint="At least 10 characters, with letters and a number"><Input type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
          <Field label="Confirm"><Input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
          {pw.confirm && pw.confirm !== pw.newPassword && <p className="text-xs text-accent">Passwords do not match.</p>}
          <Button variant="primary" disabled={!pw.currentPassword || pw.newPassword.length < 10 || pw.newPassword !== pw.confirm} loading={change.isPending} onClick={() => change.mutate(undefined)}>Change password</Button>
        </div>
      </Card>
      <Card title="Active sessions">
        <ul className="divide-y divide-line text-sm">
          {sessions.data?.map((s) => (
            <li key={s.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1"><div className="truncate text-xs" title={s.userAgent}>{s.userAgent ?? 'Unknown device'}</div><div className="text-[11px] text-muted">{s.ip} · last seen {fmtDateTime(s.lastSeenAt)}</div></div>
              {s.current ? <Badge tone="green">this device</Badge> : <Button size="sm" variant="ghost" aria-label="Revoke" onClick={() => revoke.mutate(s.id)}><LogOut className="size-3.5" /></Button>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const SCOPE_INFO: Record<string, string> = {
  read: 'Read jobs, matches, profile summary, applications and statuses. Verify that a job is still open.',
  prepare: 'Import jobs, recompute matches, generate documents and drafts, open application sessions, set early-stage statuses, create reminders. Can open approval requests but never approve them.',
  send_approved: 'Run a send that you already approved in CareerOS, using the one-time code you hand to the client.',
};

function McpTokensTab() {
  const tokens = useApi<any[]>(['mcp-tokens'], '/mcp-tokens');
  const [form, setForm] = useState({ name: '', scopes: ['read'] as string[], expiresInDays: 90 });
  const [shown, setShown] = useState<string | null>(null);
  const create = useAction(() => api<any>('/mcp-tokens', { body: form }), { invalidate: [['mcp-tokens']], onSuccess: (r) => { setShown(r.token); setForm({ name: '', scopes: ['read'], expiresInDays: 90 }); } });
  const revoke = useAction((id: string) => api(`/mcp-tokens/${id}`, { method: 'DELETE' }), { success: 'Token revoked', invalidate: [['mcp-tokens']] });
  const toggle = (s: string) => setForm((f) => ({ ...f, scopes: f.scopes.includes(s) ? f.scopes.filter((x) => x !== s) : [...f.scopes, s] }));
  return (
    <div className="space-y-4">
      <Notice tone="brand">
        These tokens let an MCP client (Claude Desktop, Claude Code, another agent) use the CareerOS MCP servers. A token reaches only an explicit allowlist of routes. It can never approve an external action, change settings, connect accounts, delete data, mark an application as applied or submitted, or manage tokens. See docs/MCP_SERVERS.md.
      </Notice>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Create a token">
          <div className="space-y-3">
            <Field label="Name" hint="Where you will use it, e.g. Claude Desktop on my laptop"><Input value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-xs text-muted">Scopes</legend>
              {Object.entries(SCOPE_INFO).map(([s, info]) => (
                <label key={s} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={form.scopes.includes(s)} onChange={() => toggle(s)} aria-label={`Scope ${s}`} />
                  <span><span className="font-mono text-xs">{s}</span><span className="block text-xs text-muted">{info}</span></span>
                </label>
              ))}
            </fieldset>
            <Field label="Expires after">
              <Select value={form.expiresInDays} onChange={(e) => setForm({ ...form, expiresInDays: Number(e.target.value) })}>
                {[7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} days</option>)}
              </Select>
            </Field>
            <Button variant="primary" disabled={form.name.trim().length < 2 || !form.scopes.length} loading={create.isPending} onClick={() => create.mutate(undefined)}><KeyRound className="size-4" /> Create token</Button>
          </div>
        </Card>
        <Card title="Your tokens">
          {tokens.isLoading ? <Loading /> : !tokens.data?.length ? <p className="text-sm text-muted">No tokens yet.</p> : (
            <ul className="divide-y divide-line text-sm">
              {tokens.data.map((t) => {
                const id = t.id ?? t._id;
                const dead = t.revokedAt || new Date(t.expiresAt) < new Date();
                return (
                  <li key={id} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{t.name} <span className="font-mono text-xs text-muted">{t.prefix}…</span></div>
                      <div className="text-[11px] text-muted">{t.scopes.join(', ')} · expires {fmtDateTime(t.expiresAt)} · last used {t.lastUsedAt ? fmtDateTime(t.lastUsedAt) : 'never'}</div>
                    </div>
                    {t.revokedAt ? <Badge>revoked</Badge> : dead ? <Badge>expired</Badge> : <Button size="sm" variant="ghost" aria-label={`Revoke ${t.name}`} onClick={() => revoke.mutate(String(id))}><Trash2 className="size-3.5" /></Button>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
      <Modal open={!!shown} onClose={() => setShown(null)} title="Copy your token now">
        <div className="space-y-3">
          <Notice tone="amber">CareerOS stores only a hash of this token and cannot show it again. Put it in your MCP client's environment as CAREEROS_TOKEN. Do not paste it into a chat or commit it.</Notice>
          <div className="flex items-center gap-2">
            <code data-testid="new-token" className="min-w-0 flex-1 break-all rounded-lg border border-line bg-bg/40 p-2 font-mono text-xs">{shown}</code>
            <Button size="sm" aria-label="Copy token" onClick={() => { navigator.clipboard?.writeText(shown ?? '').then(() => toast.success('Copied'), () => toast.error('Copy failed: select and copy it by hand')); }}><Copy className="size-3.5" /></Button>
          </div>
          <div className="flex justify-end"><Button variant="primary" onClick={() => setShown(null)}>I have copied it</Button></div>
        </div>
      </Modal>
    </div>
  );
}

function DataTab() {
  const [page, setPage] = useState(1);
  const audit = useApi<any>(['audit', page], `/audit-logs?page=${page}&limit=20`);
  const [del, setDel] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const router = useRouter();
  const wipe = useAction(() => api('/data/delete', { body: { confirm: confirmText } }), { success: 'All career data deleted. Your login was kept.', onSuccess: () => { setDel(false); router.push('/dashboard'); } });
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Export your data">
          <p className="mb-3 text-sm text-muted">Download everything (profile, jobs, matches, applications, recruiters, documents metadata, settings) as JSON. Secrets and API keys are removed.</p>
          <Button loading={busy} onClick={async () => { setBusy(true); try { await download('/data/export', 'careeros-export.json'); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } }}><Download className="size-4" /> Export JSON</Button>
        </Card>
        <Card title={<span className="flex items-center gap-2 text-accent"><ShieldAlert className="size-4" /> Delete all career data</span>}>
          <p className="mb-3 text-sm text-muted">Permanently deletes your profile, resumes, uploaded files, jobs, applications, recruiters, emails and history. Your login account is kept. This cannot be undone. Export first.</p>
          <Button variant="danger" onClick={() => setDel(true)}>Delete data…</Button>
        </Card>
      </div>
      <Card title="Audit log">
        {audit.isLoading ? <Loading /> : (
          <>
            <table className="w-full text-xs"><thead className="text-left text-muted"><tr><th className="py-1">When</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
              <tbody>{audit.data?.items.map((a: any) => <tr key={a._id} className="border-t border-line align-top"><td className="whitespace-nowrap py-1 pr-2">{fmtDateTime(a.createdAt)}</td><td className="pr-2">{a.action}</td><td className="pr-2">{a.entity ?? ''}</td><td className="max-w-md truncate text-muted" title={a.meta ? JSON.stringify(a.meta) : ''}>{a.meta ? JSON.stringify(a.meta) : ''}</td></tr>)}</tbody></table>
            {audit.data && <Pager page={page} total={audit.data.total} limit={20} onPage={setPage} />}
          </>
        )}
      </Card>
      <Modal open={del} onClose={() => setDel(false)} title="Delete all career data">
        <div className="space-y-3">
          <Notice tone="red">Type <b>DELETE</b> to confirm. This removes all your career data and files from this server.</Notice>
          <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="DELETE" aria-label="Confirmation" />
          <div className="flex justify-end gap-2"><Button onClick={() => setDel(false)}>Cancel</Button><Button variant="danger" disabled={confirmText !== 'DELETE'} loading={wipe.isPending} onClick={() => wipe.mutate(undefined)}>Delete everything</Button></div>
        </div>
      </Modal>
    </div>
  );
}

function SettingsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const initial = (params.get('tab') as Tab) ?? 'ai';
  const [tab, setTab] = useState<Tab>(['ai', 'matching', 'notifications', 'security', 'mcp', 'data'].includes(initial) ? initial : 'ai');
  const s = useApi<any>(['settings'], '/settings');
  useEffect(() => {
    const g = params.get('gmail');
    if (params.get('tab') === 'integrations') {
      if (g === 'connected') toast.success('Gmail connected');
      else if (g) toast.error(`Gmail connection failed: ${g}`);
      router.replace('/integrations');
    }
  }, [params, router]);
  return (
    <>
      <PageHeader title="Settings" subtitle="AI providers, matching, notifications, security and your data." />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'ai', label: 'AI providers' }, { value: 'matching', label: 'Matching' }, { value: 'notifications', label: 'Notifications' }, { value: 'security', label: 'Security' }, { value: 'mcp', label: 'MCP access tokens' }, { value: 'data', label: 'Data & audit' }]} />
      <div className="mt-4">
        {s.isLoading ? <Loading /> : s.error ? <ErrorBox error={s.error} /> : tab === 'ai' ? <AiTab s={s.data} /> : tab === 'matching' ? <MatchingTab s={s.data} /> : tab === 'notifications' ? <NotificationsTab s={s.data} /> : tab === 'security' ? <SecurityTab /> : tab === 'mcp' ? <McpTokensTab /> : <DataTab />}
      </div>
    </>
  );
}

export default function Settings() {
  return <Suspense fallback={<Loading />}><SettingsInner /></Suspense>;
}
