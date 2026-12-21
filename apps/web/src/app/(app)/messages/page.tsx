'use client';

import { Copy, ExternalLink, Mail, Save, Send, Sparkles } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApprovalDialog } from '@/components/approval';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const VARIANT_LABEL: Record<string, string> = { recommended: 'Recommended', formal: 'Formal', concise: 'Concise' };
const CHANNEL_LABEL: Record<string, string> = { email: 'Email', linkedin_message: 'LinkedIn message', linkedin_connection: 'LinkedIn connection note', other: 'Paste on platform' };
const LIMITS: Record<string, number> = { linkedin_connection: 300, linkedin_message: 1900, email: 20000, other: 5000 };

function copyText(text: string) {
  return navigator.clipboard.writeText(text).then(() => toast.success('Copied'));
}

function full(v: { subject?: string | null; body: string }) {
  return v.subject ? `Subject: ${v.subject}\n\n${v.body}` : v.body;
}

function Issues({ issues }: { issues: any[] }) {
  if (!issues?.length) return <p className="text-xs text-green-300">No problems found: every name, link and number comes from your records.</p>;
  return (
    <ul className="space-y-1 text-xs">
      {issues.map((i, k) => (
        <li key={k} className={i.level === 'error' ? 'text-red-300' : 'text-amber-300'}>
          {i.level === 'error' ? 'Must fix: ' : 'Check: '}
          {i.message}
        </li>
      ))}
    </ul>
  );
}

function VariantCard({ v, ctx, result, onSaved }: { v: any; ctx: any; result: any; onSaved: () => void }) {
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
        <Field label="Subject">
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label={`${v.variant} subject`} />
        </Field>
      )}
      <Textarea rows={result.channel === 'linkedin_connection' ? 5 : 12} value={body} onChange={(e) => setBody(e.target.value)} aria-label={`${v.variant} message`} />
      <div className={`mt-1 text-right text-xs ${body.length > limit ? 'text-red-300' : 'text-muted'}`}>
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
  const t = types.find((x) => x.key === m.messageType);
  const inv = [['outreach', 'messages']];
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const markSent = useAction(
    async () => {
      if (m.status !== 'approved') await api(`/outreach/${m._id}`, { method: 'PATCH', body: { status: 'approved' } });
      return api(`/outreach/${m._id}/mark-sent`, { method: 'POST' });
    },
    { invalidate: inv, success: 'Recorded as sent by you; follow-up set for 7 days', onSuccess: () => setConfirming(false) },
  );
  const discard = useAction(() => api(`/outreach/${m._id}`, { method: 'DELETE' }), { invalidate: inv, success: 'Discarded' });
  const startSend = useAction(() => api<any>(`/messages/drafts/${m._id}/send-email`, { body: { attachResume: m.messageType === 'recruiter_email' } }), {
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
        {t && <Badge tone="brand">{t.letter}</Badge>}
        <span className="font-medium">{t?.label ?? m.purpose ?? 'Message'}</span>
        {m.variant && <Badge>{VARIANT_LABEL[m.variant] ?? m.variant}</Badge>}
        <Badge>{CHANNEL_LABEL[m.channel] ?? m.channel}</Badge>
        <Badge tone={tone as any}>{m.status}{m.sentVia ? ` · ${m.sentVia === 'gmail' ? 'via Gmail' : 'by you'}` : ''}</Badge>
        {m.recipientName && <span className="text-xs text-muted">to {m.recipientName}</span>}
        <span className="ml-auto text-xs text-muted">{fmtDateTime(m.sentAt ?? m.createdAt)}</span>
      </div>
      {m.subject && <p className="mt-2 text-sm font-medium">{m.subject}</p>}
      <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-muted">{m.body}</p>
      {m.status !== 'sent' && m.status !== 'discarded' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => copyText(full(m))}>
            <Copy className="size-3.5" /> Copy
          </Button>
          {m.channel !== 'email' && m.recipient && /^https:\/\//.test(m.recipient) && (
            <Button size="sm" onClick={() => { copyText(m.body); window.open(m.recipient, '_blank', 'noopener,noreferrer'); }}>
              <ExternalLink className="size-3.5" /> Copy &amp; open
            </Button>
          )}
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

function MessagesPage() {
  const sp = useSearchParams();
  const meta = useApi<any>(['messages', 'types'], '/messages/types');
  const recs = useApi<any>(['recruiters', 'for-messages'], '/recruiters?limit=100');
  const jobs = useApi<any>(['jobs', 'for-messages'], '/jobs?limit=50&sort=score');
  const presetJob = sp.get('jobId');
  const extraJob = useApi<any>(['job', presetJob], presetJob ? `/jobs/${presetJob}` : null);
  const drafts = useApi<any[]>(['outreach', 'messages'], '/outreach');
  const [ctx, setCtx] = useState({ type: sp.get('type') ?? 'linkedin_recruiter', channel: '', recruiterId: sp.get('recruiterId') ?? '', jobId: presetJob ?? '', extraContext: '' });
  const [useAi, setUseAi] = useState(true);
  const [result, setResult] = useState<any>(null);
  const [round, setRound] = useState(0);
  const types: any[] = meta.data?.types ?? [];
  const def = types.find((t) => t.key === ctx.type);
  const body = { type: ctx.type, channel: ctx.channel || undefined, recruiterId: ctx.recruiterId || undefined, jobId: ctx.jobId || undefined, extraContext: ctx.extraContext || undefined };
  const compose = useAction(() => api<any>('/messages/compose', { body: { ...body, useAi } }), {
    onSuccess: (r) => {
      setResult({ ...r, ctx: body });
      setRound((n) => n + 1);
    },
  });
  const jobOptions = [...(jobs.data?.items ?? [])];
  if (extraJob.data && !jobOptions.some((j) => j._id === extraJob.data._id)) jobOptions.unshift(extraJob.data);
  const mine = (drafts.data ?? []).filter((m: any) => m.messageType && m.status !== 'discarded');

  if (meta.error) return <ErrorBox error={meta.error} retry={meta.refetch} />;
  return (
    <>
      <PageHeader
        title="Message Generator"
        subtitle="Eight message types, three versions each, written only from your verified profile, the people you saved and the job as published. CareerOS never sends LinkedIn messages; email goes through Gmail only after you approve the exact message."
      />
      {meta.isLoading ? (
        <Loading />
      ) : (
        <Card title="What to write">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label="Message type">
            {types.map((t) => (
              <button
                key={t.key}
                role="radio"
                aria-checked={ctx.type === t.key}
                onClick={() => setCtx({ ...ctx, type: t.key, channel: '' })}
                className={`rounded-lg border p-3 text-left transition ${ctx.type === t.key ? 'border-brand bg-brand/10' : 'border-line hover:border-brand/40'}`}
              >
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span className="grid size-6 place-items-center rounded bg-panel-2 text-xs">{t.letter}</span>
                  {t.label}
                </div>
                <p className="mt-1 text-xs text-muted">{t.description}</p>
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <Field label="Channel">
              <Select value={ctx.channel || def?.channels[0]} onChange={(e) => setCtx({ ...ctx, channel: e.target.value })} disabled={(def?.channels.length ?? 1) < 2}>
                {def?.channels.map((c: string) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
              </Select>
            </Field>
            <Field label="Recipient" hint="From your Recruiter CRM. No names or emails are guessed.">
              <Select value={ctx.recruiterId} onChange={(e) => setCtx({ ...ctx, recruiterId: e.target.value })}>
                <option value="">No specific person</option>
                {recs.data?.items?.map((r: any) => <option key={r._id} value={r._id} disabled={r.status === 'do_not_contact'}>{r.name}{r.company ? ` · ${r.company}` : ''}{r.status === 'do_not_contact' ? ' (do not contact)' : ''}</option>)}
              </Select>
            </Field>
            <Field label="Job" hint={def?.needs.includes('job') ? 'Required for this type.' : 'Optional.'}>
              <Select value={ctx.jobId} onChange={(e) => setCtx({ ...ctx, jobId: e.target.value })}>
                <option value="">No specific job</option>
                {jobOptions.map((j: any) => <option key={j._id} value={j._id}>{j.title} @ {j.company ?? '?'}</option>)}
              </Select>
            </Field>
          </div>
          <div className="mt-3">
            <Field label="Anything to add (optional)" hint="Your own words, e.g. how you know them. Used as-is, never embellished.">
              <Textarea rows={2} maxLength={1000} value={ctx.extraContext} onChange={(e) => setCtx({ ...ctx, extraContext: e.target.value })} />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Use an AI model if one is allowed to see your profile
            </label>
            <Button variant="primary" loading={compose.isPending} onClick={() => compose.mutate(undefined)}>
              <Sparkles className="size-4" /> Write 3 versions
            </Button>
          </div>
        </Card>
      )}

      {result && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="brand">{result.type.letter}</Badge>
            <span className="font-medium">{result.type.label}</span>
            <Badge>{CHANNEL_LABEL[result.channel]}</Badge>
            <Badge>{result.generatedBy === 'template' ? 'template' : 'AI draft'}</Badge>
            {result.recipient?.name && <span className="text-muted">to {result.recipient.name}</span>}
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
            Built from: skills {result.used.skills.join(', ') || 'none'} · projects {result.used.projects.join(', ') || 'none'} · links {result.used.links.map((l: any) => l.label).join(', ') || 'none'}
            {result.used.thread ? ` · ${result.used.thread} recorded messages` : ''}
          </p>
          <div className="grid gap-4 lg:grid-cols-3">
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
