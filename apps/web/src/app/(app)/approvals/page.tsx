'use client';

import { Copy } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { ApprovalFacts, DocumentsQuestion, preparedBy } from '@/components/approval';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Pager, Split, Tabs, Textarea, cn, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { RUNNABLE, runApproval, type Approval } from '@/lib/approvals';
import { fmtDateTime, fromTimeInput, shortWhen, timeInput } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Waiting', tone: 'amber' },
  approved: { label: 'Approved', tone: 'brand' },
  executed: { label: 'Done', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  rejected: { label: 'Rejected', tone: 'default' },
  expired: { label: 'Expired', tone: 'default' },
  replaced: { label: 'Changed', tone: 'default' },
  cancelled: { label: 'Cancelled', tone: 'default' },
};
type Page = { items: Approval[]; total: number };

function ListItem({ a, on, history, onOpen }: { a: Approval; on: boolean; history: boolean; onOpen: () => void }) {
  return (
    <button type="button" aria-current={on || undefined} onClick={onOpen} className={cn('block w-full rounded-card border bg-panel px-4 py-3.5 text-left', on ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-strong')}>
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap gap-1.5"><Badge tone={a.detail.tone}>{a.detail.kind}</Badge>{history && <Badge tone={STATUS[a.status]?.tone}>{STATUS[a.status]?.label ?? a.status}</Badge>}</span>
        <span className="shrink-0 text-xs text-muted">{shortWhen(a.createdAt)}</span>
      </span>
      <span className="mt-1.5 line-clamp-2 break-words text-sm font-semibold">{a.detail.title}</span>
      <span className="mt-1 block truncate text-xs text-muted">{a.detail.destination ? `To ${a.detail.destination} · ` : ''}{preparedBy(a.requestedBy)}</span>
    </button>
  );
}

function EditEmail({ a, onDone, onCancel }: { a: Approval; onDone: (id: string) => void; onCancel: () => void }) {
  const [f, setF] = useState({ to: a.payload.to as string, subject: a.payload.subject as string, body: a.payload.body as string, at: a.payload.sendAt ? timeInput(a.payload.sendAt) : '' });
  const save = useAction(() => api<any>(`/email/pending/${a.id}`, { body: { to: f.to, subject: f.subject, body: f.body, ...(f.at ? { sendAt: fromTimeInput(f.at) } : {}) } }), { success: 'Changed. Check it once more, then approve.', wait: true, invalidate: [['approvals']], onSuccess: (r) => onDone(r.approval.id) });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
      <Field label="To"><Input type="email" required value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
      <Field label="Subject"><Input required maxLength={300} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
      <Field label="Text"><Textarea required rows={12} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
      {a.payload.sendAt && <Field label="Send at"><Input type="datetime-local" className="w-60" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></Field>}
      <div className="flex flex-wrap justify-end gap-2"><Button type="button" onClick={onCancel}>Cancel</Button><Button type="submit" variant="primary" loading={save.isPending}>Save changes</Button></div>
    </form>
  );
}

function Detail({ a, onMoved, onCode }: { a: Approval; onMoved: (id: string | null) => void; onCode: (code: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [documents, setDocuments] = useState(false);
  const hold = !!a.caution && !documents;
  const refresh = [['approvals'], ['inbox'], ['app-board'], ['apps'], ['scheduled'], ['apply']];
  const decide = useAction(async (how: 'run' | 'code' | 'reject') => {
    const r = await api<any>(`/approvals/${a.id}/decision`, { body: { approve: how !== 'reject', ...(how !== 'reject' && a.caution ? { documentsAnyway: documents } : {}) } });
    if (how === 'reject') return { message: 'Rejected. Nothing was sent.' };
    if (how === 'code') return { code: r.approvalToken as string };
    return runApproval(a, r.approvalToken);
  }, { invalidate: refresh, wait: true, onSuccess: (r: any) => { if (r.code) onCode(r.code); else { toast.success(r.message); onMoved(null); } } });
  const again = useAction(() => api<any>(`/email/pending/${a.id}`, { body: {} }), { success: 'Prepared again. It waits for your approval.', invalidate: refresh, wait: true, onSuccess: (r) => onMoved(r.approval.id) });
  const pending = a.status === 'pending';
  const email = a.action.startsWith('email.');
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <h2 className="min-w-0 break-words text-xl font-bold leading-snug">{a.detail.title}</h2>
        <Badge tone={a.detail.tone}>{a.detail.kind}</Badge>
      </div>
      {editing ? <EditEmail a={a} onCancel={() => setEditing(false)} onDone={onMoved} /> : (
        <>
          <ApprovalFacts approval={a} />
          {pending ? (
            <>
              {a.detail.blocked && <div className="mt-4"><Notice tone="amber">{a.detail.blocked} <Link href="/accounts" className="font-semibold underline">Open Accounts</Link></Notice></div>}
              {a.caution && <div className="mt-4"><DocumentsQuestion caution={a.caution} yes={documents} onYes={setDocuments} /></div>}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-line-soft pt-4">
                <div className="flex gap-2.5">
                  <Button onClick={() => decide.mutate('reject')} disabled={decide.isPending}>Reject</Button>
                  {a.detail.editable && <Button onClick={() => setEditing(true)} disabled={decide.isPending}>Edit</Button>}
                </div>
                {RUNNABLE.includes(a.action) && <Button variant="primary" loading={decide.isPending} disabled={!!a.detail.blocked || hold} onClick={() => decide.mutate('run')}>{a.detail.approveLabel}</Button>}
              </div>
              <p className="mt-3 text-xs text-muted">After it runs, CareerOS checks the result and records it. An application is only marked as submitted once that is confirmed. This request waits until {fmtDateTime(a.expiresAt)}.</p>
              <button type="button" disabled={decide.isPending || hold} onClick={() => decide.mutate('code')} className="mt-2 text-xs font-semibold text-brand-2 hover:underline">My AI app asked for this: approve and give me a one-time code</button>
            </>
          ) : (
            <div className="mt-5 space-y-3 border-t border-line-soft pt-4 text-sm">
              <div className="flex flex-wrap items-center gap-2"><Badge tone={STATUS[a.status]?.tone}>{STATUS[a.status]?.label ?? a.status}</Badge><span className="text-muted">{a.decidedAt ? `Decided ${fmtDateTime(a.decidedAt)}` : `Asked ${fmtDateTime(a.createdAt)}`}</span></div>
              {a.result?.error && <p className="break-words text-soft">{a.result.error}</p>}
              {a.result?.scheduledFor && a.status === 'executed' && <p className="text-soft">Planned for {fmtDateTime(a.result.scheduledFor)}. <Link className="font-semibold text-brand-2 hover:underline" href="/inbox?view=sent">See planned emails</Link></p>}
              {a.result?.url && <a className="font-semibold text-brand-2 hover:underline" href={a.result.url} target="_blank" rel="noopener noreferrer">Open the result</a>}
              {email && a.status === 'approved' && <p className="text-soft">You approved it, but it has not gone out.</p>}
              {email && ['approved', 'expired', 'failed', 'cancelled', 'rejected'].includes(a.status) && <Button size="sm" loading={again.isPending} onClick={() => again.mutate(undefined)}>Prepare again</Button>}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function Approvals() {
  const router = useRouter();
  const params = useSearchParams();
  const view = params.get('view') === 'history' ? 'history' : 'waiting';
  const chosen = params.get('open');
  const [page, setPage] = useState(1);
  const [code, setCode] = useState<string | null>(null);
  const waiting = useApi<Page>(['approvals', 'waiting'], '/approvals?view=waiting&limit=100', { refetchInterval: 60_000 });
  const history = useApi<Page>(['approvals', 'history', page], view === 'history' ? `/approvals?view=history&limit=20&page=${page}` : null, { keep: true });
  const list = view === 'waiting' ? waiting : history;
  const items = list.data?.items ?? [];
  const cur = items.find((a) => a.id === chosen) ?? items[0];
  const go = (v: string, open?: string | null) => router.replace(`/approvals?view=${v}${open ? `&open=${open}` : ''}`, { scroll: false });
  return (
    <>
      <PageHeader
        title="Approvals"
        subtitle="Every action that sends, submits, publishes or shares waits here. The AI can prepare these actions but can't approve them."
        actions={<Tabs label="Requests" value={view} onChange={(v) => { setPage(1); go(v); }} items={[{ value: 'waiting', label: 'Waiting', count: waiting.data?.total ?? 0 }, { value: 'history', label: 'History' }]} />}
      />
      {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !cur ? (
        view === 'waiting' ? <Empty title="Nothing is waiting for you" body="Emails, tool calls and publishing steps that you or an AI assistant prepare appear here before anything leaves CareerOS." /> : <Empty title="No requests yet" body="What you approved or rejected stays here." />
      ) : (
        <Split
          open={!!chosen} onBack={() => go(view)} back="All requests"
          list={<><div className="space-y-2.5">{items.map((a) => <ListItem key={a.id} a={a} history={view === 'history'} on={a.id === cur.id} onOpen={() => go(view, a.id)} />)}</div>{view === 'history' && list.data && <Pager page={page} total={list.data.total} limit={20} onPage={(p) => { setPage(p); go(view); }} />}</>}
          detail={<Detail key={cur.id} a={cur} onCode={setCode} onMoved={(id) => go('waiting', id)} />}
        />
      )}
      <Modal open={!!code} onClose={() => { setCode(null); go('waiting'); }} title="Approved">
        <div className="space-y-3">
          <Notice>Give this one-time code to the AI app that asked. It works once, for exactly what you reviewed, within 15 minutes. CareerOS will not show it again.</Notice>
          <div className="flex items-center gap-2">
            <code data-testid="approval-code" className="min-w-0 flex-1 break-all rounded-lg border border-line bg-bg/40 p-2 font-mono text-xs">{code}</code>
            <Button size="sm" aria-label="Copy code" onClick={() => { navigator.clipboard?.writeText(code ?? '').then(() => toast.success('Copied'), () => toast.error('Copy failed: select and copy it by hand')); }}><Copy className="size-3.5" /></Button>
          </div>
          <div className="flex justify-end"><Button variant="primary" onClick={() => { setCode(null); go('waiting'); }}>Done</Button></div>
        </div>
      </Modal>
    </>
  );
}

export default function ApprovalsPage() {
  return <Suspense fallback={<Loading />}><Approvals /></Suspense>;
}
