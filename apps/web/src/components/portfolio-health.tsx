'use client';

import { CircleCheck, CircleDashed, CircleHelp, CircleMinus } from 'lucide-react';
import Link from 'next/link';
import { useApi } from '@/lib/hooks';
import { Badge, Card, Empty, ErrorBox, Loading, Progress } from './ui';

const LINK = 'text-brand-2 hover:underline';
const STATE = {
  ok: { icon: CircleCheck, label: 'Good', tone: 'text-ok' },
  part: { icon: CircleDashed, label: 'Partly', tone: 'text-warn' },
  missing: { icon: CircleMinus, label: 'Missing', tone: 'text-accent' },
  unknown: { icon: CircleHelp, label: 'Not checked', tone: 'text-muted' },
  na: { icon: CircleHelp, label: 'Does not apply', tone: 'text-muted' },
} as const;

export function PortfolioHealthCard() {
  const q = useApi<any>(['portfolio-items', 'health'], '/portfolio/health');
  if (q.isError) return <Card title="Portfolio health"><ErrorBox error={q.error} retry={() => q.refetch()} /></Card>;
  if (!q.data) return <Card title="Portfolio health"><Loading /></Card>;
  const h = q.data;
  if (!h.projects.length) return <Card title="Portfolio health"><Empty title="Nothing to check yet" body={<>Confirm a project in <Link href="/profile?tab=edit" className="underline">Career profile</Link> or sync <Link href="/portfolio?settings=github" className="underline">GitHub</Link>.</>} /></Card>;
  return (
    <Card title="Portfolio health">
      <div className="space-y-4">
        {h.score != null && <div className="max-w-md"><Progress pct={h.score} label="Portfolio health" /></div>}
        <p className="text-xs text-muted">
          How well {h.basis === 'portfolio' ? 'the projects in your portfolio' : 'your confirmed projects'} are presented. It says nothing about your ability, and repository activity is not proof of employment. A check that could not be made is left out.
          {h.demandPosts > 0 && <> Relevance is measured against {h.demandPosts} saved posts for your target roles.</>}
        </p>
        {h.todo.length > 0 && <div><h3 className="mb-1 text-sm font-medium">What would help most</h3><ol className="list-decimal space-y-1.5 pl-5 text-sm">{h.todo.slice(0, 5).map((t: any, i: number) => <li key={i}>{t.todo}<span className="block text-xs text-muted">{t.projects.join(', ')}</span></li>)}</ol></div>}
        <ul className="space-y-2">{h.projects.map((p: any) => (
          <li key={p.id} className="rounded-lg border border-line bg-panel-2">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-3 text-sm"><span className="min-w-0 break-words font-medium">{p.title}</span><span className="text-xs text-muted">{p.score == null ? 'not checked' : `${p.score}%, ${p.checked} of ${p.checks.filter((c: any) => c.state !== 'na').length} checks made`}</span></summary>
              <div className="space-y-3 border-t border-line p-3 text-sm">
                <ul className="space-y-2">{p.checks.map((c: any) => { const s = STATE[c.state as keyof typeof STATE] ?? STATE.unknown; const Icon = s.icon; return <li key={c.key} className="flex items-start gap-2"><Icon className={`mt-0.5 size-4 shrink-0 ${s.tone}`} aria-hidden /><span className="min-w-0"><span className="font-medium">{c.label}</span> <span className="text-xs text-muted">{s.label}</span><span className="block text-xs text-muted">{c.detail}</span>{c.todo && <span className="block text-xs">{c.todo}</span>}</span></li>; })}</ul>
                {p.notes.map((n: string) => <p key={n} className="text-xs text-warn">{n}</p>)}
                {p.contributions && <p className="text-xs text-muted">{p.contributions.mine} of {p.contributions.total} commits in {p.fullName} are yours{p.contributions.contributors > 1 && ` (${p.contributions.contributors} contributors)`}. This is activity in a repository, not a job.</p>}
                <div className="flex flex-wrap gap-3 text-xs">
                  {p.projectId && <Link className={LINK} href={`/resume-studio?tab=texts&type=case_study&subject=${p.projectId}`}>Write a case study</Link>}
                  {p.repoId && <Link className={LINK} href={`/resume-studio?tab=texts&type=readme&subject=${p.repoId}`}>Improve the README</Link>}
                </div>
              </div>
            </details>
          </li>
        ))}</ul>
        {h.notRead > 0 && <p className="text-xs text-muted">{h.notRead} {h.notRead === 1 ? 'repository was' : 'repositories were'} never read in detail. <Link className={LINK} href="/portfolio?settings=github">Sync GitHub</Link> to check documentation, tests and set-up files.</p>}
        {h.others.length > 0 && <details className="text-xs text-muted"><summary className="cursor-pointer">Confirmed projects that are not in your portfolio ({h.others.length})</summary><p className="mt-1">{h.others.map((o: any) => o.title).join(', ')}</p></details>}
      </div>
    </Card>
  );
}

/** For one job: your projects that share skills with the post. */
export function ProjectsForJob({ jobId }: { jobId: string }) {
  const q = useApi<any>(['portfolio-items', 'for-job', jobId], `/portfolio/for-job/${jobId}`);
  if (!q.data || !q.data.asked) return null;
  return (
    <Card title="Projects worth showing">
      {q.data.projects.length ? (
        <ul className="space-y-3 text-sm">{q.data.projects.map((p: any) => (
          <li key={p.id}>
            <span className="font-medium">{p.title}</span>{p.results > 0 && <span className="text-xs text-muted"> · {p.results} recorded {p.results === 1 ? 'result' : 'results'}</span>}
            <span className="mt-1 flex flex-wrap gap-1">{p.required.map((s: string) => <Badge key={s} tone="brand">{s}</Badge>)}{p.preferred.map((s: string) => <Badge key={s}>{s}</Badge>)}</span>
            <span className="mt-1 flex flex-wrap gap-3 text-xs">{p.liveUrl && <a className={LINK} href={p.liveUrl} target="_blank" rel="noopener noreferrer">Open it</a>}{p.repo && <a className={LINK} href={`https://github.com/${p.repo}`} target="_blank" rel="noopener noreferrer">{p.repo}</a>}{p.projectId && <Link className={LINK} href={`/resume-studio?tab=texts&type=case_study&subject=${p.projectId}`}>Write a case study</Link>}</span>
          </li>
        ))}</ul>
      ) : <p className="text-sm text-muted">None of your confirmed projects shares a skill with this post.</p>}
      <p className="mt-3 text-xs text-muted">Chosen by the skills they share with the post; highlighted ones are required.</p>
    </Card>
  );
}
