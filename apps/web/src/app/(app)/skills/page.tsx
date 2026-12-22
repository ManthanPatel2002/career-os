'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, Notice, PageHeader, Select, Stat, Tabs, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { GAP_LABELS, MIN_SAMPLE, PROFICIENCY_LABELS } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

type State = keyof typeof GAP_LABELS;
interface Row { skill: string; employers: number; required: number; pct: number; state: State; proficiency: number | null; helpedBy: string[]; learnFirst: string[]; learning?: { id: string; title: string; status: string } | null }
interface Gap { role: string; posts: number; employers: number; years: { median: number | null; posts: number }; rows: Row[]; covered: number; backed: number; next: { learn: Row[]; prove: Row[]; refresh: Row[] }; examples: Array<{ id: string; title: string; company: string | null }> }
interface MatrixSkill { id: string; name: string; category: string; strength: 'demonstrated' | 'supported' | 'self_reported'; proficiency: number | null; lastUsed: string | null; confirmed: boolean; refresh: boolean; employers: number; related: string[] }

const TONE: Record<State, 'green' | 'brand' | 'amber' | 'red' | 'default'> = { backed: 'green', refresh: 'brand', claimed: 'amber', unconfirmed: 'amber', missing: 'red' };
const LINK = 'text-brand-2 hover:underline';

/** How many employers name a skill. The number sits at the end of the bar, so the bar needs no axis. */
function Demand({ n, of }: { n: number; of: number }) {
  return (
    <div className="flex items-center gap-2" title={`${n} of ${of} employers name it`}>
      <div className="hidden h-2 w-40 shrink-0 sm:block"><div className="h-2 rounded-r bg-brand" style={{ width: `${Math.max(2, (n / of) * 100)}%` }} /></div>
      <span className="whitespace-nowrap text-xs text-muted">{n} of {of}</span>
    </div>
  );
}

function NextList({ title, rows, of, empty, intro, children }: { title: string; rows: Row[]; of: number; empty: string; intro?: React.ReactNode; children: (r: Row) => React.ReactNode }) {
  return (
    <Card title={title}>
      {intro && rows.length > 0 && <p className="mb-3 text-xs text-muted">{intro}</p>}
      {rows.length ? (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.skill} className="text-sm">
              <div className="flex justify-between gap-2"><span className="font-medium">{r.skill}</span><span className="whitespace-nowrap text-xs text-muted">{r.employers} of {of} employers</span></div>
              <div className="text-xs text-muted">{children(r)}</div>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">{empty}</p>}
    </Card>
  );
}

function RoleGap() {
  const roles = useApi<Array<{ role: string; posts: number; employers: number }>>(['skill-roles'], '/skill-intelligence/roles');
  const [picked, setPicked] = useState<string>();
  const [draft, setDraft] = useState('');
  // Your own order decides, among the roles with enough employers to count.
  const role = picked ?? (roles.data?.find((r) => r.employers >= MIN_SAMPLE) ?? [...(roles.data ?? [])].sort((a, b) => b.employers - a.employers)[0])?.role;
  const gap = useApi<Gap>(['skill-gap', role], role ? `/skill-intelligence/gap?role=${encodeURIComponent(role)}` : null);
  if (roles.isLoading) return <Loading rows={5} />;
  if (roles.isError) return <ErrorBox error={roles.error} retry={() => roles.refetch()} />;
  const custom = picked && !roles.data!.some((r) => r.role === picked) ? picked : null;
  const g = gap.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Role</span>
          <Select className="w-72 max-w-full" value={role ?? ''} onChange={(e) => setPicked(e.target.value)}>
            {!role && <option value="">No target roles yet</option>}
            {custom && <option value={custom}>{custom}</option>}
            {roles.data!.map((r) => <option key={r.role} value={r.role}>{r.role} ({r.employers} employers)</option>)}
          </Select>
        </label>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim().length > 1) setPicked(draft.trim()); }}>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Or check another role</span>
            <Input className="w-56" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Product Manager" maxLength={80} />
          </label>
          <Button type="submit">Check</Button>
        </form>
      </div>
      {!role && <Empty title="No target roles yet" body={<>Add job titles in <Link href="/profile?tab=edit" className={LINK}>your profile</Link>, or check any role above.</>} />}
      {gap.isLoading && <Loading rows={5} />}
      {gap.isError && <ErrorBox error={gap.error} />}
      {g && !g.posts && <Empty title={`No saved job posts for “${g.role}”`} body={<>The gap is counted from job posts, so there is nothing to compare yet. Run <Link href="/jobs" className={LINK}>Job Research</Link> for this title first.</>} />}
      {g && g.posts > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Employers counted" value={g.employers} hint={`${g.posts} job posts from the last year`} />
            <Stat label="Skills shown in your work" value={`${g.backed} of ${g.rows.length}`} hint="Confirmed and used in the last 2 years" />
            <Stat label="Skills in your profile" value={`${g.covered} of ${g.rows.length}`} hint="Including those no work shows yet" />
            <Stat label="Experience asked for" value={g.years.median == null ? '—' : `${g.years.median} years`} hint={g.years.median == null ? 'No post states it' : `Middle value of ${g.years.posts} posts`} />
          </div>
          {g.employers < MIN_SAMPLE && <Notice tone="amber">Only {g.employers} {g.employers === 1 ? 'employer' : 'employers'} so far. Read this as a hint, not as what the market asks for.</Notice>}
          <div className="grid gap-4 lg:grid-cols-5">
            <Card title="What employers ask for" className="min-w-0 lg:col-span-3">
              {g.rows.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 pr-3 font-medium">Skill</th><th className="pr-3 font-medium">Employers naming it</th><th className="font-medium">You</th></tr></thead>
                    <tbody className="divide-y divide-line">
                      {g.rows.map((r) => (
                        <tr key={r.skill}>
                          <td className="py-2 pr-3 font-medium">{r.skill}</td>
                          <td className="pr-3"><Demand n={r.employers} of={g.employers} /></td>
                          <td><Badge tone={TONE[r.state]}>{GAP_LABELS[r.state]}</Badge>{r.proficiency && <span className="ml-1.5 text-xs text-muted">{PROFICIENCY_LABELS[r.proficiency]}</span>}{r.learning && <Link href="/learning" className="ml-1.5 text-xs text-brand-2 hover:underline" title={r.learning.title}>{r.learning.status === 'planned' ? 'Planned' : 'Learning'}</Link>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-muted">No skill is named by two or more employers yet.</p>}
              <p className="mt-3 text-xs text-muted">Each employer counts once. A skill is listed when at least two employers name it. A post naming a skill shows demand, not how much of it the job needs.</p>
            </Card>
            <div className="min-w-0 space-y-4 lg:col-span-2">
              <NextList title="Learn next" rows={g.next.learn} of={g.employers} empty="Every listed skill is in your profile." intro={<>Not in your profile. Already use one? <Link href="/profile?tab=skill" className={LINK}>Add it</Link> instead.</>}>
                {(r) => <>{r.learnFirst.length > 0 && <>Usually after {r.learnFirst.join(' and ')}. </>}{r.helpedBy.length > 0 && <>Knowing {r.helpedBy.slice(0, 3).join(' and ')} helps.</>}</>}
              </NextList>
              <NextList title="Add evidence" rows={g.next.prove} of={g.employers} empty="Nothing waiting for evidence.">
                {(r) => (r.state === 'unconfirmed' ? <>Imported. <Link href="/profile?tab=skill" className={LINK}>Confirm it</Link> if it is right.</> : <>No confirmed work shows it. <Link href="/evidence" className={LINK}>Record where you used it</Link>.</>)}
              </NextList>
              {g.next.refresh.length > 0 && <NextList title="Refresh" rows={g.next.refresh} of={g.employers} empty="">{() => 'Your work last shows it more than 2 years ago.'}</NextList>}
              <Link href="/goals?tab=plan" className={`block text-sm ${LINK}`}>Turn this into a development plan</Link>
              <Card title="Some of the posts counted">
                <ul className="space-y-1 text-sm">{g.examples.map((e) => <li key={e.id}><Link href={`/job/${e.id}`} className="hover:text-brand-2">{e.title}</Link> <span className="text-xs text-muted">{e.company}</span></li>)}</ul>
              </Card>
              <p className="text-xs text-muted">Which skills build on or resemble each other comes from a small list made for CareerOS. It is a hint, not a standard.</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const STRENGTHS = [['demonstrated', 'Shown in your work'], ['supported', 'Certificate or document'], ['self_reported', 'Your statement only']] as const;
const FILTERS = [['all', 'All'], ['now', 'Used now'], ['refresh', 'Not used in 2 years'], ['asked', 'Asked by your target roles'], ['unproven', 'Rated 4–5, no work shows it']] as const;
type Filter = (typeof FILTERS)[number][0];
const matches = (s: MatrixSkill, f: Filter) => f === 'all' || (f === 'now' ? s.lastUsed === 'present' : f === 'refresh' ? s.refresh : f === 'asked' ? s.employers > 0 : (s.proficiency ?? 0) >= 4 && s.strength !== 'demonstrated');

function Matrix() {
  const q = useApi<{ employers: number; targets: string[]; skills: MatrixSkill[] }>(['skill-matrix'], '/skill-intelligence/matrix');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string>();
  const rate = useAction((v: { id: string; proficiency: number | null }) => api(`/profile/items/${v.id}`, { method: 'PATCH', body: { proficiency: v.proficiency } }), { success: 'Rating saved', invalidate: [['skill-matrix'], ['skill-gap'], ['skill-evidence'], ['items']] });
  if (q.isLoading) return <Loading rows={5} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const { skills, employers } = q.data!;
  if (!skills.length) return <Empty title="No skills yet" body={<>Add skills in <Link href="/profile?tab=skill" className={LINK}>your profile</Link>.</>} />;
  const shown = skills.filter((s) => matches(s, filter));
  const s = skills.find((x) => x.id === open);
  const levels = [5, 4, 3, 2, 1, null].filter((l) => skills.some((x) => x.proficiency === l));
  const rated = skills.some((x) => x.proficiency);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {FILTERS.map(([k, label]) => <Button key={k} size="sm" variant={filter === k ? 'primary' : 'secondary'} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} ({skills.filter((x) => matches(x, k)).length})</Button>)}
      </div>
      {!rated && <Notice>You have not rated any skill yet. Select one below to rate it. Your ratings then show next to your evidence.</Notice>}
      {s && (
        <Card title={s.name} actions={<Button size="sm" variant="ghost" onClick={() => setOpen(undefined)}>Close</Button>}>
          <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <label className="block"><span className="mb-1 block text-xs text-muted">Your rating</span>
              <Select value={s.proficiency ?? ''} disabled={rate.isPending} onChange={(e) => rate.mutate({ id: s.id, proficiency: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Not rated</option>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} · {PROFICIENCY_LABELS[n]}</option>)}
              </Select>
            </label>
            <div><div className="text-xs text-muted">Last used in recorded work</div>{s.lastUsed === 'present' ? 'Now' : (s.lastUsed ?? 'Not recorded')}</div>
            <div><div className="text-xs text-muted">Asked for by your target roles</div>{employers ? `${s.employers} of ${employers} employers` : 'No posts yet'}</div>
            <div><div className="text-xs text-muted">Related skills you have</div>{s.related.join(', ') || 'None listed'}</div>
          </div>
          {s.strength !== 'demonstrated' && <p className="mt-3 text-xs text-muted">No confirmed work shows this skill. <Link href="/evidence" className={LINK}>Record where you used it</Link>.</p>}
        </Card>
      )}
      <Card title="Evidence against your own rating">
        <div className="overflow-x-auto">
          <table className={cn('w-full table-fixed text-sm', levels.length > 2 && 'min-w-[48rem]')}>
            <thead><tr className="text-left text-xs text-muted"><th className="w-32 py-1.5 pr-3 font-medium">Evidence</th>{levels.map((l) => <th key={String(l)} className="px-1.5 font-medium">{l ? `${l} · ${PROFICIENCY_LABELS[l]}` : 'Not rated'}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {STRENGTHS.map(([k, label]) => (
                <tr key={k} className="align-top">
                  <th scope="row" className="py-3 pr-3 text-left text-xs font-medium">{label}</th>
                  {levels.map((l) => (
                    <td key={String(l)} className="px-1.5 py-3">
                      <div className="flex flex-wrap gap-1">
                        {shown.filter((x) => x.strength === k && x.proficiency === l).map((x) => (
                          <button key={x.id} onClick={() => setOpen(x.id)} aria-pressed={open === x.id} className={cn('rounded-md border px-1.5 py-0.5 text-left text-xs hover:border-brand/60', open === x.id ? 'border-brand bg-brand/15' : 'border-line bg-panel-2')}>{x.name}</button>
                        ))}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">Select a skill to rate it or see more. Your rating is your own judgement. It does not change match scores.</p>
      </Card>
    </div>
  );
}

function Rising() {
  const q = useApi<{ recent: number; earlier: number; enough: boolean; fields: string[]; rising: Array<{ skill: string; recentPct: number; earlierPct: number; inProfile: boolean }> }>(['skill-rising'], '/skill-intelligence/rising');
  if (q.isLoading) return <Loading rows={3} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const d = q.data!;
  if (!d.enough) return <Empty title="Not enough job posts to see a change" body={`This compares the last 30 days with the 90 days before. Each needs at least 30 employers. There are ${d.recent} and ${d.earlier} now${d.fields.length ? ` in ${d.fields.join(', ').toLowerCase()}` : ''}. It fills up as CareerOS keeps searching.`} />;
  if (!d.rising.length) return <Empty title="No clear change" body={`Compared ${d.recent} recent and ${d.earlier} earlier employers. Every difference is small enough to be chance.`} />;
  return (
    <Card title="Named more often in the last 30 days">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 pr-3 font-medium">Skill</th><th className="pr-3 font-medium">Last 30 days</th><th className="pr-3 font-medium">90 days before</th><th className="font-medium">You</th></tr></thead>
          <tbody className="divide-y divide-line">{d.rising.map((r) => <tr key={r.skill}><td className="py-2 pr-3 font-medium">{r.skill}</td><td className="pr-3">{r.recentPct}% of employers</td><td className="pr-3">{r.earlierPct}%</td><td>{r.inProfile ? <Badge tone="green">In your profile</Badge> : <Badge>Not in your profile</Badge>}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">Counted from {d.recent} recent and {d.earlier} earlier employers in your saved posts. Your sources and searches shape this, so it is not the whole market.</p>
    </Card>
  );
}

export default function Skills() {
  const [tab, setTab] = useState<'gap' | 'matrix' | 'rising'>('gap');
  return (
    <>
      <PageHeader title="Skill Gap Analysis" subtitle="What your target roles ask for, counted from the job posts CareerOS has saved, next to what your own work shows." />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'gap', label: 'Gap by role' }, { value: 'matrix', label: 'Skill matrix' }, { value: 'rising', label: 'Rising skills' }]} />
      <div className="mt-4">{tab === 'gap' ? <RoleGap /> : tab === 'matrix' ? <Matrix /> : <Rising />}</div>
    </>
  );
}
