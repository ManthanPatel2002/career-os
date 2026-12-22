'use client';

import { Copy, Mail, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { CommHistory } from '@/components/comm-history';
import { ContactForm } from '@/components/contact-form';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Select, Textarea, LinkButton } from '@/components/ui';
import { api } from '@/lib/api';
import { CONTACT_CATEGORY_LABELS, INTERACTION_CHANNELS, RECRUITER_STATUSES, dayInput, fmtDate, fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LIMITS: Record<string, number> = { linkedin_connection: 300, linkedin_message: 1900, email: 20000, other: 5000 };

function OutreachDraft({ m, recruiterId }: { m: any; recruiterId: string }) {
  const [body, setBody] = useState(m.body);
  const [subject, setSubject] = useState(m.subject ?? '');
  const inv = [['recruiter', recruiterId], ['communications']];
  const update = useAction((b: any) => api(`/outreach/${m._id}`, { method: 'PATCH', body: b }), { invalidate: inv, success: 'Updated' });
  const markSent = useAction(() => api(`/outreach/${m._id}/mark-sent`, { method: 'POST' }), { invalidate: inv, success: 'Recorded as sent by you' });
  const dirty = body !== m.body || subject !== (m.subject ?? '');
  const over = body.length > LIMITS[m.channel];
  const copy = async () => {
    await navigator.clipboard.writeText(subject ? `${subject}\n\n${body}` : body);
    toast.success('Copied — paste it into LinkedIn yourself');
  };
  return (
    <div className="rounded-lg border border-line bg-panel-2 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <Badge tone="brand">{m.channel.replace(/_/g, ' ')}</Badge>
        <Badge>{(m.messageType ?? m.purpose)?.replace(/_/g, ' ')}</Badge>
        <Badge tone={m.status === 'sent' ? 'green' : m.status === 'approved' ? 'brand' : 'amber'}>{m.status}</Badge>
        <span className="text-muted">{m.generatedBy} · {fmtDateTime(m.createdAt)}</span>
        <span className={`ml-auto ${over ? 'text-accent' : 'text-muted'}`}>{body.length}/{LIMITS[m.channel]}</span>
      </div>
      {m.channel === 'email' && <Input value={subject} disabled={m.status === 'sent'} onChange={(e) => setSubject(e.target.value)} className="mb-2" placeholder="Subject" />}
      <Textarea rows={6} value={body} disabled={m.status === 'sent'} onChange={(e) => setBody(e.target.value)} />
      {m.status !== 'sent' && m.status !== 'discarded' && (
        <div className="mt-2 flex flex-wrap gap-2">
          {dirty && <Button size="sm" onClick={() => update.mutate({ body, subject: subject || null })}>Save edit</Button>}
          {m.status === 'draft' && !dirty && <Button size="sm" variant="primary" disabled={over} onClick={() => update.mutate({ status: 'approved' })}>Approve</Button>}
          {m.status === 'approved' && m.channel === 'email' && <LinkButton href={`/email?outreachId=${m._id}`} size="sm" variant="primary"><Mail className="size-3.5" /> Review &amp; send via Gmail</LinkButton>}
          {m.status === 'approved' && <Button size="sm" onClick={copy}><Copy className="size-3.5" /> Copy</Button>}
          {m.status === 'approved' && <Button size="sm" onClick={() => markSent.mutate(undefined)}>I sent it</Button>}
          <Button size="sm" variant="ghost" onClick={() => update.mutate({ status: 'discarded' })}>Discard</Button>
        </div>
      )}
    </div>
  );
}

export function ContactDetail() {
  const { id } = useParams<{ id: string }>();
  const r = useApi<any>(['recruiter', id], `/contacts/${id}`);
  const meta = useApi<any>(['messages', 'types'], '/messages/types');
  const [edit, setEdit] = useState(false);
  const [comm, setComm] = useState({ channel: 'linkedin_message', direction: 'inbound', summary: '', nextFollowUpAt: '' });
  const inv = [['recruiter', id], ['recruiters'], ['communications']];
  const addComm = useAction(() => api(`/contacts/${id}/communications`, { body: { ...comm, nextFollowUpAt: comm.nextFollowUpAt ? new Date(`${comm.nextFollowUpAt}T09:00:00`).toISOString() : undefined } }), { invalidate: inv, success: 'Logged', onSuccess: () => setComm({ ...comm, summary: '', nextFollowUpAt: '' }) });
  const setField = useAction((b: any) => api(`/contacts/${id}`, { method: 'PATCH', body: b }), { invalidate: inv, success: 'Updated' });
  if (r.isLoading) return <Loading rows={5} />;
  if (r.isError) return <ErrorBox error={r.error} />;
  const x = r.data;
  // The types that usually fit this kind of contact; a follow-up needs something on record first.
  const keys: string[] = meta.data?.forContact?.[x.category] ?? meta.data?.forContact?.professional ?? [];
  const suggested = keys.filter((k) => !['follow_up', 'thank_you'].includes(k) || x.communications?.length).map((k) => meta.data.types.find((t: any) => t.key === k)).filter(Boolean);
  return (
    <>
      <PageHeader
        title={x.name}
        subtitle={[CONTACT_CATEGORY_LABELS[x.category as 'recruiter'], x.role, x.company].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            <Select value={x.status} onChange={(e) => setField.mutate({ status: e.target.value })} className="w-44" aria-label="Status">
              {RECRUITER_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
            </Select>
            <Button onClick={() => setEdit(true)}><Pencil className="size-4" /> Edit</Button>
          </>
        }
      />
      {x.status === 'do_not_contact' && <div className="mb-4"><Notice tone="red">Marked Do Not Contact: outreach is blocked.</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Write to them">
            {x.status === 'do_not_contact' ? <p className="text-sm text-muted">Outreach is blocked while this contact is marked Do Not Contact.</p> : (
              <>
                <p className="mb-3 text-sm text-muted">Opens the message generator with {x.name} filled in. You review and send every message yourself.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {suggested.map((t: any) => (
                    <Link key={t.key} href={`/messages?type=${t.key}&recruiterId=${id}`} className="rounded-lg border border-line p-3 hover:border-brand/50">
                      <div className="text-sm font-medium">{t.label}</div>
                      <div className="mt-0.5 text-xs text-muted">{t.description}</div>
                    </Link>
                  ))}
                </div>
                <Link href={`/messages?recruiterId=${id}`} className="mt-3 inline-block text-xs text-brand-2">All message types →</Link>
              </>
            )}
          </Card>
          <Card title="Messages">
            {x.outreach?.filter((m: any) => m.status !== 'discarded').length ? <div className="space-y-3">{x.outreach.filter((m: any) => m.status !== 'discarded').map((m: any) => <OutreachDraft key={m._id} m={m} recruiterId={id} />)}</div> : <p className="text-sm text-muted">No drafts yet.</p>}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Contact">
            <dl className="space-y-1 text-sm">
              {x.email && <div><dt className="inline text-muted">Email: </dt><dd className="inline">{x.email}</dd></div>}
              {x.phone && <div><dt className="inline text-muted">Phone: </dt><dd className="inline">{x.phone}</dd></div>}
              {x.linkedinUrl && <a href={x.linkedinUrl} target="_blank" rel="noopener noreferrer" className="block text-brand-2">LinkedIn profile ↗</a>}
              <div><dt className="inline text-muted">Last contact: </dt><dd className="inline">{fmtDate(x.lastContactedAt)}</dd></div>
              <div className="flex items-center gap-2"><dt className="text-muted">Next follow-up:</dt><dd><Input type="date" className="h-8" value={dayInput(x.nextFollowUpAt)} onChange={(e) => setField.mutate({ nextFollowUpAt: e.target.value ? new Date(`${e.target.value}T09:00:00+05:30`).toISOString() : null })} /></dd></div>
            </dl>
            {x.goal && <p className="mt-2 text-sm"><span className="text-muted">Goal: </span>{x.goal}</p>}
            {x.tags?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{x.tags.map((t: string) => <Badge key={t}>{t}</Badge>)}</div>}
            {x.publicInfo && <p className="mt-2 text-xs text-muted">{x.publicInfo}</p>}
          </Card>
          <Card title="Conversation log">
            <div className="mb-3 space-y-2">
              <div className="flex gap-2">
                <Select value={comm.direction} onChange={(e) => setComm({ ...comm, direction: e.target.value })} className="h-8 text-xs"><option value="inbound">They reached out</option><option value="outbound">I reached out</option></Select>
                <Select value={comm.channel} onChange={(e) => setComm({ ...comm, channel: e.target.value })} className="h-8 text-xs">{INTERACTION_CHANNELS.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}</Select>
              </div>
              <Textarea rows={2} value={comm.summary} onChange={(e) => setComm({ ...comm, summary: e.target.value })} placeholder="Summary of the message or call" />
              <Field label="Next follow-up" hint="optional"><Input type="date" className="h-8" value={comm.nextFollowUpAt} onChange={(e) => setComm({ ...comm, nextFollowUpAt: e.target.value })} /></Field>
              <Button size="sm" onClick={() => addComm.mutate(undefined)} disabled={!comm.summary}>Log</Button>
            </div>
            <CommHistory of={`contactId=${id}`} hide="contact" />
          </Card>
          <Card title="Linked">
            {x.applications?.map((a: any) => <Link key={a._id} href={`/applications/${a._id}`} className="block text-sm hover:text-brand-2">{a.title} @ {a.company}</Link>)}
            {x.jobs?.map((j: any) => <Link key={j._id} href={`/job/${j._id}`} className="block text-sm hover:text-brand-2">{j.title}</Link>)}
            {!x.applications?.length && !x.jobs?.length && <p className="text-sm text-muted">Nothing linked.</p>}
          </Card>
        </div>
      </div>
      <Modal open={edit} onClose={() => setEdit(false)} title="Edit contact" wide>
        <ContactForm id={id} initial={x} onDone={() => setEdit(false)} />
      </Modal>
    </>
  );
}
