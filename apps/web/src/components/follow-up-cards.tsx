'use client';

import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { daysAgo } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { ApprovalDialog } from './approval';
import { Badge, Button, Field, Input, Notice, Select, Textarea } from './ui';

export interface FollowUp { kind: 'application' | 'contact'; id: string; title: string; company: string | null; dueAt: string; since: string | null; channel?: string }
interface Draft { id: string | null; channel: string; subject: string; body: string; stored: string; by: string; to: string | null; openUrl: string | null }

const INV = [['outreach'], ['communications'], ['applications'], ['contacts'], ['approvals']];
const same = (d: Draft) => d.stored === `${d.subject}\n${d.body}`;

/** One person who is due a message: write it, change it, then send it yourself or approve the email. */
function DraftCard({ f, draft, error, set, busy, onWrite }: { f: FollowUp; draft: Draft | undefined; error: string | undefined; set: (d: Draft) => void; busy: boolean; onWrite: (channel: string) => void }) {
  const link = f.kind === 'application' ? { applicationId: f.id } : { recruiterId: f.id };
  const gmail = useApi<any>(['messages', 'types'], draft ? '/messages/types' : null);
  const [asked, setAsked] = useState(false);
  const [done, setDone] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const mail = draft?.channel === 'email';
  const viaGmail = mail && !!gmail.data?.gmailConnected && !!draft?.to;

  const store = async (d: Draft) => {
    if (d.id && same(d)) return d.id;
    const m = d.id
      ? await api<any>(`/outreach/${d.id}`, { method: 'PATCH', body: { body: d.body, ...(d.channel === 'email' ? { subject: d.subject || null } : {}) } })
      : await api<any>('/messages/drafts', { body: { type: 'follow_up', ...link, channel: d.channel, subject: d.channel === 'email' ? d.subject : null, body: d.body, generatedBy: d.by } });
    set({ ...d, id: m._id, stored: `${d.subject}\n${d.body}` });
    return m._id as string;
  };
  const save = useAction((d: Draft) => store(d), { invalidate: INV, success: 'Draft saved' });
  const next = useAction(async (d: Draft) => {
    const id = await store(d);
    if (viaGmail) return setPreview({ id, ...(await api<any>(`/messages/drafts/${id}/send-email`, { body: { attachResume: false } })) });
    await navigator.clipboard.writeText(mail ? `Subject: ${d.subject}\n\n${d.body}` : d.body);
    toast.success('Copied');
    if (!mail && d.openUrl) window.open(d.openUrl, '_blank', 'noopener,noreferrer');
    setAsked(true);
  }, { invalidate: INV });
  const send = useAction((token: string) => { const p = preview.preview; return api('/email/send', { body: { to: p.to, subject: p.subject, body: p.body, attachmentIds: p.attachments, approvalId: preview.approval.id, approvalToken: token } }); }, { invalidate: INV, onSuccess: () => { setPreview(null); setDone('Sent through Gmail'); } });
  const mark = useAction(async (d: Draft) => {
    const id = await store(d);
    if ((await api<any[]>(`/outreach?${f.kind === 'application' ? 'applicationId' : 'recruiterId'}=${f.id}`)).find((m) => m._id === id)?.status !== 'approved') await api(`/outreach/${id}`, { method: 'PATCH', body: { status: 'approved' } });
    await api(`/outreach/${id}/mark-sent`, { method: 'POST' });
  }, { invalidate: INV, onSuccess: () => { setAsked(false); setDone('Recorded as sent by you'); } });

  const channels = draft?.channel ?? f.channel ?? 'email';
  return (
    <li className="rounded-xl border border-line bg-panel-2 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={f.kind === 'application' ? `/applications/${f.id}` : `/contacts/${f.id}`} className="text-sm font-semibold hover:text-brand-2">{f.kind === 'application' ? [f.company, f.title].filter(Boolean).join(' · ') : [f.title, f.company].filter(Boolean).join(' · ')}</Link>
          <p className="mt-0.5 text-xs text-muted">{f.since ? `Applied ${daysAgo(f.since)}, no answer recorded` : `Follow-up due ${daysAgo(f.dueAt)}`}</p>
        </div>
        {done ? <Badge tone="green">{done}</Badge> : draft ? (
          <Select aria-label="How to write" className="h-8 w-40 text-xs" value={channels} disabled={busy} onChange={(e) => (same(draft) || !draft.stored || confirm('Replace the text with one for the other way of writing?')) && onWrite(e.target.value)}><option value="email">Email</option><option value="linkedin_message">LinkedIn message</option></Select>
        ) : <Button size="sm" loading={busy} onClick={() => onWrite(channels)}>Write a draft</Button>}
      </div>
      {error && !busy && <div className="mt-3"><Notice tone="amber">{error} <Link href={`/messages?${f.kind === 'application' ? 'applicationId' : 'recruiterId'}=${f.id}`} className="font-semibold underline">Write another kind of message</Link></Notice></div>}
      {draft && !done && (
        <div className="mt-3 space-y-2">
          {mail && <Field label={draft.to ? `Subject, to ${draft.to}` : 'Subject'}><Input value={draft.subject} onChange={(e) => set({ ...draft, subject: e.target.value })} /></Field>}
          <Textarea rows={6} aria-label={`Message about ${f.title}`} value={draft.body} onChange={(e) => set({ ...draft, body: e.target.value })} />
          {asked ? (
            <Notice tone="amber">Copied. CareerOS cannot see whether you sent it: confirm only after you really did.<div className="mt-2.5 flex flex-wrap gap-2"><Button size="sm" variant="primary" loading={mark.isPending} onClick={() => mark.mutate(draft)}>Yes, I sent it</Button><Button size="sm" onClick={() => setAsked(false)}>Not yet</Button></div></Notice>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="primary" loading={next.isPending} disabled={!draft.body.trim() || busy} onClick={() => next.mutate(draft)}>{viaGmail ? 'Review & send' : mail ? 'Copy the email' : draft.openUrl ? 'Copy & open LinkedIn' : 'Copy the message'}</Button>
              <Button size="sm" loading={save.isPending} disabled={!draft.body.trim() || (!!draft.id && same(draft)) || busy} onClick={() => save.mutate(draft)}>Save draft</Button>
              {mail && !viaGmail && gmail.data && <span className="text-xs text-muted">{draft.to ? 'Gmail is not connected.' : 'No email address is recorded for them.'}</span>}
            </div>
          )}
        </div>
      )}
      {preview?.approval && <ApprovalDialog approval={preview.approval} onClose={() => setPreview(null)} onApproved={(token) => send.mutate(token)} />}
    </li>
  );
}

/** The people who are due a message, below the answer. A text is written only when it is asked for, and nothing is sent from here without approval. */
export function FollowUpCards({ people }: { people: FollowUp[] }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string[]>([]);
  const write = async (f: FollowUp, channel: string) => {
    setBusy((b) => [...b, f.id]);
    setErrors((e) => ({ ...e, [f.id]: '' }));
    try {
      const r = await api<any>('/messages/compose', { body: { type: 'follow_up', ...(f.kind === 'application' ? { applicationId: f.id } : { recruiterId: f.id }), channel, useAi: true } });
      const v = r.variants.find((x: any) => x.variant === 'recommended') ?? r.variants[0];
      setDrafts((d) => ({ ...d, [f.id]: { id: null, channel, subject: v.subject ?? '', body: v.body, stored: '', by: r.generatedBy, to: r.send?.to ?? null, openUrl: r.send?.openUrl ?? null } }));
    } catch (e) {
      setErrors((x) => ({ ...x, [f.id]: (e as Error).message }));
    } finally {
      setBusy((b) => b.filter((x) => x !== f.id));
    }
  };
  const left = people.filter((f) => !drafts[f.id]);
  const all = async () => {
    // One after the other: a local model does one thing at a time.
    for (const f of left) await write(f, f.channel ?? 'email');
  };
  const n = Object.keys(drafts).length;
  return (
    <section aria-label="Due a message" className="mt-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[13px] font-semibold text-soft">Due a message</h3>{left.length > 1 && <Button size="sm" loading={busy.length > 0} onClick={all}>Write all {left.length} drafts</Button>}</div>
      <ul className="space-y-2.5">{people.map((f) => <DraftCard key={f.id} f={f} draft={drafts[f.id]} error={errors[f.id]} set={(d) => setDrafts((x) => ({ ...x, [f.id]: d }))} busy={busy.includes(f.id)} onWrite={(c) => write(f, c)} />)}</ul>
      {n > 0 && <Notice tone="amber"><span className="font-semibold">Nothing has been sent.</span> Read each message before you use it. Emails wait for your approval; other messages you send yourself. Saved drafts are under <Link href="/messages" className="underline">Write a message</Link>.</Notice>}
    </section>
  );
}
