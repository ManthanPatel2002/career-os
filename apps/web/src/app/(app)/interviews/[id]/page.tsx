'use client';

import { Pencil, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { InterviewForm } from '@/components/interview-form';
import { InterviewMessages } from '@/components/interview-messages';
import { RoundList, StartRound } from '@/components/practice';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { INTERVIEW_STAGE_LABELS, dayInput, fmtDate, fmtDateTime, interviewLabel } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
interface Asked { question: string; answer?: string | null; went?: 'well' | 'ok' | 'badly' | null }

/** What happened: their questions, their feedback, and what comes next. */
function After({ i }: { i: any }) {
  const [f, setF] = useState<{ questions: Asked[]; feedback: string; nextSteps: string; followUpAt: string; outcome: string }>({ questions: i.questions ?? [], feedback: i.feedback ?? '', nextSteps: i.nextSteps ?? '', followUpAt: dayInput(i.followUpAt), outcome: i.outcome });
  const save = useAction(() => api(`/interviews/${i._id}`, { method: 'PATCH', body: { ...f, questions: f.questions.filter((q) => q.question.trim()), feedback: f.feedback || null, nextSteps: f.nextSteps || null, followUpAt: f.followUpAt || null } }), { success: 'Saved', invalidate: [['interview', i._id], ['interviews']] });
  const q = (k: number, v: Partial<Asked>) => setF({ ...f, questions: f.questions.map((x, n) => (n === k ? { ...x, ...v } : x)) });
  return (
    <Card title="After the interview">
      <div className="space-y-4">
        <div role="group" aria-label="What they asked">
          <div className="mb-1 flex items-center justify-between text-sm font-medium">What they asked<Button size="sm" onClick={() => setF({ ...f, questions: [...f.questions, { question: '' }] })}><Plus className="size-3.5" /> Add question</Button></div>
          {!f.questions.length && <p className="text-xs text-muted">Write them down while you remember. They help with the next round, and the assistant can find them.</p>}
          <ul className="space-y-2">
            {f.questions.map((x, k) => (
              <li key={k} className="space-y-2 rounded-lg border border-line p-2">
                <div className="flex items-center gap-2">
                  <Input aria-label={`Question ${k + 1}`} placeholder="Their question" value={x.question} onChange={(e) => q(k, { question: e.target.value })} />
                  <Select aria-label={`How question ${k + 1} went`} className="w-36" value={x.went ?? ''} onChange={(e) => q(k, { went: (e.target.value || null) as Asked['went'] })}><option value="">How it went</option><option value="well">Well</option><option value="ok">OK</option><option value="badly">Badly</option></Select>
                  <button type="button" aria-label={`Remove question ${k + 1}`} onClick={() => setF({ ...f, questions: f.questions.filter((_, n) => n !== k) })}><X className="size-4 text-muted" /></button>
                </div>
                <Textarea aria-label={`Your answer to question ${k + 1}`} rows={2} className="min-h-0" placeholder="What you answered" value={x.answer ?? ''} onChange={(e) => q(k, { answer: e.target.value })} />
              </li>
            ))}
          </ul>
        </div>
        <Field label="Their feedback"><Textarea rows={2} value={f.feedback} onChange={(e) => setF({ ...f, feedback: e.target.value })} /></Field>
        <Field label="Next steps"><Textarea rows={2} value={f.nextSteps} onChange={(e) => setF({ ...f, nextSteps: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Remind me to follow up on"><Input type="date" value={f.followUpAt} onChange={(e) => setF({ ...f, followUpAt: e.target.value })} /></Field>
          <Field label="Outcome"><Select value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })}>{['pending', 'passed', 'failed', 'cancelled'].map((o) => <option key={o} value={o}>{o.charAt(0).toUpperCase() + o.slice(1)}</option>)}</Select></Field>
        </div>
        <div className="flex justify-end"><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Card>
  );
}

export default function InterviewPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const q = useApi<any>(['interview', id], `/interviews/${id}`);
  const insights = useApi<any>(['job-insights', q.data?.job?.id], q.data?.job ? `/job-matches/${q.data.job.id}/insights` : null);
  const [edit, setEdit] = useState(false);
  const remove = useAction(() => api(`/interviews/${id}`, { method: 'DELETE' }), { success: 'Interview deleted', invalidate: [['interviews'], ['dashboard']], onSuccess: () => router.push('/interviews?tab=schedule') });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const i = q.data;
  const { job, companyInfo: c } = i;
  const start = (round: string) => router.push(`/interviews?round=${round}`);
  const past = i.scheduledAt && new Date(i.scheduledAt) < new Date();
  const facts = [fmtDateTime(i.scheduledAt), i.durationMinutes && `${i.durationMinutes} minutes`, interviewLabel(i.type), i.stage && INTERVIEW_STAGE_LABELS[i.stage as keyof typeof INTERVIEW_STAGE_LABELS], i.location, i.interviewers && `with ${i.interviewers}`].filter(Boolean);
  const after = <After key={i.updatedAt} i={i} />;
  return (
    <>
      <PageHeader title={[i.title, i.company].filter(Boolean).join(' at ') || 'Interview'} subtitle={<>{facts.join(' · ')}{i.meetingUrl && <> · <a href={i.meetingUrl} target="_blank" rel="noopener noreferrer" className={LINK}>join ↗</a></>}</>} actions={<><Button onClick={() => setEdit(true)}><Pencil className="size-3.5" /> Edit</Button><Button variant="ghost" aria-label="Delete interview" onClick={() => confirm('Delete this interview and its notes? Practice rounds and messages stay.') && remove.mutate(undefined)}><Trash2 className="size-4" /></Button></>} />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {past && after}
          <Card title="Practise for it">
            <div className="grid gap-5 md:grid-cols-2">
              <StartRound interviewId={i._id} onStart={start} />
              <div className="min-w-0">{i.preps.length ? <RoundList rounds={i.preps} onOpen={start} /> : <p className="text-sm text-muted">{job ? 'Questions follow the skills this job asks for.' : 'Link this interview to an application, and questions follow the skills the job asks for.'}</p>}</div>
            </div>
          </Card>
          {insights.data?.questions?.length > 0 && <Card title="Questions you could ask them"><ul className="list-disc space-y-1 pl-5 text-sm">{insights.data.questions.map((x: string) => <li key={x}>{x}</li>)}</ul><p className="mt-3 text-xs text-muted">Things this job post leaves open.</p></Card>}
          {!past && after}
        </div>
        <div className="min-w-0 space-y-4">
          <Card title="Messages">
            <InterviewMessages i={{ ...i, sent: i.messages.filter((m: any) => ['sent', 'replied'].includes(m.status)).map((m: any) => ({ type: m.messageType, at: m.sentAt })) }} />
            {i.messages.filter((m: any) => ['draft', 'approved'].includes(m.status)).map((m: any) => <div key={m._id} className="mt-2 text-xs"><Link href="/messages" className={LINK}>Draft from {fmtDate(m.createdAt)}</Link></div>)}
            {!i.scheduledAt && <p className="text-sm text-muted">Set a date first.</p>}
          </Card>
          {job && (
            <Card title="What the job asks for">
              <Link href={`/job/${job.id}`} className={`text-sm ${LINK}`}>{job.title}</Link>
              {job.matched.length > 0 && <div className="mt-3"><div className="mb-1 text-xs text-muted">You have</div><div className="flex flex-wrap gap-1.5">{job.matched.map((s: string) => <Badge key={s} tone="green">{s}</Badge>)}</div></div>}
              {job.missing.length > 0 && <div className="mt-3"><div className="mb-1 text-xs text-muted">Be ready to talk about</div><div className="flex flex-wrap gap-1.5">{job.missing.map((s: string) => <Badge key={s} tone="amber">{s}</Badge>)}</div></div>}
              {!job.matched.length && !job.missing.length && <p className="mt-2 text-sm text-muted">{job.requiredSkills.length ? job.requiredSkills.join(', ') : 'No skills were found in the post.'}</p>}
            </Card>
          )}
          <Card title={c ? `About ${c.name}` : 'About the company'}>
            {c ? (
              <div className="space-y-2 text-sm">
                {c.facts.length > 0 && <p className="text-muted">{c.facts.join(' · ')}</p>}
                <ul className="space-y-2">{c.research.slice(-6).map((r: any, k: number) => <li key={k}>{r.text}{r.sourceUrl && <> <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className={`text-xs ${LINK}`}>source ↗</a></>}</li>)}</ul>
                <Link href={`/companies/${c.id}`} className={`text-xs ${LINK}`}>{c.research.length ? 'All research' : 'Research this company'}</Link>
              </div>
            ) : <p className="text-sm text-muted">Not on your list. <Link href="/companies" className={LINK}>Add it</Link> to collect facts with their sources.</p>}
          </Card>
          {i.application && <Card title="Application"><Link href={`/applications/${i.applicationId}`} className={`text-sm ${LINK}`}>{i.application.title} at {i.application.company}</Link></Card>}
          {i.notes && <Card title="Notes"><p className="whitespace-pre-wrap text-sm">{i.notes}</p></Card>}
        </div>
      </div>
      {edit && <InterviewForm interview={i} onClose={() => setEdit(false)} />}
    </>
  );
}
