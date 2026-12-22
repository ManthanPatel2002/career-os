'use client';

import { CheckCircle2, CircleAlert, CircleHelp } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, ErrorBox, Loading } from '@/components/ui';
import { useApi } from '@/lib/hooks';

interface Signal { key: string; label: string; state: 'good' | 'unknown' | 'warn'; detail: string; quotes?: string[] }
interface Insights {
  quality: { signals: Signal[]; good: number; warnings: number };
  facts: Array<{ topic: 'team' | 'growth' | 'stability' | 'apply'; quote: string }>;
  achievements: Array<{ id: string; title: string; skills: string[] }>;
  questions: string[];
  strategy: { headline: string; steps: Array<{ text: string; href?: string }> };
}

const STATE = {
  good: { icon: CheckCircle2, tone: 'text-ok', word: 'Fine' },
  unknown: { icon: CircleHelp, tone: 'text-muted', word: 'Not known' },
  warn: { icon: CircleAlert, tone: 'text-warn', word: 'Check this' },
} as const;
const TOPIC = { team: 'Team', growth: 'Growth', stability: 'Company and contract', apply: 'How to apply' } as const;

const useInsights = (jobId: string) => useApi<Insights>(['job', jobId, 'insights'], `/job-matches/${jobId}/insights`);

/** A suggested approach, your achievements that fit, and what to ask. */
export function JobApproach({ jobId }: { jobId: string }) {
  const q = useInsights(jobId);
  if (q.isLoading) return <Loading rows={3} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const { achievements, questions, strategy } = q.data!;
  return (
    <Card title="How to approach this job">
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <p className="text-sm font-medium">{strategy.headline}</p>
          {strategy.steps.length > 0 && <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{strategy.steps.map((s) => <li key={s.text}>{s.href ? <Link href={s.href} className="text-brand-2 hover:underline">{s.text}</Link> : s.text}</li>)}</ol>}
          {achievements.length > 0 && (
            <div className="mt-3">
              <div className="mb-1 text-xs font-medium text-muted">Your achievements that fit</div>
              <ul className="space-y-1 text-sm">{achievements.map((a) => <li key={a.id}><Link href="/evidence" className="hover:text-brand-2">{a.title}</Link> <span className="text-xs text-muted">{a.skills.join(', ')}</span></li>)}</ul>
            </div>
          )}
        </div>
        {questions.length > 0 && (
          <div>
            <h3 className="text-sm font-medium">Questions to clarify</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{questions.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        )}
      </div>
    </Card>
  );
}

/** How complete and checkable the listing is. A count, not a score. */
export function ListingQuality({ jobId }: { jobId: string }) {
  const q = useInsights(jobId);
  if (!q.data) return null;
  const { quality } = q.data;
  return (
    <Card title="Listing quality" actions={<Badge tone={quality.warnings ? 'amber' : 'default'}>{quality.warnings ? `${quality.warnings} to check` : `${quality.good} of ${quality.signals.length} fine`}</Badge>}>
      <ul className="space-y-2">
        {quality.signals.map((s) => {
          const st = STATE[s.state];
          return (
            <li key={s.key} className="flex items-start gap-2 text-sm">
              <st.icon className={`mt-0.5 size-4 shrink-0 ${st.tone}`} aria-hidden />
              <div className="min-w-0">
                <span className="font-medium">{s.label}</span> <span className="text-xs text-muted">{st.word}</span>
                <p className="text-xs text-muted">{s.detail}</p>
                {s.quotes?.map((x) => <blockquote key={x} className="mt-1 border-l-2 border-warn/50 pl-2 text-xs">{x}</blockquote>)}
              </div>
            </li>
          );
        })}
      </ul>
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
            <div className="mb-1 text-xs font-medium text-muted">{TOPIC[t]}</div>
            {facts.filter((f) => f.topic === t).map((f) => <blockquote key={f.quote} className="mb-1 border-l-2 border-line pl-2 text-sm">{f.quote}</blockquote>)}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Quoted from the post and not checked.</p>
    </Card>
  );
}
