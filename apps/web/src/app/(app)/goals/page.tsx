'use client';

import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { GoalEditor, NEW_GOAL, criteriaTitle, toForm, type GoalForm } from '@/components/goal-form';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Progress, Select, Tabs, Textarea, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { GOAL_HORIZONS, GOAL_KIND_LABELS, GOAL_STATUS_LABELS, MIN_SAMPLE, PACE_LABELS, dayInput, fmtDay, type GoalHorizon } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
const PACE_TONE: Record<string, 'green' | 'amber' | 'red' | 'default'> = { on_track: 'green', behind: 'amber', overdue: 'red', not_measured: 'default', closed: 'default' };
const INV = [['goals'], ['learning'], ['notifications']];
const left = (d: number) => (d < 0 ? `${-d} ${d === -1 ? 'day' : 'days'} past its date` : d === 0 ? 'Due today' : `${d} ${d === 1 ? 'day' : 'days'} left`);

function CriterionRow({ goalId, c }: { goalId: string; c: any }) {
  const [now, setNow] = useState(String(c.current ?? c.start ?? 0));
  const tick = useAction((body: object) => api(`/growth/goals/${goalId}/tick`, { body: { criterionId: c._id, ...body } }), { invalidate: INV });
  if (c.kind === 'number')
    return (
      <li className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{c.text}</span>
          <form className="flex items-center gap-1.5 text-xs text-muted" onSubmit={(e) => { e.preventDefault(); tick.mutate({ current: Number(now) }); }}>
            <Input aria-label={`Current value: ${c.text}`} type="number" step="any" className="h-8 w-20" value={now} onChange={(e) => setNow(e.target.value)} /> of {c.target}{c.unit ? ` ${c.unit}` : ''}
            <Button size="sm" type="submit" disabled={now === '' || Number(now) === (c.current ?? c.start ?? 0)} loading={tick.isPending}>Save</Button>
          </form>
        </div>
        <Progress pct={c.progress} label={c.text} />
      </li>
    );
  if (c.kind === 'skill')
    return (
      <li className="flex flex-wrap items-center justify-between gap-2">
        <span>{c.text}</span>
        {c.progress === 100 ? <Badge tone="green">Shown</Badge> : <span className="text-xs text-muted">Not shown yet. <Link href="/evidence" className={LINK}>Add the work</Link></span>}
      </li>
    );
  return (
    <li>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 accent-brand" checked={c.progress === 100} disabled={tick.isPending} onChange={(e) => tick.mutate({ done: e.target.checked })} /><span className={cn(c.progress === 100 && 'text-muted line-through')}>{c.text}</span></label>
    </li>
  );
}

function StatusDialog({ goal, to, onClose }: { goal: any; to: 'achieved' | 'dropped'; onClose: () => void }) {
  const [note, setNote] = useState('');
  const save = useAction(() => api(`/growth/goals/${goal._id}/status`, { body: { status: to, note: note || null } }), { success: to === 'achieved' ? 'Goal achieved' : 'Goal dropped', invalidate: INV, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={to === 'achieved' ? 'Mark as achieved' : 'Drop this goal'}>
      <div className="space-y-3">
        <Field label={to === 'achieved' ? 'What did you reach?' : 'Why are you dropping it?'} hint={to === 'achieved' && goal.criteria.length ? 'optional' : undefined}><Textarea autoFocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {to === 'achieved' && <p className="text-xs text-muted">Something worth showing? Record it in the <Link href="/evidence" className={LINK}>Evidence Vault</Link> as well.</p>}
        <div className="flex justify-end"><Button variant="primary" disabled={to === 'dropped' && !note.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

function ReviewDialog({ goal, onClose }: { goal: any; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [date, setDate] = useState(dayInput(goal.targetDate));
  const save = useAction(() => api(`/growth/goals/${goal._id}/reviews`, { body: { note, ...(date !== dayInput(goal.targetDate) ? { targetDate: date } : {}) } }), { success: 'Review saved', invalidate: INV, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Review: ${goal.title}`}>
      <div className="space-y-3">
        <Field label="How is it going, and what comes next?"><Textarea autoFocus rows={4} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="Reach it by" hint="moving it stays visible in the history"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="flex justify-end"><Button variant="primary" disabled={note.trim().length < 3} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save review</Button></div>
      </div>
    </Modal>
  );
}

function GoalCard({ g, focus, onEdit }: { g: any; focus: boolean; onEdit: () => void }) {
  const [dialog, setDialog] = useState<'review' | 'achieved' | 'dropped' | null>(null);
  const [history, setHistory] = useState(false);
  const tick = useAction((v: { taskId: string; done: boolean }) => api(`/growth/goals/${g._id}/tick`, { body: v }), { invalidate: INV });
  const status = useAction((s: string) => api(`/growth/goals/${g._id}/status`, { body: { status: s } }), { invalidate: INV });
  const remove = useAction(() => api(`/growth/goals/${g._id}`, { method: 'DELETE' }), { success: 'Goal deleted', invalidate: INV });
  const open = g.status === 'active' || g.status === 'paused';
  const overdue = (t: any) => !t.done && t.dueAt && new Date(t.dueAt) < new Date(new Date().toDateString());
  return (
    <Card className={cn('min-w-0', focus && 'ring-2 ring-brand/60')} title={g.title} actions={<><Button size="sm" variant="ghost" aria-label={`Edit ${g.title}`} onClick={onEdit}><Pencil className="size-3.5" /></Button><Button size="sm" variant="ghost" aria-label={`Delete ${g.title}`} onClick={() => confirm(`Delete “${g.title}” and its reviews? Learning items stay.`) && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button></>}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge>{GOAL_KIND_LABELS[g.kind as keyof typeof GOAL_KIND_LABELS]}</Badge>
          {g.status === 'active' ? <Badge tone={PACE_TONE[g.pace.state]}>{PACE_LABELS[g.pace.state as keyof typeof PACE_LABELS]}</Badge> : <Badge tone={g.status === 'achieved' ? 'green' : 'default'}>{GOAL_STATUS_LABELS[g.status as keyof typeof GOAL_STATUS_LABELS]}</Badge>}
          {g.reviewDue && <Badge tone="brand">Review due</Badge>}
          <span>{open ? `${left(g.pace.daysLeft)}, until ${fmtDay(g.targetDate)}` : `Closed ${fmtDay(g.closedAt)}`}</span>
        </div>
        {g.description && <p className="whitespace-pre-wrap">{g.description}</p>}
        {g.progress.pct !== null ? (
          <div>
            <Progress pct={g.progress.pct} label={`Progress of ${g.title}`} />
            <p className="mt-1 text-xs text-muted">{g.progress.basis === 'criteria' ? `${g.progress.met} of ${g.progress.total} reached` : `${g.progress.tasksDone} of ${g.tasks.length} steps done`}{g.status === 'active' && `. ${g.pace.elapsedPct}% of the time has passed.`}</p>
          </div>
        ) : open && <Notice>Add at least one thing that tells you when this is reached. Until then progress cannot be measured.</Notice>}
        {g.criteria.length > 0 && <div><h3 className="mb-2 font-medium">{criteriaTitle(g.kind)}</h3><ul className="space-y-2.5">{g.criteria.map((c: any) => <CriterionRow key={`${c._id}${c.current}`} goalId={g._id} c={c} />)}</ul></div>}
        {g.tasks.length > 0 && (
          <div>
            <h3 className="mb-2 font-medium">Next steps</h3>
            <ul className="space-y-1.5">
              {g.tasks.map((t: any) => (
                <li key={t._id}>
                  <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 accent-brand" checked={!!t.done} onChange={(e) => tick.mutate({ taskId: t._id, done: e.target.checked })} /><span className={cn('min-w-0', t.done && 'text-muted line-through')}>{t.text}{t.dueAt && !t.done && <span className={cn('ml-2 whitespace-nowrap text-xs', overdue(t) ? 'text-warn' : 'text-muted')}>{overdue(t) ? 'was due' : 'due'} {fmtDay(t.dueAt)}</span>}</span></label>
                </li>
              ))}
            </ul>
          </div>
        )}
        {(g.learning.length > 0 || g.projects.length > 0) && (
          <div className="space-y-1 text-xs text-muted">
            {g.learning.map((l: any) => <div key={l.id}>Learning: <Link href="/learning" className={LINK}>{l.title}</Link>{l.progress !== null && ` (${l.progress}%)`}</div>)}
            {g.projects.map((p: any) => <div key={p.id}>Project: {p.title}</div>)}
          </div>
        )}
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          {open && <><Button size="sm" variant={g.reviewDue ? 'primary' : 'secondary'} onClick={() => setDialog('review')}>Review</Button><Button size="sm" onClick={() => setDialog('achieved')}>Achieved</Button><Button size="sm" variant="ghost" onClick={() => status.mutate(g.status === 'paused' ? 'active' : 'paused')}>{g.status === 'paused' ? 'Continue' : 'Pause'}</Button><Button size="sm" variant="ghost" onClick={() => setDialog('dropped')}>Drop</Button></>}
          {!open && <Button size="sm" onClick={() => status.mutate('active')}>Open again</Button>}
          {g.reviews?.length > 0 && <Button size="sm" variant="ghost" aria-expanded={history} onClick={() => setHistory(!history)}>History ({g.reviews.length})</Button>}
        </div>
        {history && (
          <ul className="space-y-2 border-l border-line pl-3 text-xs">
            {[...g.reviews].reverse().map((r: any, i: number) => (
              <li key={i}>
                <span className="text-muted">{fmtDay(r.at)}{r.pct != null && `, at ${r.pct}%`}{r.status && `, ${GOAL_STATUS_LABELS[r.status as keyof typeof GOAL_STATUS_LABELS].toLowerCase()}`}</span>
                {r.note && <p className="whitespace-pre-wrap">{r.note}</p>}
                {r.movedTo && <p className="text-muted">Date moved from {fmtDay(r.movedFrom)} to {fmtDay(r.movedTo)}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {dialog === 'review' && <ReviewDialog goal={g} onClose={() => setDialog(null)} />}
      {(dialog === 'achieved' || dialog === 'dropped') && <StatusDialog goal={g} to={dialog} onClose={() => setDialog(null)} />}
    </Card>
  );
}

function Goals({ focus, onPlan }: { focus: string | null; onPlan: () => void }) {
  const q = useApi<any[]>(['goals'], '/growth/goals');
  const [form, setForm] = useState<GoalForm | null>(null);
  if (q.isLoading) return <Loading rows={5} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const goals = [...q.data!].sort((a, b) => Number(b._id === focus) - Number(a._id === focus));
  const open = goals.filter((g) => ['active', 'paused'].includes(g.status));
  const closed = goals.filter((g) => !['active', 'paused'].includes(g.status));
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button variant="primary" onClick={() => setForm(NEW_GOAL)}><Plus className="size-4" /> New goal</Button></div>
      {!open.length && <Empty title="No open goals" body="Set one yourself, or start from a development plan for a role you want." action={<Button onClick={onPlan}>See a development plan</Button>} />}
      <div className="grid items-start gap-4 xl:grid-cols-2">{open.map((g) => <GoalCard key={g._id} g={g} focus={g._id === focus} onEdit={() => setForm(toForm(g))} />)}</div>
      {closed.length > 0 && <details open={closed.some((g) => g._id === focus)}><summary className="cursor-pointer text-sm text-muted">Closed goals ({closed.length})</summary><div className="mt-3 grid items-start gap-4 xl:grid-cols-2">{closed.map((g) => <GoalCard key={g._id} g={g} focus={g._id === focus} onEdit={() => setForm(toForm(g))} />)}</div></details>}
      {form && <GoalEditor goal={form} onClose={() => setForm(null)} />}
    </div>
  );
}

function SkillList({ title, rows, of, empty }: { title: string; rows: any[]; of?: number; empty: string }) {
  return (
    <Card title={title}>
      {rows.length ? <ul className="space-y-2.5 text-sm">{rows.map((r) => (
        <li key={r.skill}>
          <div className="flex justify-between gap-2"><span className="font-medium">{r.skill}</span>{of && <span className="whitespace-nowrap text-xs text-muted">{r.employers} of {of}</span>}</div>
          <div className="text-xs text-muted">{r.why}{r.docs && <> <a href={r.docs} target="_blank" rel="noopener noreferrer" className={LINK}>Official documentation <ExternalLink className="inline size-3" /></a></>}</div>
        </li>
      ))}</ul> : <p className="text-sm text-muted">{empty}</p>}
    </Card>
  );
}

function Plan({ onSaved }: { onSaved: (id: string) => void }) {
  const roles = useApi<Array<{ role: string; posts: number; employers: number }>>(['skill-roles'], '/skill-intelligence/roles');
  const [picked, setPicked] = useState<string>();
  const [draft, setDraft] = useState('');
  const [horizon, setHorizon] = useState<GoalHorizon>('90d');
  const [form, setForm] = useState<GoalForm | null>(null);
  const role = picked ?? (roles.data?.find((r) => r.employers >= MIN_SAMPLE) ?? [...(roles.data ?? [])].sort((a, b) => b.employers - a.employers)[0])?.role;
  const q = useApi<any>(['growth-plan', role, horizon], role ? `/growth/plan?role=${encodeURIComponent(role)}&horizon=${horizon}` : null);
  const weekly = useAction(() => api<any>('/growth/plan/roadmap', { body: { role, horizon } }));
  const steps = weekly.data;
  const p = q.data;
  const start = (tasks: string[]) => setForm({ ...NEW_GOAL, horizon, targetRole: role, title: p.goal.title, description: p.goal.description, criteria: p.goal.criteria, skills: p.goal.skills, tasks: tasks.map((text) => ({ text })) });
  const change = () => weekly.reset();
  if (roles.isLoading) return <Loading rows={5} />;
  if (roles.isError) return <ErrorBox error={roles.error} retry={() => roles.refetch()} />;
  const custom = picked && !roles.data!.some((r) => r.role === picked) ? picked : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="mb-1 block text-xs font-medium text-muted">Role</span>
          <Select className="w-72 max-w-full" value={role ?? ''} onChange={(e) => { setPicked(e.target.value); change(); }}>
            {!role && <option value="">No target roles yet</option>}
            {custom && <option value={custom}>{custom}</option>}
            {roles.data!.map((r) => <option key={r.role} value={r.role}>{r.role} ({r.employers} employers)</option>)}
          </Select>
        </label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-muted">Time</span>
          <Select className="w-32" value={horizon} onChange={(e) => { setHorizon(e.target.value as GoalHorizon); change(); }}>{Object.entries(GOAL_HORIZONS).filter(([k]) => k !== 'custom').map(([k, h]) => <option key={k} value={k}>{h.label}</option>)}</Select>
        </label>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim().length > 1) { setPicked(draft.trim()); change(); } }}>
          <label className="block"><span className="mb-1 block text-xs font-medium text-muted">Or another role</span><Input className="w-52" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Product Manager" maxLength={80} /></label>
          <Button type="submit">Show plan</Button>
        </form>
      </div>
      {!role && <Empty title="No target roles yet" body={<>Add job titles in <Link href="/profile?tab=edit" className={LINK}>your profile</Link>, or name any role above.</>} />}
      {q.isLoading && <Loading rows={5} />}
      {q.isError && <ErrorBox error={q.error} />}
      {p && !p.posts && <Empty title={`No saved job posts for “${p.role}”`} body={<>The plan is made from job posts and your own records. Run <Link href="/jobs" className={LINK}>Job Research</Link> for this title first.</>} />}
      {p && p.posts > 0 && (
        <>
          <p className="text-sm text-muted">From {p.posts} saved posts by {p.employers} employers, compared with your confirmed records.{p.employers < MIN_SAMPLE && ' That is few, so read it as a hint.'}</p>
          <Card title={`${GOAL_HORIZONS[horizon].label} for ${p.role}`} actions={<Button size="sm" variant="primary" onClick={() => start(p.goal.tasks)}>Use as a goal</Button>}>
            <ol className="grid gap-4 md:grid-cols-3">
              {p.phases.map((x: any) => (
                <li key={x.title} className="text-sm">
                  <div className="text-xs text-muted">Day {x.from + 1} to {x.to}</div>
                  <h3 className="mb-1.5 font-medium">{x.title}</h3>
                  <ul className="list-disc space-y-1 pl-4">{x.actions.map((a: string) => <li key={a}>{a}</li>)}</ul>
                  <p className="mt-2 text-xs text-muted">Done when: {x.milestone}</p>
                </li>
              ))}
            </ol>
          </Card>
          <div className="grid items-start gap-4 lg:grid-cols-3">
            <SkillList title="Learn" rows={p.learn} empty="Every skill these employers name is in your profile." />
            <SkillList title="Show that you can" rows={[...p.prove, ...p.refresh]} of={p.employers} empty="Your confirmed work shows what you claim." />
            <Card title="Already shown by your work">{p.strengths.length ? <div className="flex flex-wrap gap-1.5">{p.strengths.map((s: any) => <Badge key={s.skill} tone="green" title={`${s.employers} of ${p.employers} employers name it`}>{s.skill}</Badge>)}</div> : <p className="text-sm text-muted">Nothing yet. Confirm your experience in <Link href="/profile" className={LINK}>Career Profile</Link>.</p>}</Card>
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card title="Beyond tools">
              {p.shown.length + p.notShown.length ? (
                <ul className="space-y-3 text-sm">
                  {p.notShown.map((c: any) => <li key={c.key}><div className="flex justify-between gap-2"><span className="font-medium">{c.label}</span><Badge tone="amber">Not in your records</Badge></div><div className="text-xs text-muted">{c.employers} of {c.of} employers mention it. {c.idea}.</div></li>)}
                  {p.shown.map((c: any) => <li key={c.key}><div className="flex justify-between gap-2"><span className="font-medium">{c.label}</span><Badge tone="green">In your records</Badge></div><div className="text-xs text-muted">{c.shown[0].label}: “{c.shown[0].quote}”</div></li>)}
                </ul>
              ) : <p className="text-sm text-muted">The saved posts do not mention any of these often enough.</p>}
              <p className="mt-3 text-xs text-muted">Found by wording, in English. It shows that the words are there, not how good anyone is at it.</p>
            </Card>
            <div className="space-y-4">
              <Card title="Work that would show it">{p.projects.length ? <ul className="space-y-2.5 text-sm">{p.projects.map((x: any) => <li key={x.title}><div className="font-medium">{x.title}</div><div className="text-xs text-muted">{x.why}</div></li>)}</ul> : <p className="text-sm text-muted">No gap that needs a project.</p>}</Card>
              <Card title="Week by week">
                {steps ? (steps.steps.length ? <><ul className="space-y-1.5 text-sm">{steps.steps.map((s: any, i: number) => <li key={i}><span className="text-xs text-muted">{s.week}</span><br />{s.task}</li>)}</ul><Button size="sm" className="mt-3" onClick={() => start(steps.steps.map((s: any) => s.task))}>Use these as steps</Button></> : <Notice tone="amber">{steps.notice}</Notice>)
                  : <><p className="mb-3 text-sm text-muted">Your AI provider can spread this plan over the weeks. It may only use what is on this page.</p><Button size="sm" loading={weekly.isPending} onClick={() => weekly.mutate(undefined)}>Spread over weeks</Button></>}
              </Card>
              <p className="text-xs text-muted">CareerOS does not recommend courses: it cannot know which are good or still offered. Choose a source yourself and add it under <Link href="/learning" className={LINK}>Learning</Link>.</p>
            </div>
          </div>
        </>
      )}
      {form && <GoalEditor goal={form} onClose={(saved) => { setForm(null); if (saved) onSaved(saved._id); }} />}
    </div>
  );
}

function Inner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<'goals' | 'plan'>(params.get('tab') === 'plan' ? 'plan' : 'goals');
  const [focus, setFocus] = useState(params.get('open'));
  return (
    <>
      <PageHeader title="Goals" subtitle="What you want to reach, how far you are, and a plan built from job posts and your own records." actions={<Tabs value={tab} onChange={setTab} items={[{ value: 'goals', label: 'Goals' }, { value: 'plan', label: 'Development plan' }]} />} />
      {tab === 'goals' ? <Goals focus={focus} onPlan={() => setTab('plan')} /> : <Plan onSaved={(id) => { setFocus(id); setTab('goals'); }} />}
    </>
  );
}

export default function GoalsPage() {
  return <Suspense><Inner /></Suspense>;
}
