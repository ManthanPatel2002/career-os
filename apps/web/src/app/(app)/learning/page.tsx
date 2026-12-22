'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Certificates } from '@/components/certificates';
import { BuildPlan, LearningEditor, LearningStep, NEW_LEARNING, Revise, WEEKDAYS, hours, learningForm, type LearningForm } from '@/components/learning';
import { Button, Card, Empty, ErrorBox, Kpi, Loading, PageHeader, Select, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDay, localDay, plural, type LearningType } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
const KINDS: Record<LearningType, [string, string]> = { course: ['course', 'courses'], book: ['book', 'books'], documentation: ['documentation', 'documentations'], tutorial: ['tutorial', 'tutorials'], certification: ['certification', 'certifications'], experiment: ['practice project', 'practice projects'], other: ['other', 'other'] };
/** "2 courses, 1 book" */
const kinds = (items: any[]) => [...new Set(items.map((i) => i.type as LearningType))].map((t) => { const n = items.filter((i) => i.type === t).length; return `${n} ${KINDS[t][n === 1 ? 0 : 1]}`; }).join(', ');

interface Plan { goalId: string; title: string; targetDate: string | null; status: string; fromGaps: string | null; skills: string[]; steps: string[]; done: number }
interface Data { items: any[]; plans: Plan[]; week: { minutes: number; planned: number; rows: any[] }; strengthened: { skills: string[]; quarter: string } }

function Week({ week, onOpen }: { week: Data['week']; onOpen: (id: string) => void }) {
  const today = localDay();
  return (
    <Card title="This week">
      {week.rows.length ? (
        <ul className="divide-y divide-line-soft text-sm">
          {week.rows.map((r) => (
            <li key={`${r.date}-${r.kind}-${r.id}`} className="grid grid-cols-[3rem_1fr] gap-2 py-2.5 first:pt-0 last:pb-0">
              <span className={cn('text-[13px] font-semibold', r.date === today ? 'text-brand-2' : 'text-soft')} title={fmtDay(r.date)}>{WEEKDAYS[(new Date(`${r.date}T00:00:00Z`).getUTCDay() + 6) % 7]}</span>
              <span className="min-w-0 break-words">
                {r.id && r.kind === 'study' ? <button type="button" onClick={() => onOpen(r.id)} className="text-left hover:text-brand-2">{r.title}</button> : r.title}
                {r.minutes && <> · {hours(r.minutes)}</>}
                {r.logged > 0 && <span className="text-brand-2"> · {r.logged >= r.minutes ? 'done' : `${hours(r.logged)} logged`}</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-soft">No study days yet. Edit something you learn and choose the days, and your week appears here.</p>}
    </Card>
  );
}

function Learning() {
  const params = useSearchParams();
  const q = useApi<Data>(['learning'], '/growth/learning');
  const [form, setForm] = useState<LearningForm | null>(null);
  const [building, setBuilding] = useState(false);
  const [open, setOpen] = useState<string | null>(params.get('open'));
  const [picked, setPicked] = useState<string | null>(null);
  const [rest, setRest] = useState(false);
  const certs = useRef<HTMLDivElement>(null);
  const toCerts = params.get('tab') === 'certificates';
  const ready = !!q.data;
  const order = useAction((ids: string[]) => api('/growth/learning/order', { body: { ids } }), { invalidate: [['learning']] });
  useEffect(() => { if (ready && toCerts) certs.current?.scrollIntoView({ block: 'start' }); }, [ready, toCerts]);
  // Opened from the week list or a link: bring the line into view.
  const show = (id: string) => {
    const l = q.data?.items.find((i) => i._id === id);
    if (!l) return;
    if (l.goalId && q.data!.plans.some((p) => p.goalId === l.goalId)) setPicked(l.goalId);
    if (l.status === 'dropped' || (l.status === 'done' && !q.data!.plans.some((p) => p.steps.includes(id)))) setRest(true);
    setOpen(id);
    setTimeout(() => document.getElementById(`learning-${id}`)?.scrollIntoView({ block: 'center' }), 50);
  };
  const linked = params.get('open');
  useEffect(() => { if (ready && linked) show(linked); }, [ready, linked]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = <PageHeader title="Learning & certifications" subtitle="Learning tied to your goals and skill gaps. Finished work becomes skill evidence." actions={<><Button onClick={() => setForm(NEW_LEARNING)}><Plus className="size-4" /> Add resource</Button><Button variant="primary" onClick={() => setBuilding(true)}>Build plan from gaps</Button></>} />;
  if (q.isLoading) return <>{header}<Loading rows={5} /></>;
  if (q.isError) return <>{header}<ErrorBox error={q.error} retry={() => q.refetch()} /></>;
  const { items, plans, week, strengthened } = q.data!;
  const live = items.filter((i) => i.status === 'in_progress');
  const due = items.filter((i) => i.revisionDue);
  const plan = plans.find((p) => p.goalId === picked) ?? plans.find((p) => p.done < p.steps.length) ?? plans[0];
  const by = new Map(items.map((i) => [i._id, i]));
  const inPlans = new Set(plans.flatMap((p) => p.steps));
  const loose = items.filter((i) => ['planned', 'in_progress'].includes(i.status) && !inPlans.has(i._id));
  const closed = items.filter((i) => ['done', 'dropped'].includes(i.status) && !inPlans.has(i._id));
  const step = (l: any, move?: { up?: () => void; down?: () => void }) => <LearningStep key={l._id} l={l} open={open === l._id} onToggle={() => setOpen(open === l._id ? null : l._id)} onEdit={() => setForm(learningForm(l))} move={move} />;
  const swap = (ids: string[], a: number, b: number) => { const next = [...ids]; [next[a], next[b]] = [next[b], next[a]]; order.mutate(next); };
  return (
    <>
      {header}
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
          <Kpi label="This week" value={hours(week.minutes)} hint={week.planned ? `of ${hours(week.planned)} planned` : 'no study time planned'} />
          <Kpi label="In progress" value={live.length} hint={live.length ? kinds(live) : 'nothing started'} />
          <Kpi label="Skills strengthened" value={strengthened.skills.length} hint={strengthened.skills.length ? `${strengthened.skills.slice(0, 3).join(', ')}${strengthened.skills.length > 3 ? '…' : ''}` : `with evidence, in ${strengthened.quarter}`} />
          <Kpi label="Revision due" value={plural(due.length, 'topic')} hint="spaced review" />
        </div>
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            {due.length > 0 && <Card title="Revise now"><div className="space-y-4 divide-y divide-line-soft [&>*+*]:pt-4">{due.map((l) => <Revise key={l._id} l={l} />)}</div></Card>}
            {plan && (
              <Card title={`Current learning plan${plan.skills.length ? ` · ${plan.skills.slice(0, 2).join(' & ')}${plan.skills.length > 2 ? ` and ${plan.skills.length - 2} more` : ''}` : ''}`} actions={plans.length > 1 && <Select aria-label="Choose a plan" className="w-56 max-w-full" value={plan.goalId} onChange={(e) => { setPicked(e.target.value); setOpen(null); }}>{plans.map((p) => <option key={p.goalId} value={p.goalId}>{p.title} ({p.done} of {p.steps.length})</option>)}</Select>}>
                <p className="-mt-2 border-b border-line-soft pb-3 text-[13px] text-soft">For goal: <Link href={`/goals?open=${plan.goalId}`} className={LINK}>“{plan.title}”</Link>{plan.fromGaps && ' · from skill gap analysis'}{plan.targetDate && ` · until ${fmtDay(plan.targetDate)}`}{plan.status === 'paused' && ' · paused'}</p>
                <ol>{plan.steps.map((id, i) => by.has(id) && step(by.get(id), plan.steps.length > 1 ? { up: i > 0 ? () => swap(plan.steps, i, i - 1) : undefined, down: i < plan.steps.length - 1 ? () => swap(plan.steps, i, i + 1) : undefined } : undefined))}</ol>
                <p className="mt-3 text-[13px] text-soft">Resources come from your own list or official documentation. CareerOS does not make up course links or prices.</p>
              </Card>
            )}
            {loose.length > 0 && <Card title={plan ? 'Other learning' : 'Your learning'}><ol>{loose.map((l) => step(l))}</ol></Card>}
            {!items.length && <Empty title="Nothing here yet" body="Compare your skills with the posts you saved and take the steps you want, or add a course, a book or a practice project of your own." action={<Button variant="primary" onClick={() => setBuilding(true)}>Build plan from gaps</Button>} />}
            {closed.length > 0 && <details open={rest || closed.some((l) => l._id === open) || (!plan && !loose.length)} onToggle={(e) => setRest(e.currentTarget.open)} className="rounded-card border border-line bg-panel px-5 py-4"><summary className="cursor-pointer text-sm font-semibold">Finished and dropped ({closed.length})</summary><ol className="mt-2">{closed.map((l) => step(l))}</ol></details>}
            {items.length > 0 && <p className="text-xs text-muted">Finishing something does not prove a skill. It counts in matching and applications once your confirmed work or a certificate shows it.</p>}
          </div>
          <div className="min-w-0 space-y-4">
            <Week week={week} onOpen={show} />
            <div ref={certs} className="scroll-mt-4"><Certificates planned={items.filter((i) => i.type === 'certification' && ['planned', 'in_progress'].includes(i.status))} onOpen={show} /></div>
          </div>
        </div>
      </div>
      {form && <LearningEditor item={form} onClose={() => setForm(null)} />}
      {building && <BuildPlan onClose={() => setBuilding(false)} onDone={setPicked} />}
    </>
  );
}

export default function LearningPage() {
  return <Suspense><Learning /></Suspense>;
}
