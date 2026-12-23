'use client';

import { FileUp, Pencil, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { EXTRA_KINDS, IMPORT_LISTS, fmtMonth, importKey, plural, type ImportComparison, type ImportField, type ImportList, type ParsedResume } from '@/lib/constants';
import { useAction } from '@/lib/hooks';
import { PROFILE_KEYS } from './profile-items';
import { Badge, Button, Field, Input, Notice, Select, Textarea, cn } from './ui';

const FIELDS: Record<ImportField, string> = { fullName: 'Name', headline: 'Headline', summary: 'Summary', email: 'Email', phone: 'Phone', location: 'Place' };
const LABEL: Record<ImportList, string> = { experiences: 'Roles', projects: 'Projects', education: 'Education', certifications: 'Certificates and courses', extras: 'Languages, awards and more' };
const LINKS = { linkedin: 'LinkedIn', github: 'GitHub', website: 'Website' } as const;
const MAX = 5 * 1024 * 1024;

interface Read { id: string; name?: string; parseMethod: string; parsed: ParsedResume; doubts: Record<string, string[]>; comparison: ImportComparison }
interface Chosen { fields: ImportField[]; replace: ImportField[]; links: Array<keyof typeof LINKS>; entries: string[]; updates: Record<string, string[]>; skills: string[]; markVerified: boolean; resume: boolean; name: string }

/** Everything new is chosen. What contradicts your profile waits for your decision. */
function firstChoice(r: Read, file: string, resume: boolean): Chosen {
  const c = r.comparison;
  return {
    fields: (Object.keys(c.fields) as ImportField[]).filter((f) => c.fields[f]!.state === 'new' || !c.fields[f]!.confirmed), replace: [],
    links: (Object.keys(LINKS) as Array<keyof typeof LINKS>).filter((l) => r.parsed.links[l]),
    entries: Object.keys(c.entries), updates: {}, skills: r.parsed.skills.filter((s) => !s.mentioned || c.skills[s.name] === 'same').map((s) => s.name), markVerified: false, resume, name: file.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 160) || 'Imported resume',
  };
}

const flip = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
const period = (e: any) => [fmtMonth(e.startDate), e.current ? 'Present' : fmtMonth(e.endDate)].filter(Boolean).join(' – ');

function Doubts({ why }: { why?: string[] }) {
  if (!why?.length) return null;
  return <p className="mt-1 flex items-start gap-1.5 text-[13px] text-warn"><TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" /><span>{why.join(' ')}</span></p>;
}

function EntryForm({ list, e, onChange }: { list: ImportList; e: any; onChange: (e: any) => void }) {
  const set = (k: string, v: unknown) => onChange({ ...e, [k]: v });
  const text = (k: string, label: string, hint?: string) => <Field label={label} hint={hint}><Input value={e[k] ?? ''} maxLength={200} onChange={(x) => set(k, x.target.value)} /></Field>;
  return (
    <div className="mt-2 grid gap-3 rounded-xl bg-panel-2 p-3 sm:grid-cols-2">
      {list === 'extras' && <Field label="Kind"><Select value={e.kind} onChange={(x) => set('kind', x.target.value)}>{Object.entries(EXTRA_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
      {text('title', list === 'education' ? 'Degree or training' : 'Title')}
      {list !== 'projects' && text('organization', list === 'education' ? 'School' : list === 'certifications' ? 'Issuer' : list === 'experiences' ? 'Employer' : 'Organisation')}
      {list === 'experiences' && text('location', 'Place')}
      {list === 'education' && text('grade', 'Grade')}
      {list === 'extras' && text('level', 'Level')}
      {text('startDate', list === 'certifications' ? 'Date' : 'Start', '2024-03 or 2024')}
      {list !== 'certifications' && !e.current && text('endDate', 'End', '2024-03 or 2024')}
      {list === 'experiences' && <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={!!e.current} onChange={(x) => onChange({ ...e, current: x.target.checked, endDate: x.target.checked ? null : e.endDate })} /> I work there now</label>}
      {(list === 'experiences' || list === 'projects') && <div className="sm:col-span-2"><Field label="Lines" hint="one per line"><Textarea rows={5} value={(e.bullets ?? []).join('\n')} onChange={(x) => set('bullets', x.target.value.split('\n'))} /></Field></div>}
      {list === 'extras' && <div className="sm:col-span-2"><Field label="Description"><Textarea rows={2} className="min-h-14" value={e.description ?? ''} onChange={(x) => set('description', x.target.value)} /></Field></div>}
    </div>
  );
}

/** Read a resume, show what was found beside the profile, and take over only what the person chooses. */
export function ResumeImport({ onImported, toResume = false }: { onImported?: () => void; /** Offer first to make a resume of it that can be edited. */ toResume?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [over, setOver] = useState(false);
  const [wrong, setWrong] = useState('');
  const [useAi, setUseAi] = useState(true);
  const [result, setResult] = useState<Read | null>(null);
  const [sel, setSel] = useState<Chosen | null>(null);
  const [edit, setEdit] = useState('');
  const [done, setDone] = useState('');
  const upload = useAction((file: File) => { const fd = new FormData(); fd.append('file', file); return api<Read>(`/resumes/upload?useAi=${useAi}`, { form: fd }); }, { invalidate: [['resume-uploads']], onSuccess: (r, file) => { setResult(r); setEdit(''); setSel(firstChoice(r, file.name, toResume)); } });
  const p = result?.parsed;
  // A corrected entry is compared again when its form closes.
  const recompare = useAction((parsed: ParsedResume) => api<Read>(`/resumes/${result!.id}/import/compare`, { body: { parsed } }), { onSuccess: (r) => { setResult((old) => (old ? { ...old, parsed: r.parsed, doubts: r.doubts, comparison: r.comparison } : old)); setEdit(''); } });
  const take = useAction(() => {
    const s = sel!;
    const of = (list: ImportList) => s.entries.filter((k) => k.startsWith(`${list}.`)).map((k) => Number(k.split('.')[1]));
    return api<any>(`/resumes/${result!.id}/import`, { body: {
      parsed: p, profileFields: s.fields, replace: s.replace, links: s.links, ...Object.fromEntries(IMPORT_LISTS.map((l) => [l, of(l)])), skills: s.skills, markVerified: s.markVerified,
      updates: Object.entries(s.updates).filter(([, f]) => f.length).map(([k, fields]) => ({ list: k.split('.')[0], index: Number(k.split('.')[1]), fields })), ...(s.resume ? { resume: { name: s.name.trim() || 'Imported resume' } } : {}),
    } });
  }, {
    invalidate: [...PROFILE_KEYS, ['resume-versions']],
    onSuccess: (r) => {
      if (r.resumeId) { router.push(`/resume-studio/${r.resumeId}?step=1`); return; }
      setDone(`Saved in your profile.${r.updated ? ` ${plural(r.updated, 'entry was', 'entries were')} brought up to date.` : ''}${r.skippedDuplicates ? ` ${plural(r.skippedDuplicates, 'entry was', 'entries were')} already there.` : ''}${sel!.markVerified ? '' : ' Read each entry in your profile and confirm it. Until then it is not used in applications.'}`);
      setResult(null);
      onImported?.();
    },
  });
  const pick = (file?: File | null) => {
    if (!file) return;
    setDone('');
    setResult(null);
    const bad = !/\.(pdf|docx|json|txt|md)$/i.test(file.name) ? 'Choose a PDF, a DOCX, a text file or a JSON Resume file.' : file.size > MAX ? 'This file is larger than 5 MB.' : '';
    setWrong(bad);
    if (bad) return;
    setName(file.name);
    upload.mutate(file);
  };
  const row = 'flex items-start gap-2.5 text-sm';
  const change = (list: ImportList, i: number, e: any) => setResult({ ...result!, parsed: { ...p!, [list]: (p![list] as any[]).map((x, k) => (k === i ? e : x)) } as ParsedResume });
  const doubtful = result ? Object.keys(result.doubts).length : 0;
  const c = result?.comparison;
  return (
    <div className="space-y-4">
      <div
        className={cn('flex flex-col items-center gap-2.5 rounded-card border-[1.5px] border-dashed border-line-strong bg-head p-6 text-center', over && 'border-brand bg-brand-soft')}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
      >
        <FileUp aria-hidden className="size-7 text-brand" />
        <div className="font-semibold">Drop your resume here</div>
        <div className="text-[13px] text-soft">PDF, DOCX, text or JSON Resume, up to 5 MB. Not a scan or a photo.</div>
        <Button loading={upload.isPending} onClick={() => input.current?.click()}>{upload.isPending ? 'Reading…' : 'Choose file'}</Button>
        <input ref={input} type="file" accept=".pdf,.docx,.json,.txt,.md" className="sr-only" aria-label="Resume file" tabIndex={-1} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {wrong && <Notice tone="red">{wrong}</Notice>}
      <label className={cn(row, 'text-muted')}><input type="checkbox" className="mt-0.5" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /><span>Let AI help to read it, if you have set one up. An online service sees the file only when you allowed it to see personal data.</span></label>
      {done && <Notice>{done}</Notice>}
      {p && sel && c && (
        <div className="space-y-5">
          <Notice>✓ {name || 'Your resume'} was read: {[plural(p.skills.length, 'skill'), plural(p.experiences.length, 'role'), plural(p.projects.length, 'project'), plural(p.education.length, 'education entry', 'education entries')].join(', ')}. Untick what is wrong or correct it, then save.</Notice>
          {doubtful > 0 && <Notice tone="amber">{plural(doubtful, 'place')} should be looked at twice. {doubtful === 1 ? 'It is' : 'They are'} marked below with the reason.</Notice>}
          {p.warnings.length > 0 && <Notice tone="amber">{p.warnings.join(' · ')}</Notice>}
          <fieldset className="space-y-2.5"><legend className="mb-1.5 text-xs font-semibold text-soft">About you</legend>
            {(Object.keys(FIELDS) as ImportField[]).filter((k) => p[k]).map((k) => {
              const f = c.fields[k];
              const clash = f?.state === 'different' && f.confirmed;
              if (f?.state === 'same' && f.confirmed) return <div key={k} className={cn(row, 'text-muted')}><span className="w-24 shrink-0">{FIELDS[k]}</span><span className="min-w-0">The same as in your profile</span></div>;
              return (
                <div key={k}>
                  {clash ? (
                    <fieldset className="rounded-xl border border-warn/40 p-3 text-sm"><legend className="px-1 text-xs font-semibold text-warn">{FIELDS[k]}: your profile says something else</legend>
                      <label className="flex items-start gap-2"><input type="radio" name={`c-${k}`} className="mt-1" checked={!sel.replace.includes(k)} onChange={() => setSel({ ...sel, fields: sel.fields.filter((x) => x !== k), replace: sel.replace.filter((x) => x !== k) })} /><span className="min-w-0 break-words"><span className="text-muted">Keep </span>{f!.current}</span></label>
                      <label className="mt-1.5 flex items-start gap-2"><input type="radio" name={`c-${k}`} className="mt-1" checked={sel.replace.includes(k)} onChange={() => setSel({ ...sel, fields: [...new Set([...sel.fields, k])], replace: [...sel.replace, k] })} /><span className="min-w-0 break-words"><span className="text-muted">Take from the file </span>{p[k]}</span></label>
                    </fieldset>
                  ) : <label className={row}><input type="checkbox" className="mt-0.5" checked={sel.fields.includes(k)} onChange={() => setSel({ ...sel, fields: flip(sel.fields, k) })} /><span className="w-18 shrink-0 text-muted">{FIELDS[k]}</span><span className="min-w-0"><span className="line-clamp-3 break-words">{p[k]}</span>{f?.state === 'different' && <span className="block break-words text-[13px] text-muted">in place of “{f.current}”</span>}</span></label>}
                  <Doubts why={result!.doubts[k]} />
                </div>
              );
            })}
            {(Object.keys(LINKS) as Array<keyof typeof LINKS>).filter((l) => p.links[l]).map((l) => <label key={l} className={row}><input type="checkbox" className="mt-0.5" checked={sel.links.includes(l)} onChange={() => setSel({ ...sel, links: flip(sel.links, l) })} /><span className="w-18 shrink-0 text-muted">{LINKS[l]}</span><span className="min-w-0 break-all">{p.links[l]}</span></label>)}
            {result!.doubts.fullName && !p.fullName && <Doubts why={result!.doubts.fullName} />}
          </fieldset>
          {IMPORT_LISTS.map((list) => p[list].length > 0 && (
            <fieldset key={list} className="min-w-0"><legend className="mb-1.5 text-xs font-semibold text-soft">{LABEL[list]}</legend>
              <ul className="space-y-2">
                {(p[list] as any[]).map((e, i) => {
                  const k = importKey(list, i);
                  const m = c.entries[k];
                  const editing = edit === k;
                  return (
                    <li key={k} className="rounded-xl border border-line px-3 py-2.5">
                      <div className="flex items-start gap-2.5 text-sm">
                        <input type="checkbox" className="mt-1" aria-label={`Take ${e.title}`} checked={sel.entries.includes(k)} onChange={() => setSel({ ...sel, entries: flip(sel.entries, k) })} />
                        <div className="min-w-0 flex-1">
                          <div className="break-words"><span className="font-semibold">{e.title}</span>{e.organization ? `, ${e.organization}` : ''} <span className="text-muted">{[list === 'extras' && EXTRA_KINDS[e.kind as keyof typeof EXTRA_KINDS], e.level ?? e.grade, period(e)].filter(Boolean).join(' · ')}</span></div>
                          {!editing && e.bullets?.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[13px] text-soft">{e.bullets.slice(0, 3).map((b: string, n: number) => <li key={n} className="break-words">{b}</li>)}{e.bullets.length > 3 && <li className="list-none text-muted">and {plural(e.bullets.length - 3, 'more line')}</li>}</ul>}
                          <Doubts why={result!.doubts[k]} />
                          {m?.state === 'same' && <p className="mt-1 text-[13px] text-muted">This is in your profile already. It is not made twice.</p>}
                          {m?.state === 'different' && !editing && (
                            <div className="mt-2 rounded-lg bg-warn-soft/60 p-2.5 text-[13px]"><p className="mb-1 font-semibold">In your profile already. Tick what to take over from the file:</p>
                              {m.fields.map((f) => <label key={f.field} className="mt-1 flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={!!sel.updates[k]?.includes(f.field)} onChange={() => setSel({ ...sel, updates: { ...sel.updates, [k]: flip(sel.updates[k] ?? [], f.field) } })} /><span className="min-w-0 break-words"><span className="text-muted">{f.label}: </span>{f.old && <><del className="text-muted">{f.old}</del> </>}{f.now.split('\n').join(' · ')}</span></label>)}
                            </div>
                          )}
                          {editing && <><EntryForm list={list} e={e} onChange={(x) => change(list, i, x)} /><div className="mt-2 flex gap-2"><Button size="sm" variant="primary" loading={recompare.isPending} onClick={() => recompare.mutate(p)}>Done</Button></div></>}
                        </div>
                        {!editing && <button type="button" disabled={!!edit} aria-label={`Correct ${e.title}`} title="Correct" className="grid size-8 shrink-0 place-items-center text-muted hover:text-brand-2 disabled:opacity-30" onClick={() => setEdit(k)}><Pencil className="size-4" /></button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          ))}
          {p.skills.length > 0 && (
            <fieldset><legend className="mb-1.5 text-xs font-semibold text-soft">Skills, {sel.skills.length} chosen</legend>
              <div className="flex flex-wrap gap-1.5">{p.skills.map((s) => { const on = sel.skills.includes(s.name); return <button key={s.name} type="button" aria-pressed={on} title={s.mentioned ? 'Only mentioned in a sentence' : undefined} onClick={() => setSel({ ...sel, skills: flip(sel.skills, s.name) })} className={cn('min-h-7 rounded-full px-3 text-[13px]', on ? 'bg-brand-soft font-medium text-brand-2' : s.mentioned ? 'border border-dashed border-line-strong text-soft' : 'bg-line-soft text-muted line-through')}>{s.name}</button>; })}</div>
              {p.skills.some((s) => s.mentioned) && <p className="mt-1.5 text-xs text-muted">A dashed skill does not stand in the skill list of the file. It is only mentioned in a sentence. Choose it if you have it.</p>}
            </fieldset>
          )}
          <div className="space-y-2.5 rounded-xl bg-panel-2 p-3.5">
            <label className={row}><input type="checkbox" className="mt-0.5" checked={sel.markVerified} onChange={(e) => setSel({ ...sel, markVerified: e.target.checked })} /><span>I read every chosen entry and it is true. Without this they stay marked as not confirmed.</span></label>
            <label className={row}><input type="checkbox" className="mt-0.5" checked={sel.resume} onChange={(e) => setSel({ ...sel, resume: e.target.checked })} /><span>Also make a resume that I can edit, with the wording of the file.</span></label>
            {sel.resume && <Field label="Name of the resume"><Input value={sel.name} maxLength={160} onChange={(e) => setSel({ ...sel, name: e.target.value })} /></Field>}
          </div>
          <div className="flex flex-wrap items-center gap-3"><Button variant="primary" disabled={!!edit} loading={take.isPending} onClick={() => take.mutate(undefined)}>{sel.resume ? 'Save and open the resume' : 'Save the chosen entries'}</Button><Badge>{result!.parseMethod.includes('llm') ? 'Read with AI' : 'Read without AI'}</Badge>{edit && <span className="text-[13px] text-muted">Finish your correction first.</span>}</div>
        </div>
      )}
    </div>
  );
}
