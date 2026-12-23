'use client';

import { Check, CheckCircle2, ChevronDown, CloudAlert, Redo2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { RESUME_STEPS, fmtDateTime, plural, stepsDone, type CheckItem, type CheckPlace, type FactChange } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { WritingHelp, entryHelp } from './help';
import { useResumeDraft, type ResumeDraft, type SaveState } from '@/lib/resume-draft';
import { Badge, Button, Card, ErrorBox, Field, Input, LinkButton, Loading, Modal, Notice, Segmented, Select, Tabs, cn } from '@/components/ui';
import { Downloads } from './downloads';
import { SentList } from './connections';
import { ChangeList, VersionHistory } from './history';
import { LookSettings, SectionOrder, useTemplates } from './look';
import { ResumePages } from './pages';
import { FindingList, StepEntries, StepMore, StepPerson, StepSetup, StepSkills, StepSummary } from './steps';

const SAVE: Record<SaveState, string> = { saved: 'All changes saved', waiting: 'Not saved yet…', saving: 'Saving…', failed: 'Could not be saved', stale: 'Changed in another window' };
const RIGHT = ['preview', 'look', 'versions', 'files', 'sent'] as const;
type Right = (typeof RIGHT)[number];

/** What is different in the profile since the resume took its facts. Nothing changes until you say so. */
function ProfileChanges({ d }: { d: ResumeDraft }) {
  const q = useApi<{ changes: Array<FactChange & { ownWording?: boolean }>; unused: Array<{ id: string; type: string; title: string; organization: string | null }> }>(['resume-changes', d.id], `/resumes/${d.id}/profile-changes`);
  const [open, setOpen] = useState(false);
  const n = q.data?.changes.length ?? 0;
  if (!n) return null;
  const take = (ids?: string[]) => void d.run(() => api(`/resumes/${d.id}/profile-changes`, { body: ids ? { ids } : {} })).then((r) => r && n <= (ids?.length ?? n) && setOpen(false));
  return (
    <>
      <Notice tone="amber">{plural(n, 'entry', 'entries')} changed in your profile. This resume still shows the old text. <button type="button" className="font-semibold underline" onClick={() => setOpen(true)}>Look at the changes</button></Notice>
      {open && (
        <Modal open wide title="Changes in your profile" onClose={() => setOpen(false)}>
          <div className="space-y-4">
            {q.data!.changes.map((c) => (
              <section key={c.id} className="rounded-xl border border-line p-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{c.title}</h3><Button size="sm" onClick={() => take([c.id])}>{c.gone ? 'Take it out here too' : 'Take this over'}</Button></div>
                {c.gone ? <p className="text-sm">This entry is no longer in your profile. The resume keeps its own copy until you take it out.</p> : <ChangeList changes={c.fields.map((f) => ({ section: f.label, kind: !f.old ? 'added' as const : !f.now ? 'removed' as const : 'changed' as const, old: f.old, now: f.now }))} />}
                {c.ownWording && <p className="mt-2 text-xs text-muted">You wrote your own lines for this entry on this resume. They stay.</p>}
              </section>
            ))}
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Leave it as it is</Button><Button variant="primary" onClick={() => take()}>Take all over</Button></div>
          </div>
        </Modal>
      )}
    </>
  );
}

const Files = ({ d, status }: { d: ResumeDraft; status: string }) => (
  <Card title="Download"><Downloads id={d.id} before={d.flush} note={`${status === 'approved' ? 'You get the approved version.' : 'This is still a draft. Approve it before you send it to somebody.'} The PDF has real text and links. The Word file has real headings and lists.`} /></Card>
);

function Review({ d, onOpen, onApprove, busy, approved }: { d: ResumeDraft; onOpen: (p: CheckPlace) => void; onApprove: () => void; busy: boolean; approved: boolean }) {
  const q = useApi<{ items: CheckItem[]; steps: boolean[] }>(['resume-review', d.id], `/resumes/${d.id}/review`);
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={5} />;
  const open = q.data.items.filter((i) => i.findings.length);
  const ok = q.data.items.filter((i) => !i.findings.length);
  return (
    <div className="space-y-4">
      <p className="text-sm text-soft">{open.length ? `${plural(open.reduce((n, i) => n + i.findings.length, 0), 'thing')} to look at. You decide what to change.` : 'These rules found nothing to change.'}</p>
      <FindingList items={[...open].sort((a, b) => Number(b.state === 'bad') - Number(a.state === 'bad'))} onOpen={onOpen} />
      {ok.length > 0 && <details className="rounded-xl border border-line px-3.5 py-2.5 text-sm"><summary className="cursor-pointer font-semibold">{plural(ok.length, 'point')} in order</summary><ul className="mt-2 space-y-1">{ok.map((i) => <li key={i.key} className="flex items-center gap-2"><Check aria-hidden className="size-4 text-ok" />{i.label}</li>)}</ul></details>}
      <div className="rounded-xl bg-panel-2 p-4">
        <h3 className="font-semibold">{approved ? 'This resume is approved' : 'Approve this resume'}</h3>
        <p className="mb-3 mt-1 text-[13px] text-soft">{approved ? 'The approved text is kept as a fixed version. If you change something, it becomes a draft again and the version stays.' : 'You say that everything on it is true and as you want it. A fixed version is kept, which never changes.'}</p>
        {!approved && <Button variant="primary" loading={busy} onClick={onApprove}><CheckCircle2 className="size-4" /> Approve</Button>}
      </div>
    </div>
  );
}

function More({ d, isDefault, archived }: { d: ResumeDraft; isDefault: boolean; archived: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [cmp, setCmp] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', away); };
  }, [open]);
  const inv = [['resume-versions'], ['resume-version', d.id]];
  const setDefault = useAction(() => api(`/resumes/versions/${d.id}/default`, { method: 'POST' }), { success: 'This is your default resume now', invalidate: inv });
  const copy = useAction(async () => { await d.flush(); return api(`/resumes/${d.id}/duplicate`, { method: 'POST', body: {} }); }, { success: 'Copy made', invalidate: inv, onSuccess: (r: any) => router.push(`/resume-studio/${r._id}`) });
  const archive = useAction(() => api(`/resumes/${d.id}/archive`, { body: { archived: !archived } }), { success: archived ? 'Out of the archive' : 'Archived', invalidate: inv });
  const act = (f: () => void) => { setOpen(false); f(); };
  const item = 'block w-full px-3.5 py-2 text-left text-sm hover:bg-panel-2';
  return (
    <div ref={box} className="relative">
      <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>More <ChevronDown className="size-3.5" /></Button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl border border-line bg-panel py-1 shadow-xl">
          {!isDefault && !archived && <button type="button" className={item} onClick={() => act(() => setDefault.mutate(undefined))}>Make default</button>}
          <button type="button" className={item} onClick={() => act(() => copy.mutate(undefined))}>Duplicate</button>
          <button type="button" className={item} onClick={() => act(() => setCmp(true))}>Compare with another resume</button>
          {!isDefault && <button type="button" className={item} onClick={() => act(() => archive.mutate(undefined))}>{archived ? 'Take out of the archive' : 'Archive'}</button>}
        </div>
      )}
      {cmp && <Compare id={d.id} onClose={() => setCmp(false)} />}
    </div>
  );
}

function Compare({ id, onClose }: { id: string; onClose: () => void }) {
  const list = useApi<{ versions: Array<{ id: string; name: string }> }>(['resume-versions', 'studio'], '/resumes/studio');
  const others = list.data?.versions.filter((v) => v.id !== id) ?? [];
  const [with_, setWith] = useState('');
  const other = with_ || others[0]?.id;
  const q = useApi<any>(['resume-compare', id, other], other ? `/resumes/versions/${other}/compare/${id}` : null);
  return (
    <Modal open wide title="Compare" onClose={onClose}>
      {!others.length ? <p className="text-sm text-muted">There is no other resume yet.</p> : (
        <div className="space-y-4">
          <Field label="Compare with"><Select value={other} onChange={(e) => setWith(e.target.value)}>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
          {q.isError ? <ErrorBox error={q.error} /> : !q.data ? <Loading /> : <><p className="text-[13px] text-soft">What is different in “{q.data.b.name}”.</p><ChangeList changes={q.data.changes} /></>}
        </div>
      )}
    </Modal>
  );
}

/** Places for the later steps of the studio: help with wording, the check. */
export interface EditorParts { right?: Array<{ value: string; label: string; body: (d: ResumeDraft, open: (p: CheckPlace) => void) => ReactNode }> }

export function ResumeEditor({ id, parts }: { id: string; parts?: EditorParts }) {
  const d = useResumeDraft(id);
  const params = useSearchParams();
  const router = useRouter();
  const [step, setStep] = useState<number | null>(null);
  const [right, setRight] = useState<string>(params.get('panel') ?? 'preview');
  const [side, setSide] = useState<'edit' | 'preview'>(params.get('panel') ? 'preview' : 'edit');
  const [open, setOpen] = useState<string | null>(null);
  const main = useRef<HTMLDivElement>(null);
  const v = d.data?.version;
  const at = step ?? (Number(params.get('step')) || v?.step || 1);
  const { undo, redo, goTo, flush } = d;
  const go = useCallback((n: number, focus = true) => {
    const to = Math.min(10, Math.max(1, n));
    setStep(to);
    setOpen(null);
    goTo(to);
    window.history.replaceState(null, '', `/resume-studio/${id}?step=${to}`);
    if (focus) requestAnimationFrame(() => { main.current?.focus({ preventScroll: true }); main.current?.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior }); });
  }, [goTo, id]);
  const place = useCallback((p: CheckPlace) => {
    go(p.step, false);
    setSide('edit');
    // The line is on the screen as soon as its step and entry are open. How long that takes depends on the computer.
    const until = Date.now() + 5000;
    const seek = () => {
      const line = p.entry && p.line !== undefined ? `[data-line="${CSS.escape(p.entry)}:${p.line}"]` : null;
      const el = line ? document.querySelector<HTMLElement>(line) : null;
      if (line && !el && main.current && Date.now() < until) { setTimeout(seek, 40); return; }
      // Never take the cursor away from somebody who started typing meanwhile.
      if (line && !el && main.current?.contains(document.activeElement)) return;
      (el ?? main.current)?.focus();
      (el ?? main.current)?.scrollIntoView({ block: 'center' });
    };
    setTimeout(() => {
      if (p.entry) setOpen(p.entry);
      setTimeout(seek, 60);
    }, 0);
  }, [go]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || document.querySelector('[role="dialog"]')) return;
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (k === 'y') { e.preventDefault(); redo(); }
      else if (k === 's') { e.preventDefault(); void flush(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [undo, redo, flush]);
  const templates = useTemplates();
  const approve = useAction(async () => { if (!(await d.flush())) throw new Error('Save your changes first.'); return api(`/resumes/${id}/approve`, { method: 'POST' }); }, { success: 'Approved. This version is kept.', invalidate: [['resume-version', id], ['resume-versions'], ['resume-history', id]] });
  if (d.query.isError) return <ErrorBox error={d.query.error} retry={() => d.query.refetch()} back={{ href: '/resume-studio', label: 'All resumes' }} />;
  if (!v || !d.content) return <Loading rows={8} />;
  const c = d.content;
  const done = stepsDone(d.data!.document, c);
  const approved = v.status === 'approved' && d.state === 'saved';
  const left = d.data!.leftOut;
  const entries = { d, open, setOpen };
  const body = {
    1: <StepSetup d={d} />, 2: <StepPerson d={d} />, 3: <StepSummary d={d} help={<WritingHelp d={d} where="summary" />} />,
    4: <StepEntries {...entries} type="experience" listKey="experienceIds" none="No role on this resume yet. If you have none, go on to projects or education." addLabel="Add a role" help={(e) => entryHelp(d, e)} />,
    5: <StepSkills d={d} />,
    6: <><StepEntries {...entries} type="project" listKey="projectIds" none="No project on this resume yet." addLabel="Add a project" help={(e) => entryHelp(d, e)} /><p className="mt-4 text-[13px] text-muted">Projects from <Link className="font-semibold text-brand-2 hover:underline" href="/portfolio">Portfolio &amp; GitHub</Link> stand in the list as soon as you put them into your profile there. Confirm each one before it is used.</p></>,
    7: <StepEntries {...entries} type="education" listKey="educationIds" none="No education on this resume yet." addLabel="Add education" />,
    8: <StepEntries {...entries} type="certification" listKey="certificationIds" none="No certificate or course on this resume yet." addLabel="Add a certificate or course" />,
    9: <StepMore d={d} open={open} setOpen={setOpen} />,
    10: <Review d={d} onOpen={place} onApprove={() => approve.mutate(undefined)} busy={approve.isPending} approved={approved} />,
  }[at as 1];
  const extra = parts?.right ?? [];
  return (
    <div>
      <div className="mb-4">
        <Link href="/resume-studio" className="mb-2 inline-block text-[13px] font-semibold text-brand-2 hover:underline">← All resumes</Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <h1 className="min-w-0 break-words text-[24px] font-bold leading-tight">{c.name || 'Resume'}</h1>
          {approved ? <Badge tone="green">Approved</Badge> : <Badge tone="amber">Draft</Badge>}
          {v.isDefault && <Badge>Default</Badge>}
          {v.archivedAt && <Badge>Archived</Badge>}
          <span role="status" className={cn('inline-flex items-center gap-1.5 text-[13px]', d.state === 'failed' || d.state === 'stale' ? 'font-semibold text-accent' : 'text-muted')}>{d.state === 'saved' ? <Check aria-hidden className="size-3.5" /> : d.state === 'failed' || d.state === 'stale' ? <CloudAlert aria-hidden className="size-3.5" /> : null}{SAVE[d.state]}</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button size="sm" aria-label="Undo" title="Undo (Ctrl Z)" disabled={!d.canUndo} onClick={d.undo}><Undo2 className="size-4" /></Button>
            <Button size="sm" aria-label="Redo" title="Redo (Ctrl Shift Z)" disabled={!d.canRedo} onClick={d.redo}><Redo2 className="size-4" /></Button>
            <Button size="sm" onClick={async () => { if (await d.flush()) router.push('/resume-studio'); }}>Save and close</Button>
            <More d={d} isDefault={v.isDefault} archived={!!v.archivedAt} />
          </div>
        </div>
      </div>
      <div className="mb-4 space-y-2 empty:hidden">
        {d.state === 'failed' && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent"><span className="min-w-0 flex-1 break-words">{d.problem} What you typed is still here.</span><Button size="sm" onClick={() => void d.flush()}>Save again</Button></div>}
        {d.state === 'stale' && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent"><span className="min-w-0 flex-1">This resume was changed in another window. To protect that work, your last change here is not saved.</span><Button size="sm" onClick={() => void d.reload()}>Load the newest state</Button></div>}
        <ProfileChanges d={d} />
        {(left.entries.length > 0 || left.skills.length > 0) && <Notice tone="amber">Not in the file yet, because you have not confirmed it: {[...left.entries.map((e) => e.title), ...left.skills].slice(0, 6).join(', ')}{left.entries.length + left.skills.length > 6 ? ' and more' : ''}.</Notice>}
      </div>
      <div className="mb-3 lg:hidden"><Segmented label="Edit or preview" value={side} onChange={setSide} items={[{ value: 'edit', label: 'Edit' }, { value: 'preview', label: 'Preview' }]} /></div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)]">
        <div className={cn('min-w-0', side === 'preview' && 'max-lg:hidden')}>
          <nav aria-label="Steps" className="mb-3">
            <div className="mb-2 flex items-center gap-3 lg:hidden"><Select aria-label="Step" className="h-10 min-w-0 flex-1" value={at} onChange={(e) => go(Number(e.target.value))}>{RESUME_STEPS.map((s, i) => <option key={s} value={i + 1}>{i + 1}. {s}{done[i] ? ' ✓' : ''}</option>)}</Select><span className="text-xs tabular-nums text-muted">{done.filter(Boolean).length} of 10</span></div>
            <ol className="hidden flex-wrap gap-1.5 lg:flex">
              {RESUME_STEPS.map((s, i) => <li key={s}><button type="button" aria-current={at === i + 1 ? 'step' : undefined} onClick={() => go(i + 1)} className={cn('inline-flex min-h-8.5 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold', at === i + 1 ? 'border-ink bg-ink text-white' : 'border-line-strong bg-panel hover:bg-panel-2')}>{done[i] ? <Check aria-label="Filled in" className={cn('size-3.5', at !== i + 1 && 'text-ok')} /> : <span className="tabular-nums opacity-70">{i + 1}</span>}{s}</button></li>)}
            </ol>
          </nav>
          <div ref={main} tabIndex={-1} className="scroll-mt-20 rounded-card border border-line bg-panel p-5 outline-none max-sm:p-4">
            <h2 className="mb-3 text-[17px] font-bold"><span className="font-normal text-muted">Step {at} of 10 · </span>{RESUME_STEPS[at - 1]}</h2>
            {body}
            <div className="mt-6 flex items-center justify-between gap-2 border-t border-line-soft pt-4">
              <Button disabled={at === 1} onClick={() => go(at - 1)}>Back</Button>
              {at < 10 && <Button variant="primary" onClick={() => go(at + 1)}>{!done[at - 1] && at > 2 ? 'Skip for now' : 'Next'}</Button>}
            </div>
          </div>
        </div>
        <div className={cn('min-w-0 space-y-4 lg:sticky lg:top-4', side === 'edit' && 'max-lg:hidden')}>
          <Tabs label="Beside the form" value={right} onChange={setRight} items={[{ value: 'preview', label: 'Preview' }, { value: 'look', label: 'Look' }, ...extra.map((x) => ({ value: x.value, label: x.label })), { value: 'versions', label: 'Versions' }, { value: 'files', label: 'Download' }, { value: 'sent', label: 'Who got it' }]} />
          {right === 'preview' && <ResumePages id={id} stamp={`${d.stamp}`} doc={d.data!.document} />}
          {right === 'look' && (
            <div className="space-y-4">
              <Card title="Template"><Field label="Template"><Select value={templates.data?.templates.find((t) => t.key === c.template)?.key ?? templates.data?.templates[1]?.key ?? ''} onChange={(e) => d.change({ template: e.target.value })}>{templates.data?.templates.map((t) => <option key={t.key} value={t.key}>{t.name}{t.ats === 'first' ? ' (ATS-first)' : ''}</option>)}</Select></Field>{templates.data?.templates.find((t) => t.key === c.template)?.ats === 'visual' && <p className="mt-2 text-[13px] text-warn">Made for people. A job portal may read it wrongly. Use an ATS-first template for portals.</p>}</Card>
              <Card title="Settings"><LookSettings template={c.template} design={c.design} onChange={(design, tag) => d.change({ design }, tag)} /></Card>
              <Card title="Sections"><SectionOrder content={c} doc={d.data!.document} onChange={(p) => d.change(p)} /></Card>
            </div>
          )}
          {right === 'versions' && <Card title="Version history"><VersionHistory draft={d} /></Card>}
          {right === 'sent' && <Card title="Who got it"><SentList resumeId={id} /></Card>}
          {right === 'files' && <Files d={d} status={approved ? 'approved' : 'draft'} />}
          {extra.find((x) => x.value === right)?.body(d, place)}
        </div>
      </div>
    </div>
  );
}
