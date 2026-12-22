'use client';

import { Download, ExternalLink, Plus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { GoalCard } from '@/components/goal-card';
import { GoalEditor, NEW_GOAL, toForm, type GoalForm } from '@/components/goal-form';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, Modal, Notice, PageHeader, Pick, Tabs, cn } from '@/components/ui';
import { api, download, qs } from '@/lib/api';
import { GOAL_HORIZONS, MIN_SAMPLE, fmtDay, plural, type GoalHorizon } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
type Filter = 'all' | GoalHorizon;
const PERIODS = Object.keys(GOAL_HORIZONS) as GoalHorizon[];
const live = (g: any) => ['active', 'paused'].includes(g.status);

function Goals({ focus, filter, setFilter, setForm, toPlan }: { focus: string | null; filter: Filter; setFilter: (f: Filter) => void; setForm: (f: GoalForm) => void; toPlan: () => void }) {
  const q = useApi<any[]>(['goals'], '/growth/goals');
  if (q.isLoading) return <Loading rows={4} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const goals = [...q.data!].sort((a, b) => Number(b._id === focus) - Number(a._id === focus));
  const open = goals.filter(live);
  const shown = open.filter((g) => filter === 'all' || g.horizon === filter);
  const closed = goals.filter((g) => !live(g));
  const card = (g: any) => <GoalCard key={g._id} g={g} focus={g._id === focus} onEdit={() => setForm(toForm(g))} />;
  return (
    <div className="space-y-5">
      <Tabs label="Period" value={filter} onChange={setFilter} items={[{ value: 'all' as Filter, label: 'All', count: open.length }, ...PERIODS.map((k) => ({ value: k as Filter, label: k === 'custom' ? 'Custom' : GOAL_HORIZONS[k].label, count: open.filter((g) => g.horizon === k).length }))]} />
      {!open.length ? <Empty title="No open goals" body="Set one yourself, or start from the development plan for a role you want." action={<Button onClick={toPlan}>See the development plan</Button>} />
        : !shown.length ? <Empty title="No open goal with this period" body="Choose another period, or add a goal." /> : <div className="grid items-start gap-3.5 md:grid-cols-2 xl:grid-cols-3">{shown.map(card)}</div>}
      {closed.length > 0 && <details open={closed.some((g) => g._id === focus)}><summary className="cursor-pointer text-sm font-semibold text-soft">Closed goals ({closed.length})</summary><div className="mt-3 grid items-start gap-3.5 md:grid-cols-2 xl:grid-cols-3">{closed.map(card)}</div></details>}
    </div>
  );
}

/** A short list in the plan: what it is, and nothing when there is nothing. */
function Box({ title, dot, rows, empty }: { title: string; dot: string; rows: string[]; empty: string }) {
  return (
    <section aria-label={title} className="rounded-btn border border-line bg-panel-2/50 p-4">
      <h3 className="flex items-center gap-2.5 font-sans text-sm font-semibold tracking-normal"><span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', dot)} />{title}</h3>
      {rows.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-soft">{rows.map((r) => <li key={r}>{r}</li>)}</ul> : <p className="mt-2 text-[13px] text-muted">{empty}</p>}
    </section>
  );
}
const BAR = ['border-brand', 'border-info', 'border-freelance'];

function SkillList({ title, rows, of, empty }: { title: string; rows: any[]; of?: number; empty: string }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 font-sans text-sm font-semibold tracking-normal">{title}</h3>
      {rows.length ? <ul className="space-y-2.5 text-sm">{rows.map((r) => (
        <li key={r.skill}>
          <div className="flex justify-between gap-2"><span className="font-medium">{r.skill}</span>{of && <span className="whitespace-nowrap text-xs text-muted">{r.employers} of {of}</span>}</div>
          <div className="text-xs text-muted">{r.why}{r.docs && <> <a href={r.docs} target="_blank" rel="noopener noreferrer" className={LINK}>Official documentation <ExternalLink className="inline size-3" /></a></>}</div>
        </li>
      ))}</ul> : <p className="text-sm text-muted">{empty}</p>}
    </section>
  );
}

function ExportPlan({ role, horizon, onClose }: { role: string; horizon: string; onClose: () => void }) {
  const save = useAction((format: string) => download(`/growth/plan/export${qs({ role, horizon, format })}`, `development_plan.${format}`), { success: 'File saved', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Export the plan">
      <p className="mb-3 text-[13px] text-soft">The plan as it stands now. It is made on this computer and not sent anywhere.</p>
      <div className="flex flex-wrap gap-2">{[['docx', 'Word'], ['pdf', 'PDF'], ['md', 'Plain text (Markdown)']].map(([k, l]) => <Button key={k} loading={save.isPending && save.variables === k} onClick={() => save.mutate(k)}><Download className="size-4" /> {l}</Button>)}</div>
    </Modal>
  );
}

function Plan({ start, horizon, setHorizon, onUse }: { start: string | null; horizon: GoalHorizon; setHorizon: (h: GoalHorizon) => void; onUse: (f: GoalForm) => void }) {
  const roles = useApi<Array<{ role: string; posts: number; employers: number }>>(['skill-roles'], '/skill-intelligence/roles');
  const work = useApi<any[]>(['items', 'experience'], '/profile/items?type=experience');
  const [picked, setPicked] = useState<string | null>(start);
  const [other, setOther] = useState(false);
  const [draft, setDraft] = useState('');
  const [exporting, setExporting] = useState(false);
  // Your own order decides, among the roles with enough employers to count.
  const role = picked ?? (roles.data?.find((r) => r.employers >= MIN_SAMPLE) ?? [...(roles.data ?? [])].sort((a, b) => b.employers - a.employers)[0])?.role;
  const q = useApi<any>(['growth-plan', role, horizon], role ? `/growth/plan${qs({ role, horizon })}` : null);
  const weekly = useAction(() => api<any>('/growth/plan/roadmap', { body: { role, horizon } }));
  const again = useAction(async () => { weekly.reset(); const r = await q.refetch(); if (r.error) throw r.error; }, { success: 'Plan made again from your current records' });
  const steps = weekly.data;
  const p = q.data;
  const use = (tasks: string[]) => onUse({ ...NEW_GOAL, horizon, targetRole: role, title: p.goal.title, description: p.goal.description, criteria: p.goal.criteria, skills: p.goal.skills, tasks: tasks.map((text) => ({ text })) });
  const choose = (r: string) => { setPicked(r); setOther(false); weekly.reset(); };
  const custom = picked && !roles.data?.some((r) => r.role === picked) ? picked : null;
  const from = work.data?.find((w) => w.current)?.title as string | undefined;
  if (roles.isLoading) return <Loading rows={5} />;
  if (roles.isError) return <ErrorBox error={roles.error} retry={() => roles.refetch()} />;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-bold">Development plan{role && <>: {from && from !== role ? `${from} → ${role}` : role}</>}</h2>
          <p className="mt-0.5 text-[13px] text-soft">{p?.posts ? `From ${plural(p.posts, 'saved job post')} by ${plural(p.employers, 'employer')}, compared with your confirmed records.${p.employers < MIN_SAMPLE ? ' That is few, so read it as a hint.' : ''}` : 'Made from saved job posts and your own confirmed records.'}</p>
        </div>
        {p?.posts > 0 && <div className="flex flex-wrap gap-2.5"><Button loading={again.isPending} onClick={() => again.mutate(undefined)}><RefreshCw className="size-4" /> Regenerate</Button><Button onClick={() => setExporting(true)}>Export plan</Button><Button variant="primary" onClick={() => use(p.goal.tasks)}>Use as a goal</Button></div>}
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Pick label="Role" className="w-64 max-w-[60vw]" value={other ? '*' : (role ?? '')} onChange={(e) => (e.target.value === '*' ? setOther(true) : choose(e.target.value))}>
            {!role && <option value="">No target roles yet</option>}
            {custom && <option value={custom}>{custom}</option>}
            {roles.data!.map((r) => <option key={r.role} value={r.role}>{r.role} ({plural(r.employers, 'employer')})</option>)}
            <option value="*">Another role…</option>
        </Pick>
        <Pick label="Time" className="w-32" value={horizon} onChange={(e) => { setHorizon(e.target.value as GoalHorizon); weekly.reset(); }}>{PERIODS.filter((k) => k !== 'custom').map((k) => <option key={k} value={k}>{GOAL_HORIZONS[k].label}</option>)}</Pick>
        {other && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim().length > 1) choose(draft.trim()); }}>
            <Input autoFocus aria-label="Another role" className="w-52" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Product Manager" maxLength={80} />
            <Button type="submit">Show plan</Button>
          </form>
        )}
      </div>
      <div className="mt-5">
        {!role && <p className="text-sm text-soft">Add job titles in <Link href="/profile?tab=edit" className={LINK}>your profile</Link>, or choose “Another role”.</p>}
        {q.isLoading && <Loading rows={4} />}
        {q.isError && <ErrorBox error={q.error} />}
        {p && !p.posts && <p className="text-sm text-soft">No saved job posts for “{p.role}”. The plan is made from job posts and your own records. Run a <Link href="/jobs" className={LINK}>job scan</Link> for this title first.</p>}
        {p && p.posts > 0 && (
          <>
            <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-4">
              <Box title="Strengths to lead with" dot="bg-brand" rows={p.strengths.slice(0, 5).map((s: any) => `${s.skill} (${s.employers} of ${p.employers} ask for it)`)} empty="Nothing yet. Confirm your experience in your profile." />
              <Box title="Skills to learn" dot="bg-freelance" rows={[...p.learn, ...p.refresh].slice(0, 5).map((s: any) => s.skill)} empty="Every skill these employers name is in your profile." />
              <Box title="Leadership and ways of working" dot="bg-info" rows={p.notShown.slice(0, 5).map((c: any) => c.idea)} empty="Nothing they ask for is missing from your records." />
              <Box title="Evidence to add" dot="bg-muted" rows={[...p.prove.slice(0, 4).map((s: any) => `${s.skill} has no proof yet`), ...p.evidenceGaps]} empty="Your confirmed work shows what you claim." />
            </div>
            <h3 className="mt-6 text-[15px] font-bold">Milestones</h3>
            <ol className="mt-2.5 grid gap-3 md:grid-cols-3">
              {p.milestones.map((m: any, i: number) => <li key={m.title} className={cn('border-t-3 pt-3 text-sm', BAR[i % 3])}><div className="text-xs font-semibold text-soft">By {fmtDay(m.by)}</div><div className="font-semibold">{m.title}</div><div className="text-[13px] text-soft">Proof: {m.proof}</div></li>)}
            </ol>
            <details className="mt-6 border-t border-line-soft pt-4">
              <summary className="cursor-pointer text-sm font-semibold text-brand-2">The plan in detail: steps, sources and week by week</summary>
              <div className="mt-4 space-y-6">
                <ol className="grid gap-4 md:grid-cols-3">
                  {p.phases.map((x: any) => (
                    <li key={x.title} className="text-sm">
                      <div className="text-xs text-muted">Day {x.from + 1} to {x.to}</div>
                      <h3 className="mb-1.5 font-sans text-sm font-semibold tracking-normal">{x.title}</h3>
                      <ul className="list-disc space-y-1 pl-4">{x.actions.map((a: string) => <li key={a}>{a}</li>)}</ul>
                      <p className="mt-2 text-xs text-muted">Done when: {x.milestone}</p>
                    </li>
                  ))}
                </ol>
                <div className="grid items-start gap-6 md:grid-cols-2">
                  <SkillList title="Learn" rows={p.learn} empty="Every skill these employers name is in your profile." />
                  <SkillList title="Show that you can" rows={[...p.prove, ...p.refresh]} of={p.employers} empty="Your confirmed work shows what you claim." />
                  <section aria-label="Beyond tools">
                    <h3 className="mb-2 font-sans text-sm font-semibold tracking-normal">Beyond tools</h3>
                    {p.shown.length + p.notShown.length ? (
                      <ul className="space-y-3 text-sm">
                        {p.notShown.map((c: any) => <li key={c.key}><div className="flex justify-between gap-2"><span className="font-medium">{c.label}</span><Badge tone="amber">Not in your records</Badge></div><div className="text-xs text-muted">{c.employers} of {c.of} employers mention it. {c.idea}.</div></li>)}
                        {p.shown.map((c: any) => <li key={c.key}><div className="flex justify-between gap-2"><span className="font-medium">{c.label}</span><Badge tone="green">In your records</Badge></div><div className="text-xs text-muted">{c.shown[0].label}: “{c.shown[0].quote}”</div></li>)}
                      </ul>
                    ) : <p className="text-sm text-muted">The saved posts do not mention any of these often enough.</p>}
                    <p className="mt-3 text-xs text-muted">Found by wording, in English. It shows that the words are there, not how good anyone is at it.</p>
                  </section>
                  <section aria-label="Work that would show it">
                    <h3 className="mb-2 font-sans text-sm font-semibold tracking-normal">Work that would show it</h3>
                    {p.projects.length ? <ul className="space-y-2.5 text-sm">{p.projects.map((x: any) => <li key={x.title}><div className="font-medium">{x.title}</div><div className="text-xs text-muted">{x.why}</div></li>)}</ul> : <p className="text-sm text-muted">No gap that needs a project.</p>}
                  </section>
                </div>
                <section aria-label="Week by week">
                  <h3 className="mb-2 font-sans text-sm font-semibold tracking-normal">Week by week</h3>
                  {steps ? (steps.steps.length ? <><ul className="space-y-1.5 text-sm">{steps.steps.map((s: any, i: number) => <li key={i}><span className="text-xs text-muted">{s.week}</span><br />{s.task}</li>)}</ul><Button size="sm" className="mt-3" onClick={() => use(steps.steps.map((s: any) => s.task))}>Use these as steps</Button></> : <Notice tone="amber">{steps.notice}</Notice>)
                    : <><p className="mb-3 text-sm text-muted">Your AI provider can spread this plan over the weeks. It may only use what is on this page.</p><Button size="sm" loading={weekly.isPending} onClick={() => weekly.mutate(undefined)}>Spread over weeks</Button></>}
                </section>
                <p className="text-xs text-muted">CareerOS does not recommend courses: it cannot know which are good or still offered. Choose a source yourself and add it under <Link href="/learning" className={LINK}>Learning</Link>.</p>
              </div>
            </details>
          </>
        )}
      </div>
      {exporting && role && <ExportPlan role={role} horizon={horizon} onClose={() => setExporting(false)} />}
    </Card>
  );
}

function Inner({ linked, toPlan, role }: { linked: string | null; toPlan: boolean; role: string | null }) {
  const [focus, setFocus] = useState(linked);
  const [filter, setFilter] = useState<Filter>('all');
  const [horizon, setHorizon] = useState<GoalHorizon>('90d');
  const [form, setForm] = useState<GoalForm | null>(null);
  const plan = useRef<HTMLDivElement>(null);
  const jump = () => plan.current?.scrollIntoView({ block: 'start' });
  useEffect(() => { if (toPlan) jump(); }, [toPlan]);
  return (
    <>
      <PageHeader title="Goals & development plan" subtitle="Goals with success criteria, and a plan built from job posts and your own records." actions={<Button variant="primary" onClick={() => setForm({ ...NEW_GOAL, ...(filter !== 'all' ? { horizon: filter } : {}) })}><Plus className="size-4" /> New goal</Button>} />
      <Goals focus={focus} filter={filter} setFilter={(f) => { setFilter(f); if (f !== 'all' && f !== 'custom') setHorizon(f); }} setForm={setForm} toPlan={jump} />
      <div ref={plan} className="mt-6 scroll-mt-4"><Plan start={role} horizon={horizon} setHorizon={setHorizon} onUse={setForm} /></div>
      {form && <GoalEditor goal={form} onClose={(saved) => { const added = !form._id && saved; setForm(null); if (added) { setFilter('all'); setFocus(saved._id); window.scrollTo({ top: 0 }); } }} />}
    </>
  );
}

function FromUrl() {
  const p = useSearchParams();
  return <Inner key={p.toString()} linked={p.get('open')} toPlan={p.get('tab') === 'plan'} role={p.get('role')} />;
}

export default function GoalsPage() {
  return <Suspense><FromUrl /></Suspense>;
}
