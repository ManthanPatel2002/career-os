'use client';

import { Check, CircleHelp, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, ErrorBox, LinkButton, Loading, Notice } from '@/components/ui';
import { useApi } from '@/lib/hooks';

interface Signal { key: string; label: string; state: 'good' | 'unknown' | 'warn'; detail: string; quotes?: string[] }
interface Requirement { kind: string; name: string; need: 'required' | 'preferred'; state: 'yes' | 'unconfirmed' | 'unlisted' | 'no'; evidence: string; ref: string | null }
export interface Insights {
  quality: { signals: Signal[]; good: number; warnings: number };
  facts: Array<{ topic: 'team' | 'growth' | 'stability' | 'apply'; quote: string }>;
  achievements: Array<{ id: string; title: string; skills: string[] }>;
  questions: string[];
  strategy: { headline: string; steps: Array<{ text: string; href?: string }> };
  requirements: Requirement[];
  resume: { id: string; name: string; status: string; forThisJob: boolean; found: string[]; missing: string[]; total: number; pct: number | null } | null;
  apply: { url: string | null; email: string | null; from: string | null };
}

const MARK = {
  good: { icon: Check, tone: 'bg-brand-soft text-ok' },
  warn: { icon: X, tone: 'bg-warn-soft text-warn' },
  open: { icon: CircleHelp, tone: 'bg-line-soft text-muted' },
  part: { icon: Minus, tone: 'bg-warn-soft text-warn' },
} as const;
/** A small round sign. The word for it is read out, so the colour never stands alone. */
function Mark({ kind, word }: { kind: keyof typeof MARK; word: string }) {
  const m = MARK[kind];
  return <span className={`grid size-5.5 shrink-0 place-items-center rounded-full ${m.tone}`} title={word}><m.icon className="size-3.5" strokeWidth={2.5} aria-hidden /><span className="sr-only">{word}: </span></span>;
}

const TOPIC = { team: 'Team', growth: 'Growth', stability: 'Company and contract', apply: 'How to apply' } as const;

export const useInsights = (jobId: string) => useApi<Insights>(['job', jobId, 'insights'], `/job-matches/${jobId}/insights`);

function List({ title, tone, items, none }: { title: string; tone: string; items: string[]; none: string }) {
  return (
    <div className="min-w-0">
      <h3 className={`mb-1 font-sans text-[13px] font-semibold ${tone}`}>{title}</h3>
      {items.length ? <ul className="space-y-1 text-sm">{items.map((x) => <li key={x} className="break-words">{x}</li>)}</ul> : <p className="text-sm text-muted">{none}</p>}
    </div>
  );
}

/** The score, part by part, with the reasons for and against and what to ask. */
export function ScoreBreakdown({ jobId, match, actions }: { jobId: string; match: any; actions?: React.ReactNode }) {
  const q = useInsights(jobId);
  if (!match) return <Card title="Score breakdown"><p className="text-sm text-muted">Not scored yet. A match needs skills on your profile and a description of the job.</p></Card>;
  const r = match.result;
  const against = [...new Set<string>([...(r.reasonsNotToApply ?? []), ...(r.concerns ?? [])])];
  return (
    <Card title={match.score == null ? 'What is known about the fit' : `Why ${Math.round(match.score)}%: score breakdown`} actions={<>{actions}<Link href="/settings?tab=matching" className="text-[13px] font-semibold text-brand-2 hover:underline">Edit weights</Link></>}>
      <p className="-mt-2 mb-4 text-[13px] text-muted">{match.score == null ? 'The post says too little for a match number. These parts could be compared.' : 'How well this job fits your confirmed records. It is not a chance of being hired.'}</p>
      <ul className="space-y-2.5">
        {r.factors.map((f: any) => {
          const pct = Math.round(f.score * 100);
          return (
            <li key={f.key} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 text-[13px] sm:grid-cols-[11.5rem_1fr_3rem]" title={f.detail}>
              <span className="font-medium">{f.label} <span className="font-normal text-muted">· {Math.round(f.weight)}%</span></span>
              <span className="order-last col-span-2 h-2 overflow-hidden rounded-full bg-line-soft sm:order-none sm:col-span-1"><span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></span>
              <span className="text-right font-bold tabular-nums">{pct}%</span>
              <span className="col-span-2 text-xs text-muted sm:col-span-1 sm:col-start-2">{f.detail}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-5 grid gap-5 md:grid-cols-3">
        <List title="Why it matches" tone="text-ok" items={r.reasonsToApply ?? []} none="Nothing stands out." />
        <List title="Why it may not" tone="text-warn" items={against} none="Nothing found." />
        <List title="Ask them" tone="text-info" items={(q.data?.questions ?? []).slice(0, 4)} none={q.isLoading ? 'Loading' : 'The post answers the usual questions.'} />
      </div>
      {match.narrative && <div className="mt-4 whitespace-pre-wrap rounded-btn bg-panel-2 p-3.5 text-sm"><div className="mb-1 text-xs text-muted">Written by AI. It does not change the score.</div>{match.narrative}</div>}
    </Card>
  );
}

const MET = { yes: ['good', 'Met'], unconfirmed: ['part', 'Not confirmed'], unlisted: ['part', 'In your work, not in your skills'], no: ['warn', 'Not met'] } as const;

/** Each thing the post asks for, next to what your records show. */
export function Requirements({ jobId }: { jobId: string }) {
  const q = useInsights(jobId);
  if (q.isLoading) return <Loading rows={4} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const rows = q.data!.requirements;
  if (!rows.some((r) => r.kind !== 'place')) return <Card title="Requirements and your profile"><p className="text-sm text-muted">No clear requirement was found in this post. Read the description yourself before you decide.</p></Card>;
  return (
    <Card title="Requirements and your profile">
      <p className="-mt-2 mb-3 text-[13px] text-muted">Read from the job description and compared with your career records.</p>
      <ul>
        {rows.map((r) => {
          const [mark, word] = MET[r.state];
          return (
            <li key={`${r.kind}${r.name}`} className="flex items-center gap-3 py-1.75 text-sm">
              <Mark kind={mark} word={word} />
              <span className="min-w-0 flex-1 break-words">{r.name}{r.need === 'preferred' && <span className="text-muted"> (nice to have)</span>}</span>
              <span className="max-w-[45%] text-right text-[13px] text-muted" title={r.ref ?? undefined}>{r.state === 'unlisted' ? <Link href="/skills" className="text-brand-2 hover:underline">{r.evidence}. Add it to your skills</Link> : r.evidence}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** A suggested approach and your achievements that fit. It never sends anything. */
export function JobApproach({ jobId }: { jobId: string }) {
  const q = useInsights(jobId);
  if (!q.data) return null;
  const { achievements, strategy } = q.data;
  return (
    <Card title="How to approach this job">
      <p className="text-sm font-medium">{strategy.headline}</p>
      {strategy.steps.length > 0 && <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{strategy.steps.map((s) => <li key={s.text}>{s.href ? <Link href={s.href} className="text-brand-2 hover:underline">{s.text}</Link> : s.text}</li>)}</ol>}
      {achievements.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 text-[13px] font-semibold text-muted">Your achievements that fit</div>
          <ul className="space-y-1 text-sm">{achievements.map((a) => <li key={a.id}><Link href="/evidence" className="hover:text-brand-2">{a.title}</Link> <span className="text-xs text-muted">{a.skills.join(', ')}</span></li>)}</ul>
        </div>
      )}
    </Card>
  );
}

/** How complete and checkable the listing is. Signs to look at, not a verdict on the employer. */
export function ListingQuality({ jobId, quotes = true }: { jobId: string; /** Off where the risk card beside it already quotes the sentences. */ quotes?: boolean }) {
  const q = useInsights(jobId);
  if (!q.data) return null;
  const { quality } = q.data;
  return (
    <Card title="Listing quality" actions={<Badge tone={quality.warnings ? 'amber' : 'default'}>{quality.warnings ? `${quality.warnings} to check` : `${quality.good} of ${quality.signals.length} fine`}</Badge>}>
      <p className="-mt-2 text-[13px] text-muted">Signs only. No employer is called fraudulent here.</p>
      <ul className="mt-2">
        {quality.signals.map((s) => (
          <li key={s.key} className="flex items-start gap-3 border-t border-line py-2.5 text-sm">
            <Mark kind={s.state === 'good' ? 'good' : s.state === 'warn' ? 'part' : 'open'} word={s.state === 'good' ? 'Fine' : s.state === 'warn' ? 'Check this' : 'Not known'} />
            <div className="min-w-0">
              <span className="font-medium">{s.label}</span>
              <p className="text-[13px] text-muted">{s.detail}</p>
              {quotes && s.quotes?.map((x) => <blockquote key={x} className="mt-1 border-l-2 border-warn/50 pl-2 text-[13px]">{x}</blockquote>)}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The resume that would go with this job, and which of the post's skills it names. */
export function ResumeToSend({ jobId, onTailor, tailoring }: { jobId: string; onTailor: React.ReactNode; tailoring?: boolean }) {
  const q = useInsights(jobId);
  if (!q.data) return null;
  const r = q.data.resume;
  return (
    <Card title="Resume to send" actions={onTailor}>
      {!r ? <p className="text-sm text-muted">You have no resume version yet. {tailoring ? '' : 'Tailor one for this job, or make one in the resume studio.'}</p> : (
        <>
          <Link href={`/resume-studio?version=${r.id}`} className="break-words text-sm font-semibold hover:text-brand-2">{r.name}</Link>
          <p className="mt-0.5 text-[13px] text-muted">{r.forThisJob ? 'Made for this job' : 'Your general version'} · {r.status === 'approved' ? 'approved' : 'draft, not approved yet'}</p>
          {r.pct != null && (
            <>
              <p className="mt-2.5 text-[13px]"><b>Keyword match {r.pct}%</b> <span className="text-muted">· {r.found.length} of {r.total} skills from the post are written in it</span></p>
              {r.missing.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{r.missing.slice(0, 8).map((s) => <Badge key={s} tone="amber" title="Named in the post, not written in this resume">{s}</Badge>)}</div>}
              {r.missing.length > 0 && <p className="mt-1.5 text-xs text-muted">Add a word only if it is true for you.</p>}
            </>
          )}
        </>
      )}
    </Card>
  );
}

/** Who can be reached about this job, from your contacts and from the post itself. */
export function WhoToContact({ job, children }: { job: any; children?: React.ReactNode }) {
  const q = useInsights(job._id);
  const a = q.data?.apply;
  const link = (type: string, person?: string) => `/messages?type=${type}&jobId=${job._id}${person ? `&recruiterId=${person}` : ''}`;
  const people: any[] = job.recruiters ?? [];
  const closed = ['expired', 'closed'].includes(job.status);
  return (
    <Card title="Who to contact">
      {people.map((p) => (
        <div key={p._id} className="mb-3 text-sm">
          <Link href={`/recruiters/${p._id}`} className="font-semibold hover:text-brand-2">{p.name}</Link>
          <p className="text-[13px] text-muted">{[p.role, 'in your contacts'].filter(Boolean).join(' · ')}</p>
          <div className="mt-2 flex flex-wrap gap-2">{p.email && <LinkButton size="sm" href={link('recruiter_email', p._id)}>Email</LinkButton>}<LinkButton size="sm" href={link('linkedin_recruiter', p._id)}>LinkedIn message</LinkButton></div>
        </div>
      ))}
      {job.authorName && <p className="mb-2 text-sm">Posted by <b>{job.authorName}</b></p>}
      {a?.email ? <p className="mb-3 break-all text-[13px] text-muted">{a.email}, {a.from === 'contact' ? 'given as the contact' : 'written in the job post'}</p> : !people.length && <p className="mb-3 text-[13px] text-muted">The post names no person or address. CareerOS does not guess one.</p>}
      <div className="flex flex-wrap gap-2">
        {!people.length && a?.email && <LinkButton size="sm" href={link('recruiter_email')}>Email</LinkButton>}
        {!people.length && <LinkButton size="sm" href={link('hiring_manager')}>Write a message</LinkButton>}
        {a?.url && !closed && <LinkButton size="sm" external href={a.url} rel="noopener noreferrer nofollow">Apply on {job.sourceLabel ?? job.source}</LinkButton>}
      </div>
      {children}
    </Card>
  );
}

/** Sentences about the team, growth, the company and applying, quoted from the post. */
export function EmployerWords({ jobId }: { jobId: string }) {
  const facts = useInsights(jobId).data?.facts ?? [];
  const topics = (Object.keys(TOPIC) as Array<keyof typeof TOPIC>).filter((t) => facts.some((f) => f.topic === t));
  if (!topics.length) return null;
  return (
    <Card title="In the employer’s words">
      <div className="grid gap-4 md:grid-cols-2">
        {topics.map((t) => (
          <div key={t}>
            <div className="mb-1 text-[13px] font-semibold text-muted">{TOPIC[t]}</div>
            {facts.filter((f) => f.topic === t).map((f) => <blockquote key={f.quote} className="mb-1 border-l-2 border-line pl-2 text-sm">{f.quote}</blockquote>)}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Quoted from the post and not checked.</p>
    </Card>
  );
}

/** Warnings about the text of a listing itself. */
export function InjectionWarning({ show }: { show: boolean }) {
  return show ? <div className="mb-3"><Notice tone="red">This listing contains text that reads like an instruction. AI features treat it strictly as data.</Notice></div> : null;
}
