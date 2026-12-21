'use client';

import Link from 'next/link';
import { JobCard } from '@/components/jobs';
import { Button, Card, Empty, ErrorBox, Loading, Notice, PageHeader, Stat } from '@/components/ui';
import { APPLICATION_STATUS_LABELS, fmtDateTime, ago } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

export default function Dashboard() {
  const d = useApi<any>(['dashboard'], '/dashboard');
  if (d.isLoading) return <Loading rows={6} />;
  if (d.isError) return <ErrorBox error={d.error} retry={() => d.refetch()} />;
  const x = d.data;
  const active = ['applied', 'assessment', 'interview', 'offer'].reduce((s, k) => s + (x.applicationsByStatus[k] ?? 0), 0);
  return (
    <>
      <PageHeader title="Dashboard" subtitle={x.lastSearch ? `Last job search ${ago(x.lastSearch.createdAt)} · ${x.lastSearch.status}` : 'No job search has run yet.'} actions={<Link href="/jobs"><Button variant="primary">Run job research</Button></Link>} />
      {x.profileCompleteness < 80 && (
        <div className="mb-4">
          <Notice tone="amber">
            Your profile is {x.profileCompleteness}% complete{x.unverifiedItems ? ` and has ${x.unverifiedItems} AI-extracted item(s) to review` : ''}. Matching only counts verified or user-entered facts. <Link href="/profile" className="text-brand-2 underline">Review profile</Link>
          </Notice>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Stat label="Open listings" value={x.jobsTotal} href="/jobs" />
        <Stat label="New in 24h" value={x.jobsNew24h} href="/jobs" />
        <Stat label="High matches (75+)" value={x.highMatches} href="/matches" />
        <Stat label="Freelance leads" value={x.freelance} href="/jobs/freelance" />
        <Stat label="Active applications" value={active} href="/applications" />
        <Stat label="Recruiters to follow up" value={x.recruitersDue} href="/recruiters" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Top matches" actions={<Link href="/matches" className="text-xs text-brand-2">All matches →</Link>}>
            {x.topMatches.length ? (
              <div className="space-y-2">
                {x.topMatches.map((m: any) => (
                  <JobCard key={m._id} job={{ ...m.job, match: { score: m.score, result: m.result } }} />
                ))}
              </div>
            ) : (
              <Empty title="No scored jobs yet" body="Enable job sources in Integrations, then run Job Research. Each listing is scored against your verified profile." action={<Link href="/integrations"><Button size="sm">Open Integrations</Button></Link>} />
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Pipeline">
            <ul className="space-y-1.5 text-sm">
              {Object.entries(x.applicationsByStatus)
                .filter(([k]) => k !== 'archived')
                .map(([k, n]) => (
                  <li key={k} className="flex justify-between">
                    <span className="text-muted">{APPLICATION_STATUS_LABELS[k as keyof typeof APPLICATION_STATUS_LABELS]}</span>
                    <span className="font-medium">{n as number}</span>
                  </li>
                ))}
            </ul>
          </Card>
          <Card title="Follow-ups due">
            {x.followUps.length ? (
              <ul className="space-y-1.5 text-sm">
                {x.followUps.map((f: any) => (
                  <li key={f._id}>
                    <Link href={`/applications/${f._id}`} className="hover:text-brand-2">{f.title} @ {f.company}</Link>
                    <div className="text-xs text-muted">{fmtDateTime(f.followUpAt)}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nothing due.</p>
            )}
          </Card>
          <Card title="Upcoming interviews">
            {x.interviews.length ? (
              <ul className="space-y-1.5 text-sm">
                {x.interviews.map((i: any) => (
                  <li key={i._id}>
                    {i.company ?? i.title} · {i.type}
                    <div className="text-xs text-muted">{fmtDateTime(i.scheduledAt)}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">None in the next 7 days.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
