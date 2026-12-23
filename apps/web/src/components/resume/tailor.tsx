'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { fmtDateTime, plural, type ResumeChange, type ResumeDocument } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { JobPicker } from '@/components/job-picker';
import { ResumeText } from '@/components/resume-text';
import { Badge, Button, Card, Empty, ErrorBox, LinkButton, Loading, Notice, Tabs } from '@/components/ui';
import { PasteJob, type CheckResult, type PastedJob } from './check';
import { SuggestionCard, aboutSuggestion, type Suggestion } from './help';
import { ChangeList } from './history';
import { ResumePages } from './pages';
import { useStudio } from './start';

const INV = [['resume-versions'], ['resumes'], ['job'], ['resume-tailoring']];
/** Chooses the job, a saved one or a pasted text, and makes the new resume. Without `from` the default resume is used. */
export function TailorDialog({ from, onClose }: { from?: string | null; onClose: () => void }) {
  const router = useRouter();
  const studio = useStudio();
  const [paste, setPaste] = useState(false);
  const make = useAction(async (b: { jobId?: string; job?: PastedJob }) => {
    let base = from ?? studio.data?.versions.find((v) => v.isDefault)?.id ?? studio.data?.versions[0]?.id;
    base ??= (await api<{ _id: string }>('/resumes/versions/from-profile', { method: 'POST', body: {} }))._id;
    return api<{ id: string }>(`/resumes/${base}/tailor`, { body: b.job ? { job: { ...b.job, company: b.job.company.trim() || null } } : { jobId: b.jobId } });
  }, { success: 'Tailored version made', invalidate: INV, onSuccess: (r) => router.push(`/resume-studio/${r.id}/tailor`) });
  if (paste) return <PasteJob action="Make the resume" pending={make.isPending} onClose={() => setPaste(false)} onDone={(job) => make.mutate({ job })} />;
  return <JobPicker title="Tailor a resume for a job" hint="A new resume is made, and the old one stays as it is. Only the order changes by itself. For everything else you get a suggestion." pending={make.isPending || studio.isLoading} onClose={onClose} onPick={(jobId) => make.mutate({ jobId })} extra={<Button size="sm" onClick={() => setPaste(true)}>Paste a job description instead</Button>} />;
}

type Rows = CheckResult['skills'];
interface Side { document: ResumeDocument; rows: Rows; tasks: CheckResult['tasks']; part: number | null }
interface Tailoring {
  resume: { id: string; name: string; status: string; rev: number; number: number | null }; at: string; source: 'job' | 'post' | 'pasted'; base: { id: string; name: string; number: number | null }; done: string[]; notice: string | null;
  job: { id: string | null; title: string; company: string | null; requirements: any }; changes: ResumeChange[]; before: Side; now: Side; suggestions: Suggestion[];
}
const VIEWS = ['present', 'requirements', 'matching', 'missing', 'changes', 'final'] as const;
type View = (typeof VIEWS)[number];
const Skills = ({ rows, tone }: { rows: Rows; tone: 'green' | 'amber' | 'blue' }) => <ul className="flex flex-wrap gap-2">{rows.map((r) => <li key={r.skill}><Badge tone={tone}>{r.skill}{r.required ? '' : ' (nice to have)'}</Badge></li>)}</ul>;

/** From the job to the final resume, in six views. */
export function TailoringPage({ id }: { id: string }) {
  const q = useApi<Tailoring>(['resume-tailoring', id], `/resumes/${id}/tailoring`);
  const [view, setView] = useState<View>('changes');
  const approve = useAction(() => api(`/resumes/${id}/approve`, { method: 'POST' }), { success: 'Approved. This version is kept.', invalidate: [...INV, ['resume-version', id], ['resume-history', id]] });
  const decision = useAction((b: { s: Suggestion; state: 'accepted' | 'refused'; text?: string }) => api(`/resume-suggestions/${b.s.id}`, { method: 'PATCH', body: { state: b.state, text: b.text } }), { success: (_r, b) => (b.state === 'accepted' ? 'Taken over' : 'Not taken over'), invalidate: [['resume-tailoring', id], ['resume-version', id], ['resume-suggestions', id]], wait: true });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} back={{ href: `/resume-studio/${id}`, label: 'Open the resume' }} />;
  if (!q.data) return <Loading rows={8} />;
  const t = q.data;
  const r = t.job.requirements ?? {};
  const open = t.suggestions.filter((s) => s.state === 'open');
  const done = t.suggestions.filter((s) => s.state === 'accepted' || s.state === 'refused');
  const at = (p: Rows[number]['place']) => t.now.rows.filter((x) => x.place === p);
  const [shown, have, unsure, gaps] = [at('shown'), at('have'), at('unconfirmed'), at('gap')];
  const list = (title: string, xs?: string[]) => !!xs?.length && <section><h3 className="mb-1.5 text-sm font-bold">{title}</h3><ul className="list-disc space-y-1 pl-5 text-sm">{xs.map((x) => <li key={x} className="break-words">{x}</li>)}</ul></section>;
  const facts: Array<[string, unknown]> = [['Years', r.minYears != null ? `${r.minYears}${r.maxYears ? ` to ${r.maxYears}` : ' or more'}` : null], ['Level', r.seniority], ['Place', r.location ?? r.locations?.join?.(', ')], ['Employment type', r.employmentType && r.employmentType !== 'unknown' ? String(r.employmentType).replace('_', ' ') : null]];
  const part = (n: number | null) => (n === null ? 'not measured' : `${n} of 100`);
  return (
    <div>
      <Link href="/resume-studio" className="mb-2 inline-block text-[13px] font-semibold text-brand-2 hover:underline">← All resumes</Link>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <h1 className="min-w-0 break-words text-[24px] font-bold leading-tight">{t.resume.name}</h1>
        <Badge tone={t.resume.status === 'approved' ? 'green' : 'amber'}>{t.resume.status === 'approved' ? 'Approved' : 'Draft'}</Badge>
        <div className="ml-auto flex flex-wrap gap-2"><LinkButton href={`/resume-studio/${id}`}>Edit</LinkButton><LinkButton href={`/resume-studio/${id}?panel=check`}>Check</LinkButton><Button variant="primary" disabled={t.resume.status === 'approved'} loading={approve.isPending} onClick={() => approve.mutate(undefined)}>Approve</Button></div>
      </div>
      <Card>
        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-xs font-semibold text-muted">Job</dt><dd className="break-words">{t.job.id ? <Link className="font-semibold text-brand-2 hover:underline" href={`/job/${t.job.id}`}>{t.job.title}</Link> : t.job.title}{t.job.company ? `, ${t.job.company}` : ''}{t.source === 'pasted' ? ' (pasted)' : t.source === 'post' ? ' (hiring post)' : ''}</dd></div>
          <div><dt className="text-xs font-semibold text-muted">Made from</dt><dd className="break-words"><Link className="font-semibold text-brand-2 hover:underline" href={`/resume-studio/${t.base.id}`}>{t.base.name}</Link>{t.base.number ? `, version ${t.base.number}` : ''} · {fmtDateTime(t.at)}</dd></div>
          <div><dt className="text-xs font-semibold text-muted">This resume</dt><dd>{t.resume.number ? `Version ${t.resume.number}${t.resume.status === 'approved' ? '' : ', changed since'}` : 'Draft, not approved yet'}</dd></div>
          <div><dt className="text-xs font-semibold text-muted">Fit for the job, in the check</dt><dd>{part(t.before.part)} before, <span className="font-semibold">{part(t.now.part)}</span> now</dd></div>
        </dl>
        <p className="mt-3 text-xs text-muted">The number counts what the resume shows of the job’s requirements. It is no chance of being hired.</p>
      </Card>
      <div className="my-4"><Tabs label="From the job to the resume" value={view} onChange={setView} items={[{ value: 'present', label: 'Present resume' }, { value: 'requirements', label: 'Requirements' }, { value: 'matching', label: `Matching skills (${shown.length + have.length})` }, { value: 'missing', label: `Missing skills (${gaps.length + unsure.length})` }, { value: 'changes', label: `Suggested changes (${open.length})` }, { value: 'final', label: 'Final resume' }]} /></div>
      {view === 'present' && <Card title={`“${t.base.name}”, as it was`}><ResumeText doc={t.before.document} /></Card>}
      {view === 'requirements' && (
        <Card title="What the job asks for">
          <div className="space-y-5">
            <dl className="grid gap-3 text-sm sm:grid-cols-4">{facts.map(([k, v]) => <div key={k}><dt className="text-xs font-semibold text-muted">{k}</dt><dd>{v ? String(v) : 'Not stated'}</dd></div>)}</dl>
            {list('Required skills', r.requiredSkills)}{list('Nice to have', r.preferredSkills)}{list('Tasks', r.responsibilities)}
            {!r.requiredSkills?.length && !r.preferredSkills?.length && !r.responsibilities?.length && <p className="text-sm text-soft">No clear requirement was found in the text. Read the description yourself, and change the resume in the editor.</p>}
            {t.job.id && <Link className="text-[13px] font-semibold text-brand-2 hover:underline" href={`/job/${t.job.id}`}>Read the whole description</Link>}
          </div>
        </Card>
      )}
      {view === 'matching' && (
        <Card title="What you have">
          <div className="space-y-5 text-sm">
            <section><h3 className="mb-2 font-bold">On this resume</h3>{shown.length ? <Skills rows={shown} tone="green" /> : <p className="text-muted">None yet.</p>}</section>
            {have.length > 0 && <section><h3 className="mb-2 font-bold">In your profile, but not on this resume</h3><Skills rows={have} tone="blue" /><p className="mt-2 text-[13px] text-soft">You can show them under “Suggested changes”.</p></section>}
            {t.now.tasks.length > 0 && <section><h3 className="mb-2 font-bold">Tasks of the job, and your closest line</h3><ul className="space-y-2.5">{t.now.tasks.map((x) => <li key={x.task} className="break-words rounded-xl border border-line p-3"><span className="font-medium">{x.task}</span><br /><span className="text-soft">{x.line ? `Your line: ${x.line}` : 'No line of this resume speaks of it.'}</span></li>)}</ul><p className="mt-2 text-xs text-muted">This compares words, so it can miss a line that says the same in another way.</p></section>}
          </div>
        </Card>
      )}
      {view === 'missing' && (
        <Card title="What is missing">
          {gaps.length + unsure.length === 0 ? <Empty title="No missing skill found" body="The resume or your profile holds every skill that was recognised in the job." /> : (
            <div className="space-y-5 text-sm">
              {gaps.length > 0 && <section><h3 className="mb-2 font-bold">Gaps</h3><Skills rows={gaps} tone="amber" /><p className="mt-2 text-[13px] text-soft">Your profile does not hold them, so they are never written into the resume. If you do have one, add it to your <Link className="font-semibold text-brand-2 hover:underline" href="/profile">profile</Link>. If not, say so openly when you are asked.</p></section>}
              {unsure.length > 0 && <section><h3 className="mb-2 font-bold">In your profile, but not confirmed</h3><Skills rows={unsure} tone="blue" /><p className="mt-2 text-[13px] text-soft">Confirm them in your <Link className="font-semibold text-brand-2 hover:underline" href="/profile">profile</Link> if they are true.</p></section>}
            </div>
          )}
        </Card>
      )}
      {view === 'changes' && (
        <div className="space-y-4">
          {t.done.length > 0 && <Notice><span className="font-semibold">Already done, order only:</span> {t.done.join(' ')}</Notice>}
          {open.length ? <ul className="grid gap-3 lg:grid-cols-2">{open.map((s) => <SuggestionCard key={s.id} s={s} decide={(x, b) => decision.mutateAsync({ s: x, ...b }).then(() => undefined, () => undefined)} />)}</ul> : <Empty title={t.suggestions.length ? 'You decided about every suggestion' : 'No suggestion'} body={t.suggestions.length ? 'Look at the final resume, check it, then approve it.' : 'The rules found nothing more to change for this job.'} />}
          {t.notice && <p className="text-xs text-muted">{t.notice}</p>}
          {done.length > 0 && <details className="rounded-xl border border-line px-3.5 py-2.5 text-sm"><summary className="cursor-pointer font-semibold">{plural(done.length, 'decision')} so far</summary><ul className="mt-2 space-y-1.5 text-[13px]">{done.map((s) => <li key={s.id} className="break-words">{s.state === 'accepted' ? 'Taken over' : 'Refused'}: {aboutSuggestion(s)}</li>)}</ul></details>}
        </div>
      )}
      {view === 'final' && <div className="grid items-start gap-4 lg:grid-cols-2"><ResumePages id={id} stamp={t.resume.rev} doc={t.now.document} /><Card title="What is different from before"><ChangeList changes={t.changes} /></Card></div>}
    </div>
  );
}
