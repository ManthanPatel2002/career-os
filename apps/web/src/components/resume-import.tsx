'use client';

import { FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { plural } from '@/lib/constants';
import { useAction } from '@/lib/hooks';
import { PROFILE_KEYS } from './profile-items';
import { Badge, Button, Notice, cn } from './ui';

const FIELDS: Record<string, string> = { fullName: 'Name', headline: 'Headline', summary: 'Summary', email: 'Email', phone: 'Phone', location: 'Location' };
const LISTS = [['experiences', 'Roles'], ['projects', 'Projects'], ['education', 'Education'], ['certifications', 'Certificates']] as const;
const MAX = 5 * 1024 * 1024;

/** Read a resume, show what was found, and take over only what the person ticks. */
export function ResumeImport({ onImported }: { onImported?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [over, setOver] = useState(false);
  const [wrong, setWrong] = useState('');
  const [useAi, setUseAi] = useState(true);
  const [result, setResult] = useState<any>(null);
  const [sel, setSel] = useState<any>(null);
  const [done, setDone] = useState('');
  const upload = useAction((file: File) => { const fd = new FormData(); fd.append('file', file); return api<any>(`/resumes/upload?useAi=${useAi}`, { form: fd }); }, {
    invalidate: [['resume-uploads']],
    onSuccess: (r) => {
      const p = r.parsed;
      setResult(r);
      setSel({ profileFields: Object.keys(FIELDS).filter((k) => p[k]), ...Object.fromEntries(LISTS.map(([k]) => [k, p[k].map((_: any, i: number) => i)])), skills: p.skills.map((s: any) => s.name ?? s), markVerified: false });
    },
  });
  const take = useAction(() => api<any>(`/resumes/${result.id}/import`, { body: { parsed: result.parsed, ...sel } }), {
    invalidate: PROFILE_KEYS,
    onSuccess: (r) => { setDone(`Saved in your profile.${r.skippedDuplicates ? ` ${plural(r.skippedDuplicates, 'entry was', 'entries were')} already there.` : ''}${sel.markVerified ? '' : ' Read each entry in your profile and confirm it. Until then it is not used in applications.'}`); setResult(null); onImported?.(); },
  });
  const pick = (file?: File | null) => {
    if (!file) return;
    setDone('');
    setResult(null);
    const bad = !/\.(pdf|docx|json)$/i.test(file.name) ? 'Choose a PDF, a DOCX or a JSON Resume file.' : file.size > MAX ? 'This file is larger than 5 MB.' : '';
    setWrong(bad);
    if (bad) return;
    setName(file.name);
    upload.mutate(file);
  };
  const toggle = (k: string, v: any) => setSel({ ...sel, [k]: sel[k].includes(v) ? sel[k].filter((x: any) => x !== v) : [...sel[k], v] });
  const p = result?.parsed;
  const row = 'flex items-start gap-2.5 text-sm';
  return (
    <div className="space-y-4">
      <div
        className={cn('flex flex-col items-center gap-2.5 rounded-card border-[1.5px] border-dashed border-line-strong bg-head p-6 text-center', over && 'border-brand bg-brand-soft')}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
      >
        <FileUp aria-hidden className="size-7 text-brand" />
        <div className="font-semibold">Drop your resume here</div>
        <div className="text-[13px] text-soft">PDF, DOCX or JSON Resume, up to 5 MB</div>
        <Button loading={upload.isPending} onClick={() => input.current?.click()}>{upload.isPending ? 'Reading…' : 'Choose file'}</Button>
        <input ref={input} type="file" accept=".pdf,.docx,.json" className="sr-only" aria-label="Resume file" tabIndex={-1} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {wrong && <Notice tone="red">{wrong}</Notice>}
      <label className={cn(row, 'text-muted')}><input type="checkbox" className="mt-0.5" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /><span>Let AI help to read it, if you have set one up. An online service sees the file only when you allowed it to see personal data.</span></label>
      {done && <Notice>{done}</Notice>}
      {p && sel && (
        <div className="space-y-4">
          <Notice>✓ {name || 'Your resume'} was read: {[plural(p.skills.length, 'skill'), plural(p.experiences.length, 'role'), plural(p.projects.length, 'project'), plural(p.education.length, 'education entry', 'education entries')].join(', ')}. Untick what is wrong, then save.</Notice>
          {p.warnings?.length > 0 && <Notice tone="amber">{p.warnings.join(' · ')}</Notice>}
          <fieldset className="space-y-1.5"><legend className="mb-1.5 text-xs font-semibold text-soft">About you</legend>
            {Object.keys(FIELDS).filter((k) => p[k]).map((k) => <label key={k} className={row}><input type="checkbox" className="mt-0.5" checked={sel.profileFields.includes(k)} onChange={() => toggle('profileFields', k)} /><span className="w-18 shrink-0 text-muted">{FIELDS[k]}</span><span className="line-clamp-3 min-w-0 break-words">{p[k]}</span></label>)}
          </fieldset>
          {LISTS.map(([k, label]) => p[k]?.length > 0 && (
            <fieldset key={k} className="space-y-1.5"><legend className="mb-1.5 text-xs font-semibold text-soft">{label}</legend>
              {p[k].map((it: any, i: number) => <label key={i} className={row}><input type="checkbox" className="mt-0.5" checked={sel[k].includes(i)} onChange={() => toggle(k, i)} /><span className="min-w-0 break-words">{it.title ?? it.degree ?? it.name}{(it.organization || it.institution) && `, ${it.organization ?? it.institution}`} <span className="text-muted">{[it.startDate, it.endDate ?? (it.current ? 'Present' : '')].filter(Boolean).join(' – ')}</span></span></label>)}
            </fieldset>
          ))}
          {p.skills.length > 0 && (
            <fieldset><legend className="mb-1.5 text-xs font-semibold text-soft">Skills, {sel.skills.length} chosen</legend>
              <div className="flex flex-wrap gap-1.5">{p.skills.map((s: any) => { const n = s.name ?? s; const on = sel.skills.includes(n); return <button key={n} type="button" aria-pressed={on} onClick={() => toggle('skills', n)} className={cn('min-h-7 rounded-full px-3 text-[13px]', on ? 'bg-brand-soft font-medium text-brand-2' : 'bg-line-soft text-muted line-through')}>{n}</button>; })}</div>
            </fieldset>
          )}
          <label className={row}><input type="checkbox" className="mt-0.5" checked={sel.markVerified} onChange={(e) => setSel({ ...sel, markVerified: e.target.checked })} /><span>I read every chosen entry and it is true. Without this they stay marked as not confirmed.</span></label>
          <div className="flex flex-wrap items-center gap-3"><Button variant="primary" loading={take.isPending} onClick={() => take.mutate(undefined)}>Save the chosen entries</Button><Badge>{result.parseMethod === 'heuristic' ? 'Read without AI' : 'Read with AI'}</Badge></div>
        </div>
      )}
    </div>
  );
}
