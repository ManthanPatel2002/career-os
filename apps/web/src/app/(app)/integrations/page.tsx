'use client';

import { CheckCircle2, ExternalLink, KeyRound, Mail, PlugZap, RefreshCw, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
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
            <Card key={s.key} title={<span className="flex flex-wrap items-center gap-x-2 gap-y-1">{s.label}<Badge tone={st.tone}>{st.label}</Badge></span>} actions={<a href={s.website} target="_blank" rel="noreferrer" className="text-muted hover:text-text" aria-label="Website"><ExternalLink className="size-4" /></a>}>
              <p className="mb-2 text-xs text-muted">{s.description}</p>
              <dl className="mb-3 grid grid-cols-[90px_1fr] gap-x-2 gap-y-0.5 text-xs">
                <dt className="text-muted">Access</dt><dd>{ACCESS[s.access]}</dd>
                <dt className="text-muted">Coverage</dt><dd>{s.coverage}</dd>
                <dt className="text-muted">Rate limit</dt><dd>{s.rateLimit}</dd>
                <dt className="text-muted">Terms</dt><dd>{s.terms}</dd>
                {s.missingCredentials.length > 0 && (<><dt className="text-muted">Missing</dt><dd className="text-warn">{s.missingCredentials.join(', ')}</dd></>)}
                <dt className="text-muted">Last run</dt><dd>{s.lastRunAt ? `${fmtDateTime(s.lastRunAt)} · ${s.lastStatus}${s.lastCount != null ? ` · ${s.lastCount} jobs` : ''}` : 'never'}</dd>
                {s.lastOkAt && s.lastStatus !== 'ok' && (<><dt className="text-muted">Last good run</dt><dd>{fmtDateTime(s.lastOkAt)}</dd></>)}
                {s.circuitOpenUntil && new Date(s.circuitOpenUntil) > new Date() && (<><dt className="text-muted">Rests until</dt><dd>{fmtDateTime(s.circuitOpenUntil)}</dd></>)}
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
                  <td className="text-xs">{(r.perSource ?? []).map((p: any) => <div key={p.source} className={p.error ? 'text-accent' : ''}>{p.source}: {p.error ? p.error : `${p.fetched ?? 0} fetched, ${p.created ?? 0} new${p.toCheck ? `, ${p.toCheck} to check` : ''}`}</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const TABS = ['sources', 'custom', 'boards', 'manual', 'history'] as const;
export default function IntegrationsPage() {
  return <Suspense fallback={<Loading />}><Integrations /></Suspense>;
}
function Integrations() {
  const asked = useSearchParams().get('tab');
  const router = useRouter();
  // Accounts have their own page now. Old links still get there.
  useEffect(() => { if (asked === 'accounts') router.replace('/accounts'); }, [asked, router]);
  const tab = TABS.find((t) => t === asked) ?? 'sources';
  const setTab = (t: (typeof TABS)[number]) => router.replace(t === 'sources' ? '/integrations' : `/integrations?tab=${t}`, { scroll: false });
  return (
    <>
      <PageHeader back={{ href: '/automation', label: 'Automation' }} title="Job sources" subtitle="Built-in sources worldwide, your own feeds, careers pages and MCP tools, and company boards found in your listings. Each with its real verified status." actions={<LinkButton href="/accounts">Accounts</LinkButton>} />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'sources', label: 'Built-in sources' }, { value: 'custom', label: 'Your sources' }, { value: 'boards', label: 'Company boards found' }, { value: 'manual', label: 'Manual platforms' }, { value: 'history', label: 'Run history' }]} />
      <div className="mt-4">{tab === 'sources' ? <Sources /> : tab === 'custom' ? <CustomSources /> : tab === 'boards' ? <BoardSuggestions /> : tab === 'manual' ? <Manual /> : <History />}</div>
    </>
  );
}
