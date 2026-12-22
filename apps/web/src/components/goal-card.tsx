'use client';

import { Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { GOAL_KIND_LABELS, GOAL_STATUS_LABELS, PACE_LABELS, dayInput, fmtDay, plural } from '@/lib/constants';
import { useAction } from '@/lib/hooks';
import { criteriaTitle } from './goal-form';
import { Badge, Button, Field, Input, Modal, Notice, Progress, Textarea, Tick, cn, type Tone } from './ui';

const LINK = 'text-brand-2 hover:underline';
const PACE_TONE: Record<string, Tone> = { on_track: 'green', behind: 'amber', overdue: 'red', not_measured: 'default', closed: 'default' };
export const GOAL_KEYS = [['goals'], ['learning'], ['notifications']];
const left = (d: number) => (d < 0 ? `${-d} ${d === -1 ? 'day' : 'days'} past its date` : d === 0 ? 'Due today' : `${d} ${d === 1 ? 'day' : 'days'} left`);

function CriterionRow({ goalId, c }: { goalId: string; c: any }) {
  const [now, setNow] = useState(String(c.current ?? c.start ?? 0));
  const tick = useAction((body: object) => api(`/growth/goals/${goalId}/tick`, { body: { criterionId: c._id, ...body } }), { invalidate: GOAL_KEYS, wait: true });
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
        {c.progress === 100 ? <Badge tone="green">Shown</Badge> : <span className="text-xs text-muted">Not shown yet. <Link href="/evidence/new" className={LINK}>Add the work</Link></span>}
      </li>
    );
  return (
    <li>
      <label className="flex items-start gap-2"><Tick className="mt-0.5" checked={c.progress === 100} busy={tick.isPending} onChange={(done) => tick.mutate({ done })} /><span className={cn(c.progress === 100 && 'text-muted line-through')}>{c.text}</span></label>
    </li>
  );
}

function StatusDialog({ goal, to, onClose }: { goal: any; to: 'achieved' | 'dropped'; onClose: () => void }) {
  const [note, setNote] = useState('');
  const save = useAction(() => api(`/growth/goals/${goal._id}/status`, { body: { status: to, note: note || null } }), { success: to === 'achieved' ? 'Goal achieved' : 'Goal dropped', invalidate: GOAL_KEYS, onSuccess: onClose });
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
  const save = useAction(() => api(`/growth/goals/${goal._id}/reviews`, { body: { note, ...(date !== dayInput(goal.targetDate) ? { targetDate: date } : {}) } }), { success: 'Review saved', invalidate: GOAL_KEYS, onSuccess: onClose });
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

/** The state of a goal in one or two words. A goal nobody has worked on yet is “Not started”, not “On track”. */
export function goalState(g: any): { label: string; tone: Tone } {
  if (g.status !== 'active') return { label: GOAL_STATUS_LABELS[g.status as keyof typeof GOAL_STATUS_LABELS], tone: g.status === 'achieved' ? 'green' : 'default' };
  if (g.progress.pct === 0 && g.pace.state !== 'overdue') return { label: 'Not started', tone: g.pace.state === 'behind' ? 'amber' : 'default' };
  return { label: PACE_LABELS[g.pace.state as keyof typeof PACE_LABELS], tone: PACE_TONE[g.pace.state] };
}
const ago = (at: string) => { const n = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 86_400_000)); return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };

export function GoalCard({ g, focus, onEdit }: { g: any; focus: boolean; onEdit: () => void }) {
  const [open, setOpen] = useState(focus);
  const [dialog, setDialog] = useState<'review' | 'achieved' | 'dropped' | null>(null);
  const [history, setHistory] = useState(false);
  const tick = useAction((v: { taskId: string; done: boolean }) => api(`/growth/goals/${g._id}/tick`, { body: v }), { invalidate: GOAL_KEYS, wait: true });
  const status = useAction((s: string) => api(`/growth/goals/${g._id}/status`, { body: { status: s } }), { invalidate: GOAL_KEYS });
  const remove = useAction(() => api(`/growth/goals/${g._id}`, { method: 'DELETE' }), { success: 'Goal deleted', invalidate: GOAL_KEYS });
  const live = g.status === 'active' || g.status === 'paused';
  const overdue = (t: any) => !t.done && t.dueAt && new Date(t.dueAt) < new Date(new Date().toDateString());
  const s = goalState(g);
  const done = g.criteria.map((c: any) => c.text);
  const last = g.reviews?.[g.reviews.length - 1]?.at;
  return (
    <article aria-label={g.title} className={cn('min-w-0 rounded-card border border-line bg-panel p-4.5', open && 'md:col-span-full', focus && 'ring-2 ring-brand/60')}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Badge>{GOAL_KIND_LABELS[g.kind as keyof typeof GOAL_KIND_LABELS]}</Badge>
        <Badge tone={s.tone} title={live ? `${g.pace.elapsedPct}% of the time has passed` : undefined}>{s.label}</Badge>
        {g.reviewDue && <Badge tone="brand">Review due</Badge>}
        <span className="ml-auto whitespace-nowrap" title={live ? left(g.pace.daysLeft) : undefined}>{live ? `by ${fmtDay(g.targetDate)}` : `closed ${fmtDay(g.closedAt)}`}</span>
      </div>
      <h2 className="mt-2.5 break-words text-base font-bold leading-snug"><button type="button" aria-expanded={open} className="text-left hover:text-brand-2" onClick={() => setOpen(!open)}>{g.title}</button></h2>
      {!open && <p className="mt-1.5 text-[13px] leading-relaxed text-soft">{done.length ? <><b className="font-semibold text-text">{g.kind === 'work' ? 'Key results:' : 'Done when:'}</b> {done.slice(0, 2).join('; ')}{done.length > 2 && `; ${done.length - 2} more`}</> : 'Add at least one thing that tells you when this is reached. Until then progress cannot be measured.'}</p>}
      {g.progress.pct !== null && (
        <div className="mt-2.5">
          <div className="mb-1 flex justify-between gap-2 text-xs"><span className="text-soft">{g.progress.basis === 'criteria' ? `${g.progress.met} of ${g.progress.total} reached` : `${g.progress.tasksDone} of ${g.tasks.length} steps done`}</span><b>{g.progress.pct}%</b></div>
          <Progress pct={g.progress.pct} label={`Progress of ${g.title}`} bare />
        </div>
      )}
      {!open && (
        <>
          <p className="mt-2.5 text-xs text-muted">{[g.skills?.length && `Skills: ${g.skills.slice(0, 4).join(', ')}`, g.tasks.length > 0 && g.progress.basis === 'criteria' && `${g.tasks.filter((t: any) => t.done).length} of ${plural(g.tasks.length, 'step')} done`, live && (last ? `Last review ${ago(last)}` : 'Not reviewed yet')].filter(Boolean).join(' · ')}</p>
          <button type="button" aria-label={`Open ${g.title}`} className="mt-2.5 text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => setOpen(true)}>Open</button>
        </>
      )}
      {open && (
        <div className="mt-4 space-y-4 text-sm">
          {g.description && <p className="whitespace-pre-wrap">{g.description}</p>}
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <h3 className="mb-2 font-sans text-sm font-semibold tracking-normal">{criteriaTitle(g.kind)}</h3>
              {g.criteria.length ? <ul className="space-y-2.5">{g.criteria.map((c: any) => <CriterionRow key={`${c._id}${c.current}`} goalId={g._id} c={c} />)}</ul> : <Notice>Add at least one thing that tells you when this is reached. Until then progress cannot be measured.</Notice>}
            </div>
            {g.tasks.length > 0 && (
              <div>
                <h3 className="mb-2 font-sans text-sm font-semibold tracking-normal">Next steps</h3>
                <ul className="space-y-1.5">
                  {g.tasks.map((t: any) => (
                    <li key={t._id}>
                      <label className="flex items-start gap-2"><Tick className="mt-0.5" checked={!!t.done} busy={tick.isPending && tick.variables?.taskId === t._id} onChange={(on) => tick.mutate({ taskId: t._id, done: on })} /><span className={cn('min-w-0', t.done && 'text-muted line-through')}>{t.text}{t.dueAt && !t.done && <span className={cn('ml-2 whitespace-nowrap text-xs', overdue(t) ? 'text-warn' : 'text-muted')}>{overdue(t) ? 'was due' : 'due'} {fmtDay(t.dueAt)}</span>}</span></label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {(g.learning.length > 0 || g.projects.length > 0 || g.skills?.length > 0) && (
            <div className="space-y-1 text-xs text-muted">
              {g.skills?.length > 0 && <div>Skills: {g.skills.join(', ')}</div>}
              {g.learning.map((l: any) => <div key={l.id}>Learning: <Link href="/learning" className={LINK}>{l.title}</Link>{l.progress !== null && ` (${l.progress}%)`}</div>)}
              {g.projects.map((p: any) => <div key={p.id}>Project: {p.title}</div>)}
            </div>
          )}
          <p className="text-xs text-muted">{live ? `${left(g.pace.daysLeft)}. ${g.pace.elapsedPct}% of the time has passed. ` : ''}{last ? `Last review ${ago(last)}.` : live ? 'Not reviewed yet.' : ''}</p>
          <div className="flex flex-wrap gap-2 border-t border-line-soft pt-3">
            {live && <><Button size="sm" variant={g.reviewDue ? 'primary' : 'secondary'} onClick={() => setDialog('review')}>Review</Button><Button size="sm" onClick={() => setDialog('achieved')}>Achieved</Button><Button size="sm" variant="ghost" onClick={() => status.mutate(g.status === 'paused' ? 'active' : 'paused')}>{g.status === 'paused' ? 'Continue' : 'Pause'}</Button><Button size="sm" variant="ghost" onClick={() => setDialog('dropped')}>Drop</Button></>}
            {!live && <Button size="sm" onClick={() => status.mutate('active')}>Open again</Button>}
            {g.reviews?.length > 0 && <Button size="sm" variant="ghost" aria-expanded={history} onClick={() => setHistory(!history)}>History ({g.reviews.length})</Button>}
            <span className="ml-auto flex gap-1">
              <Button size="sm" variant="ghost" aria-label={`Edit ${g.title}`} onClick={onEdit}><Pencil className="size-3.5" /></Button>
              <Button size="sm" variant="ghost" aria-label={`Delete ${g.title}`} onClick={() => confirm(`Delete “${g.title}” and its reviews? Learning items stay.`) && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button>
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Close</Button>
            </span>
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
      )}
      {dialog === 'review' && <ReviewDialog goal={g} onClose={() => setDialog(null)} />}
      {(dialog === 'achieved' || dialog === 'dropped') && <StatusDialog goal={g} to={dialog} onClose={() => setDialog(null)} />}
    </article>
  );
}
