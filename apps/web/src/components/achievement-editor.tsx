'use client';

import { Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Field, Input, Modal, Notice, Select, Textarea } from './ui';

interface Ref { kind: string; id?: string | null; url?: string | null; label?: string | null; found?: boolean }
interface Metric { claim: string; evidenceIndex?: number | null; basis?: string | null }
export interface AchievementForm {
  _id?: string;
  title: string;
  situation?: string | null;
  task?: string | null;
  action?: string | null;
  result?: string | null;
  date?: string | null;
  skills?: string[];
  evidenceRefs: Ref[];
  metrics?: Metric[];
  visibility: 'private' | 'shareable';
}

/** Remove a link and keep every number pointing at the right one. */
export function dropRef(refs: Ref[], metrics: Metric[], i: number): { refs: Ref[]; metrics: Metric[] } {
  return {
    refs: refs.filter((_, k) => k !== i),
    metrics: metrics.map((m) => (m.evidenceIndex == null || m.evidenceIndex < i ? m : { ...m, evidenceIndex: m.evidenceIndex === i ? null : m.evidenceIndex - 1 })),
  };
}

export function AchievementEditor({ item, questions, notice, onClose }: { item: AchievementForm; questions?: string[]; notice?: string | null; onClose: (saved: boolean) => void }) {
  const [f, setF] = useState<AchievementForm>(() => ({ ...item, metrics: item.metrics ?? [], evidenceRefs: item.evidenceRefs ?? [] }));
  const [skills, setSkills] = useState((item.skills ?? []).join(', '));
  const [pick, setPick] = useState('');
  const [link, setLink] = useState('');
  const options = useApi<Array<{ kind: string; id: string; label: string }>>(['evidence-options'], '/evidence/options');
  const metrics = f.metrics ?? [];
  const set = (k: keyof AchievementForm, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const setMetric = (i: number, v: Partial<Metric>) => set('metrics', metrics.map((m, k) => (k === i ? { ...m, ...v } : m)));
  const free = useMemo(() => (options.data ?? []).filter((o) => !f.evidenceRefs.some((r) => r.kind === o.kind && r.id === o.id)), [options.data, f.evidenceRefs]);
  const save = useAction(
    () =>
      api(f._id ? `/evidence/achievements/${f._id}` : '/evidence/achievements', {
        method: f._id ? 'PATCH' : 'POST',
        body: {
          title: f.title, situation: f.situation || null, task: f.task || null, action: f.action || null, result: f.result || null, date: f.date || null,
          skills: skills.split(',').map((s) => s.trim()).filter(Boolean),
          evidenceRefs: f.evidenceRefs.map(({ kind, id, url, label }) => ({ kind, id: id ?? null, url: url ?? null, label: label ?? null })),
          metrics: metrics.filter((m) => m.claim.trim()).map((m) => ({ claim: m.claim, evidenceIndex: m.evidenceIndex ?? null, basis: m.basis || null })),
          visibility: f.visibility,
        },
      }),
    { success: 'Achievement saved', invalidate: [['achievements'], ['skill-evidence'], ['timeline'], ['career-docs']], onSuccess: () => onClose(true) },
  );
  return (
    <Modal open onClose={() => onClose(false)} title={f._id ? 'Edit achievement' : 'New achievement'} wide>
      <div className="space-y-3">
        {notice && <Notice tone="amber">{notice}</Notice>}
        {!!questions?.length && <Notice><div className="mb-1 font-medium">Still to answer</div><ul className="list-disc space-y-0.5 pl-5">{questions.map((q) => <li key={q}>{q}</li>)}</ul></Notice>}
        <Field label="Title"><Input value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Situation"><Textarea rows={3} value={f.situation ?? ''} onChange={(e) => set('situation', e.target.value)} /></Field>
          <Field label="Task"><Textarea rows={3} value={f.task ?? ''} onChange={(e) => set('task', e.target.value)} /></Field>
          <Field label="Action"><Textarea rows={3} value={f.action ?? ''} onChange={(e) => set('action', e.target.value)} /></Field>
          <Field label="Result"><Textarea rows={3} value={f.result ?? ''} onChange={(e) => set('result', e.target.value)} /></Field>
          <Field label="Date (YYYY-MM)"><Input value={f.date ?? ''} placeholder="2025-06" onChange={(e) => set('date', e.target.value)} /></Field>
          <Field label="Skills shown" hint="comma separated"><Input value={skills} onChange={(e) => setSkills(e.target.value)} /></Field>
        </div>

        <div>
          <div className="mb-1 text-sm font-medium">Evidence</div>
          {f.evidenceRefs.map((r, i) => (
            <div key={`${r.kind}${r.id ?? r.url}`} className="mb-1 flex items-center justify-between gap-2 rounded-lg border border-line px-2 py-1 text-sm">
              <span className="min-w-0 truncate">{i + 1}. {r.label ?? r.url ?? r.kind}{r.found === false ? ' (deleted)' : ''}</span>
              <button type="button" aria-label={`Remove evidence ${i + 1}`} onClick={() => setF((x) => { const d = dropRef(x.evidenceRefs, x.metrics ?? [], i); return { ...x, evidenceRefs: d.refs, metrics: d.metrics }; })}><X className="size-3.5 text-muted" /></button>
            </div>
          ))}
          <div className="grid gap-2 sm:grid-cols-2">
            <Select aria-label="Link a record" value={pick} onChange={(e) => { const o = free.find((x) => `${x.kind}:${x.id}` === e.target.value); if (o) set('evidenceRefs', [...f.evidenceRefs, { ...o, found: true }]); setPick(''); }}>
              <option value="">Link a document, repository or profile item…</option>
              {free.map((o) => <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>{o.label} ({o.kind})</option>)}
            </Select>
            <div className="flex gap-2">
              <Input aria-label="Link a page" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
              <Button disabled={!/^https:\/\/\S+\.\S+/i.test(link)} onClick={() => { set('evidenceRefs', [...f.evidenceRefs, { kind: 'link', url: link.trim(), label: link.trim(), found: true }]); setLink(''); }}>Add</Button>
            </div>
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between text-sm font-medium">Numbers<Button size="sm" onClick={() => set('metrics', [...metrics, { claim: '' }])}><Plus className="size-3.5" /> Add number</Button></div>
          <p className="mb-2 text-xs text-muted">Every number you mention needs a proof, or a line saying how you know it.</p>
          {metrics.map((m, i) => (
            <div key={i} className="mb-2 grid items-center gap-2 sm:grid-cols-[1fr_1.4fr_1.6fr_auto]">
              <Input aria-label={`Number ${i + 1}`} placeholder="30% fewer falls" value={m.claim} onChange={(e) => setMetric(i, { claim: e.target.value })} />
              <Select aria-label={`Proof for number ${i + 1}`} value={m.evidenceIndex ?? ''} onChange={(e) => setMetric(i, { evidenceIndex: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">No linked proof</option>
                {f.evidenceRefs.map((r, k) => <option key={k} value={k}>{k + 1}. {r.label ?? r.url ?? r.kind}</option>)}
              </Select>
              <Input aria-label={`How you know number ${i + 1}`} placeholder="How you know it" value={m.basis ?? ''} onChange={(e) => setMetric(i, { basis: e.target.value })} />
              <button type="button" aria-label={`Remove number ${i + 1}`} onClick={() => set('metrics', metrics.filter((_, k) => k !== i))}><X className="size-4 text-muted" /></button>
            </div>
          ))}
        </div>

        <Field label="Who may see it">
          <Select value={f.visibility} onChange={(e) => set('visibility', e.target.value)}>
            <option value="private">Private: only me</option>
            <option value="shareable">Can be used in my applications once ready</option>
          </Select>
        </Field>
        <p className="text-xs text-muted">Keep employer-confidential details private. Shareable records can be sent to an AI provider you have allowed to see personal data.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onClose(false)}>Cancel</Button>
          <Button variant="primary" disabled={f.title.trim().length < 3} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save achievement</Button>
        </div>
      </div>
    </Modal>
  );
}
