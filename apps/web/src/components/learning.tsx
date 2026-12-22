'use client';

import { ArrowDown, ArrowUp, Check, ChevronDown, ExternalLink, Pencil, Play, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EvidenceLinks, linkInput, type EvidenceLink } from '@/components/evidence-links';
import { RolePick } from '@/components/role-pick';
import { Badge, Button, ErrorBox, Field, Input, Loading, Modal, Notice, Pick, Progress, Select, Textarea, cn } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { GOAL_HORIZONS, LEARNING_STATUS_LABELS, LEARNING_TYPE_LABELS, MIN_SAMPLE, dayInput, fmtDay, localDay, plural, type GoalHorizon, type LearningStatus, type LearningType } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
const INV = [['learning'], ['learning-suggest'], ['goals'], ['skill-gap'], ['skill-matrix'], ['skill-evidence'], ['items'], ['library']];
/** 200 → "3 h 20 min" */
export const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
const num = (v: string) => (v === '' ? null : Number(v));
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface StudyDay { weekday: number; minutes: number }
export interface LearningForm { _id?: string; type: LearningType; title: string; provider: string; url: string; status: LearningStatus; skills: string; goalId: string; projectId: string; total: number | null; done: number | null; unit: string; weeklyMinutes: number | null; estimate: number | null; days: StudyDay[]; targetDate: string; notes: string; evidenceRefs: EvidenceLink[]; revise: boolean }
export const NEW_LEARNING: LearningForm = { type: 'course', title: '', provider: '', url: '', status: 'planned', skills: '', goalId: '', projectId: '', total: null, done: null, unit: 'lessons', weeklyMinutes: null, estimate: null, days: [], targetDate: '', notes: '', evidenceRefs: [], revise: true };
export const learningForm = (l: any): LearningForm => ({ _id: l._id, type: l.type, title: l.title, provider: l.provider ?? '', url: l.url ?? '', status: l.status, skills: (l.skills ?? []).join(', '), goalId: l.goalId ?? '', projectId: l.projectId ?? '', total: l.total ?? null, done: l.done ?? null, unit: l.unit ?? '', weeklyMinutes: l.weeklyMinutes ?? null, estimate: l.estimateMinutes ? Math.round((l.estimateMinutes / 60) * 10) / 10 : null, days: l.days ?? [], targetDate: dayInput(l.targetDate), notes: l.notes ?? '', evidenceRefs: l.evidenceRefs ?? [], revise: !!l.revise });

/** Which days, and how long. Without days, only the minutes a week. */
function StudyDays({ days, weekly, onDays, onWeekly }: { days: StudyDay[]; weekly: number | null; onDays: (d: StudyDay[]) => void; onWeekly: (n: number | null) => void }) {
  const sum = days.reduce((n, d) => n + d.minutes, 0);
  return (
    <Field label="Study days" hint="they fill your week" group>
      <div className="flex flex-wrap items-center gap-2">
        {WEEKDAYS.map((name, i) => {
          const on = days.some((d) => d.weekday === i + 1);
          return <button key={name} type="button" aria-pressed={on} onClick={() => onDays(on ? days.filter((d) => d.weekday !== i + 1) : [...days, { weekday: i + 1, minutes: days[0]?.minutes ?? 45 }].sort((a, b) => a.weekday - b.weekday))} className={cn('h-8.5 rounded-full border px-3 text-[13px] font-semibold', on ? 'border-brand bg-brand text-white' : 'border-line-strong text-soft hover:bg-panel-2')}>{name}</button>;
        })}
      </div>
      {days.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap items-end gap-3">
          {days.map((d) => <label key={d.weekday} className="text-xs text-soft">{WEEKDAYS[d.weekday - 1]}, minutes<Input type="number" min={5} max={720} step={5} className="mt-1 w-24" value={d.minutes || ''} onChange={(e) => onDays(days.map((x) => (x.weekday === d.weekday ? { ...x, minutes: Number(e.target.value) } : x)))} /></label>)}
          <span className="pb-2.5 text-xs text-muted">{hours(sum)} a week</span>
        </div>
      ) : <label className="mt-2.5 block text-xs text-soft">Or only minutes a week<Input type="number" min={0} className="mt-1 w-28" value={weekly ?? ''} onChange={(e) => onWeekly(num(e.target.value))} /></label>}
    </Field>
  );
}

export function LearningEditor({ item, onClose }: { item: LearningForm; onClose: () => void }) {
  const [f, setF] = useState(item);
  const set = (v: Partial<LearningForm>) => setF((x) => ({ ...x, ...v }));
  const goals = useApi<any[]>(['goals'], '/growth/goals');
  const projects = useApi<any[]>(['items', 'project'], '/profile/items?type=project');
  const save = useAction(
    () => {
      const { _id, estimate, ...b } = f;
      return api(_id ? `/growth/learning/${_id}` : '/growth/learning', { method: _id ? 'PATCH' : 'POST', body: { ...b, estimateMinutes: estimate ? Math.round(estimate * 60) : null, weeklyMinutes: b.days.length ? undefined : b.weeklyMinutes, provider: b.provider || null, url: b.url || null, unit: b.unit || null, notes: b.notes || null, goalId: b.goalId || null, projectId: b.projectId || null, targetDate: b.targetDate || null, skills: b.skills.split(',').map((s) => s.trim()).filter(Boolean), evidenceRefs: b.evidenceRefs.map(linkInput) } });
    },
    { success: 'Saved', invalidate: INV, onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={f._id ? 'Edit learning' : 'Add something to learn from'} wide>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <Field label="Type"><Select value={f.type} onChange={(e) => set({ type: e.target.value as LearningType })}>{Object.entries(LEARNING_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Title"><Input autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} /></Field>
          <Field label="Status"><Select value={f.status} onChange={(e) => set({ status: e.target.value as LearningStatus })}>{Object.entries(LEARNING_STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Link" hint="optional"><Input value={f.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From" hint="author, school or site"><Input value={f.provider} onChange={(e) => set({ provider: e.target.value })} /></Field>
          <Field label="Skills" hint="comma separated"><Input value={f.skills} onChange={(e) => set({ skills: e.target.value })} /></Field>
          <Field label="Goal it belongs to" hint="optional"><Select value={f.goalId} onChange={(e) => set({ goalId: e.target.value })}><option value="">None</option>{goals.data?.filter((g) => ['active', 'paused'].includes(g.status) || g._id === f.goalId).map((g) => <option key={g._id} value={g._id}>{g.title}</option>)}</Select></Field>
          <Field label="Project where you use it" hint="optional"><Select value={f.projectId} onChange={(e) => set({ projectId: e.target.value })}><option value="">None</option>{projects.data?.map((p) => <option key={p._id} value={p._id}>{p.title}</option>)}</Select></Field>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Field label="Done"><Input type="number" min={0} value={f.done ?? ''} onChange={(e) => set({ done: num(e.target.value) })} /></Field>
          <Field label="Of"><Input type="number" min={1} value={f.total ?? ''} onChange={(e) => set({ total: num(e.target.value) })} /></Field>
          <Field label="Unit"><Input value={f.unit} onChange={(e) => set({ unit: e.target.value })} placeholder="chapters" /></Field>
          <Field label="Hours in total" hint="your guess"><Input type="number" min={0} step={0.5} value={f.estimate ?? ''} onChange={(e) => set({ estimate: num(e.target.value) })} /></Field>
          <Field label="Finish by"><Input type="date" value={f.targetDate} onChange={(e) => set({ targetDate: e.target.value })} /></Field>
        </div>
        <StudyDays days={f.days} weekly={f.weeklyMinutes} onDays={(days) => set({ days })} onWeekly={(weeklyMinutes) => set({ weeklyMinutes })} />
        <Field label="Notes"><Textarea rows={4} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        <Field label="What shows that you learned it" hint="a certificate, a project, a page" group><EvidenceLinks refs={f.evidenceRefs} onAdd={(r) => set({ evidenceRefs: [...f.evidenceRefs, r] })} onRemove={(i) => set({ evidenceRefs: f.evidenceRefs.filter((_, k) => k !== i) })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand" checked={f.revise} onChange={(e) => set({ revise: e.target.checked })} />When finished, ask me to revise after 7, 21, 60 and 120 days</label>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={f.title.trim().length < 2} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

function LogTime({ l, onClose }: { l: any; onClose: () => void }) {
  const [f, setF] = useState({ minutes: l.weeklyMinutes ? Math.max(15, Math.round(l.weeklyMinutes / 3 / 15) * 15) : 30, done: l.done ?? null, note: '', at: localDay() });
  const save = useAction(() => api(`/growth/learning/${l._id}/sessions`, { body: { minutes: f.minutes, done: f.done, note: f.note || null, at: f.at } }), { success: 'Time logged', invalidate: INV, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Log time: ${l.title}`}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Minutes"><Input autoFocus type="number" min={1} max={1440} value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })} /></Field>
          <Field label="Day"><Input type="date" value={f.at} max={localDay()} onChange={(e) => setF({ ...f, at: e.target.value })} /></Field>
          {l.total && <Field label={`${l.unit || 'Parts'} done`} hint={`of ${l.total}`}><Input type="number" min={0} max={l.total} value={f.done ?? ''} onChange={(e) => setF({ ...f, done: num(e.target.value) })} /></Field>}
        </div>
        <Field label="What did you learn?" hint="optional, searchable later"><Textarea rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <div className="flex justify-end"><Button variant="primary" disabled={!f.minutes} loading={save.isPending} onClick={() => save.mutate(undefined)}>Log</Button></div>
      </div>
    </Modal>
  );
}

const STATE_TEXT: Record<string, [string, 'green' | 'brand' | 'amber' | 'default']> = { demonstrated: ['shown in your work', 'green'], supported: ['certificate or document', 'brand'], self_reported: ['no proof yet', 'amber'], not_in_profile: ['not in your profile', 'default'] };

/** The question that comes back after 7, 21, 60 and 120 days. */
export function Revise({ l }: { l: any }) {
  const revise = useAction((remembered: boolean) => api<any>(`/growth/learning/${l._id}/revision`, { body: { remembered } }), { success: (r) => (r.revision?.dueAt ? `Next time: ${fmtDay(r.revision.dueAt)}` : 'That was the last one. Well remembered.'), invalidate: INV });
  return (
    <div className="text-sm" role="group" aria-label={`Revise ${l.title}`}>
      <p className="font-semibold">{l.title}</p>
      <p className="mt-0.5 text-[13px] text-soft">Take a few minutes: can you still explain it without looking?</p>
      {l.notes && <details className="mt-1.5 text-xs"><summary className="cursor-pointer text-soft">Your notes</summary><p className="mt-1 whitespace-pre-wrap">{l.notes}</p></details>}
      <div className="mt-2.5 flex flex-wrap gap-2"><Button size="sm" variant="primary" loading={revise.isPending} onClick={() => revise.mutate(true)}>Yes, I remember</Button><Button size="sm" loading={revise.isPending} onClick={() => revise.mutate(false)}>Not well, start again</Button></div>
    </div>
  );
}

/** One thing to learn: a line that opens to everything you can do with it. */
export function LearningStep({ l, open, onToggle, onEdit, move }: { l: any; open: boolean; onToggle: () => void; onEdit: () => void; move?: { up?: () => void; down?: () => void } }) {
  const [log, setLog] = useState(false);
  const patch = useAction((status: string) => api(`/growth/learning/${l._id}`, { method: 'PATCH', body: { status } }), { invalidate: INV });
  const add = useAction((skill: string) => api(`/growth/learning/${l._id}/skills`, { body: { skill } }), { success: 'Added to your profile as self-reported', invalidate: INV });
  const remove = useAction(() => api(`/growth/learning/${l._id}`, { method: 'DELETE' }), { success: 'Deleted', invalidate: INV });
  const p = l.pace;
  const spent = (l.sessions ?? []).reduce((n: number, s: any) => n + (s.minutes ?? 0), 0);
  const type = LEARNING_TYPE_LABELS[l.type as LearningType];
  const line = [type, l.provider, l.notes?.trim() && 'your notes', spent ? hours(spent) : l.estimateMinutes ? `about ${hours(l.estimateMinutes)}` : null, l.status === 'done' ? 'done' : l.status === 'in_progress' ? 'in progress' : null].filter(Boolean).join(' · ');
  const more = [p.minutes7d > 0 && `${hours(p.minutes7d)} in the last 7 days${l.weeklyMinutes ? ` of ${hours(l.weeklyMinutes)} planned` : ''}`, l.status !== 'done' && l.targetDate && `finish by ${fmtDay(l.targetDate)}`, l.completedAt && `finished ${fmtDay(l.completedAt)}`].filter(Boolean).join(' · ');
  const done = l.status === 'done';
  const live = l.status === 'in_progress';
  return (
    <li id={`learning-${l._id}`} className="scroll-mt-4 border-t border-line-soft first:border-t-0">
      <div className="flex items-start gap-3 py-3">
        <span aria-hidden className={cn('mt-0.5 grid size-6 shrink-0 place-items-center rounded-full', done ? 'bg-brand-soft text-brand-2' : live ? 'bg-brand text-white' : 'bg-panel-2 text-soft')}>{done ? <Check className="size-3.5" /> : live ? <Play className="size-3 fill-current" /> : <span className="size-1 rounded-full bg-current" />}</span>
        <button type="button" aria-expanded={open} onClick={onToggle} className="group min-w-0 flex-1 text-left">
          <span className="block break-words text-[15px] font-semibold group-hover:text-brand-2">{l.title}</span>
          <span className="block text-[13px] text-muted">{line}</span>
        </button>
        <span className="flex shrink-0 items-center gap-1.5">
          {p.overdue && <Badge tone="amber">Past its date</Badge>}
          {done ? (l.proven ? <Badge tone="green">Evidence added</Badge> : <Badge tone="amber">No proof yet</Badge>) : l.status === 'dropped' ? <Badge>Dropped</Badge> : l.repo ? <a href={l.repo.url} target="_blank" rel="noopener noreferrer" title={l.repo.name} className={cn(LINK, 'text-xs font-semibold')}>Links to repo</a> : <Badge tone={live ? 'brand' : 'default'}>{live ? 'In progress' : 'Not started'}</Badge>}
          <button type="button" aria-label={`${open ? 'Close' : 'Open'} ${l.title}`} onClick={onToggle} className="rounded p-1 text-muted hover:text-text"><ChevronDown className={cn('size-4 transition', open && 'rotate-180')} /></button>
        </span>
      </div>
      {open && (
        <div className="space-y-3 pb-4 pl-9 text-sm">
          {(more || l.url) && <p className="text-[13px] text-soft">{more}{l.url && <>{more && ' · '}<a href={l.url} target="_blank" rel="noopener noreferrer" className={cn(LINK, 'inline-flex items-center gap-1')}>Open the source <ExternalLink className="size-3" /></a></>}</p>}
          {l.progress !== null && !done && <div><Progress pct={l.progress} label={`Progress of ${l.title}`} /><p className="mt-1 text-xs text-muted">{l.done ?? 0} of {l.total} {l.unit}{p.perWeek && p.left > 0 && `. ${p.perWeek} a week to finish on time.`}</p></div>}
          {l.skillStates.length > 0 && (
            <ul className="space-y-1 text-xs">
              {l.skillStates.map((s: any) => (
                <li key={s.name} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">{s.name}</span><Badge tone={STATE_TEXT[s.state][1]}>{STATE_TEXT[s.state][0]}</Badge>
                  {done && s.state === 'not_in_profile' && <button className={LINK} onClick={() => add.mutate(s.name)}>Add to profile</button>}
                  {done && s.state === 'self_reported' && <Link href="/evidence" className={LINK}>Record where you used it</Link>}
                </li>
              ))}
            </ul>
          )}
          {(l.goal || l.project || l.evidenceRefs.length > 0) && <div className="space-y-0.5 text-xs text-muted">{l.goal && <div>Goal: <Link href={`/goals?open=${l.goalId}`} className={LINK}>{l.goal}</Link></div>}{l.project && <div>Used in: {l.project}</div>}{l.evidenceRefs.map((r: any, i: number) => <div key={i}>Proof: {r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" className={LINK}>{r.label}</a> : r.label}{!r.found && ' (deleted)'}</div>)}</div>}
          {l.notes && <details className="text-xs"><summary className="cursor-pointer text-soft">Your notes</summary><p className="mt-1 whitespace-pre-wrap">{l.notes}</p></details>}
          {done && !l.proven && <p className="text-[13px] text-soft">Finishing it does not prove the skill yet. Add a certificate, a project or a page that shows it with “Add proof”.</p>}
          <div className="flex flex-wrap items-center gap-2">
            {!done && l.status !== 'dropped' && <><Button size="sm" variant="primary" onClick={() => setLog(true)}>Log time</Button><Button size="sm" loading={patch.isPending} onClick={() => patch.mutate('done')}>Finished</Button></>}
            {l.status === 'planned' && <Button size="sm" loading={patch.isPending} onClick={() => patch.mutate('in_progress')}>Start</Button>}
            {done && !l.proven && <Button size="sm" variant="primary" onClick={onEdit}>Add proof</Button>}
            {['done', 'dropped'].includes(l.status) && <Button size="sm" loading={patch.isPending} onClick={() => patch.mutate('in_progress')}>Take up again</Button>}
            {['planned', 'in_progress'].includes(l.status) && <Button size="sm" variant="ghost" loading={patch.isPending} onClick={() => patch.mutate('dropped')}>Drop</Button>}
            <span className="ml-auto flex">
              {move && <><Button size="sm" variant="ghost" aria-label={`Move ${l.title} up`} disabled={!move.up} onClick={move.up}><ArrowUp className="size-3.5" /></Button><Button size="sm" variant="ghost" aria-label={`Move ${l.title} down`} disabled={!move.down} onClick={move.down}><ArrowDown className="size-3.5" /></Button></>}
              <Button size="sm" variant="ghost" aria-label={`Edit ${l.title}`} onClick={onEdit}><Pencil className="size-3.5" /></Button>
              <Button size="sm" variant="ghost" aria-label={`Delete ${l.title}`} loading={remove.isPending} onClick={() => confirm(`Delete “${l.title}” with its notes and logged time?`) && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button>
            </span>
          </div>
        </div>
      )}
      {log && <LogTime l={l} onClose={() => setLog(false)} />}
    </li>
  );
}

/** Steps from the skill gaps of a role. The person looks through them; only ticked ones are saved. */
export function BuildPlan({ onClose, onDone }: { onClose: () => void; onDone: (goalId: string) => void }) {
  const [role, setRole] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<GoalHorizon>('90d');
  const [off, setOff] = useState<string[]>([]);
  const q = useApi<any>(['learning-suggest', role, horizon], role ? `/growth/learning/suggest${qs({ role, horizon })}` : null);
  const s = q.data;
  const chosen = (s?.steps ?? []).filter((x: any) => !x.already && !off.includes(x.title));
  const save = useAction(
    () => api<any>('/growth/learning/plan', { body: { role, horizon, steps: chosen.map(({ type, title, url, skills, projectId }: any) => ({ type, title, url, skills, projectId })) } }),
    { success: (r) => `${plural(r.added, 'step')} added${r.madeGoal ? ' with a new goal' : ''}`, invalidate: INV, onSuccess: (r: any) => { onDone(r.goalId); onClose(); } },
  );
  return (
    <Modal open onClose={onClose} title="Build a plan from your skill gaps" wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <RolePick value={role} onChange={(r) => { setRole(r); setOff([]); }} />
          <Pick label="Time" className="w-32" value={horizon} onChange={(e) => setHorizon(e.target.value as GoalHorizon)}>{(['30d', '90d', '6m'] as const).map((k) => <option key={k} value={k}>{GOAL_HORIZONS[k].label}</option>)}</Pick>
        </div>
        {q.isFetching && !s && <Loading rows={4} />}
        {q.isError && <ErrorBox error={q.error} retry={() => q.refetch()} />}
        {s && !s.posts && <p className="text-sm text-soft">No saved job posts for “{s.role}” yet, so there is nothing to compare your skills with. Run a <Link href="/jobs" className={LINK}>job scan</Link> for this title first, or add what you want to learn yourself.</p>}
        {s && s.posts > 0 && !s.steps.length && <p className="text-sm text-soft">Every skill that these posts name is in your confirmed records. There is no gap to plan for.</p>}
        {s?.steps.length > 0 && (
          <>
            <p className="text-[13px] text-soft">From {plural(s.posts, 'saved job post')} by {plural(s.employers, 'employer')}{s.employers < MIN_SAMPLE && ', which is few, so read it as a hint'}. The steps go under the goal “{s.goal.title}”{s.goal.id ? ', which you already have' : ''}.</p>
            <ul className="divide-y divide-line-soft">
              {s.steps.map((x: any) => (
                <li key={x.title} className="py-2.5">
                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-1 accent-brand" disabled={x.already} checked={!x.already && !off.includes(x.title)} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((t) => t !== x.title) : [...o, x.title]))} />
                    <span className="min-w-0">
                      <span className="block break-words font-semibold">{x.title}{x.already && <Badge className="ml-2">Already in your learning</Badge>}</span>
                      <span className="block text-[13px] text-soft">{LEARNING_TYPE_LABELS[x.type as LearningType]} · {x.why}</span>
                      {x.url && <a href={x.url} target="_blank" rel="noopener noreferrer" className={cn(LINK, 'inline-flex items-center gap-1 text-xs')}>{x.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')} <ExternalLink className="size-3" /></a>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <Notice>CareerOS links official documentation only. It names no courses, because it cannot know which are good or still offered.</Notice>
          </>
        )}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!chosen.length} loading={save.isPending} onClick={() => save.mutate(undefined)}>{chosen.length ? `Add ${plural(chosen.length, 'step')}` : 'Add steps'}</Button></div>
      </div>
    </Modal>
  );
}
