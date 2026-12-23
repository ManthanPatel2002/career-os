'use client';

import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { EXTRA_KEYS, EXTRA_KINDS, PROFICIENCY_LABELS, RESUME_LANGUAGES, RESUME_TYPES, fmtMonth, monthsAgo, plural, type CheckItem, type ExtraKind, type ItemFacts, type ResumeContent, type ResumeType } from '@/lib/constants';
import { useApi } from '@/lib/hooks';
import type { ResumeDraft } from '@/lib/resume-draft';
import { ItemModal, PROFILE_KEYS } from '@/components/profile-items';
import { useAction } from '@/lib/hooks';
import { Badge, Button, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, Select, Textarea, cn } from '@/components/ui';
import { PhotoBox, TemplateGallery, useTemplates } from './look';

const LINK = 'text-[13px] font-semibold text-brand-2 hover:underline';
type ListKey = 'experienceIds' | 'projectIds' | 'educationIds' | 'certificationIds' | 'extraIds';

/** A field that is saved when you leave it, because it goes into the profile. */
function LeaveField({ label, hint, value, onSave, type = 'text', max = 200 }: { label: string; hint?: string; value?: string | null; onSave: (v: string) => Promise<string | null>; type?: string; max?: number }) {
  const [v, setV] = useState(value ?? '');
  const [wrong, setWrong] = useState('');
  const had = useRef(value ?? '');
  useEffect(() => { if ((value ?? '') !== had.current) { had.current = value ?? ''; setV(value ?? ''); } }, [value]);
  const leave = async () => { if (v.trim() === had.current) return; const e = await onSave(v.trim()); setWrong(e ?? ''); if (!e) had.current = v.trim(); };
  return <div><Field label={label} hint={hint}><Input type={type} maxLength={max} value={v} aria-invalid={!!wrong || undefined} onChange={(e) => { setV(e.target.value); setWrong(''); }} onBlur={() => void leave()} /></Field>{wrong && <p role="alert" className="mt-1 text-xs text-accent">{wrong}</p>}</div>;
}

export function StepSetup({ d }: { d: ResumeDraft }) {
  const c = d.content!;
  const t = useTemplates();
  const [gallery, setGallery] = useState(false);
  const job = useApi<any>(['job', c.jobId], c.jobId ? `/jobs/${c.jobId}` : null);
  const cur = t.data?.templates.find((x) => x.key === c.template) ?? t.data?.templates[1];
  const text = (k: 'targetTitle' | 'company' | 'industry' | 'country', max: number) => ({ value: c[k] ?? '', maxLength: max, onChange: (e: React.ChangeEvent<HTMLInputElement>) => d.change({ [k]: e.target.value } as Partial<ResumeContent>, k) });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Field label="Name of this resume" hint="only you see it"><Input value={c.name} maxLength={160} aria-invalid={!c.name.trim() || undefined} onChange={(e) => d.change({ name: e.target.value }, 'name')} /></Field>{!c.name.trim() && <p role="alert" className="mt-1 text-xs text-accent">Give it a name.</p>}</div>
        <Field label="Kind of resume"><Select value={c.type ?? 'general'} onChange={(e) => d.change({ type: e.target.value as ResumeType })}>{Object.entries(RESUME_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Job title you aim for"><Input {...text('targetTitle', 160)} /></Field>
        <Field label="Company" hint="if it is for one"><Input {...text('company', 160)} /></Field>
        <Field label="Industry"><Input {...text('industry', 120)} /></Field>
        <Field label="Country you apply in" hint="sets the paper size"><Input {...text('country', 80)} /></Field>
        <Field label="Language of the headings"><Select value={c.language ?? 'en-GB'} onChange={(e) => d.change({ language: e.target.value })}>{Object.entries(RESUME_LANGUAGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Paper"><Select value={c.design?.pageSize ?? ''} onChange={(e) => d.change({ design: { ...(c.design ?? {}), pageSize: (e.target.value || null) as 'A4' | null } })}><option value="">By country</option><option value="A4">A4</option><option value="LETTER">Letter (USA, Canada)</option></Select></Field>
      </div>
      {(c.language === 'hi' || c.language === 'gu') && <Notice tone="amber">There are no headings in this language yet, so they stay in English. Your own text may be in any language. Some programs read Hindi and Gujarati vowel signs in the wrong order.</Notice>}
      {c.jobId && <p className="text-sm text-soft">Made for the job {job.data ? <Link className="font-semibold text-brand-2 hover:underline" href={`/job/${c.jobId}`}>{job.data.job?.title ?? job.data.title}</Link> : '…'}.</p>}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3.5">
        <div className="min-w-0 flex-1"><div className="text-xs font-semibold text-muted">Template</div><div className="font-semibold">{cur?.name ?? '…'}</div><div className="text-[13px] text-soft">{cur?.about}</div></div>
        <Button onClick={() => setGallery(true)}>See all templates</Button>
      </div>
      {gallery && <Modal open wide title="Choose a template" onClose={() => setGallery(false)}><TemplateGallery resumeId={d.id} stamp={d.stamp} value={cur?.key} onPick={(x) => { d.change({ template: x.key }); setGallery(false); }} /></Modal>}
    </div>
  );
}

const CONTACT: Array<[string, string, string]> = [['email', 'Email', 'email'], ['phone', 'Phone', 'tel'], ['linkedin', 'LinkedIn', 'url'], ['github', 'GitHub', 'url'], ['portfolio', 'Portfolio', 'url'], ['website', 'Website', 'url']];
export function StepPerson({ d }: { d: ResumeDraft }) {
  const c = d.content!;
  const p = d.facts?.person ?? {};
  const t = useTemplates().data?.templates.find((x) => x.key === c.template);
  const [other, setOther] = useState<Array<{ label: string; url: string }>>(p.otherLinks ?? []);
  const [bad, setBad] = useState('');
  const known = JSON.stringify(p.otherLinks ?? []);
  useEffect(() => setOther(JSON.parse(known)), [known]);
  // The profile checks the value first, so that a wrong address is named at its field and nothing else is lost.
  const save = async (body: object): Promise<string | null> => {
    let message: string | null = null;
    await d.run(() => api(`/resumes/${d.id}/person`, { method: 'PATCH', body }).catch((e) => { message = (e as Error).message.replace(/^Validation failed: [\w.]+: /, ''); return null; }), (r) => r as any);
    return message;
  };
  const hidden = new Set(c.hideContact ?? []);
  const eye = (k: string, label: string) => <button type="button" aria-pressed={!hidden.has(k)} aria-label={hidden.has(k) ? `${label} is hidden. Show it on this resume` : `${label} is shown. Hide it on this resume`} title={hidden.has(k) ? 'Hidden on this resume' : 'Shown on this resume'} className="mt-6 grid size-10 shrink-0 place-items-center rounded-btn border border-line-strong text-soft hover:bg-panel-2" onClick={() => d.change({ hideContact: hidden.has(k) ? [...hidden].filter((x) => x !== k) as any : [...hidden, k] })}>{hidden.has(k) ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>;
  const saveOther = async (next: typeof other) => { setOther(next); const ready = next.filter((l) => l.label.trim() && l.url.trim()); if (JSON.stringify(ready) !== known) setBad((await save({ otherLinks: ready })) ?? ''); };
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-soft">These details are saved in your career profile when you leave a field. Only the headline belongs to this resume alone. Age, marital status, religion or an ID number are not needed.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <LeaveField label="Full name" value={p.fullName} max={120} onSave={(v) => save({ fullName: v || null })} />
        <Field label="Headline" hint="only on this resume"><Input value={c.headline ?? ''} maxLength={200} onChange={(e) => d.change({ headline: e.target.value }, 'headline')} /></Field>
        <LeaveField label="City" value={p.city} max={120} onSave={(v) => save({ city: v || null })} />
        <LeaveField label="State or region" value={p.state} max={120} onSave={(v) => save({ state: v || null })} />
        <LeaveField label="Country" value={p.country} max={120} onSave={(v) => save({ country: v || null })} />
        <div className="flex gap-2"><div className="min-w-0 flex-1"><LeaveField label="Place as it is printed" hint="leave empty to use the three above" value={p.location} onSave={(v) => save({ location: v || null })} /></div>{eye('location', 'Place')}</div>
        {CONTACT.map(([k, label, type]) => {
          const link = type === 'url';
          return <div key={k} className="flex gap-2"><div className="min-w-0 flex-1"><LeaveField label={label} type={type === 'email' ? 'email' : 'text'} max={link ? 500 : 200} value={link ? (p.links as any)?.[k] : (p as any)[k]} onSave={(v) => save(link ? { links: { [k]: v || null } } : { [k]: v || null })} /></div>{eye(k, label)}</div>;
        })}
      </div>
      <div role="group" aria-label="Other public profiles" className="space-y-2">
        <div className="text-xs font-semibold text-muted">Other public profiles</div>
        {other.map((l, i) => (
          <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
            <Input aria-label={`Name of profile ${i + 1}`} placeholder="Behance, ORCID, Xing" className="w-full sm:w-44" maxLength={60} value={l.label} onChange={(e) => setOther(other.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} onBlur={() => void saveOther(other)} />
            <Input aria-label={`Address of profile ${i + 1}`} placeholder="https://…" maxLength={500} value={l.url} onChange={(e) => setOther(other.map((x, k) => (k === i ? { ...x, url: e.target.value } : x)))} onBlur={() => void saveOther(other)} />
            <Button size="sm" variant="ghost" className="h-10!" aria-label={`Remove profile ${i + 1}`} onClick={() => void saveOther(other.filter((_, k) => k !== i))}><X className="size-4" /></Button>
          </div>
        ))}
        {bad && <p role="alert" className="text-xs text-accent">{bad}</p>}
        {other.length < 10 && <Button size="sm" onClick={() => setOther([...other, { label: '', url: '' }])}><Plus className="size-3.5" /> Add a profile</Button>}
      </div>
      {t?.photo ? <PhotoBox onDone={() => void d.run(() => api(`/resumes/${d.id}/profile-changes`, { body: { ids: ['person'] } }))} /> : <p className="text-[13px] text-muted">The template {t?.name ?? 'you chose'} has no place for a photo. Templates “for people” do.</p>}
    </div>
  );
}

export function StepSummary({ d, help }: { d: ResumeDraft; help?: ReactNode }) {
  const c = d.content!;
  const profile = useApi<any>(['profile'], '/profile');
  const words = (c.summary ?? '').trim().split(/\s+/).filter(Boolean).length;
  const jobs = (c.experienceIds ?? []).map((i) => d.facts?.items[i]).filter(Boolean) as ItemFacts[];
  const now = jobs.find((j) => j.current) ?? jobs[0];
  return (
    <div className="space-y-4">
      <Field label={c.objective ? 'Objective' : 'Summary'} hint={`${plural(words, 'word')}, 30 to 80 are easy to read`}><Textarea rows={7} maxLength={4000} value={c.summary ?? ''} onChange={(e) => d.change({ summary: e.target.value }, 'summary')} /></Field>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!c.objective} onChange={(e) => d.change({ objective: e.target.checked || null })} /> This is an objective: it says what I look for</label>
        {profile.data?.summary && profile.data.summary !== c.summary && <button type="button" className={LINK} onClick={() => d.change({ summary: profile.data.summary })}>Use the summary of my profile</button>}
      </div>
      <dl className="grid gap-3 rounded-xl bg-panel-2 p-3.5 text-sm sm:grid-cols-2">
        <div><dt className="text-xs font-semibold text-muted">Current or last role</dt><dd>{now ? [now.title, now.organization].filter(Boolean).join(', ') : 'No role on this resume yet'}</dd></div>
        <div><dt className="text-xs font-semibold text-muted">First skills on this resume</dt><dd>{c.skills.slice(0, 6).join(', ') || 'None yet'}</dd></div>
      </dl>
      {help}
    </div>
  );
}

const DETAIL_CHOICES: Record<string, Array<[string, string]>> = {
  experience: [['employmentType', 'Employment type'], ['teamSize', 'Team size'], ['technologies', 'Technologies']],
  project: [['role', 'Your role'], ['projectType', 'Kind'], ['state', 'State'], ['problem', 'Problem'], ['architecture', 'Architecture'], ['features', 'Features'], ['technologies', 'Technologies']],
  education: [['field', 'Field of study'], ['level', 'Grade']], certification: [['credentialId', 'Credential ID'], ['technologies', 'Skills it shows']], extra: [],
};
const LINK_CHOICES: Array<[string, string]> = [['url', 'Address'], ['repoUrl', 'Code'], ['demoUrl', 'Demo']];
const factOf = (f: ItemFacts, k: string) => (k === 'technologies' ? f.skills?.length : k === 'employmentType' || k === 'level' || k === 'credentialId' || k === 'url' ? (f as any)[k] : (f.details as any)?.[k]);

/** The lines of one entry, as this resume tells them. */
function Lines({ d, id, f, help }: { d: ResumeDraft; id: string; f: ItemFacts; help?: (line: number, text: string) => ReactNode }) {
  const c = d.content!;
  const own = c.bulletOverrides?.[id];
  const lines = own ?? f.bullets ?? [];
  const set = (next: string[], tag = '') => d.change((x) => ({ bulletOverrides: { ...(x.bulletOverrides ?? {}), [id]: next } }), tag);
  const box = useRef<HTMLDivElement>(null);
  const add = () => { set([...lines, '']); setTimeout(() => box.current?.querySelector<HTMLTextAreaElement>('li:last-child textarea')?.focus(), 30); };
  const move = (i: number, by: number) => { const n = [...lines]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x!); set(n); };
  return (
    <div ref={box} role="group" aria-label={`Lines of ${f.title}`} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-muted"><span>What you did and what came of it, one point per line</span>{own && <button type="button" className={cn(LINK, 'inline-flex items-center gap-1 text-xs!')} onClick={() => d.change((x) => { const { [id]: _drop, ...rest } = x.bulletOverrides ?? {}; return { bulletOverrides: rest }; })}><RotateCcw className="size-3" /> Lines of my profile</button>}</div>
      <ul className="space-y-2">
        {lines.map((b, i) => (
          <li key={i}>
            <div className="flex items-start gap-1.5">
              <Textarea rows={2} className="min-h-10 py-1.5!" aria-label={`Line ${i + 1} of ${f.title}`} data-line={`${id}:${i}`} maxLength={1000} value={b} onChange={(e) => set(lines.map((x, k) => (k === i ? e.target.value : x)), `line:${id}:${i}`)} />
              <div className="flex shrink-0 flex-col sm:flex-row">
                <button type="button" className="grid size-8 place-items-center text-muted hover:text-text disabled:opacity-30" aria-label={`Move line ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></button>
                <button type="button" className="grid size-8 place-items-center text-muted hover:text-text disabled:opacity-30" aria-label={`Move line ${i + 1} down`} disabled={i === lines.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></button>
                <button type="button" className="grid size-8 place-items-center text-muted hover:text-accent" aria-label={`Remove line ${i + 1}`} onClick={() => set(lines.filter((_, k) => k !== i))}><X className="size-4" /></button>
              </div>
            </div>
            {help?.(i, b)}
          </li>
        ))}
      </ul>
      {lines.length < 20 && <Button size="sm" onClick={add}><Plus className="size-3.5" /> Add a line</Button>}
    </div>
  );
}

/** Entries of one kind: which are on this resume, in which order, and how each is told. */
export function StepEntries({ d, type, listKey, kind, open, setOpen, help, none, addLabel }: { d: ResumeDraft; type: string; listKey: ListKey; kind?: ExtraKind; open: string | null; setOpen: (id: string | null) => void; help?: (id: string) => { lines?: (line: number, text: string) => ReactNode; below?: ReactNode }; none: string; addLabel: string }) {
  const c = d.content!;
  const items = useApi<any[]>(['items', 'all'], '/profile/items');
  const [edit, setEdit] = useState<any | null | undefined>(undefined);
  const file = useRef<HTMLInputElement>(null);
  const shown = useTemplates().data?.templates.find((x) => x.key === c.template);
  const verify = useAction((id: string) => api('/profile/items/verify', { body: { ids: [id], state: 'verified' } }), { success: 'Confirmed', invalidate: [...PROFILE_KEYS, ['resume-version', d.id], ['resume-review', d.id]] });
  if (items.isError) return <ErrorBox error={items.error} retry={() => items.refetch()} />;
  if (!items.data) return <Loading />;
  const all = (c[listKey] ?? []) as string[];
  const mine = kind ? all.filter((id) => (d.facts?.items[id]?.category ?? 'award') === kind) : all;
  const rest = items.data.filter((i) => i.type === type && (!kind || i.category === kind) && !all.includes(String(i._id)));
  const put = (ids: string[]) => d.change({ [listKey]: kind ? [...all.filter((x) => !mine.includes(x)), ...ids] : ids } as Partial<ResumeContent>);
  const move = (i: number, by: number) => { const n = [...mine]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x!); put(n); };
  const toggleIn = (k: 'details' | 'links', id: string, v: string) => d.change((x) => { const cur = (x[k]?.[id] ?? []) as string[]; return { [k]: { ...(x[k] ?? {}), [id]: cur.includes(v) ? cur.filter((y) => y !== v) : [...cur, v] } } as Partial<ResumeContent>; });
  const add = async (id: string) => { put([...mine, id]); setOpen(id); await d.flush(); };
  const picture = async (id: string, f?: File) => { if (!f) return; const form = new FormData(); form.append('file', f); await d.run(async () => { await api(`/profile/items/${id}/picture`, { form }); return api(`/resumes/${d.id}/profile-changes`, { body: { ids: [id] } }); }); };
  return (
    <div className="space-y-3">
      {!mine.length && <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">{none}</p>}
      <ul className="space-y-3">
        {mine.map((id, i) => {
          const f = d.facts?.items[id];
          const now = items.data!.find((x) => String(x._id) === id);
          if (!f) return <li key={id} className="rounded-xl border border-line p-3 text-sm text-muted">Loading…</li>;
          const isOpen = open === id;
          const waits = (now?.verification ?? f.verification) === 'extracted';
          const more = help?.(id);
          const choices = (DETAIL_CHOICES[type] ?? []).filter(([k]) => factOf(f, k));
          const links = type === 'project' ? LINK_CHOICES.filter(([k]) => factOf(f, k)) : [];
          return (
            <li key={id} className={cn('rounded-xl border bg-panel', isOpen ? 'border-brand/50' : 'border-line')}>
              <div className="flex flex-wrap items-center gap-2 px-3.5 py-3">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)} className="min-w-0 flex-1 basis-40 text-left">
                  <span className="block break-words font-semibold hover:text-brand-2">{f.title}</span>
                  <span className="block break-words text-[13px] text-soft">{[f.organization, f.level, [fmtMonth(f.startDate), f.current ? 'Present' : fmtMonth(f.endDate)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')}</span>
                </button>
                {waits && <><Badge tone="amber" title="Read from a file. It is left out of the resume until you confirm it.">Not confirmed</Badge><Button size="sm" loading={verify.isPending} onClick={() => verify.mutate(id)}><Check className="size-3.5" /> This is true</Button></>}
                {!now && <Badge tone="amber" title="The resume keeps its own copy.">No longer in your profile</Badge>}
                <div className="flex">
                  <button type="button" className="grid size-8 place-items-center text-muted hover:text-text disabled:opacity-30" aria-label={`Move ${f.title} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></button>
                  <button type="button" className="grid size-8 place-items-center text-muted hover:text-text disabled:opacity-30" aria-label={`Move ${f.title} down`} disabled={i === mine.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></button>
                  {now && <button type="button" className="grid size-8 place-items-center text-muted hover:text-brand-2" aria-label={`Change the facts of ${f.title}`} title="Change company, title, dates" onClick={() => setEdit(now)}><Pencil className="size-4" /></button>}
                  <button type="button" className="grid size-8 place-items-center text-muted hover:text-accent" aria-label={`Take ${f.title} out of this resume`} title="Take out of this resume. It stays in your profile." onClick={() => { put(mine.filter((x) => x !== id)); if (isOpen) setOpen(null); }}><Trash2 className="size-4" /></button>
                </div>
              </div>
              {isOpen && (
                <div className="space-y-4 border-t border-line-soft px-3.5 py-4">
                  <Field label="Short description" hint="optional, above the lines"><Textarea rows={2} className="min-h-14" maxLength={2000} value={c.intros?.[id] ?? ''} onChange={(e) => d.change((x) => { const { [id]: _old, ...others } = x.intros ?? {}; return { intros: e.target.value ? { ...others, [id]: e.target.value } : others }; }, `intro:${id}`)} /></Field>
                  {f.description && !c.intros?.[id] && <button type="button" className={LINK} onClick={() => d.change((x) => ({ intros: { ...(x.intros ?? {}), [id]: f.description! } }))}>Use the description of my profile</button>}
                  {(type === 'experience' || type === 'project') && <Lines d={d} id={id} f={f} help={more?.lines} />}
                  {more?.below}
                  {(choices.length > 0 || links.length > 0) && (
                    <fieldset><legend className="mb-1.5 text-xs font-semibold text-muted">Also show</legend>
                      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                        {choices.map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={!!c.details?.[id]?.includes(k)} onChange={() => toggleIn('details', id, k)} /> {l}</label>)}
                        {links.map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={!!c.links?.[id]?.includes(k)} onChange={() => toggleIn('links', id, k)} /> {l}</label>)}
                      </div>
                    </fieldset>
                  )}
                  {type === 'project' && shown?.pictures && now && (
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {f.details?.picture && <img alt={`Picture of ${f.title}`} src={`/api/v1/profile/pictures/${f.details.picture}`} className="h-16 rounded-lg border border-line" />}
                      <Button size="sm" onClick={() => file.current?.click()}>{f.details?.picture ? 'Change picture' : 'Add a picture'}</Button>
                      {f.details?.picture && <button type="button" className={LINK} onClick={() => void d.run(async () => { await api(`/profile/items/${id}/picture`, { method: 'DELETE' }); return api(`/resumes/${d.id}/profile-changes`, { body: { ids: [id] } }); })}>Remove it</button>}
                      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label={`Picture file of ${f.title}`} onChange={(e) => { void picture(id, e.target.files?.[0]); e.target.value = ''; }} />
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Button size="sm" onClick={() => setEdit(null)}><Plus className="size-3.5" /> {addLabel}</Button>
      {rest.length > 0 && (
        <div>
          <div className="mb-1.5 mt-2 text-xs font-semibold text-muted">In your profile, not on this resume</div>
          <ul className="flex flex-wrap gap-2">{rest.map((i) => <li key={i._id}><button type="button" aria-label={`Put ${i.title} on this resume`} onClick={() => void add(String(i._id))} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line-strong bg-panel px-3 text-left text-[13px] hover:bg-panel-2"><Plus aria-hidden className="size-3.5 shrink-0" /> <span className="break-words">{i.title}{i.organization ? `, ${i.organization}` : ''}{i.verification === 'extracted' ? ' (not confirmed)' : ''}</span></button></li>)}</ul>
        </div>
      )}
      {edit !== undefined && (
        <ItemModal type={type} kind={kind} item={edit} onClose={() => setEdit(undefined)} title={edit ? `Change ${edit.title}` : addLabel} submit={async (b) => {
          const { verification: _v, type: _t, ...facts } = b;
          let failed: Error | null = null;
          const r: any = await d.run(() => (edit ? api(`/resumes/${d.id}/entries/${edit._id}`, { method: 'PATCH', body: facts }) : api(`/resumes/${d.id}/entries`, { body: b })).catch((e) => { failed = e; return null; }), (x: any) => x?.resume ?? null);
          if (failed) throw failed;
          if (r?.item && !edit) setOpen(String(r.item._id));
        }} />
      )}
    </div>
  );
}

const SKILL_GROUPS = ['Languages', 'Frontend', 'Backend', 'Databases', 'Cloud & DevOps', 'AI & machine learning', 'Frameworks', 'Tools', 'Testing', 'Architecture', 'Soft skills', 'Domain knowledge'];
interface Matrix { skills: Array<{ id: string; name: string; category: string; proficiency: number | null; lastUsed: string | null; spanMonths: number; backedBy: Array<{ kind: string; label: string }>; confirmed: boolean }> }
export function StepSkills({ d }: { d: ResumeDraft }) {
  const c = d.content!;
  const items = useApi<any[]>(['items', 'all'], '/profile/items');
  const m = useApi<Matrix>(['skill-matrix'], '/skill-intelligence/matrix');
  const [typed, setTyped] = useState('');
  const [group, setGroup] = useState('');
  if (!items.data) return items.isError ? <ErrorBox error={items.error} /> : <Loading />;
  const low = (s: string) => s.trim().toLowerCase();
  const mine = items.data.filter((i) => i.type === 'skill');
  const own = new Map(mine.map((s) => [low(s.title), s]));
  const facts = new Map((m.data?.skills ?? []).map((s) => [low(s.name), s]));
  const groups = c.skillGroups ?? [];
  const groupOf = (s: string) => groups.find((g) => g.items.some((x) => low(x) === low(s)))?.name ?? own.get(low(s))?.category ?? 'Other';
  const names = [...new Set([...groups.map((g) => g.name), ...SKILL_GROUPS, ...mine.map((s) => s.category).filter(Boolean)])];
  const shown = [...new Set(c.skills.map(groupOf))];
  const order = [...groups.map((g) => g.name).filter((g) => shown.includes(g)), ...shown.filter((g) => !groups.some((x) => x.name === g))];
  const place = (s: string, name: string) => d.change((x) => {
    const out = (x.skillGroups ?? []).map((g) => ({ ...g, items: g.items.filter((y) => low(y) !== low(s)) }));
    const at = out.find((g) => g.name === name);
    if (at) at.items.push(s); else out.push({ name, items: [s] });
    return { skillGroups: out.filter((g) => g.items.length) };
  });
  const moveGroup = (i: number, by: number) => d.change((x) => {
    const n = [...order]; const [g] = n.splice(i, 1); n.splice(i + by, 0, g!);
    return { skillGroups: n.map((name) => ({ name, items: x.skills.filter((s) => groupOf(s) === name) })) };
  });
  const moveSkill = (s: string, by: number) => d.change((x) => {
    const inGroup = x.skills.filter((y) => groupOf(y) === groupOf(s));
    const other = inGroup[inGroup.indexOf(s) + by];
    if (!other) return {};
    const swap = (xs: string[]) => { const n = [...xs]; const [a, b] = [n.findIndex((y) => low(y) === low(s)), n.findIndex((y) => low(y) === low(other))]; if (a >= 0 && b >= 0) [n[a], n[b]] = [n[b]!, n[a]!]; return n; };
    return { skills: swap(x.skills), skillGroups: x.skillGroups?.map((g) => ({ ...g, items: swap(g.items) })) ?? null };
  });
  const drop = (s: string) => d.change((x) => ({ skills: x.skills.filter((y) => y !== s), skillGroups: x.skillGroups?.map((g) => ({ ...g, items: g.items.filter((y) => low(y) !== low(s)) })).filter((g) => g.items.length) ?? null }));
  const add = async () => {
    const s = typed.trim();
    if (!s) return;
    setTyped('');
    const has = own.get(low(s));
    if (has && has.verification !== 'extracted') { if (!c.skills.some((x) => low(x) === low(s))) d.change({ skills: [...c.skills, has.title] }); if (group) place(has.title, group); return; }
    const r: any = await d.run(() => api(`/resumes/${d.id}/entries`, { body: { type: 'skill', title: s, ...(group ? { category: group } : {}) } }), (x: any) => x?.resume ?? null);
    if (r && group) place(r.item.title, group);
  };
  const rest = mine.filter((s) => !c.skills.some((x) => low(x) === low(s.title)));
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-soft">Write a skill only if you have it. It is saved in your profile too. Groups and order belong to this resume.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="min-w-40 flex-1"><Field label="Add a skill"><Input value={typed} maxLength={80} onChange={(e) => setTyped(e.target.value)} /></Field></div>
        <div className="w-full sm:w-52"><Field label="Group" hint="or type your own"><Input list="skill-groups" value={group} maxLength={80} onChange={(e) => setGroup(e.target.value)} /></Field><datalist id="skill-groups">{names.map((n) => <option key={n} value={n} />)}</datalist></div>
        <Button type="submit" disabled={!typed.trim()}><Plus className="size-4" /> Add</Button>
      </form>
      {!c.skills.length && <Empty title="No skills on this resume yet" />}
      {order.map((g, gi) => (
        <section key={g} aria-label={g} className="rounded-xl border border-line">
          <div className="flex items-center justify-between gap-2 border-b border-line-soft bg-head px-3.5 py-2"><h3 className="text-sm font-bold">{g}</h3><div className="flex"><button type="button" disabled={!gi} aria-label={`Move the group ${g} up`} className="grid size-8 place-items-center text-muted hover:text-text disabled:opacity-30" onClick={() => moveGroup(gi, -1)}><ArrowUp className="size-4" /></button><button type="button" disabled={gi === order.length - 1} aria-label={`Move the group ${g} down`} className="grid size-8 place-items-center text-muted hover:text-text disabled:opacity-30" onClick={() => moveGroup(gi, 1)}><ArrowDown className="size-4" /></button></div></div>
          <ul className="divide-y divide-line-soft">
            {c.skills.filter((s) => groupOf(s) === g).map((s, i, xs) => {
              const f = facts.get(low(s));
              const o = own.get(low(s));
              const waits = !o || o.verification === 'extracted';
              return (
                <li key={s} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2">
                  <div className="min-w-0 flex-1 basis-44"><span className="break-words text-sm font-semibold">{s}</span>{waits && <Badge tone="amber" className="ml-2" title="It is left out of the resume until you confirm it.">Not confirmed</Badge>}
                    <span className="block text-xs text-muted">{[f?.proficiency && `${PROFICIENCY_LABELS[f.proficiency as keyof typeof PROFICIENCY_LABELS]}`, f?.spanMonths ? (f.spanMonths >= 12 ? `${Math.round((f.spanMonths / 12) * 10) / 10} years in confirmed work` : `${plural(f.spanMonths, 'month')} in confirmed work`) : null, f?.lastUsed && `last used: ${monthsAgo(f.lastUsed).toLowerCase()}`, f?.backedBy.length ? `shown by ${plural(f.backedBy.length, 'record')}` : 'no record shows it yet'].filter(Boolean).join(' · ')}</span></div>
                  <Select aria-label={`Group of ${s}`} className="h-8.5 w-40 text-[13px]" value={g} onChange={(e) => place(s, e.target.value)}>{names.includes(g) ? null : <option>{g}</option>}{names.map((n) => <option key={n}>{n}</option>)}</Select>
                  <div className="flex">
                    <button type="button" disabled={!i} aria-label={`Move ${s} up`} className="grid size-8 place-items-center text-muted hover:text-text disabled:opacity-30" onClick={() => moveSkill(s, -1)}><ArrowUp className="size-4" /></button>
                    <button type="button" disabled={i === xs.length - 1} aria-label={`Move ${s} down`} className="grid size-8 place-items-center text-muted hover:text-text disabled:opacity-30" onClick={() => moveSkill(s, 1)}><ArrowDown className="size-4" /></button>
                    <button type="button" aria-label={`Take ${s} out of this resume`} className="grid size-8 place-items-center text-muted hover:text-accent" onClick={() => drop(s)}><X className="size-4" /></button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {rest.length > 0 && <div><div className="mb-1.5 text-xs font-semibold text-muted">In your profile, not on this resume</div><ul className="flex flex-wrap gap-2">{rest.map((s) => <li key={s._id}><button type="button" aria-label={`Put ${s.title} on this resume`} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line-strong bg-panel px-3 text-[13px] hover:bg-panel-2" onClick={() => d.change({ skills: [...c.skills, s.title] })}><Plus aria-hidden className="size-3.5" /> {s.title}{s.verification === 'extracted' ? ' (not confirmed)' : ''}</button></li>)}</ul></div>}
      <p className="text-[13px] text-muted">Levels and proof are kept in <Link className="font-semibold text-brand-2 hover:underline" href="/skills">Skills &amp; gaps</Link>.</p>
    </div>
  );
}

export function StepMore({ d, open, setOpen }: { d: ResumeDraft; open: string | null; setOpen: (id: string | null) => void }) {
  const c = d.content!;
  const used = (k: ExtraKind) => (c.extraIds ?? []).filter((id) => (d.facts?.items[id]?.category ?? 'award') === k).length;
  const [on, setOn] = useState<ExtraKind[]>([]);
  // An entry that is opened from elsewhere, for example from a finding, brings its section along.
  const asked = open ? (d.facts?.items[open]?.category as ExtraKind | undefined) : undefined;
  const active = (k: ExtraKind) => !c.hidden?.includes(k) && (used(k) > 0 || on.includes(k) || asked === k);
  const toggle = (k: ExtraKind) => {
    if (active(k)) { setOn(on.filter((x) => x !== k)); if (used(k)) d.change({ hidden: [...(c.hidden ?? []), k] }); }
    else { setOn([...on, k]); if (c.hidden?.includes(k)) d.change({ hidden: c.hidden.filter((x) => x !== k) }); }
  };
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-soft">Switch on what fits the job. What you write stays when you switch a section off.</p>
      <div className="flex flex-wrap gap-2">{EXTRA_KEYS.map((k) => <button key={k} type="button" role="switch" aria-checked={active(k)} onClick={() => toggle(k)} className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold', active(k) ? 'border-brand bg-brand-soft text-brand-2' : 'border-line-strong bg-panel text-soft')}>{active(k) && <Check aria-hidden className="size-3.5" />}{EXTRA_KINDS[k]}</button>)}</div>
      {EXTRA_KEYS.filter(active).map((k) => (
        <section key={k} aria-label={EXTRA_KINDS[k]}><h3 className="mb-2 text-[15px] font-bold">{EXTRA_KINDS[k]}</h3><StepEntries d={d} type="extra" kind={k} listKey="extraIds" open={open} setOpen={setOpen} none="Nothing here yet." addLabel={`Add to ${EXTRA_KINDS[k].toLowerCase()}`} /></section>
      ))}
    </div>
  );
}

const TONE = { bad: 'red', warn: 'amber', info: 'blue', ok: 'green' } as const;
export const STATE_LABEL = { bad: 'Repair', warn: 'Look at it', info: 'Hint', ok: 'In order' } as const;
export function FindingList({ items, onOpen, extra }: { items: CheckItem[]; onOpen: (p: NonNullable<CheckItem['findings'][number]['place']>) => void; extra?: (item: CheckItem, f: CheckItem['findings'][number]) => ReactNode }) {
  return (
    <ul className="space-y-2">
      {items.map((i) => (
        <li key={i.key}>
          <details className="group rounded-xl border border-line bg-panel" open={i.state === 'bad'}>
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3.5 py-2.5 text-sm font-semibold"><Badge tone={TONE[i.state]}>{STATE_LABEL[i.state]}</Badge><span className="min-w-0 flex-1">{i.label}</span>{i.findings.length > 0 && <span className="text-xs font-normal text-muted">{plural(i.findings.length, 'place')}</span>}</summary>
            <div className="border-t border-line-soft px-3.5 py-3">
              {!i.findings.length ? <p className="text-[13px] text-muted">Nothing found here.</p> : (
                <ul className="space-y-3">{i.findings.map((f) => (
                  <li key={f.key} className="text-sm"><p className="break-words">{f.text}</p>{f.fix && <p className="break-words text-[13px] text-soft">{f.fix}</p>}<div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">{f.place && <button type="button" className={LINK} onClick={() => onOpen(f.place!)}>Go to the place</button>}{extra?.(i, f)}</div></li>
                ))}</ul>
              )}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
