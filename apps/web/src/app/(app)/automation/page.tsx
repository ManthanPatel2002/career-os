'use client';

import { Pause, Play, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AllAutomations } from '@/components/automation-rules';
import { Badge, Button, Card, ErrorBox, Input, Loading, Notice, PageHeader, Pager, table, Tick } from '@/components/ui';
import { alertChannel, alertOn } from '@careeros/shared/dist/alerts';
import { askDesktop, prefsOf } from '@/components/alert-choices';
import { api } from '@/lib/api';
import { TIER_CHOICES, fmtDate, fmtTime } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';
import { LANE } from '@/lib/lanes';
import { duration } from '@/lib/runs';

const pick = 'h-10 rounded-btn border border-line-strong bg-panel px-2.5 text-sm font-semibold text-text focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;
const zoneLabel = (z: string) => z.split('/').at(-1)!.replace(/_/g, ' ');

function Row({ children, on, onChange, label, disabled, busy }: { children: React.ReactNode; on?: boolean; onChange?: (v: boolean) => unknown; label?: string; disabled?: boolean; busy?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line py-3 text-sm">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">{children}</div>
      {onChange && <Tick className="size-5.5 shrink-0" checked={!!on} busy={busy} disabled={disabled} aria-label={label} onChange={onChange} />}
    </div>
  );
}

function Schedule({ s, save, busy }: { s: any; save: (b: object) => void; busy: boolean }) {
  const sc = s.schedule ?? { time: '08:00', daysOff: [], recheckEvery: 3, recheckUntil: 21 };
  const put = (x: object) => save({ schedule: { ...sc, ...x } });
  const settings = useApi<any>(['settings'], '/settings');
  const alerts = useAction(async (o: { desktop?: boolean; highMatchThreshold?: number }) => {
    if (o.desktop) await askDesktop();
    const p = prefsOf(settings.data?.notifications);
    return api('/settings/notifications', { method: 'PUT', body: { ...p, ...(o.highMatchThreshold != null ? { highMatchThreshold: o.highMatchThreshold } : {}), ...(o.desktop != null ? { types: { ...p.types, ...(o.desktop ? { high_match: true } : {}) }, channels: { high_match: o.desktop ? 'app_desktop' : 'app' } } : {}) } });
  }, { invalidate: [['settings'], ['automation-scan']], wait: true, success: 'Saved' });
  const [time, setTime] = useState(sc.time);
  useEffect(() => setTime(sc.time), [sc.time]);
  return (
    <Card title="Schedule" className="min-w-0">
      {!s.schedule && <div className="mb-3"><Notice tone="amber">{s.nextRunAt || !s.paused ? 'The scan times were set by hand in “All automations” below. Choosing a time here replaces them.' : 'No scan is planned yet. Choose a time to start.'}</Notice></div>}
      <div className="mb-3 flex flex-wrap items-center gap-2.5 text-sm">
        <span>Full scan at</span>
        <input type="time" className={pick} aria-label="Time of the full scan" value={time} onChange={(e) => setTime(e.target.value)} onBlur={() => time && time !== sc.time && put({ time })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        <span>{zoneLabel(s.timeZone)} time{!s.schedule && <button type="button" className="ml-3 font-semibold text-brand-2 hover:underline" onClick={() => put({ time })}>Use this time</button>}</span>
      </div>
      <Row label="Look for new posts again during the day" on={sc.recheckEvery > 0} busy={busy} onChange={(v) => put({ recheckEvery: v ? 3 : 0 })}>
        Look again every
        <select aria-label="Hours between short scans" className={pick} value={sc.recheckEvery || 3} disabled={busy || !sc.recheckEvery} onChange={(e) => put({ recheckEvery: Number(e.target.value) })}>{[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n === 1 ? 'hour' : `${n} hours`}</option>)}</select>
        until
        <select aria-label="Last hour for short scans" className={pick} value={sc.recheckUntil} disabled={busy || !sc.recheckEvery} onChange={(e) => put({ recheckUntil: Number(e.target.value) })}>{Array.from({ length: 23 }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{hour(h)}</option>)}</select>
      </Row>
      <Row>
        <span>No scans on</span>
        <span className="flex flex-wrap gap-1.5">{[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const off = sc.daysOff.includes(d);
          return <button key={d} type="button" aria-pressed={off} aria-label={`${DAYS[d].slice(0, 3)}: no scans on ${DAYS[d]}`} disabled={busy || (!off && sc.daysOff.length >= 6)} onClick={() => put({ daysOff: off ? sc.daysOff.filter((x: number) => x !== d) : [...sc.daysOff, d].sort() })} className={`h-8 rounded-full border px-2.5 text-xs font-semibold ${off ? 'border-ink bg-ink text-white' : 'border-line-strong bg-panel text-soft hover:bg-panel-2'}`}>{DAYS[d].slice(0, 3)}</button>;
        })}</span>
      </Row>
      <Row label="Email me what is new" on={s.digest.on} busy={busy} disabled={!s.digest.gmailConnected && !s.digest.on} onChange={(v) => (!v || confirm(`CareerOS will send one email a day from your Gmail address to ${s.digest.to}, and to nobody else. You can stop it here at any time. Switch it on?`)) && save({ digest: { on: v, time: s.digest.time } })}>
        <span>Email me what is new at</span>
        <input type="time" className={pick} aria-label="Time of the daily email" defaultValue={s.digest.time} key={s.digest.time} disabled={busy || !s.digest.on} onBlur={(e) => e.target.value && e.target.value !== s.digest.time && save({ digest: { on: true, time: e.target.value } })} />
        {s.digest.gmailConnected ? <span className="basis-full text-[13px] text-muted">To your own address only: {s.digest.to}</span> : <span className="basis-full text-[13px] text-muted"><Link href="/accounts" className="text-brand-2 underline">Connect Gmail</Link> to use this. It writes to your own address only.</span>}
      </Row>
      <Row label="Show a desktop alert for strong matches" on={alertOn(settings.data?.notifications, 'high_match') && alertChannel(settings.data?.notifications, 'high_match') === 'app_desktop'} busy={alerts.isPending} disabled={!settings.data} onChange={(v) => alerts.mutate({ desktop: v })}>
        <span>Desktop alert for matches from</span>
        <select aria-label="Match score for alerts" className={pick} value={s.alerts.threshold} disabled={alerts.isPending || !settings.data} onChange={(e) => alerts.mutate({ highMatchThreshold: Number(e.target.value) })}>{[...new Set([50, 60, 70, 75, 80, 85, 90, 95, s.alerts.threshold])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}%</option>)}</select>
        <span className="basis-full text-[13px] text-muted">Shown while CareerOS is open in a browser tab. <Link href="/notifications" className="text-brand-2 underline">All alerts</Link></span>
      </Row>
    </Card>
  );
}

/** Words as chips, with a way to add and take away. */
function Chips({ items, onChange, add, busy, min = 0 }: { items: string[]; onChange: (v: string[]) => void; add: string; busy: boolean; min?: number }) {
  const [text, setText] = useState<string | null>(null);
  const put = () => { const v = (text ?? '').trim(); if (v.length >= 2 && !items.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...items, v]); setText(null); };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((x) => (
        <span key={x} className="inline-flex min-h-8 items-center rounded-full bg-line-soft pl-3 pr-1 text-[13px] font-medium">{x}
          <button type="button" className="ml-1 grid size-6 place-items-center rounded-full text-muted hover:bg-line disabled:opacity-40" disabled={busy || items.length <= min} aria-label={`Remove ${x}`} onClick={() => onChange(items.filter((i) => i !== x))}><X className="size-3.5" /></button>
        </span>
      ))}
      {text === null ? <button type="button" className="inline-flex min-h-8 items-center gap-1 rounded-full border border-dashed border-line-strong px-3 text-[13px] font-medium text-soft hover:bg-panel-2" onClick={() => setText('')}><Plus className="size-3.5" /> {add}</button> : (
        <form onSubmit={(e) => { e.preventDefault(); put(); }}><Input autoFocus className="w-52" aria-label={add} value={text} maxLength={120} onChange={(e) => setText(e.target.value)} onBlur={put} onKeyDown={(e) => e.key === 'Escape' && setText(null)} /></form>
      )}
    </div>
  );
}

const small = 'mb-1.5 block text-[13px] font-semibold text-muted';
function WhatToSearch({ s, save, busy }: { s: any; save: (b: object) => void; busy: boolean }) {
  const labels = useLocationLabels();
  const rules = (x: object) => save({ rules: { ...s.rules, ...x } });
  const tiers: number[] = s.lanes.map((l: any) => l.tier);
  const place = (tiers: number[]) => save({ tiers });
  const rest = TIER_CHOICES.filter((t) => !tiers.includes(t));
  return (
    <Card title="What to search" className="min-w-0">
      <span className={small}>Search phrases</span>
      <Chips items={s.titles} add="Add a phrase" min={1} busy={busy} onChange={(titles) => save({ titles })} />
      {!s.titles.length && <p className="mt-1.5 text-[13px] text-warn">Add at least one job title, or the scan has nothing to look for.</p>}
      <span className={`${small} mt-4`}>Places, in this order</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {s.lanes.map((l: any, i: number) => (
          <span key={l.tier} className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-line-soft pl-3 pr-1 text-[13px] font-medium">
            <span aria-hidden className={`size-2 rounded-full ${LANE[l.lane].dot}`} />{i + 1} · {l.label}
            <button type="button" aria-label={`Move ${l.label} up`} disabled={!i || busy} className="grid size-6 place-items-center rounded-full text-muted hover:bg-line disabled:opacity-30" onClick={() => { const n = [...tiers]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; place(n); }}>↑</button>
            <button type="button" aria-label={`Remove ${l.label}`} disabled={tiers.length < 2 || busy} className="-ml-1.5 grid size-6 place-items-center rounded-full text-muted hover:bg-line disabled:opacity-30" onClick={() => place(tiers.filter((t) => t !== l.tier))}><X className="size-3.5" /></button>
          </span>
        ))}
        {rest.length > 0 && <select aria-label="Add a place" className="h-8 rounded-full border border-dashed border-line-strong bg-panel px-2.5 text-[13px] font-medium text-soft" value="" disabled={busy} onChange={(e) => e.target.value && place([...tiers, Number(e.target.value)])}><option value="">+ Add a place</option>{rest.map((t) => <option key={t} value={t}>{labels[t]}</option>)}</select>}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
        <label className="min-w-0"><span className={small}>Experience asked for</span><select className={`${pick} w-full`} disabled={busy} value={s.rules.maxYears ?? ''} onChange={(e) => rules({ maxYears: e.target.value ? Number(e.target.value) : null })}><option value="">Any</option>{[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 15, s.rules.maxYears].filter(Boolean))].sort((a: any, b: any) => a - b).map((n: any) => <option key={n} value={n}>Up to {n} {n === 1 ? 'year' : 'years'}</option>)}</select></label>
        <label className="min-w-0"><span className={small}>Minimum match to show</span><select className={`${pick} w-full`} disabled={busy} value={s.minMatchScore} onChange={(e) => save({ minMatchScore: Number(e.target.value) })}>{[...new Set([0, 40, 50, 60, 70, 80, 90, s.minMatchScore])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n ? `${n}%` : 'Show all'}</option>)}</select></label>
        <label className="min-w-0"><span className={small}>Posted within</span><select className={`${pick} w-full`} disabled={busy} value={s.rules.postedWithinDays ?? ''} onChange={(e) => rules({ postedWithinDays: e.target.value ? Number(e.target.value) : null })}><option value="">Any time</option>{[...new Set([1, 3, 7, 14, 30, 60, s.rules.postedWithinDays].filter(Boolean))].sort((a: any, b: any) => a - b).map((n: any) => <option key={n} value={n}>{n === 1 ? 'Last 24 hours' : `Last ${n} days`}</option>)}</select></label>
      </div>
      <span className={`${small} mt-4`}>Leave out posts that mention</span>
      <Chips items={s.rules.skipWords} add="Add a word" busy={busy} onChange={(skipWords) => rules({ skipWords })} />
      <p className="mt-3 text-[13px] text-muted">A post is left out only for what it says. Posts that give no date or no years are kept. Jobs already in your list stay.</p>
    </Card>
  );
}

function Sources() {
  const q = useApi<any[]>(['job-sources'], '/job-sources');
  const toggle = useAction((v: { key: string; enabled: boolean }) => api(`/job-sources/${v.key}`, { method: 'PUT', body: { enabled: v.enabled } }), { invalidate: [['job-sources'], ['sources']], success: 'Saved', wait: true });
  const manual = (q.data ?? []).filter((s) => s.access === 'manual');
  return (
    <Card title="Sources" actions={<Link href="/integrations" className="text-[13px] font-semibold text-brand-2 hover:underline">Keys, tests and new sources</Link>}>
      <p className="-mt-2 mb-3 text-[13px] text-muted">Each one is read through its documented API or feed.</p>
      {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : (
        <>
          <ul className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-4">
            {q.data!.filter((s) => s.access !== 'manual').map((s) => {
              const needs = !s.enabled && s.missingCredentials?.length > 0;
              return (
                <li key={s.key} className="flex items-center justify-between gap-3 border-t border-line py-3 text-sm">
                  <span className="min-w-0"><span className="block truncate font-medium">{s.label}</span><span className="block text-xs text-muted">{needs ? <Link className="text-brand-2 underline" href="/integrations">needs a key</Link> : s.lastError ? <span className="text-accent" title={s.lastError}>last read failed</span> : s.lastRunAt ? `read ${fmtDate(s.lastRunAt)}` : s.enabled ? 'not read yet' : 'off'}</span></span>
                  <Tick className="size-5.5 shrink-0" aria-label={`Read ${s.label}`} checked={!!s.enabled} disabled={needs} busy={toggle.isPending && toggle.variables?.key === s.key} onChange={(enabled) => toggle.mutate({ key: s.key, enabled })} />
                </li>
              );
            })}
          </ul>
          {manual.length > 0 && <p className="mt-3 text-[13px] text-muted">{manual.map((s) => s.label).join(', ')} allow no automated reading. Open them from <Link href="/jobs" className="text-brand-2 underline">Job research</Link> and paste what you find.</p>}
        </>
      )}
    </Card>
  );
}

const when = (d: string) => `${fmtDate(d) === fmtDate(new Date()) ? 'Today' : fmtDate(d) === fmtDate(new Date(Date.now() - 86400_000)) ? 'Yesterday' : fmtDate(d)}, ${fmtTime(d)}`;
function Runs() {
  const [page, setPage] = useState(1);
  const q = useApi<any>(['search-history', 'page', page], `/job-search/history?page=${page}&limit=10`, { refetchInterval: 15000, keep: true });
  const sources = useApi<any[]>(['job-sources'], '/job-sources');
  const name = (k: string) => sources.data?.find((s) => s.key === k)?.label ?? k;
  const items: any[] = q.data?.items ?? [];
  return (
    <Card title="Run history" flush={items.length > 0}>
      {q.isLoading ? <Loading rows={3} /> : !items.length ? <p className="text-sm text-muted">No scan has run yet.</p> : (
        <>
          <table className={`${table.table} min-w-[640px]`}>
            <thead><tr>{['Run', 'Duration', 'Postings checked', 'New listings', 'Status'].map((h) => <th key={h} scope="col" className={table.th}>{h}</th>)}</tr></thead>
            <tbody>
              {items.map((r) => {
                const failed = (r.perSource ?? []).filter((x: any) => x.error);
                const t = r.totals ?? {};
                return (
                  <tr key={r._id} className={table.row}>
                    <th scope="row" className={`${table.td} whitespace-nowrap text-left text-[13px] font-medium`}>{when(r.startedAt)} <span className="block font-normal text-muted">{r.trigger === 'manual' ? 'started by you' : r.mode === 'incremental' ? 'short scan' : 'full scan'}</span></th>
                    <td className={`${table.td} text-soft`}>{duration(r.startedAt, r.finishedAt) ?? '—'}</td>
                    <td className={`${table.td} tabular-nums text-soft`}>{t.fetched ?? 0}{t.filtered ? <span className="block text-xs text-muted">{t.filtered} left out by your rules</span> : null}</td>
                    <td className={`${table.td} font-bold tabular-nums`}>{t.created ?? 0}</td>
                    <td className={table.td}>{r.status === 'running' ? <Badge tone="blue">Running</Badge> : failed.length && r.status !== 'interrupted' ? <Badge tone="amber" title={failed.map((x: any) => `${name(x.source)}: ${x.error}`).join('\n')}>{failed.length === 1 ? `${name(failed[0].source)} did not answer` : `${failed.length} sources did not answer`}</Badge> : r.status === 'failed' ? <Badge tone="red">Failed</Badge> : r.status === 'interrupted' ? <Badge tone="amber" title="CareerOS was stopped during this scan. What it had found is saved.">Interrupted</Badge> : r.status === 'skipped' ? <Badge>Nothing was due</Badge> : <Badge tone="green">Complete</Badge>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="px-5 pb-4"><Pager page={page} total={q.data.total} limit={10} onPage={setPage} /></div>
        </>
      )}
    </Card>
  );
}

export default function Automation() {
  const q = useApi<any>(['automation-scan'], '/automation/scan');
  const save = useAction((b: object) => api('/automation/scan', { method: 'PUT', body: b }), { invalidate: [['automation-scan'], ['rules'], ['profile'], ['jobs']], wait: true, onSuccess: () => toast.success('Saved', { id: 'scan-saved' }) });
  const run = useAction(() => api<any>('/automation/scan/run', { method: 'POST' }), { success: (r) => (r.queued ? 'The scan has started' : 'Scan finished'), invalidate: [['search-history'], ['runs'], ['jobs'], ['job-sources']] });
  const s = q.data;
  return (
    <>
      <PageHeader
        title="Automation"
        subtitle={<>The scan finds and scores jobs on its own. Sending always waits for you.{s && <> {s.paused ? 'Scans are paused.' : s.nextRunAt ? `Next full scan: ${when(s.nextRunAt).replace(/^Today/, 'today')}.` : ''}</>}</>}
        actions={s && (
          <>
            <Button onClick={() => save.mutate({ paused: !s.paused })} disabled={!s.schedule && s.paused} loading={save.isPending && 'paused' in (save.variables ?? {})}>{s.paused ? <><Play className="size-4" /> Resume scans</> : <><Pause className="size-4" /> Pause scans</>}</Button>
            <Button variant="primary" onClick={() => run.mutate(undefined)} loading={run.isPending}>Run scan</Button>
          </>
        )}
      />
      {q.isLoading ? <Loading rows={6} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : (
        <div className="space-y-4">
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Schedule s={s} save={save.mutate} busy={save.isPending} />
            <WhatToSearch s={s} save={save.mutate} busy={save.isPending} />
          </div>
          <Sources />
          <Runs />
          <section aria-labelledby="all-automations" className="pt-4">
            <h2 id="all-automations" className="text-lg font-bold">All automations</h2>
            <p className="mb-3 mt-1 text-sm text-muted">Reminders, reports and checks besides the scan. Each can be paused, changed or deleted. None of them applies to a job or writes to anyone else.</p>
            <AllAutomations />
          </section>
        </div>
      )}
    </>
  );
}
