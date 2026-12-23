'use client';

import { useQueryClient } from '@tanstack/react-query';
import { FileUp, PenLine, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiError, api, download, qs } from '@/lib/api';
import { RESUME_LANGUAGES, RESUME_STEPS, RESUME_TYPES, ago, plural, type CheckFinding, type ResumeType } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Kpi, LinkButton, Loading, Modal, Notice, Progress, Select, Tabs, cn } from '@/components/ui';
import { useTemplates } from './look';

export interface ResumeCard {
  id: string; name: string; status: string; isDefault: boolean; updatedAt: string; builtFor: { id: string; title: string; company: string | null } | null;
  keywords: { found: number; total: number; pct: number | null; missing: string[]; basis: 'job' | 'matches' } | null; usedIn: number;
  application: { id: string; title: string; company: string | null } | null; targetTitle: string | null; company: string | null; type: ResumeType; template: { key: string; name: string }; number: number | null; archived: boolean; step: number;
  downloaded: { at: string; format: string } | null; progress: { done: number; total: number }; hints: CheckFinding[];
  check?: { id: string; total: number | null; at: string; current: boolean } | null;
}
export interface StudioData { versions: ResumeCard[]; demand: { jobs: number; skills: Array<{ skill: string; posts: number; in: string[] }> } }
export const useStudio = () => useApi<StudioData>(['resume-versions', 'studio'], '/resumes/studio');
const LINK = 'font-semibold text-brand-2 hover:underline';

/** How many of the best open jobs ask for each skill, and whether this resume shows it. The count stands beside the bar. */
export function Keywords({ demand, resume }: { demand: StudioData['demand']; resume: ResumeCard }) {
  if (!demand.skills.length) return <Card title="Keywords in your best matches"><p className="text-sm text-muted">No saved job names its skills yet. Run a scan or import a job first.</p></Card>;
  return (
    <Card title="Keywords in your best matches">
      <p className="mb-3 text-[13px] text-soft">How many of your {demand.jobs} best open {demand.jobs === 1 ? 'job asks' : 'jobs ask'} for each skill, and whether “{resume.name}” shows it.</p>
      <table className="w-full text-[13px]">
        <thead className="sr-only"><tr><th>Skill</th><th>Jobs that ask for it</th><th>In this resume</th></tr></thead>
        <tbody>
          {demand.skills.map((k) => {
            const has = k.in.includes(resume.id);
            return (
              <tr key={k.skill}>
                <th scope="row" className="max-w-28 truncate py-1.5 pr-2 text-left font-medium" title={k.skill}>{k.skill}</th>
                <td className="w-full py-1.5"><span className="flex items-center gap-2"><span className="h-2 min-w-0 flex-1 rounded-full bg-line-soft"><span className={cn('block h-2 rounded-full', has ? 'bg-brand' : 'bg-freelance')} style={{ width: `${Math.max(4, (100 * k.posts) / demand.jobs)}%` }} /></span><span className="w-5 text-right tabular-nums text-muted">{k.posts}</span></span></td>
                <td className={cn('whitespace-nowrap py-1.5 pl-3 text-right text-xs font-semibold', has ? 'text-ok' : 'text-warn')}>{has ? 'Has it' : 'Missing'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2.5 text-xs text-muted">Only add a skill you have. Put it in your <Link className={LINK} href="/skills">skills</Link> first, then in this resume.</p>
    </Card>
  );
}

const INV = [['resume-versions'], ['resume-version']];
function RowActions({ r, onTailor }: { r: ResumeCard; onTailor: (r: ResumeCard) => void }) {
  const qc = useQueryClient();
  const reread = () => { for (const queryKey of [...INV, ['dashboard']]) void qc.invalidateQueries({ queryKey }); };
  const [open, setOpen] = useState<'' | 'rename' | 'delete' | 'files'>('');
  const [name, setName] = useState(r.name);
  const [uses, setUses] = useState<Array<{ label: string; href: string; sent: boolean }> | null>(null);
  const done = () => setOpen('');
  const rename = useAction((n: string) => api(`/resumes/${r.id}`, { method: 'PATCH', body: { name: n, note: 'renamed' } }), { success: 'Renamed', invalidate: INV, onSuccess: done });
  const copy = useAction(() => api(`/resumes/${r.id}/duplicate`, { method: 'POST', body: {} }), { success: 'Copy made', invalidate: INV });
  const archive = useAction(() => api(`/resumes/${r.id}/archive`, { body: { archived: !r.archived } }), { success: r.archived ? 'Out of the archive' : 'Archived', invalidate: INV });
  const main = useAction(() => api(`/resumes/versions/${r.id}/default`, { method: 'POST' }), { success: 'Set as default', invalidate: INV });
  const [busy, setBusy] = useState(false);
  const remove = async (confirm: boolean) => {
    setBusy(true);
    try {
      await api(`/resumes/${r.id}${qs({ confirm: confirm || undefined })}`, { method: 'DELETE' });
      toast.success('Deleted');
      done();
      reread();
    } catch (e) {
      if (e instanceof ApiError && e.body?.code === 'RESUME_IN_USE') setUses(e.body.uses); else toast.error((e as Error).message);
    }
    setBusy(false);
  };
  const act = 'text-[13px] font-semibold text-brand-2 hover:underline';
  const of = ` ${r.name}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
      <LinkButton size="sm" variant="primary" href={`/resume-studio/${r.id}`} aria-label={`Edit${of}`}><PenLine className="size-3.5" /> {r.progress.done < 5 ? 'Continue' : 'Edit'}</LinkButton>
      <Link className={act} aria-label={`Preview${of}`} href={`/resume-studio/${r.id}?panel=preview`}>Preview</Link>
      <button type="button" className={act} aria-label={`Tailor${of} for a job`} onClick={() => onTailor(r)}>Tailor</button>
      <button type="button" className={act} aria-label={`Download${of}`} onClick={() => setOpen('files')}>Download</button>
      <button type="button" className={act} aria-label={`Duplicate${of}`} onClick={() => copy.mutate(undefined)}>Duplicate</button>
      <button type="button" className={act} aria-label={`Rename${of}`} onClick={() => setOpen('rename')}>Rename</button>
      {!r.isDefault && !r.archived && <button type="button" className={act} aria-label={`Make${of} the default`} onClick={() => main.mutate(undefined)}>Make default</button>}
      {!r.isDefault && <button type="button" className={act} aria-label={`${r.archived ? 'Take out of the archive:' : 'Archive'}${of}`} onClick={() => archive.mutate(undefined)}>{r.archived ? 'Take out of archive' : 'Archive'}</button>}
      <button type="button" className="text-[13px] font-semibold text-accent hover:underline" aria-label={`Delete${of}`} onClick={() => { setUses(null); setOpen('delete'); }}>Delete</button>
      {open === 'rename' && <Modal open title="Rename" onClose={done}><form onSubmit={(e) => { e.preventDefault(); if (name.trim()) rename.mutate(name.trim()); }}><Field label="New name"><Input autoFocus value={name} maxLength={160} onChange={(e) => setName(e.target.value)} /></Field><div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={done}>Cancel</Button><Button type="submit" variant="primary" disabled={!name.trim()} loading={rename.isPending}>Rename</Button></div></form></Modal>}
      {open === 'files' && <Modal open title={`Download ${r.name}`} onClose={done}><p className="mb-3 text-sm text-soft">{r.status === 'approved' ? `The approved version ${r.number ?? ''}.` : 'This is a draft. Approve it before you send it to somebody.'}</p><div className="flex flex-wrap gap-2">{(['pdf', 'docx', 'txt'] as const).map((f) => <Button key={f} onClick={() => void download(`/resumes/versions/${r.id}/export?format=${f}`, `resume.${f}`).then(reread).catch((e) => toast.error(e.message))}>{{ pdf: 'PDF', docx: 'Word (DOCX)', txt: 'Plain text for portals' }[f]}</Button>)}</div></Modal>}
      {open === 'delete' && (
        <Modal open title="Delete this resume?" onClose={done}>
          <p className="text-sm">“{r.name}” and its history are deleted. Your profile stays as it is.</p>
          {uses && <div className="mt-3"><Notice tone="amber">It is used here:<ul className="mt-1 list-disc pl-5">{uses.map((u, i) => <li key={i}><Link className="underline" href={u.href}>{u.label}</Link>{u.sent ? ' (sent, keeps its own copy)' : ' (not sent yet, loses this file)'}</li>)}</ul></Notice></div>}
          <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={done}>Keep it</Button><Button variant="danger" loading={busy} onClick={() => void remove(!!uses)}>{uses ? 'Delete anyway' : 'Delete'}</Button></div>
        </Modal>
      )}
    </div>
  );
}

function ResumeTile({ r, onTailor }: { r: ResumeCard; onTailor: (r: ResumeCard) => void }) {
  const fact = (name: string, v: React.ReactNode) => <div className="min-w-0"><dt className="text-xs text-muted">{name}</dt><dd className="break-words text-[13px] font-medium">{v}</dd></div>;
  return (
    <li aria-label={r.name} className="flex min-w-0 gap-4 rounded-card border border-line bg-panel p-4 max-sm:flex-col">
      <Link href={`/resume-studio/${r.id}`} tabIndex={-1} aria-hidden className="w-28 shrink-0 max-sm:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img loading="lazy" alt="" src={`/api/v1/resumes/${r.id}/page.png${qs({ width: 240, v: r.updatedAt })}`} className="aspect-[210/297] w-full rounded-md border border-line bg-white object-contain object-top" />
      </Link>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 break-words text-base font-bold"><Link className="hover:text-brand-2" href={`/resume-studio/${r.id}`}>{r.name}</Link></h3>{r.isDefault && <Badge tone="green">Default</Badge>}{r.status === 'approved' ? <Badge tone="blue">Approved</Badge> : <Badge tone="amber">Draft</Badge>}{r.archived && <Badge>Archived</Badge>}</div>
          <p className="break-words text-[13px] text-soft">{r.builtFor ? <>For <Link className={LINK} href={`/job/${r.builtFor.id}`}>{[r.builtFor.title, r.builtFor.company].filter(Boolean).join(', ')}</Link></> : [r.targetTitle, r.company].filter(Boolean).join(', ') || RESUME_TYPES[r.type]}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-3">
          {fact('Template', r.template.name)}
          {fact('Version', r.number ? `${r.number}${r.status === 'approved' ? '' : ', changed since'}` : 'None fixed yet')}
          {fact('CareerOS check', r.check?.total != null ? <Link className={LINK} href={`/resume-studio/${r.id}?panel=check`}>{r.check.total} of 100{r.check.current ? '' : ', older text'}</Link> : <Link className={LINK} href={`/resume-studio/${r.id}?panel=check`}>Not checked yet</Link>)}
          {fact('Changed', ago(r.updatedAt))}
          {fact('Last download', r.downloaded ? `${ago(r.downloaded.at)}, ${r.downloaded.format.toUpperCase()}` : 'Never')}
          {fact('Used in', r.application ? <Link className={LINK} href={`/applications/${r.application.id}`}>{r.usedIn > 1 ? plural(r.usedIn, 'application') : [r.application.title, r.application.company].filter(Boolean).join(', ')}</Link> : 'No application yet')}
          {r.keywords && fact(r.keywords.basis === 'job' ? 'Asked by this job' : 'Most asked skills', <span title={r.keywords.missing.length ? `Not shown: ${r.keywords.missing.join(', ')}` : 'Shows all of them'}>{r.keywords.found} of {r.keywords.total} shown</span>)}
        </dl>
        {r.progress.done < 10 && <div className="max-w-xs"><Progress bare pct={r.progress.done * 10} label={`Steps filled in, ${r.name}`} /><p className="mt-1 text-xs text-muted">{r.progress.done} of 10 steps filled in · you were at “{RESUME_STEPS[r.step - 1]}”</p></div>}
        <RowActions r={r} onTailor={onTailor} />
      </div>
    </li>
  );
}

/** The questions before the form opens. */
export function NewResume({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const t = useTemplates();
  const own = useApi<any>(['profile'], '/profile').data?.preferences?.resume ?? {};
  const [f, setF] = useState({ name: '', type: 'general' as ResumeType, targetTitle: '', company: '', template: '', language: '', from: 'profile' as 'profile' | 'empty' });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const make = useAction(() => api('/resumes', { body: { name: f.name.trim() || [f.targetTitle.trim() || RESUME_TYPES[f.type], f.company.trim()].filter(Boolean).join(', '), type: f.type, from: f.from, targetTitle: f.targetTitle.trim() || null, company: f.company.trim() || null, template: f.template || null, language: f.language || null } }), { invalidate: INV, onSuccess: (r: any) => router.push(`/resume-studio/${r._id}?step=1`) });
  return (
    <Modal open title="New resume" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); make.mutate(undefined); }}>
        <Field label="Kind of resume"><Select value={f.type} onChange={(e) => set({ type: e.target.value as ResumeType })}>{Object.entries(RESUME_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Job title you aim for" hint="optional"><Input value={f.targetTitle} maxLength={160} onChange={(e) => set({ targetTitle: e.target.value })} /></Field>
        {(f.type === 'company' || f.type === 'job') && <Field label="Company"><Input value={f.company} maxLength={160} onChange={(e) => set({ company: e.target.value })} /></Field>}
        <Field label="Name of this resume" hint="only you see it"><Input value={f.name} maxLength={160} placeholder={[f.targetTitle.trim() || RESUME_TYPES[f.type], f.company.trim()].filter(Boolean).join(', ')} onChange={(e) => set({ name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Template"><Select value={f.template} onChange={(e) => set({ template: e.target.value })}><option value="">{t.data?.templates.find((x) => x.key === own.template)?.name ?? 'Modern single column'}</option>{t.data?.templates.map((x) => <option key={x.key} value={x.key}>{x.name}{x.ats === 'first' ? ' (ATS-first)' : ''}</option>)}</Select></Field>
          <Field label="Language of the headings"><Select value={f.language} onChange={(e) => set({ language: e.target.value })}><option value="">{RESUME_LANGUAGES[own.language as 'en-GB'] ?? 'English (UK)'}</option>{Object.entries(RESUME_LANGUAGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        </div>
        <fieldset className="space-y-1.5 text-sm"><legend className="mb-1 text-xs font-semibold text-muted">Begin with</legend>
          <label className="flex items-start gap-2"><input type="radio" name="from" className="mt-0.5" checked={f.from === 'profile'} onChange={() => set({ from: 'profile' })} /> Everything confirmed in my career profile. I take out what does not fit.</label>
          <label className="flex items-start gap-2"><input type="radio" name="from" className="mt-0.5" checked={f.from === 'empty'} onChange={() => set({ from: 'empty' })} /> Only my name and contact details. I choose the rest step by step.</label>
        </fieldset>
        <div className="flex justify-end gap-2 pt-1"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={make.isPending}>Start</Button></div>
      </form>
    </Modal>
  );
}

type Show = 'all' | 'jobs' | 'drafts' | 'archive';
export function StartPage({ onTailor, onNew }: { onTailor: (from?: string) => void; onNew: () => void }) {
  const q = useStudio();
  const [show, setShow] = useState<Show>('all');
  const [find, setFind] = useState('');
  const master = useAction(() => api('/resumes/versions/from-profile', { method: 'POST' }), { success: 'Resume made from your profile', invalidate: INV });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const all = q.data!.versions;
  const active = all.filter((r) => !r.archived);
  const main = active.find((r) => r.isDefault) ?? active[0];
  if (!all.length)
    return (
      <div className="space-y-4">
        <Empty title="No resumes yet" body="Make one from your career profile, answer ten short steps, or read an old resume in." action={<div className="flex flex-wrap justify-center gap-2"><Button variant="primary" onClick={() => master.mutate(undefined)} loading={master.isPending}>Create master resume</Button><Button onClick={onNew}>Step by step</Button><LinkButton href="/resume-studio?tab=import">Import a file</LinkButton></div>} />
      </div>
    );
  const words = find.trim().toLowerCase();
  const rows = (show === 'archive' ? all.filter((r) => r.archived) : show === 'jobs' ? active.filter((r) => r.builtFor || r.type === 'job') : show === 'drafts' ? active.filter((r) => r.status !== 'approved') : active).filter((r) => !words || [r.name, r.targetTitle, r.company, r.builtFor?.title, r.builtFor?.company, r.template.name].filter(Boolean).join(' ').toLowerCase().includes(words));
  const last = [...active].filter((r) => r.downloaded).sort((a, b) => String(b.downloaded!.at).localeCompare(String(a.downloaded!.at)))[0];
  const edited = [...active].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const checked = [...active].filter((r) => r.check).sort((a, b) => b.check!.at.localeCompare(a.check!.at))[0];
  const jobs = active.filter((r) => r.builtFor || r.type === 'job').length;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi label="Resumes" value={active.length} hint={`${jobs} for one job${all.length > active.length ? `, ${all.length - active.length} in the archive` : ''}`} />
        <Kpi label="CareerOS check" value={checked?.check?.total ?? '—'} hint={checked ? `${checked.name}, ${ago(checked.check!.at)}` : 'No resume was checked yet'} href={checked ? `/resume-studio/${checked.id}?panel=check` : undefined} />
        <Kpi label="Last changed" value={edited ? ago(edited.updatedAt) : '—'} hint={edited?.name} href={edited ? `/resume-studio/${edited.id}` : undefined} />
        <Kpi label="Last download" value={last ? ago(last.downloaded!.at) : '—'} hint={last ? `${last.name}, ${last.downloaded!.format.toUpperCase()}` : 'Nothing downloaded yet'} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Tabs label="Which resumes" value={show} onChange={setShow} items={[{ value: 'all', label: 'All', count: active.length }, { value: 'jobs', label: 'For a job', count: jobs }, { value: 'drafts', label: 'Drafts', count: active.filter((r) => r.status !== 'approved').length }, { value: 'archive', label: 'Archive', count: all.length - active.length }]} />
        {all.length > 5 && <Input aria-label="Search your resumes" placeholder="Search" className="w-full sm:ml-auto sm:w-60" value={find} onChange={(e) => setFind(e.target.value)} />}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <ul className="min-w-0 space-y-3" aria-label="Your resumes">
          {rows.map((r) => <ResumeTile key={r.id} r={r} onTailor={(x) => onTailor(x.id)} />)}
          {!rows.length && <li><Empty title={words ? 'No resume fits these words' : 'Nothing here'} /></li>}
        </ul>
        <div className="space-y-4">
          {main && (
            <Card title="What to improve">
              <p className="mb-2 text-[13px] text-soft">From “{main.name}”, by rules and without AI.</p>
              {main.hints.length ? <ul className="space-y-2 text-sm">{main.hints.map((h) => <li key={h.key} className="break-words">{h.text}</li>)}</ul> : <p className="text-sm">Nothing found.</p>}
              <LinkButton size="sm" className="mt-3" href={`/resume-studio/${main.id}?step=10`}>Open the review</LinkButton>
            </Card>
          )}
          {main && <Keywords demand={q.data!.demand} resume={main} />}
        </div>
      </div>
    </div>
  );
}

export const StartActions = ({ onNew, onTailor }: { onNew: () => void; onTailor: () => void }) => <><LinkButton href="/resume-studio?tab=import"><FileUp className="size-4" /> Import a file</LinkButton><Button onClick={onTailor}>Tailor for a job</Button><Button variant="primary" onClick={onNew}><Plus className="size-4" /> New resume</Button></>;
