'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { DEFAULT_MATCH_WEIGHTS, browserZone, fmtDateTime, setTimeZone } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Card, Empty, ErrorBox, Field, Loading, Pager, Select, table } from './ui';

const WEIGHT_LABELS: Record<string, string> = { skills: 'Skills', experience: 'Experience', projects: 'Projects', responsibilities: 'Responsibilities', seniority: 'Seniority', location: 'Location', compensation: 'Pay', other: 'Other (degree, certifications)' };

export function MatchScore({ s }: { s: any }) {
  const [w, setW] = useState<Record<string, number>>(s.matchWeights);
  const total = Object.values(w).reduce((a, b) => a + Number(b), 0);
  const save = useAction((weights: Record<string, number>) => api('/settings/ai', { method: 'PUT', body: { matchWeights: weights } }), { success: 'Weights saved. Recompute matches to apply them.', invalidate: [['settings']] });
  const recompute = useAction(() => api('/job-matches/recompute', { body: { force: true } }), { success: 'Matches recomputed', invalidate: [['matches']] });
  return (
    <Card title="Match score weights">
      <p className="mb-3 text-sm text-muted">The match score is a deterministic, explainable fit between your verified profile and the job text. It is <b>not</b> a probability of being hired. Weights are normalized to 100.</p>
      <div className="space-y-3">
        {Object.keys(DEFAULT_MATCH_WEIGHTS).map((k) => (
          <div key={k} className="flex items-center gap-3 text-sm">
            <span className="w-48">{WEIGHT_LABELS[k]}</span>
            <input type="range" min={0} max={60} value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} className="flex-1 accent-brand" aria-label={WEIGHT_LABELS[k]} />
            <span className="w-16 text-right tabular-nums">{w[k]} <span className="text-xs text-muted">({total ? Math.round((w[k] / total) * 100) : 0}%)</span></span>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" disabled={!total} loading={save.isPending} onClick={() => save.mutate(w)}>Save weights</Button>
        <Button onClick={() => setW({ ...DEFAULT_MATCH_WEIGHTS })}>Reset to default ({Object.values(DEFAULT_MATCH_WEIGHTS).join('/')})</Button>
        <Button variant="ghost" loading={recompute.isPending} onClick={() => recompute.mutate(undefined)}>Recompute all matches</Button>
      </div>
    </Card>
  );
}

export function TimeZone() {
  const q = useApi<{ timeZone: string; choices: string[] }>(['time-zone'], '/automation/time-zone');
  const [zone, setZone] = useState<string | null>(null);
  const here = browserZone();
  const save = useAction((timeZone: string) => api<{ timeZone: string; rulesMoved: number }>('/automation/time-zone', { method: 'PUT', body: { timeZone } }), {
    success: (r) => `Time zone saved.${r.rulesMoved ? ` ${r.rulesMoved} schedules keep their clock time in it.` : ''}`,
    invalidate: [['time-zone'], ['me'], ['rules'], ['dashboard'], ['briefing']],
    onSuccess: (r) => { setTimeZone(r.timeZone); setZone(null); },
  });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const value = zone ?? q.data!.timeZone;
  const now = new Date().toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit', timeZone: value });
  return (
    <Card title="Time zone">
      <div className="max-w-xl space-y-3 text-sm">
        <p className="text-muted">Used for your days, reminders, schedules, reports and every time shown in CareerOS.</p>
        <Field label="Time zone" hint={`There it is ${now}`}>
          <Select value={value} onChange={(e) => setZone(e.target.value)}>{q.data!.choices.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</Select>
        </Field>
        {here !== value && q.data!.choices.includes(here) && <p className="text-xs text-muted">This computer is set to {here.replace(/_/g, ' ')}. <button type="button" className="text-brand-2 underline" onClick={() => setZone(here)}>Use that</button></p>}
        <Button variant="primary" disabled={value === q.data!.timeZone} loading={save.isPending} onClick={() => save.mutate(value)}>Save time zone</Button>
      </div>
    </Card>
  );
}

const details = (m: Record<string, unknown> | null | undefined) => Object.entries(m ?? {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ');

/** Every change CareerOS made for you or that you made, newest first. */
export function History() {
  const [page, setPage] = useState(1);
  const q = useApi<any>(['audit', page], `/audit-logs?page=${page}&limit=20`, { keep: true });
  return (
    <Card title="Change history" flush>
      <p className="px-5 pb-3 text-[13px] text-soft">What was changed, sent, connected or deleted. Passwords and keys are never written here.</p>
      {q.isLoading ? <div className="px-5 pb-5"><Loading /></div> : q.isError ? <div className="px-5 pb-5"><ErrorBox error={q.error} retry={() => q.refetch()} /></div> : !q.data.items.length ? <div className="px-5 pb-5"><Empty title="Nothing yet" /></div> : (
        <>
          <table className={table.table}>
            <thead><tr>{['When', 'Action', 'Record', 'Details'].map((h) => <th key={h} className={table.th}>{h}</th>)}</tr></thead>
            <tbody>{q.data.items.map((a: any) => (
              <tr key={a._id} className={table.row}>
                <td className={`${table.td} whitespace-nowrap`}>{fmtDateTime(a.createdAt)}</td><td className={table.td}>{a.action}</td><td className={table.td}>{a.entity ?? ''}</td>
                <td className={`${table.td} max-w-xs truncate text-muted`} title={details(a.meta)}>{details(a.meta)}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className="px-5 pb-4"><Pager page={page} total={q.data.total} limit={20} onPage={setPage} /></div>
        </>
      )}
    </Card>
  );
}
