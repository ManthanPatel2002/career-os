'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { CareerReport } from '@/components/career-report';
import { Badge, Button, Card, Empty, ErrorBox, Loading, MatchRing, Notice, PageHeader, Stat, Tabs, LinkButton } from '@/components/ui';
import { fmtDate, fmtDateTime, fmtTime, formatAmount } from '@/lib/constants';
import { useApi, useLocationLabels } from '@/lib/hooks';

const SCAN_TONE: Record<string, 'green' | 'amber' | 'red' | 'default'> = { completed: 'green', partial: 'amber', failed: 'red', skipped: 'default', no_scans: 'default' };

/** Scheduler v2: every scan of the day, per-source outcomes, and when the next full scan runs. Failures are shown, never hidden. */
function ScanSummary({ s }: { s: any }) {
  const sources = Object.entries(s.sources ?? {}) as [string, any][];
  return (
    <Card title={<span className="flex items-center gap-2">Scans today <Badge tone={SCAN_TONE[s.overall] ?? 'default'}>{s.overall === 'no_scans' ? 'no scans ran' : s.overall}</Badge></span>}>
      <div className="mb-3 text-xs text-muted">{s.scans?.length ?? 0} scans · next full scan {s.nextFullScan ? fmtDateTime(s.nextFullScan) : 'not scheduled (no enabled full-scan rule)'}</div>
      {s.scans?.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {s.scans.map((x: any) => (
            <Badge key={x.executionId} tone={SCAN_TONE[x.status] ?? 'default'} title={`${x.trigger} · ${x.status}`}>{x.mode} {x.startedAt ? fmtTime(x.startedAt) : ''} · {x.created} new</Badge>
          ))}
        </div>
      )}
      {s.posts && <p className="mb-3 text-[13px]"><Link href="/hiring-feed" className="font-semibold hover:text-brand-2">Hiring posts</Link>: {s.posts.came} came in, {s.posts.listed} listed, {s.posts.waiting} to check{s.posts.reposts ? `, ${s.posts.reposts} posted again` : ''}.{s.round?.error ? ` The evening round failed: ${s.round.error}` : s.round ? ` Evening round: ${s.round.joined} joined, ${s.round.offered} may be the same, ${s.round.closed} expired.` : ''}</p>}
      {sources.length > 0 && (
        <table className="w-full text-left text-xs">
          <thead className="text-muted"><tr><th className="py-1">Source</th><th>OK</th><th>Failed</th><th>Skipped</th><th>Retries</th><th>New</th><th>Last error</th></tr></thead>
          <tbody className="divide-y divide-line">
            {sources.map(([k, v]) => (
              <tr key={k}><td className="py-1 font-medium" title={k}>{v.label ?? k}</td><td>{v.ok}</td><td className={v.failed ? 'text-accent' : ''}>{v.failed}</td><td>{v.skipped}</td><td>{v.retries}</td><td>{v.created}</td><td className="max-w-xs truncate text-muted" title={v.lastError ?? ''}>{v.lastError ?? '—'}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

const ROWS: Array<[string, string, string]> = [
  ['jobs', 'Jobs found', '/jobs'], ['applied', 'Applications sent', '/applications'], ['interviews', 'Interviews held', '/interviews'], ['contacts', 'New contacts', '/contacts'], ['proposals', 'Freelance proposals sent', '/freelance'],
  ['skillsConfirmed', 'Skills confirmed', '/profile'], ['achievements', 'Achievements recorded', '/evidence'], ['learningMinutes', 'Minutes of learning', '/learning'], ['learningFinished', 'Learning finished', '/learning'], ['goalsAchieved', 'Goals achieved', '/goals'],
];

/** What was recorded in the period, from every part of CareerOS. A month also says how it compares with the one before; a week has its first two numbers above. */
function Activity({ a, compare }: { a: any; compare?: Record<string, string> }) {
  const p = a.private;
  const own: Array<[string, string, string]> = p ? [['Journal entries', String(p.journalEntries), '/journal'], ['Meetings noted', String(p.meetings), '/journal?tab=meetings'], ['Client hours', String(p.clientHours), '/freelance'], ...p.money.flatMap((m: any): Array<[string, string, string]> => [[`Invoiced (${m.currency})`, formatAmount(m.invoiced, m.currency), '/freelance'], [`Received (${m.currency})`, formatAmount(m.received, m.currency), '/freelance']])] : [];
  return (
    <Card title="What you recorded">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-line">
          {(compare ? ROWS : ROWS.slice(2)).map(([k, label, href]) => <tr key={k}><td className="py-1.5"><Link href={href} className="hover:text-brand-2">{label}</Link></td><td className="text-right font-semibold tabular-nums">{a[k].toLocaleString('en-US')}</td>{compare && <td className="w-2/5 py-1.5 pl-4 text-xs text-muted">{compare[k]}</td>}</tr>)}
          {own.map(([label, value, href]) => <tr key={label}><td className="py-1.5"><Link href={href} className="hover:text-brand-2">{label}</Link></td><td className="whitespace-nowrap text-right font-semibold tabular-nums">{value}</td>{compare && <td />}</tr>)}
        </tbody>
      </table>
      {own.length > 0 && <p className="mt-2 text-xs text-muted">Journal, client hours and money stay in CareerOS. Tools connected with an access token do not get them.</p>}
    </Card>
  );
}

function ReportView({ r }: { r: any }) {
  const tierLabel = useLocationLabels();
  return (
    <div className="space-y-4">
      <div className="text-xs text-muted">{r.type === 'monthly' ? `${r.label}, the last complete month` : `${fmtDateTime(r.periodStart)} to ${fmtDateTime(r.periodEnd)}`}</div>
      {r.type !== 'monthly' && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="New jobs" value={r.newJobs} href="/jobs" />
        <Stat label="Applications sent" value={r.applied} href="/applications" />
        <Stat label="Interviews next 7 days" value={r.upcomingInterviews} href="/interviews" />
        <Stat label="Follow-ups due" value={r.followUpsDue} href="/applications" />
      </div>}
      {r.scanSummary && <ScanSummary s={r.scanSummary} />}
      {r.funnel && r.funnel.applied > 0 && <Notice>Of {r.funnel.applied} sent in {r.label}: {r.funnel.responded} answered, {r.funnel.interviewed} led to an interview, {r.funnel.offers} to an offer{r.funnel.waiting ? `, ${r.funnel.waiting} still waiting` : ''}.</Notice>}
      {r.activity && <Activity a={r.activity} compare={r.compare} />}
      {r.search && <Notice tone={r.search.status === 'completed' ? 'brand' : 'amber'}>Research run: {r.search.status} · {r.search.totals?.fetched ?? 0} fetched · {r.search.totals?.created ?? 0} new</Notice>}
      {r.sourceFailures?.length > 0 && <Notice tone="red">Sources that failed in this period: {r.sourceFailures.map((f: any) => `${f.label ?? r.scanSummary?.sources?.[f._id]?.label ?? f._id} (${f.n}×)`).join(', ')}. See Integrations → Run history.</Notice>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Top new matches" className="lg:col-span-2">
          {!r.topNew?.length ? <p className="text-sm text-muted">No new matched jobs in this period.</p> : (
            <ul className="divide-y divide-line">
              {r.topNew.map((m: any) => (
                <li key={m._id} className="flex items-center gap-3 py-2">
                  <MatchRing score={m.score} size={36} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/job/${m.job._id}`} className="text-sm font-medium hover:text-brand-2">{m.job.title}</Link>
                    <div className="text-xs text-muted">{m.job.company} · {m.job.location}</div>
                  </div>
                  <Badge>{tierLabel[m.job.locationTier as number] ?? 'Other'}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Skill gaps in your matches now">
          {!r.topSkillGaps?.length ? <p className="text-sm text-muted">None yet.</p> : <div className="flex flex-wrap gap-1.5">{r.topSkillGaps.map((g: any) => <Badge key={g.skill} tone="red">{g.skill} · {g.jobs}{g.of ? ` of ${g.of}` : ''} jobs</Badge>)}</div>}
        </Card>
      </div>
    </div>
  );
}

type Tab = 'career' | 'daily' | 'weekly' | 'history';
const NAMES: Record<string, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };

function Inner() {
  const wanted = useSearchParams().get('tab');
  const router = useRouter();
  const tab: Tab = wanted === 'daily' || wanted === 'weekly' || wanted === 'history' ? wanted : 'career';
  const setTab = (t: Tab) => router.replace(t === 'career' ? '/reports' : `/reports?tab=${t}`, { scroll: false });
  const live = useApi<any>(['report-preview', tab], tab === 'daily' || tab === 'weekly' ? `/reports/preview?type=${tab}` : null);
  const list = useApi<any[]>(['reports'], '/reports');
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Career report" subtitle="Everything moving in your career, from your own data. Sample sizes are shown so small numbers aren’t over-read." actions={<LinkButton href="/analytics">Job search analytics</LinkButton>} />
      <Tabs label="Reports" value={tab} onChange={setTab} items={[{ value: 'career', label: 'Month or week' }, { value: 'daily', label: 'Last 24 hours' }, { value: 'weekly', label: 'Last 7 days' }, { value: 'history', label: 'Saved', count: list.data?.length }]} />
      <div className="mt-5">
        {tab === 'career' ? <CareerReport /> : tab !== 'history' ? (live.isLoading ? <Loading /> : live.isError ? <ErrorBox error={live.error} retry={() => live.refetch()} /> : live.data && <ReportView r={live.data} />) : list.isLoading ? <Loading /> : list.isError ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !list.data?.length ? (
          <Empty title="No saved reports yet" body={<>The daily, weekly and monthly report rules in <Link className="text-brand-2" href="/automation">Automation</Link> save them on a schedule.</>} />
        ) : (
          <div className="space-y-2">
            {list.data.map((r) => (
              <Card key={r._id} title={<button className="text-left" aria-expanded={open === r._id} onClick={() => setOpen(open === r._id ? null : r._id)}>{NAMES[r.type]} report · {r.type === 'monthly' ? r.data?.label : fmtDate(r.periodEnd)} <span className="text-xs font-normal text-muted">({r.data?.newJobs ?? 0} new jobs, {r.data?.applied ?? 0} applied)</span></button>}>
                {open === r._id ? <ReportView r={r.data} /> : null}
              </Card>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export default function Reports() {
  return <Suspense fallback={<Loading />}><Inner /></Suspense>;
}
