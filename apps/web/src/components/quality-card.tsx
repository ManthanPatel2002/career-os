'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, CircleDashed, CircleMinus } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, ErrorBox, Loading } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';

interface Item { key: string; label: string; state: 'pass' | 'check' | 'fail' | 'na'; detail: string; confirmed: boolean }
export interface Quality { items: Item[]; ready: boolean; done: number; total: number }

const STATE = {
  pass: { icon: CheckCircle2, tone: 'text-ok', word: 'Done' },
  check: { icon: CircleDashed, tone: 'text-warn', word: 'Check this' },
  fail: { icon: CircleAlert, tone: 'text-accent', word: 'Fix this' },
  na: { icon: CircleMinus, tone: 'text-muted', word: 'Not needed' },
} as const;

/** The items, with a tick box on those only you can judge. Read-only when `onTick` is missing. */
export function QualityList({ items, onTick, pending }: { items: Item[]; onTick?: (key: string, confirmed: boolean) => void; pending?: { key: string; confirmed: boolean } }) {
  return (
    <ul className="space-y-2">
      {items.map((i) => {
        const s = STATE[i.confirmed ? 'pass' : i.state];
        return (
          <li key={i.key} className="flex items-start gap-2 text-sm">
            <s.icon className={`mt-0.5 size-4 shrink-0 ${s.tone}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <span className="font-medium">{i.label}</span> <span className="text-xs text-muted">{i.confirmed ? 'You checked this' : s.word}</span>
              <p className="text-xs text-muted">{i.detail}</p>
            </div>
            {onTick && i.state === 'check' && (
              <label className="flex shrink-0 items-center gap-1.5 text-xs"><input type="checkbox" checked={pending?.key === i.key ? pending.confirmed : i.confirmed} disabled={!!pending} aria-label={`I checked: ${i.label}`} onChange={(e) => onTick(i.key, e.target.checked)} /> I checked</label>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function QualityCard({ applicationId }: { applicationId: string }) {
  const key = ['application', applicationId, 'quality'];
  const q = useApi<Quality>(key, `/applications/${applicationId}/quality`);
  const qc = useQueryClient();
  // The box shows the click at once, while the server saves it.
  const [pending, setPending] = useState<{ key: string; confirmed: boolean }>();
  const tick = useAction((v: { key: string; confirmed: boolean }) => api<Quality>(`/applications/${applicationId}/quality`, { body: v }), { onSuccess: (r) => qc.setQueryData(key, r) });
  return (
    <Card title="Before you submit" actions={q.data && <Badge tone={q.data.ready ? 'green' : 'amber'}>{q.data.ready ? 'Ready' : `${q.data.done} of ${q.data.total} done`}</Badge>}>
      {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorBox error={q.error} /> : <QualityList items={q.data!.items} pending={pending} onTick={(k, confirmed) => { const v = { key: k, confirmed }; setPending(v); tick.mutate(v, { onSettled: () => setPending(undefined) }); }} />}
    </Card>
  );
}
