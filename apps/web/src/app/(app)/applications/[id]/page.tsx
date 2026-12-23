'use client';

import { CheckCircle2, Circle, ExternalLink, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { CommHistory } from '@/components/comm-history';
import { ResumeText } from '@/components/resume-text';
import { QualityCard, QualityList } from '@/components/quality-card';
import { ConfirmAppliedModal, type SubmissionEvidence } from '@/components/status-modal';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Select, Textarea, LinkButton } from '@/components/ui';
import { ReplaceResume } from '@/components/resume/connections';
import { api } from '@/lib/api';
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, dayInput, fmtDate, fmtDateTime, interviewLabel } from '@/lib/constants';
import { useDraft } from '@/lib/draft';
import { useAction, useApi } from '@/lib/hooks';

export default function ApplicationDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const app = useApi<any>(['application', id], `/applications/${id}`);
  const kit = useApi<any>(['apply-kit', id], `/applications/${id}/apply-kit`);
  const versions = useApi<any[]>(['resume-versions'], '/resumes?kind=version');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [swap, setSwap] = useState<any>(null);
  const newest = useAction(() => api(`/applications/${id}`, { method: 'PATCH', body: { newestVersion: true, confirmReplace: true } }), { success: 'The newest version is attached', invalidate: [['application', id]] });
  const [note, setNote] = useState('');
  const [snapshot, setSnapshot] = useState<number | null>(null);
  const [f, setF, saved] = useDraft<any, any>(app.data, (d) => ({ followUpAt: dayInput(d.followUpAt), notes: d.notes ?? '', salary: d.salary ?? '', resumeVersionId: d.resumeVersionId ?? '', mode: d.mode ?? 'assisted' }), id);
  const inv = [['application', id], ['apply-kit', id], ['app-board'], ['apps'], ['dashboard']];
  const setStatus = useAction(({ status, confirm, evidence }: { status: string; confirm?: boolean; evidence?: SubmissionEvidence }) => api(`/applications/${id}/status`, { body: { status, confirmSubmittedByUser: confirm, ...evidence } }), { success: 'Status updated', invalidate: inv });
  const save = useAction((v: any) => api(`/applications/${id}`, { method: 'PATCH', body: { followUpAt: v.followUpAt || null, notes: v.notes || null, salary: v.salary || null, resumeVersionId: v.resumeVersionId || null, mode: v.mode, ...(v.confirmReplace ? { confirmReplace: true } : {}) } }), { success: 'Saved', invalidate: inv, onSuccess: (_, v) => saved(v) });
  const addNote = useAction(() => api(`/applications/${id}/notes`, { body: { note } }), { success: 'Note added', invalidate: inv, onSuccess: () => setNote('') });
  const remove = useAction(() => api(`/applications/${id}`, { method: 'DELETE' }), { success: 'Deleted', onSuccess: () => router.push('/applications') });
  if (app.isError) return <ErrorBox error={app.error} retry={() => app.refetch()} back={{ href: '/applications', label: 'All applications' }} />;
  if (app.isLoading || !f) return <Loading rows={6} />;
  const a = app.data;
  const changeStatus = (s: string) => (s === 'applied' && a.status !== 'applied' ? setConfirmOpen(true) : setStatus.mutate({ status: s }));
  return (
    <>
      <PageHeader
        title={a.title}
        subtitle={<>{a.company}{a.job && <> · <Link className="text-brand-2 underline" href={`/job/${a.job._id}`}>view job</Link></>}</>}
        actions={
          <>
            <Select value={a.status} onChange={(e) => changeStatus(e.target.value)} className="w-48" aria-label="Status" disabled={setStatus.isPending}>
              {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{APPLICATION_STATUS_LABELS[s]}</option>)}
            </Select>
            <Button variant="ghost" aria-label="Delete" onClick={() => confirm('Delete this application?') && remove.mutate(undefined)}><Trash2 className="size-4" /></Button>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Apply kit" actions={<Badge tone="brand">{kit.data?.mode ?? a.mode} apply</Badge>}>
            {kit.data ? (
              <div className="space-y-3">
                <Notice>{kit.data.notice}</Notice>
                <ul className="space-y-1.5 text-sm">
                  {kit.data.checklist.map((c: any) => <li key={c.key} className="flex items-center gap-2">{c.done ? <CheckCircle2 className="size-4 text-ok" /> : <Circle className="size-4 text-muted" />}{c.label}</li>)}
                </ul>
                <div className="flex flex-wrap gap-2">
                  {kit.data.officialUrl && <LinkButton external href={kit.data.officialUrl} variant="primary"><ExternalLink className="size-4" /> Open official application page</LinkButton>}
                  {a.job && <LinkButton href={`/job/${a.job._id}`}>Generate documents</LinkButton>}
                  {kit.data.coverLetter && <LinkButton href={`/resume-studio?doc=${kit.data.coverLetter._id}`}>Cover letter</LinkButton>}
                  {kit.data.answers && <LinkButton href={`/resume-studio?doc=${kit.data.answers._id}`}>Answers</LinkButton>}
                  {a.status !== 'applied' && <Button onClick={() => setConfirmOpen(true)}>I submitted it</Button>}
                </div>
                {kit.data.relevantProjects?.length > 0 && <div className="text-xs text-muted">Mention these projects: {kit.data.relevantProjects.map((p: any) => p.title).join(', ')}</div>}
              </div>
            ) : kit.isError ? <ErrorBox error={kit.error} retry={() => kit.refetch()} /> : <Loading rows={2} />}
          </Card>
          {APPLICATION_STATUSES.indexOf(a.status) < APPLICATION_STATUSES.indexOf('applied') && <QualityCard applicationId={id} />}
          <Card title="Details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Resume version used" hint={a.resume?.held ? `version ${a.resume.held.number} is attached` : undefined}>
                <Select value={f.resumeVersionId} onChange={(e) => setF({ ...f, resumeVersionId: e.target.value })}>
                  <option value="">—</option>
                  {versions.data?.map((v) => <option key={v._id} value={v._id}>{v.name} ({v.status})</option>)}
                </Select>
              </Field>
              <Field label="Apply mode">
                <Select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
                  <option value="assisted">Assisted (I fill the form)</option>
                  <option value="external">External site</option>
                </Select>
              </Field>
              <Field label="Follow-up date"><Input type="date" value={f.followUpAt} onChange={(e) => setF({ ...f, followUpAt: e.target.value })} /></Field>
              <Field label="Salary discussed"><Input value={f.salary} onChange={(e) => setF({ ...f, salary: e.target.value })} /></Field>
            </div>
            <div className="mt-3"><Field label="Notes"><Textarea rows={4} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
            {a.resume?.newest && !a.appliedAt && <div className="mt-3"><Notice>{a.resume.held ? `Version ${a.resume.held.number} of “${a.resume.name}” stays attached. You approved version ${a.resume.newest} since.` : `Version ${a.resume.newest} of “${a.resume.name}” is approved.`} <button type="button" className="font-semibold underline" disabled={newest.isPending} onClick={() => newest.mutate(undefined)}>Attach version {a.resume.newest}</button></Notice></div>}
            {swap && <ReplaceResume name={a.resume?.name ?? 'The resume'} sent={!!a.appliedAt} busy={save.isPending} onClose={() => setSwap(null)} onYes={() => save.mutate({ ...swap, confirmReplace: true }, { onSettled: () => setSwap(null) })} />}
            <div className="mt-3 flex justify-end"><Button variant="primary" onClick={() => (a.resumeVersionId && f.resumeVersionId !== a.resumeVersionId ? setSwap(f) : save.mutate(f))} loading={save.isPending}>Save</Button></div>
          </Card>
          <Card title="Activity">
            <div className="mb-3 flex gap-2">
              <Input placeholder="Add a note (e.g. called HR, assessment link received)…" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && note && addNote.mutate(undefined)} />
              <Button onClick={() => addNote.mutate(undefined)} disabled={!note}>Add</Button>
            </div>
            <ol className="space-y-2 border-l border-line pl-4 text-sm">
              {[...(a.activity ?? [])].reverse().map((x: any, i: number) => (
                <li key={i}>
                  <div className="text-xs text-muted">{fmtDateTime(x.at)} · {x.type}</div>
                  {x.type === 'status' ? <div>{APPLICATION_STATUS_LABELS[x.from as 'applied'] ?? x.from} → <b>{APPLICATION_STATUS_LABELS[x.to as 'applied'] ?? x.to}</b>{x.note ? ` — ${x.note}` : ''}</div> : <div>{x.note ?? x.to}</div>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Summary">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Status</dt><dd><Badge tone="brand">{APPLICATION_STATUS_LABELS[a.status as 'applied']}</Badge></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Applied</dt><dd>{fmtDate(a.appliedAt)}{a.submittedConfirmedByUser ? ' ✓' : ''}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Follow-up</dt><dd>{fmtDate(a.followUpAt)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Source</dt><dd>{a.source ?? '—'}</dd></div>
              {a.confirmation?.reference && <div className="flex justify-between"><dt className="text-muted">Reference</dt><dd>{a.confirmation.reference}</dd></div>}
              {a.confirmation && <div className="flex justify-between"><dt className="text-muted">Confirmed by</dt><dd>{a.confirmation.by === 'gmail_api' ? 'Gmail (sent)' : 'You'}</dd></div>}
              {a.outcome && <div className="flex justify-between"><dt className="text-muted">Outcome</dt><dd>{APPLICATION_STATUS_LABELS[a.outcome.result as 'offer']} after {APPLICATION_STATUS_LABELS[a.outcome.stage as 'applied']}</dd></div>}
            </dl>
          </Card>
          {a.versions?.length > 0 && (
            <Card title="What you sent">
              {a.versions.map((v: any) => (
                <button key={v._id} type="button" onClick={() => setSnapshot(v.version)} className="block w-full text-left text-sm hover:text-brand-2">
                  Submission {v.version} · {fmtDate(v.capturedAt)}
                  <div className="text-xs text-muted">{v.resume?.name ?? 'No resume linked'}{v.coverLetter ? ` · cover letter v${v.coverLetter.version}` : ''}</div>
                </button>
              ))}
            </Card>
          )}
          <Card title="Interviews" actions={<Link href={`/interviews?applicationId=${id}`} className="text-xs text-brand-2">Schedule →</Link>}>
            {a.interviews?.length ? a.interviews.map((i: any) => <div key={i._id} className="text-sm"><Link href={`/interviews?open=${i._id}`} className="hover:text-brand-2">{interviewLabel(i.type)} · {fmtDateTime(i.scheduledAt)}</Link> <Badge>{i.outcome}</Badge> {i.scheduledAt && i.outcome !== 'cancelled' && (new Date(i.scheduledAt) < new Date() ? <Link className="text-xs text-brand-2" href={`/messages?type=thank_you&interviewId=${i._id}`}>Thank-you note</Link> : <Link className="text-xs text-brand-2" href={`/messages?type=interview_confirm&interviewId=${i._id}`}>Confirm it</Link>)}</div>) : <p className="text-sm text-muted">None scheduled.</p>}
          </Card>
          <Card title="Documents">
            {a.documents?.length ? a.documents.map((d: any) => <Link key={d._id} href={`/resume-studio?doc=${d._id}`} className="block text-sm hover:text-brand-2">{d.type.replace('_', ' ')} · v{d.version} · {d.status}</Link>) : <p className="text-sm text-muted">No documents yet.</p>}
          </Card>
          <Card title="Messages and emails">
            <CommHistory of={`applicationId=${id}`} show={5} hide="application" />
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <Link href={`/messages?type=${a.appliedAt ? 'follow_up' : 'job_specific'}&applicationId=${id}`} className="text-brand-2">{a.appliedAt ? 'Write a follow-up' : 'Write a message'} →</Link>
              <Link href={`/email?applicationId=${id}`} className="text-brand-2">Write an email →</Link>
            </div>
          </Card>
        </div>
      </div>
      {snapshot != null && <SnapshotModal id={id} version={snapshot} onClose={() => setSnapshot(null)} />}
      <ConfirmAppliedModal open={confirmOpen} title={a.title} onClose={() => setConfirmOpen(false)} onConfirm={(evidence) => { setStatus.mutate({ status: 'applied', confirm: true, evidence }); setConfirmOpen(false); }} />
    </>
  );
}

const text = (v: unknown): string => (v == null ? '' : typeof v === 'string' ? v : Array.isArray(v) ? v.map(text).filter(Boolean).join('\n') : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${text(x)}`).join('\n') : String(v));

/** Read-only view of a frozen submission. */
function SnapshotModal({ id, version, onClose }: { id: string; version: number; onClose: () => void }) {
  const q = useApi<any>(['application', id, 'version', version], `/applications/${id}/versions/${version}`);
  const v = q.data;
  const doc = (label: string, d: any) => d && (
    <details className="rounded-lg border border-line p-3">
      <summary className="cursor-pointer text-sm font-medium">{label} · v{d.version}{d.basis === 'latest_approved_for_job' ? ' (latest approved for this job; you did not link it)' : ''}</summary>
      <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-muted">{text(d.content)}</pre>
    </details>
  );
  return (
    <Modal open onClose={onClose} title={`Submission ${version}`} wide>
      {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorBox error={q.error} /> : (
        <div className="space-y-3">
          <Notice>Frozen when you confirmed the submission. Later edits to the job or your documents do not change it.</Notice>
          {v.quality && (
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-medium">Checklist at submission · {v.quality.done} of {v.quality.total} done</summary>
              <div className="mt-3"><QualityList items={v.quality.items} /></div>
            </details>
          )}
          {v.match?.score != null && <p className="text-sm text-muted">Match score at the time: {v.match.score}</p>}
          <details className="rounded-lg border border-line p-3">
            <summary className="cursor-pointer text-sm font-medium">Job: {v.job?.title} · {v.job?.company ?? 'Unknown company'}</summary>
            <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-muted">{v.job?.description || 'No job description was stored.'}</pre>
          </details>
          {v.resume?.document ? (
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-medium">Resume: {v.resume.name}{v.resume.number ? ` · version ${v.resume.number}` : ''}</summary>
              {v.resume.note && <div className="mt-3"><Notice tone="amber">{v.resume.note}</Notice></div>}
              <div className="mt-3"><ResumeText doc={v.resume.document} /></div>
            </details>
          ) : v.resume ? doc(`Resume: ${v.resume.name}`, v.resume) : <p className="text-sm text-muted">No resume version was linked to this application.</p>}
          {doc('Cover letter', v.coverLetter)}
          {doc('Application answers', v.answers)}
        </div>
      )}
    </Modal>
  );
}
