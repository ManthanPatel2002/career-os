'use client';

import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { fmtDateTime } from '@/lib/constants';
import { useApi } from '@/lib/hooks';
import { Badge, ErrorBox, Loading } from './ui';

const CHANNEL: Record<string, string> = { email: 'Email', linkedin_message: 'LinkedIn message', linkedin_connection: 'LinkedIn note', other: 'Message', call: 'Call', meeting: 'Meeting', event: 'Event' };
const HOW: Record<string, string> = { email: 'sent with Gmail', message: 'you sent it', log: 'you logged it' };

/** Emails, messages and logged talks in one list, newest first. `of` is one filter, e.g. `contactId=…`. */
export function CommHistory({ of, show = 8, hide }: { of: string; show?: number; hide?: 'contact' | 'application' }) {
  const q = useApi<any[]>(['communications', of], `/communications?${of}`);
  const [all, setAll] = useState(false);
  if (q.isLoading) return <Loading rows={2} />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const xs = q.data ?? [];
  if (!xs.length) return <p className="text-sm text-muted">Nothing yet. Messages you send, and calls or replies you log on a contact, appear here.</p>;
  return (
    <>
      <ol className="space-y-3 border-l border-line pl-3 text-sm">
        {(all ? xs : xs.slice(0, show)).map((x) => (
          <li key={x.id}>
            <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
              {x.direction === 'inbound' ? <ArrowDownLeft className="size-3.5" aria-label="From them" /> : <ArrowUpRight className="size-3.5" aria-label="From you" />}
              {fmtDateTime(x.at)} · {CHANNEL[x.channel] ?? x.channel} · {HOW[x.kind]}
              {x.status === 'failed' && <Badge tone="red">not sent</Badge>}
            </div>
            {x.subject && <div className="font-medium">{x.subject}</div>}
            <div className="line-clamp-2 whitespace-pre-line text-muted">{x.text}</div>
            {x.error && <div className="text-xs text-red-300">{x.error}</div>}
            <div className="flex flex-wrap gap-x-3 text-xs">
              {x.contact && hide !== 'contact' && <Link href={`/contacts/${x.contact.id}`} className="text-brand-2">{x.contact.name}</Link>}
              {x.application && hide !== 'application' && <Link href={`/applications/${x.application.id}`} className="text-brand-2">{x.application.title} at {x.application.company}</Link>}
            </div>
          </li>
        ))}
      </ol>
      {xs.length > show && (
        <button className="mt-3 text-xs text-brand-2" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show ${xs.length - show} more`}
        </button>
      )}
    </>
  );
}
