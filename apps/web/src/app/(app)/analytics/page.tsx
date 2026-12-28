'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type ReactNode } from 'react';
import { BarList, ChartCard } from '@/components/charts';
import { LANE } from '@/lib/lanes';
import { RateRanges, rateText } from '@/components/rate-ranges';
import { Button, Card, ErrorBox, Loading, Notice, PageHeader, Progress, Select, Stat, Tabs, cn, LinkButton } from '@/components/ui';
import { MIN_SAMPLE, PACE_LABELS, fmtDay, formatAmount, plural } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

type Tab = 'overview' | 'applications' | 'jobs' | 'growth' | 'freelance';
const TABS: Array<{ value: Tab; label: string }> = [{ value: 'overview', label: 'Overview' }, { value: 'applications', label: 'Applications' }, { value: 'jobs', label: 'Jobs' }, { value: 'growth', label: 'Growth' }, { value: 'freelance', label: 'Freelance' }];
const PATH: Record<Tab, string> = { overview: '/analytics', applications: '/analytics', jobs: '/analytics', growth: '/analytics/growth', freelance: '/analytics/freelance' };
const share = (n: number, of: number) => (of >= MIN_SAMPLE ? `${n} (${Math.round((n / of) * 100)}%)` : String(n));

/** Darker with every step: the stages have an order, and each one has its number beside it. */
const STAGES: Array<[string, string, string]> = [['matched', 'Matched', '#c7d8d2'], ['saved', 'Saved', '#9cc4b8'], ['applied', 'Applied', '#5fa694'], ['replied', 'Replied', '#2f8b76'], ['interview', 'Interview', '#0e7c66'], ['offer', 'Offer', '#0a5e4d']];

function Pipeline({ p }: { p: any }) {
  const max = Math.max(1, ...STAGES.map(([k]) => p[k]));
  return (
    <Card title="Pipeline" className="min-w-0">
      <p className="-mt-2 mb-4 text-[13px] text-soft">Matched and saved: listings found in this period with a score of {p.threshold} or more. From Applied on: applications sent in it.</p>
      <ul className="space-y-3">
        {STAGES.map(([k, label, color]) => (
          <li key={k} className="grid grid-cols-[76px_1fr_52px] items-center gap-3 text-sm" title={`${label}: ${p[k]}`}>
            <span>{label}</span>
            <span aria-hidden className="h-6.5 overflow-hidden rounded-md bg-panel-2"><span className="block h-full rounded-md" style={{ width: `${(p[k] / max) * 100}%`, minWidth: p[k] ? 3 : 0, background: color }} /></span>
            <b className="text-right tabular-nums">{p[k].toLocaleString('en-US')}</b>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Channels({ c, min }: { c: any; min: number }) {
  return (
    <Card title="Reply rate by channel" className="min-w-0">
      <p className="-mt-2 mb-4 text-[13px] text-soft">Answers to what you sent in this period. A percentage appears from {min} sent on.</p>
      {!c.rows.length ? <p className="py-8 text-center text-sm text-muted">Nothing sent in this period yet.</p> : (
        <ul className="space-y-4">
          {c.rows.map((r: any) => (
            <li key={r.name} className="text-sm">
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3"><span className="min-w-0">{r.name}</span><span className="text-[13px] text-muted">{r.rate.pct == null ? <><b className="text-text">{r.replied}</b> of {r.sent} sent</> : <><b className="text-text">{Math.round(r.rate.pct)}%</b> of {r.sent} sent</>}</span></div>
              <div aria-hidden className="h-2.5 overflow-hidden rounded bg-panel-2" title={r.rate.pct == null ? 'Too few for a percentage' : rateText(r.rate)}>{r.rate.pct != null && <div className="h-full rounded bg-brand" style={{ width: `${r.rate.pct}%`, minWidth: r.replied ? 3 : 0 }} />}</div>
            </li>
          ))}
        </ul>
      )}
      {c.tip && <p className="mt-4 rounded-lg bg-panel-2 px-3.5 py-3 text-[13px] leading-relaxed">{c.tip}</p>}
    </Card>
  );
}

const line = 'flex items-baseline justify-between gap-3 border-t border-line-soft py-3 text-sm';

function Overview({ d, days }: { d: any; days: number }) {
  const f = d.funnel;
  const perWeek = f.applied / (days / 7);
  const lanes = Object.entries(d.interviewsByLane as Record<string, number>).filter(([, n]) => n).map(([k, n]) => `${n} ${LANE[k as keyof typeof LANE]?.label.toLowerCase() ?? 'other'}`).join(' · ');
  const total = d.matchesBySource.reduce((n: number, r: any) => n + r.n, 0);
  return (
    <>
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <Stat label="Applications sent" value={f.applied} hint={!f.applied ? 'In this period' : perWeek >= 1 ? `About ${Math.round(perWeek)} a week` : 'Less than one a week'} />
        <Stat label="Reply rate" value={d.rates.responseRate.pct == null ? '—' : `${Math.round(d.rates.responseRate.pct)}%`} hint={`${f.responded} of ${f.applied} replied${d.rates.responseRate.pct == null && f.applied ? '. A percentage appears from ' + d.minSample + ' on' : ''}`} />
        <Stat label="Interviews" value={f.interviewed} hint={lanes || 'From applications in this period'} />
        <Stat label="Time to a reply" value={d.daysToResponse.median == null ? '—' : plural(d.daysToResponse.median, 'day')} hint={d.daysToResponse.n ? `Middle value of ${plural(d.daysToResponse.n, 'reply', 'replies')}` : 'No dated replies yet'} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Pipeline p={d.pipeline} />
        <Channels c={d.channels} min={d.minSample} />
        <Card title="Where your matches come from" className="min-w-0">
          {!total ? <p className="py-6 text-center text-sm text-muted">No listing reached a score of {d.pipeline.threshold} in this period. <Link className="text-brand-2 underline" href="/automation">Check your sources</Link></p> : <ul>{d.matchesBySource.slice(0, 8).map((r: any) => <li key={r.name} className={line}><span className="min-w-0 break-words">{r.name}</span><span className="shrink-0 text-muted">{total >= d.minSample ? `${Math.round((r.n / total) * 100)}% of ${total} matches` : plural(r.n, 'match', 'matches')}</span></li>)}</ul>}
        </Card>
        <Card title="Skills employers asked for that you don’t list" className="min-w-0">
          {!d.topSkillGaps?.length ? <p className="py-6 text-center text-sm text-muted">Appears once CareerOS has scored a few jobs that fit you.</p> : (
            <>
              <ul>{d.topSkillGaps.slice(0, 6).map((g: any) => <li key={g.skill} className={line}><span className="min-w-0 break-words">{g.skill}</span><span className="shrink-0 text-muted">in {g.of >= d.minSample ? `${Math.round((g.jobs / g.of) * 100)}% of ${g.of}` : `${g.jobs} of ${g.of}`} jobs that fit</span></li>)}</ul>
              <p className="mt-2 text-xs text-muted">Add a skill to your profile only if you really have it. <Link className="font-semibold text-brand-2 hover:underline" href="/skills">See all gaps</Link></p>
            </>
          )}
        </Card>
      </div>
    </>
  );
}

function Applications({ d }: { d: any }) {
  const f = d.funnel;
  return (
    <>
      {d.note && <Notice tone="amber">{d.note}</Notice>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Applied" value={f.applied} />
        <Stat label="Answered" value={f.responded} hint={rateText(d.rates.responseRate)} />
        <Stat label="Interviewed" value={f.interviewed} hint={rateText(d.rates.interviewRate)} />
        <Stat label="Offers" value={f.offers} hint={rateText(d.rates.offerRate)} />
        <Stat label="Still waiting" value={f.waiting} hint="No answer yet, so rates can still rise" />
        <Stat label="Days to first answer" value={d.daysToResponse.median ?? '—'} hint={d.daysToResponse.n ? `Middle value of ${d.daysToResponse.n}` : 'No dated answers yet'} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Applications per week" points={d.applicationsPerWeek} unit="applications" empty="No applications in this period." />
        <Card title="How far applications got" className="min-w-0">
          {!f.applied ? <p className="py-8 text-center text-sm text-muted">No applications in this period.</p> : (
            <>
              <BarList rows={[['Applied', f.applied], ['Answered', f.responded], ['Interviewed', f.interviewed], ['Offer', f.offers]].map(([label, value]) => ({ label: label as string, value: value as number, text: share(value as number, f.applied) }))} />
              <p className="mt-3 text-xs text-muted">{f.applied < MIN_SAMPLE ? `Shares of all applications appear from ${MIN_SAMPLE} on.` : 'Each share is of all applications in this period.'} {f.rejected ? `${plural(f.rejected, 'application was', 'applications were')} turned down.` : ''}</p>
            </>
          )}
        </Card>
      </div>
      <RateRanges title="Where applications get answers" {...d.bySource} minSample={d.minSample} empty="Appears after your first application in this period." />
      <RateRanges title="By location" {...d.byLocation} minSample={d.minSample} empty="Appears once you apply to jobs saved in CareerOS." />
      <div className="grid gap-4 lg:grid-cols-2">
        <RateRanges title="By match score" {...d.byScore} minSample={d.minSample} empty="Appears once you apply to scored jobs." />
        <RateRanges title="By resume version" {...d.byResume} minSample={d.minSample} empty="Appears once applications name the resume they used." />
        <RateRanges title="Made for the job, or general" {...d.byResumeKind} minSample={d.minSample} empty="Appears once applications name the resume they used." />
      </div>
      {d.quality.length > 0 && <Card title="What these numbers miss"><ul className="list-disc space-y-1 pl-5 text-sm text-muted">{d.quality.map((x: any) => <li key={x.text}><span className="text-text">{x.n} of {f.applied}</span> {x.text}</li>)}</ul></Card>}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Outreach">
          {Object.keys(d.outreach).length ? <div className="grid grid-cols-3 gap-2">{Object.entries(d.outreach).map(([k, v]) => <Stat key={k} label={k.replace('_', ' ')} value={v as number} />)}</div> : <p className="text-sm text-muted">No outreach in this period.</p>}
        </Card>
        <Card title="AI usage">
          {d.aiUsage?.length ? (
            <table className="w-full text-sm"><thead className="text-left text-xs text-muted"><tr><th>Provider</th><th>Calls</th><th>Failures</th><th>Est. cost</th></tr></thead>
              <tbody>{d.aiUsage.map((r: any) => <tr key={r._id} className="border-t border-line"><td className="py-1">{r._id}</td><td>{r.calls}</td><td>{r.failures}</td><td>${(r.cost ?? 0).toFixed(4)}</td></tr>)}</tbody></table>
          ) : <p className="text-sm text-muted">No AI provider calls in this period.</p>}
        </Card>
      </div>
    </>
  );
}

/** Hiring posts of the period, and whether they lead further than formal jobs. */
function Posts({ p, min }: { p: any; min: number }) {
  const NAME: Record<string, string> = { post: 'Hiring posts', listing: 'Formal jobs' };
  const sent = p.applications.some((a: any) => a.applied);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Hiring posts" className="min-w-0">
        {!p.came ? <p className="py-8 text-center text-sm text-muted">No posts came in in this period. <Link className="text-brand-2" href="/hiring-feed?add=1">Add a post</Link></p> : (
          <>
            <p className="-mt-2 mb-3 text-[13px] text-soft">{plural(p.came, 'post')}: {p.listed} in your list, {p.waiting} to check, {p.others} not an opening or dismissed.</p>
            <BarList legend={{ value: 'In your list', of: 'Posts that came in' }} rows={p.platforms.slice(0, 8).map((r: any) => ({ label: r.name, value: r.listed, of: r.came, text: `${r.listed} of ${r.came}` }))} />
          </>
        )}
      </Card>
      <Card title="Applications: posts and formal jobs" className="min-w-0">
        {!sent ? <p className="py-8 text-center text-sm text-muted">Appears once you apply to a saved opening.</p> : (
          <>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="pb-2 font-normal">Came from</th><th className="pb-2 text-right font-normal">Applied</th><th className="pb-2 text-right font-normal">Answered</th><th className="pb-2 text-right font-normal">Interview</th></tr></thead>
              <tbody>{p.applications.map((a: any) => <tr key={a.origin} className="border-t border-line-soft"><td className="py-2.5">{NAME[a.origin]}</td><td className="text-right tabular-nums">{a.applied}</td><td className="text-right tabular-nums">{a.responded}{a.response.pct != null && ` (${Math.round(a.response.pct)}%)`}</td><td className="text-right tabular-nums">{a.interviewed}</td></tr>)}</tbody>
            </table>
            <p className="mt-3 text-xs text-muted">Percentages appear from {min} applications on.</p>
          </>
        )}
      </Card>
    </div>
  );
}

function Jobs({ d }: { d: any }) {
  const roles: any[] = d.byRole.roles;
  const shown = roles.filter((r) => r.open).slice(0, 10);
  const none = roles.filter((r) => !r.open).map((r) => r.role);
  const found = d.jobsFound.points.reduce((n: number, p: any) => n + p.value, 0);
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title={`Jobs found per ${d.jobsFound.unit}`} points={d.jobsFound.points} unit="jobs" first={d.jobsFound.unit === 'day' ? 'Day' : 'Week'} line empty="No jobs were found in this period." summary={`${plural(found, 'job')} in this period.`} />
        <ChartCard title="Match scores of all your jobs" points={d.matchScoreDistribution.map((x: any) => ({ key: x.range, label: x.range, value: x.count }))} unit="jobs" first="Score" empty="No scored jobs yet." note="All matches, whatever the period. The score compares a listing with your confirmed facts. It is not a chance of being hired." />
        <Card title="Matches for your target roles" className="min-w-0">
          {!roles.length ? <p className="py-8 text-center text-sm text-muted">Name your target roles in <Link className="text-brand-2 underline" href="/profile?tab=edit">your profile</Link>.</p> : (
            <>
              {shown.length > 0 && <BarList legend={{ value: `Score ${d.byRole.minScore} or more`, of: 'All open listings' }} rows={shown.map((r) => ({ label: r.role, value: r.strong, of: r.open, text: `${r.strong} of ${r.open}` }))} />}
              {none.length > 0 && <p className="mt-3 text-sm text-muted">No open listings: {none.join(', ')}. <Link className="text-brand-2 underline" href="/profile?tab=edit">Change target roles</Link></p>}
              <p className="mt-3 text-xs text-muted">Open listings now, found by their title. A listing can count for more than one role.</p>
            </>
          )}
        </Card>
        <Card title="Skills you miss in jobs that fit (score 50 or more)" className="min-w-0">
          {d.topSkillGaps?.length ? (
            <>
              <BarList rows={d.topSkillGaps.slice(0, 10).map((g: any) => ({ label: g.skill, value: g.jobs, text: `${g.jobs} of ${g.of}` }))} />
              <p className="mt-3 text-xs"><Link className="text-brand-2 hover:underline" href="/skills">Open Skill Gap Analysis →</Link></p>
            </>
          ) : <p className="py-8 text-center text-sm text-muted">Import jobs and compute matches first.</p>}
        </Card>
      </div>
      <Posts p={d.posts} min={d.minSample} />
    </>
  );
}

function Growth({ d }: { d: any }) {
  const i = d.interviews;
  const s = d.skills;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartCard
        title="Confirmed skills" points={s.points} unit="skills" first="Month" line empty="No confirmed skills yet."
        summary={`${plural(s.total, 'confirmed skill')}, ${s.added} added in this period.`}
        note={s.undated ? `${plural(s.undated, 'skill has', 'skills have')} no recorded date. They count from the first month, because CareerOS cannot say when you learned them.` : 'A skill counts from the day you confirmed it, not from the day you learned it.'}
      />
      <ChartCard title="Learning time per week" points={d.learning.weeks} unit="minutes" empty="No learning time logged in this period." summary={`${plural(d.learning.minutes, 'minute')} in ${plural(d.learning.sessions, 'session')}.`} note="Only sessions you logged." />
      <Card title="Goals" className="min-w-0">
        {!d.goals.length ? <p className="py-8 text-center text-sm text-muted">No goals yet. <Link className="text-brand-2" href="/goals">Set one</Link>.</p> : (
          <ul className="space-y-3 text-sm">
            {d.goals.map((g: any) => (
              <li key={g.id}>
                <div className="flex items-baseline justify-between gap-3"><Link href={`/goals?open=${g.id}`} className="min-w-0 truncate hover:text-brand-2" title={g.title}>{g.title}</Link><span className="shrink-0 text-xs text-muted">{g.status === 'achieved' ? 'Achieved' : PACE_LABELS[g.state as keyof typeof PACE_LABELS]}</span></div>
                {g.pct == null ? <p className="text-xs text-muted">No criteria yet, so there is nothing to measure.</p> : <><Progress pct={g.pct} label={g.title} />{g.status === 'active' && <p className="text-xs text-muted">{g.daysLeft >= 0 ? `${Math.min(100, Math.max(0, Math.round(g.elapsedPct)))}% of the time has passed, due ${fmtDay(g.targetDate)}` : `Was due ${fmtDay(g.targetDate)}`}</p>}</>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Interviews" className="min-w-0">
        {!i.total ? <p className="py-8 text-center text-sm text-muted">No interviews in this period.</p> : (
          <>
            <BarList rows={[['Passed', i.passed], ['Waiting for news', i.waiting], ['Coming up', i.upcoming], ['Not passed', i.failed], ['Cancelled', i.cancelled]].map(([label, value]) => ({ label: label as string, value: value as number }))} />
            <p className="mt-3 text-xs text-muted">{plural(i.total, 'interview')} in this period. Outcomes are what you recorded.</p>
          </>
        )}
      </Card>
      <div className="min-w-0 lg:col-span-2">
        <ChartCard title="Practice interview scores" line max={10} first="Round" points={d.practice.map((p: any) => ({ key: p.id, label: fmtDay(p.day), value: p.score ?? 0 }))} unit="of 10" format={(n) => n.toFixed(1)} empty="No finished practice rounds in this period." note="Average over the last answer to each question. It measures your practice answers against fixed points, not your chances." />
      </div>
    </div>
  );
}

function Freelance({ d }: { d: any }) {
  const a = d.proposals.answered;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Leads" value={d.leads} href="/freelance" />
        <Stat label="Proposals sent" value={d.proposals.sent} hint="In this period" />
        <Stat label="Proposals answered" value={a.k} hint={rateText(a)} />
        <Stat label="Hours logged" value={d.hours.total} hint="In this period" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Pipeline now" className="min-w-0">
          {!d.leads ? <p className="py-8 text-center text-sm text-muted">No leads yet. <Link className="text-brand-2" href="/freelance">Add one</Link>.</p> : <><BarList rows={d.stages} /><p className="mt-3 text-xs text-muted">Where your leads are today, whatever the period. Archived leads are left out.</p></>}
        </Card>
        <ChartCard title="Client hours per week" points={d.hours.weeks} unit="hours" empty="No hours logged in this period." />
        <Card title="Invoices, all time" className="min-w-0 lg:col-span-2">
          {!d.totals.length ? <p className="text-sm text-muted">No invoices or income recorded.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="py-1 font-medium">Currency</th><th className="text-right font-medium">Invoiced</th><th className="text-right font-medium">Received</th><th className="text-right font-medium">Open</th><th className="text-right font-medium">Overdue</th></tr></thead>
              <tbody className="divide-y divide-line">{d.totals.map((t: any) => <tr key={t.currency}><td className="py-1.5">{t.currency}</td>{[t.invoiced, t.received, t.outstanding, t.overdue].map((n, k) => <td key={k} className="whitespace-nowrap pl-3 text-right tabular-nums">{formatAmount(n, t.currency)}</td>)}</tr>)}</tbody>
            </table></div>
          )}
        </Card>
      </div>
    </>
  );
}

function Inner() {
  const params = useSearchParams();
  const router = useRouter();
  const tab: Tab = TABS.find((t) => t.value === params.get('tab'))?.value ?? 'overview';
  const setTab = (t: Tab) => router.replace(t === 'overview' ? '/analytics' : `/analytics?tab=${t}`, { scroll: false });
  const [days, setDays] = useState(30);
  const path = PATH[tab];
  const q = useApi<any>([path.slice(1), days], `${path}?days=${days}`, { keep: true });
  const views: Record<Tab, (p: { d: any; days: number }) => ReactNode> = { overview: Overview, applications: Applications, jobs: Jobs, growth: Growth, freelance: Freelance };
  const View = views[tab];
  // The last answer stays on screen while a new one loads, but never an answer that belongs to another tab.
  const ready = q.data && (tab === 'growth' ? 'practice' in q.data : tab === 'freelance' ? 'stages' in q.data : 'jobsFound' in q.data);
  return (
    <>
      <PageHeader title="Insights" subtitle="What is working in your search, counted from your own records. Rates describe your history. They do not predict a result." actions={<LinkButton href="/reports">Reports</LinkButton>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={setTab} items={TABS} />
        <Select className="w-40" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          {[7, 30, 90, 180, 365].map((n) => <option key={n} value={n}>Last {n} days</option>)}
        </Select>
      </div>
      {q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !ready ? <Loading /> : <div className={cn('space-y-4 transition-opacity', q.isPlaceholderData && 'opacity-50')}><View d={q.data} days={days} /></div>}
    </>
  );
}

export default function Analytics() {
  return <Suspense fallback={<Loading />}><Inner /></Suspense>;
}
