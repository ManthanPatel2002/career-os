'use client';

import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { EvidenceLinks, linkInput, type EvidenceLink } from '@/components/evidence-links';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Progress, Select, Stat, Tabs, Textarea, VerificationBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { LEARNING_STATUS_LABELS, LEARNING_TYPE_LABELS, dayInput, fmtDay, type LearningStatus, type LearningType } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
const INV = [['learning'], ['goals'], ['skill-gap'], ['skill-matrix'], ['skill-evidence'], ['items']];
const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
const num = (v: string) => (v === '' ? null : Number(v));

interface Form { _id?: string; type: LearningType; title: string; provider: string; url: string; status: LearningStatus; skills: string; goalId: string; projectId: string; total: number | null; done: number | null; unit: string; weeklyMinutes: number | null; targetDate: string; notes: string; evidenceRefs: EvidenceLink[]; revise: boolean }
const EMPTY: Form = { type: 'course', title: '', provider: '', url: '', status: 'planned', skills: '', goalId: '', projectId: '', total: null, done: null, unit: 'lessons', weeklyMinutes: null, targetDate: '', notes: '', evidenceRefs: [], revise: true };
const toForm = (l: any): Form => ({ _id: l._id, type: l.type, title: l.title, provider: l.provider ?? '', url: l.url ?? '', status: l.status, skills: (l.skills ?? []).join(', '), goalId: l.goalId ?? '', projectId: l.projectId ?? '', total: l.total ?? null, done: l.done ?? null, unit: l.unit ?? '', weeklyMinutes: l.weeklyMinutes ?? null, targetDate: dayInput(l.targetDate), notes: l.notes ?? '', evidenceRefs: l.evidenceRefs ?? [], revise: !!l.revise });

function Editor({ item, onClose }: { item: Form; onClose: () => void }) {
  const [f, setF] = useState(item);
  const set = (v: Partial<Form>) => setF((x) => ({ ...x, ...v }));
  const goals = useApi<any[]>(['goals'], '/growth/goals');
  const projects = useApi<any[]>(['items', 'project'], '/profile/items?type=project');
  const save = useAction(
    () => {
      const { _id, ...b } = f;
      return api(_id ? `/growth/learning/${_id}` : '/growth/learning', { method: _id ? 'PATCH' : 'POST', body: { ...b, provider: b.provider || null, url: b.url || null, unit: b.unit || null, notes: b.notes || null, goalId: b.goalId || null, projectId: b.projectId || null, targetDate: b.targetDate || null, skills: b.skills.split(',').map((s) => s.trim()).filter(Boolean), evidenceRefs: b.evidenceRefs.map(linkInput) } });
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
          <Field label="Minutes a week"><Input type="number" min={0} value={f.weeklyMinutes ?? ''} onChange={(e) => set({ weeklyMinutes: num(e.target.value) })} /></Field>
          <Field label="Finish by"><Input type="date" value={f.targetDate} onChange={(e) => set({ targetDate: e.target.value })} /></Field>
        </div>
        <Field label="Notes"><Textarea rows={4} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        <Field label="What shows that you learned it" hint="a certificate, a project, a page" group><EvidenceLinks refs={f.evidenceRefs} onAdd={(r) => set({ evidenceRefs: [...f.evidenceRefs, r] })} onRemove={(i) => set({ evidenceRefs: f.evidenceRefs.filter((_, k) => k !== i) })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand" checked={f.revise} onChange={(e) => set({ revise: e.target.checked })} />When finished, ask me to revise after 7, 21, 60 and 120 days</label>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={f.title.trim().length < 2} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

function LogTime({ l, onClose }: { l: any; onClose: () => void }) {
  const [f, setF] = useState({ minutes: l.weeklyMinutes ? Math.max(15, Math.round(l.weeklyMinutes / 3 / 15) * 15) : 30, done: l.done ?? null, note: '', at: dayInput(new Date()) });
  const save = useAction(() => api(`/growth/learning/${l._id}/sessions`, { body: { minutes: f.minutes, done: f.done, note: f.note || null, at: f.at } }), { success: 'Time logged', invalidate: INV, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Log time: ${l.title}`}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Minutes"><Input autoFocus type="number" min={1} max={1440} value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })} /></Field>
          <Field label="Day"><Input type="date" value={f.at} max={dayInput(new Date())} onChange={(e) => setF({ ...f, at: e.target.value })} /></Field>
          {l.total && <Field label={`${l.unit || 'Parts'} done`} hint={`of ${l.total}`}><Input type="number" min={0} max={l.total} value={f.done ?? ''} onChange={(e) => setF({ ...f, done: num(e.target.value) })} /></Field>}
        </div>
        <Field label="What did you learn?" hint="optional, searchable later"><Textarea rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <div className="flex justify-end"><Button variant="primary" disabled={!f.minutes} loading={save.isPending} onClick={() => save.mutate(undefined)}>Log</Button></div>
      </div>
    </Modal>
  );
}

const STATE_TEXT: Record<string, [string, 'green' | 'brand' | 'amber' | 'default']> = { demonstrated: ['shown in your work', 'green'], supported: ['certificate or document', 'brand'], self_reported: ['no proof yet', 'amber'], not_in_profile: ['not in your profile', 'default'] };

function Item({ l, onEdit }: { l: any; onEdit: () => void }) {
  const [log, setLog] = useState(false);
  const patch = useAction((status: string) => api(`/growth/learning/${l._id}`, { method: 'PATCH', body: { status } }), { invalidate: INV });
  const revise = useAction((remembered: boolean) => api<any>(`/growth/learning/${l._id}/revision`, { body: { remembered } }), { success: (r) => (r.revision?.dueAt ? `Next time: ${fmtDay(r.revision.dueAt)}` : 'That was the last one. Well remembered.'), invalidate: INV });
  const add = useAction((skill: string) => api(`/growth/learning/${l._id}/skills`, { body: { skill } }), { success: 'Added to your profile as self-reported', invalidate: INV });
  const remove = useAction(() => api(`/growth/learning/${l._id}`, { method: 'DELETE' }), { success: 'Deleted', invalidate: INV });
  const p = l.pace;
  const facts = [
    LEARNING_TYPE_LABELS[l.type as LearningType],
    l.provider,
    l.pace.minutes7d > 0 && `${hours(p.minutes7d)} in the last 7 days${l.weeklyMinutes ? ` of ${hours(l.weeklyMinutes)} planned` : ''}`,
    l.status !== 'done' && l.targetDate && `finish by ${fmtDay(l.targetDate)}`,
    l.completedAt && `finished ${fmtDay(l.completedAt)}`,
  ].filter(Boolean);
  return (
    <Card title={<span className="inline-flex items-center gap-2">{l.title}{l.url && <a href={l.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${l.title}`} className="text-brand-2"><ExternalLink className="size-3.5" /></a>}</span>} actions={<><Button size="sm" variant="ghost" aria-label={`Edit ${l.title}`} onClick={onEdit}><Pencil className="size-3.5" /></Button><Button size="sm" variant="ghost" aria-label={`Delete ${l.title}`} onClick={() => confirm(`Delete “${l.title}” with its notes and logged time?`) && remove.mutate(undefined)}><Trash2 className="size-3.5" /></Button></>}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={l.status === 'done' ? 'green' : l.status === 'in_progress' ? 'brand' : 'default'}>{LEARNING_STATUS_LABELS[l.status as LearningStatus]}</Badge>
          {p.overdue && <Badge tone="amber">Past its date</Badge>}
          <span>{facts.join(' · ')}</span>
        </div>
        {l.progress !== null && l.status !== 'done' && <div><Progress pct={l.progress} label={`Progress of ${l.title}`} /><p className="mt-1 text-xs text-muted">{l.done ?? 0} of {l.total} {l.unit}{p.perWeek && p.left > 0 && `. ${p.perWeek} a week to finish on time.`}</p></div>}
        {l.revisionDue && (
          <Notice>
            <div className="mb-2">Take a few minutes: can you still explain it without looking?</div>
            {l.notes && <details className="mb-2 text-xs"><summary className="cursor-pointer text-muted">Your notes</summary><p className="mt-1 whitespace-pre-wrap">{l.notes}</p></details>}
            <div className="flex gap-2"><Button size="sm" variant="primary" onClick={() => revise.mutate(true)}>Yes, I remember</Button><Button size="sm" onClick={() => revise.mutate(false)}>Not well, start again</Button></div>
          </Notice>
        )}
        {l.skillStates.length > 0 && (
          <ul className="space-y-1 text-xs">
            {l.skillStates.map((s: any) => (
              <li key={s.name} className="flex flex-wrap items-center gap-2">
                <span className="text-sm">{s.name}</span><Badge tone={STATE_TEXT[s.state][1]}>{STATE_TEXT[s.state][0]}</Badge>
                {l.status === 'done' && s.state === 'not_in_profile' && <button className={LINK} onClick={() => add.mutate(s.name)}>Add to profile</button>}
                {l.status === 'done' && s.state === 'self_reported' && <Link href="/evidence" className={LINK}>Record where you used it</Link>}
              </li>
            ))}
          </ul>
        )}
        {(l.goal || l.project || l.evidenceRefs.length > 0) && <div className="space-y-0.5 text-xs text-muted">{l.goal && <div>Goal: <Link href={`/goals?open=${l.goalId}`} className={LINK}>{l.goal}</Link></div>}{l.project && <div>Used in: {l.project}</div>}{l.evidenceRefs.map((r: any, i: number) => <div key={i}>Proof: {r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" className={LINK}>{r.label}</a> : r.label}{!r.found && ' (deleted)'}</div>)}</div>}
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          {l.status !== 'done' && l.status !== 'dropped' && <><Button size="sm" onClick={() => setLog(true)}>Log time</Button><Button size="sm" onClick={() => patch.mutate('done')}>Finished</Button></>}
          {l.status === 'planned' && <Button size="sm" variant="ghost" onClick={() => patch.mutate('in_progress')}>Start</Button>}
          {['planned', 'in_progress'].includes(l.status) && <Button size="sm" variant="ghost" onClick={() => patch.mutate('dropped')}>Drop</Button>}
          {['done', 'dropped'].includes(l.status) && <Button size="sm" variant="ghost" onClick={() => patch.mutate('in_progress')}>Take up again</Button>}
        </div>
      </div>
      {log && <LogTime l={l} onClose={() => setLog(false)} />}
    </Card>
  );
}

function Learning() {
  const q = useApi<{ items: any[]; minutes7d: number; plannedMinutes: number }>(['learning'], '/growth/learning');
  const [form, setForm] = useState<Form | null>(null);
  if (q.isLoading) return <Loading rows={5} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const { items, minutes7d, plannedMinutes } = q.data!;
  const count = (s: string) => items.filter((i) => i.status === s).length;
  const open = items.filter((i) => ['in_progress', 'planned'].includes(i.status) || i.revisionDue);
  const rest = items.filter((i) => !open.includes(i));
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button variant="primary" onClick={() => setForm(EMPTY)}><Plus className="size-4" /> Add</Button></div>
      {items.length > 0 && <div className="grid grid-cols-2 gap-3 md:grid-cols-4"><Stat label="In progress" value={count('in_progress')} /><Stat label="Logged in the last 7 days" value={hours(minutes7d)} hint={plannedMinutes ? `of ${hours(plannedMinutes)} planned` : undefined} /><Stat label="To revise" value={items.filter((i) => i.revisionDue).length} /><Stat label="Finished" value={count('done')} /></div>}
      {!items.length && <Empty title="Nothing here yet" body={<>Add a course, a book or a practice project you chose yourself. <Link href="/goals?tab=plan" className={LINK}>Your development plan</Link> shows which skills are worth it.</>} />}
      <div className="grid items-start gap-4 xl:grid-cols-2">{open.map((l) => <Item key={l._id} l={l} onEdit={() => setForm(toForm(l))} />)}</div>
      {rest.length > 0 && <details open={!open.length}><summary className="cursor-pointer text-sm text-muted">Finished and dropped ({rest.length})</summary><div className="mt-3 grid items-start gap-4 xl:grid-cols-2">{rest.map((l) => <Item key={l._id} l={l} onEdit={() => setForm(toForm(l))} />)}</div></details>}
      {items.length > 0 && <p className="text-xs text-muted">Finishing something does not prove a skill. It counts in matching and applications once your confirmed work or a certificate shows it.</p>}
      {form && <Editor item={form} onClose={() => setForm(null)} />}
    </div>
  );
}

const CERT: Record<string, [string, 'green' | 'amber' | 'red' | 'default']> = { valid: ['Valid', 'green'], expiring: ['Expires soon', 'amber'], expired: ['Expired', 'red'], no_expiry: ['No end date', 'default'] };

function CertificateForm({ c, onClose }: { c: any | null; onClose: () => void }) {
  const [f, setF] = useState({ title: c?.title ?? '', organization: c?.issuer ?? '', startDate: c?.issued ?? '', expiresAt: c?.expiresAt ?? '', credentialId: c?.credentialId ?? '', url: c?.url ?? '' });
  const save = useAction(() => api(c ? `/profile/items/${c.id}` : '/profile/items', { method: c ? 'PATCH' : 'POST', body: { ...(c ? {} : { type: 'certification' }), title: f.title, organization: f.organization || null, startDate: f.startDate || null, expiresAt: f.expiresAt || null, credentialId: f.credentialId || null, url: f.url || null } }), { success: 'Certificate saved', invalidate: [['certificates'], ['items'], ['timeline'], ['skill-evidence']], onSuccess: onClose });
  const text = (k: keyof typeof f, label: string, hint?: string, placeholder?: string) => <Field label={label} hint={hint}><Input value={f[k]} placeholder={placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <Modal open onClose={onClose} title={c ? 'Edit certificate' : 'Add certificate'}>
      <div className="space-y-3">
        {text('title', 'Name')}
        {text('organization', 'Issued by')}
        <div className="grid gap-3 sm:grid-cols-2">{text('startDate', 'Issued', 'YYYY-MM', '2025-03')}{text('expiresAt', 'Valid until', 'YYYY-MM or YYYY-MM-DD', '2028-03')}</div>
        {text('credentialId', 'Certificate number', 'optional')}
        {text('url', 'Link to check it', 'optional', 'https://…')}
        <div className="flex justify-end"><Button variant="primary" disabled={!f.title.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

function Certificates() {
  const q = useApi<any[]>(['certificates'], '/growth/certificates');
  const [form, setForm] = useState<any | null | undefined>(undefined);
  if (q.isLoading) return <Loading rows={4} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button variant="primary" onClick={() => setForm(null)}><Plus className="size-4" /> Add certificate</Button></div>
      {q.data!.length ? (
        <Card>
          <ul className="divide-y divide-line">
            {q.data!.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-64">
                  <div className="font-medium">{c.title}</div>
                  <div className="text-xs text-muted">{[c.issuer, c.issued && `issued ${c.issued}`, c.expiresAt && `valid until ${c.expiresAt}`, c.credentialId && `no. ${c.credentialId}`].filter(Boolean).join(' · ')}{c.url && <> · <a href={c.url} target="_blank" rel="noopener noreferrer" className={LINK}>check it</a></>}</div>
                </div>
                <VerificationBadge state={c.verification} />
                <Badge tone={CERT[c.state][1]}>{c.state === 'expiring' ? `${c.daysLeft} ${c.daysLeft === 1 ? 'day' : 'days'} left` : CERT[c.state][0]}</Badge>
                <Button size="sm" variant="ghost" aria-label={`Edit ${c.title}`} onClick={() => setForm(c)}><Pencil className="size-3.5" /></Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : <Empty title="No certificates yet" body="Certificates from your CV or profile appear here with their end dates." />}
      <p className="text-xs text-muted">You are reminded 60, 30 and 7 days before one runs out. The daily check is on the <Link href="/automation" className={LINK}>Automation</Link> page.</p>
      {form !== undefined && <CertificateForm c={form} onClose={() => setForm(undefined)} />}
    </div>
  );
}

function Inner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<'learning' | 'certificates'>(params.get('tab') === 'certificates' ? 'certificates' : 'learning');
  return (
    <>
      <PageHeader title="Learning" subtitle="Courses, books and practice you chose, with time, notes and proof." actions={<Tabs value={tab} onChange={setTab} items={[{ value: 'learning', label: 'Learning' }, { value: 'certificates', label: 'Certificates' }]} />} />
      {tab === 'learning' ? <Learning /> : <Certificates />}
    </>
  );
}

export default function LearningPage() {
  return <Suspense><Inner /></Suspense>;
}
