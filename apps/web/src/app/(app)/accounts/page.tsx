'use client';

import { ExternalLink, ShieldOff } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, ErrorBox, Loading, Modal, Notice, PageHeader, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const STATE: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | 'brand' | 'default' }> = {
  connected: { label: 'Connected', tone: 'green' },
  needs_auth: { label: 'Needs sign-in', tone: 'amber' },
  not_connected: { label: 'Not connected', tone: 'default' },
  not_configured: { label: 'Not configured', tone: 'default' },
  error: { label: 'Error', tone: 'red' },
  revoked: { label: 'Revoked', tone: 'default' },
  assisted: { label: 'Assisted mode', tone: 'brand' },
};

const METHOD: Record<string, string> = { official_api: 'Official API', mcp_tool: 'Official MCP tool', assisted: 'Assisted (you submit)', manual: 'Manual (link + drafts)', none: '—' };
const METHOD_TONE: Record<string, 'green' | 'brand' | 'amber' | 'default'> = { official_api: 'green', mcp_tool: 'green', assisted: 'brand', manual: 'amber', none: 'default' };

const GROUPS: Array<{ key: string; label: string }> = [
  { key: 'job_platforms', label: 'Job platforms' },
  { key: 'communication', label: 'Email' },
  { key: 'code', label: 'GitHub & portfolio' },
  { key: 'mcp', label: 'Other MCP servers' },
  { key: 'job_apis', label: 'Job APIs (keys)' },
  { key: 'calendar', label: 'Calendar' },
];

function AccountCard({ a, onRevoke }: { a: any; onRevoke: (a: any) => void }) {
  const st = STATE[a.state] ?? { label: a.state, tone: 'default' as const };
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4" data-testid={`account-${a.id}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{a.label}</div>
          {a.identifier && <div className="truncate text-xs text-muted" title={a.identifier}>{a.identifier}</div>}
        </div>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      <p className="text-xs leading-relaxed text-muted">{a.note}</p>
      {a.can && a.canCondition && <p className="text-[11px] font-medium text-amber-300">{a.canCondition}</p>}
      {a.can && (
        <div className={`flex flex-wrap gap-1 ${a.canCondition ? 'opacity-50' : ''}`}>
          {(['discover', 'apply', 'message', 'email'] as const).map((k) => (
            <Badge key={k} tone={METHOD_TONE[a.can[k]] ?? 'default'} title={METHOD[a.can[k]]}>{k}: {METHOD[a.can[k]] ?? a.can[k]}</Badge>
          ))}
        </div>
      )}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted">
        {a.scopes?.length > 0 && <><dt>Scopes</dt><dd className="break-words text-text">{a.scopes.join(', ')}</dd></>}
        {a.health && <><dt>Health</dt><dd className={a.health.ok ? 'text-green-300' : 'text-red-300'}>{a.health.detail}</dd></>}
        {a.lastSyncAt && <><dt>Last sync</dt><dd className="text-text">{fmtDateTime(a.lastSyncAt)}</dd></>}
        {a.tokenExpiry && <><dt>Token</dt><dd className="text-text">{a.tokenExpiry}</dd></>}
        {Object.entries(a.stats ?? {}).map(([k, v]) => <FragmentStat key={k} k={k} v={v as number} />)}
      </dl>
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {a.actions?.connectHref && (
          <Link href={a.actions.connectHref} className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs hover:border-brand/50">
            {a.state === 'connected' ? 'Manage' : a.state === 'assisted' ? 'Open' : a.state === 'needs_auth' || a.state === 'revoked' || a.state === 'error' ? 'Reconnect' : 'Connect'} <ExternalLink className="size-3" />
          </Link>
        )}
        {a.actions?.revoke && (
          <Button size="sm" variant="ghost" onClick={() => onRevoke(a)}>
            <ShieldOff className="size-3.5" /> Revoke
          </Button>
        )}
      </div>
    </div>
  );
}

function FragmentStat({ k, v }: { k: string; v: number }) {
  const label = k.replace(/([A-Z])/g, ' $1').toLowerCase();
  return (
    <>
      <dt className="capitalize">{label}</dt>
      <dd className="text-text">{v}</dd>
    </>
  );
}

export default function Accounts() {
  const q = useApi<any>(['accounts'], '/accounts');
  const [tab, setTab] = useState<'accounts' | 'matrix'>('accounts');
  const [confirm, setConfirm] = useState<any>(null);
  const revoke = useAction((id: string) => api<any>(`/accounts/${encodeURIComponent(id)}/revoke`, { body: { confirm: true } }), {
    invalidate: [['accounts'], ['mcp-servers'], ['job-sources'], ['email-status']],
    onSuccess: (r: any) => setConfirm({ done: r }),
  });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const accounts: any[] = q.data.accounts;
  const connected = accounts.filter((a) => a.state === 'connected').length;
  return (
    <>
      <PageHeader
        title="Accounts & Integrations"
        subtitle={`${connected} connected · ${accounts.length} total. Each status comes from a live check. Passwords are never stored; tokens and keys are encrypted and never shown.`}
      />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'accounts', label: 'Accounts' }, { value: 'matrix', label: 'What CareerOS can do per platform' }]} />
      <div className="mt-4 space-y-6">
        {tab === 'accounts' ? (
          GROUPS.map((g) => {
            const items = accounts.filter((a) => a.group === g.key);
            if (!items.length) return null;
            return (
              <section key={g.key}>
                <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{g.label}</h2>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {items.map((a) => <AccountCard key={a.id} a={a} onRevoke={setConfirm} />)}
                </div>
              </section>
            );
          })
        ) : (
          <Card title="Capability matrix">
            <Notice>
              The method CareerOS uses for each action, in order of preference: official API → verified official MCP tool → assisted (CareerOS opens the real page and prefills; you click Submit) → manual (drafts and the link). External actions always need your approval.
            </Notice>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-muted">
                  <tr><th className="py-2">Platform</th><th>Find jobs</th><th>Apply</th><th>Message</th><th>Email</th><th>Prefill forms</th><th>Notes</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {q.data.capabilities.map((c: any) => (
                    <tr key={c.key} className="align-top">
                      <td className="py-2 pr-2 font-medium">{c.label}</td>
                      {(['discover', 'apply', 'message', 'email'] as const).map((k) => <td key={k} className="pr-2"><Badge tone={METHOD_TONE[c[k]] ?? 'default'}>{METHOD[c[k]]}</Badge></td>)}
                      <td className="pr-2">{c.assistedFill ? <Badge tone="brand">yes, you submit</Badge> : <Badge>no</Badge>}</td>
                      <td className="max-w-md py-2 text-muted">{c.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
        <Card title="Permission tiers">
          <ul className="space-y-1 text-sm">
            {Object.entries(q.data.tiers).map(([k, v]) => <li key={k}><Badge tone={k === 'external' ? 'red' : k === 'prepare' ? 'amber' : 'green'}>{k}</Badge> <span className="text-muted">{String(v)}</span></li>)}
          </ul>
          <p className="mt-2 text-xs text-muted">Every request and decision is listed in <Link className="text-brand-2" href="/approvals">Approvals</Link>.</p>
        </Card>
      </div>
      {confirm && (
        <Modal open onClose={() => setConfirm(null)} title={confirm.done ? 'Revoked' : `Revoke ${confirm.label}?`}>
          {confirm.done ? (
            <div className="space-y-3 text-sm">
              <p>Access removed from CareerOS.</p>
              {confirm.done.revokedAtGoogle === false && <Notice tone="amber">Google did not confirm the revocation. Remove CareerOS at myaccount.google.com/permissions too.</Notice>}
              {confirm.done.note && <Notice tone="amber">{confirm.done.note}</Notice>}
              <div className="flex justify-end"><Button onClick={() => setConfirm(null)}>Close</Button></div>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p>CareerOS deletes the stored token or key{confirm.platform === 'gmail' || confirm.mode === 'mcp' ? ' and asks the provider to revoke it' : ''}. Features that need it stop until you connect again.</p>
              {confirm.actions?.revokeNote && <Notice tone="amber">{confirm.actions.revokeNote}</Notice>}
              <div className="flex justify-end gap-2">
                <Button onClick={() => setConfirm(null)}>Cancel</Button>
                <Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate(confirm.id)}>Revoke</Button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
