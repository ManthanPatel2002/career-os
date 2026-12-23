'use client';

import { useEffect, useState } from 'react';
import { qs } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { ErrorBox, Input, Loading, MatchPill, Modal } from './ui';

/** Choose one saved job, best match first. */
export function JobPicker({ title, hint, pending, onClose, onPick, extra }: { title: string; hint?: string; pending?: boolean; /** Another way to name a job. */ extra?: React.ReactNode; onClose: () => void; onPick: (jobId: string) => void }) {
  const [q, setQ] = useState('');
  const [find, setFind] = useState('');
  useEffect(() => { const t = setTimeout(() => setFind(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const jobs = useApi<any>(['jobs', 'picker', find], `/jobs${qs({ q: find, limit: 12, sort: 'score' })}`, { keep: true });
  return (
    <Modal open onClose={onClose} title={title}>
      {hint && <p className="mb-3 text-sm text-soft">{hint}</p>}
      {extra && <div className="mb-3">{extra}</div>}
      <Input aria-label="Search your jobs" placeholder="Search by title or company" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 max-h-[50vh] overflow-y-auto">
        {jobs.isLoading ? <Loading /> : jobs.error ? <ErrorBox error={jobs.error} /> : (
          <ul className="space-y-1.5">
            {jobs.data?.items.map((j: any) => (
              <li key={j._id}><button type="button" disabled={pending} onClick={() => onPick(j._id)} className="flex w-full items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-left hover:border-brand/50 disabled:opacity-60">
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{j.title}</span><span className="block truncate text-xs text-muted">{j.company ?? 'Company not listed'}{j.location ? ` · ${j.location}` : ''}</span></span>
                <MatchPill score={j.score ?? j.matchScore ?? j.match?.score} />
              </button></li>
            ))}
            {!jobs.data?.items.length && <li className="py-6 text-center text-sm text-muted">{find ? 'No saved job fits these words.' : 'No jobs saved yet. Find or import one first.'}</li>}
          </ul>
        )}
      </div>
    </Modal>
  );
}
