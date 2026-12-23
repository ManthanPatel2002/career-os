'use client';

import { CheckCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { EXTRA_KINDS, EMPLOYMENT_TYPES, MILESTONE_LABELS, PROFICIENCY_LABELS, employmentLabel } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { EvidenceLinks, linkInput, type EvidenceLink } from './evidence-links';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Select, Textarea, VerificationBadge } from './ui';

export const TYPE_LABEL: Record<string, string> = { experience: 'Experience', skill: 'Skills', project: 'Projects', education: 'Education', certification: 'Certifications', milestone: 'Milestones', achievement: 'Achievements', extra: 'Languages, awards & more' };
export const PROFILE_KEYS = [['items'], ['profile'], ['completeness'], ['portfolio-items'], ['skills'], ['timeline'], ['skill-matrix'], ['skill-found'], ['claims'], ['evidence-options']];
const csv = (a?: string[]) => (a ?? []).join(', ');
const fromCsv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** Earlier skills used words for the level. */
const LEVEL_TO_PROFICIENCY: Record<string, number> = { beginner: 1, intermediate: 3, advanced: 4, expert: 5 };
const BLANK = { title: '', organization: '', location: '', startDate: '', endDate: '', current: false, description: '', bullets: '', skills: '', url: '', level: '', category: '', proficiency: '', expiresAt: '', credentialId: '', employmentType: '', details: {} };
const DETAILS: Record<string, string[]> = { experience: ['teamSize'], project: ['projectType', 'role', 'state', 'problem', 'architecture', 'features', 'repoUrl', 'demoUrl'], education: ['field'] };
/** The word for the second line of each kind of further entry. */
const EXTRA_ORG: Record<string, string> = { award: 'Given by', publication: 'Published in', research: 'Funded by, or with', open_source: 'Project or organisation', volunteering: 'Organisation', leadership: 'Organisation', membership: 'Role', language: 'Certificate, if any', interest: 'More', conference: 'Conference and place', patent: 'Number and office', teaching: 'Where' };

export function ItemModal({ type, item, onClose, kind, submit, title }: { type: string; item: any | null; onClose: () => void; /** Which further entry it is. */ kind?: string; /** Saves it another way, for example into a resume as well. */ submit?: (body: any) => Promise<any>; title?: string }) {
  const [f, setF] = useState<any>(BLANK);
  const [refs, setRefs] = useState<EvidenceLink[]>([]);
  const milestone = type === 'milestone';
  const proof = ['experience', 'project', 'education', 'certification', 'milestone'].includes(type);
  useEffect(() => {
    setRefs(item?.evidenceRefs ?? []);
    setF(item ? { ...BLANK, ...item, bullets: (item.bullets ?? []).join('\n'), skills: csv(item.skills), startDate: item.startDate ?? '', endDate: item.endDate ?? '', details: { ...(item.details ?? {}), features: (item.details?.features ?? []).join('\n') }, proficiency: item.proficiency ?? LEVEL_TO_PROFICIENCY[item.level] ?? '' } : { ...BLANK, category: milestone ? 'promotion' : (kind ?? '') });
  }, [item, milestone, kind]);
  const d = f.details ?? {};
  const setD = (k: string, v: any) => setF({ ...f, details: { ...d, [k]: v } });
  const details = () => ({ ...(item?.details ?? {}), ...Object.fromEntries((DETAILS[type] ?? []).map((k) => [k, k === 'features' ? String(d[k] ?? '').split('\n').map((x) => x.trim()).filter(Boolean) : k === 'teamSize' ? (d[k] ? Number(d[k]) : null) : d[k] || null])) });
  const body = () => ({
    type, title: f.title, organization: f.organization || null, location: f.location || null, startDate: f.startDate || null, endDate: f.current ? null : f.endDate || null, current: !!f.current,
    description: f.description || null, bullets: f.bullets.split('\n').map((b: string) => b.trim()).filter(Boolean), skills: fromCsv(f.skills), url: f.url || null, level: f.level || null, category: f.category || null,
    ...(type === 'skill' ? { proficiency: f.proficiency ? Number(f.proficiency) : null } : {}), ...(type === 'certification' ? { expiresAt: f.expiresAt || null, credentialId: f.credentialId || null } : {}),
    ...(DETAILS[type] ? { details: details() } : {}), ...(type === 'experience' ? { employmentType: f.employmentType || null } : {}), ...(proof ? { evidenceRefs: refs.map(linkInput) } : {}),
  });
  const save = useAction(() => (submit ? submit({ ...body(), ...(item?._id ? {} : { verification: 'user' }) }) : item?._id ? api(`/profile/items/${item._id}`, { method: 'PATCH', body: body() }) : api('/profile/items', { body: { ...body(), verification: 'user' } })), { success: 'Saved', invalidate: PROFILE_KEYS, onSuccess: onClose });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const dated = ['experience', 'project', 'education', 'certification', 'extra'].includes(type);
  const extra = type === 'extra' ? f.category || 'award' : null;
  return (
    <Modal open onClose={onClose} title={title ?? `${item?._id ? 'Edit' : 'Add'} ${type === 'extra' ? 'entry' : TYPE_LABEL[type].replace(/s$/, '').toLowerCase()}`} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        {milestone && <Field label="Kind"><Select value={f.category || 'other'} onChange={(e) => set('category', e.target.value)}>{Object.entries(MILESTONE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
        {extra && <Field label="Kind"><Select value={extra} disabled={!!kind} onChange={(e) => set('category', e.target.value)}>{Object.entries(EXTRA_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
        <Field label={type === 'skill' ? 'Skill' : type === 'education' ? 'Degree' : extra === 'language' ? 'Language' : milestone ? 'What happened' : 'Title'}><Input placeholder={milestone ? 'Promoted to team lead' : undefined} value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
        {type !== 'skill' && <Field label={type === 'education' ? 'Institution' : type === 'certification' ? 'Issuer' : extra ? EXTRA_ORG[extra] : 'Organization'}><Input value={f.organization ?? ''} onChange={(e) => set('organization', e.target.value)} /></Field>}
        {type === 'skill' && <Field label="Category"><Input value={f.category ?? ''} onChange={(e) => set('category', e.target.value)} /></Field>}
        {type === 'skill' && <Field label="Your rating"><Select value={f.proficiency ?? ''} onChange={(e) => set('proficiency', e.target.value)}><option value="">—</option>{Object.entries(PROFICIENCY_LABELS).map(([k, l]) => <option key={k} value={k}>{k} · {l}</option>)}</Select></Field>}
        {(extra === 'language' || type === 'education') && <Field label={extra ? 'Level' : 'Grade'} hint={extra ? 'native, fluent, B2' : undefined}><Input value={f.level ?? ''} onChange={(e) => set('level', e.target.value)} /></Field>}
        {type === 'education' && <Field label="Field of study"><Input value={d.field ?? ''} onChange={(e) => setD('field', e.target.value)} /></Field>}
        {type === 'experience' && <Field label="Team size"><Input type="number" min={1} value={d.teamSize ?? ''} onChange={(e) => setD('teamSize', e.target.value)} /></Field>}
        {type === 'project' && <Field label="Kind of project" hint="client work, study, own product"><Input value={d.projectType ?? ''} onChange={(e) => setD('projectType', e.target.value)} /></Field>}
        {type === 'project' && <Field label="Your role"><Input value={d.role ?? ''} onChange={(e) => setD('role', e.target.value)} /></Field>}
        {type === 'project' && <Field label="State"><Select value={d.state ?? ''} onChange={(e) => setD('state', e.target.value)}><option value="">Not set</option><option value="planned">Planned</option><option value="in_progress">In progress</option><option value="finished">Finished</option><option value="paused">Paused</option></Select></Field>}
        {type === 'project' && <Field label="Code" hint="GitHub or another address"><Input value={d.repoUrl ?? ''} placeholder="https://…" onChange={(e) => setD('repoUrl', e.target.value)} /></Field>}
        {type === 'project' && <Field label="Demo"><Input value={d.demoUrl ?? ''} placeholder="https://…" onChange={(e) => setD('demoUrl', e.target.value)} /></Field>}
        {type === 'certification' && <Field label="Credential ID"><Input value={f.credentialId ?? ''} onChange={(e) => set('credentialId', e.target.value)} /></Field>}
        {type === 'certification' && <Field label="Expires (YYYY-MM)" hint="leave empty if it does not expire"><Input value={f.expiresAt ?? ''} onChange={(e) => set('expiresAt', e.target.value)} /></Field>}
        {type === 'experience' && <Field label="Employment type"><Select value={f.employmentType ?? ''} onChange={(e) => set('employmentType', e.target.value)}><option value="">Not set</option>{EMPLOYMENT_TYPES.filter((t) => t !== 'unknown').map((t) => <option key={t} value={t}>{employmentLabel(t)}</option>)}</Select></Field>}
        {milestone && <Field label="When (YYYY-MM)"><Input value={f.startDate} onChange={(e) => set('startDate', e.target.value)} placeholder="2024-04" /></Field>}
        {dated && <Field label="Start (YYYY-MM)"><Input value={f.startDate} onChange={(e) => set('startDate', e.target.value)} placeholder="2023-01" /></Field>}
        {dated && (
          <Field label="End (YYYY-MM)" group>
            <div className="flex items-center gap-2">
              <Input aria-label="End (YYYY-MM)" value={f.endDate} disabled={f.current} onChange={(e) => set('endDate', e.target.value)} />
              <label className="flex items-center gap-1 text-xs text-muted"><input type="checkbox" checked={!!f.current} onChange={(e) => set('current', e.target.checked)} /> current</label>
            </div>
          </Field>
        )}
        {['experience', 'education'].includes(type) && <Field label="Location"><Input value={f.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>}
        {['project', 'certification', 'achievement', 'extra'].includes(type) && <Field label="URL"><Input value={f.url ?? ''} onChange={(e) => set('url', e.target.value)} /></Field>}
      </div>
      {type !== 'skill' && (
        <div className="mt-3 space-y-3">
          <Field label="Description"><Textarea rows={3} value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
          {type === 'project' && <Field label="Problem it solves"><Textarea rows={2} className="min-h-16" value={d.problem ?? ''} onChange={(e) => setD('problem', e.target.value)} /></Field>}
          {type === 'project' && <Field label="Architecture"><Textarea rows={2} className="min-h-16" value={d.architecture ?? ''} onChange={(e) => setD('architecture', e.target.value)} /></Field>}
          {type === 'project' && <Field label="Features" hint="one per line"><Textarea rows={3} className="min-h-16" value={d.features ?? ''} onChange={(e) => setD('features', e.target.value)} /></Field>}
          {['experience', 'project'].includes(type) && <Field label="Bullets" hint="one per line; only real, verifiable facts"><Textarea rows={5} value={f.bullets} onChange={(e) => set('bullets', e.target.value)} /></Field>}
          {['experience', 'project'].includes(type) && <Field label="Skills used" hint="comma separated"><Input value={f.skills} onChange={(e) => set('skills', e.target.value)} /></Field>}
        </div>
      )}
      {proof && (
        <div className="mt-3" role="group" aria-label="What shows this">
          <span className="mb-1 block text-xs font-semibold text-muted">What shows this <span className="font-normal">— a certificate, letter, email or page. Without one the entry counts as your own word.</span></span>
          <EvidenceLinks refs={refs} exclude={item?._id} onAdd={(r) => setRefs((x) => [...x, r])} onRemove={(i) => setRefs((x) => x.filter((_, k) => k !== i))} />
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!f.title} onClick={() => save.mutate(undefined)} loading={save.isPending}>Save</Button>
      </div>
    </Modal>
  );
}

export function Items({ type }: { type: string }) {
  const items = useApi<any[]>(['items', type], `/profile/items?type=${type}`);
  const [edit, setEdit] = useState<any | null | undefined>(undefined);
  const verify = useAction((ids: string[]) => api('/profile/items/verify', { body: { ids, state: 'verified' } }), { success: 'Confirmed', invalidate: PROFILE_KEYS });
  const remove = useAction((id: string) => api(`/profile/items/${id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: PROFILE_KEYS });
  const unverified = (items.data ?? []).filter((i) => i.verification === 'extracted');
  return (
    <Card
      title={TYPE_LABEL[type]}
      actions={
        <>
          {unverified.length > 0 && <Button size="sm" onClick={() => confirm(`Are all ${unverified.length} entries true? Confirm them only after reading each one.`) && verify.mutate(unverified.map((i) => i._id))}><CheckCheck className="size-3.5" /> Confirm all ({unverified.length})</Button>}
          <Button size="sm" variant="primary" onClick={() => setEdit(null)}><Plus className="size-3.5" /> Add</Button>
        </>
      }
    >
      {items.isLoading ? <Loading /> : !items.data?.length ? (
        <Empty title={`No ${TYPE_LABEL[type].toLowerCase()} yet`} body="Add one by hand, or import your resume." />
      ) : type === 'skill' ? (
        <div className="flex flex-wrap gap-2">
          {items.data.map((s) => (
            <div key={s._id} className="flex items-center gap-1.5 rounded-lg border border-line bg-panel-2 px-2 py-1 text-sm">
              <span>{s.title}</span>
              <VerificationBadge state={s.verification} />
              {s.verification === 'extracted' && <button type="button" aria-label={`Confirm ${s.title}`} title="This is true" className="text-xs font-bold text-ok" onClick={() => verify.mutate([s._id])}>✓</button>}
              <button type="button" title="Edit" aria-label={`Edit ${s.title}`} className="text-muted hover:text-brand-2" onClick={() => setEdit(s)}><Pencil className="size-3" /></button>
              <button type="button" title="Remove" aria-label={`Remove ${s.title}`} className="text-muted hover:text-accent" onClick={() => confirm(`Remove ${s.title} from your profile?`) && remove.mutate(s._id)}><Trash2 className="size-3" /></button>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {items.data.map((i) => (
            <div key={i._id} className="rounded-lg border border-line bg-panel-2 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{i.title}</div>
                  <div className="text-xs text-muted">{[i.organization, i.location, i.level, i.type === 'extra' && EXTRA_KINDS[i.category as keyof typeof EXTRA_KINDS], i.startDate && `${i.startDate} – ${i.current ? 'Present' : i.endDate ?? '?'}`].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="flex items-center gap-1">
                  <VerificationBadge state={i.verification} />
                  {i.source && <Badge>{i.source}</Badge>}
                  {i.verification === 'extracted' && <Button size="sm" onClick={() => verify.mutate([i._id])}>This is true</Button>}
                  <Button size="sm" variant="ghost" aria-label="Edit" onClick={() => setEdit(i)}><Pencil className="size-3.5" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => confirm('Remove this item?') && remove.mutate(i._id)}><Trash2 className="size-3.5" /></Button>
                </div>
              </div>
              {i.description && <p className="mt-2 text-sm text-text/85">{i.description}</p>}
              {i.bullets?.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-text/85">{i.bullets.map((b: string, k: number) => <li key={k}>{b}</li>)}</ul>}
              {i.skills?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{i.skills.map((s: string) => <Badge key={s}>{s}</Badge>)}</div>}
              {i.evidence?.length > 0 && <div className="mt-2 text-[11px] text-muted">Evidence: {i.evidence.join('; ')}</div>}
            </div>
          ))}
        </div>
      )}
      {edit !== undefined && <ItemModal type={type} item={edit} onClose={() => setEdit(undefined)} />}
    </Card>
  );
}
