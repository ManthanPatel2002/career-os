'use client';

import { FileText } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { runApproval, type Approval } from '@/lib/approvals';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Badge, Button, ErrorBox, Fact, Loading, Modal, Notice } from './ui';

/** Render the exact payload the user is approving, readably. Values are text, never HTML. */
export function PayloadView({ payload }: { payload: unknown }) {
  if (payload === null || payload === undefined) return <span className="text-muted">—</span>;
  if (typeof payload !== 'object') return <span className="whitespace-pre-wrap break-words">{String(payload)}</span>;
  return (
    <dl className="space-y-2 text-sm">
      {Object.entries(payload as Record<string, unknown>).map(([k, v]) => (
        <div key={k} className="rounded-lg border border-line bg-bg/40 p-2">
          <dt className="mb-1 text-[11px] uppercase tracking-wide text-muted">{k.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
          <dd className="whitespace-pre-wrap break-words font-mono text-xs">{typeof v === 'string' ? v : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.join('\n') || 'none' : JSON.stringify(v, null, 2)}</dd>
        </div>
      ))}
    </dl>
  );
}

export const preparedBy = (who: string) => (who === 'user' ? 'Prepared by you' : who === 'automation' ? 'Prepared by automation' : 'Prepared by an AI assistant');

/** Documents to a contact whose opening looks suspicious: the reasons, and a second yes. */
export function DocumentsQuestion({ caution, yes, onYes }: { caution: NonNullable<Approval['caution']>; yes: boolean; onYes: (v: boolean) => void }) {
  return (
    <Notice tone="red">
      <p className="font-semibold">Your documents would go to a contact whose opening is marked “{caution.label}”: {caution.title}.</p>
      {caution.reasons.length > 0 && <ul className="mt-1 list-disc pl-5">{caution.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      <label className="mt-2 flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4.5" checked={yes} onChange={(e) => onYes(e.target.checked)} /> I read this. Send my documents to this address anyway.</label>
    </Notice>
  );
}

/** What one request does, in plain words, with the exact text. The raw request stays one click away. */
export function ApprovalFacts({ approval }: { approval: Approval }) {
  const d = approval.detail;
  return (
    <div className="space-y-4">
      <dl className="grid gap-x-5 gap-y-3.5 sm:grid-cols-3">
        <Fact label="Exact action">{d.exactAction}</Fact>
        <Fact label="Destination">{d.destination}</Fact>
        <Fact label="Account used">{d.account}</Fact>
        <Fact label="How it's done">{d.how}</Fact>
      </dl>
      {d.content && (
        <div>
          <div className="mb-1.5 text-xs font-semibold text-soft">Content</div>
          <div className="max-h-[46vh] overflow-y-auto rounded-xl border border-line-strong p-3.5 text-sm leading-relaxed">
            {d.content.subject && <div className="mb-2 border-b border-line-soft pb-2 font-semibold">{d.content.subject}</div>}
            <div className="whitespace-pre-wrap break-words">{d.content.body}</div>
          </div>
        </div>
      )}
      <dl className="grid gap-x-5 gap-y-3.5 sm:grid-cols-3">
        <Fact label="Data shared"><span className="first-letter:uppercase">{d.shared.join(', ')}</span></Fact>
        <Fact label="Attachments">{d.attachments.length ? <ul className="space-y-0.5">{d.attachments.map((x) => <li key={x} className="flex items-start gap-1.5"><FileText className="mt-0.5 size-3.5 shrink-0 text-muted" />{x}</li>)}</ul> : 'None'}{(d.files ?? []).map((f) => <a key={f.exportId} href={`/api/v1/resume-exports/${f.exportId}/file?look=1`} target="_blank" rel="noreferrer" className="mt-1 block break-all text-[13px] font-semibold text-brand-2 hover:underline">Open {f.name}{f.version ? `, version ${f.version}` : ''}</a>)}{!!d.files?.length && <span className="mt-1 block text-xs text-muted">Exactly these files are sent.</span>}</Fact>
        <Fact label="Expected result">{d.expected}</Fact>
      </dl>
      <details className="text-xs text-muted"><summary className="cursor-pointer">Show the request exactly as it is stored</summary><div className="mt-2"><PayloadView payload={approval.payload} /></div></details>
    </div>
  );
}

/** Every page that shows a request or what came of it, whether it was approved or rejected. */
const TOUCHED = [['approvals'], ['apply'], ['apply-session'], ['apply-sessions'], ['inbox'], ['scheduled'], ['app-board'], ['apps'], ['outreach'], ['freelance'], ['recruiter'], ['recruiters'], ['communications']];

/**
 * The confirmation screen for one external action. Approving returns a one-time token to the
 * caller, which then runs the action with exactly this payload.
 */
export function ApprovalDialog({ approval, onClose, onApproved }: { approval: { id?: string; _id?: string }; onClose: () => void; onApproved: (token: string, approval: Approval) => void }) {
  const id = String(approval.id ?? approval._id);
  const q = useApi<Approval>(['approvals', 'one', id], `/approvals/${id}`);
  const a = q.data ?? (approval as Approval);
  // Nobody approves what is not on the screen yet.
  const ready = !!(q.data || a.payload);
  const [documents, setDocuments] = useState(false);
  const decide = useAction((approve: boolean) => api<any>(`/approvals/${id}/decision`, { body: { approve, ...(approve && a.caution ? { documentsAnyway: documents } : {}) } }), {
    invalidate: TOUCHED,
    onSuccess: (r) => {
      if (r.status === 'approved') onApproved(r.approvalToken, a);
      else onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title="Approve this action?" wide>
      <div className="space-y-4">
        <Notice tone="amber">This sends or changes something outside CareerOS. Nothing happens unless you approve, and your approval works once, for exactly this content.</Notice>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {a.detail && <Badge tone={a.detail.tone}>{a.detail.kind}</Badge>}
          <span className="min-w-0 break-words font-semibold">{a.detail?.title ?? a.summary}</span>
          <span className="text-xs text-muted">{preparedBy(a.requestedBy)}{a.expiresAt ? ` · waits until ${fmtDateTime(a.expiresAt)}` : ''}</span>
        </div>
        {a.detail ? <ApprovalFacts approval={a} /> : ready ? <PayloadView payload={a.payload} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Loading />}
        {a.detail?.blocked && <Notice tone="amber">{a.detail.blocked} <Link href="/accounts" className="font-semibold underline">Open Accounts</Link></Notice>}
        {a.caution && <DocumentsQuestion caution={a.caution} yes={documents} onYes={setDocuments} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={() => decide.mutate(false)} disabled={decide.isPending}>Reject</Button>
          <Button variant="primary" onClick={() => decide.mutate(true)} loading={decide.isPending} disabled={!ready || !!a.detail?.blocked || (!!a.caution && !documents)}>{a.detail?.approveLabel ?? 'Approve'}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** Approve one request here and run it at once. `onDone` gets what the action returned. */
export function ApproveAndRun({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: (result: any) => void }) {
  const run = useAction((v: { token: string; approval: Approval }) => runApproval(v.approval, v.token), {
    success: (r) => r.message,
    invalidate: TOUCHED,
    onSuccess: (r) => onDone(r.result),
  });
  if (run.isPending) return <Modal open onClose={() => {}} title="Working…"><p className="text-sm text-soft">Running exactly what you approved.</p></Modal>;
  return <ApprovalDialog approval={{ id }} onClose={onClose} onApproved={(token, approval) => run.mutate({ token, approval }, { onError: onClose })} />;
}
