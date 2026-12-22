'use client';

import { Trash2, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { MOCK_LEVELS, fmtDate, type MockLevel } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { VoiceInput } from './voice-input';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Notice, Progress, Select, Tabs, Textarea, cn } from './ui';

export const scoreTone = (n: number) => (n >= 7 ? 'green' : n >= 4 ? 'amber' : 'red') as 'green' | 'amber' | 'red';
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const CATEGORY: Record<string, string> = { technical: 'Technical', system_design: 'Design', coding: 'Coding', hr: 'General', behavioral: 'Experience', project: 'Your project', case: 'Work example' };

/** Reads the question with the voice built into the browser. Nothing is recorded and nothing leaves the computer. */
function ReadAloud({ text }: { text: string }) {
  const [can, setCan] = useState(false);
  useEffect(() => { setCan('speechSynthesis' in window); return () => window.speechSynthesis?.cancel(); }, [text]);
  if (!can) return null;
  return <Button size="sm" variant="ghost" onClick={() => { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(text)); }}><Volume2 className="size-3.5" /> Read aloud</Button>;
}

const WORD = (n: number): [string, 'green' | 'amber' | 'default'] => (n >= 3 ? ['Good', 'green'] : n >= 2 ? ['Fair', 'default'] : ['Add detail', 'amber']);
function Rubric({ rows, labels }: { rows: Array<{ key: string; score: number; why?: string }>; labels: Record<string, string> }) {
  return (
    <ul className="divide-y divide-line-soft text-sm">
      {rows.map((r) => (
        <li key={r.key} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
          <span className="min-w-0"><span className="block">{labels[r.key] ?? r.key}</span>{r.why && <span className="block text-xs text-muted">{r.why}</span>}</span>
          <span className="flex shrink-0 items-center gap-2"><span className="text-xs text-muted tabular-nums">{r.score} of 4</span><Badge tone={WORD(r.score)[1]}>{WORD(r.score)[0]}</Badge></span>
        </li>
      ))}
    </ul>
  );
}

function Feedback({ a, tries, labels, keyPoints }: { a: any; tries: any[]; labels: Record<string, string>; keyPoints: string[] }) {
  return (
    <Card title={`Feedback: ${a.score} of 10`}>
      <p className="-mt-2 mb-3 text-xs text-muted">Practice guidance from a rubric, not a prediction of any hiring decision. By {a.feedbackBy?.startsWith('llm:') ? 'your AI provider' : 'fixed rules'}.</p>
      {a.rubric?.length > 0 && <Rubric rows={a.rubric} labels={labels} />}
      <div className="mt-3 space-y-3 text-[13px]">
        {(a.improvements?.length > 0 || a.strengths?.length > 0) && (
          <div className="space-y-2 rounded-btn bg-panel-2 p-3 leading-relaxed">
            {a.improvements?.length > 0 && <div><div className="font-semibold">Next time</div><ul className="list-disc space-y-0.5 pl-4.5">{a.improvements.map((x: string) => <li key={x}>{x}</li>)}</ul></div>}
            {a.strengths?.length > 0 && <div><div className="font-semibold">Good</div><ul className="list-disc space-y-0.5 pl-4.5">{a.strengths.map((x: string) => <li key={x}>{x}</li>)}</ul></div>}
          </div>
        )}
        {keyPoints.length > 0 && <div><div className="font-semibold">What a strong answer covers</div><ul className="list-disc space-y-0.5 pl-4.5">{keyPoints.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      </div>
      {a.improvedAnswer && <div className="mt-4 whitespace-pre-wrap rounded-btn border border-line bg-panel-2 p-3 text-sm"><div className="mb-1 text-xs text-muted">A stronger version, from your own facts</div>{a.improvedAnswer}</div>}
      {a.note && <div className="mt-3"><Notice tone="amber">{a.note}</Notice></div>}
      <details className="mt-3 text-sm"><summary className="cursor-pointer text-xs text-soft">{tries.length === 1 ? 'Your answer' : `Your ${tries.length} tries`}</summary><ol className="mt-2 space-y-2">{tries.map((t, i) => <li key={i} className="rounded-btn border border-line p-2"><div className="text-xs text-muted">{fmtDate(t.answeredAt)}: {t.score} of 10{t.seconds ? `, ${clock(t.seconds)} min` : ''}</div><p className="whitespace-pre-wrap break-words">{t.answer}</p></li>)}</ol></details>
    </Card>
  );
}

function Summary({ p }: { p: any }) {
  const s = p.summary;
  return (
    <Card title={`Result: ${s.score} of 10 over ${s.answered} of ${s.of} questions`}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Rubric rows={s.rubric.map((r: any) => ({ key: r.key, score: r.average }))} labels={p.rubricLabels} />
        <div className="space-y-3 text-sm">
          {s.advice.length > 0 && <div><div className="mb-1 text-xs text-muted">Work on this first</div><ol className="list-decimal space-y-1 pl-5">{s.advice.map((a: string) => <li key={a}>{a}</li>)}</ol></div>}
          <div><div className="mb-1 text-xs text-muted">By topic, weakest first</div><ul className="space-y-1">{s.topics.map((t: any) => <li key={t.topic} className="flex justify-between"><span>{t.topic}</span><Badge tone={scoreTone(t.score)}>{t.score}</Badge></li>)}</ul></div>
        </div>
      </div>
      <p className="mt-4 text-xs text-muted">This scores how the answers are built, by fixed points. It does not check every fact, and it says nothing about how an interview will go.</p>
    </Card>
  );
}

/** One round. In practice mode you may look around; a mock round shows one question at a time and keeps the key points back. */
export function Round({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useApi<any>(['prep', id], `/interviews/preps/${id}`);
  const [at, setAt] = useState<number | null>(null);
  const [answer, setAnswer] = useState('');
  const [again, setAgain] = useState(false);
  const [started, setStarted] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const inv = [['prep', id], ['preps'], ['weak-areas'], ['interview']];
  const p = q.data;
  const last = (i: number) => p?.answers?.filter((a: any) => a.questionIndex === i).at(-1);
  const next = p ? p.questions.findIndex((_: any, i: number) => !last(i)) : 0;
  const i = at ?? (next < 0 ? 0 : next);
  const submit = useAction(() => api(`/interviews/preps/${id}/answers`, { body: { questionIndex: i, answer, seconds: Math.round((Date.now() - started) / 1000) } }), { invalidate: inv, onSuccess: () => { setAt(i); setAgain(false); setAnswer(''); } });
  const finish = useAction(() => api(`/interviews/preps/${id}/finish`, { method: 'POST' }), { invalidate: inv });
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (q.isLoading) return <Loading rows={5} />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const mock = p.mode === 'mock' && !p.finishedAt;
  const x = p.questions[i];
  const done = last(i);
  const writing = !p.finishedAt && (!done || again);
  const go = (k: number) => { setAt(k); setAnswer(''); setAgain(false); setStarted(Date.now()); };
  const answered = p.summary.answered;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack}>← Back</Button>
        <div className="flex items-center gap-3 text-sm text-muted">{p.title}{!p.finishedAt && <Button size="sm" disabled={!answered} loading={finish.isPending} onClick={() => finish.mutate(undefined)}>Finish and see the result</Button>}</div>
      </div>
      {p.finishedAt && <Summary p={p} />}
      {mock && <Progress pct={Math.round((answered / p.questions.length) * 100)} label="Questions answered" />}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Question" className="min-w-0 rounded-card border border-line bg-panel p-5.5">
          <div className="flex flex-wrap items-center gap-2"><Badge>{CATEGORY[x.category] ?? x.category}</Badge><Badge>{x.topic}</Badge>{x.difficulty && <Badge>{x.difficulty.charAt(0).toUpperCase() + x.difficulty.slice(1)}</Badge>}<span className="ml-auto text-[13px] text-muted">Question {i + 1} of {p.questions.length}</span></div>
          <h2 className="mt-3.5 break-words text-[19px] font-bold leading-snug">{x.question}</h2>
          <div className="mt-1.5 -ml-2"><ReadAloud text={x.question} /></div>
          {writing ? (
            <div className="mt-2">
              <Field label="Your answer"><Textarea rows={8} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Say it out loud first, then write what you said." /></Field>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                {i < p.questions.length - 1 && <Button onClick={() => go(i + 1)}>Skip</Button>}
                <VoiceInput key={i} onText={(t) => setAnswer((v) => [v.trimEnd(), t].filter(Boolean).join(' '))} />
                <span className="text-xs text-muted" aria-label="Time on this question">{clock(Math.max(0, Math.round((now - started) / 1000)))} · {answer.trim() ? answer.trim().split(/\s+/).length : 0} words</span>
                <Button variant="primary" className="ml-auto" onClick={() => submit.mutate(undefined)} disabled={!answer.trim()} loading={submit.isPending}>Get feedback</Button>
              </div>
            </div>
          ) : done && !p.finishedAt && (
            <div className="mt-3 flex flex-wrap gap-2">
              {next >= 0 && <Button variant="primary" onClick={() => go(next)}>Next question</Button>}
              <Button onClick={() => { setAgain(true); setStarted(Date.now()); }}>Try again</Button>
            </div>
          )}
          {!mock && !done && x.keyPoints.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer text-xs text-soft">Show what a strong answer covers</summary><ul className="mt-1 list-disc pl-5">{x.keyPoints.map((k: string) => <li key={k}>{k}</li>)}</ul></details>}
        </section>
        <div className="min-w-0 space-y-4">
          {done && !again ? <Feedback a={done} tries={p.answers.filter((a: any) => a.questionIndex === i)} labels={p.rubricLabels} keyPoints={x.keyPoints} /> : <Card title="Feedback"><p className="text-sm text-soft">It appears here after your answer. Practice guidance from a rubric, not a prediction of any hiring decision.</p></Card>}
          {!mock && (
            <Card title="Questions">
              <ol className="space-y-1 text-sm">
                {p.questions.map((y: any, k: number) => (
                  <li key={k}><button type="button" onClick={() => go(k)} aria-current={k === i} className={cn('w-full rounded-btn px-2 py-1.5 text-left', k === i ? 'bg-brand-soft text-brand-2' : 'hover:bg-panel-2')}><span className="line-clamp-2">{k + 1}. {y.question}</span><span className="mt-0.5 flex gap-1"><Badge>{CATEGORY[y.category] ?? y.category}</Badge>{last(k) && <Badge tone={scoreTone(last(k).score)}>{last(k).score}</Badge>}</span></button></li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

export function RoundList({ rounds, onOpen }: { rounds: any[]; onOpen: (id: string) => void }) {
  const remove = useAction((id: string) => api(`/interviews/preps/${id}`, { method: 'DELETE' }), { success: 'Round deleted', invalidate: [['preps'], ['weak-areas'], ['interview']] });
  return (
    <ul className="divide-y divide-line text-sm">
      {rounds.map((p) => (
        <li key={p._id} className="flex items-center gap-2 py-1.5">
          <button className="min-w-0 flex-1 rounded-lg px-2 py-1 text-left hover:bg-panel-2" onClick={() => onOpen(p._id)}>
            <div className="truncate">{p.title}</div>
            <div className="text-xs text-muted">{p.mode === 'mock' ? 'Mock interview' : 'Practice'}, {MOCK_LEVELS[p.difficulty as MockLevel]?.toLowerCase()} · {p.summary.answered} of {p.summary.of} answered · {fmtDate(p.createdAt)}</div>
          </button>
          {p.summary.answered > 0 && <Badge tone={scoreTone(p.summary.score)} title="Average of your last answers, out of 10">{p.summary.score}</Badge>}
          <Button size="sm" variant="ghost" aria-label={`Delete round ${p.title}`} onClick={() => confirm('Delete this round and its answers?') && remove.mutate(p._id)}><Trash2 className="size-3.5" /></Button>
        </li>
      ))}
    </ul>
  );
}

/** Start a round, for a job, an interview, or chosen topics. */
export function StartRound({ interviewId, jobId, onStart }: { interviewId?: string; /** Chosen on the page you came from. */ jobId?: string; onStart: (id: string) => void }) {
  const topics = useApi<string[]>(['interview-topics'], '/interviews/topics');
  const jobs = useApi<any>(['jobs', 'prep'], interviewId ? null : '/jobs?limit=50&sort=score');
  const chosen = useApi<any>(['job', jobId], jobId ? `/jobs/${jobId}` : null);
  const [f, setF] = useState<{ mode: 'mock' | 'practice'; jobId: string; topics: string[]; own: string; difficulty: MockLevel; count: number }>({ mode: 'mock', jobId: jobId ?? '', topics: [], own: '', difficulty: 'mixed', count: 8 });
  const start = useAction(() => api<any>('/interviews/preps', { body: { mode: f.mode, difficulty: f.difficulty, count: f.count, interviewId: interviewId ?? null, jobId: f.jobId || null, topics: [...f.topics, ...f.own.split(',').map((s) => s.trim()).filter(Boolean)] } }), { invalidate: [['preps'], ['interview']], onSuccess: (r) => onStart(r._id) });
  return (
    <div className="space-y-3">
      <Tabs value={f.mode} onChange={(mode) => setF({ ...f, mode })} items={[{ value: 'mock', label: 'Mock interview' }, { value: 'practice', label: 'Practice freely' }]} />
      <p className="text-xs text-muted">{f.mode === 'mock' ? 'One question at a time. You see what a strong answer covers after you have given yours.' : 'All questions at once, with their key points when you want them.'}</p>
      {!interviewId && <Field label="For a job" hint="optional"><Select value={f.jobId} onChange={(e) => setF({ ...f, jobId: e.target.value })}><option value="">From my own skills</option>{chosen.data && !jobs.data?.items?.some((j: any) => j._id === jobId) && <option value={jobId}>{chosen.data.title} @ {chosen.data.company}</option>}{jobs.data?.items?.map((j: any) => <option key={j._id} value={j._id}>{j.title} @ {j.company ?? '?'}</option>)}</Select></Field>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Difficulty"><Select value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value as MockLevel })}>{Object.entries(MOCK_LEVELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Questions"><Input type="number" min={3} max={40} value={f.count} onChange={(e) => setF({ ...f, count: Number(e.target.value) })} /></Field>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-muted">Only some topics{f.topics.length + (f.own ? 1 : 0) > 0 ? ' (chosen)' : ''}</summary>
        <div className="mt-2 space-y-2">
          <Input aria-label="Your own topics" placeholder="Any topic, for example Triage, Payroll" value={f.own} onChange={(e) => setF({ ...f, own: e.target.value })} />
          <div className="flex flex-wrap gap-1">{topics.data?.map((t) => <button key={t} type="button" aria-pressed={f.topics.includes(t)} onClick={() => setF({ ...f, topics: f.topics.includes(t) ? f.topics.filter((x) => x !== t) : [...f.topics, t] })} className={cn('rounded border px-1.5 py-0.5 text-xs', f.topics.includes(t) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted')}>{t}</button>)}</div>
        </div>
      </details>
      <Button variant="primary" disabled={f.count < 3 || f.count > 40} onClick={() => start.mutate(undefined)} loading={start.isPending}>Start</Button>
    </div>
  );
}
