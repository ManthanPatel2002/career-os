'use client';

import Link from 'next/link';
import { useState } from 'react';
import { fmtDateTime } from '@/lib/constants';
import { useApi } from '@/lib/hooks';
import { Badge, ErrorBox, Loading, cn } from './ui';

export const CHANNEL: Record<string, string> = { email: 'Email', linkedin_message: 'LinkedIn message', linkedin_connection: 'LinkedIn note', whatsapp: 'WhatsApp', other: 'Message', call: 'Call', meeting: 'Meeting', event: 'Event' };
const HOW: Record<string, string> = { email: 'sent with Gmail', message: 'you sent it', log: 'you logged it' };

/** Something that is not a message but belongs to the same story, e.g. "Contact added". */
export interface HistoryEvent { at: string; text: string; href?: string }

/** Emails, messages and logged talks in one list, newest first. `of` is one filter, e.g. `contactId=…`. */
export function CommHistory({ of, show = 8, hide, events = [] }: { of: string; show?: number; hide?: 'contact' | 'application'; events?: HistoryEvent[] }) {
  const q = useApi<any[]>(['communications', of], `/communications?${of}`);
  const [all, setAll] = useState(false);
  if (q.isLoading) return <Loading rows={2} />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const xs: any[] = [...(q.data ?? []), ...events.map((e, i) => ({ id: `event${i}`, at: e.at, event: e }))].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  if (!q.data?.length && !events.length) return <p className="text-sm text-muted">Nothing yet. Messages you send, and calls or replies you log on a contact, appear here.</p>;
  return (
    <>
      <ol className="divide-y divide-line-soft text-sm">
        {(all ? xs : xs.slice(0, show)).map((x) => (
          <li key={x.id} className="flex gap-2.5 py-2.5 first:pt-0">
            <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', x.event ? 'bg-line-strong' : x.direction === 'inbound' ? 'bg-warn' : 'bg-brand')} />
            <div className="min-w-0 flex-1">
              {x.event ? (
                <>
                  {x.event.href ? <Link href={x.event.href} className="break-words text-[13px] font-semibold hover:text-brand-2">{x.event.text}</Link> : <div className="break-words text-[13px] font-semibold">{x.event.text}</div>}
                  <div className="text-xs text-soft">{fmtDateTime(x.at)}</div>
                </>
              ) : (
                <>
                  {x.subject && <div className="break-words text-[13px] font-semibold">{x.subject}</div>}
                  <div className={cn('line-clamp-2 whitespace-pre-line break-words text-[13px]', x.subject ? 'text-soft' : 'font-semibold')}>{x.text}</div>
                  {x.error && <div className="text-xs text-accent">{x.error}</div>}
                  <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-soft">
                    {fmtDateTime(x.at)} · {CHANNEL[x.channel] ?? x.channel} · {x.direction === 'inbound' ? 'from them' : HOW[x.kind]}
                    {x.status === 'failed' && <Badge tone="red">not sent</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-x-3 text-xs">
                    {x.contact && hide !== 'contact' && <Link href={`/contacts/${x.contact.id}`} className="text-brand-2">{x.contact.name}</Link>}
                    {x.application && hide !== 'application' && <Link href={`/applications/${x.application.id}`} className="text-brand-2">{x.application.title} at {x.application.company}</Link>}
                  </div>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
      {xs.length > show && (
        <button type="button" className="mt-2 text-xs font-semibold text-brand-2 hover:underline" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show ${xs.length - show} more`}
        </button>
      )}
    </>
  );
}
