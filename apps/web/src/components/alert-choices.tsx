'use client';

import { ALERT_CHANNELS, ALERT_CHANNEL_LABELS, ALERT_LABELS, alertChannel, alertOn, type AlertChannel } from '@careeros/shared/dist/alerts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Card, ErrorBox, Input, Loading, Notice, Tick } from './ui';

type Type = keyof typeof ALERT_LABELS;
const TYPES = Object.keys(ALERT_LABELS) as Type[];

/** The browser asks once. Without its yes a desktop alert cannot be shown, so nothing is saved. */
export async function askDesktop() {
  if (typeof Notification === 'undefined') throw new Error('This browser cannot show desktop alerts.');
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') throw new Error('The browser blocked desktop alerts. Allow them for this site in the browser’s settings and try again.');
}

/** What the server keeps, with what was never chosen filled in. */
export const prefsOf = (n: any) => ({ inApp: n?.inApp ?? true, browser: n?.browser ?? false, highMatchThreshold: n?.highMatchThreshold ?? 75, types: n?.types ?? {} });

export function AlertChoices({ title = 'What alerts you' }: { title?: string }) {
  const q = useApi<any>(['settings'], '/settings');
  const scan = useApi<any>(['automation-scan'], '/automation/scan');
  const n = q.data?.notifications;
  const save = useAction(async (v: { type?: Type; on?: boolean; channel?: AlertChannel; all?: boolean; threshold?: number }) => {
    if (v.channel === 'app_desktop') await askDesktop();
    const p = prefsOf(n);
    return api('/settings/notifications', { method: 'PUT', body: {
      ...p,
      ...(v.all != null ? { inApp: v.all } : {}),
      ...(v.threshold != null ? { highMatchThreshold: v.threshold } : {}),
      types: v.type && v.on != null ? { ...p.types, [v.type]: v.on } : p.types,
      ...(v.type && v.channel ? { channels: { [v.type]: v.channel } } : {}),
    } });
  }, { invalidate: [['settings'], ['automation-scan']], wait: true });
  const [limit, setLimit] = useState('');
  const kept = q.data ? String(n?.highMatchThreshold ?? 75) : '';
  useEffect(() => setLimit(kept), [kept]);
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Card title={title}><Loading rows={5} /></Card>;
  const off = n?.inApp === false;
  const digest = scan.data?.digest;
  const byMail = TYPES.some((t) => alertOn(n, t) && ['digest', 'app_digest'].includes(alertChannel(n, t)));
  const number = Number(limit);
  const saveLimit = () => (Number.isInteger(number) && number >= 0 && number <= 100 && limit !== '' ? number !== (n?.highMatchThreshold ?? 75) && save.mutate({ threshold: number }) : setLimit(String(n?.highMatchThreshold ?? 75)));
  return (
    <Card title={title} className="min-w-0">
      <p className="-mt-2 mb-2 text-[13px] text-soft">Switch any off. Email goes in the daily email{digest?.on ? ` at ${digest.time}` : ''}, not one by one.</p>
      {off && <div className="mb-3"><Notice tone="amber">All alerts are off. <button type="button" className="font-semibold underline" onClick={() => save.mutate({ all: true })}>Switch them on again</button></Notice></div>}
      {!off && byMail && scan.data && !digest?.on && <div className="mb-3"><Notice tone="amber">The daily email is off, so what you send there does not reach you. <Link href="/automation" className="font-semibold underline">Switch it on in Automation</Link></Notice></div>}
      <ul className="text-sm">
        {TYPES.map((t) => {
          const on = alertOn(n, t);
          return (
            <li key={t} className="flex items-center gap-3 border-t border-line-soft py-2.5">
              <div className="min-w-0 flex-1">
                <label htmlFor={`alert-${t}`} className="block cursor-pointer">{ALERT_LABELS[t]}</label>
                <select aria-label={`How: ${ALERT_LABELS[t]}`} className="-ml-1 mt-0.5 h-7 max-w-full field-sizing-content rounded-md border border-transparent bg-transparent px-1 text-xs text-soft hover:border-line-strong disabled:opacity-60" value={alertChannel(n, t)} disabled={!on || save.isPending} onChange={(e) => save.mutate({ type: t, channel: e.target.value as AlertChannel })}>
                  {ALERT_CHANNELS.map((c) => <option key={c} value={c}>{ALERT_CHANNEL_LABELS[c]}</option>)}
                </select>
              </div>
              <Tick id={`alert-${t}`} className="shrink-0" checked={on} busy={save.isPending} disabled={off} onChange={(v) => save.mutate({ type: t, on: v })} />
            </li>
          );
        })}
        <li className="flex items-center justify-between gap-3 border-t border-line-soft py-2.5">
          <label htmlFor="alert-threshold" className="min-w-0">My threshold for a match<span className="block text-xs text-muted">Score from 0 to 100. A score is not a chance of being hired.</span></label>
          <Input id="alert-threshold" type="number" min={0} max={100} className="w-20 shrink-0 text-right" value={limit} disabled={save.isPending} onChange={(e) => setLimit(e.target.value)} onBlur={saveLimit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        </li>
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted">Desktop alerts show while CareerOS is open in this browser.</p>{!off && <Button size="sm" loading={save.isPending} onClick={() => confirm('Switch every alert off? Follow-ups and interviews stay in your lists, but nothing tells you about them.') && save.mutate({ all: false })}>All off</Button>}</div>
    </Card>
  );
}
