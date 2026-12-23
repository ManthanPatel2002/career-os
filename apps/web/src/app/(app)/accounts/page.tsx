'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { BrowserButton } from '@/components/browser-button';
import { GMAIL_RESULT, GmailPanel } from '@/components/gmail';
import { SafetyRules } from '@/components/safety-rules';
import { Badge, Button, Card, ErrorBox, LinkButton, Loading, Modal, Notice, PageHeader, cn, table, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { daysAgo, fmtDateTime, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

/** What a service is for you now. "Connected" is only said after it really answered. */
const STATE: Record<string, { label: string; tone: Tone }> = {
  connected: { label: 'Connected', tone: 'green' }, available: { label: 'Available', tone: 'default' }, requires_authorisation: { label: 'Needs your sign-in', tone: 'amber' }, requires_credentials: { label: 'Needs a key', tone: 'amber' },
  restricted: { label: 'By hand', tone: 'blue' }, not_supported: { label: 'Not supported', tone: 'default' }, temporarily_unavailable: { label: 'Not reachable now', tone: 'amber' }, error: { label: 'Has a problem', tone: 'red' },
};
const METHOD: Record<string, string> = { official_api: 'Official connection', mcp_tool: 'Official MCP tool', assisted: 'Prepared, you submit', manual: 'By hand, with drafts', none: 'Not possible' };
const METHOD_TONE: Record<string, Tone> = { official_api: 'green', mcp_tool: 'green', assisted: 'blue', manual: 'amber', none: 'default' };
const HOW: Record<string, string> = { oauth: 'Sign-in on Google’s page', api_key: 'Your own key', mcp: 'Its official MCP server', link: 'Your public address', assisted: 'No connection exists. You work on the site yourself', local: 'On this computer', none: 'Not part of CareerOS' };
/** One colour per brand tile, so an account is found at a glance. The name always stands beside it. */
const TILE: Record<string, string> = { gmail: '#c0382b', github: '#1b2326', portfolio: '#0e7c66', linkedin: '#1f5f8b', naukri: '#34557a', wellfound: '#1b2326', indeed: '#2a4b9b', dice: '#a5402d', upwork: '#3a6b1f', ai: '#5b4a8a', mastodon: '#4a3fa0', bluesky: '#1f5f8b', hackernews: '#a5402d', rss: '#8a5a12', browser_button: '#0e7c66', reddit: '#a5402d', chat_groups: '#3a6b1f', database: '#4c5a55' };
const GROUPS = [
  { key: 'main', label: 'Your accounts', groups: ['communication', 'code', 'job_platforms', 'ai', 'data', 'calendar'] },
  { key: 'posts', label: 'Where hiring posts come from', groups: ['posts'] },
  { key: 'mcp', label: 'Other MCP servers you added', groups: ['mcp'] },
  { key: 'keys', label: 'Job search services with a key', groups: ['job_apis'] },
];
const RANK: Record<string, number> = { communication: 0, code: 1, job_platforms: 2, ai: 3, data: 4, calendar: 5 };

/** What CareerOS can really do here, said on the card itself. */
function chip(a: any): { text: string; tone: Tone } {
  if (a.service === 'not_supported' && a.group === 'posts') return { text: 'Paste or screenshot', tone: 'amber' };
  if (a.state === 'assisted') return { text: 'Apply: manual workflow only', tone: 'amber' };
  if (a.group === 'calendar') return { text: 'Download only', tone: 'default' };
  if (a.group === 'job_platforms' && !a.actions?.connectHref) return { text: 'Not available yet', tone: 'default' };
  if (a.state === 'not_configured') return { text: 'Supported, not configured', tone: 'default' };
  if (['not_connected', 'needs_auth', 'revoked'].includes(a.state)) return { text: 'Supported, not connected', tone: 'default' };
  if (a.test && !a.test.ok) return { text: 'Last test failed', tone: 'red' };
  if (a.test?.ok) return { text: 'Supported and tested', tone: 'green' };
  return { text: a.group === 'job_apis' ? 'Read only' : 'Supported', tone: 'blue' };
}

function Tile({ a }: { a: any }) {
  const text = a.label.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
  return <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-btn text-[13px] font-bold text-white" style={{ background: TILE[a.platform] ?? '#4c5a55' }}>{(text.length > 1 ? text[0][0] + text[1][0] : text[0].slice(0, 2)).toUpperCase()}</span>;
}

const mainLabel = (a: any) => (a.state === 'connected' ? 'Manage' : a.state === 'assisted' ? 'Open' : a.state === 'needs_auth' || a.state === 'revoked' ? 'Sign in' : a.state === 'error' ? 'Fix' : a.state === 'not_configured' ? 'Set up' : a.group === 'posts' ? 'Set up' : 'Connect');

function AccountCard({ a, onDetails, testing, onTest }: { a: any; onDetails: () => void; testing: boolean; onTest: () => void }) {
  const st = STATE[a.service] ?? { label: a.state, tone: 'default' as const };
  const c = chip(a);
  // Everything about Gmail and a connected account is in its details; the rest starts on its own page.
  const inPlace = a.id === 'gmail' || a.id === 'browser_button' || a.state === 'connected';
  return (
    <section aria-label={a.label} className="flex min-w-0 flex-col rounded-card border border-line bg-panel p-4.5" data-testid={`account-${a.id}`}>
      <div className="flex items-start gap-3">
        <Tile a={a} />
        <div className="min-w-0 flex-1"><h3 className="break-words text-[15px] font-bold">{a.label}</h3><p className="break-words text-xs text-muted">{a.identifier ?? HOW[a.mode]}</p></div>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      <dl className="mt-3.5 space-y-1 text-[13px]">
        <div><dt className="inline text-muted">Read: </dt><dd className="inline">{a.reads}</dd></div>
        <div><dt className="inline text-muted">Act: </dt><dd className="inline">{a.acts}</dd></div>
      </dl>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Badge tone={c.tone}>{c.text}</Badge>
        {(a.testable || a.test) && <span className="inline-flex min-h-6 items-center rounded-full border border-line px-2.25 text-xs text-soft" title={a.test ? `${fmtDateTime(a.test.at)}: ${a.test.detail}` : undefined}>{a.test ? `Tested ${daysAgo(a.test.at)}` : 'Not tested yet'}</span>}
      </div>
      {a.lastError && ['error', 'temporarily_unavailable'].includes(a.service) && <p className="mt-2 break-words text-[13px] text-accent">{a.lastError}</p>}
      {a.test && !a.test.ok && <p className="mt-2 break-words text-[13px] text-accent">{a.test.detail}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        {inPlace ? <Button size="sm" onClick={onDetails}>{mainLabel(a)}</Button> : a.actions?.connectHref && <LinkButton size="sm" href={a.actions.connectHref}>{mainLabel(a)}</LinkButton>}
        {a.testable && <Button size="sm" loading={testing} onClick={onTest}>Test now</Button>}
        {!inPlace && <button type="button" className="ml-auto text-[13px] font-semibold text-brand-2 hover:underline" onClick={onDetails}>Details</button>}
      </div>
    </section>
  );
}

function Details({ a, onClose, onRevoke }: { a: any; onClose: () => void; onRevoke: () => void }) {
  const rows: Array<[string, React.ReactNode]> = [
    ['Connected by', HOW[a.mode] ?? a.mode],
    ['Permission', a.scopes?.length ? a.scopes.join(', ') : null],
    ['Last check', a.health && <span className={a.health.ok ? 'text-ok' : 'text-accent'}>{a.health.detail}</span>],
    ['Last test', a.test && <>{a.test.detail} <span className="text-muted">({fmtDateTime(a.test.at)})</span></>],
    ['Last error', a.lastError && <span className="text-accent">{a.lastError}</span>],
    ['Last used', a.lastSyncAt && fmtDateTime(a.lastSyncAt)],
    ['Next time', a.nextSyncAt && fmtDateTime(a.nextSyncAt)],
    ['Limits', a.limits],
    ['Sign-in lasts', a.tokenExpiry],
    ...Object.entries(a.stats ?? {}).map(([k, v]): [string, React.ReactNode] => { const t = k.replace(/([A-Z])/g, ' $1').toLowerCase(); return [t[0].toUpperCase() + t.slice(1), String(v)]; }),
  ];
  return (
    <Modal open onClose={onClose} title={a.label}>
      <div className="space-y-4 text-sm">
        {a.id === 'gmail' ? <GmailPanel from="accounts" onRevoke={onRevoke} /> : a.id === 'browser_button' ? <BrowserButton /> : <p className="text-muted">{a.note}</p>}
        {a.can && (
          <div>
            {a.canCondition && <p className="mb-2 text-[13px] text-warn">{a.canCondition}</p>}
            <ul className={cn('grid gap-x-4 gap-y-1.5 sm:grid-cols-2', a.canCondition && 'opacity-60')}>{([['discover', 'Find jobs'], ['apply', 'Apply'], ['message', 'Message'], ['email', 'Email']] as const).map(([k, label]) => <li key={k} className="flex items-center justify-between gap-2"><span className="text-muted">{label}</span><Badge tone={METHOD_TONE[a.can[k]] ?? 'default'}>{METHOD[a.can[k]] ?? a.can[k]}</Badge></li>)}</ul>
          </div>
        )}
        <dl className="space-y-1.5 text-[13px]">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="grid grid-cols-[120px_1fr] gap-3"><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>
        {a.id !== 'gmail' && a.id !== 'browser_button' && (
          <div className="flex flex-wrap justify-end gap-2">
            {a.actions?.revoke && <Button variant="danger" onClick={onRevoke}>{a.id === 'github' ? 'Remove the token' : a.group === 'posts' ? 'Switch off' : a.mode === 'api_key' ? 'Remove the key' : 'Disconnect'}</Button>}
            {a.actions?.connectHref && <LinkButton href={a.actions.connectHref}>Open its settings</LinkButton>}
          </div>
        )}
      </div>
    </Modal>
  );
}

function Revoke({ a, onClose }: { a: any; onClose: () => void }) {
  const revoke = useAction(() => api<any>(`/accounts/${encodeURIComponent(a.id)}/revoke`, { body: { confirm: true } }), { invalidate: [['accounts'], ['mcp-servers'], ['job-sources'], ['email-status'], ['gh-status'], ['portfolio-items'], ['inbox']] });
  const done = revoke.data;
  return (
    <Modal open onClose={onClose} title={done ? `${a.label}: disconnected` : `Disconnect ${a.label}?`}>
      {done ? (
        <div className="space-y-3 text-sm">
          <p>CareerOS has no access any more. What it saved before stays in your data.</p>
          {done.revokedAtGoogle === false && <Notice tone="amber">Google did not confirm it. Remove CareerOS at myaccount.google.com/permissions too.</Notice>}
          {done.note && <Notice tone="amber">{done.note}</Notice>}
          <div className="flex justify-end"><Button onClick={onClose}>Close</Button></div>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p>{a.group === 'posts' ? 'CareerOS stops reading it' : 'CareerOS deletes the saved sign-in or key'}{a.id === 'gmail' || a.mode === 'mcp' ? ' and asks the service to end it too' : ''}. What needs it stops until you connect again.</p>
          {a.actions?.revokeNote && <Notice tone="amber">{a.actions.revokeNote}</Notice>}
          <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={revoke.isPending} onClick={() => revoke.mutate(undefined)}>Disconnect</Button></div>
        </div>
      )}
    </Modal>
  );
}

function Matrix({ rows }: { rows: any[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Card title="What CareerOS can do on each site" className="min-w-0" actions={<Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the table' : `Show ${plural(rows.length, 'site')}`}</Button>}>
      <p className="-mt-2 mb-3 text-[13px] text-soft">An official connection is used where one exists. Otherwise CareerOS prepares everything and you press the button on the site. Nothing goes out without your approval.</p>
      {open && <div className={table.wrap}>
        <table className={table.table}>
          <thead><tr>{['Site', 'Find jobs', 'Apply', 'Message', 'Email', 'Fills in forms', 'Note'].map((h) => <th key={h} className={table.th}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.key} className={table.row}>
                <td className={cn(table.td, 'font-semibold')}>{c.label}</td>
                {(['discover', 'apply', 'message', 'email'] as const).map((k) => <td key={k} className={table.td}><Badge tone={METHOD_TONE[c[k]] ?? 'default'}>{METHOD[c[k]]}</Badge></td>)}
                <td className={table.td}>{c.assistedFill ? <Badge tone="blue">Yes, you submit</Badge> : <Badge>No</Badge>}</td>
                <td className={cn(table.td, 'min-w-72 text-[13px] text-muted')}>{c.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </Card>
  );
}

const TIER: Record<string, { label: string; tone: Tone }> = { read: { label: 'Look', tone: 'green' }, prepare: { label: 'Prepare', tone: 'amber' }, external: { label: 'Act outside', tone: 'red' } };

function AccountsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const q = useApi<any>(['accounts'], '/accounts');
  const [open, setOpen] = useState<string | null>(params.get('open'));
  const [revoke, setRevoke] = useState<any>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const said = useRef(false);
  const came = params.get('gmail');
  useEffect(() => {
    if (!came || said.current) return;
    said.current = true;
    const r = GMAIL_RESULT[came] ?? GMAIL_RESULT.error;
    (r.ok ? toast.success : toast.error)(r.text);
    router.replace('/accounts?open=gmail');
  }, [came, router]);
  const test = useAction((id: string) => { setTesting(id); return api<any>(`/accounts/${encodeURIComponent(id)}/test`, { method: 'POST' }).finally(() => setTesting(null)); }, { invalidate: [['accounts'], ['mcp-servers'], ['job-sources']], onSuccess: (r) => (r.ok ? toast.success : toast.error)(r.detail) });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const accounts: any[] = q.data.accounts;
  const shown = accounts.find((a) => a.id === open);
  const close = () => { setOpen(null); if (params.get('open')) router.replace('/accounts'); };
  const group = (g: (typeof GROUPS)[number]) => {
          const items = accounts.filter((a) => g.groups.includes(a.group)).sort((a, b) => (RANK[a.group] ?? 0) - (RANK[b.group] ?? 0));
          if (!items.length) return null;
          return (
            <section key={g.key}>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-[17px] font-bold">{g.label}</h2><span className="text-[13px] text-muted">{g.key === 'keys' ? <Link href="/integrations" className="font-semibold text-brand-2 hover:underline">All job sources</Link> : g.key === 'main' && `${plural(items.filter((a) => a.state === 'connected').length, 'account')} connected`}</span></div>
              <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">{items.map((a) => <AccountCard key={a.id} a={a} testing={testing === a.id} onDetails={() => setOpen(a.id)} onTest={() => test.mutate(a.id)} />)}</div>
            </section>
          );
        };
  return (
    <>
      <PageHeader title="Accounts & capabilities" subtitle="What CareerOS may read and do on each account. It never stores a password: you sign in on the site itself, and keys are kept encrypted." />
      <div className="space-y-6">
        {group(GROUPS[0])}
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <SafetyRules />
          <Card title="What needs your approval" className="min-w-0">
            <ul className="space-y-2.5 text-sm">{Object.entries(q.data.tiers).map(([k, v]) => <li key={k} className="flex items-start gap-3"><Badge tone={TIER[k]?.tone ?? 'default'} className="min-w-24 justify-center">{TIER[k]?.label ?? k}</Badge><span className="min-w-0 text-muted">{String(v)}</span></li>)}</ul>
            <p className="mt-3 text-[13px] text-muted">Every request and what you decided is in <Link className="font-semibold text-brand-2 hover:underline" href="/approvals">Approvals</Link>.</p>
          </Card>
        </div>
        {GROUPS.slice(1).map(group)}
        <Matrix rows={q.data.capabilities} />
      </div>
      {shown && <Details a={shown} onClose={close} onRevoke={() => { close(); setRevoke(shown); }} />}
      {revoke && <Revoke a={revoke} onClose={() => setRevoke(null)} />}
    </>
  );
}

export default function Accounts() {
  return <Suspense fallback={<Loading rows={6} />}><AccountsPage /></Suspense>;
}
