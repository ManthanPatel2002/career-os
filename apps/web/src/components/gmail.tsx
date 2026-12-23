'use client';

import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { GmailAlerts } from './gmail-alerts';
import { Badge, Button, ErrorBox, Loading, Notice } from './ui';

/** Starts Google's own sign-in page. `from` is where Google sends you back to. */
export function useGmailConnect(from: 'accounts' | 'onboarding', use: 'replies' | 'alerts' = 'replies') {
  return useAction((read: boolean) => api<{ url: string }>('/email/gmail/connect', { body: { read, from, use } }), { onSuccess: (r) => { location.href = r.url; } });
}

export const GMAIL_RESULT: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: 'Gmail connected' },
  denied: { ok: false, text: 'Gmail was not connected: you did not allow it at Google.' },
  error: { ok: false, text: 'Gmail was not connected. Google did not accept the sign-in. Try again.' },
};

/** Gmail in one place: the sign-in, whether answers are read, and the way out. */
export function GmailPanel({ from, onRevoke }: { from: 'accounts' | 'onboarding'; onRevoke?: () => void }) {
  const q = useApi<any>(['email-status'], '/email/status');
  const connect = useGmailConnect(from);
  const reading = useAction((enabled: boolean) => api('/email/gmail/reading', { body: { enabled } }), { success: 'Saved', invalidate: [['email-status'], ['inbox'], ['accounts']] });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={2} />;
  const g = q.data;
  const r = g.reading;
  return (
    <div className="space-y-3 text-sm">
      {!g.oauthConfigured ? (
        <Notice tone="amber">
          Gmail needs a one-time setup first: a Google sign-in key of your own, written into the .env file on the computer where CareerOS runs. The steps are in docs/INTEGRATIONS.md. Until then every email is prepared for you to copy or to open in your mail program.
        </Notice>
      ) : g.connected ? <p>Connected as <b className="break-all">{g.account.email}</b>. Each email is shown to you and sent only after your approval.</p>
        : <p>You sign in on Google’s own page. CareerOS never sees your password. It may only send the emails you approve{r.allowed ? '' : ', and cannot read your inbox'}.</p>}
      {g.account?.lastError && <Notice tone="red">{g.account.lastError}</Notice>}
      {g.connected && (
        <div className="rounded-xl border border-line px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">Read answers to your job emails <Badge tone={r.enabled ? 'green' : 'default'}>{r.enabled ? 'on' : 'off'}</Badge></span>
            {r.allowed ? <Button size="sm" loading={reading.isPending} onClick={() => reading.mutate(!r.enabled)}>{r.enabled ? 'Switch off' : 'Switch on'}</Button> : <Button size="sm" loading={connect.isPending} onClick={() => connect.mutate(true)}>Allow in Google</Button>}
          </div>
          <p className="mt-1.5 text-xs text-muted">Google gives this permission for your whole mailbox. CareerOS only searches for emails from your contacts and in conversations it started, keeps those on this computer, and shows them in your Outreach inbox. It never changes or deletes an email.</p>
          {r.enabled && <p className="mt-1 text-xs text-muted">{r.lastError ? `Last check failed: ${r.lastError}` : r.lastCheckedAt ? `Last checked ${fmtDateTime(r.lastCheckedAt)}` : 'Not checked yet'}</p>}
        </div>
      )}
      {g.connected && from === 'accounts' && <GmailAlerts from={from} />}
      <div className="flex flex-wrap justify-end gap-2">
        {g.connected ? onRevoke && <Button variant="danger" onClick={onRevoke}>Disconnect Gmail</Button> : <Button variant="primary" disabled={!g.oauthConfigured} loading={connect.isPending} onClick={() => connect.mutate(false)}>{g.account?.status === 'error' ? 'Sign in again' : 'Connect Gmail'}</Button>}
      </div>
    </div>
  );
}
