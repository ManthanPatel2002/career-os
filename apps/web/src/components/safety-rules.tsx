'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { Badge, Card, ErrorBox, Input, Loading, Tick } from './ui';

function Limit({ label, value, max, sent, busy, onSave }: { label: string; value: number; max: number; sent: number; busy: boolean; onSave: (n: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const n = Number(v);
  const ok = Number.isInteger(n) && n >= 1 && n <= max;
  const put = () => (ok ? n !== value && onSave(n) : setV(String(value)));
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line-soft py-2.5">
      <div className="min-w-0"><div>{label}</div><div className="text-xs text-muted">{ok ? `${sent} sent today` : `Between 1 and ${max}`}</div></div>
      <Input type="number" min={1} max={max} aria-label={label} className="w-20 shrink-0 text-right" value={v} disabled={busy} onChange={(e) => setV(e.target.value)} onBlur={put} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </div>
  );
}

function Rule({ label, hint, on, busy, onChange }: { label: string; hint: string; on: boolean; busy: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 border-t border-line-soft py-2.5">
      <span className="min-w-0"><span className="block">{label}</span><span className="block text-xs text-muted">{hint}</span></span>
      <Tick className="shrink-0" checked={on} busy={busy} onChange={onChange} />
    </label>
  );
}

export function SafetyRules() {
  const q = useApi<any>(['safety'], '/settings/safety');
  const save = useAction((b: object) => api('/settings/safety', { method: 'PUT', body: b }), { success: 'Saved', invalidate: [['safety'], ['accounts'], ['settings']], wait: true });
  const s = q.data;
  const online = (s?.online ?? []).map((p: any) => p.label).join(', ');
  return (
    <Card title="Safety rules" className="min-w-0">
      <p className="-mt-2 mb-3 text-[13px] text-soft">These protect your accounts on job sites.</p>
      {q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !s ? <Loading rows={3} /> : (
        <div className="text-sm">
          <div className="flex items-center justify-between gap-4 border-t border-line-soft py-2.5"><div className="min-w-0">Never send anything without my review<div className="text-xs text-muted">This one cannot be switched off.</div></div><Badge className="bg-ink! text-white!">Always on</Badge></div>
          <Limit label="Daily limit for LinkedIn messages" value={s.linkedinPerDay} max={s.max.linkedin} sent={s.today.linkedin.sent} busy={save.isPending} onSave={(n) => save.mutate({ linkedinPerDay: n })} />
          <Limit label="Daily limit for emails" value={s.emailPerDay} max={s.max.email} sent={s.today.email.sent} busy={save.isPending} onSave={(n) => save.mutate({ emailPerDay: n })} />
          <Rule label="Stop a source when it shows a CAPTCHA or sign-in, and tell me" hint="CareerOS then leaves the site alone for a day. It never tries to get past such a page." on={s.stopOnBlock} busy={save.isPending} onChange={(v) => save.mutate({ stopOnBlock: v })} />
          <Rule label="Keep all data on this computer" hint={s.localOnly ? (online ? `Not used now: ${online}. Writing help comes from an AI on this computer or from fixed templates.` : 'No online AI service is used.') : online ? `Switched on now: ${online}. This rule stops them.` : 'No online AI service is set up. This rule keeps it that way.'} on={s.localOnly} busy={save.isPending} onChange={(v) => save.mutate({ localOnly: v })} />
        </div>
      )}
    </Card>
  );
}
