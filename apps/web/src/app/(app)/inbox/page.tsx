'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Paperclip, Plus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ApproveAndRun } from '@/components/approval';
import { SentDialog } from '@/components/composer';
import { TemplatePicker } from '@/components/template-picker';
import { Badge, Button, Empty, ErrorBox, Field, Initials, Input, LinkButton, Loading, Modal, Notice, PageHeader, Select, Tabs, Textarea, cn, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { shortChannel } from '@/lib/channels';
import { APPLICATION_STATUS_LABELS, dayInput, fmtDate, fmtDateTime, fromTimeInput, localDay, shortWhen, timeInput } from '@/lib/constants';
import { bracketsIn } from '@careeros/shared/dist/apply-advice';
import { useAction, useApi } from '@/lib/hooks';
import { useLinkedInLimit } from '@/lib/linkedin';
import { short } from '@/lib/lanes';

type View = 'needs_reply' | 'follow_up' | 'sent' | 'all';
interface Thread {
  key: string; name: string; role: string | null; company: string | null; category: string | null; channel: string; lastAt: string | null; lastOwn: boolean; snippet: string; address: string | null; followUpAt: string | null;
  state: 'needs_reply' | 'follow_up' | 'waiting' | 'done'; sent: boolean;
  contact: { id: string; name: string; linkedinUrl: string | null; doNotContact: boolean } | null; application: { id: string; title: string; company: string; status: string } | null; job: { id: string; title: string; company: string | null; freelance: boolean } | null;
}
interface Detail extends Thread {
  items: Array<{ id: string; at: string; direction: 'outbound' | 'inbound'; channel: string; subject: string | null; text: string; status: string; error?: string | null }>;
  canEmail: boolean; subject: string; gmail: { connected: boolean }; resumes: Array<{ id: string; name: string }>; draft: { id: string; channel: string; subject: string | null; body: string } | null; suggestions: Array<{ key: string; label: string; body: string }>; limits: Record<string, number>;
}
interface List { counts: Record<'needs_reply' | 'follow_up' | 'sent', number>; threads: Thread[]; total: number; gmail: { connected: boolean; reading: { allowed: boolean; enabled: boolean; lastCheckedAt: string | null; lastError: string | null } } }

function state(t: Thread): { label: string; tone: Tone } | null {
  if (t.state === 'needs_reply') return { label: 'Needs reply', tone: 'red' };
  if (t.state === 'follow_up') return { label: dayInput(t.followUpAt) === localDay() ? 'Follow up today' : `Follow-up due since ${fmtDate(t.followUpAt)}`, tone: 'amber' };
  if (t.application && ['offer', 'interview'].includes(t.application.status)) return { label: APPLICATION_STATUS_LABELS[t.application.status as 'offer'], tone: 'green' };
  return t.state === 'waiting' ? { label: 'Waiting', tone: 'default' } : null;
}
const who = (t: Thread) => t.company ?? t.name;

/** Write down a message that came in: LinkedIn, or email when reading answers is off. */
function Received({ thread, onClose, onSaved }: { thread: Detail | null; onClose: () => void; onSaved: (key: string | null) => void }) {
  const [f, setF] = useState({ channel: thread?.channel === 'email' ? 'email' : 'linkedin_message', text: '', at: timeInput(new Date()), name: '', company: thread?.company ?? '' });
  const [needName, setNeedName] = useState(!thread);
  const save = useAction(() => api<{ key: string | null }>('/inbox/received', { body: { ...(thread ? { key: thread.key } : {}), channel: f.channel, text: f.text, at: fromTimeInput(f.at), ...(f.name.trim() ? { name: f.name.trim(), company: f.company.trim() || undefined } : {}) } }), { success: 'Added to the conversation', invalidate: [['inbox'], ['contacts'], ['apps'], ['app-board']], onSuccess: (r) => onSaved(r.key) });
  return (
    <Modal open onClose={onClose} title={thread ? `What did ${thread.contact?.name ?? who(thread)} write?` : 'Add a message you received'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onError: (x: any) => x.body?.code === 'NAME_NEEDED' && setNeedName(true) }); }}>
        {needName && <div className="grid gap-3 sm:grid-cols-2"><Field label="Who wrote it"><Input required maxLength={160} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Company" hint="optional"><Input maxLength={200} value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Where"><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}><option value="linkedin_message">LinkedIn</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="other">Somewhere else</option></Select></Field>
          <Field label="When"><Input type="datetime-local" required max={timeInput(new Date(Date.now() + 60_000))} value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></Field>
        </div>
        <Field label="Their message"><Textarea required rows={6} maxLength={4000} placeholder="Paste it here" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
        <p className="text-xs text-muted">Stays in your CareerOS. The person is saved as a contact.</p>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={save.isPending}>Save message</Button></div>
      </form>
    </Modal>
  );
}

function Reply({ t, onKey }: { t: Detail; onKey: (k: string) => void }) {
  const qc = useQueryClient();
  const linkedin = useLinkedInLimit();
  const [channel, setChannel] = useState<'email' | 'linkedin_message'>(t.draft ? (t.draft.channel === 'email' ? 'email' : 'linkedin_message') : t.canEmail && t.channel === 'email' ? 'email' : 'linkedin_message');
  const [body, setBody] = useState(t.draft?.body ?? t.suggestions[0]?.body ?? '');
  const [subject, setSubject] = useState(t.draft?.subject ?? t.subject);
  const [pick, setPick] = useState(t.draft ? null : (t.suggestions[0]?.key ?? null));
  const [files, setFiles] = useState<string[]>([]);
  const [dialog, setDialog] = useState<'template' | 'sent' | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const email = channel === 'email';
  const payload = { key: t.key, channel, subject: email ? subject : null, body, attachmentIds: email ? files : [] };
  const inv = [['inbox'], ['approvals'], ['outreach'], ['app-board'], ['apps']];
  const save = useAction(() => api('/inbox/draft', { body: payload }), { success: 'Draft saved', invalidate: inv });
  const send = useAction(() => api<any>('/inbox/send', { body: payload }), { invalidate: [['approvals']], onSuccess: (r) => { r.warnings?.forEach((w: any) => toast.warning(w.message)); setReview(r.approval.id); } });
  const mark = useAction(() => api('/inbox/sent', { body: payload }), { success: 'Recorded as sent by you', invalidate: inv, onSuccess: () => setDialog(null) });
  const fill = useAction((key: string) => api<any>(`/templates/${key}/fill`, { body: { jobId: t.job?.id, recruiterId: t.contact?.id, applicationId: t.application?.id } }), { onSuccess: (r) => { setPick(null); setBody(r.body); if (r.subject && email && !t.subject) setSubject(r.subject); setDialog(null); } });
  const copy = () => navigator.clipboard.writeText(body).then(() => toast.success('Text copied'), () => toast.error('Copy failed: select the text and copy it by hand'));
  const over = body.length > (t.limits[channel] ?? 5000);
  return (
    <div className="border-t border-line px-4 py-4 sm:px-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {t.suggestions.length > 0 && <span className="text-xs font-semibold text-soft">{t.state === 'needs_reply' ? 'Suggested replies' : 'Suggested follow-ups'}</span>}
        {t.suggestions.map((s) => <button key={s.key} type="button" aria-pressed={pick === s.key} onClick={() => { if (pick === null && body.trim() && !confirm('Replace your text with this suggestion?')) return; setPick(s.key); setBody(s.body); }} className={cn('min-h-8 rounded-btn border px-3 text-[13px] font-semibold', pick === s.key ? 'border-ink bg-ink text-white' : 'border-line-strong bg-panel hover:bg-panel-2')}>{s.label}</button>)}
        <button type="button" onClick={() => setDialog('template')} className="text-[13px] font-semibold text-brand-2 hover:underline">Use a template</button>
        {t.canEmail && <Select aria-label="Send by" className="ml-auto w-32" value={channel} onChange={(e) => setChannel(e.target.value as 'email')}><option value="email">Email</option><option value="linkedin_message">LinkedIn</option></Select>}
      </div>
      {email && <div className="mb-2 flex items-center gap-2 text-sm"><span className="shrink-0 text-soft">To {t.address}</span><Input aria-label="Subject" maxLength={300} placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>}
      <Textarea aria-label="Your answer" rows={5} value={body} placeholder="Write your answer" onChange={(e) => { setPick(null); setBody(e.target.value); }} />
      <div className="mt-1 flex justify-between gap-3 text-xs text-muted"><span>{bracketsIn(body).length ? 'Words in [brackets] still need your input.' : ''}</span>{body.length > 250 && <span className={cn('tabular-nums', over && 'text-accent')}>{body.length} characters</span>}</div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
        {email && t.resumes.length > 0 && <label className="flex min-w-0 items-center gap-2 text-sm"><Paperclip className="size-4 shrink-0 text-muted" /><Select aria-label="Attach a resume" className="w-52 max-w-full" value={files[0] ?? ''} onChange={(e) => setFiles(e.target.value ? [e.target.value] : [])}><option value="">No attachment</option>{t.resumes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></label>}
        <span className="flex-1" />
        <Button loading={save.isPending} disabled={!body.trim()} onClick={() => save.mutate(undefined)}>Save</Button>
        {email && t.gmail.connected ? <Button variant="primary" loading={send.isPending} disabled={!body.trim() || !subject.trim() || over} onClick={() => send.mutate(undefined)}>Approve &amp; send</Button>
          : <Button variant="primary" disabled={!body.trim() || over} onClick={() => { if (!email && linkedin.stop()) return; void copy(); if (!email && t.contact?.linkedinUrl) window.open(t.contact.linkedinUrl, '_blank', 'noopener,noreferrer'); setDialog('sent'); }}>{email ? 'Copy text' : <>Copy &amp; open LinkedIn <ExternalLink className="size-4" /></>}</Button>}
      </div>
      <p className="mt-2.5 text-xs text-muted">{email ? (t.gmail.connected ? 'You see the exact email once more before it goes out.' : 'Gmail is not connected: send it from your own mail app, then say so here.') : 'CareerOS never sends LinkedIn messages. You paste it there and confirm here.'}</p>
      {dialog === 'template' && <TemplatePicker channel={email ? 'email' : 'linkedin'} onClose={() => setDialog(null)} onPick={(k) => fill.mutate(k)} />}
      {dialog === 'sent' && <SentDialog where={email ? 'your mail app' : 'LinkedIn'} pending={mark.isPending} onClose={() => setDialog(null)} onYes={() => mark.mutate(undefined)} />}
      {review && <ApproveAndRun id={review} onClose={() => setReview(null)} onDone={() => { setReview(null); void qc.invalidateQueries({ queryKey: ['inbox'] }); onKey(t.key); }} />}
    </div>
  );
}

function Conversation({ threadKey, onKey }: { threadKey: string; onKey: (k: string | null) => void }) {
  const q = useApi<Detail>(['inbox', 'thread', threadKey], `/inbox/thread?key=${encodeURIComponent(threadKey)}`);
  const [adding, setAdding] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const t = q.data;
  const n = t?.items.length;
  useEffect(() => { const box = end.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, [threadKey, n]);
  const settle = useAction(() => api('/inbox/settle', { body: { key: threadKey } }), { success: 'Done. It is off your list.', invalidate: [['inbox'], ['app-board'], ['apps'], ['contacts']] });
  if (q.isLoading) return <div className="p-5"><Loading rows={5} /></div>;
  if (q.error || !t) return <div className="p-5"><ErrorBox error={q.error} retry={() => q.refetch()} /></div>;
  const role = t.application?.title ?? t.job?.title ?? null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="break-words text-[17px] font-bold">{who(t)}{role ? ` · ${role}` : ''}</h2>
          <p className="mt-0.5 text-[13px] text-soft">{[shortChannel(t.channel), [t.contact?.name ?? (t.name !== who(t) ? t.name : null), t.role].filter(Boolean).join(', '), t.application ? 'linked to your application' : null].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {t.contact && <LinkButton size="sm" variant="ghost" href={`/contacts/${t.contact.id}`}>Contact</LinkButton>}
          {t.application ? <LinkButton size="sm" href={`/applications/${t.application.id}`}>Open in tracker</LinkButton> : t.job && <LinkButton size="sm" href={t.job.freelance ? `/jobs/freelance?open=${t.job.id}` : `/job/${t.job.id}`}>{t.job.freelance ? 'Open the lead' : 'Open the job'}</LinkButton>}
        </div>
      </header>
      <div className="max-h-[46vh] min-h-40 flex-1 space-y-3.5 overflow-y-auto bg-bg/60 px-4 py-5 sm:px-5" tabIndex={0} aria-label="Messages">
        {!t.items.length && <p className="text-sm text-muted">Nothing written yet.</p>}
        {t.items.map((m) => {
          const own = m.direction === 'outbound';
          return (
            <div key={m.id} className={cn('w-fit max-w-[88%] rounded-2xl px-3.5 py-3 sm:max-w-[76%]', own ? 'ml-auto rounded-br-sm bg-brand-soft' : 'rounded-bl-sm border border-line bg-panel')}>
              {m.subject && <div className="mb-1 break-words text-xs font-semibold text-soft">{m.subject}</div>}
              <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">{m.text}</div>
              <div className="mt-1.5 text-[11px] text-soft">{own ? 'You' : (t.contact?.name ?? t.name)} · {fmtDateTime(m.at)} · {shortChannel(m.channel)}{m.status === 'failed' ? ` · not sent: ${m.error ?? 'failed'}` : ''}</div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line px-4 py-2.5 text-[13px] font-semibold text-brand-2 sm:px-5">
        <button type="button" className="hover:underline" onClick={() => setAdding(true)}>+ Add their answer</button>
        {(t.state === 'needs_reply' || t.state === 'follow_up') && <button type="button" className="hover:underline disabled:opacity-50" disabled={settle.isPending} onClick={() => settle.mutate(undefined)}>{t.state === 'needs_reply' ? 'No answer needed' : 'No follow-up needed'}</button>}
      </div>
      {t.contact?.doNotContact ? <div className="px-5 pb-5"><Notice tone="amber">This contact is marked “Do not contact”.</Notice></div> : <Reply key={`${t.key}:${n}`} t={t} onKey={onKey} />}
      {adding && <Received thread={t} onClose={() => setAdding(false)} onSaved={(k) => { setAdding(false); if (k) onKey(k); }} />}
    </div>
  );
}

const PLAN: Record<string, { label: string; tone: Tone }> = { scheduled: { label: 'Planned', tone: 'blue' }, sending: { label: 'Sending', tone: 'blue' }, missed: { label: 'Not sent', tone: 'amber' }, changed: { label: 'Not sent', tone: 'amber' }, failed: { label: 'Not sent', tone: 'red' } };
/** Emails approved for a later time, and those that did not go out. */
function Planned() {
  const q = useApi<any[]>(['scheduled'], '/email/scheduled', { refetchInterval: 60_000 });
  const router = useRouter();
  const inv = [['scheduled'], ['inbox'], ['approvals'], ['apply']];
  const cancel = useAction((id: string) => api(`/email/scheduled/${id}`, { method: 'DELETE' }), { success: 'Cancelled. It will not be sent.', invalidate: inv });
  const again = useAction((approvalId: string) => api<any>(`/email/pending/${approvalId}`, { body: {} }), { success: 'Prepared again. Check it and approve it.', invalidate: inv, onSuccess: (r) => router.push(`/approvals?open=${r.approval.id}`) });
  const recent = localDay(-7);
  const rows = (q.data ?? []).filter((r) => ['scheduled', 'sending'].includes(r.status) || (['missed', 'changed', 'failed'].includes(r.status) && dayInput(r.sendAt) >= recent)).slice(0, 8);
  if (!rows.length) return null;
  return (
    <section className="mb-4 rounded-card border border-line bg-panel px-5 py-4" aria-label="Planned emails">
      <h2 className="mb-1 text-[15px] font-bold">Planned emails</h2>
      <ul className="divide-y divide-line-soft">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-sm">
            <Badge tone={PLAN[r.status].tone}>{PLAN[r.status].label}</Badge>
            <span className="min-w-0 flex-1 basis-60"><span className="block truncate font-medium">{r.subject}</span><span className="block text-xs text-muted">To {r.to} · {fmtDateTime(r.sendAt)}{r.reason ? ` · ${r.reason}` : ''}</span></span>
            {r.status === 'scheduled' ? <Button size="sm" loading={cancel.isPending} onClick={() => cancel.mutate(r.id)}>Cancel</Button> : r.status === 'missed' ? <LinkButton size="sm" href="/approvals">Decide again</LinkButton> : r.status === 'failed' && <Button size="sm" loading={again.isPending} onClick={() => again.mutate(r.approvalId)}>Prepare again</Button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

const EMPTY: Record<View, string> = { needs_reply: 'Nobody waits for an answer', follow_up: 'No follow-up is due', sent: 'Nothing sent yet', all: 'No conversations yet' };

function Inbox() {
  const router = useRouter();
  const params = useSearchParams();
  const q = useApi<List>(['inbox', 'list'], '/inbox', { refetchInterval: 60_000 });
  const chosen = params.get('open');
  const picked = q.data?.threads.find((t) => t.key === chosen);
  const c = q.data?.counts;
  // Opened from a link: show the list that holds this conversation.
  const auto: View = picked ? (picked.state === 'needs_reply' || picked.state === 'follow_up' ? picked.state : 'all') : c?.needs_reply ? 'needs_reply' : c?.follow_up ? 'follow_up' : 'all';
  const v = params.get('view') as View | null;
  const view: View = v && v in EMPTY ? v : auto;
  const [adding, setAdding] = useState(false);
  const check = useAction(() => api<any>('/email/gmail/check-replies', { method: 'POST' }), { success: 'Checked Gmail for answers', invalidate: [['inbox']] });
  const go = (nextView: View, open?: string | null) => router.replace(`/inbox?view=${nextView}${open ? `&open=${encodeURIComponent(open)}` : ''}`, { scroll: false });
  const shown = (q.data?.threads ?? []).filter((t) => view === 'all' || (view === 'sent' ? t.sent : t.state === view));
  // A conversation just answered leaves the list, but stays open beside it.
  const cur = picked ?? shown[0];
  const g = q.data?.gmail;
  return (
    <>
      <PageHeader
        title="Outreach inbox"
        subtitle="Job-related emails and LinkedIn messages in one place. Everything else stays in your normal inbox."
        actions={<Tabs label="Conversations" value={view} onChange={(x) => go(x)} items={[{ value: 'needs_reply', label: 'Needs reply', count: c?.needs_reply ?? 0 }, { value: 'follow_up', label: 'Follow-ups due', count: c?.follow_up ?? 0 }, { value: 'sent', label: 'Sent', count: c?.sent ?? 0 }, { value: 'all', label: 'All', count: q.data?.total ?? 0 }]} />}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <Button size="sm" onClick={() => setAdding(true)}><Plus className="size-3.5" /> Add a message you received</Button>
        <LinkButton size="sm" href="/messages">Write a new message</LinkButton>
        <LinkButton size="sm" href="/email">Write an email</LinkButton>
        {g?.reading.enabled && <Button size="sm" loading={check.isPending} onClick={() => check.mutate(undefined)}><RefreshCw className="size-3.5" /> Check Gmail</Button>}
        <span className="text-xs text-muted">{g?.reading.enabled ? (g.reading.lastError ? `Gmail could not be read: ${g.reading.lastError}` : `Gmail checked ${g.reading.lastCheckedAt ? shortWhen(g.reading.lastCheckedAt) : 'not yet'}`) : <>Answers do not come in by themselves. Add them here{g?.connected ? <>, or <Link className="font-semibold text-brand-2 hover:underline" href="/accounts?open=gmail">switch on reading answers</Link></> : ''}.</>}</span>
      </div>
      {view === 'sent' && <Planned />}
      {q.isLoading ? <Loading rows={6} /> : q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !cur ? <Empty title={EMPTY[view]} body={view === 'all' ? 'Messages you send from CareerOS, and answers you add, show here.' : q.data?.total ? 'Look under “All” for every conversation.' : 'Messages you send from CareerOS, and answers you add, show here.'} /> : (
        <div className="grid overflow-hidden rounded-card border border-line bg-panel lg:min-h-[620px] lg:grid-cols-[320px_minmax(0,1fr)]">
          <ul className={cn('max-h-[80vh] overflow-y-auto border-line lg:border-r', chosen && 'max-lg:hidden')} aria-label="Conversations">
            {shown.map((t) => {
              const s = state(t);
              return (
                <li key={t.key} className="border-b border-line-soft"><button type="button" aria-current={t.key === cur.key || undefined} onClick={() => go(view, t.key)} className={cn('flex w-full gap-3 px-4 py-3.5 text-left', t.key === cur.key ? 'bg-brand-soft/60' : 'hover:bg-panel-2')}>
                  <Initials name={who(t)} round />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2"><span className={cn('truncate text-sm', t.state === 'needs_reply' ? 'font-bold' : 'font-semibold')}>{who(t)}</span><span className="shrink-0 text-[11px] text-muted">{shortWhen(t.lastAt)}</span></span>
                    <span className="block truncate text-[13px] text-soft">{t.lastOwn ? 'You: ' : ''}{short(t.snippet, 120)}</span>
                    <span className="mt-1 flex flex-wrap gap-1.5"><Badge>{shortChannel(t.channel)}</Badge>{s && <Badge tone={s.tone}>{s.label}</Badge>}</span>
                  </span>
                </button></li>
              );
            })}
            {!shown.length && <li className="px-4 py-8 text-center text-sm text-muted">{EMPTY[view]}</li>}
          </ul>
          <div className={cn('min-w-0', !chosen && 'max-lg:hidden')}>
            <button type="button" onClick={() => go(view)} className="px-4 pt-3 text-[13px] font-semibold text-brand-2 hover:underline lg:hidden">← All conversations</button>
            <Conversation key={cur.key} threadKey={cur.key} onKey={(k) => go(view, k)} />
          </div>
        </div>
      )}
      {adding && <Received thread={null} onClose={() => setAdding(false)} onSaved={(k) => { setAdding(false); router.replace(k ? `/inbox?open=${encodeURIComponent(k)}` : '/inbox', { scroll: false }); }} />}
    </>
  );
}

export default function InboxPage() {
  return <Suspense fallback={<Loading rows={6} />}><Inbox /></Suspense>;
}
