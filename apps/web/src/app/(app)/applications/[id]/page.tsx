'use client';

import { CheckCircle2, Circle, ExternalLink, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ConfirmAppliedModal } from '@/components/status-modal';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, fmtDate, fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

export default function ApplicationDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const app = useApi<any>(['application', id], `/applications/${id}`);
  const kit = useApi<any>(['apply-kit', id], `/applications/${id}/apply-kit`);
  const versions = useApi<any[]>(['resume-versions'], '/resumes?kind=version');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [note, setNote] = useState('');
  const [f, setF] = useState<any>(null);
  useEffect(() => {
    if (app.data) setF({ followUpAt: app.data.followUpAt?.slice(0, 10) ?? '', notes: app.data.notes ?? '', salary: app.data.salary ?? '', resumeVersionId: app.data.resumeVersionId ?? '', mode: app.data.mode ?? 'assisted' });
  }, [app.data]);
  const inv = [['application', id], ['apply-kit', id], ['app-board'], ['apps'], ['dashboard']];
  const setStatus = useAction(({ status, confirm, note }: { status: string; confirm?: boolean; note?: string }) => api(`/applications/${id}/status`, { body: { status, confirmSubmittedByUser: confirm, note: note || undefined } }), { success: 'Status updated', invalidate: inv });
  const save = useAction(() => api(`/applications/${id}`, { method: 'PATCH', body: { followUpAt: f.followUpAt ? new Date(`${f.followUpAt}T09:00:00+05:30`).toISOString() : null, notes: f.notes || null, salary: f.salary || null, resumeVersionId: f.resumeVersionId || null, mode: f.mode } }), { success: 'Saved', invalidate: inv });
  const addNote = useAction(() => api(`/applications/${id}/notes`, { body: { note } }), { success: 'Note added', invalidate: inv, onSuccess: () => setNote('') });
  const remove = useAction(() => api(`/applications/${id}`, { method: 'DELETE' }), { success: 'Deleted', onSuccess: () => router.push('/applications') });
  if (app.isLoading || !f) return <Loading rows={6} />;
  if (app.isError) return <ErrorBox error={app.error} />;
  const a = app.data;
  const changeStatus = (s: string) => (s === 'applied' && a.status !== 'applied' ? setConfirmOpen(true) : setStatus.mutate({ status: s }));
  return (
    <>
      <PageHeader
        title={a.title}
        subtitle={<>{a.company}{a.job && <> · <Link className="text-brand-2" href={`/job/${a.job._id}`}>view job</Link></>}</>}
        actions={
          <>
            <Select value={a.status} onChange={(e) => changeStatus(e.target.value)} className="w-48" aria-label="Status">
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
                  {kit.data.officialUrl && <a href={kit.data.officialUrl} target="_blank" rel="noopener noreferrer"><Button variant="primary"><ExternalLink className="size-4" /> Open official application page</Button></a>}
                  {a.job && <Link href={`/job/${a.job._id}`}><Button>Generate documents</Button></Link>}
                  {kit.data.coverLetter && <Link href={`/resume-studio?doc=${kit.data.coverLetter._id}`}><Button>Cover letter</Button></Link>}
                  {kit.data.answers && <Link href={`/resume-studio?doc=${kit.data.answers._id}`}><Button>Answers</Button></Link>}
                  {a.status !== 'applied' && <Button onClick={() => setConfirmOpen(true)}>I submitted it</Button>}
                </div>
                {kit.data.relevantProjects?.length > 0 && <div className="text-xs text-muted">Mention these projects: {kit.data.relevantProjects.map((p: any) => p.title).join(', ')}</div>}
              </div>
            ) : <Loading rows={2} />}
          </Card>
          <Card title="Details">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Resume version used">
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
            <div className="mt-3 flex justify-end"><Button variant="primary" onClick={() => save.mutate(undefined)} loading={save.isPending}>Save</Button></div>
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
            </dl>
          </Card>
          <Card title="Interviews" actions={<Link href={`/interviews?applicationId=${id}`} className="text-xs text-brand-2">Schedule →</Link>}>
            {a.interviews?.length ? a.interviews.map((i: any) => <div key={i._id} className="text-sm">{i.type} · {fmtDateTime(i.scheduledAt)} <Badge>{i.outcome}</Badge></div>) : <p className="text-sm text-muted">None scheduled.</p>}
          </Card>
          <Card title="Documents">
            {a.documents?.length ? a.documents.map((d: any) => <Link key={d._id} href={`/resume-studio?doc=${d._id}`} className="block text-sm hover:text-brand-2">{d.type.replace('_', ' ')} · v{d.version} · {d.status}</Link>) : <p className="text-sm text-muted">No documents yet.</p>}
          </Card>
          <Card title="Emails">
            {a.emails?.length ? a.emails.map((m: any) => <div key={m._id} className="text-sm">{m.subject} <Badge tone={m.status === 'sent' ? 'green' : 'amber'}>{m.status}</Badge></div>) : <p className="text-sm text-muted">None.</p>}
            <Link href={`/email?applicationId=${id}`} className="mt-2 block text-xs text-brand-2">Write an email →</Link>
          </Card>
        </div>
      </div>
      <ConfirmAppliedModal open={confirmOpen} title={a.title} onClose={() => setConfirmOpen(false)} onConfirm={(n) => { setStatus.mutate({ status: 'applied', confirm: true, note: n }); setConfirmOpen(false); }} />
    </>
  );
}
