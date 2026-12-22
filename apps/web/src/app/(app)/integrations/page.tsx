'use client';

import { CheckCircle2, ExternalLink, KeyRound, Mail, PlugZap, RefreshCw, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Tabs, LinkButton } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { BoardSuggestions, CustomSources } from '@/components/source-builder';

const STATE: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | 'default' | 'brand' }> = {
  connected: { label: 'Connected (health check passed)', tone: 'green' },
  not_verified: { label: 'Enabled, not verified yet', tone: 'amber' },
  needs_credentials: { label: 'Needs credentials', tone: 'amber' },
  disabled: { label: 'Disabled', tone: 'default' },
  error: { label: 'Error', tone: 'red' },
  manual_only: { label: 'Manual only', tone: 'brand' },
};
const ACCESS: Record<string, string> = { public_api: 'Public API', api_key: 'API key', company_board: 'Company job board API', feed: 'RSS / feed', mcp: 'MCP tool', manual: 'Manual (no permitted API)' };

function SourceModal({ src, onClose }: { src: any; onClose: () => void }) {
  const [creds, setCreds] = useState<Record<string, string>>({});
  const defs: any[] = src.optionDefs ?? [];
  const [opts, setOpts] = useState<Record<string, string>>(Object.fromEntries(defs.map((o) => [o.key, String(src.options?.[o.key] ?? '')])));
  const save = useAction(() => api(`/job-sources/${src.key}`, { method: 'PUT', body: { ...(Object.keys(creds).length ? { credentials: creds } : {}), options: opts } }), { success: 'Saved', invalidate: [['sources']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Configure ${src.label}`}>
      <div className="space-y-3">
        {src.credentials.map((c: any) => (
          <Field key={c.key} label={c.label} hint={src.credentialsSet?.[c.key] ? `Saved: ${src.credentialsSet[c.key]} (leave empty to keep)` : 'Stored encrypted (AES-256-GCM) on your server.'}>
            <Input type={c.secret ? 'password' : 'text'} autoComplete="off" value={creds[c.key] ?? ''} onChange={(e) => setCreds({ ...creds, [c.key]: e.target.value })} />
          </Field>
        ))}
        {defs.map((o) => (
          <Field key={o.key} label={o.label} hint={o.help}>
            <Input value={opts[o.key] ?? ''} onChange={(e) => setOpts({ ...opts, [o.key]: e.target.value })} />
          </Field>
        ))}
        {!src.credentials.length && !defs.length && <p className="text-sm text-muted">This source needs no configuration.</p>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

function Sources() {
  const q = useApi<any[]>(['sources'], '/job-sources');
  const [edit, setEdit] = useState<any>(null);
  const toggle = useAction((v: { key: string; enabled: boolean }) => api(`/job-sources/${v.key}`, { method: 'PUT', body: { enabled: v.enabled } }), { invalidate: [['sources']] });
  const health = useAction((key: string) => api<{ ok: boolean; detail: string }>(`/job-sources/${key}/health`, { method: 'POST' }), { success: (r) => (r.ok ? `Healthy: ${r.detail}` : `Failed: ${r.detail}`), invalidate: [['sources']] });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const auto = q.data!.filter((s) => s.access !== 'manual' && !s.custom);
  return (
    <div className="space-y-3">
      <Notice>A source counts as <b>connected</b> only after its health check really reached the provider. Nothing is scraped: every automated source uses a documented API or feed, and its terms are shown below.</Notice>
      <div className="grid gap-3 md:grid-cols-2">
        {auto.map((s) => {
          const st = STATE[s.state] ?? STATE.disabled;
          return (
            <Card key={s.key} title={<span className="flex items-center gap-2">{s.label}<Badge tone={st.tone}>{st.label}</Badge></span>} actions={<a href={s.website} target="_blank" rel="noreferrer" className="text-muted hover:text-text" aria-label="Website"><ExternalLink className="size-4" /></a>}>
              <p className="mb-2 text-xs text-muted">{s.description}</p>
              <dl className="mb-3 grid grid-cols-[90px_1fr] gap-x-2 gap-y-0.5 text-xs">
                <dt className="text-muted">Access</dt><dd>{ACCESS[s.access]}</dd>
                <dt className="text-muted">Coverage</dt><dd>{s.coverage}</dd>
                <dt className="text-muted">Rate limit</dt><dd>{s.rateLimit}</dd>
                <dt className="text-muted">Terms</dt><dd>{s.terms}</dd>
                {s.missingCredentials.length > 0 && (<><dt className="text-muted">Missing</dt><dd className="text-warn">{s.missingCredentials.join(', ')}</dd></>)}
                <dt className="text-muted">Last run</dt><dd>{s.lastRunAt ? `${fmtDateTime(s.lastRunAt)} · ${s.lastStatus}${s.lastCount != null ? ` · ${s.lastCount} jobs` : ''}` : 'never'}</dd>
                {s.health && (<><dt className="text-muted">Health</dt><dd className={s.health.ok ? 'text-ok' : 'text-accent'}>{s.health.ok ? 'OK' : 'Failed'} · {s.health.detail}</dd></>)}
                {s.lastError && (<><dt className="text-muted">Last error</dt><dd className="text-accent">{s.lastError}</dd></>)}
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={s.enabled ? 'secondary' : 'primary'} disabled={s.missingCredentials.length > 0 && !s.enabled} onClick={() => toggle.mutate({ key: s.key, enabled: !s.enabled })}>{s.enabled ? 'Disable' : 'Enable'}</Button>
                <Button size="sm" onClick={() => health.mutate(s.key)} loading={health.isPending && health.variables === s.key}><RefreshCw className="size-3.5" /> Test</Button>
                {(s.credentials.length > 0 || s.optionDefs?.length > 0) && <Button size="sm" variant="ghost" onClick={() => setEdit(s)}><KeyRound className="size-3.5" /> Configure</Button>}
              </div>
            </Card>
          );
        })}
      </div>
      {edit && <SourceModal src={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function Manual() {
  const q = useApi<any[]>(['sources'], '/job-sources');
  const links = useApi<any[]>(['search-links'], '/job-sources/search-links');
  if (q.isLoading) return <Loading />;
  const manual = q.data?.filter((s) => s.access === 'manual') ?? [];
  return (
    <div className="space-y-3">
      <Notice tone="amber">These platforms offer no permitted API for personal job search, and CareerOS does not log in to them, scrape them or get around their protections. Use the search links below, then bring a job in with <b>Import job</b> (paste the URL or text) or <Link className="underline" href="/hiring-posts">Hiring posts</Link>.</Notice>
      <div className="grid gap-3 md:grid-cols-2">
        {manual.map((s) => {
          const l = links.data?.find((x) => x.key === s.key);
          return (
            <Card key={s.key} title={s.label}>
              <p className="mb-2 text-xs text-muted">{s.manualWorkflow ?? s.description}</p>
              <p className="mb-2 text-[11px] text-muted">Terms: {s.terms}</p>
              {l && (
                <details>
                  <summary className="cursor-pointer text-xs text-brand-2">{l.links.length} saved searches (your titles × priority locations)</summary>
                  <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs">{l.links.map((x: any) => <li key={x.url}><a className="hover:text-brand-2" href={x.url} target="_blank" rel="noreferrer">{x.title} · {x.location} ↗</a></li>)}</ul>
                </details>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

/** Reading answers is off until the user switches it on, and Google's permission is wider than what CareerOS uses. */
function GmailReading({ r, pending, onAllow, onSwitch }: { r: { allowed: boolean; enabled: boolean; lastCheckedAt: string | null; lastError: string | null }; pending: boolean; onAllow: () => void; onSwitch: (on: boolean) => void }) {
  return (
    <div className="mb-3 rounded-xl border border-line px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">Read answers to your job emails <Badge tone={r.enabled ? 'green' : 'default'}>{r.enabled ? 'on' : 'off'}</Badge></span>
        {r.allowed ? <Button size="sm" loading={pending} onClick={() => onSwitch(!r.enabled)}>{r.enabled ? 'Switch off' : 'Switch on'}</Button> : <Button size="sm" loading={pending} onClick={onAllow}>Allow in Google</Button>}
      </div>
      <p className="mt-1.5 text-xs text-muted">Google gives this permission for your whole mailbox. CareerOS only searches for emails from your contacts and in conversations it started, keeps those on this computer, and shows them in your Outreach inbox. It never changes or deletes an email.</p>
      {r.enabled && <p className="mt-1 text-xs text-muted">{r.lastError ? `Last check failed: ${r.lastError}` : r.lastCheckedAt ? `Last checked ${fmtDateTime(r.lastCheckedAt)}` : 'Not checked yet'}</p>}
    </div>
  );
}

function Accounts() {
  const gmail = useApi<any>(['email-status'], '/email/status');
  const gh = useApi<any>(['github-status'], '/github/status');
  const health = useApi<any>(['health'], '/health');
  const settings = useApi<any>(['settings'], '/settings');
  const connect = useAction((read: boolean) => api<{ url: string }>('/email/gmail/connect', { body: { read } }), { onSuccess: (r) => { location.href = r.url; } });
  const reading = useAction((enabled: boolean) => api('/email/gmail/reading', { body: { enabled } }), { success: 'Saved', invalidate: [['email-status'], ['inbox']] });
  const disconnect = useAction(() => api('/email/gmail/disconnect', { method: 'POST' }), { success: 'Gmail disconnected and token revoked', invalidate: [['email-status']] });
  const Row = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => <li className="flex items-start gap-2 text-sm">{ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-muted" />}<span>{children}</span></li>;
  const providers: any[] = settings.data?.ai.providers ?? [];
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Card title={<span className="flex items-center gap-2"><Mail className="size-4" /> Gmail</span>}>
        {gmail.data && (
          <>
            <ul className="mb-3 space-y-1.5">
              <Row ok={gmail.data.oauthConfigured}>OAuth client {gmail.data.oauthConfigured ? 'configured on the server' : 'not configured'}</Row>
              <Row ok={gmail.data.connected}>{gmail.data.connected ? `Connected as ${gmail.data.account.email}` : 'Not connected'}</Row>
            </ul>
            <p className="mb-3 text-xs text-muted">Scopes requested: {gmail.data.scopes.join(', ')}. {gmail.data.reading.allowed ? '' : 'Send-only: CareerOS cannot read your inbox. '}Every email needs a preview and your explicit approval.</p>
            {gmail.data.connected && <GmailReading r={gmail.data.reading} pending={connect.isPending || reading.isPending} onAllow={() => connect.mutate(true)} onSwitch={(on) => reading.mutate(on)} />}
            {gmail.data.note && <div className="mb-3"><Notice tone="amber">{gmail.data.note}</Notice></div>}
            {gmail.data.account?.lastError && <div className="mb-3"><Notice tone="red">{gmail.data.account.lastError}</Notice></div>}
            {gmail.data.connected ? <Button size="sm" variant="danger" loading={disconnect.isPending} onClick={() => disconnect.mutate(false)}>Disconnect & revoke</Button> : <Button size="sm" variant="primary" disabled={!gmail.data.oauthConfigured} loading={connect.isPending} onClick={() => connect.mutate(false)}>Connect Gmail</Button>}
          </>
        )}
      </Card>
      <Card title="GitHub">
        {gh.data && (
          <>
            <ul className="mb-3 space-y-1.5">
              <Row ok={!!gh.data.username}>{gh.data.username ? `Username: ${gh.data.username}` : 'No username set'}</Row>
              <Row ok={gh.data.tokenConfigured}>{gh.data.tokenConfigured ? 'Personal access token saved (encrypted)' : 'No token: public repositories only, 60 requests/hour'}</Row>
              <Row ok={gh.data.repos > 0}>{gh.data.repos} repositories synced, {gh.data.included} included in your profile</Row>
            </ul>
            <LinkButton href="/github" size="sm">Open GitHub</LinkButton>
          </>
        )}
      </Card>
      <Card title={<span className="flex items-center gap-2"><PlugZap className="size-4" /> AI providers</span>}>
        <ul className="mb-3 space-y-1.5">
          <Row ok={health.data?.checks.ollama === 'up'}>Ollama (local): {health.data?.checks.ollama ?? '…'}</Row>
          {providers.map((p) => <Row key={p.id} ok={p.enabled}>{p.label} · {p.kind} · {p.model}{p.allowPersonalData ? ' · may receive personal data' : ' · no personal data'}</Row>)}
          {!providers.length && <li className="text-sm text-muted">No providers configured. AI features fall back to deterministic, template-based output.</li>}
        </ul>
        <LinkButton href="/settings?tab=ai" size="sm">Manage providers</LinkButton>
      </Card>
      <Card title="LinkedIn, Naukri, Indeed, Wellfound, Upwork">
        <p className="text-sm text-muted">No permitted personal-use API is available, so there is no live connection. Use the <b>Manual platforms</b> tab for search links, paste hiring posts in <Link className="text-brand-2" href="/hiring-posts">Hiring posts</Link>, and track recruiters in the <Link className="text-brand-2" href="/recruiters">Recruiter CRM</Link>. Outreach is drafted here and sent by you.</p>
      </Card>
      <Card title="Server health">
        {health.data && <ul className="space-y-1.5">{Object.entries(health.data.checks).map(([k, v]) => <Row key={k} ok={v === 'up' || v === true}>{k}: {String(v)}</Row>)}</ul>}
      </Card>
    </div>
  );
}

function History() {
  const q = useApi<any>(['search-history'], '/job-search/history?limit=20');
  if (q.isLoading) return <Loading />;
  return (
    <Card title="Recent discovery runs">
      {!q.data?.items.length ? <p className="text-sm text-muted">No runs yet. Start one from Job Research.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr><th className="py-1">Started</th><th>Trigger</th><th>Status</th><th>Fetched</th><th>New</th><th>Per source</th></tr></thead>
            <tbody>
              {q.data.items.map((r: any) => (
                <tr key={r._id} className="border-t border-line align-top">
                  <td className="py-1.5">{fmtDateTime(r.startedAt ?? r.createdAt)}</td><td>{r.trigger}</td><td>{r.status}</td><td>{r.totals?.fetched ?? "—"}</td><td>{r.totals?.created ?? "—"}</td>
                  <td className="text-xs">{(r.perSource ?? []).map((p: any) => <div key={p.source} className={p.error ? 'text-accent' : ''}>{p.source}: {p.error ? p.error : `${p.fetched ?? 0} fetched, ${p.created ?? 0} new`}</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const TABS = ['sources', 'custom', 'boards', 'manual', 'accounts', 'history'] as const;
export default function IntegrationsPage() {
  return <Suspense fallback={<Loading />}><Integrations /></Suspense>;
}
function Integrations() {
  const asked = useSearchParams().get('tab');
  const [tab, setTab] = useState<(typeof TABS)[number]>(TABS.find((t) => t === asked) ?? 'sources');
  return (
    <>
      <PageHeader title="Job Sources" subtitle="Built-in sources worldwide, your own feeds, careers pages and MCP tools, and company boards found in your listings. Each with its real verified status." />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'sources', label: 'Built-in sources' }, { value: 'custom', label: 'Your sources' }, { value: 'boards', label: 'Company boards found' }, { value: 'manual', label: 'Manual platforms' }, { value: 'accounts', label: 'Accounts & AI' }, { value: 'history', label: 'Run history' }]} />
      <div className="mt-4">{tab === 'sources' ? <Sources /> : tab === 'custom' ? <CustomSources /> : tab === 'boards' ? <BoardSuggestions /> : tab === 'manual' ? <Manual /> : tab === 'accounts' ? <Accounts /> : <History />}</div>
    </>
  );
}
