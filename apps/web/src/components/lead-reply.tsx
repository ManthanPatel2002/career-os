'use client';

import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ApprovalDialog } from '@/components/approval';
import { Button, ErrorBox, Field, Input, Loading, Notice, Select, Textarea } from '@/components/ui';
import { AttachResume } from '@/components/resume/connections';
import { api } from '@/lib/api';
import { FREELANCE_STATUS_LABELS } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const VERSIONS: Record<string, string> = { recommended: 'Recommended', concise: 'Concise', formal: 'Formal', detailed: 'Detailed' };
const INV = [['jobs'], ['outreach'], ['communications'], ['freelance']];

/** One text that belongs to the lead: loads the saved draft, or writes one from templates the first time. */
function useText(lead: any, type: 'lead_dm' | 'post_comment', channel: string | undefined, saved: any[] | undefined) {
  const [state, setState] = useState<{ id: string | null; body: string; subject: string; stored: string; variants: any[]; variant: string; by: string; ai: string | null } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const key = `${lead._id}:${type}:${channel ?? ''}`;
  const done = useRef('');
  const load = (useAi: boolean) =>
    api<any>('/messages/compose', { body: { type, jobId: lead._id, channel, useAi } }).then((r) => {
      const v = r.variants.find((x: any) => x.variant === (type === 'lead_dm' ? 'concise' : 'recommended')) ?? r.variants[0];
      setState((s) => ({ id: s?.id ?? null, body: v.body, subject: v.subject ?? '', stored: s?.stored ?? '', variants: r.variants, variant: v.variant, by: r.generatedBy, ai: r.aiNote }));
      if (useAi && r.aiNote) toast.warning(r.aiNote);
    });
  useEffect(() => {
    if (!saved || done.current === key) return;
    done.current = key;
    const d = saved.find((m) => m.messageType === type && ['draft', 'approved'].includes(m.status) && (!channel || m.channel === channel));
    if (d) setState({ id: d._id, body: d.body, subject: d.subject ?? '', stored: `${d.subject ?? ''}\n${d.body}`, variants: [], variant: d.variant ?? 'recommended', by: d.generatedBy ?? 'template', ai: null });
    else { setState(null); setError(null); load(false).catch(setError); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, saved]);
  const changed = !!state && state.stored !== `${state.subject}\n${state.body}`;
  /** Keeps the text as a draft and gives back its id. */
  const store = async () => {
    if (!state?.body.trim()) return null;
    if (state.id && !changed) return state.id;
    const mail = channel === 'email';
    const m = state.id
      ? await api<any>(`/outreach/${state.id}`, { method: 'PATCH', body: { body: state.body, ...(mail ? { subject: state.subject || null } : {}) } })
      : await api<any>('/messages/drafts', { body: { type, jobId: lead._id, channel, variant: state.variant, subject: mail ? state.subject : null, body: state.body, generatedBy: state.by } });
    setState((s) => s && { ...s, id: m._id, stored: `${s.subject}\n${s.body}` });
    return m._id as string;
  };
  const retry = () => { setError(null); load(false).catch(setError); };
  return { state, setState, load, store, changed, error, retry };
}

/** Write to the person behind a post. CareerOS sends only an email you approve; on other platforms you send it yourself. */
export function LeadReply({ lead, focus, nudge, onSent }: { lead: any; focus: 'lead_dm' | 'post_comment' | null; nudge?: number; onSent: () => void }) {
  const meta = useApi<any>(['messages', 'types'], '/messages/types');
  const saved = useApi<any[]>(['outreach', 'lead', lead._id], `/outreach?jobId=${lead._id}`);
  const [channel, setChannel] = useState(lead.email ? 'email' : 'linkedin_message');
  const dm = useText(lead, 'lead_dm', channel, saved.data);
  const comment = useText(lead, 'post_comment', undefined, saved.data);
  const [resume, setResume] = useState('');
  const [asked, setAsked] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const boxDm = useRef<HTMLDivElement>(null);
  const boxComment = useRef<HTMLDivElement>(null);
  const ready = !!dm.state;
  useEffect(() => {
    if (!ready || !focus) return;
    const el = (focus === 'lead_dm' ? boxDm : boxComment).current?.querySelector('textarea');
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focus, ready, lead._id, nudge]);

  const rewrite = useAction(() => dm.load(true));
  const save = useAction(async () => { await dm.store(); if (comment.state?.body.trim() && comment.changed && (comment.state.id || focus === 'post_comment')) await comment.store(); }, { invalidate: INV, success: 'Draft saved' });
  const copy = async (text: string, open?: string | null) => {
    await navigator.clipboard.writeText(text);
    toast.success(open ? 'Copied. Paste it on the page that opens.' : 'Copied');
    if (open) window.open(open, '_blank', 'noopener,noreferrer');
  };
  const out = useAction(async () => {
    const id = await dm.store();
    if (!id) return;
    if (channel === 'email' && meta.data?.gmailConnected) setPreview({ id, ...(await api<any>(`/messages/drafts/${id}/send-email`, { body: { resumeId: resume || null } })) });
    else { await copy(channel === 'email' ? `Subject: ${dm.state!.subject}\n\n${dm.state!.body}` : dm.state!.body, channel === 'email' ? null : lead.url); setAsked(true); }
  }, { invalidate: INV });
  const send = useAction((token: string) => { const p = preview.preview; return api('/email/send', { body: { to: p.to, subject: p.subject, body: p.body, attachmentIds: p.attachments, approvalId: preview.approval.id, approvalToken: token } }); }, { invalidate: INV, success: 'Sent through Gmail', onSuccess: () => { setPreview(null); onSent(); } });
  const mark = useAction(async () => {
    const id = await dm.store();
    if ((await api<any[]>(`/outreach?jobId=${lead._id}`)).find((m) => m._id === id)?.status !== 'approved') await api(`/outreach/${id}`, { method: 'PATCH', body: { status: 'approved' } });
    await api(`/outreach/${id}/mark-sent`, { method: 'POST' });
  }, { invalidate: INV, success: 'Recorded as sent by you', onSuccess: () => { setAsked(false); onSent(); } });
  const track = useAction(() => api('/freelance', { body: { jobId: lead._id } }), { invalidate: INV, success: 'Added to your freelance pipeline' });

  const found = [lead.duration, lead.budget, lead.skills.slice(0, 4).join(', ')].filter(Boolean);
  const sent = (saved.data ?? []).filter((m) => ['sent', 'replied'].includes(m.status));
  const s = dm.state;
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Reply to selected post</p>
        <h2 className="mt-1.5 break-words text-[17px] font-bold leading-snug">{lead.title}</h2>
        <p className="mt-1.5 text-[13px] text-muted">{found.length ? `Found in the post: ${found.join(' · ')}.` : 'The post names no budget, time or skills.'}</p>
        {sent.length > 0 && <p className="mt-1.5 text-[13px] text-ok">You already wrote to them. Another message may read as pressure.</p>}
      </div>
      {saved.isError ? <ErrorBox error={saved.error} retry={() => saved.refetch()} /> : !s && dm.error ? <ErrorBox error={dm.error} retry={dm.retry} /> : !s ? <Loading rows={3} /> : (
        <>
          <div ref={boxDm} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-soft">{channel === 'email' ? 'Email' : 'Direct message'}</span>
              {lead.email && <Select aria-label="How to write" className="w-44" value={channel} onChange={(e) => { setChannel(e.target.value); setAsked(false); }}><option value="email">By email</option><option value="linkedin_message">As a direct message</option></Select>}
            </div>
            {channel === 'email' && <Field label={`Subject, to ${lead.email}`}><Input value={s.subject} onChange={(e) => dm.setState({ ...s, subject: e.target.value })} /></Field>}
            <Textarea rows={12} aria-label={channel === 'email' ? 'Email text' : 'Direct message'} value={s.body} onChange={(e) => dm.setState({ ...s, body: e.target.value })} />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
              <span>{s.variants.length > 1 ? (
                <select aria-label="Version" className="rounded-btn bg-transparent font-medium text-soft" value={s.variant} onChange={(e) => { const v = s.variants.find((x) => x.variant === e.target.value); dm.setState({ ...s, variant: v.variant, body: v.body, subject: v.subject ?? s.subject }); }}>{s.variants.map((v) => <option key={v.variant} value={v.variant}>{VERSIONS[v.variant] ?? v.variant}</option>)}</select>
              ) : 'Your draft'} · {words(s.body)} words</span>
              <button type="button" className="font-semibold text-brand-2 hover:underline disabled:opacity-50" disabled={rewrite.isPending} onClick={() => (!dm.changed || !s.stored || confirm('Replace the text above with a new version?')) && rewrite.mutate(undefined)}>{rewrite.isPending ? 'Writing…' : 'Rewrite'}</button>
            </div>
          </div>
          <div ref={boxComment} className="space-y-2">
            <span className="block text-[13px] font-semibold text-soft">Public comment (optional)</span>
            <Textarea rows={4} aria-label="Public comment" value={comment.state?.body ?? ''} onChange={(e) => comment.state && comment.setState({ ...comment.state, body: e.target.value })} />
            <div className="flex items-center justify-between text-[13px] text-muted"><span>Everyone can read it, so it holds no contact details.</span><button type="button" className="font-semibold text-brand-2 hover:underline" onClick={() => comment.state && copy(comment.state.body, lead.url)}>{lead.url ? 'Copy & open post' : 'Copy'}</button></div>
          </div>
          <p className="rounded-btn bg-panel-2 p-3 text-[13px] text-soft">Say how you would start, ask what you need to know, and talk about the price once the work is clear.</p>
          {channel === 'email' && meta.data?.gmailConnected && !asked && <AttachResume jobId={lead._id} value={resume} onChange={setResume} />}
          {asked ? (
            <Notice tone="amber">
              Copied. CareerOS cannot see other platforms: confirm only after you really sent it.
              <div className="mt-2.5 flex flex-wrap gap-2"><Button size="sm" variant="primary" loading={mark.isPending} onClick={() => mark.mutate(undefined)}>Yes, I sent it</Button><Button size="sm" onClick={() => setAsked(false)}>Not yet</Button></div>
            </Notice>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button loading={save.isPending} disabled={!s.body.trim()} onClick={() => save.mutate(undefined)}>Save draft</Button>
              <Button variant="primary" className="flex-1" loading={out.isPending} disabled={!s.body.trim()} onClick={() => out.mutate(undefined)}>{channel === 'email' && meta.data?.gmailConnected ? 'Review & send' : channel === 'email' ? 'Copy the email' : lead.url ? <><ExternalLink className="size-4" /> Copy & open post</> : 'Copy the message'}</Button>
            </div>
          )}
          {channel === 'email' && !meta.data?.gmailConnected && <p className="text-xs text-muted">Gmail is not connected. <Link href="/accounts" className="text-brand-2 underline">Connect it</Link> to send from here after your approval.</p>}
        </>
      )}
      <div className="border-t border-line pt-3 text-[13px]">
        {lead.record ? <span>In your pipeline: <Link className="font-semibold text-brand-2 hover:underline" href="/freelance">{FREELANCE_STATUS_LABELS[lead.record.status as 'contacted'] ?? lead.record.status}</Link></span> : <button type="button" className="font-semibold text-brand-2 hover:underline" onClick={() => track.mutate(undefined)}>Add to freelance pipeline</button>}
        <Link href={`/job/${lead._id}`} className="ml-4 font-semibold text-brand-2 hover:underline">Full details</Link>
      </div>
      {preview?.approval && <ApprovalDialog approval={preview.approval} onClose={() => setPreview(null)} onApproved={(token) => send.mutate(token)} />}
    </div>
  );
}
