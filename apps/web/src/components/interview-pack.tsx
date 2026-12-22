'use client';

import { CalendarPlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { InterviewForm } from '@/components/interview-form';
import { InterviewMessages } from '@/components/interview-messages';
import { RoundList } from '@/components/practice';
import { Button, Card, ErrorBox, Field, Input, Loading, Notice, Select, Textarea } from '@/components/ui';
import { api, download } from '@/lib/api';
import { INTERVIEW_STAGE_LABELS, dayInput, fmtDate, fmtDateTime, interviewLabel, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
interface Asked { question: string; answer?: string | null; went?: 'well' | 'ok' | 'badly' | null }

/** What happened: their questions, their feedback, and what comes next. */
function After({ i }: { i: any }) {
  const [f, setF] = useState<{ questions: Asked[]; feedback: string; nextSteps: string; followUpAt: string; outcome: string }>({ questions: i.questions ?? [], feedback: i.feedback ?? '', nextSteps: i.nextSteps ?? '', followUpAt: dayInput(i.followUpAt), outcome: i.outcome });
  const save = useAction(() => api(`/interviews/${i._id}`, { method: 'PATCH', body: { ...f, questions: f.questions.filter((q) => q.question.trim()), feedback: f.feedback || null, nextSteps: f.nextSteps || null, followUpAt: f.followUpAt || null } }), { success: 'Saved', invalidate: [['interview', i._id], ['interviews'], ['app-board']] });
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


/** One card of the pack: what it is, where it comes from, a short list, and one thing to do. */
function Part({ title, from, children, action }: { title: string; from: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col rounded-card border border-line bg-panel p-5">
      <div className="flex items-baseline justify-between gap-2"><h2 className="text-base font-bold">{title}</h2><span className="shrink-0 text-xs text-muted">{from}</span></div>
      <div className="mt-2.5 flex-1 text-[13px] leading-relaxed text-text">{children}</div>
      {action && <div className="mt-3.5 text-[13px]">{action}</div>}
    </section>
  );
}
const LIST = 'list-disc space-y-1 pl-4.5';

/** Your own questions, kept with the interview, and suggestions to add. */
function AskThem({ i, open }: { i: any; open: string[] }) {
  const [text, setText] = useState('');
  const save = useAction((askThem: string[]) => api(`/interviews/${i._id}`, { method: 'PATCH', body: { askThem } }), { invalidate: [['interview', i._id]] });
  const mine: string[] = i.askThem;
  const ideas = [...open, ...i.pack.ask].filter((x: string) => !mine.includes(x)).slice(0, 5);
  const add = (x: string) => save.mutate([...mine, x]);
  return (
    <Part title="Questions to ask them" from={mine.length ? `${mine.length} chosen` : 'Suggestions'}>
      {mine.length > 0 && <ul className={LIST}>{mine.map((x) => <li key={x}><span className="flex items-start justify-between gap-2"><span className="min-w-0 break-words">{x}</span><button type="button" aria-label={`Remove “${x}”`} disabled={save.isPending} onClick={() => save.mutate(mine.filter((y) => y !== x))}><X className="size-3.5 text-muted" /></button></span></li>)}</ul>}
      {ideas.length > 0 && <ul className={mine.length ? 'mt-3 space-y-1 border-t border-line-soft pt-3' : 'space-y-1'} aria-label="Suggestions">{ideas.map((x) => <li key={x} className="flex items-start justify-between gap-2 text-soft"><span className="min-w-0 break-words">{x}</span><button type="button" aria-label={`Add “${x}”`} disabled={save.isPending} onClick={() => add(x)}><Plus className="size-4 text-brand-2" /></button></li>)}</ul>}
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t && !mine.includes(t)) { add(t); setText(''); } }}>
        <Input aria-label="Your own question" placeholder="Your own question" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={!text.trim()} loading={save.isPending}>Add</Button>
      </form>
    </Part>
  );
}

/** Everything about one interview: the prep pack, and under it notes, messages and what happened. */
export function InterviewPack({ id, onRound, onRemoved }: { id: string; onRound: (round: string) => void; onRemoved: () => void }) {
  const q = useApi<any>(['interview', id], `/interviews/${id}`);
  const insights = useApi<any>(['job-insights', q.data?.job?.id], q.data?.job ? `/job-matches/${q.data.job.id}/insights` : null);
  const [edit, setEdit] = useState(false);
  const remove = useAction(() => api(`/interviews/${id}`, { method: 'DELETE' }), { success: 'Interview deleted', invalidate: [['interviews'], ['dashboard']], onSuccess: onRemoved });
  const start = useAction((part: string) => api<any>('/interviews/preps', { body: { interviewId: id, part } }), { invalidate: [['preps'], ['interview']], onSuccess: (r) => onRound(r._id) });
  const calendar = useAction(() => download(`/interviews/${id}/calendar`, 'interview.ics'), { success: 'Calendar file saved. Open it to add the date to your calendar.' });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const i = q.data;
  const { job, companyInfo: c, pack, previous } = i;
  const past = i.scheduledAt && new Date(i.scheduledAt) < new Date();
  const facts = [fmtDateTime(i.scheduledAt), i.durationMinutes && `${i.durationMinutes} minutes`, interviewLabel(i.type), i.stage && INTERVIEW_STAGE_LABELS[i.stage as keyof typeof INTERVIEW_STAGE_LABELS], i.location, i.interviewers && `with ${i.interviewers}`].filter(Boolean);
  const technical = pack.questions.some((x: any) => x.category === 'technical');
  const go = (part: string, label: string) => <Button size="sm" loading={start.isPending && start.variables === part} disabled={start.isPending} onClick={() => start.mutate(part)}>{label}</Button>;
  const research = (c?.research ?? []).slice(-3).reverse();
  const learning = pack.job?.gaps.filter((g: any) => g.learning) ?? [];
  const gaps: string[] = pack.job?.gaps.filter((g: any) => !g.learning).map((g: any) => g.skill) ?? [];
  const after = <After key={`${i._id}-${i.updatedAt}`} i={i} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0"><h2 className="break-words text-lg font-bold">{[i.title, i.company].filter(Boolean).join(' at ') || 'Interview'}</h2><p className="text-[13px] text-soft">{facts.join(' · ')}{i.meetingUrl && <> · <a href={i.meetingUrl} target="_blank" rel="noopener noreferrer" className={LINK}>join ↗</a></>}{i.application && <> · <Link href={`/applications/${i.applicationId}`} className={LINK}>application</Link></>}</p></div>
        <div className="flex flex-wrap gap-2">
          {i.scheduledAt && <Button size="sm" loading={calendar.isPending} onClick={() => calendar.mutate(undefined)}><CalendarPlus className="size-3.5" /> Calendar file</Button>}
          <Button size="sm" onClick={() => setEdit(true)}><Pencil className="size-3.5" /> Edit</Button>
          <Button size="sm" variant="ghost" aria-label="Delete interview" loading={remove.isPending} onClick={() => confirm('Delete this interview and its notes? Practice rounds and messages stay.') && remove.mutate(undefined)}><Trash2 className="size-4" /></Button>
        </div>
      </div>
      {previous && <Notice><b>Feedback from round {previous.n} ({previous.name}):</b> {previous.feedback}{previous.asked.length > 0 && <> They also asked, and it did not go well: {previous.asked.join(' · ')}</>}</Notice>}
      {past && after}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Part title="Company" from="Company research" action={c ? <Link href={`/companies/${c.id}`} className={LINK}>{research.length ? 'All research and your angle' : 'Research this company'}</Link> : undefined}>
          {c ? (
            c.facts.length || research.length ? <ul className={LIST}>{c.facts.length > 0 && <li>{c.facts.join(' · ')}</li>}{research.map((r: any, k: number) => <li key={k} className="break-words">{r.text}{r.sourceUrl && <> <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className={LINK}>source ↗</a></>}</li>)}</ul> : <p className="text-soft">Nothing recorded about {c.name} yet.</p>
          ) : <p className="text-soft">{i.company ? `${i.company} is not on your list.` : 'No company is set.'} <Link href="/companies" className={LINK}>Add it</Link> to collect facts with their sources.</p>}
        </Part>
        <Part title="From the job description" from="Job intelligence" action={job ? <Link href={`/job/${job.id}`} className={LINK}>Open the job</Link> : undefined}>
          {pack.job ? (
            <ul className={LIST}>
              {pack.job.meets.length > 0 && <li>Must-haves you meet: {pack.job.meets.slice(0, 8).join(', ')}</li>}
              {learning.map((g: any) => <li key={g.skill}>Gap: {g.skill}. Say that <Link href={`/learning?open=${g.learning.id}`} className={LINK}>you are learning it</Link>.</li>)}
              {gaps.length > 0 && <li>{gaps.length === 1 ? 'Gap' : 'Gaps'}: {gaps.slice(0, 6).join(', ')}{gaps.length > 6 && ` and ${gaps.length - 6} more`}. Be honest about {gaps.length === 1 ? 'it' : 'them'}, or <Link href="/learning" className={LINK}>start learning</Link>.</li>}
              {pack.job.nice.length > 0 && <li>Nice to have, and you do: {pack.job.nice.slice(0, 6).join(', ')}</li>}
              {pack.job.years.min !== null && <li>They ask for {plural(pack.job.years.min, 'year')} or more{pack.job.years.mine > 0 && `; your profile shows ${pack.job.years.mine}`}.</li>}
              {pack.job.level.slice(0, 2).map((x: string) => <li key={x}>What they expect: “{x}”</li>)}
              {!pack.job.meets.length && !pack.job.gaps.length && !pack.job.level.length && <li>The post names no skill that CareerOS knows. Read it once more before the talk.</li>}
            </ul>
          ) : <p className="text-soft">Link this interview to an application, and this shows what the post asks for and what you have.</p>}
        </Part>
        <Part title={technical ? 'Technical practice' : 'Questions to practise'} from={plural(pack.questions.length, 'question')} action={pack.questions.length ? go('technical', pack.questions.length === 1 ? 'Practise it' : `Practise these ${pack.questions.length}`) : undefined}>
          {pack.questions.length ? <ul className={LIST}>{pack.questions.map((x: any) => <li key={x.question} className="break-words">{x.question}</li>)}</ul> : <p className="text-soft">Link this interview to a job, or add skills to <Link href="/skills" className={LINK}>your profile</Link>.</p>}
        </Part>
        <Part title={pack.exercise?.from === 'bank' ? 'System design' : 'Work example'} from={pack.exercise ? '1 exercise' : '0 exercises'} action={pack.exercise ? go('exercise', 'Try it') : undefined}>
          {pack.exercise ? <ul className={LIST}><li className="break-words">{pack.exercise.question}</li>{pack.exercise.from === 'bank' && <li className="text-soft">Think of: {pack.exercise.keyPoints.slice(0, 4).join(', ')}</li>}</ul> : <p className="text-soft">The post names no task to practise with.</p>}
        </Part>
        <Part title="Your stories (STAR)" from="Evidence vault" action={pack.stories.length ? go('stories', 'Practise telling them') : undefined}>
          {pack.stories.length ? <ul className={LIST}>{pack.stories.map((s: any) => <li key={s.id} className="break-words"><Link href={`/evidence/${s.id}`} className="hover:text-brand-2">{s.title}</Link>{s.skills.length > 0 && <span className="text-soft"> · shows {s.skills.slice(0, 3).join(', ')}</span>}{s.missing.length > 0 && <span className="text-warn"> · add the {s.missing.join(' and the ')}</span>}</li>)}</ul> : <p className="text-soft">No achievement is both ready and marked as shareable. <Link href="/evidence" className={LINK}>Write one down</Link>: what the situation was, what you did, what changed.</p>}
        </Part>
        <AskThem i={i} open={insights.data?.questions ?? []} />
      </div>
      {!past && <details className="group"><summary className="cursor-pointer text-sm font-semibold text-brand-2">After the interview: what they asked, their feedback, the outcome</summary><div className="mt-3">{after}</div></details>}
      <div className="grid items-start gap-4 md:grid-cols-2 [&>*]:min-w-0">
        <Card title="Messages">
          <InterviewMessages i={{ ...i, sent: i.messages.filter((m: any) => ['sent', 'replied'].includes(m.status)).map((m: any) => ({ type: m.messageType, at: m.sentAt })) }} />
          {i.messages.filter((m: any) => ['draft', 'approved'].includes(m.status)).map((m: any) => <div key={m._id} className="mt-2 text-xs"><Link href="/messages" className={LINK}>Draft from {fmtDate(m.createdAt)}</Link></div>)}
          {!i.scheduledAt && <p className="text-sm text-soft">Set a date first.</p>}
        </Card>
        {i.notes && <Card title="Notes"><p className="whitespace-pre-wrap break-words text-sm">{i.notes}</p></Card>}
        {i.preps.length > 0 && <Card title="Your practice for it"><RoundList rounds={i.preps} onOpen={onRound} /></Card>}
      </div>
      {edit && <InterviewForm interview={i} onClose={() => setEdit(false)} />}
    </div>
  );
}
