'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { APPLICATION_STATUS_LABELS, fmtDateTime, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { useStudio } from './start';
import { Badge, Button, Card, Empty, ErrorBox, Loading, Modal, Select } from '@/components/ui';

export interface Recommended { id: string; name: string; status: string; number: number | null; isDefault: boolean; forThisJob: boolean; found: string[]; hidden: string[]; gaps: string[]; total: number; pct: number | null; reasons: string[] }
interface Recommendation { best: Recommended | null; others: Recommended[]; total: number }
interface Sent { kind: 'application' | 'email'; resumeId: string; name: string; number: number | null; fixedId: string | null; exportId: string | null; to: string; contactId: string | null; href: string; at: string; state: string }
const LINK = 'font-semibold text-brand-2 hover:underline';

export const useRecommended = (jobId: string | null | undefined) => useApi<Recommendation>(['job', jobId, 'recommended-resume'], jobId ? `/jobs/${jobId}/recommended-resume` : null);

/** Makes a new resume for a job, from the given resume or your default one, and opens the suggestions. */
export function useTailor() {
  const router = useRouter();
  const studio = useStudio();
  return useAction(async (b: { jobId?: string; job?: { title: string; company: string | null; description: string }; from?: string }) => {
    const all = studio.data?.versions.filter((v) => !v.archived) ?? [];
    let base = b.from ?? all.find((v) => v.isDefault)?.id ?? all[0]?.id;
    base ??= (await api<{ _id: string }>('/resumes/versions/from-profile', { method: 'POST', body: {} }))._id;
    return api<{ id: string }>(`/resumes/${base}/tailor`, { body: b.job ? { job: b.job } : { jobId: b.jobId } });
  }, { success: 'Tailored version made', invalidate: [['resume-versions'], ['resumes'], ['job'], ['resume-tailoring']], onSuccess: (r) => router.push(`/resume-studio/${r.id}/tailor`) });
}

function Words({ label, words, tone }: { label: string; words: string[]; tone: 'amber' | 'default' }) {
  if (!words.length) return null;
  return <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs"><span className="text-muted">{label}:</span>{words.slice(0, 8).map((s) => <Badge key={s} tone={tone}>{s}</Badge>)}{words.length > 8 && <span className="text-muted">and {words.length - 8} more</span>}</div>;
}

/** The resume that shows most of what the job asks for, with the reasons. */
export function RecommendedResume({ jobId }: { jobId: string }) {
  const q = useRecommended(jobId);
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={2} />;
  const r = q.data.best;
  if (!r) return <p className="text-sm text-muted">You have no resume yet. Tailor one for this job, or make one in the <Link className={LINK} href="/resume-studio">resume studio</Link>.</p>;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2"><Link href={`/resume-studio/${r.id}`} className="break-words text-sm font-semibold hover:text-brand-2">{r.name}</Link><Badge tone={r.status === 'approved' ? 'green' : 'amber'}>{r.status === 'approved' ? 'approved' : 'draft'}</Badge></div>
      {r.pct != null && <p className="mt-1.5 text-[13px]"><b>Keyword match {r.pct}%</b></p>}
      <ul className="mt-1 list-disc space-y-0.5 pl-4.5 text-[13px] text-soft">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
      <Words label="You have it, but this resume does not show it" words={r.hidden} tone="amber" />
      <Words label="Not in your profile" words={r.gaps} tone="default" />
      {q.data.others.length > 0 && (
        <details className="mt-3 text-[13px]"><summary className="cursor-pointer font-semibold text-soft">Other resumes ({q.data.others.length})</summary>
          <ul className="mt-1.5 space-y-2">{q.data.others.map((x) => <li key={x.id}><Link href={`/resume-studio/${x.id}`} className="font-semibold hover:text-brand-2">{x.name}</Link><p className="text-muted">{x.reasons.join(' · ')}</p></li>)}</ul>
        </details>
      )}
      <p className="mt-2.5 text-xs text-muted">This compares words only. It does not say how an employer decides.</p>
    </>
  );
}

/** For a job or hiring post: the best resume, and a new one for exactly this job. */
export function ResumeForJob({ jobId, title }: { jobId: string; title?: string }) {
  const tailor = useTailor();
  return <Card title={title ?? 'Resume to send'} actions={<Button size="sm" onClick={() => tailor.mutate({ jobId })} loading={tailor.isPending}>Create tailored resume</Button>}><RecommendedResume jobId={jobId} /></Card>;
}

/** Which resume goes with a message. Nothing is attached that is not chosen here. */
export function AttachResume({ jobId, value, onChange }: { jobId?: string | null; value: string; onChange: (id: string) => void }) {
  const studio = useStudio();
  const best = useRecommended(jobId).data;
  const rows = (studio.data?.versions ?? []).filter((v) => !v.archived && v.status === 'approved');
  const first = [best?.best, ...(best?.others ?? [])].find((r) => r?.status === 'approved')?.id;
  if (!studio.data) return null;
  if (!rows.length) return <span className="text-xs text-muted">To attach a resume, <Link className={LINK} href="/resume-studio">approve one first</Link>.</span>;
  return (
    <label className="flex max-w-full items-center gap-2 text-xs font-semibold text-soft">Resume
      <Select className="!w-56 max-w-full" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Nothing attached</option>
        {[...rows].sort((a, b) => Number(b.id === first) - Number(a.id === first)).map((v) => <option key={v.id} value={v.id}>{v.name}{v.id === first ? ' (fits best)' : ''}</option>)}
      </Select>
    </label>
  );
}

/** An attached resume is only replaced after this question. */
export function ReplaceResume({ name, sent, busy, onYes, onClose }: { name: string; sent?: boolean; busy?: boolean; onYes: () => void; onClose: () => void }) {
  return (
    <Modal open title="Replace the attached resume?" onClose={onClose}>
      <p className="text-sm">“{name}” is attached to this application. {sent ? 'You already sent the application. The record of what you sent stays as it is; only the link here changes.' : 'The other resume takes its place. No resume is deleted.'}</p>
      <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Keep “{name}”</Button><Button variant="primary" onClick={onYes} loading={busy}>Replace it</Button></div>
    </Modal>
  );
}

/** Who got what and when. With `contactId`: everything one contact got. */
export function SentList({ resumeId, contactId }: { resumeId?: string; contactId?: string }) {
  const q = useApi<Sent[]>(['resumes', 'sent', resumeId ?? contactId], resumeId ? `/resumes/${resumeId}/sent` : `/resumes/sent?contactId=${contactId}`);
  const [all, setAll] = useState(false);
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={2} />;
  if (!q.data.length) return resumeId ? <Empty title="Nobody got this resume yet" body="Applications you confirm and emails you send with this resume stand here, with the version." /> : <p className="text-sm text-muted">This contact got no resume through CareerOS yet.</p>;
  return (
    <>
      <ul className="divide-y divide-line-soft" aria-label="Who got it">
        {(all ? q.data : q.data.slice(0, 8)).map((s, i) => (
          <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-sm">
            <div className="min-w-0">
              {resumeId ? <Link href={s.href} className="break-words font-medium hover:text-brand-2">{s.to}</Link> : <Link href={`/resume-studio/${s.resumeId}`} className="break-words font-medium hover:text-brand-2">{s.name}</Link>}
              <p className="text-xs text-muted">{s.kind === 'email' ? 'Email' : resumeId ? `Application, ${APPLICATION_STATUS_LABELS[s.state as 'applied'] ?? s.state}` : `Application: ${s.to}`} · {s.number ? `version ${s.number}` : 'version not recorded'} · {fmtDateTime(s.at)}</p>
            </div>
            {s.exportId && <a className={`text-[13px] ${LINK}`} href={`/api/v1/resume-exports/${s.exportId}/file?look=1`} target="_blank" rel="noreferrer">Open the file<span className="sr-only"> sent to {s.to}</span></a>}
          </li>
        ))}
      </ul>
      {q.data.length > 8 && <button type="button" className={`mt-1 text-[13px] ${LINK}`} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${plural(q.data.length, 'entry', 'entries')}`}</button>}
    </>
  );
}
