'use client';

import { Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { InterviewForm } from '@/components/interview-form';
import { InterviewMessages } from '@/components/interview-messages';
import { InterviewPack } from '@/components/interview-pack';
import { Round, RoundList, StartRound, scoreTone } from '@/components/practice';
import { Badge, Button, Card, Empty, ErrorBox, Loading, PageHeader, Select, Tabs, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { INTERVIEW_STAGE_LABELS, dayIn, fmtDateTime, fmtTime, interviewLabel, interviewName, localDay, timeZone } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

/** "Today 11:30", "Tomorrow 11:30", "Tue 29 Dec" */
function whenOf(at?: string | null): string {
  if (!at) return 'No date yet';
  const day = dayIn(timeZone(), at);
  if (day === localDay()) return `Today ${fmtTime(at)}`;
  if (day === localDay(1)) return `Tomorrow ${fmtTime(at)}`;
  return new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: timeZone() });
}
const placeOf = (i: any) => (i.type === 'phone' ? 'Phone' : i.type === 'hr' ? 'HR' : i.meetingUrl ? 'Video' : i.type === 'onsite' || i.location ? 'On-site' : interviewLabel(i.type));
const stageOf = (i: any) => (i.round?.n > 1 && !i.stage ? `Round ${i.round.n}` : i.stage ? INTERVIEW_STAGE_LABELS[i.stage as keyof typeof INTERVIEW_STAGE_LABELS] : interviewName(i.type));

function InterviewCard({ i, first, active, onOpen }: { i: any; first: boolean; active: boolean; onOpen: () => void }) {
  const under = [i.title, i.round?.of ? `round ${i.round.n} of ${i.round.of}` : i.round?.n > 1 && i.stage ? `round ${i.round.n}` : null, i.location && !i.meetingUrl ? i.location : null].filter(Boolean).join(' · ');
  const past = i.scheduledAt && new Date(i.scheduledAt) < new Date();
  return (
    <button type="button" aria-pressed={active} onClick={onOpen} className={cn('flex min-w-0 flex-col justify-start rounded-card border bg-panel px-4.5 py-4 text-left', active ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-brand/50')}>
      <span className="sr-only">Open the interview with {i.company ?? i.title ?? 'no name'}</span>
      <span className="flex flex-wrap gap-2"><Badge tone={past ? 'amber' : first ? 'green' : 'default'}>{whenOf(i.scheduledAt)}</Badge><Badge>{placeOf(i)}</Badge>{past && <Badge>How did it go?</Badge>}</span>
      <span className="mt-2.5 block break-words text-[15px] font-semibold">{[i.company ?? 'Interview', stageOf(i)].join(' · ')}</span>
      <span className="mt-0.5 block break-words text-xs text-muted">{under || 'No role set'}</span>
      {i.round?.feedbackFrom && <span className="mt-0.5 block text-xs text-muted">Feedback from round {i.round.feedbackFrom.n} logged</span>}
    </button>
  );
}

/** Interviews that are over, with their outcome. */
function Earlier({ list, open, onOpen }: { list: any[]; open: boolean; onOpen: (id: string) => void }) {
  const outcome = useAction(({ id, outcome }: { id: string; outcome: string }) => api(`/interviews/${id}`, { method: 'PATCH', body: { outcome } }), { invalidate: [['interviews'], ['interview'], ['dashboard'], ['app-board']] });
  return (
    <details open={open} className="rounded-card border border-line bg-panel px-5 py-4">
      <summary className="cursor-pointer text-sm font-semibold">All interviews ({list.length})</summary>
      <ul className="mt-2 divide-y divide-line-soft">
        {list.map((i) => (
          <li key={i._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
            <div className="min-w-0 flex-1 basis-64">
              <button type="button" onClick={() => onOpen(i._id)} className="break-words text-left font-semibold hover:text-brand-2">{[i.title, i.company].filter(Boolean).join(' at ') || 'Interview'}</button>
              <div className="text-xs text-muted">{i.scheduledAt ? fmtDateTime(i.scheduledAt) : 'No date yet'} · {interviewLabel(i.type)}{i.stage ? `, ${INTERVIEW_STAGE_LABELS[i.stage as keyof typeof INTERVIEW_STAGE_LABELS].toLowerCase()}` : ''}{i.interviewers ? ` · with ${i.interviewers}` : ''}{i.meetingUrl && <a className="ml-2 text-brand-2" href={i.meetingUrl} target="_blank" rel="noopener noreferrer">join ↗</a>}</div>
            </div>
            <InterviewMessages i={i} />
            <Select aria-label={`Outcome of ${[i.title, i.company].filter(Boolean).join(' at ') || 'the interview'}`} className="h-8.5 w-32 text-xs" value={i.outcome} onChange={(e) => outcome.mutate({ id: i._id, outcome: e.target.value })}>{['pending', 'passed', 'failed', 'cancelled'].map((o) => <option key={o} value={o}>{o.charAt(0).toUpperCase() + o.slice(1)}</option>)}</Select>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Mock({ round, setRound, jobId }: { round: string | null; setRound: (id: string | null) => void; jobId?: string }) {
  const preps = useApi<any[]>(['preps'], '/interviews/preps');
  const weak = useApi<any[]>(['weak-areas'], '/interviews/weak-areas');
  if (round) return <Round key={round} id={round} onBack={() => setRound(null)} />;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <Card title="New round"><StartRound jobId={jobId} onStart={setRound} /></Card>
      <Card title="Your rounds" className="min-w-0">
        {preps.isLoading ? <Loading /> : preps.isError ? <ErrorBox error={preps.error} retry={() => preps.refetch()} /> : preps.data!.length ? <RoundList rounds={preps.data!} onOpen={setRound} /> : <p className="text-sm text-soft">None yet.</p>}
      </Card>
      <Card title="Practise most">
        {weak.data?.length ? <ul className="space-y-1.5 text-sm">{weak.data.slice(0, 12).map((w) => <li key={w.topic} className="flex justify-between gap-2"><span>{w.topic}<span className="ml-1.5 text-xs text-muted">{w.answered} {w.answered === 1 ? 'answer' : 'answers'}</span></span><Badge tone={scoreTone(w.avgScore)}>{w.avgScore}</Badge></li>)}</ul> : <p className="text-sm text-soft">Answer some questions to see your weakest topics.</p>}
      </Card>
    </div>
  );
}

function Coach() {
  const params = useSearchParams();
  const router = useRouter();
  const applicationId = params.get('applicationId') ?? undefined;
  const list = useApi<any[]>(['interviews'], '/interviews');
  const chosen = params.get('open');
  const [adding, setAdding] = useState(!!applicationId);
  const [tab, setTab] = useState<'pack' | 'mock'>(params.get('round') || params.get('jobId') || params.get('tab') === 'mock' ? 'mock' : 'pack');
  const [round, setRound] = useState<string | null>(params.get('round'));
  useEffect(() => { if (params.get('tab') === 'mock') setTab('mock'); }, [params]);
  const all = list.data ?? [];
  const time = (i: any) => (i.scheduledAt ? +new Date(i.scheduledAt) : Infinity);
  const now = Date.now();
  const pending = all.filter((i) => i.outcome === 'pending');
  // The next ones first; then those that happened and wait for a result.
  const next = pending.filter((i) => time(i) >= now - 2 * 3600_000).sort((a, b) => time(a) - time(b));
  const waiting = pending.filter((i) => !next.includes(i)).sort((a, b) => time(b) - time(a));
  const cards = [...next, ...waiting].slice(0, 6);
  const active = all.find((i) => i._id === chosen) ?? cards[0] ?? all[0];
  const open = (id: string) => { setTab('pack'); router.replace(`/interviews?open=${id}`, { scroll: false }); };
  const toRound = (id: string) => { setRound(id); setTab('mock'); };
  return (
    <>
      <PageHeader title="Interview coach" subtitle="Prep packs for each interview and practice rounds with feedback, for any profession." actions={<Button onClick={() => setAdding(true)}><Plus className="size-4" /> Log an interview</Button>} />
      <div className="space-y-5">
        {cards.length > 0 && <section aria-label="Next interviews" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{cards.map((i) => <InterviewCard key={i._id} i={i} first={i === next[0]} active={tab === 'pack' && i._id === active?._id} onOpen={() => open(i._id)} />)}</section>}
        <Tabs label="Mode" value={tab} onChange={(t) => { setTab(t); if (t === 'mock') setRound(null); }} items={[{ value: 'pack', label: active?.company ? `Prep pack · ${active.company}` : 'Prep pack' }, { value: 'mock', label: 'Mock interview' }]} />
        {tab === 'mock' ? <Mock round={round} setRound={setRound} jobId={params.get('jobId') ?? undefined} />
          : list.isLoading ? <Loading rows={5} />
          : list.isError ? <ErrorBox error={list.error} retry={() => list.refetch()} />
          : active ? <InterviewPack key={active._id} id={active._id} onRound={toRound} onRemoved={() => router.replace('/interviews')} />
          : <Empty title="No interviews yet" body="Log one from an application, and it moves to Interview. You can practise without one, too." action={<Button variant="primary" onClick={() => setAdding(true)}>Log an interview</Button>} />}
        {tab === 'pack' && all.length > 0 && <Earlier list={all} open={params.get('tab') === 'schedule'} onOpen={open} />}
      </div>
      {adding && <InterviewForm applicationId={applicationId} onSaved={(id) => open(id)} onClose={() => setAdding(false)} />}
    </>
  );
}

export default function InterviewsPage() {
  return <Suspense><Coach /></Suspense>;
}
