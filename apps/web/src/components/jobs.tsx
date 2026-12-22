'use client';

import { Bookmark, BookmarkCheck, ExternalLink, EyeOff, Play } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api, qs } from '@/lib/api';
import { ago, fmtDate, recommendationFor } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, MatchRing, Pager, Select, LinkButton } from './ui';

const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'default'> = { active: 'green', possibly_active: 'amber', unverified: 'amber', expired: 'red', closed: 'red' };
const STATUS_LABEL: Record<string, string> = { active: 'Active', possibly_active: 'Possibly active', unverified: 'Unverified', expired: 'Expired', closed: 'Closed' };

export function JobCard({ job }: { job: any }) {
  const tierLabel = useLocationLabels();
  const save = useAction((saved: boolean) => api(`/jobs/${job._id}`, { method: 'PATCH', body: { saved } }), { invalidate: [['jobs']] });
  const hide = useAction(() => api(`/jobs/${job._id}`, { method: 'PATCH', body: { hidden: true } }), { success: 'Hidden', invalidate: [['jobs']] });
  const track = useAction(() => api<any>('/freelance', { body: { jobId: job._id } }), { success: (r: any) => (r.duplicate ? 'Already in your freelance pipeline' : 'Added to your freelance pipeline'), invalidate: [['freelance']] });
  const gig = ['freelance', 'contract'].includes(job.kind) || ['freelance', 'contract'].includes(job.employmentType);
  return (
    <article className="flex gap-4 rounded-xl border border-line bg-panel p-4 transition hover:border-brand/40">
      <MatchRing score={job.match?.score} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <Link href={`/job/${job._id}`} className="font-medium hover:text-brand-2">
              {job.title}
            </Link>
            <div className="text-sm text-muted">
              {job.company ?? 'Company not listed'} · <span title={job.location ?? ''}>{job.location ? (job.location.length > 90 ? `${job.location.slice(0, 90)}…` : job.location) : 'Location not listed'}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" variant="ghost" aria-label={job.saved ? 'Unsave' : 'Save'} onClick={() => save.mutate(!job.saved)}>
              {job.saved ? <BookmarkCheck className="size-4 text-brand-2" /> : <Bookmark className="size-4" />}
            </Button>
            <Button size="sm" variant="ghost" aria-label="Hide" onClick={() => hide.mutate(undefined)}>
              <EyeOff className="size-4" />
            </Button>
            <Link href={`/apply?jobId=${job._id}`} className="rounded-lg border border-brand/40 px-2 py-1 text-xs text-brand-2 hover:bg-brand/15">Apply with assistant</Link>
            <Link href={`/messages?jobId=${job._id}&type=linkedin_recruiter`} className="rounded-lg border border-line px-2 py-1 text-xs text-muted hover:text-text">Draft message</Link>
            <Link href={`/messages?jobId=${job._id}&type=recruiter_email`} className="rounded-lg border border-line px-2 py-1 text-xs text-muted hover:text-text">Draft email</Link>
            {gig && (
              <button onClick={() => track.mutate(undefined)} disabled={track.isPending} className="rounded-lg border border-line px-2 py-1 text-xs text-muted hover:text-text">
                Add to freelance pipeline
              </button>
            )}
            {job.url && (
              <a href={job.url} target="_blank" rel="noopener noreferrer nofollow" className="rounded-lg p-2 text-muted hover:text-text" aria-label="Open original listing">
                <ExternalLink className="size-4" />
              </a>
            )}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(() => {
            const r = recommendationFor(job.match?.score);
            return r ? <Badge tone={r.key === 'excellent' || r.key === 'strong' ? 'green' : r.key === 'possible' ? 'amber' : 'default'} title="Recommendation from the deterministic match score">{r.label}</Badge> : null;
          })()}
          <Badge tone="brand">{tierLabel[job.locationTier as number] ?? 'Unknown'}</Badge>
          {job.startup && <Badge tone="amber">startup</Badge>}
          {job.locationTier === 8 && <Badge tone={job.relocation ? 'green' : 'default'}>{job.relocation ? 'relocation / visa mentioned' : 'no relocation mentioned'}</Badge>}
          {job.workMode && job.workMode !== 'unknown' && <Badge>{job.workMode}</Badge>}
          {job.kind && job.kind !== 'job' && <Badge tone="red">{job.kind.replace('_', ' ')}</Badge>}
          {job.employmentType && job.employmentType !== job.kind && <Badge>{job.employmentType.replace('_', ' ')}</Badge>}
          <Badge tone={STATUS_TONE[job.status] ?? 'default'}>{STATUS_LABEL[job.status] ?? job.status}</Badge>
          <Badge title="Source">{job.sourceLabel ?? job.source}{job.sources?.length > 1 ? ` +${job.sources.length - 1}` : ''}</Badge>
          {job.salaryText && <Badge tone="green">{job.salaryText}</Badge>}
          {job.budget && <Badge tone="green">{job.budget}</Badge>}
          {job.wordingWarnings?.length > 0 && <Badge tone="amber" title="The post asks for something worth checking, such as a payment or contact outside the site. Open the job to see the sentence.">Check the wording</Badge>}
          {job.injectionWarnings?.length > 0 && <Badge tone="red" title="This listing contains instruction-like text; it is treated as data only.">⚠ suspicious text</Badge>}
        </div>
        {job.match?.result && (
          <div className="mt-2 text-xs text-muted">
            {job.match.result.matchedSkills?.length > 0 && <span className="text-ok">✓ {job.match.result.matchedSkills.slice(0, 5).join(', ')}</span>}
            {job.match.result.missingSkills?.length > 0 && <span className="ml-2 text-accent">✗ {job.match.result.missingSkills.slice(0, 4).join(', ')}</span>}
          </div>
        )}
        <div className="mt-1.5 text-[11px] text-muted">
          {job.postedAt ? `Posted ${fmtDate(job.postedAt)}` : `Found ${ago(job.firstSeenAt)} (post date not given)`}
          {job.deadline && ` · Deadline ${fmtDate(job.deadline)}`}
        </div>
      </div>
    </article>
  );
}

export interface JobFilters {
  tier?: number;
  kind?: string;
  kinds?: string;
  minScore?: number;
  saved?: boolean;
  startup?: boolean;
}

export function JobList({ preset, title, emptyHint }: { preset: JobFilters; title?: string; emptyHint?: React.ReactNode }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('score');
  const [workMode, setWorkMode] = useState('');
  const [minScore, setMinScore] = useState(preset.minScore ?? '');
  const [posted, setPosted] = useState('');
  const params = { ...preset, q, sort, workMode, minScore, postedWithinDays: posted, page, limit: 20 };
  const res = useApi<any>(['jobs', params], `/jobs${qs(params)}`);
  return (
    <Card title={title} actions={<span className="text-xs text-muted">{res.data?.total ?? 0} listings</span>}>
      <div className="mb-3 grid gap-2 sm:grid-cols-5">
        <Input placeholder="Search title, company, skill…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="sm:col-span-2" />
        <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="score">Best match</option>
          <option value="posted">Newest posted</option>
          <option value="discovered">Recently found</option>
          <option value="company">Company A–Z</option>
        </Select>
        <Select value={workMode} onChange={(e) => { setWorkMode(e.target.value); setPage(1); }} aria-label="Work mode">
          <option value="">Any work mode</option>
          <option value="onsite">On-site</option>
          <option value="hybrid">Hybrid</option>
          <option value="remote">Remote</option>
        </Select>
        <div className="flex gap-2">
          <Select value={String(minScore)} onChange={(e) => { setMinScore(e.target.value); setPage(1); }} aria-label="Minimum match">
            <option value="">Any score</option>
            <option value="50">50+</option>
            <option value="60">60+</option>
            <option value="75">75+</option>
          </Select>
          <Select value={posted} onChange={(e) => { setPosted(e.target.value); setPage(1); }} aria-label="Posted within">
            <option value="">Any time</option>
            <option value="1">24h</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
          </Select>
        </div>
      </div>
      {res.isLoading ? (
        <Loading rows={4} />
      ) : res.isError ? (
        <ErrorBox error={res.error} retry={() => res.refetch()} />
      ) : res.data.items.length ? (
        <div className="space-y-2">
          {res.data.items.map((j: any) => (
            <JobCard key={j._id} job={j} />
          ))}
          <Pager page={page} total={res.data.total} limit={20} onPage={setPage} />
        </div>
      ) : (
        <Empty title="No listings here yet" body={emptyHint ?? 'Run a job search from Job Research, or import a listing manually.'} action={<LinkButton href="/jobs" variant="primary" size="sm"><Play className="size-3.5" /> Go to Job Research</LinkButton>} />
      )}
    </Card>
  );
}
