'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { fmtDateTime, plural, type ResumeChange } from '@/lib/constants';
import { useApi } from '@/lib/hooks';
import type { ResumeDraft } from '@/lib/resume-draft';
import { Badge, Button, Empty, ErrorBox, Loading, Modal, Notice, cn } from '@/components/ui';
import { SECTION_LABEL } from './look';
import { ResumePages } from './pages';

interface History {
  versions: Array<{ id: string; number: number; parentNumber: number | null; name: string; reason: string; note: string | null; at: string; summary: string | null; changes: ResumeChange[]; target: { title?: string; company?: string } | null; template: string | null }>;
  states: Array<{ id: string; at: string; note: string; current: boolean }>;
}
const KIND = { added: 'Added', removed: 'Removed', changed: 'Changed', moved: 'Moved' } as const;
const LABEL: Record<string, string> = { ...SECTION_LABEL, name: 'Name', headline: 'Headline', contact: 'Contact', order: 'Order of sections' };

/** Old and new text of each change, side by side in words. */
export function ChangeList({ changes }: { changes: ResumeChange[] }) {
  if (!changes.length) return <p className="text-sm text-muted">No change in the text.</p>;
  return (
    <ul className="space-y-3">
      {changes.map((c, i) => (
        <li key={i} className="rounded-xl border border-line p-3 text-sm">
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-soft"><Badge tone={c.kind === 'added' ? 'green' : c.kind === 'removed' ? 'red' : 'blue'}>{KIND[c.kind]}</Badge>{LABEL[c.section] ?? c.section}{c.entry ? ` · ${c.entry}` : ''}</div>
          {c.old && <p className="whitespace-pre-line break-words"><span className="sr-only">Before: </span><del className="text-muted decoration-accent/60">{c.old}</del></p>}
          {c.now && <p className="whitespace-pre-line break-words"><span className="sr-only">Now: </span><ins className="no-underline">{c.now}</ins></p>}
        </li>
      ))}
    </ul>
  );
}

export function VersionHistory({ draft }: { draft: ResumeDraft }) {
  const q = useApi<History>(['resume-history', draft.id], `/resumes/${draft.id}/versions`);
  const [open, setOpen] = useState<{ title: string; note?: string | null; query: { number?: number; state?: string }; changes?: ResumeChange[] } | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={4} />;
  const restore = async (which: { number?: number; state?: string }) => {
    setBusy(true);
    const r = await draft.run(() => api(which.number ? `/resumes/${draft.id}/versions/${which.number}/restore` : `/resumes/${draft.id}/states/${which.state}/restore`, { method: 'POST' }));
    setBusy(false);
    if (r) setOpen(null);
  };
  const row = 'flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5';
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-1 text-sm font-bold">Fixed versions</h3>
        <p className="mb-2 text-xs text-muted">Made when you approve or send. They hold the complete text and never change.</p>
        {q.data.versions.length ? (
          <ul className="divide-y divide-line-soft rounded-xl border border-line">
            {q.data.versions.map((v) => (
              <li key={v.id} className={row}>
                <div className="min-w-0 flex-1 text-sm"><div className="font-semibold">Version {v.number} <span className="font-normal text-muted">{fmtDateTime(v.at)} · {v.reason === 'sent' ? 'sent' : v.reason === 'upgrade' ? 'from an older record' : 'approved'}</span></div><div className="break-words text-[13px] text-soft">{[v.summary, v.target?.title && `for ${[v.target.title, v.target.company].filter(Boolean).join(', ')}`].filter(Boolean).join(' · ')}</div>{v.note && <div className="text-xs text-warn">{v.note}</div>}</div>
                <Button size="sm" aria-label={`Open version ${v.number}`} onClick={() => setOpen({ title: `Version ${v.number}`, note: v.note, query: { number: v.number }, changes: v.changes })}>Open</Button>
              </li>
            ))}
          </ul>
        ) : <Empty title="No fixed version yet" body="Approve this resume to make the first one." />}
      </section>
      <section>
        <h3 className="mb-1 text-sm font-bold">Earlier states of the draft</h3>
        <p className="mb-2 text-xs text-muted">The last {plural(q.data.states.length, 'state')}. Changes within ten minutes are one state.</p>
        <ul className="divide-y divide-line-soft rounded-xl border border-line">
          {q.data.states.map((s) => (
            <li key={s.id} className={row}>
              <div className="min-w-0 text-sm">{fmtDateTime(s.at)} <span className="text-muted">{s.note}</span></div>
              {s.current ? <Badge>Now</Badge> : <Button size="sm" aria-label={`Open the state of ${fmtDateTime(s.at)}`} onClick={() => setOpen({ title: `State of ${fmtDateTime(s.at)}`, query: { state: s.id } })}>Open</Button>}
            </li>
          ))}
        </ul>
      </section>
      {open && (
        <Modal open wide onClose={() => setOpen(null)} title={open.title}>
          <div className="space-y-4">
            {open.note && <Notice tone="amber">{open.note}</Notice>}
            <div className={cn('flex flex-wrap items-center justify-between gap-2')}><p className="text-[13px] text-soft">Restoring copies it into your draft. The draft of now stays in this list.</p><Button size="sm" variant="primary" loading={busy} onClick={() => void restore(open.query)}>Restore this</Button></div>
            <ResumePages id={draft.id} stamp="fixed" query={open.query} />
            {open.changes && open.changes.length > 0 && <section><h3 className="mb-2 text-sm font-bold">What changed in this version</h3><ChangeList changes={open.changes} /></section>}
          </div>
        </Modal>
      )}
    </div>
  );
}
