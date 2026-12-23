'use client';

import { Play } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, qs } from '@/lib/api';
import { AUTHOR_TYPE_LABELS, ago, fmtDate, plural, recommendationFor } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';
import { applyHref, short } from '@/lib/lanes';
import { OriginBadge, useReport, verifiedOf } from './job-post';
import { MODE, RiskBadge, TYPE } from './post-parts';
import { useTailor } from './resume/connections';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, MatchRing, Pager, Select, LinkButton } from './ui';

const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'default'> = { active: 'green', possibly_active: 'amber', unverified: 'amber', expired: 'red', closed: 'red' };
const STATUS_LABEL: Record<string, string> = { active: 'Active', possibly_active: 'Possibly active', unverified: 'Unverified', expired: 'Expired', closed: 'Closed' };
const act = 'inline-flex min-h-8 items-center rounded-lg border border-line-strong px-2.5 text-xs font-semibold text-soft hover:text-text disabled:opacity-50';

/** The rest of what can be done with an opening. Nothing here sends anything. */
function MoreActions({ job }: { job: any }) {
  const inv = [['research'], ['jobs'], ['job', job._id]];
  const report = useReport(job._id);
  const add = useAction((contacted: string | undefined) => api<any>(`/contacts/from-job/${job._id}`, { body: contacted ? { contacted } : {} }).then((r) => ({ ...r, contacted })), { invalidate: [...inv, ['recruiters'], ['communications']], success: (r: any) => (r.contacted ? `Written down for ${r.name}` : r.created ? `${r.name} is in your contacts` : `${r.name} was already in your contacts`) });
  const track = useAction(() => api<any>(`/applications/from-job/${job._id}`, { method: 'POST' }), { success: 'Added to Applications', invalidate: [...inv, ['apps'], ['app-board']] });
  const gig = ['freelance', 'contract'].includes(job.kind) || ['freelance', 'contract'].includes(job.employmentType);
  const lead = useAction(() => api<any>('/freelance', { body: { jobId: job._id } }), { success: (r: any) => (r.duplicate ? 'Already in your freelance pipeline' : 'Added to your freelance pipeline'), invalidate: [['freelance']] });
  const router = useRouter();
  const tailor = useTailor();
  const letter = useAction(() => api<any>('/application-documents/cover-letter', { body: { jobId: job._id } }), { success: 'Cover letter draft created', onSuccess: (d: any) => router.push(`/resume-studio?doc=${d._id}`) });
  const hide = useAction(() => api(`/jobs/${job._id}`, { method: 'PATCH', body: { hidden: true } }), { success: 'Hidden', invalidate: [['jobs'], ['research']] });
  const own = job.trust?.own?.verdict;
  return (
    <div role="group" aria-label={`More for ${job.title}`} className="mt-3 flex flex-wrap gap-2 border-t border-line-soft pt-3">
      <button type="button" className={act} disabled={tailor.isPending} onClick={() => tailor.mutate({ jobId: job._id })}>Tailored resume</button>
      <button type="button" className={act} disabled={letter.isPending} onClick={() => letter.mutate(undefined)}>Cover letter</button>
      {job.authorUrl && <a href={job.authorUrl} target="_blank" rel="noopener noreferrer nofollow" className={act}>Open their profile</a>}
      {job.authorName && <button type="button" className={act} disabled={add.isPending} onClick={() => add.mutate(undefined)}>Add to contacts</button>}
      {job.authorName && <button type="button" className={act} disabled={add.isPending} onClick={() => confirm(`Write down that you wrote to ${job.authorName}?`) && add.mutate('other')}>I wrote to them</button>}
      {!job.application && <button type="button" className={act} disabled={track.isPending} onClick={() => track.mutate(undefined)}>Track application</button>}
      {gig && <button type="button" className={act} disabled={lead.isPending} onClick={() => lead.mutate(undefined)}>Add to freelance pipeline</button>}
      {own ? <button type="button" className={act} disabled={report.isPending} onClick={() => report.mutate(null)}>Take back your report</button> : <button type="button" className={act} disabled={report.isPending} onClick={() => report.mutate('suspicious')}>Report as suspicious</button>}
      <Link href={`/job/${job._id}#wrong`} className={act}>Report wrong details</Link>
      <button type="button" className={act} disabled={hide.isPending} onClick={() => hide.mutate(undefined)}>Not interested</button>
    </div>
  );
}

/** One opening, a formal job or a hiring post, with everything needed to decide. */
export function JobCard({ job, note }: { job: any; /** What the page around it knows about this opening. */ note?: React.ReactNode }) {
  const tierLabel = useLocationLabels();
  const [more, setMore] = useState(false);
  const save = useAction((saved: boolean) => api(`/jobs/${job._id}`, { method: 'PATCH', body: { saved } }), { invalidate: [['jobs'], ['research']] });
  const post = job.origin === 'post';
  const r = job.requirements;
  const years = r?.minYears != null ? `${r.minYears}${r.maxYears ? `–${r.maxYears}` : '+'} years` : null;
  const pay = job.salaryText || job.budget;
  const res = job.match?.result;
  const band = recommendationFor(job.match?.score);
  const checked = verifiedOf(job.trust?.own);
  const type = job.employmentType && job.employmentType !== 'unknown' ? (TYPE[job.employmentType] ?? job.employmentType) : null;
  return (
    <article className="flex gap-4 rounded-xl border border-line bg-panel p-4 max-sm:flex-col max-sm:gap-3">
      <MatchRing score={job.match?.score} />
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          <OriginBadge origin={job.origin} />
          {job.startup && <Badge tone="amber">Startup</Badge>}
          {job.riskLevel && job.riskLevel !== 'low' && <RiskBadge level={job.riskLevel} />}
          {checked && <Badge>{checked}</Badge>}
          <Badge tone={STATUS_TONE[job.status] ?? 'default'}>{STATUS_LABEL[job.status] ?? job.status}</Badge>
          {job.saved && <Badge tone="brand">Saved</Badge>}
          {job.application && <Badge tone="blue">{job.application.appliedAt ? 'Applied' : 'In your tracker'}</Badge>}
          {job.injectionWarnings?.length > 0 && <Badge tone="red" title="This text reads like an instruction. It is treated as data only.">Instruction-like text</Badge>}
        </div>
        <h3 className="break-words font-sans text-[15px] font-semibold leading-snug"><Link href={`/job/${job._id}`} className="hover:text-brand-2">{job.title}</Link></h3>
        <p className="mt-0.5 break-words text-sm text-soft">{[job.company ?? 'Company not given', short(job.location, 90) || tierLabel[job.locationTier as number] || 'Place not given', MODE[job.workMode], type].filter(Boolean).join(' · ')}</p>
        {post && <p className="mt-0.5 break-words text-[13px] text-muted">Posted by {job.authorName ?? 'somebody the text does not name'}{job.authorType && job.authorType !== 'unknown' ? ` (${AUTHOR_TYPE_LABELS[job.authorType as 'hr'].toLowerCase()})` : ''}</p>}
        <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
          <div><dt className="inline text-muted">Pay: </dt><dd className="inline font-medium">{pay ? short(pay, 60) : 'not stated'}</dd></div>
          <div><dt className="inline text-muted">Experience: </dt><dd className="inline font-medium">{years ?? 'not stated'}</dd></div>
          {job.duration && <div><dt className="inline text-muted">Duration: </dt><dd className="inline font-medium">{job.duration}</dd></div>}
          {job.deadline && <div><dt className="inline text-muted">Apply until: </dt><dd className="inline font-medium">{fmtDate(job.deadline)}</dd></div>}
        </dl>
        {job.skills?.length > 0 && !res && <p className="mt-1.5 break-words text-[13px] text-muted">Asks for {job.skills.join(', ')}</p>}
        {note}
        {res && (res.matchedSkills?.length > 0 || res.missingSkills?.length > 0) && (
          <p className="mt-1.5 break-words text-[13px]">
            {res.matchedSkills?.length > 0 && <span className="text-ok">You have: {res.matchedSkills.slice(0, 6).join(', ')}. </span>}
            {res.missingSkills?.length > 0 && <span className="text-muted">Not in your profile: {res.missingSkills.slice(0, 4).join(', ')}.</span>}
          </p>
        )}
        {job.match && job.match.score == null ? <p className="mt-1.5 text-[13px] text-muted">The text says too little for a match number.</p> : band && <p className="mt-1.5 text-[13px] text-muted" title="From the match score alone">{band.label}</p>}
        <p className="mt-1.5 text-xs text-muted">
          {job.postedAt ? `Posted ${fmtDate(job.postedAt)}` : `Found ${ago(job.firstSeenAt)}, post date not given`} · {job.sourceLabel ?? job.source}{job.sources?.length > 1 ? ` and ${plural(job.sources.length - 1, 'more source')}` : ''}{job.timesPosted > 1 ? ` · posted ${job.timesPosted} times` : ''}
          {job.maybeSame > 0 && <> · <Link href={`/job/${job._id}`} className="font-semibold text-brand-2 hover:underline">maybe the same as another</Link></>}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <LinkButton size="sm" variant="primary" href={applyHref(job)} aria-label={`${job.kind === 'freelance' ? 'Reply to' : 'Apply for'} ${job.title}`}>{job.kind === 'freelance' ? 'Reply' : 'Apply'}</LinkButton>
          <Button size="sm" aria-pressed={!!job.saved} onClick={() => save.mutate(!job.saved)}>{job.saved ? 'Saved' : 'Save'}</Button>
          <LinkButton size="sm" href={`/messages?jobId=${job._id}&type=${post ? 'lead_dm' : 'job_specific'}`}>Write message</LinkButton>
          <LinkButton size="sm" href={`/messages?jobId=${job._id}&type=recruiter_email`}>Write email</LinkButton>
          {job.url && <LinkButton size="sm" external href={job.url} rel="noopener noreferrer nofollow">Open original</LinkButton>}
          <Button size="sm" variant="ghost" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</Button>
        </div>
        {more && <MoreActions job={job} />}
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
