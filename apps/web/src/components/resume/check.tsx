'use client';

import { FileSearch, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { CHECK_PARTS, fmtDateTime, plural, type CheckFinding, type CheckItem, type CheckPart, type CheckPlace } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import type { ResumeDraft } from '@/lib/resume-draft';
import { JobPicker } from '@/components/job-picker';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, Progress, Select, Textarea, cn } from '@/components/ui';
import { useStudio } from './start';
import { FindingList } from './steps';

type Place = 'shown' | 'have' | 'unconfirmed' | 'gap';
export interface CheckResult {
  id: string; kind: 'resume' | 'file'; resumeId: string | null; name: string; number: number | null; at: string; job: { id: string | null; title: string; company: string | null } | null; items: CheckItem[];
  skills: Array<{ skill: string; required: boolean; place: Place }>; tasks: Array<{ task: string; line: string | null }>; parts: Partial<Record<CheckPart, number>>; total: number | null; before: { total: number | null; at: string } | null; ignored: number; current: boolean;
}
export interface PastedJob { title: string; company: string; description: string }
const LINK = 'text-[13px] font-semibold text-brand-2 hover:underline';
const WHERE: Record<Place, { label: string; tone: 'green' | 'amber' | 'blue' | 'default' }> = { shown: { label: 'On the resume', tone: 'green' }, have: { label: 'You have it, not shown', tone: 'blue' }, unconfirmed: { label: 'Not confirmed', tone: 'amber' }, gap: { label: 'Gap', tone: 'default' } };
/** Shortest honest description of the number. It stands wherever the number does. */
export const CHECK_NOTE = 'This is the CareerOS check. It tests what can be tested. Employers use other software, and the number is no chance of being hired.';

/** A pasted job description. It is read on this computer. */
export function PasteJob({ onClose, onDone, pending, action }: { onClose: () => void; onDone: (j: PastedJob) => void; pending?: boolean; action: string }) {
  const [f, setF] = useState<PastedJob>({ title: '', company: '', description: '' });
  const ready = f.title.trim().length > 1 && f.description.trim().length >= 20;
  return (
    <Modal open wide title="Paste a job description" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready) onDone(f); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Job title"><Input autoFocus value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Company" hint="optional"><Input value={f.company} maxLength={160} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
        </div>
        <Field label="Description" hint="the whole text, with the requirements"><Textarea rows={12} value={f.description} maxLength={60000} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!ready} loading={pending}>{action}</Button></div>
      </form>
    </Modal>
  );
}

/** Why a finding stays as it is. */
function Leave({ f, onSave, onClose, busy }: { f: CheckFinding; onSave: (reason: string) => void; onClose: () => void; busy: boolean }) {
  const [why, setWhy] = useState('');
  return (
    <Modal open title="Leave it as it is" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (why.trim().length > 2) onSave(why.trim()); }}>
        <p className="mb-3 break-words text-sm">{f.text}</p>
        <Field label="Your reason" hint="only you see it"><Input autoFocus value={why} maxLength={300} placeholder="It is a name of my company" onChange={(e) => setWhy(e.target.value)} /></Field>
        <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={why.trim().length < 3} loading={busy}>Leave it</Button></div>
      </form>
    </Modal>
  );
}

const RANK = { bad: 0, warn: 1, info: 2, ok: 3 };
/** The four parts with their lists. Without `onOpen` the text came from a file that cannot be changed here. */
export function CheckView({ c, onChange, onOpen, extra }: { c: CheckResult; onChange: (c: CheckResult) => void; onOpen?: (p: CheckPlace) => void; extra?: (f: CheckFinding) => React.ReactNode }) {
  const [leave, setLeave] = useState<CheckFinding | null>(null);
  const ignore = useAction((b: { key: string; ignored: boolean; reason?: string }) => api<CheckResult>(`/resume-checks/${c.id}/issues/${encodeURIComponent(b.key)}`, { method: 'PATCH', body: { ignored: b.ignored, reason: b.reason } }), { invalidate: [['resume-versions'], ['resume-checks']], onSuccess: (r) => { setLeave(null); onChange(r); } });
  const parts = (Object.keys(CHECK_PARTS) as CheckPart[]).filter((p) => c.items.some((i) => i.part === p));
  const open = c.items.flatMap((i) => (i.state === 'bad' || i.state === 'warn' ? i.findings.filter((f) => !f.ignored) : []));
  return (
    <div className="space-y-4">
      <section aria-label="Result" className="rounded-card border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <div><div className="text-[34px] font-bold leading-none tabular-nums">{c.total ?? '—'}<span className="text-base font-semibold text-muted"> of 100</span></div><div className="mt-1 text-[13px] font-semibold">CareerOS check</div></div>
          <dl className="grid min-w-48 flex-1 gap-2">
            {parts.map((p) => <div key={p} className="grid grid-cols-[7.5rem_minmax(0,1fr)_2rem] items-center gap-2 text-[13px]"><dt className="min-w-0">{CHECK_PARTS[p].label}</dt><dd className="contents"><Progress bare pct={c.parts[p] ?? 0} label={CHECK_PARTS[p].label} /><span className="text-right font-semibold tabular-nums">{c.parts[p] ?? '—'}</span></dd></div>)}
          </dl>
        </div>
        <p className="mt-3 text-[13px] text-soft">{open.length ? `${plural(open.length, 'point')} to look at.` : 'Nothing left to repair.'}{c.ignored ? ` ${plural(c.ignored, 'point')} left on purpose.` : ''}{c.before?.total != null && c.before.total !== c.total ? ` It was ${c.before.total} before.` : ''} {CHECK_NOTE}</p>
        <p className="mt-1 text-xs text-muted">{fmtDateTime(c.at)}{c.number ? ` · version ${c.number}` : ''}{c.job ? <> · compared with {c.job.id ? <Link className="underline" href={`/job/${c.job.id}`}>{c.job.title}</Link> : c.job.title}{c.job.company ? `, ${c.job.company}` : ''}</> : ' · without a job'}</p>
      </section>
      {c.skills.length > 0 && (
        <Card title="Skills this job names">
          <ul className="flex flex-wrap gap-2">{c.skills.map((s) => <li key={s.skill} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-[13px]"><span className="min-w-0 break-words font-medium">{s.skill}{s.required ? '' : ' (nice to have)'}</span><Badge tone={WHERE[s.place].tone}>{WHERE[s.place].label}</Badge></li>)}</ul>
          <p className="mt-2.5 text-xs text-muted">Each skill counts once. A gap is something to learn or to say openly, never something to write into the resume.</p>
        </Card>
      )}
      {parts.map((p) => {
        const items = c.items.filter((i) => i.part === p).sort((a, b) => RANK[a.state] - RANK[b.state]);
        const shown = items.filter((i) => i.state !== 'ok' || i.findings.length);
        const fine = items.length - shown.length;
        return (
          <section key={p} aria-label={CHECK_PARTS[p].label}>
            <h3 className="font-bold">{CHECK_PARTS[p].label} <span className="font-normal tabular-nums text-muted">{c.parts[p] ?? '—'}</span></h3>
            <p className="mb-2 text-[13px] text-soft">{CHECK_PARTS[p].about}</p>
            <FindingList items={shown} onOpen={onOpen ?? (() => undefined)} extra={(i, f) => (
              <>
                {!f.ignored && extra?.(f)}
                {f.ignored ? <span className="text-[13px] text-muted">Left on purpose: {f.ignored} <button type="button" className={LINK} aria-label={`Look at it again: ${f.text}`} onClick={() => ignore.mutate({ key: f.key, ignored: false })}>Look at it again</button></span> : i.state !== 'info' && <button type="button" className={LINK} aria-label={`Leave it: ${f.text}`} onClick={() => setLeave(f)}>Leave it</button>}
              </>
            )} />
            {fine > 0 && <details className={cn('rounded-xl border border-line px-3.5 py-2.5 text-sm', shown.length && 'mt-2')}><summary className="cursor-pointer font-semibold">{plural(fine, 'point')} in order</summary><ul className="mt-2 list-disc space-y-1 pl-5">{items.filter((i) => !shown.includes(i)).map((i) => <li key={i.key}>{i.label}</li>)}</ul></details>}
          </section>
        );
      })}
      {leave && <Leave f={leave} busy={ignore.isPending} onClose={() => setLeave(null)} onSave={(reason) => ignore.mutate({ key: leave.key, ignored: true, reason })} />}
    </div>
  );
}

/** With which job the resume is compared. */
function AgainstJob({ job, busy, onRun, label }: { job: CheckResult['job']; busy: boolean; onRun: (b: object) => void; label: string }) {
  const [open, setOpen] = useState<'' | 'pick' | 'paste'>('');
  const same = job?.id ? { jobId: job.id } : {};
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary" loading={busy} onClick={() => onRun(same)}><RefreshCw className="size-4" /> {label}</Button>
      <Button disabled={busy} onClick={() => setOpen('pick')}>Compare with a job</Button>
      <Button disabled={busy} onClick={() => setOpen('paste')}>Paste a job</Button>
      {job && <button type="button" className={LINK} disabled={busy} onClick={() => onRun({ jobId: null })}>Check without a job</button>}
      {open === 'pick' && <JobPicker title="Compare with which job?" hint="You see which of its requirements the resume shows, and what is a gap." onClose={() => setOpen('')} onPick={(id) => { setOpen(''); onRun({ jobId: id }); }} />}
      {open === 'paste' && <PasteJob action="Compare" onClose={() => setOpen('')} onDone={(j) => { setOpen(''); onRun({ job: { ...j, company: j.company.trim() || null } }); }} />}
    </div>
  );
}

const swap = (text: string, from: string, to: string) => { const i = text.indexOf(from); return i < 0 ? null : (text.slice(0, i) + to + text.slice(i + from.length)).replace(/ {2,}/g, ' '); };
/** The check beside the form. A finding can be opened, and repaired at once where nothing new is added. */
export function CheckPanel({ d, onOpen, suggest }: { d: ResumeDraft; onOpen: (p: CheckPlace) => void; suggest?: (f: CheckFinding) => React.ReactNode }) {
  const q = useApi<{ check: CheckResult | null }>(['resume-check', d.id], `/resumes/${d.id}/check`);
  const [mine, setMine] = useState<CheckResult | null>(null);
  const run = useAction(async (b: object) => { if (!(await d.flush())) throw new Error('Save your changes first.'); return api<CheckResult>(`/resumes/${d.id}/check`, { body: b }); }, { invalidate: [['resume-check', d.id], ['resume-versions'], ['resume-checks']], onSuccess: (r) => { setMine(r); setSince(d.stamp); } });
  const [clarity, setClarity] = useState(false);
  const [since, setSince] = useState<unknown>(null);
  const c = mine ?? q.data?.check ?? null;
  const changed = !!c && (!c.current || (mine ? since !== d.stamp : false) || d.state !== 'saved');
  const fix = (f: CheckFinding, to?: string) => {
    const a = f.apply!;
    if (a.kind === 'skill') { d.change((x) => (x.skills.includes(a.skill) ? {} : { skills: [...x.skills, a.skill] })); toast.success(`“${a.skill}” is on this resume now`); return; }
    const p = f.place!;
    let ok = false;
    d.change((x) => {
      if (p.section === 'summary') { const s = swap(x.summary ?? '', a.from, to!); ok = s !== null; return ok ? { summary: s } : {}; }
      if (p.entry && p.line === undefined) { const s = swap(x.intros?.[p.entry] ?? '', a.from, to!); ok = s !== null; return ok ? { intros: { ...(x.intros ?? {}), [p.entry]: s! } } : {}; }
      const lines = [...(x.bulletOverrides?.[p.entry!] ?? d.facts?.items[p.entry!]?.bullets ?? [])];
      const i = lines[p.line!]?.includes(a.from) ? p.line! : lines.findIndex((l) => l === p.quote);
      const s = i >= 0 ? swap(lines[i]!, a.from, to!) : null;
      ok = s !== null;
      if (!ok) return {};
      lines[i] = s!;
      return { bulletOverrides: { ...(x.bulletOverrides ?? {}), [p.entry!]: lines } };
    });
    if (ok) toast.success('Changed on this resume'); else { toast.message('The text has changed since the check. Look at the place.'); onOpen(p); }
  };
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading) return <Loading rows={5} />;
  return (
    <div className="space-y-4">
      <AgainstJob job={c?.job ?? null} busy={run.isPending} label={c ? 'Check again' : 'Check this resume'} onRun={(b) => run.mutate({ ...b, clarity })} />
      <label className="flex items-center gap-2 text-[13px] text-soft"><input type="checkbox" checked={clarity} onChange={(e) => setClarity(e.target.checked)} /> Also ask the AI model which lines are hard to understand</label>
      {run.isPending && <p role="status" className="text-sm text-muted">The PDF and the Word file are made and read back. This takes a few seconds.</p>}
      {!c ? <Empty title="Not checked yet" body="The check makes the files, reads them back like a program at an employer may do it, and looks at the text. Nothing leaves this computer." /> : (
        <>
          {changed && !run.isPending && <Notice tone="amber">You changed the resume after this check. Check again to see the new result.</Notice>}
          <CheckView c={c} onChange={(r) => setMine(r)} onOpen={onOpen} extra={(f) => (
            <>
              {f.apply?.kind === 'skill' && !d.content?.skills.includes(f.apply.skill) && <button type="button" className={LINK} onClick={() => fix(f)}>Show “{f.apply.skill}”</button>}
              {f.apply?.kind === 'replace' && f.apply.to.map((to) => <button key={to} type="button" className={LINK} onClick={() => fix(f, to)}>{to ? `Write “${to}”` : 'Take it out'}</button>)}
              {suggest?.(f)}
            </>
          )} />
        </>
      )}
    </div>
  );
}

/** The start page tab: one of your resumes, or a file from elsewhere. */
export function CheckTab() {
  const studio = useStudio();
  const list = useApi<{ checks: Array<Pick<CheckResult, 'id' | 'kind' | 'resumeId' | 'name' | 'at' | 'total' | 'job'>> }>(['resume-checks'], '/resume-checks');
  const file = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState('');
  const [result, setResult] = useState<CheckResult | null>(null);
  const inv = [['resume-checks'], ['resume-versions'], ['resume-check']];
  const run = useAction((id: string) => api<CheckResult>(`/resumes/${id}/check`, { body: {} }), { invalidate: inv, onSuccess: setResult });
  const send = useAction((f: File) => { const form = new FormData(); form.append('file', f); return api<CheckResult>('/resume-checks/file', { form }); }, { invalidate: inv, onSuccess: setResult });
  const show = useAction((id: string) => api<CheckResult>(`/resume-checks/${id}`), { onSuccess: setResult });
  const rows = studio.data?.versions.filter((r) => !r.archived) ?? [];
  const id = chosen || rows[0]?.id;
  if (studio.isError || list.isError) return <ErrorBox error={studio.error ?? list.error} retry={() => { void studio.refetch(); void list.refetch(); }} />;
  if (!studio.data || !list.data) return <Loading rows={6} />;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card title="Check a resume">
          {rows.length ? <div className="space-y-3"><Field label="Your resume"><Select value={id} onChange={(e) => setChosen(e.target.value)}>{rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field><Button variant="primary" loading={run.isPending} onClick={() => run.mutate(id!)}>Check</Button></div> : <p className="text-sm text-muted">You have no resume here yet. You can still check a file.</p>}
        </Card>
        <Card title="Check a file from elsewhere">
          <p className="mb-3 text-[13px] text-soft">A PDF or Word file, for example your old resume. It is read on this computer. The file is not stored, only the result.</p>
          <Button loading={send.isPending} onClick={() => file.current?.click()}><FileSearch className="size-4" /> Choose a file</Button>
          <input ref={file} type="file" className="sr-only" tabIndex={-1} aria-label="File to check" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => { const f = e.target.files?.[0]; if (f) send.mutate(f); e.target.value = ''; }} />
        </Card>
        {list.data.checks.length > 0 && <Card title="Earlier checks"><ul className="space-y-1">{list.data.checks.slice(0, 12).map((c) => <li key={c.id}><button type="button" aria-current={result?.id === c.id || undefined} onClick={() => show.mutate(c.id)} className={cn('w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-panel-2', result?.id === c.id && 'bg-panel-2')}><span className="flex justify-between gap-2"><span className="min-w-0 break-words font-medium">{c.name}</span><span className="tabular-nums">{c.total ?? '—'}</span></span><span className="block text-xs text-muted">{fmtDateTime(c.at)}{c.job ? ` · ${c.job.title}` : ''}{c.kind === 'file' ? ' · file' : ''}</span></button></li>)}</ul></Card>}
      </div>
      <div className="min-w-0">
        {result ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="min-w-0 break-words text-lg font-bold">{result.name}</h2>{result.resumeId && <Link className={LINK} href={`/resume-studio/${result.resumeId}?panel=check`}>Open it beside the resume to repair it</Link>}</div>
            {!result.current && <Notice tone="amber">The resume was changed after this check.</Notice>}
            <CheckView c={result} onChange={setResult} />
          </div>
        ) : <Empty title="Choose what to check" body="You see four parts: reading the file, layout, content, and the fit for a job. Each point says where it is and what helps." />}
      </div>
    </div>
  );
}
