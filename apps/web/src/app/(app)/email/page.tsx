'use client';

import { Send, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ApprovalDialog } from '@/components/approval';
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

function Composer() {
  const params = useSearchParams();
  const status = useApi<any>(['email-status'], '/email/status');
  const messages = useApi<any[]>(['email-messages'], '/email/messages');
  const outreach = useApi<any[]>(['outreach-all'], params.get('outreachId') ? '/outreach' : null);
  const versions = useApi<any[]>(['resume-versions'], '/resumes?kind=version');
  const docs = useApi<any[]>(['app-docs', 'cover'], '/application-documents?type=cover_letter');
  const [f, setF] = useState({ to: '', subject: '', body: '' });
  const [attach, setAttach] = useState<string[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const [approving, setApproving] = useState(false);
  const refs = { applicationId: params.get('applicationId') || null, outreachId: params.get('outreachId') || null, recruiterId: null as string | null };
  const o = outreach.data?.find((x) => x._id === refs.outreachId);
  if (o) refs.recruiterId = o.recruiterId ?? null;
  useEffect(() => {
    if (o) setF({ to: o.recipient ?? '', subject: o.subject ?? '', body: o.body ?? '' });
  }, [o]);
  const payload = { ...f, attachmentIds: attach, ...refs };
  const doPreview = useAction(() => api('/email/preview', { body: payload }), { onSuccess: (r: any) => setPreview(r) });
  const send = useAction((approvalToken: string) => api('/email/send', { body: { ...payload, approvalId: preview.approval.id, approvalToken } }), { success: 'Email sent via Gmail', invalidate: [['email-messages']], onSuccess: () => { setApproving(false); setPreview(null); setF({ to: '', subject: '', body: '' }); setAttach([]); } });
  const connect = useAction(() => api('/email/gmail/connect', { method: 'POST' }), { onSuccess: (r: any) => { location.href = r.url; } });
  const toggle = (id: string) => setAttach(attach.includes(id) ? attach.filter((x) => x !== id) : [...attach, id]);
  const st = status.data;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {st && !st.oauthConfigured && <Notice tone="amber">{st.note} <Link href="/integrations" className="text-brand-2 underline">How to set up</Link></Notice>}
        {st?.oauthConfigured && !st.connected && <Notice>Gmail is configured but not connected. <button className="text-brand-2 underline" onClick={() => connect.mutate(undefined)}>Connect Gmail</button> (send-only permission).</Notice>}
        {!preview ? (
          <Card title="Compose (step 1 of 2: draft)">
            <div className="space-y-3">
              <Field label="To"><Input type="email" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
              <Field label="Subject"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
              <Field label="Message"><Textarea rows={12} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
              <Field label="Attach (rendered as PDF at send time)" group>
                <div className="flex flex-wrap gap-1.5">
                  {versions.data?.filter((v) => v.status === 'approved').map((v) => <button key={v._id} type="button" aria-pressed={attach.includes(`resume:${v._id}`)} onClick={() => toggle(`resume:${v._id}`)} className={`rounded-md border px-2 py-1 text-xs ${attach.includes(`resume:${v._id}`) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}>Resume: {v.name}</button>)}
                  {docs.data?.filter((d) => d.status === 'approved').map((d) => <button key={d._id} type="button" aria-pressed={attach.includes(`doc:${d._id}`)} onClick={() => toggle(`doc:${d._id}`)} className={`rounded-md border px-2 py-1 text-xs ${attach.includes(`doc:${d._id}`) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}>{d.title}</button>)}
                  {!versions.data?.some((v) => v.status === 'approved') && !docs.data?.some((d) => d.status === 'approved') && <span className="text-xs text-muted">Only approved resumes and cover letters can be attached.</span>}
                </div>
              </Field>
              <Button variant="primary" disabled={!f.to || !f.subject || !f.body} onClick={() => doPreview.mutate(undefined)} loading={doPreview.isPending}>Preview</Button>
            </div>
          </Card>
        ) : (
          <Card title="Review (step 2 of 2: approve & send)" actions={<Badge tone="amber">expires {fmtDateTime(preview.expiresAt)}</Badge>}>
            <div className="space-y-2 text-sm">
              <div><span className="text-muted">From:</span> {preview.preview.from ?? 'Gmail not connected'}</div>
              <div><span className="text-muted">To:</span> {preview.preview.to}</div>
              <div><span className="text-muted">Subject:</span> {preview.preview.subject}</div>
              {preview.preview.attachments.length > 0 && <div><span className="text-muted">Attachments:</span> {preview.preview.attachments.length}</div>}
              <pre className="whitespace-pre-wrap rounded-lg border border-line bg-panel-2 p-3 font-sans">{preview.preview.body}</pre>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setPreview(null)}>Back to edit</Button>
                <Button variant="primary" disabled={!preview.canSend} onClick={() => setApproving(true)} loading={send.isPending}><ShieldCheck className="size-4" /> Review approval &amp; send</Button>
              </div>
              {approving && <ApprovalDialog approval={preview.approval} onClose={() => { setApproving(false); setPreview(null); }} onApproved={(token) => { setApproving(false); send.mutate(token); }} />}
              {!preview.canSend && <p className="text-xs text-muted">Sending is blocked until Gmail is connected. You can copy the text into your mail client instead.</p>}
            </div>
          </Card>
        )}
      </div>
      <div className="space-y-4">
        <Card title="Gmail">
          {st ? (
            <div className="space-y-2 text-sm">
              <div>Status: <Badge tone={st.connected ? 'green' : 'amber'}>{st.connected ? 'connected' : st.oauthConfigured ? 'not connected' : 'not configured'}</Badge></div>
              {st.account?.email && <div className="text-muted">{st.account.email}</div>}
              <div className="text-xs text-muted">Scopes: {st.scopes.join(', ')}</div>
              {st.connected && <Button size="sm" onClick={() => api('/email/gmail/disconnect', { method: 'POST' }).then(() => status.refetch())}>Disconnect</Button>}
            </div>
          ) : null}
        </Card>
        <Card title="Sent & failed">
          {messages.data?.length ? (
            <ul className="space-y-2 text-sm">{messages.data.map((m) => <li key={m._id}><div className="flex justify-between gap-2"><span className="truncate">{m.subject}</span><Badge tone={m.status === 'sent' ? 'green' : 'red'}>{m.status}</Badge></div><div className="text-xs text-muted">{m.to} · {fmtDateTime(m.sentAt ?? m.createdAt)}</div>{m.error && <div className="text-xs text-accent">{m.error}</div>}</li>)}</ul>
          ) : <p className="text-sm text-muted"><Send className="mr-1 inline size-3.5" />Nothing sent yet.</p>}
        </Card>
      </div>
    </div>
  );
}

export default function EmailCenter() {
  return (
    <>
      <PageHeader title="Email Center" subtitle="Draft-first: every email is previewed and needs your explicit approval. The approval is single-use and tied to the exact text." />
      <Suspense>
        <Composer />
      </Suspense>
    </>
  );
}
