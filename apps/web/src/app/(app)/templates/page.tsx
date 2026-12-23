'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState } from 'react';
import { JobPicker } from '@/components/job-picker';
import type { Template } from '@/components/template-picker';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Split, Textarea, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { CHANNEL_LABEL } from '@/lib/channels';
import { useAction, useApi } from '@/lib/hooks';

interface Data { templates: Template[]; placeholders: Array<{ label: string; from: string }>; limits: Record<string, number>; rateFrom: number }
type Form = Pick<Template, 'name' | 'channel' | 'whenToUse' | 'subject' | 'body'> & { key?: string; copiedFrom?: string | null };

const used = (t: Template) => (t.used.sent ? `Used ${t.used.sent} time${t.used.sent > 1 ? 's' : ''}` : 'Not used yet');
/** A percentage only when enough messages went out; the plain counts before that. */
const rate = (t: Template) => (t.used.rate !== null ? `${t.used.rate}%` : t.used.sent ? `${t.used.replied} of ${t.used.sent}` : '—');

function Editor({ start, data, onClose, onSaved }: { start: Form; data: Data; onClose: () => void; onSaved: (key: string) => void }) {
  const [f, setF] = useState(start);
  const box = useRef<HTMLTextAreaElement>(null);
  const save = useAction(() => {
    const body = { name: f.name, channel: f.channel, whenToUse: f.whenToUse, subject: f.channel === 'email' ? f.subject : null, body: f.body };
    return f.key ? api<{ key: string }>(`/templates/${f.key}`, { method: 'PATCH', body }) : api<{ key: string }>('/templates', { body: { ...body, ...(f.copiedFrom ? { copiedFrom: f.copiedFrom } : {}) } });
  }, { success: 'Template saved', invalidate: [['templates']], onSuccess: (r) => onSaved(r.key) });
  const put = (label: string) => {
    const el = box.current;
    const at = el?.selectionStart ?? f.body.length;
    setF({ ...f, body: `${f.body.slice(0, at)}[${label}]${f.body.slice(el?.selectionEnd ?? at)}` });
    el?.focus();
  };
  const limit = data.limits[f.channel] ?? 5000;
  return (
    <Modal open onClose={onClose} wide title={f.key ? 'Edit template' : 'New template'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><Input required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Channel"><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{['email', 'linkedin_message', 'linkedin_connection', 'whatsapp', 'other'].map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}</Select></Field>
        </div>
        <Field label="When to use" hint="optional"><Input maxLength={300} value={f.whenToUse} onChange={(e) => setF({ ...f, whenToUse: e.target.value })} /></Field>
        {f.channel === 'email' && <Field label="Subject"><Input required maxLength={300} value={f.subject ?? ''} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>}
        <Field label="Text"><Textarea ref={box} required rows={12} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted"><span>CareerOS fills these from your records. Press one to add it to the text.</span><span className={cn('tabular-nums', f.body.length > limit && 'text-accent')}>{f.body.length} / {limit}</span></div>
        <div className="flex flex-wrap gap-1.5">{data.placeholders.map((p) => <button key={p.label} type="button" title={p.from} onClick={() => put(p.label)} className="rounded-full border border-line-strong px-2.5 py-1 text-xs font-medium hover:bg-panel-2">[{p.label}]</button>)}</div>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={save.isPending} disabled={f.body.length > limit}>Save template</Button></div>
      </form>
    </Modal>
  );
}

function Templates() {
  const router = useRouter();
  const params = useSearchParams();
  const chosen = params.get('open');
  const q = useApi<Data>(['templates'], '/templates');
  const [form, setForm] = useState<Form | null>(null);
  const [picking, setPicking] = useState(false);
  const [ask, setAsk] = useState(false);
  const go = (key?: string) => router.replace(`/templates${key ? `?open=${key}` : ''}`, { scroll: false });
  const remove = useAction((key: string) => api(`/templates/${key}`, { method: 'DELETE' }), { success: 'Template deleted', invalidate: [['templates']], onSuccess: () => { setAsk(false); go(); } });
  const list = q.data?.templates ?? [];
  const t = list.find((x) => x.key === chosen) ?? list[0];
  return (
    <>
      <PageHeader
        title="Message templates"
        subtitle="CareerOS fills the [brackets] from the job and your profile, then you edit. Reply rates update as you use them."
        actions={<Button variant="primary" disabled={!q.data} onClick={() => setForm({ name: '', channel: 'email', whenToUse: '', subject: '', body: '' })}><Plus className="size-4" /> New template</Button>}
      />
      {q.isLoading ? <Loading rows={6} /> : q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : t && (
        <Split
          open={!!chosen} onBack={() => go()} back="All templates"
          list={
            <ul className="rounded-card border border-line bg-panel p-2">
              {list.map((x) => (
                <li key={x.key}><button type="button" aria-current={x.key === t.key || undefined} onClick={() => go(x.key)} className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left', x.key === t.key ? 'bg-brand-soft' : 'hover:bg-panel-2')}>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{x.name}</span><span className="block truncate text-xs text-muted">{used(x)}{x.builtIn ? '' : ' · yours'}</span></span>
                  <span className="shrink-0 text-[13px] font-bold tabular-nums text-brand-2" title={x.used.sent ? `${x.used.replied} of ${x.used.sent} were answered` : undefined}>{rate(x)}</span>
                </button></li>
              ))}
            </ul>
          }
          detail={
            <Card>
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <h2 className="min-w-0 break-words text-xl font-bold">{t.name}</h2>
                <div className="flex flex-wrap gap-1.5"><Badge>{CHANNEL_LABEL[t.channel] ?? t.channel}</Badge>{t.used.rate !== null ? <Badge tone="green">{t.used.rate}% reply rate ({t.used.sent} sent)</Badge> : t.used.sent > 0 && <Badge title={`A percentage shows from ${q.data!.rateFrom} sent messages`}>{t.used.replied} of {t.used.sent} answered</Badge>}</div>
              </div>
              {t.whenToUse && <p className="mb-3.5 rounded-xl bg-panel-2 px-3.5 py-3 text-[13px]"><b>When to use:</b> {t.whenToUse}</p>}
              {t.subject && <p className="mb-3 break-words text-sm"><span className="text-soft">Subject · </span><b>{t.subject}</b></p>}
              <div className="whitespace-pre-wrap break-words rounded-xl border border-line-strong px-4 py-3.5 text-sm leading-relaxed">{t.body}</div>
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <Button onClick={() => setForm({ ...t, key: undefined, name: `${t.name} (copy)`.slice(0, 80), copiedFrom: t.copiedFrom ?? t.key })}>Duplicate</Button>
                <Button onClick={() => setForm(t.builtIn ? { ...t, key: undefined, name: `My ${t.name}`.slice(0, 80), copiedFrom: t.key } : t)}>Edit</Button>
                {!t.builtIn && <Button variant="ghost" aria-label="Delete template" onClick={() => setAsk(true)}><Trash2 className="size-4" /></Button>}
                <span className="flex-1" />
                <Button variant="primary" onClick={() => setPicking(true)}>Use for a job</Button>
              </div>
              {t.builtIn && <p className="mt-3 text-xs text-muted">This one comes with CareerOS. Editing it saves your own version beside it.</p>}
            </Card>
          }
        />
      )}
      {form && q.data && <Editor start={form} data={q.data} onClose={() => setForm(null)} onSaved={(key) => { setForm(null); go(key); }} />}
      {picking && t && <JobPicker title={`Use “${t.name}” for a job`} hint="The text opens on the Apply page, filled in for that job. Nothing is sent." onClose={() => setPicking(false)} onPick={(id) => router.push(`/apply?jobId=${id}&template=${t.key}&channel=${t.channel === 'email' ? 'email' : 'linkedin'}`)} />}
      {ask && t && (
        <Modal open onClose={() => setAsk(false)} title="Delete this template?">
          <p className="text-sm text-soft">“{t.name}” is removed from the list. Messages you sent with it stay in your history.</p>
          <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setAsk(false)}>Keep it</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(t.key)}>Delete</Button></div>
        </Modal>
      )}
    </>
  );
}

export default function TemplatesPage() {
  return <Suspense fallback={<Loading rows={6} />}><Templates /></Suspense>;
}
