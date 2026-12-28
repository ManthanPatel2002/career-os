'use client';

import { Copy, Mail } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { SentList } from '@/components/resume/connections';
import { ContactPanel } from '@/components/contact-panel';
import { Badge, Button, Card, ErrorBox, Input, Loading, PageHeader, Textarea, LinkButton } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { CONTACT_CATEGORY_LABELS, fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LIMITS: Record<string, number> = { linkedin_connection: 300, linkedin_message: 1900, email: 20000, whatsapp: 1500, other: 5000 };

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
    toast.success('Copied. Paste and send it yourself.');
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
      {m.channel === 'email' && <Input value={subject} disabled={m.status === 'sent'} onChange={(e) => setSubject(e.target.value)} className="mb-2" placeholder="Subject" aria-label="Subject" />}
      <Textarea rows={6} aria-label="Text of the message" value={body} disabled={m.status === 'sent'} onChange={(e) => setBody(e.target.value)} />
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
  const router = useRouter();
  const r = useApi<any>(['recruiter', id], `/contacts/${id}`);
  const meta = useApi<any>(['messages', 'types'], '/messages/types');
  // An old link to a record that was joined with another one leads to the one that stayed.
  const into = r.error instanceof ApiError && r.error.body?.code === 'CONTACT_MERGED' ? String(r.error.body.into) : null;
  useEffect(() => { if (into) router.replace(`/contacts/${into}`); }, [into, router]);
  if (r.isLoading || into) return <Loading rows={5} />;
  if (r.isError) return <ErrorBox error={r.error} retry={() => r.refetch()} back={{ href: '/contacts', label: 'All contacts' }} />;
  const x = r.data;
  // The types that usually fit this kind of contact; a follow-up needs something on record first.
  const keys: string[] = meta.data?.forContact?.[x.category] ?? meta.data?.forContact?.professional ?? [];
  const suggested = keys.filter((k) => !['follow_up', 'thank_you'].includes(k) || x.communications?.length).map((k) => meta.data.types.find((t: any) => t.key === k)).filter(Boolean);
  const drafts = (x.outreach ?? []).filter((m: any) => m.status !== 'discarded');
  const links: Array<[string, string, string]> = [
    ...(x.applications ?? []).map((a: any) => [`/applications/${a._id}`, `${a.title} @ ${a.company}`, 'Application']),
    ...(x.leads ?? []).map((l: any) => [`/freelance?lead=${l._id}`, l.title, 'Freelance lead']),
    ...(x.projects ?? []).map((p: any) => [`/freelance?project=${p._id}`, p.title, 'Client project']),
    ...(x.jobs ?? []).map((j: any) => [`/job/${j._id}`, j.title, 'Job']),
  ];
  return (
    <>
      <PageHeader back={{ href: '/contacts', label: 'Contacts' }} title={x.name} subtitle={[CONTACT_CATEGORY_LABELS[x.category as 'recruiter'], x.role, x.company].filter(Boolean).join(' · ') || undefined} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4 max-lg:order-2">
          <Card title="Write to them">
            {x.status === 'do_not_contact' ? <p className="text-sm text-muted">Outreach is blocked while this contact is marked Do Not Contact.</p> : (
              <>
                <p className="mb-3 text-sm text-soft">Opens the message generator with {x.name} filled in. You review and send every message yourself.</p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {suggested.map((t: any) => (
                    <Link key={t.key} href={`/messages?type=${t.key}&recruiterId=${id}`} className="rounded-lg border border-line p-3 transition hover:border-brand/50">
                      <div className="text-sm font-semibold">{t.label}</div>
                      <div className="mt-0.5 text-xs text-muted">{t.description}</div>
                    </Link>
                  ))}
                </div>
                <Link href={`/messages?recruiterId=${id}`} className="mt-3 inline-block text-[13px] font-semibold text-brand-2 hover:underline">All message types →</Link>
              </>
            )}
          </Card>
          <Card title="Messages">
            {drafts.length ? <div className="space-y-3">{drafts.map((m: any) => <OutreachDraft key={m._id} m={m} recruiterId={id} />)}</div> : <p className="text-sm text-muted">No drafts yet.</p>}
          </Card>
          <Card title="Resumes they got"><SentList contactId={id} /></Card>
          <Card title="Linked">
            {links.length ? <ul className="divide-y divide-line-soft">{links.map(([href, label, kind]) => <li key={href} className="flex items-center justify-between gap-3 py-2 text-sm"><Link href={href} className="min-w-0 break-words font-medium hover:text-brand-2">{label}</Link><Badge>{kind}</Badge></li>)}</ul> : <p className="text-sm text-muted">Nothing linked.</p>}
          </Card>
        </div>
        <ContactPanel id={id} full onMerged={(kept) => router.replace(`/contacts/${kept}`)} />
      </div>
    </>
  );
}
