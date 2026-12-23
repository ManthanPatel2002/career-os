'use client';

import { ArrowDown, ArrowUp, CheckCircle2, ImageUp, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, qs } from '@/lib/api';
import { RESUME_SECTIONS, EXTRA_KINDS, type ResumeContent, type ResumeDesign, type ResumeDocument, type ResumeSection } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { PROFILE_KEYS } from '@/components/profile-items';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Notice, Select, Tabs, cn } from '@/components/ui';

export interface TemplateInfo { key: string; name: string; about: string; for: string; ats: 'first' | 'visual'; tested: { samples: number; formats: string[] } | null; columns: number; photo: boolean; pictures: boolean; font: string; size: number; spacing: number; margin: number; accent: string; order: string[]; side: string[] }
export const useTemplates = () => useApi<{ templates: TemplateInfo[]; fonts: Array<{ key: string; label: string; word: string }> }>(['resume-templates'], '/resume-templates');
export const SECTION_LABEL: Record<string, string> = { summary: 'Summary', skills: 'Skills', experience: 'Work experience', projects: 'Projects', education: 'Education', certifications: 'Certificates', ...EXTRA_KINDS };

export function AtsBadge({ t }: { t: TemplateInfo }) {
  return t.ats === 'first' && t.tested ? <Badge tone="green" title={`Files of this template were made from ${t.tested.samples} different sample resumes, as ${t.tested.formats.join(' and ')}, and read back by a program without a loss.`}>ATS-first</Badge> : <Badge tone="amber" title="Made for people. A job portal may read it wrongly.">For people</Badge>;
}

/** Every template with your own first page in it. */
export function TemplateGallery({ resumeId, stamp, value, onPick, busy }: { resumeId?: string | null; stamp?: number | string; value?: string | null; onPick?: (t: TemplateInfo) => void; busy?: boolean }) {
  const q = useTemplates();
  const [show, setShow] = useState<'all' | 'first' | 'visual'>('all');
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={6} />;
  const n = (a: string) => q.data!.templates.filter((t) => t.ats === a).length;
  return (
    <div className="space-y-4">
      <Tabs label="Kind of template" value={show} onChange={setShow} items={[{ value: 'all', label: 'All', count: q.data.templates.length }, { value: 'first', label: 'ATS-first', count: n('first') }, { value: 'visual', label: 'For people', count: n('visual') }]} />
      <p className="max-w-3xl text-[13px] text-soft">“ATS-first” means one column, known headings and nothing in the way of a reading program. It is only written on templates whose files were read back without a loss, as PDF and as Word. No template can promise that every job portal reads it. Hindi and Gujarati text looks right, but some programs read its vowel signs in the wrong order.</p>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {q.data.templates.filter((t) => show === 'all' || t.ats === show).map((t) => (
          <li key={t.key} className={cn('flex min-w-0 flex-col rounded-card border bg-panel p-3', value === t.key ? 'border-brand ring-2 ring-brand/20' : 'border-line')}>
            {resumeId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img loading="lazy" src={`/api/v1/resumes/${resumeId}/page.png${qs({ template: t.key, width: 420, v: stamp })}`} alt={`Your resume in the template ${t.name}`} className="aspect-[210/297] w-full rounded-lg border border-line-soft bg-white object-contain object-top" />
            ) : <div className="grid aspect-[210/120] place-items-center rounded-lg bg-panel-2 px-4 text-center text-xs text-muted">Make a resume first. Then you see it here in this template.</div>}
            <div className="mt-3 flex flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{t.name}</h3><AtsBadge t={t} /></div>
              <p className="text-[13px] text-soft">{t.about}</p>
              <p className="text-xs text-muted">For: {t.for}{t.photo ? ' · can show a photo' : ''}</p>
              {onPick && <div className="mt-auto pt-1.5">{value === t.key ? <span className="inline-flex h-8.5 items-center gap-1.5 text-[13px] font-semibold text-ok"><CheckCircle2 className="size-4" /> In use</span> : <Button size="sm" aria-label={`Use ${t.name}`} disabled={busy} onClick={() => onPick(t)}>Use this template</Button>}</div>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ACCENTS = [['#0b5f4f', 'Green'], ['#1f3a5f', 'Navy'], ['#1d4ed8', 'Blue'], ['#4c1d95', 'Violet'], ['#9d174d', 'Berry'], ['#7c2d12', 'Rust'], ['#374151', 'Grey'], ['#111111', 'Black']] as const;

function Slide({ label, value, base, min, max, step, unit, onChange }: { label: string; value?: number | null; base: number; min: number; max: number; step: number; unit: (n: number) => string; onChange: (n: number | null) => void }) {
  const v = value ?? base;
  return (
    <div>
      <label className="block"><span className="mb-1 flex justify-between text-xs font-semibold text-muted"><span>{label}</span><span className="tabular-nums">{unit(v)}</span></span><input type="range" className="w-full" min={min} max={max} step={step} value={v} aria-valuetext={unit(v)} onChange={(e) => onChange(Number(e.target.value))} /></label>
      {value != null && value !== base && <button type="button" className="text-xs font-semibold text-brand-2 hover:underline" onClick={() => onChange(null)}>Back to the template</button>}
    </div>
  );
}

/** Font, size, spacing, margins, colour, paper and dates. What is not set follows the template. */
export function LookSettings({ template, design, onChange }: { template?: string | null; design?: ResumeDesign | null; onChange: (d: ResumeDesign, tag: string) => void }) {
  const q = useTemplates();
  if (!q.data) return <Loading />;
  const t = q.data.templates.find((x) => x.key === template) ?? q.data.templates[1]!;
  const d = design ?? {};
  const set = <K extends keyof ResumeDesign>(k: K, v: ResumeDesign[K]) => { const next = { ...d, [k]: v }; for (const x of Object.keys(next) as Array<keyof ResumeDesign>) if (next[x] == null) delete next[x]; onChange(next, `design.${k}`); };
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Font"><Select value={d.font ?? ''} onChange={(e) => set('font', e.target.value || null)}><option value="">As the template: {q.data.fonts.find((f) => f.key === t.font)?.label}</option>{q.data.fonts.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</Select></Field>
        <Field label="Paper"><Select value={d.pageSize ?? ''} onChange={(e) => set('pageSize', (e.target.value || null) as ResumeDesign['pageSize'])}><option value="">By country</option><option value="A4">A4</option><option value="LETTER">Letter (USA, Canada)</option></Select></Field>
        <Field label="Dates"><Select value={d.dateStyle ?? 'short'} onChange={(e) => set('dateStyle', e.target.value as ResumeDesign['dateStyle'])}><option value="short">Mar 2024</option><option value="long">March 2024</option><option value="number">03/2024</option><option value="year">2024</option></Select></Field>
        <Field label="Colour" group>
          <div className="flex flex-wrap gap-1.5">{ACCENTS.map(([c, name]) => <button key={c} type="button" aria-label={name} title={name} aria-pressed={(d.accent ?? t.accent) === c} onClick={() => set('accent', c === t.accent ? null : c)} className={cn('size-8 rounded-full border-2', (d.accent ?? t.accent) === c ? 'border-ink' : 'border-line')} style={{ background: c }} />)}</div>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Slide label="Text size" value={d.size} base={t.size} min={8} max={13} step={0.1} unit={(n) => `${n.toFixed(1)} pt`} onChange={(n) => set('size', n)} />
        <Slide label="Line spacing" value={d.spacing} base={t.spacing} min={0.8} max={1.6} step={0.02} unit={(n) => `${Math.round(n * 100)}%`} onChange={(n) => set('spacing', n)} />
        <Slide label="Margins" value={d.margin} base={t.margin} min={24} max={90} step={1} unit={(n) => `${Math.round((n / 72) * 25.4)} mm`} onChange={(n) => set('margin', n)} />
      </div>
      {(d.size ?? t.size) < 9 && <Notice tone="amber">Text under 9 points is hard to read on paper.</Notice>}
      <div className="space-y-1.5 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!d.pageNumbers} onChange={(e) => set('pageNumbers', e.target.checked || null)} /> Page numbers on resumes with several pages</label>
        {t.photo && <label className="flex items-center gap-2"><input type="checkbox" checked={d.photo !== false} onChange={(e) => set('photo', e.target.checked ? null : false)} /> Show your photo</label>}
        {t.pictures && <label className="flex items-center gap-2"><input type="checkbox" checked={d.pictures !== false} onChange={(e) => set('pictures', e.target.checked ? null : false)} /> Show pictures of projects</label>}
      </div>
    </div>
  );
}

/** Which sections there are and in which order. Switching one off keeps what stands in it. */
export function SectionOrder({ content, doc, onChange }: { content: ResumeContent; doc?: ResumeDocument; onChange: (p: Partial<ResumeContent>) => void }) {
  const q = useTemplates();
  const t = q.data?.templates.find((x) => x.key === content.template) ?? q.data?.templates[1];
  const filled = (s: string) => (s === 'summary' ? !!doc?.summary : Array.isArray((doc as any)?.[s]) ? (doc as any)[s].length > 0 : !!doc?.extras?.some((x) => x.kind === s));
  const order = [...new Set([...(content.order ?? []), ...(t?.order ?? []), ...RESUME_SECTIONS])].filter((s) => filled(s) || content.hidden?.includes(s));
  const breaks = content.design?.breakBefore ?? [];
  const move = (i: number, by: number) => { const next = [...order]; const [x] = next.splice(i, 1); next.splice(i + by, 0, x!); onChange({ order: next }); };
  const toggle = (s: string) => onChange({ hidden: content.hidden?.includes(s) ? content.hidden.filter((x) => x !== s) : [...(content.hidden ?? []), s] });
  if (!order.length) return <Empty title="No sections yet" body="Fill in a step first." />;
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-line-soft rounded-xl border border-line">
        {order.map((s, i) => {
          const off = content.hidden?.includes(s);
          return (
            <li key={s} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <label className={cn('flex min-w-0 flex-1 items-center gap-2 text-sm font-medium', off && 'text-muted line-through')}><input type="checkbox" checked={!off} onChange={() => toggle(s)} /> {SECTION_LABEL[s] ?? s}</label>
              <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" disabled={i === 0} checked={breaks.includes(s)} onChange={(e) => { const b = e.target.checked ? [...breaks, s] : breaks.filter((x) => x !== s); onChange({ design: { ...(content.design ?? {}), breakBefore: b } }); }} /> New page</label>
              <Button size="sm" variant="ghost" aria-label={`Move ${SECTION_LABEL[s]} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></Button>
              <Button size="sm" variant="ghost" aria-label={`Move ${SECTION_LABEL[s]} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></Button>
            </li>
          );
        })}
      </ul>
      {t && t.columns > 1 && <p className="text-xs text-muted">This template puts {t.side.filter((s) => s !== 'contact').map((s) => (SECTION_LABEL[s as ResumeSection] ?? s).toLowerCase()).join(', ')} in the narrow column. The order counts inside each column.</p>}
      {content.order && <button type="button" className="text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => onChange({ order: null })}>Back to the order of the template</button>}
    </div>
  );
}

/** Your photo. It is kept on this computer and only printed by templates that have a place for it. */
export function PhotoBox({ onDone }: { onDone?: () => void }) {
  const p = useApi<any>(['profile'], '/profile');
  const input = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState('');
  const key = p.data?.photo?.key;
  useEffect(() => setWrong(''), [key]);
  const send = useAction((f: File) => { const form = new FormData(); form.append('file', f); return api('/profile/photo', { form }); }, { success: 'Photo saved', invalidate: PROFILE_KEYS, onSuccess: onDone });
  const drop = useAction(() => api('/profile/photo', { method: 'DELETE' }), { success: 'Photo removed', invalidate: PROFILE_KEYS, onSuccess: onDone });
  const pick = (f?: File) => { if (!f) return; if (f.size > 10 * 1024 * 1024) setWrong('This picture is larger than 10 MB.'); else { setWrong(''); send.mutate(f); } };
  return (
    <div className="flex flex-wrap items-center gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {key ? <img src={`/api/v1/profile/pictures/${key}`} alt="Your photo" className="size-20 rounded-xl border border-line object-cover" /> : <div className="grid size-20 place-items-center rounded-xl bg-panel-2 text-xs text-muted">No photo</div>}
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={send.isPending} onClick={() => input.current?.click()}><ImageUp className="size-3.5" /> {key ? 'Change photo' : 'Add a photo'}</Button>
          {key && <Button size="sm" variant="ghost" loading={drop.isPending} onClick={() => drop.mutate(undefined)}><Trash2 className="size-3.5" /> Remove</Button>}
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label="Photo file" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <p className="text-xs text-muted">Only the templates “for people” print it. In many countries, such as the USA and the United Kingdom, a photo is better left out. Place and camera data are removed from the picture.</p>
        {wrong && <Notice tone="red">{wrong}</Notice>}
      </div>
    </div>
  );
}
