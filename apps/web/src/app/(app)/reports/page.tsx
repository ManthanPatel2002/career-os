'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, Empty, Loading, MatchRing, Notice, PageHeader, Stat, Tabs } from '@/components/ui';
import { LOCATION_TIER_LABELS, fmtDate, fmtDateTime } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

function ReportView({ r }: { r: any }) {
  return (
    <div className="space-y-4">
      <div className="text-xs text-muted">{fmtDateTime(r.periodStart)} → {fmtDateTime(r.periodEnd)}</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="New jobs" value={r.newJobs} href="/jobs" />
        <Stat label="Applications sent" value={r.applied} href="/applications" />
        <Stat label="Interviews next 7 days" value={r.upcomingInterviews} href="/interviews" />
        <Stat label="Follow-ups due" value={r.followUpsDue} href="/applications" />
      </div>
      {r.funnel && <Notice>Week funnel: {r.funnel.applied} applied · {r.funnel.responded} responded · {r.funnel.interviewed} interviews · {r.funnel.offers} offers</Notice>}
      {r.search && <Notice tone={r.search.status === 'completed' ? 'brand' : 'amber'}>Research run: {r.search.status} · {r.search.totals?.fetched ?? 0} fetched · {r.search.totals?.created ?? 0} new</Notice>}
      {r.sourceFailures?.length > 0 && <Notice tone="red">Sources that failed in this period: {r.sourceFailures.map((f: any) => `${f._id} (${f.n}×)`).join(', ')}. See Integrations → Run history.</Notice>}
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
                  <Badge>{LOCATION_TIER_LABELS[m.job.locationTier as keyof typeof LOCATION_TIER_LABELS] ?? 'Other'}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Skill gaps to work on">
          {!r.topSkillGaps?.length ? <p className="text-sm text-muted">None yet.</p> : <div className="flex flex-wrap gap-1.5">{r.topSkillGaps.map((g: any) => <Badge key={g.skill} tone="red">{g.skill} · {g.jobs}</Badge>)}</div>}
        </Card>
      </div>
    </div>
  );
}

export default function Reports() {
  const [tab, setTab] = useState<'daily' | 'weekly' | 'history'>('daily');
  const live = useApi<any>(['report-preview', tab], tab === 'history' ? null : `/reports/preview?type=${tab}`);
  const list = useApi<any[]>(['reports'], '/reports');
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Reports" subtitle="Daily and weekly summaries. Live views are computed now; saved reports come from your automation rules." />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'daily', label: 'Today (live)' }, { value: 'weekly', label: 'This week (live)' }, { value: 'history', label: `Saved (${list.data?.length ?? 0})` }]} />
      <div className="mt-4">
        {tab !== 'history' ? (live.isLoading ? <Loading /> : live.data && <ReportView r={live.data} />) : list.isLoading ? <Loading /> : !list.data?.length ? (
          <Empty title="No saved reports yet" body={<>Create a <Link className="text-brand-2" href="/automation">“Job research” or “Weekly report”</Link> automation rule to save them on a schedule.</>} />
        ) : (
          <div className="space-y-2">
            {list.data.map((r) => (
              <Card key={r._id} title={<button className="text-left" onClick={() => setOpen(open === r._id ? null : r._id)}>{r.type === 'weekly' ? 'Weekly' : 'Daily'} report · {fmtDate(r.periodEnd)} <span className="text-xs font-normal text-muted">({r.data?.newJobs ?? 0} new jobs, {r.data?.applied ?? 0} applied)</span></button>}>
                {open === r._id ? <ReportView r={r.data} /> : null}
              </Card>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
