'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { fmtDateTime, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { useGmailConnect } from './gmail';
import { Badge, Button, ErrorBox, Loading, Notice } from './ui';

/** Job alerts from Gmail: off until you choose labels. Nothing outside them is looked at. */
export function GmailAlerts({ from }: { from: 'accounts' | 'onboarding' }) {
  const q = useApi<any>(['gmail-alerts'], '/email/gmail/alerts');
  const connect = useGmailConnect(from, 'alerts');
  const [picked, setPicked] = useState<string[]>([]);
  const chosen = (q.data?.labels ?? []).map((l: any) => l.id).join(',');
  useEffect(() => setPicked(chosen ? chosen.split(',') : []), [chosen]);
  const after = [['gmail-alerts'], ['accounts'], ['posts'], ['jobs']];
  const save = useAction((enabled: boolean) => api('/email/gmail/alerts', { method: 'PUT', body: { enabled, ...(enabled ? { labels: picked } : {}) } }), { success: 'Saved', invalidate: after });
  const run = useAction(() => api<any>('/email/gmail/alerts/run', { method: 'POST' }), {
    invalidate: after,
    success: (r) => (r.result.emails ? `${plural(r.result.emails, 'email')} read: ${plural(r.result.openings, 'new opening')}, ${r.result.check} to check${r.result.more ? '. More are left for the next time' : ''}` : 'No new emails in these labels'),
  });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={2} />;
  const a = q.data;
  const all: any[] = a.available ?? a.labels;
  const gone = a.labels.filter((l: any) => l.gone);
  const same = chosen === [...picked].join(',');
  return (
    <section aria-label="Job alerts" className="rounded-xl border border-line px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">Read job alerts <Badge tone={a.enabled ? 'green' : 'default'}>{a.enabled ? 'on' : 'off'}</Badge></h4>
        {!a.allowed ? <Button size="sm" loading={connect.isPending} onClick={() => connect.mutate(true)}>Allow at Google</Button> : a.enabled && <div className="flex gap-2"><Button size="sm" loading={run.isPending} onClick={() => run.mutate(undefined)}>Read now</Button><Button size="sm" loading={save.isPending} onClick={() => save.mutate(false)}>Switch off</Button></div>}
      </div>
      <p className="mt-1.5 text-xs text-muted">Alerts from LinkedIn, Naukri, Indeed and others, and emails with openings. The permission from Google is wider than this: CareerOS looks only into the labels you choose here, keeps only job emails, and opens no links in them.</p>
      {a.labelsError && <Notice tone="red">Your labels could not be loaded: {a.labelsError}</Notice>}
      {a.allowed && !a.labelsError && (
        <fieldset className="mt-3">
          <legend className="text-[13px] font-semibold">Labels to read</legend>
          {!all.length ? <p className="mt-1 text-[13px] text-muted">You have no labels of your own yet. In Gmail, make a label such as “Job alerts” and a filter that puts these emails there. Then come back.</p> : (
            <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
              {all.map((l) => (
                <label key={l.id} className="flex min-h-9 min-w-0 items-center gap-2.5 text-sm">
                  <input type="checkbox" className="size-4 shrink-0 accent-[var(--brand)]" checked={picked.includes(l.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, l.id] : picked.filter((x) => x !== l.id))} />
                  <span className="min-w-0 break-words">{l.name}</span>
                </label>
              ))}
            </div>
          )}
          {gone.length > 0 && <p className="mt-2 text-[13px] text-warn">No longer in your Gmail: {gone.map((l: any) => l.name).join(', ')}. Save your choice again.</p>}
          {(!a.enabled || !same) && <Button size="sm" variant="primary" className="mt-2" disabled={!picked.length} loading={save.isPending} onClick={() => save.mutate(true)}>{a.enabled ? 'Save labels' : 'Switch on'}</Button>}
        </fieldset>
      )}
      {a.enabled && (
        <p className="mt-2 text-xs text-muted">
          {a.lastError ? <span className="text-accent">Last try failed: {a.lastError} </span> : null}
          {a.lastCheckedAt ? `Last read ${fmtDateTime(a.lastCheckedAt)}` : 'Not read yet'}
          {a.last && !a.lastError ? `: ${plural(a.last.emails, 'email')}, ${plural(a.last.openings, 'new opening')}` : ''}. {a.nextCheckAt ? `Next ${fmtDateTime(a.nextCheckAt)}.` : ''}
        </p>
      )}
    </section>
  );
}
