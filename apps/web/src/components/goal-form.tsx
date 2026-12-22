'use client';

import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { GOAL_HORIZONS, GOAL_KIND_LABELS, dayInput } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

interface Criterion { id?: string; kind: 'check' | 'number' | 'skill'; text: string; start?: number | null; target?: number | null; current?: number | null; unit?: string | null; skill?: string | null }
interface Task { id?: string; text: string; dueAt?: string | null }
export interface GoalForm {
  _id?: string;
  title: string;
  description?: string | null;
  kind: string;
  horizon: string;
  startDate?: string | null;
  targetDate?: string | null;
  targetRole?: string | null;
  criteria: Criterion[];
  tasks: Task[];
  skills?: string[];
  projectIds?: string[];
}
export const NEW_GOAL: GoalForm = { title: '', kind: 'role', horizon: '90d', criteria: [], tasks: [], skills: [], projectIds: [] };

/** For an objective at work the criteria are its key results. */
export const criteriaTitle = (kind: string) => (kind === 'work' ? 'Key results' : 'How you will know');

/** A saved goal as the form wants it: list entries keep their id, so an edit keeps their progress. */
export const toForm = (g: any): GoalForm => ({
  _id: g._id, title: g.title, description: g.description, kind: g.kind, horizon: g.horizon, startDate: dayInput(g.startDate), targetDate: dayInput(g.targetDate), targetRole: g.targetRole, skills: g.skills ?? [], projectIds: (g.projects ?? []).map((p: any) => p.id),
  criteria: g.criteria.map((c: any) => ({ id: c._id, kind: c.kind, text: c.text, start: c.start, target: c.target, unit: c.unit, skill: c.skill })),
  tasks: g.tasks.map((t: any) => ({ id: t._id, text: t.text, dueAt: dayInput(t.dueAt) || null })),
});

const number = (v: string) => (v === '' ? null : Number(v));
const KINDS = { check: 'Something to reach', number: 'A number', skill: 'A skill, shown by work' } as const;

export function GoalEditor({ goal, onClose }: { goal: GoalForm; onClose: (saved?: any) => void }) {
  const [f, setF] = useState<GoalForm>(goal);
  const [skills, setSkills] = useState((goal.skills ?? []).join(', '));
  const projects = useApi<any[]>(['items', 'project'], '/profile/items?type=project');
  const set = (v: Partial<GoalForm>) => setF((x) => ({ ...x, ...v }));
  const crit = (i: number, v: Partial<Criterion>) => set({ criteria: f.criteria.map((c, k) => (k === i ? { ...c, ...v } : c)) });
  const task = (i: number, v: Partial<Task>) => set({ tasks: f.tasks.map((c, k) => (k === i ? { ...c, ...v } : c)) });
  const custom = f.horizon === 'custom';
  const known = criteriaTitle(f.kind);
  const save = useAction(
    () =>
      api(f._id ? `/growth/goals/${f._id}` : '/growth/goals', {
        method: f._id ? 'PATCH' : 'POST',
        body: {
          title: f.title, description: f.description || null, kind: f.kind, horizon: f.horizon, targetRole: f.targetRole || null,
          ...(f.startDate ? { startDate: f.startDate } : {}),
          // For a fixed period the end follows from the start, unless it was moved in a review.
          ...(custom || (f._id && f.horizon === goal.horizon && f.startDate === goal.startDate) ? { targetDate: f.targetDate || null } : {}),
          skills: skills.split(',').map((s) => s.trim()).filter(Boolean),
          projectIds: f.projectIds ?? [],
          criteria: f.criteria.filter((c) => c.text.trim() || c.skill).map((c) => ({ ...c, text: c.text.trim() || `${c.skill} is shown by confirmed work` })),
          tasks: f.tasks.filter((t) => t.text.trim()).map((t) => ({ ...t, dueAt: t.dueAt || null })),
        },
      }),
    { success: f._id ? 'Goal saved' : 'Goal added', invalidate: [['goals'], ['learning']], onSuccess: (r) => onClose(r) },
  );
  return (
    <Modal open onClose={() => onClose()} title={f._id ? 'Edit goal' : 'New goal'} wide>
      <div className="space-y-4">
        <Field label="What do you want to reach?"><Input autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Lead a team of my own" maxLength={200} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Kind"><Select value={f.kind} onChange={(e) => set({ kind: e.target.value })}>{Object.entries(GOAL_KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Period"><Select value={f.horizon} onChange={(e) => set({ horizon: e.target.value })}>{Object.entries(GOAL_HORIZONS).map(([k, h]) => <option key={k} value={k}>{h.label}</option>)}</Select></Field>
          {custom ? <Field label="Reach it by"><Input type="date" value={f.targetDate ?? ''} onChange={(e) => set({ targetDate: e.target.value })} /></Field> : <Field label="Target role" hint="optional"><Input value={f.targetRole ?? ''} onChange={(e) => set({ targetRole: e.target.value })} maxLength={120} /></Field>}
        </div>
        <Field label="Why it matters" hint="optional"><Textarea rows={2} value={f.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Field>

        <div role="group" aria-label={known}>
          <div className="mb-1 flex items-center justify-between text-sm font-medium">{known}<Button size="sm" onClick={() => set({ criteria: [...f.criteria, { kind: 'check', text: '' }] })}><Plus className="size-3.5" /> Add</Button></div>
          <p className="mb-2 text-xs text-muted">Progress is counted from these. A skill counts only when confirmed work or a certificate shows it.</p>
          <ul className="space-y-2">
            {f.criteria.map((c, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2">
                <Select aria-label={`Kind of criterion ${i + 1}`} className="w-48" value={c.kind} onChange={(e) => crit(i, { kind: e.target.value as Criterion['kind'] })}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                {c.kind === 'skill'
                  ? <Input aria-label={`Skill for criterion ${i + 1}`} className="w-52 min-w-0 flex-1" placeholder="Docker" value={c.skill ?? ''} onChange={(e) => crit(i, { skill: e.target.value, text: e.target.value ? `${e.target.value} is shown by confirmed work` : '' })} />
                  : <Input aria-label={`Criterion ${i + 1}`} className="w-52 min-w-0 flex-1" placeholder={c.kind === 'number' ? 'Applications sent' : 'Portfolio is online'} value={c.text} onChange={(e) => crit(i, { text: e.target.value })} />}
                {c.kind === 'number' && (
                  <span className="flex items-center gap-1.5 text-xs text-muted">
                    from <Input aria-label={`Start of criterion ${i + 1}`} type="number" className="w-20" value={c.start ?? 0} onChange={(e) => crit(i, { start: number(e.target.value) })} />
                    to <Input aria-label={`Target of criterion ${i + 1}`} type="number" className="w-20" value={c.target ?? ''} onChange={(e) => crit(i, { target: number(e.target.value) })} />
                  </span>
                )}
                <button type="button" aria-label={`Remove criterion ${i + 1}`} onClick={() => set({ criteria: f.criteria.filter((_, k) => k !== i) })}><X className="size-4 text-muted" /></button>
              </li>
            ))}
          </ul>
        </div>

        <div role="group" aria-label="Next steps">
          <div className="mb-1 flex items-center justify-between text-sm font-medium">Next steps<Button size="sm" onClick={() => set({ tasks: [...f.tasks, { text: '' }] })}><Plus className="size-3.5" /> Add</Button></div>
          <ul className="space-y-2">
            {f.tasks.map((t, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Input aria-label={`Step ${i + 1}`} className="w-52 min-w-0 flex-1" value={t.text} onChange={(e) => task(i, { text: e.target.value })} />
                <Input aria-label={`Due date of step ${i + 1}`} type="date" className="w-40" value={t.dueAt ?? ''} onChange={(e) => task(i, { dueAt: e.target.value })} />
                <button type="button" aria-label={`Remove step ${i + 1}`} onClick={() => set({ tasks: f.tasks.filter((_, k) => k !== i) })}><X className="size-4 text-muted" /></button>
              </li>
            ))}
          </ul>
        </div>

        <details className="text-sm">
          <summary className="cursor-pointer text-muted">Skills, projects and start date</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Skills it is about" hint="comma separated"><Input value={skills} onChange={(e) => setSkills(e.target.value)} /></Field>
            <Field label="Started on"><Input type="date" value={f.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value })} /></Field>
            {!!projects.data?.length && (
              <Field label="Projects that belong to it" group>
                <div className="space-y-1">{projects.data.map((p) => <label key={p._id} className="flex items-center gap-2"><input type="checkbox" className="accent-brand" checked={f.projectIds?.includes(p._id) ?? false} onChange={(e) => set({ projectIds: e.target.checked ? [...(f.projectIds ?? []), p._id] : f.projectIds?.filter((x) => x !== p._id) })} />{p.title}</label>)}</div>
              </Field>
            )}
          </div>
        </details>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => onClose()}>Cancel</Button><Button variant="primary" disabled={f.title.trim().length < 3 || (custom && !f.targetDate)} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save goal</Button></div>
      </div>
    </Modal>
  );
}
