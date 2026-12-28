'use client';

import { ExternalLink, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { EmployerWords, InjectionWarning, JobApproach, ListingQuality, ReadByAi, Requirements, ScoreBreakdown, WhoToContact, useInsights } from '@/components/job-insights';
import { MergedNotice, OriginBadge, PublisherActions, RiskCard, SeenCard, WrongDetail } from '@/components/job-post';
import { KnownFacts, MODE, RiskBadge, TYPE } from '@/components/post-parts';
import { ProjectsForJob } from '@/components/portfolio-health';
import { Badge, Button, Card, ErrorBox, Initials, LinkButton, Loading, MatchRing, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { LETTER_TONES, APPLICATION_STATUS_LABELS, fmtDate } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';
import { ResumeForJob } from '@/components/resume/connections';
import { age, applyHref } from '@/lib/lanes';

/** The short version: how strong the match is, the skills you have and the ones to address. */
function MatchCard({ job }: { job: any }) {
  const q = useInsights(job._id);
  const r = job.match?.result;
  if (!r) return null;
  const rows = (q.data?.requirements ?? []).filter((x) => x.need === 'required');
  const met = rows.filter((x) => x.state === 'yes').length;
  const word = job.match.score == null ? 'Too little for a number' : job.match.score >= 75 ? 'Strong match' : job.match.score >= 50 ? 'Partial match' : 'Low match';
  const have = [...(r.matchedSkills ?? []), ...(r.matchedPreferredSkills ?? [])];
  const gaps = r.missingSkills ?? [];
  return (
    <Card>
      <div className="flex items-center gap-4">
        <MatchRing score={job.match.score} size={72} />
        <div className="min-w-0"><h2 className="text-[17px] font-bold">{word}</h2><p className="text-[13px] text-muted">{rows.length ? `${met} of ${rows.length} must-haves met. ` : ''}{r.locationCompatibility}</p></div>
      </div>
      {r.known && <div className="mt-3"><KnownFacts known={r.known} /></div>}
      {have.length > 0 && <><div className="mb-1.5 mt-4 text-[13px] font-semibold text-muted">Skills you have</div><div className="flex flex-wrap gap-1.5">{have.map((s: string) => <Badge key={s} tone="green">{s}</Badge>)}</div></>}
      {gaps.length > 0 && <><div className="mb-1.5 mt-3.5 text-[13px] font-semibold text-muted">Gaps to address</div><div className="flex flex-wrap gap-1.5">{gaps.map((s: string) => <Badge key={s} tone="amber">{s}</Badge>)}</div></>}
      {q.data?.strategy.headline && <p className="mt-4 rounded-btn bg-panel-2 p-3.5 text-sm">{q.data.strategy.headline}{q.data.strategy.steps[0] ? ` ${q.data.strategy.steps[0].text}` : ''}</p>}
    </Card>
  );
}

export default function JobDetail() {
  const tierLabel = useLocationLabels();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const job = useApi<any>(['job', id], `/jobs/${id}`);
  const [tone, setTone] = useState('professional');
  const inv = [['job', id], ['jobs']];
  const explain = useAction(() => api(`/job-matches/${id}/explain`, { method: 'POST' }), { invalidate: inv, success: 'Explanation written' });
  const track = useAction((force: boolean) => api(`/applications/from-job/${id}${force ? '?force=true' : ''}`, { method: 'POST' }), { success: 'Added to Applications', invalidate: inv, onSuccess: (a: any) => router.push(`/applications/${a._id}`) });
  const cover = useAction(() => api('/application-documents/cover-letter', { body: { jobId: id, tone } }), { success: 'Cover letter draft created', onSuccess: (d: any) => router.push(`/resume-studio?doc=${d._id}`) });
  const answers = useAction(() => api('/application-documents/answers', { body: { jobId: id, tone } }), { success: 'Answers drafted', onSuccess: (d: any) => router.push(`/resume-studio?doc=${d._id}`) });
  const change = useAction((body: Record<string, unknown>) => api(`/jobs/${id}`, { method: 'PATCH', body }), { invalidate: inv, success: 'Saved' });
  const gone = useAction(() => api(`/jobs/${id}?forever=true`, { method: 'DELETE' }), { invalidate: [['jobs'], ['research']], success: 'Deleted', onSuccess: () => router.push('/jobs') });
  if (job.isLoading) return <Loading rows={6} />;
  if (job.isError) return <ErrorBox error={job.error} retry={() => job.refetch()} back={{ href: '/jobs', label: 'All jobs' }} />;
  const j = job.data;
  const years = j.requirements?.minYears != null ? `${j.requirements.minYears}${j.requirements.maxYears ? `–${j.requirements.maxYears}` : '+'} years` : null;
  const lead = j.kind === 'hiring_post' || j.kind === 'freelance';
  const others = [...new Set<string>((j.sources ?? []).slice(1).map((s: any) => s.source))];
  return (
    <>
      <Link href="/jobs" className="mb-3 inline-block text-[13px] font-semibold text-brand-2 hover:underline">← Back to Job research</Link>
      <section className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-4 rounded-card border border-line bg-panel px-5 py-5">
        <Initials name={j.company ?? j.authorName ?? j.title} size="lg" />
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="break-words text-[23px] font-bold leading-tight sm:text-[26px]">{j.title}</h1>
          <p className="mt-1 text-sm text-soft">{[j.company ?? 'Company not given', j.location ?? tierLabel[j.locationTier as number] ?? 'Place not given', MODE[j.workMode]].filter(Boolean).join(' · ')}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <OriginBadge origin={j.origin} />
            {j.riskLevel && j.riskLevel !== 'low' && <RiskBadge level={j.riskLevel} />}
            {j.duration && <Badge>{j.duration}</Badge>}
            {(j.salaryText || j.budget) ? <Badge>{j.salaryText || j.budget}</Badge> : <Badge>Pay not stated</Badge>}
            {years && <Badge>{years}</Badge>}
            {j.employmentType && j.employmentType !== 'unknown' && <Badge>{TYPE[j.employmentType] ?? j.employmentType}</Badge>}
            <Badge title={`First seen ${fmtDate(j.firstSeenAt)}`}>{j.postedAt ? `Posted ${age(j)}` : `Post date not given, ${age(j)}`} on {j.sourceLabel ?? j.source}</Badge>
            {others.length > 0 && <Badge>Also on {others.join(', ')}</Badge>}
            {j.status !== 'active' && <Badge tone="amber">{j.status}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button loading={change.isPending && 'hidden' in (change.variables ?? {})} onClick={() => change.mutate({ hidden: !j.hidden })}>{j.hidden ? 'Show in lists again' : 'Not interested'}</Button>
          <Button aria-pressed={!!j.saved} loading={change.isPending && 'saved' in (change.variables ?? {})} onClick={() => change.mutate({ saved: !j.saved })}>{j.saved ? 'Saved' : 'Save'}</Button>
          <LinkButton href={applyHref(j)} variant="primary">{lead ? 'Reply to this post' : 'Apply with assistant'}</LinkButton>
        </div>
      </section>
      <MergedNotice into={j.mergedInto} />
      {j.hidden && !j.mergedInto && <div className="mb-4"><Notice>You marked this job as not interesting. It is left out of your lists and counts. <button type="button" className="text-brand-2 underline" disabled={gone.isPending} onClick={() => confirm(`Delete “${j.title}” for good? A later scan can find it again while its site shows it.`) && gone.mutate(undefined)}>Delete it for good</button></Notice></div>}
      {j.status === 'unverified' && (
        <div className="mb-4">
          <Notice tone="amber">
            Imported manually: CareerOS cannot confirm this listing is still open.{' '}
            <button className="text-brand-2 underline" onClick={() => change.mutate({ status: 'active' })}>I checked, it is open</button> ·{' '}
            <button className="text-brand-2 underline" onClick={() => change.mutate({ status: 'closed' })}>Mark closed</button>
          </Notice>
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21.25rem]">
        <div className="min-w-0 space-y-4">
          <ScoreBreakdown jobId={id} match={j.match} actions={j.match && j.match.score != null && <Button size="sm" onClick={() => explain.mutate(undefined)} loading={explain.isPending}><Sparkles className="size-3.5" /> Explain with AI</Button>} />
          <Requirements jobId={id} />
          <ReadByAi read={j.aiRead} />
          <Card title="About the role" actions={j.url && <LinkButton size="sm" external href={j.url} rel="noopener noreferrer nofollow"><ExternalLink className="size-3.5" /> Original listing</LinkButton>}>
            <InjectionWarning show={j.injectionWarnings?.length > 0} />
            <div className="max-h-[70vh] overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed" tabIndex={0} role="region" aria-label="Job description">{j.textRemovedAt ? `The text is gone since ${fmtDate(j.textRemovedAt)}: ${j.sourceLabel ?? j.source} allows a copy for one day only. The original listing may still have it.` : j.description}</div>
          </Card>
          <EmployerWords jobId={id} />
          <JobApproach jobId={id} />
          <ProjectsForJob jobId={id} />
        </div>
        <div className="min-w-0 space-y-4">
          <MatchCard job={j} />
          <RiskCard job={j} />
          <WhoToContact job={j}><PublisherActions job={j} /></WhoToContact>
          <SeenCard job={j} />
          <WrongDetail job={j} />
          <ListingQuality jobId={id} quotes={!j.trust} />
          <ResumeForJob jobId={id} />
          <Card title="More documents" actions={<Select value={tone} onChange={(e) => setTone(e.target.value)} className="w-34" aria-label="Tone">{Object.entries(LETTER_TONES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => cover.mutate(undefined)} loading={cover.isPending}>Cover letter</Button>
              <Button size="sm" onClick={() => answers.mutate(undefined)} loading={answers.isPending}>Application answers</Button>
            </div>
            <p className="mt-2.5 text-xs text-muted">Drafts use only confirmed facts, and claims without support are left out or marked. Nothing is submitted for you.</p>
          </Card>
          <Card title="Tracking" actions={!j.applications?.length && (
            <Button size="sm" loading={track.isPending} onClick={() => track.mutate(false, { onError: (e: any) => e.status === 409 && confirm(`${e.message}\n\nTrack it again anyway?`) && track.mutate(true) })}>Track application</Button>
          )}>
            {j.applications?.length ? (
              j.applications.map((a: any) => <Link key={a._id} href={`/applications/${a._id}`} className="block text-sm hover:text-brand-2">{APPLICATION_STATUS_LABELS[a.status as 'applied']} · updated {fmtDate(a.updatedAt)}</Link>)
            ) : <p className="text-sm text-muted">Not in your tracker yet.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
