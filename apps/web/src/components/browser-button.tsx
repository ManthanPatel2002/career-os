'use client';

import { Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { fmtDateTime, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Badge, Button, ErrorBox, Input, Loading, Notice } from './ui';

/** The browser button: its keys and how to add it to Chrome, Edge or Brave. */
export function BrowserButton() {
  const q = useApi<any>(['capture'], '/capture/keys');
  const [shown, setShown] = useState<string | null>(null);
  const after = [['capture'], ['accounts']];
  const make = useAction(() => api<any>('/capture/keys', { method: 'POST', body: {} }), { invalidate: after, onSuccess: (r) => setShown(r.token) });
  const remove = useAction((id: string) => api(`/capture/keys/${id}`, { method: 'DELETE' }), { success: 'Key removed. The button with this key stops working.', invalidate: after });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={3} />;
  const keys: any[] = q.data.keys;
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted">Select the text of a post, right-click, and it is in your Hiring feed. The button sends only the selected text and the address of the page, only when you click it, and only to CareerOS on this computer.</p>
      <Notice tone="amber">LinkedIn may dislike any extension. This one runs no code in its pages, but copy and paste stays the safest way there.</Notice>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>Make a key here and copy it.</li>
        <li>In your browser open <code className="break-all">chrome://extensions</code> (Edge: <code>edge://extensions</code>, Brave: <code>brave://extensions</code>).</li>
        <li>Switch on <b>Developer mode</b>, press <b>Load unpacked</b>, and choose the folder <code className="break-all">apps/browser-button</code> of CareerOS.</li>
        <li>Paste the key in the page that opens, and press <b>Save and test</b>.</li>
      </ol>
      {shown ? (
        <div role="status" className="rounded-xl border border-brand/40 bg-brand/5 px-4 py-3">
          <p className="font-semibold">Copy this key now. It is shown only once.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Input readOnly aria-label="New key" value={shown} onFocus={(e) => e.target.select()} className="min-w-0 !w-auto flex-1 font-mono !text-xs" />
            <Button onClick={() => navigator.clipboard.writeText(shown).then(() => toast.success('Copied'), () => toast.error('Copying was not allowed. Select the key and copy it.'))}><Copy className="size-4" /> Copy</Button>
          </div>
        </div>
      ) : <Button variant={keys.length ? 'secondary' : 'primary'} loading={make.isPending} onClick={() => make.mutate(undefined)}>Make a key</Button>}
      {keys.length > 0 && (
        <ul aria-label="Keys" className="divide-y divide-line rounded-xl border border-line px-4">
          {keys.map((k) => (
            <li key={k._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0"><p className="font-semibold">{k.name} <span className="font-mono text-xs font-normal text-muted">{k.prefix}…</span></p><p className="text-xs text-muted">{k.lastUsedAt ? `Last used ${fmtDateTime(k.lastUsedAt)}` : 'Not used yet'}. Ends {fmtDateTime(k.expiresAt)}</p></div>
              <div className="flex items-center gap-2"><Badge>adds posts only</Badge><Button size="sm" loading={remove.isPending && remove.variables === k._id} onClick={() => remove.mutate(k._id)}>Remove</Button></div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">{q.data.added ? `${plural(q.data.added, 'post')} came in this way, the last ${fmtDateTime(q.data.lastAt)}.` : 'No post came in this way yet.'}</p>
    </div>
  );
}
