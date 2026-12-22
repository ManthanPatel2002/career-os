'use client';

import { AlarmClock, BadgeCheck, Building2, CalendarClock, CheckSquare, Contact, FileWarning, Flag, GraduationCap, Mic, ShieldCheck, Target, Workflow, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { JobCard } from '@/components/jobs';
import { rateText, type Rate } from '@/components/rate-ranges';
import { Badge, Button, Card, Empty, ErrorBox, Loading, Notice, PageHeader, LinkButton } from '@/components/ui';
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, ago, fmtDay } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

const ICONS: Record<string, LucideIcon> = { interview: Mic, approval: ShieldCheck, application: CalendarClock, contact: Contact, client: Building2, action: CheckSquare, goal: Flag, learning: GraduationCap, certificate: BadgeCheck, outcome: AlarmClock, automation: Workflow, matches: Target };
const WHEN: Record<string, { label: string; tone: 'brand' | 'red' | 'amber' | 'default' }> = { now: { label: 'today', tone: 'brand' }, overdue: { label: 'overdue', tone: 'red' }, today: { label: 'due today', tone: 'amber' }, tomorrow: { label: 'tomorrow', tone: 'default' }, soon: { label: '', tone: 'default' }, open: { label: 'waiting', tone: 'default' } };
const SHOWN = 7;
const BEFORE = APPLICATION_STATUSES.slice(0, APPLICATION_STATUSES.indexOf('applied'));
const ACTIVE = ['applied', 'assessment', 'interview', 'offer'];

/** Everything that is due, from every part of CareerOS, in one list. */
function Attention() {
  const q = useApi<any>(['briefing'], '/dashboard/briefing');
  const [all, setAll] = useState(false);
  const items: any[] = q.data?.items ?? [];
  return (
    <Card title="Needs your attention" actions={q.data ? <span className="text-xs text-muted">{fmtDay(q.data.date)}</span> : null}>
      {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !items.length ? <p className="text-sm text-muted">Nothing is due today or in the next seven days.</p> : (
        <>
          <ul className="divide-y divide-line">
            {(all ? items : items.slice(0, SHOWN)).map((i) => {
              const Icon = ICONS[i.kind] ?? FileWarning;
              const w = WHEN[i.when] ?? WHEN.open;
              return (
                <li key={i.id}>
                  <Link href={i.link} className="flex items-start gap-3 py-2.5 text-sm hover:text-brand-2">
                    <Icon className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                    <span className="min-w-0 flex-1"><span className="block break-words">{i.title}</span>{i.detail && <span className="block text-xs text-muted">{i.detail}</span>}</span>
                    <Badge tone={w.tone}>{i.when === 'soon' ? fmtDay(i.day) : w.label}</Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
          {items.length > SHOWN && <button type="button" className="mt-2 text-xs text-brand-2 hover:underline" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${items.length - SHOWN} more`}</button>}
          {q.data.total > items.length && all && <p className="mt-1 text-xs text-muted">{q.data.total - items.length} more are not shown.</p>}
        </>
      )}
    </Card>
  );
}

interface Fact { label: string; value: ReactNode; note?: string; href: string }
function Facts({ title, facts }: { title: string; facts: Fact[] }) {
  return (
    <Card title={title} className="min-w-0">
      <dl className="space-y-2.5 text-sm">
        {facts.map((f) => (
          <div key={f.label}>
            <div className="flex items-baseline justify-between gap-3"><dt className="text-muted"><Link href={f.href} className="hover:text-brand-2">{f.label}</Link></dt><dd className="shrink-0 font-semibold tabular-nums">{f.value}</dd></div>
            {f.note && <dd className="text-xs text-muted">{f.note}</dd>}
          </div>
        ))}
      </dl>
    </Card>
  );
}
const rate = (label: string, r: Rate, what: string): Fact => ({ label, value: r.pct == null ? `${r.k} of ${r.n}` : `${Math.round(r.pct)}%`, note: r.pct == null ? undefined : `${r.k} of ${r.n} ${what}, ${rateText(r).replace(/^.*?\(/, '').replace(')', '')}`, href: '/analytics' });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function Dashboard() {
  const d = useApi<any>(['dashboard'], '/dashboard');
  if (d.isLoading) return <Loading rows={6} />;
  if (d.isError) return <ErrorBox error={d.error} retry={() => d.refetch()} />;
  const x = d.data;
  const a = x.areas;
  const sum = (keys: string[]) => keys.reduce((s, k) => s + (x.applicationsByStatus[k] ?? 0), 0);
  const parts = (keys: string[]) => keys.filter((k) => x.applicationsByStatus[k]).map((k) => `${APPLICATION_STATUS_LABELS[k as keyof typeof APPLICATION_STATUS_LABELS]} ${x.applicationsByStatus[k]}`).join(' · ') || undefined;
  const resume: Fact = { label: 'Newest resume', href: '/resume-studio', value: a.resume.days == null ? 'none' : a.resume.days === 0 ? 'today' : plural(a.resume.days, 'day') + ' old', note: a.resume.state === 'facts_missing' ? `${plural(a.resume.newerFacts, 'confirmed fact')} added since` : a.resume.state === 'old' ? 'More than half a year old' : a.resume.name ?? undefined };
  return (
    <>
      <PageHeader title="Dashboard" subtitle={x.lastSearch ? `Last job search ${ago(x.lastSearch.createdAt)} · ${x.lastSearch.status}` : 'No job search has run yet.'} actions={<LinkButton href="/jobs" variant="primary">Run job research</LinkButton>} />
      {x.profileCompleteness < 80 && (
        <div className="mb-4">
          <Notice tone="amber">
            Your profile is {x.profileCompleteness}% complete{x.unverifiedItems ? ` and has ${x.unverifiedItems} AI-extracted item(s) to review` : ''}. Matching only counts verified or user-entered facts. <Link href="/profile" className="text-brand-2 underline">Review profile</Link>
          </Notice>
        </div>
      )}
      {x.startingPreferences && (
        <div className="mb-4">
          <Notice>Your target roles and job places are still the ones CareerOS starts with. <Link href="/profile" className="text-brand-2 underline">Set your own</Link>, so searches and scores fit you.</Notice>
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Attention />
          <Card title="Top matches" actions={<Link href="/matches" className="text-xs text-brand-2">All matches →</Link>}>
            {x.topMatches.length ? (
              <div className="space-y-2">
                {x.topMatches.slice(0, 5).map((m: any) => (
                  <JobCard key={m._id} job={{ ...m.job, match: { score: m.score, result: m.result } }} />
                ))}
              </div>
            ) : (
              <Empty title="No scored jobs yet" body="Enable job sources in Job Sources, then run Job Research. Each listing is scored against your verified profile." action={<LinkButton href="/integrations" size="sm">Open Job Sources</LinkButton>} />
            )}
          </Card>
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <Facts title="Opportunities" facts={[
            { label: 'Open listings', value: x.jobsTotal, href: '/jobs' },
            { label: 'New in 24 hours', value: x.jobsNew24h, href: '/jobs' },
            { label: 'Strong matches (75 or more)', value: x.highMatches, href: '/matches' },
            { label: 'Freelance listings', value: x.freelance, href: '/jobs/freelance' },
          ]} />
          <Facts title="Applications" facts={[
            { label: 'Not sent yet', value: sum(BEFORE), href: '/applications', note: parts(BEFORE) },
            { label: 'Active now', value: sum(ACTIVE), href: '/applications', note: parts(ACTIVE) },
            { label: 'Sent in the last year', value: x.year.applied, href: '/analytics' },
            { label: 'Waiting for an answer', value: x.year.waiting, href: '/applications' },
            rate('Answered', x.year.response, 'answered'),
            rate('Led to an interview', x.year.interview, 'interviewed'),
            rate('Led to an offer', x.year.offer, 'offered'),
          ]} />
          <Facts title="Contacts and freelance" facts={[
            { label: 'Contacts', value: a.contacts.total, note: a.contacts.recruiters ? plural(a.contacts.recruiters, 'recruiter') : undefined, href: '/contacts' },
            { label: 'Contacts to follow up', value: x.recruitersDue, href: '/contacts' },
            { label: 'Open freelance leads', value: a.freelance.leads, note: a.freelance.proposalsWaiting ? `${plural(a.freelance.proposalsWaiting, 'proposal')} waiting for an answer` : undefined, href: '/freelance' },
            { label: 'Client projects', value: a.freelance.projects, note: a.freelance.overdueInvoices ? `${plural(a.freelance.overdueInvoices, 'invoice')} overdue` : undefined, href: '/freelance' },
          ]} />
          <Facts title="Growth and presence" facts={[
            { label: 'Goals on track', value: `${a.goals.onTrack} of ${a.goals.active}`, note: [a.goals.behind && `${a.goals.behind} behind`, a.goals.notMeasured && `${a.goals.notMeasured} not measured yet`].filter(Boolean).join(', ') || undefined, href: '/goals' },
            { label: 'Learning, last 7 days', value: `${a.learning.minutes7d} min`, note: a.learning.plannedMinutes ? `${a.learning.plannedMinutes} min planned` : undefined, href: '/learning' },
            { label: 'Skills shown by your work', value: `${a.skills.shown} of ${a.skills.total}`, href: '/evidence' },
            { label: 'Portfolio score', value: a.portfolio.score == null ? 'not yet' : `${a.portfolio.score} of 100`, note: `${plural(a.portfolio.projects, 'project')} checked`, href: '/portfolio' },
            resume,
          ]} />
        </div>
      </div>
    </>
  );
}
