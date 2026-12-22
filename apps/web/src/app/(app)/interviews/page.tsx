'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { INTERVIEW_TYPES, fmtDate, fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

function Practice({ prepId }: { prepId: string }) {
  const prep = useApi<any>(['prep', prepId], `/interviews/preps/${prepId}`);
  const [idx, setIdx] = useState(0);
  const [answer, setAnswer] = useState('');
  const [fb, setFb] = useState<any>(null);
  const submit = useAction(() => api(`/interviews/preps/${prepId}/answers`, { body: { questionIndex: idx, answer } }), { invalidate: [['prep', prepId], ['weak-areas']], onSuccess: (r: any) => setFb(r) });
  if (prep.isLoading) return <Loading />;
  const p = prep.data;
  const q = p.questions[idx];
  const prev = p.answers?.find((a: any) => a.questionIndex === idx);
  const go = (i: number) => { setIdx(i); setAnswer(''); setFb(null); };
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title={p.title}>
        <ol className="space-y-1 text-sm">
          {p.questions.map((x: any, i: number) => {
            const a = p.answers?.find((y: any) => y.questionIndex === i);
            return (
              <li key={i}>
                <button onClick={() => go(i)} className={`w-full rounded-lg px-2 py-1.5 text-left ${i === idx ? 'bg-brand/15 text-brand-2' : 'hover:bg-panel-2'}`}>
                  <div className="line-clamp-2">{i + 1}. {x.question}</div>
                  <div className="mt-0.5 flex gap-1"><Badge>{x.category}</Badge><Badge>{x.source}</Badge>{a && <Badge tone={a.score >= 7 ? 'green' : a.score >= 4 ? 'amber' : 'red'}>{a.score}/10</Badge>}</div>
                </button>
              </li>
            );
          })}
        </ol>
      </Card>
      <div className="space-y-4 lg:col-span-2">
        <Card title={`Question ${idx + 1} · ${q.topic} · ${q.difficulty}`}>
          <p className="mb-3 text-base">{q.question}</p>
          <Textarea rows={8} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Answer as you would in the interview…" />
          <div className="mt-2 flex gap-2">
            <Button variant="primary" onClick={() => submit.mutate(undefined)} disabled={!answer.trim()} loading={submit.isPending}>Get feedback</Button>
            {idx < p.questions.length - 1 && <Button variant="ghost" onClick={() => go(idx + 1)}>Next question</Button>}
          </div>
        </Card>
        {(fb ?? prev) && (
          <Card title={`Feedback · ${(fb ?? prev).score}/10`} actions={<Badge>{(fb ?? prev).feedbackBy}</Badge>}>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div><div className="mb-1 text-xs text-muted">Strengths</div><ul className="list-disc pl-5">{(fb ?? prev).strengths.map((s: string) => <li key={s}>{s}</li>)}</ul></div>
              <div><div className="mb-1 text-xs text-muted">Improve</div><ul className="list-disc pl-5">{(fb ?? prev).improvements.map((s: string) => <li key={s}>{s}</li>)}</ul></div>
            </div>
            {(fb ?? prev).improvedAnswer && <div className="mt-3 rounded-lg border border-line bg-panel-2 p-3 text-sm whitespace-pre-wrap"><div className="mb-1 text-xs text-muted">Improved answer</div>{(fb ?? prev).improvedAnswer}</div>}
            {!fb && prev && <div className="mt-3 text-xs text-muted">Your previous answer: {prev.answer}</div>}
          </Card>
        )}
        <Card title="Key points a strong answer covers">
          <ul className="list-disc pl-5 text-sm">{q.keyPoints.map((k: string) => <li key={k}>{k}</li>)}</ul>
        </Card>
      </div>
    </div>
  );
}

function Prep() {
  const preps = useApi<any[]>(['preps'], '/interviews/preps');
  const topics = useApi<string[]>(['interview-topics'], '/interviews/topics');
  const weak = useApi<any[]>(['weak-areas'], '/interviews/weak-areas');
  const jobs = useApi<any>(['jobs', 'prep'], '/jobs?limit=50&sort=score');
  const [sel, setSel] = useState<string | null>(null);
  const [f, setF] = useState<{ jobId: string; topics: string[]; count: number }>({ jobId: '', topics: [], count: 12 });
  const create = useAction(() => api('/interviews/preps', { body: { jobId: f.jobId || null, topics: f.topics, count: f.count } }), { success: (r: any) => `Prepared ${r.questions.length} questions (${r.generatedBy})`, invalidate: [['preps']], onSuccess: (r: any) => setSel(r._id) });
  if (sel) return <><Button variant="ghost" className="mb-3" onClick={() => setSel(null)}>← All preparations</Button><Practice prepId={sel} /></>;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="New preparation">
        <div className="space-y-3">
          <Field label="For a job" hint="optional">
            <Select value={f.jobId} onChange={(e) => setF({ ...f, jobId: e.target.value })}>
              <option value="">General practice</option>
              {jobs.data?.items?.map((j: any) => <option key={j._id} value={j._id}>{j.title} @ {j.company ?? '?'}</option>)}
            </Select>
          </Field>
          <Field label="Topics">
            <div className="flex flex-wrap gap-1">
              {topics.data?.map((t) => <button key={t} onClick={() => setF({ ...f, topics: f.topics.includes(t) ? f.topics.filter((x) => x !== t) : [...f.topics, t] })} className={`rounded border px-1.5 py-0.5 text-xs ${f.topics.includes(t) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}>{t}</button>)}
            </div>
          </Field>
          <Field label="Questions"><Input type="number" min={3} max={40} value={f.count} onChange={(e) => setF({ ...f, count: Number(e.target.value) })} /></Field>
          <Button variant="primary" onClick={() => create.mutate(undefined)} loading={create.isPending}>Prepare</Button>
        </div>
      </Card>
      <Card title="Preparations">
        {preps.isLoading ? <Loading /> : preps.data?.length ? (
          <ul className="space-y-1 text-sm">{preps.data.map((p) => <li key={p._id}><button className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-panel-2" onClick={() => setSel(p._id)}>{p.title}<div className="text-xs text-muted">{p.questions.length} questions · {p.answers?.length ?? 0} answered · {fmtDate(p.createdAt)}</div></button></li>)}</ul>
        ) : <p className="text-sm text-muted">None yet.</p>}
      </Card>
      <Card title="Weak areas">
        {weak.data?.length ? <ul className="space-y-1 text-sm">{weak.data.map((w) => <li key={w.topic} className="flex justify-between"><span>{w.topic}</span><Badge tone={w.avgScore >= 7 ? 'green' : w.avgScore >= 4 ? 'amber' : 'red'}>{w.avgScore}/10 · {w.answered}</Badge></li>)}</ul> : <p className="text-sm text-muted">Answer practice questions to see weak areas.</p>}
      </Card>
    </div>
  );
}

const SENT_LABEL: Record<string, string> = { thank_you: 'Thank-you', interview_follow_up: 'Follow-up', interview_confirm: 'Confirmation', interview_reschedule: 'Request to move' };

/** What to write around this interview, and what you already sent. */
function InterviewMessages({ i }: { i: any }) {
  if (!i.scheduledAt || i.outcome === 'cancelled') return null;
  const past = new Date(i.scheduledAt) < new Date();
  const did = (t: string) => i.sent?.some((m: any) => m.type === t);
  const actions = (past ? [['thank_you', 'Thank-you note'], ['interview_follow_up', 'Ask for news']] : [['interview_confirm', 'Confirm'], ['interview_reschedule', 'Ask to move']]).filter(([t]) => !did(t));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {i.sent?.map((m: any, k: number) => <span key={k} className="text-muted">{SENT_LABEL[m.type] ?? 'Message'} sent {fmtDate(m.at)}</span>)}
      {actions.map(([t, label]) => <Link key={t} href={`/messages?type=${t}&interviewId=${i._id}`} className="text-brand-2">{label}</Link>)}
    </div>
  );
}

function Schedule() {
  const params = useSearchParams();
  const list = useApi<any[]>(['interviews'], '/interviews');
  const apps = useApi<any>(['apps', 'interview-select'], '/applications?limit=100');
  const [open, setOpen] = useState(!!params.get('applicationId'));
  const [f, setF] = useState({ applicationId: params.get('applicationId') ?? '', type: 'technical', scheduledAt: '', durationMinutes: 60, meetingUrl: '', interviewers: '', notes: '' });
  const inv = [['interviews'], ['dashboard'], ['app-board']];
  const create = useAction(() => api('/interviews', { body: { ...f, applicationId: f.applicationId || null, scheduledAt: f.scheduledAt ? new Date(f.scheduledAt).toISOString() : null, meetingUrl: f.meetingUrl || null } }), { success: 'Interview scheduled', invalidate: inv, onSuccess: () => setOpen(false) });
  const outcome = useAction(({ id, outcome }: { id: string; outcome: string }) => api(`/interviews/${id}`, { method: 'PATCH', body: { outcome } }), { invalidate: inv });
  return (
    <>
      <Card title="Interviews" actions={<Button size="sm" variant="primary" onClick={() => setOpen(true)}><Plus className="size-3.5" /> Schedule</Button>}>
        {list.data?.length ? (
          <ul className="divide-y divide-line">
            {list.data.map((i) => (
              <li key={i._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-64">
                  <div className="font-medium">{[i.title, i.company].filter(Boolean).join(' at ') || 'Interview'}</div>
                  <div className="text-xs text-muted">{fmtDateTime(i.scheduledAt)} · {i.type}{i.interviewers ? ` · with ${i.interviewers}` : ''}{i.meetingUrl && <a className="ml-2 text-brand-2" href={i.meetingUrl} target="_blank" rel="noopener noreferrer">join ↗</a>}</div>
                </div>
                <InterviewMessages i={i} />
                <Select aria-label="Outcome" className="h-8 w-32 text-xs" value={i.outcome} onChange={(e) => outcome.mutate({ id: i._id, outcome: e.target.value })}>{['pending', 'passed', 'failed', 'cancelled'].map((o) => <option key={o}>{o}</option>)}</Select>
              </li>
            ))}
          </ul>
        ) : <Empty title="No interviews scheduled" body="Schedule one from an application; it moves the application to Interview." />}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Schedule interview">
        <div className="space-y-3">
          <Field label="Application">
            <Select value={f.applicationId} onChange={(e) => setF({ ...f, applicationId: e.target.value })}>
              <option value="">—</option>
              {apps.data?.items?.map((a: any) => <option key={a._id} value={a._id}>{a.title} @ {a.company}</option>)}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{INTERVIEW_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
            <Field label="When (IST)"><Input type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></Field>
            <Field label="Duration (min)"><Input type="number" value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: Number(e.target.value) })} /></Field>
            <Field label="Meeting link"><Input value={f.meetingUrl} onChange={(e) => setF({ ...f, meetingUrl: e.target.value })} /></Field>
          </div>
          <Field label="Interviewers"><Input value={f.interviewers} onChange={(e) => setF({ ...f, interviewers: e.target.value })} /></Field>
          <Field label="Notes"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <div className="flex justify-end"><Button variant="primary" disabled={!f.scheduledAt} onClick={() => create.mutate(undefined)} loading={create.isPending}>Save</Button></div>
        </div>
      </Modal>
    </>
  );
}

function InterviewsInner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<'prep' | 'schedule'>(params.get('applicationId') ? 'schedule' : 'prep');
  return (
    <>
      <PageHeader title="Interview Prep" subtitle="A curated question bank works offline; job-specific questions and coaching use your local AI model when configured." actions={<Tabs value={tab} onChange={setTab} items={[{ value: 'prep', label: 'Practice' }, { value: 'schedule', label: 'Scheduled interviews' }]} />} />
      {tab === 'prep' ? <Prep /> : <Schedule />}
    </>
  );
}

export default function InterviewsPage() {
  return (
    <Suspense>
      <InterviewsInner />
    </Suspense>
  );
}
