'use client';

import { applyAdvice, bracketsIn, wordCount, WORDS_MAX, type AdviceInput } from '@careeros/shared/dist/apply-advice';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, ExternalLink, Paperclip, Plus, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { NOTE_MAX, shortChannel } from '@/lib/channels';
import { fmtDateTime } from '@/lib/constants';
import { useAction } from '@/lib/hooks';
import { useLinkedInLimit } from '@/lib/linkedin';
import { ApproveAndRun } from './approval';
import { QualityList, type Quality } from './quality-card';
import { ScheduleModal } from './schedule';
import { TemplatePicker } from './template-picker';
import { Button, Card, ErrorBox, Loading, Modal, Notice, cn } from './ui';

export interface Draft { id: string | null; to: string | null; recruiterId: string | null; subject: string; body: string; attachmentIds: string[]; variant: string | null; templateId: string | null; updatedAt: string | null; generatedBy?: string }
export interface ComposerData {
  id: string; status: string; channel: 'email' | 'linkedin' | 'portal'; lead: boolean;
  job: { id: string; title: string; company: string | null; location: string | null; url: string | null; source: string | null; authorName: string | null; status: string };
  application: { id: string; status: string; appliedAt: string | null } | null;
  channels: { email: { from: 'post' | 'contact' | null; to: string | null }; linkedin: { url: string | null; name: string | null }; portal: { url: string | null; platform: string | null } };
  contacts: Array<{ id: string; name: string; role: string | null; email: string | null; linkedinUrl: string | null }>;
  files: Array<{ id: string; name: string; kind: 'resume' | 'letter' }>;
  drafts: { email: Draft; linkedin: Draft };
  gmail: { connected: boolean; account: string | null };
  links: Array<{ label: string; url: string }>;
  advice: Omit<AdviceInput, 'channel' | 'subject' | 'body'>;
  limits: { email: number; linkedin: number };
  sent: Array<{ id: string; channel: string; at: string; to: string | null; answered: boolean }>;
  request: { approvalId: string; action: string; status: string; approval: string; sendAt: string | null; to: string; error: string | null; scheduledId: string | null } | null;
}

const TONES = [['concise', 'Concise'], ['warm', 'Warm'], ['formal', 'Formal']] as const;
type Tone = (typeof TONES)[number][0];
const toneOf = (variant: string | null): Tone | null => (variant === 'concise' ? 'concise' : variant === 'formal' ? 'formal' : variant ? 'warm' : null);
const chip = 'inline-flex min-h-8.5 max-w-full items-center gap-1.5 rounded-full border border-line-strong bg-panel px-3 text-[13px] font-medium';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-3 border-b border-line-soft py-1">
      <span className="w-16 shrink-0 text-sm text-soft">{label}</span>
      {children}
    </label>
  );
}
const bare = 'h-9 min-w-0 flex-1 rounded-lg bg-transparent px-1.5 text-sm font-medium outline-none focus:ring-2 focus:ring-brand/25';

/** What already happened, or waits, for this job's email. */
function RequestNotice({ data, onReview, onChanged }: { data: ComposerData; onReview: (id: string) => void; onChanged: () => void }) {
  const r = data.request;
  const cancel = useAction(() => api(`/email/scheduled/${r?.scheduledId}`, { method: 'DELETE' }), { success: 'Cancelled. It will not be sent.', invalidate: [['inbox'], ['scheduled']], onSuccess: onChanged });
  if (!r) return null;
  if (r.approval === 'pending') return <Notice tone="amber"><span className="flex flex-wrap items-center justify-between gap-2"><span>The email to {r.to} waits for your approval. Nothing is sent yet.</span><Button size="sm" onClick={() => onReview(r.approvalId)}>Review it</Button></span></Notice>;
  if (r.status === 'scheduled' && r.scheduledId) return <Notice><span className="flex flex-wrap items-center justify-between gap-2"><span>Approved for {r.to}. It goes out on {fmtDateTime(r.sendAt)}, if CareerOS is running then.</span><Button size="sm" loading={cancel.isPending} onClick={() => cancel.mutate(undefined)}>Cancel sending</Button></span></Notice>;
  if (r.status === 'failed') return <Notice tone="red">The email to {r.to} was not sent. {r.error}</Notice>;
  if (r.approval === 'approved' && r.status === 'pending_approval') return <Notice tone="amber">You approved the email to {r.to}, but it has not gone out. Send it again below.</Notice>;
  return null;
}

export function MessageComposer({ data, channel, draft, onDraft, templateKey, onStep }: { data: ComposerData; channel: 'email' | 'linkedin'; draft: Draft | undefined; onDraft: (d: Draft | undefined) => void; templateKey: string | null; onStep: (reviewing: boolean) => void }) {
  const base = `/apply/sessions/${data.id}`;
  const saved = data.drafts[channel];
  const d = draft ?? saved;
  const email = channel === 'email';
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['apply', data.id] });
  const set = (p: Partial<Draft>) => onDraft({ ...d, ...p });
  const [tone, setTone] = useState<Tone>(toneOf(d.variant) ?? 'concise');
  const [dialog, setDialog] = useState<'template' | 'schedule' | 'sent' | null>(null);
  const [review, setReviewId] = useState<string | null>(null);
  const setReview = (id: string | null) => { setReviewId(id); onStep(!!id); };
  const [attach, setAttach] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const applied = !!data.application?.appliedAt;
  const [asApplication, setAsApplication] = useState(true);
  const counts = asApplication && !applied && !data.lead;

  const write = useAction((v: { tone: Tone; templateKey?: string }) => api<any>(`${base}/write`, { body: { channel, tone: v.tone, templateKey: v.templateKey, recruiterId: d.recruiterId } }), {
    onSuccess: (r) => {
      onDraft({ ...d, subject: email ? (r.subject ?? d.subject) : '', body: r.body, variant: r.variant, templateId: r.templateId, generatedBy: r.generatedBy });
      setNote(r.note ?? null);
    },
  });
  // The first text comes by itself, from the profile and the job. A saved draft is never replaced unasked.
  const started = useRef(false);
  const first = write.mutate;
  useEffect(() => {
    if (started.current || draft) return;
    started.current = true;
    if (templateKey) first({ tone: 'concise', templateKey });
    else if (!saved.body && !data.sent.length) first({ tone: 'concise' });
  }, [draft, templateKey, saved.body, data.sent.length, first]);

  const edited = d.body !== saved.body || d.subject !== saved.subject || (d.to ?? '') !== (saved.to ?? '') || d.attachmentIds.join() !== saved.attachmentIds.join() || (!email && d.recruiterId !== saved.recruiterId);
  const own = useRef<string | null>(null);
  const rewrite = (t: Tone, key?: string) => {
    // Text the user typed is not thrown away without asking.
    if (own.current !== null && own.current === d.body && !confirm('Replace the text you changed?')) return;
    own.current = null;
    setTone(t);
    write.mutate({ tone: t, templateKey: key });
  };

  const fields = () => ({ to: email ? d.to : null, recruiterId: d.recruiterId, subject: email ? d.subject : null, body: d.body, attachmentIds: email ? d.attachmentIds : [], variant: d.variant, templateId: d.templateId, generatedBy: d.generatedBy });
  const linkedin = useLinkedInLimit();
  const [problem, setProblem] = useState<any>(null);
  const lists = [['inbox'], ['outreach'], ['app-board'], ['apps'], ['approvals'], ['apply', data.id]];
  const after = { onError: (e: any) => setProblem(e.body?.code ? { code: e.body.code, message: e.message, existingId: e.body.existingId } : null) };
  const save = useAction(() => api(`${base}/draft`, { method: 'PUT', body: { channel, ...fields() } }), { success: 'Draft saved', invalidate: lists });
  const send = useAction((sendAt?: string) => api<any>(`${base}/email`, { body: { ...fields(), sendAt, asApplication } }), { invalidate: lists, onSuccess: (r) => { setProblem(null); setDialog(null); r.warnings?.forEach((w: any) => toast.warning(w.message)); setReview(r.approvalId); } });
  const mark = useAction(() => api<any>(`${base}/sent`, { body: { channel, ...fields(), asApplication } }), { success: (r) => (r.recorded ? 'Recorded: the job is now in Applied' : 'Recorded as sent by you'), invalidate: lists, onSuccess: () => { setDialog(null); onDraft(undefined); } });
  const ack = useAction(() => api(`${base}/acknowledge-duplicate`, { method: 'POST' }), { success: 'Noted. You can go on now.', onSuccess: () => setProblem(null) });

  const [checked, setChecked] = useState(d.to ?? '');
  useEffect(() => { const t = setTimeout(() => setChecked(d.to ?? ''), 500); return () => clearTimeout(t); }, [d.to]);
  const target = { channel, to: email ? checked || null : null, attachmentIds: email ? d.attachmentIds : [] };
  const key = ['apply', data.id, 'checklist', target];
  const checks = useQuery<Quality>({ queryKey: key, queryFn: () => api<Quality>(`${base}/checklist`, { body: target }), placeholderData: keepPreviousData });
  const [ticking, setTicking] = useState<{ key: string; confirmed: boolean }>();
  const tick = useAction((v: { key: string; confirmed: boolean }) => api<Quality>(`${base}/checklist/tick`, { body: { ...target, ...v } }), { onSuccess: (r) => qc.setQueryData(key, r) });

  const open = bracketsIn(email ? d.subject : null, d.body);
  const words = wordCount(d.body);
  const tips = applyAdvice({ ...data.advice, channel, subject: email ? d.subject : null, body: d.body });
  const complete = !!d.body.trim() && !open.length && (!email || (!!d.to?.trim() && !!d.subject.trim()));
  const profileUrl = data.contacts.find((c) => c.id === d.recruiterId)?.linkedinUrl ?? data.channels.linkedin.url;
  const copy = () => navigator.clipboard.writeText(email ? `${d.subject}\n\n${d.body}` : d.body).then(() => { toast.success('Text copied'); return true; }, () => { toast.error('Copy failed: select the text and copy it by hand'); return false; });
  const spare = data.files.filter((f) => !d.attachmentIds.includes(f.id));
  const busy = write.isPending;

  const steps = email
    ? data.gmail.connected
      ? ['You see the exact email once more and approve it.', `It goes out from ${data.gmail.account ?? 'your Gmail'}.`, ...(counts ? ['The job moves to Applied, with this resume and text kept.', 'A follow-up reminder is set for 7 days later.'] : ['It is added to the history of this job.']), 'Answers show in your Outreach inbox when reading replies is on, or when you add them.']
      : ['Copy the text into your own mail app and attach the files.', 'Send it there, then come back and press “I sent it myself”.', ...(counts ? ['The job moves to Applied, and a follow-up reminder is set for 7 days later.'] : [])]
    : ['The text is copied and the LinkedIn page opens.', 'You paste and send it there. CareerOS never sends LinkedIn messages.', `Come back and confirm.${counts ? ' The job moves to Applied with channel LinkedIn.' : ''}`];

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="min-w-0">
        <div className="space-y-3">
          <RequestNotice data={data} onReview={setReview} onChanged={refresh} />
          {data.sent.map((s) => <p key={s.id} className="flex items-center gap-2 text-sm text-soft"><Check className="size-4 shrink-0 text-ok" /> {shortChannel(s.channel)} sent{s.to ? ` to ${s.to}` : ''} on {fmtDateTime(s.at)}{s.answered ? ', answered' : ''}.</p>)}
          {problem?.code === 'DUPLICATE_APPLICATION' && <Notice tone="amber"><span className="flex flex-wrap items-center justify-between gap-2"><span>{problem.message} <Link className="font-semibold underline" href={`/applications/${problem.existingId}`}>Open it</Link></span><Button size="sm" loading={ack.isPending} onClick={() => ack.mutate(undefined)}>This is a different application</Button></span></Notice>}
          {problem && problem.code !== 'DUPLICATE_APPLICATION' && <Notice tone="red">{problem.message}</Notice>}
        </div>
        <div className={cn((data.request || data.sent.length || problem) && 'mt-3')}>
          {email ? (
            <>
              <Row label="To">
                <input className={bare} aria-label="To" type="email" list="apply-to" value={d.to ?? ''} placeholder="Recruiter’s email address" onChange={(e) => set({ to: e.target.value, recruiterId: data.contacts.find((c) => c.email === e.target.value.trim().toLowerCase())?.id ?? null })} />
                {d.to && d.to === data.channels.email.to && data.channels.email.from === 'post' && <span className="shrink-0 text-xs text-muted max-sm:hidden">address from the post</span>}
              </Row>
              <datalist id="apply-to">{[...new Set([data.channels.email.to, ...data.contacts.map((c) => c.email)].filter(Boolean) as string[])].map((e) => <option key={e} value={e} />)}</datalist>
              <Row label="Subject"><input className={bare} maxLength={300} value={d.subject} onChange={(e) => set({ subject: e.target.value })} /></Row>
            </>
          ) : (
            <Row label="To">
              {data.contacts.length ? (
                <select className={bare} aria-label="To" value={d.recruiterId ?? ''} onChange={(e) => set({ recruiterId: e.target.value || null })}>
                  <option value="">{data.job.authorName ?? 'The person who posted the job'}</option>
                  {data.contacts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.role ? `, ${c.role}` : ''}</option>)}
                </select>
              ) : <span className="py-2 pl-1.5 text-sm font-medium">{data.channels.linkedin.name ?? 'The recruiter or the person who posted the job'}</span>}
            </Row>
          )}
          <div className="flex flex-wrap items-center gap-2 py-3" role="radiogroup" aria-label="Tone">
            <span className="mr-1 text-sm text-soft">Tone</span>
            {TONES.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={tone === k} disabled={busy} onClick={() => rewrite(k)} className={cn('min-h-8.5 rounded-btn border px-3.5 text-[13px] font-semibold', tone === k ? 'border-ink bg-ink text-white' : 'border-line-strong bg-panel hover:bg-panel-2')}>{l}</button>)}
            <Button size="sm" className="ml-auto" loading={busy} onClick={() => rewrite(tone)}><RefreshCw className="size-3.5" /> Rewrite</Button>
          </div>
          <textarea aria-label="Message" rows={email ? 17 : 11} value={d.body} disabled={busy} placeholder={busy ? 'Writing from your profile and the job…' : 'Write your message'} onChange={(e) => { own.current = e.target.value; set({ body: e.target.value }); }} className="w-full rounded-xl border border-line-strong bg-panel px-4 py-3.5 text-sm leading-relaxed focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
          <div className="mt-1.5 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted">
            <span className={cn(open.length > 0 && 'text-warn')}>{open.length ? `Still needs your input: ${open.slice(0, 4).join(', ')}${open.length > 4 ? ` and ${open.length - 4} more` : ''}` : 'Words in [brackets] would still need your input. None are left.'}</span>
            <span className={cn('tabular-nums', (email ? words > WORDS_MAX : d.body.length > data.limits.linkedin) && 'text-warn')}>{email ? `${words} words · aim for under ${WORDS_MAX}` : `${d.body.length} characters · a connection note takes up to ${NOTE_MAX}`}</span>
          </div>
          {note && <p className="mt-1 text-xs text-muted">{note}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {email && d.attachmentIds.map((id) => <span key={id} className={chip}><Paperclip className="size-3.5 shrink-0 text-muted" /><span className="truncate">{data.files.find((f) => f.id === id)?.name}</span><button type="button" aria-label={`Remove ${data.files.find((f) => f.id === id)?.name}`} onClick={() => set({ attachmentIds: d.attachmentIds.filter((x) => x !== id) })} className="text-muted hover:text-text"><X className="size-3.5" /></button></span>)}
            {data.links.map((l) => { const on = d.body.includes(l.url); return <button key={l.label} type="button" disabled={on} title={on ? 'Already in the text' : `Add ${l.url} to the text`} onClick={() => { own.current = `${d.body.trimEnd()}\n${l.label}: ${l.url}`; set({ body: own.current }); }} className={cn(chip, on ? 'border-brand/40 bg-brand-soft text-brand-2' : 'hover:bg-panel-2')}>{on && <Check className="size-3.5" />}{l.label} link</button>; })}
            {email && spare.length > 0 && d.attachmentIds.length < 5 && (
              <div className="relative">
                <Button size="sm" type="button" aria-expanded={attach} onClick={() => setAttach(!attach)}><Plus className="size-3.5" /> Attach</Button>
                {attach && <ul className="absolute left-0 z-20 mt-1 max-h-60 w-72 max-w-[80vw] overflow-y-auto rounded-xl border border-line bg-panel p-1.5 shadow-lg">{spare.map((f) => <li key={f.id}><button type="button" onClick={() => { set({ attachmentIds: [...d.attachmentIds, f.id] }); setAttach(false); }} className="block w-full truncate rounded-lg px-2.5 py-2 text-left text-sm hover:bg-panel-2">{f.name} <span className="text-xs text-muted">{f.kind === 'resume' ? 'resume' : 'cover letter'}</span></button></li>)}</ul>}
              </div>
            )}
            {email && !data.files.length && <Link href="/resume-studio" className="text-[13px] font-semibold text-brand-2 hover:underline">Approve a resume first, then attach it</Link>}
          </div>
          {!data.lead && (applied ? <p className="mt-4 text-xs text-muted">You applied on {fmtDateTime(data.application!.appliedAt)}. This is a further message; the application stays as it is.</p> : (
            <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-brand" checked={asApplication} onChange={(e) => setAsApplication(e.target.checked)} /> This message is my application, so the job moves to Applied once it is sent</label>
          ))}
          <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-line-soft pt-4">
            <Button loading={save.isPending} disabled={!d.body.trim() || (!edited && !!saved.id)} onClick={() => save.mutate(undefined)}>{!edited && saved.id ? 'Draft saved' : 'Save draft'}</Button>
            {email && data.gmail.connected && <Button disabled={!complete} onClick={() => setDialog('schedule')}>Schedule</Button>}
            {email && !data.gmail.connected && <Button disabled={!d.body.trim()} onClick={() => void copy()}>Copy text</Button>}
            {!email && <Button disabled={!complete} onClick={() => setDialog('sent')}>I sent it</Button>}
            <span className="flex-1" />
            {email && data.gmail.connected && <Button variant="primary" disabled={!complete || busy} loading={send.isPending && dialog !== 'schedule'} onClick={() => send.mutate(undefined, after)}>Approve &amp; send via Gmail</Button>}
            {email && !data.gmail.connected && <Button variant="primary" disabled={!complete} onClick={() => setDialog('sent')}>I sent it myself</Button>}
            {!email && <Button variant="primary" disabled={!complete || busy} onClick={() => { if (linkedin.stop()) return; void copy(); if (profileUrl) window.open(profileUrl, '_blank', 'noopener,noreferrer'); else toast.message('No LinkedIn page is saved for this job. Open the person’s profile and paste the text.'); setDialog('sent'); }}>Copy &amp; open LinkedIn <ExternalLink className="size-4" /></Button>}
          </div>
          {email && !data.gmail.connected && <p className="mt-3 text-xs text-muted">Gmail is not connected, so CareerOS cannot send this for you. <Link href="/accounts?open=gmail" className="font-semibold text-brand-2 hover:underline">Connect Gmail</Link></p>}
        </div>
      </Card>

      <div className="space-y-4">
        <Card title="Before you submit" actions={checks.data && <span className={cn('text-sm font-bold tabular-nums', checks.data.ready ? 'text-ok' : 'text-warn')}>{checks.data.done} / {checks.data.total}</span>}>
          {checks.isLoading ? <Loading rows={3} /> : checks.error ? <ErrorBox error={checks.error} retry={() => checks.refetch()} /> : <QualityList items={checks.data!.items} pending={ticking} onTick={(k, confirmed) => { const v = { key: k, confirmed }; setTicking(v); tick.mutate(v, { onSettled: () => setTicking(undefined) }); }} />}
        </Card>
        <Card title="Suggestions for this job">
          {tips.length ? <ol className="divide-y divide-line-soft">{tips.map((t, i) => <li key={t.key} className="flex gap-3 py-3 first:pt-0 last:pb-0"><span className="grid size-6 shrink-0 place-items-center rounded-lg bg-brand-soft text-xs font-bold text-brand-2">{i + 1}</span><span className="min-w-0 text-[13px] leading-relaxed">{t.text}</span></li>)}</ol> : <p className="text-sm text-soft">Nothing to add. The message names the job, the company and what you share with the post.</p>}
        </Card>
        <Card title="When you press send"><ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed">{steps.map((s) => <li key={s}>{s}</li>)}</ol></Card>
        <button type="button" onClick={() => setDialog('template')} className="flex w-full items-center justify-between rounded-card border border-line bg-panel px-5 py-4 text-sm font-semibold hover:border-brand/50">Start from a template <ArrowRight className="size-4" /></button>
      </div>

      {dialog === 'template' && <TemplatePicker channel={channel} onClose={() => setDialog(null)} onPick={(k) => { setDialog(null); rewrite(tone, k); }} />}
      {dialog === 'schedule' && <ScheduleModal pending={send.isPending} onClose={() => setDialog(null)} onPick={(at) => send.mutate(at, { onError: (e) => { after.onError(e); setDialog(null); } })} />}
      {dialog === 'sent' && <SentDialog where={email ? 'your mail app' : 'LinkedIn'} counts={counts} pending={mark.isPending} onClose={() => setDialog(null)} onYes={() => mark.mutate(undefined, { onError: (e) => { after.onError(e); setDialog(null); } })} />}
      {review && <ApproveAndRun id={review} onClose={() => { setReview(null); refresh(); }} onDone={() => { setReview(null); onDraft(undefined); refresh(); window.scrollTo({ top: 0 }); }} />}
    </div>
  );
}

/** Sending outside CareerOS counts only when the user says it happened. */
export function SentDialog({ where, counts, pending, onClose, onYes }: { where: string; counts?: boolean; pending?: boolean; onClose: () => void; onYes: () => void }) {
  return (
    <Modal open onClose={onClose} title={`Did you send it in ${where}?`}>
      <p className="text-sm text-soft">CareerOS cannot see it, so only you can say so. {counts ? 'The job then moves to Applied, marked as confirmed by you.' : 'It is then kept in your history.'}</p>
      <div className="mt-4 flex justify-end gap-2"><Button onClick={onClose}>Not yet</Button><Button variant="primary" loading={pending} onClick={onYes}>Yes, I sent it</Button></div>
    </Modal>
  );
}
