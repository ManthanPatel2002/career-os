'use client';

import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { fmtDateTime, plural } from '@/lib/constants';
import { RUN_STATUS as RUN_WORDS } from '@/lib/runs';
import { useAction, useApi } from '@/lib/hooks';
import { RESEARCH_KEYS, RUN_STATUS, modeText, type RunRow, type SavedResearch } from '@/lib/research';
import { Badge, Button, Card, Empty, ErrorBox, Input, LinkButton, Loading, Pager } from './ui';

const LIMIT = 10;

/** Starts a research again with the same rules. */
export function useAgain() {
  const router = useRouter();
  return useAction((v: object) => api<{ id: string }>('/research', { body: v }), { invalidate: RESEARCH_KEYS, onSuccess: (r) => router.push(`/researcher/${r.id}`) });
}

export function ResearchHistory() {
  const [page, setPage] = useState(1);
  const q = useApi<{ items: RunRow[]; total: number }>(['research', 'list', page, LIMIT], `/research?page=${page}&limit=${LIMIT}`, { keep: true, refetchInterval: (x) => (x.state.data?.items.some((r) => r.status === 'running') ? 3000 : false) });
  const del = useAction((id: string) => api(`/research/${id}`, { method: 'DELETE' }), { invalidate: [['research']], success: 'Taken out of the history. The openings stay in your list.' });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={5} />;
  if (!q.data.items.length) return <Empty title="No research yet" body="Every research you start is kept here with its report." action={<LinkButton variant="primary" href="/researcher">Start a research</LinkButton>} />;
  return (
    <>
      <ul className="space-y-3">
        {q.data.items.map((r) => {
          const c = r.counts;
          return (
            <li key={r.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <Link href={`/researcher/${r.id}`} className="break-words font-semibold hover:text-brand-2">{r.sentence || 'Fitting your profile'}</Link>
                    <p className="mt-0.5 text-[13px] text-muted">{fmtDateTime(r.startedAt)} · {modeText(r)}{r.trigger === 'automation' ? ' · planned' : ''}</p>
                    <p className="mt-1.5 text-sm text-soft">{r.sources.done} of {plural(r.sources.all, 'source')} answered{c ? `. ${c.fits} fit, ${c.check} to check, ${c.isNew} new` : ''}</p>
                  </div>
                  <Badge tone={RUN_STATUS[r.status].tone}>{RUN_STATUS[r.status].label}</Badge>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <LinkButton size="sm" href={`/researcher/${r.id}`} aria-label={`Open: ${r.sentence}`}>Open</LinkButton>
                  <LinkButton size="sm" href={`/researcher?from=${r.id}`} aria-label={`Change and run again: ${r.sentence}`}>Change and run again</LinkButton>
                  {r.status !== 'running' && <Button size="sm" variant="ghost" aria-label={`Delete from the history: ${r.sentence}`} onClick={() => confirm('Take this research out of the history? The openings stay in your list.') && del.mutate(r.id)}><Trash2 className="size-4" /></Button>}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      <Pager page={page} total={q.data.total} limit={LIMIT} onPage={setPage} />
    </>
  );
}

export function SavedResearches() {
  const q = useApi<SavedResearch[]>(['research', 'saved'], '/research/saved');
  const again = useAgain();
  const daily = useAction((x: { id: string; scheduled: boolean }) => api(`/research/saved/${x.id}`, { method: 'PATCH', body: { scheduled: x.scheduled } }), { invalidate: [['research', 'saved'], ['automation', 'research']] });
  const del = useAction((id: string) => api(`/research/saved/${id}`, { method: 'DELETE' }), { invalidate: [['research', 'saved']], success: 'Deleted' });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={3} />;
  if (!q.data.length) return <Empty title="No saved research" body="Open a finished research and press Save. Then you can run it again with one click, and see only what is new." action={<LinkButton href="/researcher?tab=history">Open the history</LinkButton>} />;
  return (
    <div className="space-y-3">
    <DailyTimes />
    <ul className="space-y-3">
      {q.data.map((s) => (
        <li key={s.id}>
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-64">
                <h3 className="break-words font-sans text-[15px] font-semibold">{s.name}</h3>
                <p className="mt-0.5 break-words text-sm text-soft">{[...new Set(s.lines.map((l) => l.value))].join(' · ')}</p>
                <p className="mt-1 text-[13px] text-muted">{s.lastRunAt ? <>Last run {fmtDateTime(s.lastRunAt)}{s.lastNew != null ? `, ${s.lastNew} new` : ''}{s.lastRunId && <> · <Link className="underline" href={`/researcher/${s.lastRunId}`}>open</Link></>}</> : 'Not run yet'}</p>
              </div>
              {s.lastStatus && <Badge tone={RUN_STATUS[s.lastStatus].tone}>{RUN_STATUS[s.lastStatus].label}</Badge>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" loading={again.isPending} onClick={() => again.mutate({ savedSearchId: s.id, mode: 'new' })}>Show only new</Button>
              <Button size="sm" onClick={() => again.mutate({ savedSearchId: s.id, mode: s.mode })}>Run all</Button>
              <label className="flex items-center gap-2 px-1 text-sm"><input type="checkbox" checked={s.scheduled} disabled={daily.isPending} onChange={(e) => daily.mutate({ id: s.id, scheduled: e.target.checked })} /> Run every day</label>
              <Button size="sm" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => confirm(`Delete “${s.name}”? Its past runs stay in the history.`) && del.mutate(s.id)}><Trash2 className="size-4" /></Button>
            </div>
          </Card>
        </li>
      ))}
    </ul>
    </div>
  );
}

interface At { on: boolean; time: string | null; nextRunAt: string | null; last: { status: string; scheduledFor: string; trigger: string; error: string | null; skipped: string | null } | null }
interface Times { timeZone: string; automatic: boolean; scheduled: number; full: At | null; fresh: At | null }
const WHAT = [['full', 'Everything'], ['fresh', 'Only new']] as const;

/** When the chosen researches run by themselves, and what really happened the last time. */
function DailyTimes() {
  const q = useApi<Times>(['automation', 'research'], '/automation/research');
  const save = useAction((b: object) => api('/automation/research', { method: 'PUT', body: b }), { invalidate: [['automation'], ['rules']], success: 'Saved' });
  if (!q.data) return null;
  const { full, fresh, automatic, scheduled, timeZone } = q.data;
  const of = { full, fresh };
  return (
    <Card title="Every day">
      <p className="-mt-2 mb-3 text-[13px] text-muted">{scheduled ? `${plural(scheduled, 'research', 'researches')} below ${scheduled === 1 ? 'runs' : 'run'} at these times (${timeZone.replace(/_/g, ' ')}).` : 'Switch on “Run every day” at a research below. Then it runs at these times.'} The hourly scans use rules only, so they cost no AI requests.</p>
      <ul className="space-y-3">
        {WHAT.map(([k, label]) => {
          const x = of[k];
          const time = x?.time ?? (k === 'full' ? '08:00' : '15:00');
          return (
            <li key={k} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <label className="flex min-w-32 items-center gap-2 font-medium"><input type="checkbox" checked={!!x?.on} disabled={save.isPending} onChange={(e) => save.mutate({ [k]: { on: e.target.checked, time } })} /> {label}</label>
              <Input key={time} type="time" aria-label={`Time for: ${label}`} className="!w-32" defaultValue={time} onBlur={(e) => /^\d\d:\d\d$/.test(e.target.value) && e.target.value !== time && save.mutate({ [k]: { on: !!x?.on, time: e.target.value } })} />
              <span className="min-w-0 basis-52 grow text-[13px] text-muted">
                {!automatic ? 'Automatic runs are switched off on this computer.' : x?.nextRunAt ? `Next: ${fmtDateTime(x.nextRunAt)}.` : 'Does not run.'}
                {x?.last && !x.last.skipped && <> Last: {fmtDateTime(x.last.scheduledFor)}, <b className={x.last.status === 'succeeded' ? 'font-semibold' : 'font-semibold text-warn'}>{RUN_WORDS[x.last.status] ?? x.last.status}</b>{x.last.trigger === 'catch_up' && x.last.status === 'succeeded' ? ' (caught up later)' : ''}.{x.last.status === 'missed' ? ' CareerOS was not running then.' : x.last.error ? ` ${x.last.error}` : ''}</>}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

