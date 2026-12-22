'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { InterviewForm } from '@/components/interview-form';
import { InterviewMessages } from '@/components/interview-messages';
import { Round, RoundList, StartRound, scoreTone } from '@/components/practice';
import { Badge, Button, Card, Empty, ErrorBox, Loading, PageHeader, Select, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { INTERVIEW_STAGE_LABELS, fmtDateTime, interviewLabel } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

function Practice({ first, jobId }: { first: string | null; jobId?: string }) {
  const preps = useApi<any[]>(['preps'], '/interviews/preps');
  const weak = useApi<any[]>(['weak-areas'], '/interviews/weak-areas');
  const [open, setOpen] = useState<string | null>(first);
  if (open) return <Round id={open} onBack={() => setOpen(null)} />;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <Card title="New round"><StartRound jobId={jobId} onStart={setOpen} /></Card>
      <Card title="Your rounds" className="min-w-0">
        {preps.isLoading ? <Loading /> : preps.isError ? <ErrorBox error={preps.error} retry={() => preps.refetch()} /> : preps.data!.length ? <RoundList rounds={preps.data!} onOpen={setOpen} /> : <p className="text-sm text-muted">None yet.</p>}
      </Card>
      <Card title="Practise most">
        {weak.data?.length ? <ul className="space-y-1.5 text-sm">{weak.data.slice(0, 12).map((w) => <li key={w.topic} className="flex justify-between gap-2"><span>{w.topic}<span className="ml-1.5 text-xs text-muted">{w.answered} {w.answered === 1 ? 'answer' : 'answers'}</span></span><Badge tone={scoreTone(w.avgScore)}>{w.avgScore}</Badge></li>)}</ul> : <p className="text-sm text-muted">Answer some questions to see your weakest topics.</p>}
      </Card>
    </div>
  );
}

function Schedule({ applicationId }: { applicationId?: string }) {
  const list = useApi<any[]>(['interviews'], '/interviews');
  const [open, setOpen] = useState(!!applicationId);
  const outcome = useAction(({ id, outcome }: { id: string; outcome: string }) => api(`/interviews/${id}`, { method: 'PATCH', body: { outcome } }), { invalidate: [['interviews'], ['dashboard'], ['app-board']] });
  return (
    <>
      <Card title="Interviews" actions={<Button size="sm" variant="primary" onClick={() => setOpen(true)}><Plus className="size-3.5" /> Schedule</Button>}>
        {list.isLoading ? <Loading /> : list.isError ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : list.data!.length ? (
          <ul className="divide-y divide-line">
            {list.data!.map((i) => (
              <li key={i._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-64">
                  <Link href={`/interviews/${i._id}`} className="font-medium hover:text-brand-2">{[i.title, i.company].filter(Boolean).join(' at ') || 'Interview'}</Link>
                  <div className="text-xs text-muted">{fmtDateTime(i.scheduledAt)} · {interviewLabel(i.type)}{i.stage ? `, ${INTERVIEW_STAGE_LABELS[i.stage as keyof typeof INTERVIEW_STAGE_LABELS].toLowerCase()}` : ''}{i.interviewers ? ` · with ${i.interviewers}` : ''}{i.meetingUrl && <a className="ml-2 text-brand-2" href={i.meetingUrl} target="_blank" rel="noopener noreferrer">join ↗</a>}</div>
                </div>
                <InterviewMessages i={i} />
                <Select aria-label="Outcome" className="h-8 w-32 text-xs" value={i.outcome} onChange={(e) => outcome.mutate({ id: i._id, outcome: e.target.value })}>{['pending', 'passed', 'failed', 'cancelled'].map((o) => <option key={o}>{o}</option>)}</Select>
              </li>
            ))}
          </ul>
        ) : <Empty title="No interviews scheduled" body="Schedule one from an application; it moves the application to Interview." />}
      </Card>
      {open && <InterviewForm applicationId={applicationId} onClose={() => setOpen(false)} />}
    </>
  );
}

function InterviewsInner() {
  const params = useSearchParams();
  const applicationId = params.get('applicationId') ?? undefined;
  const [tab, setTab] = useState<'practice' | 'schedule'>(applicationId || params.get('tab') === 'schedule' ? 'schedule' : 'practice');
  return (
    <>
      <PageHeader title="Interview Prep" subtitle="Practice works offline for any profession. An AI provider, when you allow one, adds job-specific questions and coaching." actions={<Tabs value={tab} onChange={setTab} items={[{ value: 'practice', label: 'Practice' }, { value: 'schedule', label: 'Scheduled interviews' }]} />} />
      {tab === 'practice' ? <Practice first={params.get('round')} jobId={params.get('jobId') ?? undefined} /> : <Schedule applicationId={applicationId} />}
    </>
  );
}

export default function InterviewsPage() {
  return (
    <Suspense>
      <InterviewsInner />
    </Suspense>
  );
}
