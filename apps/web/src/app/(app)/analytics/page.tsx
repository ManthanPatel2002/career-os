'use client';

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useState } from 'react';
import { RateRanges, rateText } from '@/components/rate-ranges';
import { Card, Empty, ErrorBox, Loading, Notice, PageHeader, Select, Stat } from '@/components/ui';
import { useApi } from '@/lib/hooks';

const AX = { stroke: '#8b8ba7', fontSize: 11, tickLine: false, axisLine: false } as const;
const TT = { contentStyle: { background: '#17172a', border: '1px solid #2a2a44', borderRadius: 8, fontSize: 12 }, labelStyle: { color: '#e6e6f0' }, cursor: { fill: 'rgba(139,92,246,0.08)' } } as const;
const C1 = '#8b5cf6';

function Chart({ title, data, children, empty = 'No data for this period yet.' }: { title: string; data: unknown[] | undefined; children: React.ReactElement; empty?: string }) {
  return (
    <Card title={title}>
      {data && data.length ? <div className="h-60"><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div> : <p className="py-10 text-center text-sm text-muted">{empty}</p>}
    </Card>
  );
}

export default function Analytics() {
  const [days, setDays] = useState(30);
  const q = useApi<any>(['analytics', days], `/analytics?days=${days}`);
  const d = q.data;
  return (
    <>
      <PageHeader
        title="Analytics"
        subtitle="Every number is counted from your own records. Rates describe your history, not a prediction of hiring outcomes."
        actions={
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
            {[7, 30, 90, 180, 365].map((n) => <option key={n} value={n}>Last {n} days</option>)}
          </Select>
        }
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} />}
      {d && (
        <div className="space-y-4">
          {d.note && <Notice tone="amber">{d.note}</Notice>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Applied" value={d.funnel.applied} />
            <Stat label="Answered" value={d.funnel.responded} hint={rateText(d.rates.responseRate)} />
            <Stat label="Interviewed" value={d.funnel.interviewed} hint={rateText(d.rates.interviewRate)} />
            <Stat label="Offers" value={d.funnel.offers} hint={rateText(d.rates.offerRate)} />
            <Stat label="Still waiting" value={d.funnel.waiting} hint="No answer yet, so rates can still rise" />
            <Stat label="Days to first answer" value={d.daysToResponse.median ?? '—'} hint={d.daysToResponse.n ? `Middle value of ${d.daysToResponse.n}` : 'No dated answers yet'} />
          </div>
          <RateRanges title="Where applications get answers" {...d.bySource} minSample={d.minSample} empty="Appears after your first application in this period." />
          <div className="grid gap-4 lg:grid-cols-2">
            <RateRanges title="By match score" {...d.byScore} minSample={d.minSample} empty="Appears once you apply to scored jobs." />
            <RateRanges title="By resume version" {...d.byResume} minSample={d.minSample} empty="Appears once applications name the resume they used." />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Chart title="Applications per week" data={d.applicationsPerWeek}>
              <BarChart data={d.applicationsPerWeek}><CartesianGrid stroke="#2a2a44" vertical={false} /><XAxis dataKey="week" {...AX} /><YAxis allowDecimals={false} {...AX} width={28} /><Tooltip {...TT} /><Bar dataKey="count" name="Applications" fill={C1} radius={[4, 4, 0, 0]} /></BarChart>
            </Chart>
            <Chart title="Jobs discovered per day" data={d.jobsDiscoveredPerDay}>
              <LineChart data={d.jobsDiscoveredPerDay}><CartesianGrid stroke="#2a2a44" vertical={false} /><XAxis dataKey="date" {...AX} /><YAxis allowDecimals={false} {...AX} width={28} /><Tooltip {...TT} /><Line dataKey="count" name="Jobs" stroke={C1} strokeWidth={2} dot={false} /></LineChart>
            </Chart>
            <Chart title="Match score distribution (all matches)" data={d.matchScoreDistribution}>
              <BarChart data={d.matchScoreDistribution}><CartesianGrid stroke="#2a2a44" vertical={false} /><XAxis dataKey="range" {...AX} /><YAxis allowDecimals={false} {...AX} width={28} /><Tooltip {...TT} /><Bar dataKey="count" name="Jobs" fill={C1} radius={[4, 4, 0, 0]} /></BarChart>
            </Chart>
            <Card title="Top skill gaps in good-fit jobs (score ≥ 50)">
              {d.topSkillGaps?.length ? (
                <ul className="space-y-1.5">
                  {d.topSkillGaps.slice(0, 12).map((g: any) => {
                    const max = g.of;
                    return (
                      <li key={g.skill} className="flex items-center gap-3 text-sm">
                        <span className="w-32 truncate">{g.skill}</span>
                        <div className="h-2 flex-1 rounded bg-panel-2"><div className="h-2 rounded bg-brand" style={{ width: `${(g.jobs / max) * 100}%` }} /></div>
                        <span className="w-20 whitespace-nowrap text-right text-xs text-muted">{g.jobs} of {g.of}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : <Empty title="No skill gaps yet" body="Import jobs and compute matches first." />}
            </Card>
          </div>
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
        </div>
      )}
    </>
  );
}
