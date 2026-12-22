'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ApplySteps } from '@/components/apply-steps';
import { MessageComposer, type ComposerData, type Draft } from '@/components/composer';
import { Button, ErrorBox, Loading, Notice, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { APPLICATION_STATUS_LABELS, fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

type Channel = ComposerData['channel'];

function Stepper({ at }: { at: 1 | 2 | 3 | 4 }) {
  return (
    <ol aria-label="Steps" className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] font-semibold">
      {['Choose channel', 'Edit draft', 'Review & send'].map((label, i) => {
        const n = i + 1;
        return (
          <li key={label} aria-current={at === n ? 'step' : undefined} className={cn('flex items-center gap-2', at === n ? 'text-text' : 'text-soft')}>
            {i > 0 && <span aria-hidden className="h-px w-3 bg-line-strong" />}
            <span className={cn('grid size-6 place-items-center rounded-full text-xs font-bold', at > n ? 'bg-brand-soft text-brand-2' : at === n ? 'bg-brand text-white' : 'bg-line-soft text-soft')}>{at > n ? <Check className="size-3.5" aria-label="done" /> : n}</span>
            <span className={at === n ? undefined : 'max-sm:sr-only'}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ChannelCards({ data, value, onPick }: { data: ComposerData; value: Channel; onPick: (c: Channel) => void }) {
  const e = data.channels.email;
  const cards: Array<{ key: Channel; title: string; text: string }> = [
    { key: 'email', title: data.lead ? 'Email the client' : 'Email the recruiter', text: `${e.from ? `Formal and easy to track. ${e.from === 'post' ? 'The post gives an address.' : 'You have an address in your contacts.'}` : 'No address is known for this job. You can type one.'} ${data.gmail.connected ? 'Goes from your Gmail with your resume.' : 'You send it from your own mail app.'}` },
    { key: 'linkedin', title: 'LinkedIn message', text: `Short note to ${data.channels.linkedin.name ?? 'the poster or recruiter'}. You send it on LinkedIn.` },
    { key: 'portal', title: 'Apply on portal', text: `${data.channels.portal.platform ?? 'The employer’s apply page'}, with your answers prepared. You submit there.` },
  ];
  return (
    <div role="radiogroup" aria-label="How to apply" className="grid gap-3 md:grid-cols-3">
      {cards.map((c) => (
        <button key={c.key} type="button" role="radio" aria-checked={value === c.key} onClick={() => onPick(c.key)} className={cn('rounded-card border-2 bg-panel px-4.5 py-3.5 text-left', value === c.key ? 'border-brand' : 'border-line hover:border-line-strong')}>
          <span className="block text-[15px] font-bold">{c.title}</span>
          <span className="mt-1 block text-[13px] leading-snug text-soft">{c.text}</span>
        </button>
      ))}
    </div>
  );
}

function Apply() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const template = params.get('template');
  const asked = params.get('channel');
  const q = useApi<ComposerData>(['apply', id], `/apply/sessions/${id}/composer`);
  const [picked, setPicked] = useState<Channel | null>(null);
  // Unsaved text stays while the user looks at another channel.
  const [drafts, setDrafts] = useState<{ email?: Draft; linkedin?: Draft }>({});
  const [reviewing, setReviewing] = useState(false);
  const setChannel = useAction((channel: Channel) => api(`/apply/sessions/${id}/channel`, { method: 'PUT', body: { channel } }), { invalidate: [['apply', id]] });
  const abandon = useAction(() => api(`/apply/sessions/${id}/abandon`, { method: 'POST' }), { success: 'Stopped', invalidate: [['apply', id], ['apply-session', id], ['apply-sessions']] });
  if (q.isLoading) return <Loading rows={8} />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} back={{ href: '/applications', label: 'All applications' }} />;
  const data = q.data!;
  const channel = picked ?? (asked === 'email' || asked === 'linkedin' ? asked : data.channel);
  const applied = data.application?.appliedAt;
  return (
    <>
      <div className="mb-5">
        <Link href={`/job/${data.job.id}`} className="inline-block max-w-full break-words text-[13px] font-semibold text-brand-2 hover:underline">← {data.job.title}{data.job.company ? ` · ${data.job.company}` : ''}</Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[30px]">{data.lead ? 'Reply to this lead' : 'Apply'}</h1>
          <Stepper at={applied || (data.lead && data.sent.length) ? 4 : reviewing ? 3 : 2} />
        </div>
      </div>
      <div className="space-y-4">
        {data.application && applied && <Notice>You applied on {fmtDateTime(applied)}. Status: {APPLICATION_STATUS_LABELS[data.application.status as 'applied']}. <Link className="font-semibold underline" href={`/applications/${data.application.id}`}>Open in tracker</Link></Notice>}
        {data.status === 'abandoned' && <Notice tone="amber">This application was stopped. You can still go on with it here.</Notice>}
        <ChannelCards data={data} value={channel} onPick={(c) => { setPicked(c); setChannel.mutate(c); }} />
        {channel === 'portal' ? <ApplySteps id={id} /> : <MessageComposer key={channel} data={data} channel={channel} draft={drafts[channel]} onDraft={(d) => setDrafts((x) => ({ ...x, [channel]: d }))} templateKey={template} onStep={setReviewing} />}
        {!applied && data.status !== 'abandoned' && <div><Button size="sm" variant="ghost" loading={abandon.isPending} onClick={() => abandon.mutate(undefined)}>Stop this application</Button></div>}
      </div>
    </>
  );
}

export default function ApplyPage() {
  return <Suspense fallback={<Loading rows={8} />}><Apply /></Suspense>;
}
