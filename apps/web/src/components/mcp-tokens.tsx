'use client';

import { Copy, KeyRound, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, Field, Input, Loading, Modal, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const SCOPE_INFO: Record<string, string> = {
  read: 'Read jobs, matches, profile summary, applications and statuses. Verify that a job is still open.',
  prepare: 'Import jobs, recompute matches, generate documents and drafts, open application sessions, set early-stage statuses, create reminders. Can open approval requests but never approve them.',
  send_approved: 'Run a send that you already approved in CareerOS, using the one-time code you hand to the client.',
};

/** Settings → MCP access tokens: create (shown once), list, revoke. */
export function McpTokensTab() {
  const all = useApi<any[]>(['mcp-tokens'], '/mcp-tokens');
  // Keys of the browser button are kept with it, in Accounts.
  const tokens = { isLoading: all.isLoading, data: all.data?.filter((t) => !t.scopes.includes('capture')) };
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

