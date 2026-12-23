'use client';

import { Copy, ExternalLink, Mail, Pencil, Save, Send, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApprovalDialog } from '@/components/approval';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { AttachResume, useRecommended } from '@/components/resume/connections';
import { api } from '@/lib/api';
import { CONTACT_CATEGORY_LABELS, fmtDateTime, interviewLabel } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { useLinkedInLimit } from '@/lib/linkedin';

const VARIANT_LABEL: Record<string, string> = { recommended: 'Recommended', formal: 'Formal', concise: 'Concise', detailed: 'Detailed' };
const CHANNEL_LABEL: Record<string, string> = { email: 'Email', linkedin_message: 'LinkedIn message', linkedin_connection: 'LinkedIn connection note', whatsapp: 'WhatsApp', other: 'Paste on platform' };
const LIMITS: Record<string, number> = { linkedin_connection: 300, linkedin_message: 1900, email: 20000, whatsapp: 1500, other: 5000 };

function copyText(text: string) {
  return navigator.clipboard.writeText(text).then(() => toast.success('Copied'));
}

function full(v: { subject?: string | null; body: string }) {
  return v.subject ? `Subject: ${v.subject}\n\n${v.body}` : v.body;
}

function Issues({ issues }: { issues: any[] }) {
  if (!issues?.length) return <p className="text-xs text-ok">No problems found: every name, link and number comes from your records.</p>;
  return (
    <ul className="space-y-1 text-xs">
      {issues.map((i, k) => (
        <li key={k} className={i.level === 'error' ? 'text-accent' : 'text-warn'}>
          {i.level === 'error' ? 'Must fix: ' : 'Check: '}
          {i.message}
        </li>
      ))}
    </ul>
  );
}

function VariantCard({ v, ctx, result, onSaved }: { v: any; ctx: any; result: any; onSaved: () => void }) {
  const linkedin = useLinkedInLimit();
  const [subject, setSubject] = useState<string>(v.subject ?? '');
  const [body, setBody] = useState<string>(v.body);
  const [issues, setIssues] = useState<any[]>(v.issues ?? []);
  const edited = body !== v.body || (subject || null) !== (v.subject || null);
  useEffect(() => {
    if (!edited) return setIssues(v.issues ?? []);
    const t = setTimeout(() => {
      api<any>('/messages/check', { body: { ...ctx, channel: result.channel, subject: subject || null, body } }).then((r) => setIssues(r.issues)).catch(() => {});
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, body]);
  const save = useAction(() => api('/messages/drafts', { body: { ...ctx, channel: result.channel, variant: v.variant, subject: result.channel === 'email' ? subject : null, body, generatedBy: result.generatedBy } }), {
    invalidate: [['outreach', 'messages']],
    success: 'Saved to drafts',
    onSuccess: onSaved,
  });
  const limit = result.channel === 'linkedin_connection' && v.variant === 'concise' ? 200 : Math.min(LIMITS[result.channel], result.type.channels[0] === result.channel ? result.type.limit : LIMITS[result.channel]);
  const openUrl = result.send?.openUrl;
  return (
    <Card
      className="flex flex-col"
      title={
        <span className="flex items-center gap-2">
          {VARIANT_LABEL[v.variant]}
          {v.variant === 'recommended' && <Badge tone="brand">best default</Badge>}
        </span>
      }
    >
      <p className="mb-3 text-xs text-muted">{v.why}</p>
      {result.channel === 'email' && (
        <div className="mb-2">
          <Field label="Subject">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label={`${v.variant} subject`} />
          </Field>
        </div>
      )}
      <Textarea rows={result.channel === 'linkedin_connection' ? 5 : v.variant === 'detailed' ? 16 : 12} value={body} onChange={(e) => setBody(e.target.value)} aria-label={`${v.variant} message`} />
      <div className={`mt-1 text-right text-xs ${body.length > limit ? 'text-accent' : 'text-muted'}`}>
        {body.length} / {limit} characters{edited && ' · edited'}
      </div>
      <div className="mt-2 flex-1">
        <Issues issues={issues} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => copyText(full({ subject: result.channel === 'email' ? subject : null, body }))}>
          <Copy className="size-3.5" /> Copy
        </Button>
        {openUrl && (
          <Button
            size="sm"
            onClick={() => {
              if (result.channel.startsWith('linkedin') && linkedin.stop()) return;
              copyText(body);
              window.open(openUrl, '_blank', 'noopener,noreferrer');
            }}
          >
            <ExternalLink className="size-3.5" /> Copy &amp; open
          </Button>
        )}
        <Button size="sm" variant="primary" loading={save.isPending} disabled={!body.trim()} onClick={() => save.mutate(undefined)}>
          <Save className="size-3.5" /> Save draft
        </Button>
      </div>
    </Card>
  );
}

function DraftRow({ m, types, gmail }: { m: any; types: any[]; gmail: boolean }) {
  const linkedin = useLinkedInLimit();
  const t = types.find((x) => x.key === m.messageType);
  const inv = [['outreach', 'messages'], ['communications']];
  const [edit, setEdit] = useState<{ subject: string; body: string } | null>(null);
  const saveEdit = useAction(() => api<any>(`/outreach/${m._id}`, { method: 'PATCH', body: { body: edit!.body, ...(m.channel === 'email' ? { subject: edit!.subject || null } : {}) } }), {
    invalidate: inv,
    success: 'Saved. The earlier wording is kept.',
    onSuccess: () => setEdit(null),
  });
  const [picked, setPicked] = useState<string | null>(null);
  const best = useRecommended(m.channel === 'email' && m.messageType === 'recruiter_email' && m.status !== 'sent' ? m.jobId : null).data?.best;
  // The best one for the job is chosen for you, in sight. You can change it or attach nothing.
  const resume = picked ?? (best?.status === 'approved' ? best.id : '');
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const markSent = useAction(
    async () => {
      if (m.status !== 'approved') await api(`/outreach/${m._id}`, { method: 'PATCH', body: { status: 'approved' } });
      return api(`/outreach/${m._id}/mark-sent`, { method: 'POST' });
    },
    { invalidate: inv, success: 'Recorded as sent by you', onSuccess: () => setConfirming(false) },
  );
  const discard = useAction(() => api(`/outreach/${m._id}`, { method: 'DELETE' }), { invalidate: inv, success: 'Discarded' });
  const startSend = useAction(() => api<any>(`/messages/drafts/${m._id}/send-email`, { body: { resumeId: resume || null } }), {
    onSuccess: (r) => {
      setPreview(r);
      (r.warnings ?? []).forEach((w: any) => toast.warning(w.message));
    },
  });
  const send = useAction(
    (token: string) => {
      const p = preview.preview;
      return api('/email/send', { body: { to: p.to, subject: p.subject, body: p.body, attachmentIds: p.attachments, approvalId: preview.approval.id, approvalToken: token } });
    },
    { invalidate: inv, success: 'Sent through Gmail', onSuccess: () => setPreview(null) },
  );
  const tone = m.status === 'sent' ? 'green' : m.status === 'approved' ? 'brand' : 'default';
  return (
    <li className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{t?.label ?? m.purpose ?? 'Message'}</span>
        {m.variant && <Badge>{VARIANT_LABEL[m.variant] ?? m.variant}</Badge>}
        <Badge>{CHANNEL_LABEL[m.channel] ?? m.channel}</Badge>
        <Badge tone={tone as any}>{m.status}{m.sentVia ? ` · ${m.sentVia === 'gmail' ? 'via Gmail' : 'by you'}` : ''}</Badge>
        {m.recipientName && <span className="text-xs text-muted">to {m.recipientName}</span>}
        <span className="ml-auto text-xs text-muted">{fmtDateTime(m.sentAt ?? m.createdAt)}</span>
      </div>
      {m.purposeText && <p className="mt-1 text-xs text-muted">{m.purposeText}</p>}
      {edit ? (
        <div className="mt-2 space-y-2">
          {m.channel === 'email' && <Input value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} aria-label="Draft subject" />}
          <Textarea rows={10} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} aria-label="Draft text" />
          <div className="flex gap-2">
            <Button size="sm" variant="primary" loading={saveEdit.isPending} disabled={!edit.body.trim()} onClick={() => saveEdit.mutate(undefined)}>Save changes</Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <>
          {m.subject && <p className="mt-2 text-sm font-medium">{m.subject}</p>}
          <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-muted">{m.body}</p>
          {m.status !== 'sent' && m.issues?.length > 0 && <div className="mt-2"><Issues issues={m.issues} /></div>}
        </>
      )}
      {m.revisions?.length > 0 && (
        <details className="mt-2 text-xs text-muted">
          <summary className="cursor-pointer">Earlier wording ({m.revisions.length})</summary>
          <ol className="mt-1 space-y-2">
            {[...m.revisions].reverse().map((r: any, i: number) => (
              <li key={i} className="rounded border border-line p-2">
                <div>{fmtDateTime(r.at)}{r.subject ? ` · ${r.subject}` : ''}</div>
                <div className="mt-1 whitespace-pre-line">{r.body}</div>
              </li>
            ))}
          </ol>
        </details>
      )}
      {!edit && m.status !== 'sent' && m.status !== 'discarded' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => copyText(full(m))}>
            <Copy className="size-3.5" /> Copy
          </Button>
          <Button size="sm" onClick={() => setEdit({ subject: m.subject ?? '', body: m.body })}>
            <Pencil className="size-3.5" /> Edit
          </Button>
          {m.channel !== 'email' && m.recipient && /^https:\/\//.test(m.recipient) && (
            <Button size="sm" onClick={() => { if (m.channel.startsWith('linkedin') && linkedin.stop()) return; copyText(m.body); window.open(m.recipient, '_blank', 'noopener,noreferrer'); }}>
              <ExternalLink className="size-3.5" /> Copy &amp; open
            </Button>
          )}
          {m.channel === 'email' && gmail && <AttachResume jobId={m.jobId} value={resume} onChange={setPicked} />}
          {m.channel === 'email' && (
            <Button size="sm" variant="primary" disabled={!gmail} title={gmail ? undefined : 'Connect Gmail in Accounts & Integrations first'} loading={startSend.isPending} onClick={() => startSend.mutate(undefined)}>
              <Mail className="size-3.5" /> Review approval &amp; send
            </Button>
          )}
          {!confirming ? (
            <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>I sent it myself</Button>
          ) : (
            <span className="flex items-center gap-2 text-xs">
              Only confirm after you actually sent it.
              <Button size="sm" variant="primary" loading={markSent.isPending} onClick={() => markSent.mutate(undefined)}>Yes, I sent it</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            </span>
          )}
          <Button size="sm" variant="ghost" onClick={() => discard.mutate(undefined)}>Discard</Button>
        </div>
      )}
      {m.channel === 'email' && !gmail && m.status !== 'sent' && m.status !== 'discarded' && <p className="mt-1 text-xs text-muted">Gmail is not connected: copy it into your own email client, then confirm.</p>}
      {preview?.approval && <ApprovalDialog approval={preview.approval} onClose={() => setPreview(null)} onApproved={(token) => send.mutate(token)} />}
    </li>
  );
}

type Ctx = { type: string; channel: string; recruiterId: string; about: string; interviewId: string; extraContext: string };

function MessagesPage() {
  const sp = useSearchParams();
  const meta = useApi<any>(['messages', 'types'], '/messages/types');
  const recs = useApi<any>(['recruiters', 'for-messages'], '/contacts?limit=100');
  const jobs = useApi<any>(['jobs', 'for-messages'], '/jobs?limit=50&sort=score');
  const apps = useApi<any>(['apps', 'for-messages'], '/applications?limit=100');
  const interviews = useApi<any[]>(['interviews'], '/interviews');
  const presetJob = sp.get('jobId');
  const extraJob = useApi<any>(['job', presetJob], presetJob ? `/jobs/${presetJob}` : null);
  // A link can name a contact or application beyond the newest hundred.
  const extraPerson = useApi<any>(['recruiter', sp.get('recruiterId')], sp.get('recruiterId') ? `/contacts/${sp.get('recruiterId')}` : null);
  const extraApp = useApi<any>(['application', sp.get('applicationId')], sp.get('applicationId') ? `/applications/${sp.get('applicationId')}` : null);
  const drafts = useApi<any[]>(['outreach', 'messages'], '/outreach');
  const [ctx, setCtx] = useState<Ctx>({
    type: sp.get('type') ?? 'linkedin_recruiter',
    channel: '',
    recruiterId: sp.get('recruiterId') ?? '',
    about: sp.get('applicationId') ? `app:${sp.get('applicationId')}` : presetJob ? `job:${presetJob}` : '',
    interviewId: sp.get('interviewId') ?? '',
    extraContext: '',
  });
  const [useAi, setUseAi] = useState(true);
  const [result, setResult] = useState<any>(null);
  const [round, setRound] = useState(0);
  const types: any[] = meta.data?.types ?? [];
  const def = types.find((t) => t.key === ctx.type);
  const forInterview = def?.group === 'interview';
  const upcoming = def?.needs.includes('interview_upcoming');
  const [aboutKind, aboutId] = ctx.about.split(':');
  const body = {
    type: ctx.type,
    channel: ctx.channel || undefined,
    recruiterId: ctx.recruiterId || undefined,
    ...(forInterview ? { interviewId: ctx.interviewId || undefined } : { jobId: aboutKind === 'job' ? aboutId : undefined, applicationId: aboutKind === 'app' ? aboutId : undefined }),
    extraContext: ctx.extraContext.trim() || undefined,
  };
  const compose = useAction(() => api<any>('/messages/compose', { body: { ...body, useAi } }), {
    onSuccess: (r) => {
      setResult({ ...r, ctx: body });
      setRound((n) => n + 1);
    },
  });
  const jobOptions = [...(jobs.data?.items ?? [])];
  if (extraJob.data && !jobOptions.some((j) => j._id === extraJob.data._id)) jobOptions.unshift(extraJob.data);
  const withExtra = (xs: any[] | undefined, extra: any) => (extra && !xs?.some((x) => x._id === extra._id) ? [extra, ...(xs ?? [])] : (xs ?? []));
  const people = withExtra(recs.data?.items, extraPerson.data);
  const applications = withExtra(apps.data?.items, extraApp.data);
  const now = Date.now();
  const interviewOptions = (interviews.data ?? []).filter((i) => i.scheduledAt && i.outcome !== 'cancelled' && (upcoming ? +new Date(i.scheduledAt) >= now : +new Date(i.scheduledAt) < now));
  const person = people.find((r: any) => r._id === ctx.recruiterId);
  const fitting: string[] = person ? (meta.data?.forContact?.[person.category] ?? []) : [];
  const mine = (drafts.data ?? []).filter((m: any) => m.messageType && m.status !== 'discarded');
  const pick = (type: string) => {
    setCtx({ ...ctx, type, channel: '' });
    setResult(null);
  };

  if (meta.error) return <ErrorBox error={meta.error} retry={meta.refetch} />;
  return (
    <>
      <PageHeader
        title="Message Generator"
        subtitle="Written only from your confirmed profile, the people and interviews you saved, and the job as published. You send LinkedIn messages yourself; email goes out only after you approve the exact text."
      />
      {meta.isLoading ? (
        <Loading />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <Card title="Type" className="hidden sm:block">
            <div role="radiogroup" aria-label="Message type" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
              {meta.data.groups.map((g: any) => (
                <div key={g.key}>
                  <div className="mb-1 text-xs text-muted">{g.label}</div>
                  {types.filter((t) => t.group === g.key).map((t) => (
                    <button
                      key={t.key}
                      role="radio"
                      aria-checked={ctx.type === t.key}
                      onClick={() => pick(t.key)}
                      className={`block w-full rounded-lg px-2 py-1.5 text-left text-sm ${ctx.type === t.key ? 'bg-brand/15 text-brand-2' : 'hover:bg-panel-2'}`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </Card>
          <Card title={def?.label}>
            <div className="mb-3 sm:hidden">
              <Field label="Type">
                <Select value={ctx.type} onChange={(e) => pick(e.target.value)}>
                  {meta.data.groups.map((g: any) => <optgroup key={g.key} label={g.label}>{types.filter((t) => t.group === g.key).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</optgroup>)}
                </Select>
              </Field>
            </div>
            <p className="text-sm text-muted">{def?.description}</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {forInterview ? (
                <Field label="Interview" hint={upcoming ? 'Interviews still ahead.' : def?.needs.includes('moment') ? 'Or choose a person whose call or reply you logged.' : 'Interviews that have taken place.'}>
                  <Select value={ctx.interviewId} onChange={(e) => setCtx({ ...ctx, interviewId: e.target.value })}>
                    <option value="">{interviewOptions.length ? 'Choose an interview' : upcoming ? 'No interview ahead' : 'No past interview'}</option>
                    {interviewOptions.map((i) => <option key={i._id} value={i._id}>{fmtDateTime(i.scheduledAt)} · {interviewLabel(i.type)}{i.company ? ` · ${i.company}` : ''}</option>)}
                  </Select>
                </Field>
              ) : (
                <Field label="About" hint={def?.needs.includes('job') ? 'Required for this type.' : def?.key === 'follow_up' ? 'An application you marked as sent is enough to follow up on.' : 'Optional.'}>
                  <Select value={ctx.about} onChange={(e) => setCtx({ ...ctx, about: e.target.value })}>
                    <option value="">No specific job</option>
                    {applications.length > 0 && <optgroup label="Your applications">{applications.map((a: any) => <option key={a._id} value={`app:${a._id}`}>{a.title} at {a.company}</option>)}</optgroup>}
                    {jobOptions.length > 0 && <optgroup label="Saved jobs">{jobOptions.map((j: any) => <option key={j._id} value={`job:${j._id}`}>{j.title} at {j.company ?? '?'}</option>)}</optgroup>}
                  </Select>
                </Field>
              )}
              <Field label="Recipient" hint={forInterview ? 'Leave empty to use the interviewer, if they are in your contacts.' : def?.needs.includes('person') ? 'Required for this type.' : 'From your contacts. No names or emails are guessed.'}>
                <Select value={ctx.recruiterId} onChange={(e) => setCtx({ ...ctx, recruiterId: e.target.value })}>
                  <option value="">No specific person</option>
                  {people.map((r: any) => <option key={r._id} value={r._id} disabled={r.status === 'do_not_contact'}>{r.name}{r.company ? ` · ${r.company}` : ''}{r.status === 'do_not_contact' ? ' (do not contact)' : ''}</option>)}
                </Select>
              </Field>
              {(def?.channels.length ?? 1) > 1 && (
                <Field label="Send by">
                  <Select value={ctx.channel || def?.channels[0]} onChange={(e) => setCtx({ ...ctx, channel: e.target.value })}>
                    {def?.channels.map((c: string) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
                  </Select>
                </Field>
              )}
            </div>
            {fitting.length > 0 && !fitting.includes(ctx.type) && !forInterview && (
              <p className="mt-2 text-xs text-muted">
                Often a better fit for {CONTACT_CATEGORY_LABELS[person.category as keyof typeof CONTACT_CATEGORY_LABELS]?.toLowerCase() ?? 'this contact'}:{' '}
                {fitting.map((k, i) => <span key={k}>{i > 0 && ', '}<button className="text-brand-2" onClick={() => pick(k)}>{types.find((t) => t.key === k)?.label.toLowerCase()}</button></span>)}
              </p>
            )}
            <div className="mt-3">
              <Field label={`In your own words${def?.needs.includes('note') ? '' : ' (optional)'}`} hint="Placed in the message exactly as you write it.">
                <Textarea rows={2} maxLength={1000} value={ctx.extraContext} placeholder={def?.noteHint ?? 'Anything to add, e.g. “We met at the design meetup in March.”'} onChange={(e) => setCtx({ ...ctx, extraContext: e.target.value })} />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <Button variant="primary" loading={compose.isPending} onClick={() => compose.mutate(undefined)}>
                <Sparkles className="size-4" /> Write it
              </Button>
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Use an AI model if one is allowed to see your profile
              </label>
            </div>
          </Card>
        </div>
      )}

      {result && (
        <div className="mt-6 space-y-3">
          <h2 className="text-lg font-semibold">{result.purpose}</h2>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge>{CHANNEL_LABEL[result.channel]}</Badge>
            <Badge>{result.generatedBy === 'template' ? 'template' : 'AI draft'}</Badge>
            {result.recipient?.name && <span className="text-muted">to {result.recipient.name}</span>}
            {result.application && <Link href={`/applications/${result.application.id}`} className="text-xs text-brand-2">Filed under {result.application.title} at {result.application.company}</Link>}
          </div>
          {result.aiNote && <Notice>{result.aiNote}</Notice>}
          {result.warnings?.map((w: string) => <Notice key={w} tone="amber">{w}</Notice>)}
          <Notice tone={result.send.via === 'gmail' ? 'brand' : 'amber'}>
            {result.send.via === 'gmail' ? (
              <span className="flex items-center gap-1"><Send className="size-3.5" /> Save a draft below, then use “Review approval &amp; send” to send it from your Gmail to {result.send.to}.</span>
            ) : (
              result.send.reason
            )}
          </Notice>
          <p className="text-xs text-muted">
            Built from: skills {result.used.skills.join(', ') || 'none'} · projects {result.used.projects.join(', ') || 'none'}
            {result.used.achievements.length ? ` · results ${result.used.achievements.join(', ')}` : ''} · links {result.used.links.map((l: any) => l.label).join(', ') || 'none'}
            {result.used.thread ? ` · ${result.used.thread} recorded ${result.used.thread === 1 ? 'message' : 'messages'}` : ''}
          </p>
          <div className="grid gap-4 xl:grid-cols-2">
            {result.variants.map((v: any) => (
              <VariantCard key={`${round}-${v.variant}`} v={v} ctx={result.ctx} result={result} onSaved={() => {}} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-6">
        <Card title="Saved messages">
          {drafts.isLoading ? (
            <Loading />
          ) : !mine.length ? (
            <Empty title="No saved messages yet" body="Save a version above. LinkedIn and platform messages are sent by you; email can be sent from Gmail after your approval." />
          ) : (
            <ul className="space-y-2">{mine.map((m: any) => <DraftRow key={m._id} m={m} types={types} gmail={!!meta.data?.gmailConnected} />)}</ul>
          )}
        </Card>
      </div>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <MessagesPage />
    </Suspense>
  );
}
