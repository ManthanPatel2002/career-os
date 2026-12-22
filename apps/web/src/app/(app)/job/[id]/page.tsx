'use client';

import { ExternalLink, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { EmployerWords, JobApproach, ListingQuality } from '@/components/job-insights';
import { MatchExplanation } from '@/components/jobs';
import { ProjectsForJob } from '@/components/portfolio-health';
import { Badge, Button, Card, ErrorBox, Loading, Notice, PageHeader, Select, LinkButton } from '@/components/ui';
import { api } from '@/lib/api';
import { APPLICATION_STATUS_LABELS, fmtDate } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';

export default function JobDetail() {
  const tierLabel = useLocationLabels();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const job = useApi<any>(['job', id], `/jobs/${id}`);
  const [tone, setTone] = useState('professional');
  const inv = [['job', id], ['jobs']];
  const explain = useAction(() => api(`/job-matches/${id}/explain`, { method: 'POST' }), { invalidate: inv, success: 'Explanation generated' });
  const track = useAction((force: boolean) => api(`/applications/from-job/${id}${force ? '?force=true' : ''}`, { method: 'POST' }), { success: 'Added to Applications', invalidate: inv, onSuccess: (a: any) => router.push(`/applications/${a._id}`) });
  const tailor = useAction(() => api('/application-documents/tailored-resume', { body: { jobId: id, tone } }), { success: (r: any) => `Resume version created (${r.generatedBy})`, onSuccess: (r: any) => router.push(`/resume-studio?version=${r.resumeVersion._id}`) });
  const cover = useAction(() => api('/application-documents/cover-letter', { body: { jobId: id, tone } }), { success: 'Cover letter draft created', onSuccess: (d: any) => router.push(`/resume-studio?doc=${d._id}`) });
  const answers = useAction(() => api('/application-documents/answers', { body: { jobId: id, tone } }), { success: 'Answers drafted', onSuccess: (d: any) => router.push(`/resume-studio?doc=${d._id}`) });
  const status = useAction((s: string) => api(`/jobs/${id}`, { method: 'PATCH', body: { status: s } }), { invalidate: inv, success: 'Status updated' });
  if (job.isLoading) return <Loading rows={6} />;
  if (job.isError) return <ErrorBox error={job.error} retry={() => job.refetch()} />;
  const j = job.data;
  return (
    <>
      <PageHeader
        title={j.title}
        subtitle={`${j.company ?? 'Company not listed'} · ${j.location ?? 'Location not listed'}`}
        actions={
          <>
            {j.url && (
              <a href={j.url} target="_blank" rel="noopener noreferrer nofollow">
                <Button><ExternalLink className="size-4" /> Original listing</Button>
              </a>
            )}
            <LinkButton href={`/apply?jobId=${j._id}`} variant="primary">Apply with assistant</LinkButton>
            <Button loading={track.isPending} onClick={() => track.mutate(false, { onError: (e: any) => e.status === 409 && confirm(`${e.message}\n\nTrack it again anyway?`) && track.mutate(true) })}>
              Track application
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-1.5">
        <Badge tone="brand">{tierLabel[j.locationTier as number] ?? 'Unknown'}</Badge>
        <Badge>{j.sourceLabel ?? j.source}</Badge>
        {(j.sources ?? []).slice(1).map((s: any) => <Badge key={s.source}>also on {s.source}</Badge>)}
        <Badge>{j.kind}</Badge>
        {j.employmentType && <Badge>{j.employmentType}</Badge>}
        {j.salaryText && <Badge tone="green">{j.salaryText}</Badge>}
        <Badge tone={j.status === 'active' ? 'green' : 'amber'}>{j.status}</Badge>
        <span className="text-xs text-muted">{j.postedAt ? `Posted ${fmtDate(j.postedAt)}` : 'Post date not given'} · first seen {fmtDate(j.firstSeenAt)}</span>
      </div>
      {j.status === 'unverified' && (
        <div className="mb-4">
          <Notice tone="amber">
            Imported manually: CareerOS cannot confirm this listing is still open.{' '}
            <button className="text-brand-2 underline" onClick={() => status.mutate('active')}>I checked, it is open</button> ·{' '}
            <button className="text-brand-2 underline" onClick={() => status.mutate('closed')}>Mark closed</button>
          </Notice>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <Card title="Application kit" actions={<Select value={tone} onChange={(e) => setTone(e.target.value)} className="w-36" aria-label="Tone"><option value="professional">Professional</option><option value="warm">Warm</option><option value="concise">Concise</option></Select>}>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => tailor.mutate(undefined)} loading={tailor.isPending}><Sparkles className="size-4" /> Tailor resume</Button>
              <Button onClick={() => cover.mutate(undefined)} loading={cover.isPending}>Cover letter</Button>
              <Button onClick={() => answers.mutate(undefined)} loading={answers.isPending}>Application answers</Button>
            </div>
            <p className="mt-2 text-xs text-muted">Drafts use only verified profile facts and are flagged if they contain unsupported claims. Nothing is submitted for you.</p>
          </Card>
          <JobApproach jobId={id} />
          <ProjectsForJob jobId={id} />
          <EmployerWords jobId={id} />
          <Card title="Description">
            {j.injectionWarnings?.length > 0 && <div className="mb-3"><Notice tone="red">This listing contains instruction-like text. AI features treat it strictly as data.</Notice></div>}
            <div className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-text/90">{j.description}</div>
          </Card>
        </div>
        <div className="space-y-4 lg:col-span-2">
          <Card title="Match explanation" actions={<Button size="sm" onClick={() => explain.mutate(undefined)} loading={explain.isPending}>AI narrative</Button>}>
            <MatchExplanation match={j.match} />
          </Card>
          <ListingQuality jobId={id} />
          <Card title="Tracking">
            {j.applications?.length ? (
              j.applications.map((a: any) => (
                <Link key={a._id} href={`/applications/${a._id}`} className="block text-sm hover:text-brand-2">
                  {APPLICATION_STATUS_LABELS[a.status as 'applied']} · updated {fmtDate(a.updatedAt)}
                </Link>
              ))
            ) : (
              <p className="text-sm text-muted">Not tracked yet.</p>
            )}
            {j.recruiters?.length > 0 && <div className="mt-3 text-sm">Recruiters: {j.recruiters.map((r: any) => <Link key={r._id} className="text-brand-2" href={`/recruiters/${r._id}`}>{r.name} </Link>)}</div>}
            {j.contact && <div className="mt-2 text-sm">Contact from post: {j.contact}</div>}
          </Card>
        </div>
      </div>
    </>
  );
}
