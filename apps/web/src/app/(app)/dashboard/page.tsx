'use client';

import { AlarmClock, BadgeCheck, Building2, CalendarClock, CheckSquare, Contact, FileWarning, Flag, GraduationCap, Mic, RefreshCw, MessageSquareReply, ShieldCheck, Target, Workflow, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { rateText, type Rate } from '@/components/rate-ranges';
import { Badge, Button, Card, ErrorBox, Initials, Kpi, LinkButton, Loading, MatchPill, Notice, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, fmtDate, fmtDay, fmtTime, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { LANE, age, applyHref, short } from '@/lib/lanes';

const ICONS: Record<string, LucideIcon> = { interview: Mic, approval: ShieldCheck, application: CalendarClock, reply: MessageSquareReply, contact: Contact, client: Building2, action: CheckSquare, goal: Flag, learning: GraduationCap, certificate: BadgeCheck, outcome: AlarmClock, automation: Workflow, matches: Target };
const WHEN: Record<string, { label: string; tone: 'brand' | 'red' | 'amber' | 'default' }> = { now: { label: 'today', tone: 'brand' }, overdue: { label: 'overdue', tone: 'red' }, today: { label: 'due today', tone: 'amber' }, tomorrow: { label: 'tomorrow', tone: 'default' }, soon: { label: '', tone: 'default' }, open: { label: 'waiting', tone: 'default' } };
const SHOWN = 7;
const BEFORE = APPLICATION_STATUSES.slice(0, APPLICATION_STATUSES.indexOf('applied'));
const ACTIVE = ['applied', 'assessment', 'interview', 'offer'];

/** Everything that is due, from every part of CareerOS, in one list. What has an end can be ticked off here. */
function Attention() {
  const q = useApi<any>(['briefing'], '/dashboard/briefing');
  const [all, setAll] = useState(false);
  const done = useAction((id: string) => api('/home/done', { body: { id } }), { success: 'Done', invalidate: [['applications'], ['contacts'], ['goals'], ['meetings']] });
  // New matches have their own cards above.
  const items: any[] = (q.data?.items ?? []).filter((i: any) => i.kind !== 'matches');
  return (
    <Card title="Needs your attention" className="min-w-0" actions={<Link href="/inbox" className="text-[13px] font-semibold text-brand-2 hover:underline">Open inbox</Link>}>
      {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !items.length ? <p className="text-sm text-muted">Nothing is due today or in the next seven days.</p> : (
        <>
          <ul>
            {(all ? items : items.slice(0, SHOWN)).map((i) => {
              const Icon = ICONS[i.kind] ?? FileWarning;
              const w = WHEN[i.when] ?? WHEN.open;
              return (
                <li key={i.id} className="flex items-start gap-3 border-t border-line py-3 text-sm">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center">
                    {i.tick ? <input type="checkbox" className="size-4.5" checked={done.isPending && done.variables === i.id} disabled={done.isPending} aria-label={`Done: ${i.title}`} onChange={() => done.mutate(i.id)} /> : <Icon className="size-4 text-muted" aria-hidden />}
                  </span>
                  <Link href={i.link} className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-1 hover:text-brand-2">
                    <span className="min-w-0 flex-1 basis-44"><span className="block break-words font-medium">{i.title}</span>{i.detail && <span className="block text-[13px] text-muted">{i.detail}</span>}</span>
                    <Badge tone={w.tone}>{i.when === 'soon' ? fmtDay(i.day) : w.label}</Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
          {items.length > SHOWN && <button type="button" className="mt-1 text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${items.length - SHOWN} more`}</button>}
          {q.data.total > items.length && all && <p className="mt-1 text-xs text-muted">{q.data.total - items.length} more are not shown.</p>}
        </>
      )}
    </Card>
  );
}

const LANE_NOTE: Record<string, string> = { local: 'Your own areas, best match first', remote: 'Remote roles, best match first', freelance: 'Hiring posts and projects' };
const LANE_ALL: Record<string, string> = { local: '/jobs?lane=local', remote: '/jobs?lane=remote', freelance: '/jobs/freelance' };

function LaneCard({ lane }: { lane: any }) {
  return (
    <section aria-label={lane.title} className="flex min-w-0 flex-col rounded-card border border-line bg-panel px-4.5 pb-4 pt-4.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <span aria-hidden className={`mt-2 size-2.5 shrink-0 rounded-full ${LANE[lane.lane].dot}`} />
          <div className="min-w-0"><h2 className="text-[17px] font-bold leading-snug">{lane.title}</h2><p className="mt-0.5 text-[13px] text-muted">{!lane.items.length || lane.fresh ? LANE_NOTE[lane.lane] : 'Nothing new today. The best that are still open:'}</p></div>
        </div>
        <Badge>{lane.new} new</Badge>
      </div>
      <ul className="mt-3">
        {lane.items.map((j: any) => {
          const lead = lane.lane === 'freelance';
          const pay = j.salaryText || j.budget;
          return (
            <li key={j._id} className="flex gap-3 border-t border-line py-3.5">
              <Initials name={(lead && j.authorName) || j.company || j.title} />
              <div className="min-w-0 flex-1">
                <Link href={lead ? `/jobs/freelance?open=${j._id}` : `/job/${j._id}`} className="block break-words text-[15px] font-semibold leading-snug hover:text-brand-2">{j.title}</Link>
                <p className="mt-0.5 break-words text-[13px] text-muted">{[lead && j.authorName ? `Posted by ${j.authorName}` : j.company, short(j.location, 40)].filter(Boolean).join(' · ') || 'Company and place not given'}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5"><Badge>{j.sourceLabel ?? j.source}</Badge>{pay ? <Badge>{short(pay, 28)}</Badge> : lead ? <Badge>Budget not stated</Badge> : null}<Badge>{age(j)}</Badge></div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2"><MatchPill score={j.score} /><LinkButton size="sm" variant="primary" href={applyHref({ _id: j._id, lane: lane.lane })} aria-label={`${lead ? 'Reply to' : 'Apply for'} ${j.title}`}>{lead ? 'Reply' : 'Apply'}</LinkButton></div>
            </li>
          );
        })}
      </ul>
      {!lane.items.length && <p className="border-t border-line py-4 text-sm text-muted">No open listing here reaches your threshold yet.</p>}
      <Link href={LANE_ALL[lane.lane]} className="mt-auto border-t border-line pt-3 text-[13px] font-semibold text-brand-2 hover:underline">{lane.new ? `See all ${lane.new} →` : 'Open this list →'}</Link>
    </section>
  );
}

/** What the last scan read, source by source. */
function LastScan({ scan, threshold }: { scan: any; threshold: number }) {
  const [all, setAll] = useState(false);
  const rows: any[] = (scan?.sources ?? []).slice().sort((a: any, b: any) => b.matched - a.matched || b.checked - a.checked);
  return (
    <Card className="min-w-0" title={scan ? (sameDay(scan.startedAt) && Number(fmtTime(scan.startedAt).slice(0, 2)) < 12 ? 'This morning’s scan' : 'Last scan') : 'Last scan'} actions={<Link href="/automation" className="text-[13px] font-semibold text-brand-2 hover:underline">Edit schedule</Link>}>
      {!scan ? <p className="text-sm text-muted">No scan has run yet. Press “Run scan now”, or wait for the next one.</p> : (
        <>
          <ul>
            {(all ? rows : rows.slice(0, 6)).map((r) => (
              <li key={r.key} className="flex items-center justify-between gap-3 border-t border-line py-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                {r.state === 'read' ? <><span className="shrink-0 text-muted tabular-nums">{r.checked} checked</span><span className="w-24 shrink-0 text-right font-semibold tabular-nums">{r.matched} matched</span></> : <Badge tone={r.state === 'failed' ? 'red' : 'default'} title={r.note}>{r.state === 'failed' ? 'did not answer' : 'waited its turn'}</Badge>}
              </li>
            ))}
          </ul>
          {rows.length > 6 && <button type="button" className="mb-2 text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length} sources`}</button>}
          <p className="text-[13px] text-muted">“Matched” counts new listings from {threshold}%. {scan.duplicates ? `${scan.duplicates} ${scan.duplicates === 1 ? 'duplicate was' : 'duplicates were'} merged, so one opening shows once with all its sources.` : 'The same opening on two boards shows once, with all its sources.'}{scan.filtered ? ` ${scan.filtered} left out by your own rules.` : ''}</p>
        </>
      )}
    </Card>
  );
}

const sameDay = (d: string) => fmtDate(d) === fmtDate(new Date());
const parts = (o: Record<string, number>, names: Record<string, string>) => Object.entries(names).filter(([k]) => o[k]).map(([k, n]) => `${o[k]} ${n}`).join(' · ');

function hello() {
  const h = Number(fmtTime(new Date()).slice(0, 2));
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

interface Fact { label: string; value: ReactNode; note?: string; href: string }
function Facts({ title, facts }: { title: string; facts: Fact[] }) {
  return (
    <Card title={title} className="min-w-0">
      <dl className="space-y-2.5 text-sm">
        {facts.map((f) => (
          <div key={f.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
            <dt className="text-muted"><Link href={f.href} className="hover:text-brand-2">{f.label}</Link></dt>
            <dd className="font-semibold tabular-nums">{f.value}</dd>
            {f.note && <dd className="col-span-2 text-xs text-muted">{f.note}</dd>}
          </div>
        ))}
      </dl>
    </Card>
  );
}
const rate = (label: string, r: Rate, what: string): Fact => ({ label, value: r.pct == null ? `${r.k} of ${r.n}` : `${Math.round(r.pct)}%`, note: r.pct == null ? undefined : `${r.k} of ${r.n} ${what}, ${rateText(r).replace(/^.*?\(/, '').replace(')', '')}`, href: '/analytics' });

/** Counts from every part of CareerOS. */
function AtAGlance({ x }: { x: any }) {
  const a = x.areas;
  const sum = (keys: string[]) => keys.reduce((s, k) => s + (x.applicationsByStatus[k] ?? 0), 0);
  const parts = (keys: string[]) => keys.filter((k) => x.applicationsByStatus[k]).map((k) => `${APPLICATION_STATUS_LABELS[k as keyof typeof APPLICATION_STATUS_LABELS]} ${x.applicationsByStatus[k]}`).join(' · ') || undefined;
  const resume: Fact = { label: 'Newest resume', href: '/resume-studio', value: a.resume.days == null ? 'none' : a.resume.days === 0 ? 'today' : plural(a.resume.days, 'day') + ' old', note: a.resume.state === 'facts_missing' ? `${plural(a.resume.newerFacts, 'confirmed fact')} added since` : a.resume.state === 'old' ? 'More than half a year old' : a.resume.name ?? undefined };
  return (
    <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
  );
}

export default function Today() {
  // A scan that runs in the background: look every few seconds until a newer one is finished.
  const [asked, setAsked] = useState<{ before: string | null; until: number } | null>(null);
  const running = (scan: any) => !!asked && (scan?.startedAt ?? null) === asked.before && Date.now() < asked.until;
  const t = useApi<any>(['dashboard', 'today'], '/home/today', { refetchInterval: (x) => (running(x.state.data?.scan) ? 4000 : 60_000) });
  const d = useApi<any>(['dashboard'], '/dashboard');
  const due = useApi<any>(['briefing'], '/dashboard/briefing');
  const settings = useApi<any>(['settings'], '/settings');
  const hide = useAction(() => api('/settings/onboarding', { method: 'PUT', body: { finished: true } }), { invalidate: [['settings']] });
  const scan = useAction(() => api<any>('/automation/scan/run', { method: 'POST' }), { success: (r) => (r.queued ? 'The scan has started. New matches appear here when it is done.' : 'Scan finished'), invalidate: [['jobs'], ['search-history'], ['runs'], ['matches']], onSuccess: (r) => { if (r.queued) setAsked({ before: t.data?.scan?.startedAt ?? null, until: Date.now() + 15 * 60_000 }); } });
  const client = useQueryClient();
  const over = !!asked && !!t.data && !running(t.data.scan);
  useEffect(() => {
    if (!over) return;
    setAsked(null);
    for (const k of [['dashboard'], ['briefing'], ['nav']]) void client.invalidateQueries({ queryKey: k });
    void client.invalidateQueries({ type: 'inactive', refetchType: 'none' });
  }, [over, client]);
  if (t.isLoading) return <Loading rows={6} />;
  if (t.isError) return <ErrorBox error={t.error} retry={() => t.refetch()} />;
  const y = t.data;
  const x = d.data;
  const n = y.newMatches.total;
  const late = (due.data?.items ?? []).filter((i: any) => ['application', 'contact'].includes(i.kind) && ['overdue', 'today'].includes(i.when));
  const overdue = late.filter((i: any) => i.when === 'overdue').length;
  const s = y.scan;
  const setup = settings.data?.onboarding && !settings.data.onboarding.finishedAt ? settings.data.onboarding.step ?? 1 : 0;
  const who = y.replies.items.reduce((o: any, r: any) => { const k = r.category === 'recruiter' ? 'recruiter' : r.category === 'client' ? 'client' : 'other'; return { ...o, [k]: (o[k] ?? 0) + 1 }; }, {});
  const read = (s?.sources ?? []).filter((r: any) => r.state === 'read').length;
  return (
    <>
      <PageHeader
        eyebrow={`${new Date(`${y.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })} · ${hello()}`}
        title={n ? `${n} new ${n === 1 ? 'match' : 'matches'} since yesterday` : 'No new matches since yesterday'}
        subtitle={s ? `The last scan ran ${sameDay(s.startedAt) ? 'today' : `on ${fmtDate(s.startedAt)}`}, ${fmtTime(s.startedAt)}${s.finishedAt ? `–${fmtTime(s.finishedAt)}` : ''}, and checked ${s.checked} postings from ${plural(read, 'source')} against your profile.` : 'No scan has run yet. It reads your job sources and scores every listing against your profile.'}
      />
      <div className="mb-5 flex flex-wrap gap-2.5">
        <Button onClick={() => scan.mutate(undefined)} loading={scan.isPending || running(s)}><RefreshCw className="size-4" /> {running(s) ? 'Scan is running' : 'Run scan now'}</Button>
        <LinkButton href={n ? '/jobs?fresh=true' : '/jobs'} variant="primary">Review all matches</LinkButton>
      </div>
      {setup > 0 && <div className="mb-4"><Notice>Your setup stopped at step {setup} of 4. <Link href="/onboarding" className="font-semibold underline">Go on with the setup</Link> or <button type="button" className="font-semibold underline" onClick={() => hide.mutate(undefined)}>hide this</button>.</Notice></div>}
      {!setup && !y.setup.sources && <div className="mb-4"><Notice tone="amber">No job source is switched on yet, so a scan finds nothing. <Link href="/automation" className="text-brand-2 underline">Choose your sources</Link>.</Notice></div>}
      {x && x.profileCompleteness < 80 && (
        <div className="mb-4">
          <Notice tone="amber">
            Your profile is {x && x.profileCompleteness}% complete{x.unverifiedItems ? ` and has ${x.unverifiedItems} AI-extracted item(s) to review` : ''}. Matching only counts verified or user-entered facts. <Link href="/profile" className="text-brand-2 underline">Review profile</Link>
          </Notice>
        </div>
      )}
      {x?.startingPreferences && (
        <div className="mb-4">
          <Notice>Your target roles and job places are still the ones CareerOS starts with. <Link href="/profile?tab=edit" className="text-brand-2 underline">Set your own</Link>, so searches and scores fit you.</Notice>
        </div>
      )}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Kpi label="New matches" value={n} hint={parts(y.newMatches.lanes, { local: 'local', remote: 'remote', freelance: 'freelance', other: 'elsewhere' }) || `From ${y.threshold}% in the last 24 hours`} href="/jobs?fresh=true" />
        <Kpi label="Applied this week" value={y.applied.total} hint={y.applied.by.slice(0, 3).map((b: any) => `${b.n} ${b.channel}`).join(' · ') || 'Since Monday'} href="/applications" />
        <Kpi label="Replies waiting" value={y.replies.total} hint={y.replies.total ? [who.recruiter && plural(who.recruiter, 'recruiter'), who.client && plural(who.client, 'client'), who.other && `${who.other} other`].filter(Boolean).join(' · ') : 'Nobody waits for your answer'} href="/inbox" />
        <Kpi label="Follow-ups due" value={late.length} hint={overdue ? `${overdue} overdue` : late.length ? 'Due today' : 'None due today'} href="#due" />
      </div>
      <div className="mb-5 grid gap-4 xl:grid-cols-3">{y.lanes.map((l: any) => <LaneCard key={l.lane} lane={l} />)}</div>
      <div id="due" className="mb-5 grid scroll-mt-4 items-start gap-4 lg:grid-cols-2">
        <Attention />
        <LastScan scan={s} threshold={y.threshold} />
      </div>
      <h2 className="mb-3 mt-8 text-lg font-bold">At a glance</h2>
      {d.isLoading ? <Loading rows={3} /> : d.isError ? <ErrorBox error={d.error} retry={() => d.refetch()} /> : <AtAGlance x={x} />}
    </>
  );
}
