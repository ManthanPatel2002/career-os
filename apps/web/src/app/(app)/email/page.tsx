'use client';

import { Link2, Search, ShieldCheck, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ApprovalDialog } from '@/components/approval';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const EMPTY = { to: '', subject: '', body: '', recruiterId: '', applicationId: '' };

function Composer() {
  const params = useSearchParams();
  const status = useApi<any>(['email-status'], '/email/status');
  const outreachId = params.get('outreachId');
  const outreach = useApi<any[]>(['outreach-all'], outreachId ? '/outreach' : null);
  const versions = useApi<any[]>(['resume-versions'], '/resumes?kind=version');
  const docs = useApi<any[]>(['app-docs', 'cover'], '/application-documents?type=cover_letter');
  const people = useApi<any>(['recruiters', 'for-messages'], '/contacts?limit=100');
  const apps = useApi<any>(['apps', 'for-messages'], '/applications?limit=100');
  const [f, setF] = useState({ ...EMPTY, applicationId: params.get('applicationId') ?? '', recruiterId: params.get('recruiterId') ?? '' });
  const [attach, setAttach] = useState<string[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const [approving, setApproving] = useState(false);
  const o = outreach.data?.find((x) => x._id === outreachId);
  useEffect(() => {
    if (o) setF({ to: o.recipient ?? '', subject: o.subject ?? '', body: o.body ?? '', recruiterId: o.recruiterId ?? '', applicationId: o.applicationId ?? '' });
    // Filled once: reading the list again does not wipe what is changed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o?._id]);
  const pickPerson = (id: string) => {
    const p = people.data?.items?.find((x: any) => x._id === id);
    // Only fill an empty address, or one that came from the contact chosen before.
    const before = people.data?.items?.find((x: any) => x._id === f.recruiterId)?.email;
    setF({ ...f, recruiterId: id, to: p?.email && (!f.to || f.to === before) ? p.email : f.to });
  };
  const payload = { to: f.to, subject: f.subject, body: f.body, attachmentIds: attach, recruiterId: f.recruiterId || null, applicationId: f.applicationId || null, outreachId };
  const doPreview = useAction(() => api('/email/preview', { body: payload }), { onSuccess: (r: any) => setPreview(r) });
  const send = useAction((approvalToken: string) => api('/email/send', { body: { ...payload, approvalId: preview.approval.id, approvalToken } }), { success: 'Email sent via Gmail', invalidate: [['email-messages'], ['communications']], onSuccess: () => { setApproving(false); setPreview(null); setF(EMPTY); setAttach([]); } });
  const connect = useAction(() => api('/email/gmail/connect', { body: { read: false } }), { onSuccess: (r: any) => { location.href = r.url; } });
  const toggle = (id: string) => setAttach(attach.includes(id) ? attach.filter((x) => x !== id) : [...attach, id]);
  const st = status.data;
  const person = people.data?.items?.find((x: any) => x._id === f.recruiterId);
  const app = apps.data?.items?.find((x: any) => x._id === f.applicationId);
  const files = [...(versions.data ?? []).filter((v) => v.status === 'approved').map((v) => ({ id: `resume:${v._id}`, label: `Resume: ${v.name}` })), ...(docs.data ?? []).filter((d) => d.status === 'approved').map((d) => ({ id: `doc:${d._id}`, label: d.title }))];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {st && !st.oauthConfigured && <Notice tone="amber">{st.note} <Link href="/accounts?open=gmail" className="text-brand-2 underline">How to set up</Link></Notice>}
        {st?.oauthConfigured && !st.connected && <Notice>Gmail is configured but not connected. <button className="text-brand-2 underline" onClick={() => connect.mutate(undefined)}>Connect Gmail</button> (send-only permission).</Notice>}
        {!preview ? (
          <Card title="Write an email" actions={<Link href="/messages?type=recruiter_email" className="flex items-center gap-1 text-xs text-brand-2"><Sparkles className="size-3.5" /> Draft it for me</Link>}>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Contact" hint="Files the email under this person.">
                  <Select value={f.recruiterId} onChange={(e) => pickPerson(e.target.value)}>
                    <option value="">Not linked</option>
                    {people.data?.items?.map((p: any) => <option key={p._id} value={p._id} disabled={p.status === 'do_not_contact'}>{p.name}{p.company ? ` · ${p.company}` : ''}{p.status === 'do_not_contact' ? ' (do not contact)' : ''}</option>)}
                  </Select>
                </Field>
                <Field label="Application" hint="Adds it to that application's activity.">
                  <Select value={f.applicationId} onChange={(e) => setF({ ...f, applicationId: e.target.value })}>
                    <option value="">Not linked</option>
                    {apps.data?.items?.map((a: any) => <option key={a._id} value={a._id}>{a.title} at {a.company}</option>)}
                  </Select>
                </Field>
              </div>
              <Field label="To"><Input type="email" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
              <Field label="Subject"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
              <Field label="Message"><Textarea rows={12} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
              <Field label="Attach (rendered as PDF at send time)" group>
                <div className="flex flex-wrap gap-1.5">
                  {files.map((x) => <button key={x.id} type="button" aria-pressed={attach.includes(x.id)} onClick={() => toggle(x.id)} className={`rounded-md border px-2 py-1 text-xs ${attach.includes(x.id) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}>{x.label}</button>)}
                  {!files.length && <span className="text-xs text-muted">Only approved resumes and cover letters can be attached.</span>}
                </div>
              </Field>
              <Button variant="primary" disabled={!f.to || !f.subject || !f.body} onClick={() => doPreview.mutate(undefined)} loading={doPreview.isPending}>Preview</Button>
            </div>
          </Card>
        ) : (
          <Card title="Check it before you approve" actions={<Badge tone="amber">expires {fmtDateTime(preview.expiresAt)}</Badge>}>
            <div className="space-y-2 text-sm">
              <div><span className="text-muted">From:</span> {preview.preview.from ?? 'Gmail not connected'}</div>
              <div><span className="text-muted">To:</span> {preview.preview.to}</div>
              <div><span className="text-muted">Subject:</span> {preview.preview.subject}</div>
              <div><span className="text-muted">Attachments:</span> {preview.preview.attachmentNames.join(', ') || 'none'}</div>
              <div><span className="text-muted">Filed under:</span> {[person?.name ?? preview.linkedTo?.contact, app && `${app.title} at ${app.company}`].filter(Boolean).join(' · ') || 'nothing yet; you can link it later'}</div>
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
        <Drafts />
      </div>
    </div>
  );
}

/** Email drafts saved in the message generator that have not been sent. */
function Drafts() {
  const q = useApi<any[]>(['outreach', 'email-drafts'], '/outreach?channel=email');
  const xs = (q.data ?? []).filter((m) => ['draft', 'approved'].includes(m.status)).slice(0, 6);
  return (
    <Card title="Email drafts">
      {q.isLoading ? <Loading rows={2} /> : xs.length ? (
        <ul className="space-y-2 text-sm">
          {xs.map((m) => (
            <li key={m._id}>
              {/* A full load, so the composer starts from this draft even when the page is already open. */}
              <a href={`/email?outreachId=${m._id}`} className="hover:text-brand-2">{m.subject || 'No subject'}</a>
              <div className="text-xs text-muted">{m.recipientName ? `to ${m.recipientName} · ` : ''}{fmtDateTime(m.updatedAt ?? m.createdAt)}</div>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No saved email drafts.</p>}
    </Card>
  );
}

function LinkModal({ m, onClose }: { m: any; onClose: () => void }) {
  const people = useApi<any>(['recruiters', 'for-messages'], '/contacts?limit=100');
  const apps = useApi<any>(['apps', 'for-messages'], '/applications?limit=100');
  const [f, setF] = useState({ recruiterId: m.contact?.id ?? '', applicationId: m.application?.id ?? '' });
  const save = useAction(() => api(`/email/messages/${m._id}`, { method: 'PATCH', body: { recruiterId: f.recruiterId || null, applicationId: f.applicationId || null } }), { success: 'Links saved', invalidate: [['email-messages'], ['communications']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="File this email">
      <div className="space-y-3">
        <p className="text-sm text-muted">{m.subject} · to {m.to}</p>
        <Field label="Contact">
          <Select value={f.recruiterId} onChange={(e) => setF({ ...f, recruiterId: e.target.value })}>
            <option value="">Not linked</option>
            {people.data?.items?.map((p: any) => <option key={p._id} value={p._id}>{p.name}{p.company ? ` · ${p.company}` : ''}</option>)}
          </Select>
        </Field>
        <Field label="Application">
          <Select value={f.applicationId} onChange={(e) => setF({ ...f, applicationId: e.target.value })}>
            <option value="">Not linked</option>
            {apps.data?.items?.map((a: any) => <option key={a._id} value={a._id}>{a.title} at {a.company}</option>)}
          </Select>
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>Save links</Button>
        </div>
      </div>
    </Modal>
  );
}

function Sent() {
  const [show, setShow] = useState('all');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [linking, setLinking] = useState<any>(null);
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const qs = new URLSearchParams({ ...(show === 'sent' || show === 'failed' ? { status: show } : {}), ...(show === 'unlinked' ? { linked: 'false' } : {}), ...(q ? { q } : {}) }).toString();
  const list = useApi<any[]>(['email-messages', qs], `/email/messages${qs ? `?${qs}` : ''}`);
  return (
    <Card
      title="Emails from CareerOS"
      actions={
        <div className="flex flex-wrap gap-2">
          <div className="relative"><Search className="pointer-events-none absolute left-2 top-2 size-4 text-muted" /><Input className="h-8 w-48 pl-8" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search" aria-label="Search emails" /></div>
          <Select className="h-8 w-36 text-xs" value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show">
            <option value="all">All</option>
            <option value="sent">Sent</option>
            <option value="failed">Not sent</option>
            <option value="unlinked">Not filed</option>
          </Select>
        </div>
      }
    >
      {list.isLoading ? <Loading rows={3} /> : list.isError ? <ErrorBox error={list.error} /> : !list.data?.length ? (
        <Empty title={qs ? 'No email matches' : 'Nothing sent yet'} body={qs ? 'Try another search or filter.' : 'Emails you approve and send appear here with the contact and application they belong to. CareerOS cannot read your inbox, so replies are not shown.'} />
      ) : (
        <ul className="divide-y divide-line">
          {list.data.map((m) => (
            <li key={m._id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{m.subject}</span>
                <Badge tone={m.status === 'sent' ? 'green' : 'red'}>{m.status === 'sent' ? 'sent' : 'not sent'}</Badge>
                <span className="ml-auto text-xs text-muted">{fmtDateTime(m.sentAt ?? m.createdAt)}</span>
              </div>
              <div className="text-xs text-muted">to {m.to}{m.attachmentNames?.length ? ` · with ${m.attachmentNames.join(', ')}` : ''}</div>
              {m.error && <div className="text-xs text-accent">{m.error}</div>}
              <details className="mt-1 text-xs text-muted"><summary className="cursor-pointer">Read it</summary><div className="mt-1 whitespace-pre-line text-sm">{m.body}</div></details>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs">
                {m.contact && <Link href={`/contacts/${m.contact.id}`} className="text-brand-2">{m.contact.name}</Link>}
                {m.application && <Link href={`/applications/${m.application.id}`} className="text-brand-2">{m.application.title} at {m.application.company}</Link>}
                <button className="flex items-center gap-1 text-muted hover:text-text" onClick={() => setLinking(m)}><Link2 className="size-3" /> {m.contact || m.application ? 'Change links' : 'File under a contact or application'}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {linking && <LinkModal m={linking} onClose={() => setLinking(null)} />}
    </Card>
  );
}

export default function EmailCenter() {
  return (
    <>
      <PageHeader title="Email Center" subtitle="Every email is a draft until you approve it. An approval works once, for exactly that text, recipient and attachments." />
      <Suspense>
        <Composer />
      </Suspense>
      <div className="mt-4"><Sent /></div>
    </>
  );
}
