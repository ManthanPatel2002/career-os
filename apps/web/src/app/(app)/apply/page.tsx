'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef } from 'react';
import { Badge, Card, Empty, ErrorBox, Loading, Notice, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

const STATUS: Record<string, { label: string; tone: 'green' | 'amber' | 'brand' | 'default' }> = {
  in_progress: { label: 'In progress', tone: 'brand' },
  awaiting_approval: { label: 'Awaiting your approval', tone: 'amber' },
  submitted: { label: 'Applied (confirmed)', tone: 'green' },
  abandoned: { label: 'Abandoned', tone: 'default' },
};

function Starter({ jobId }: { jobId: string }) {
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api<any>('/apply/sessions', { body: { jobId } })
      .then((s) => router.replace(`/apply/${s.id}`))
      .catch((e) => router.replace(`/apply?error=${encodeURIComponent(e.message)}`));
  }, [jobId, router]);
  return <Loading rows={4} />;
}

function ApplyList() {
  const params = useSearchParams();
  const jobId = params.get('jobId');
  const list = useApi<any[]>(['apply-sessions'], jobId ? null : '/apply/sessions');
  if (jobId) return <Starter jobId={jobId} />;
  return (
    <>
      <PageHeader title="Application Assistant" subtitle="Ten steps per job: check it is open, see the evidence, tailor documents, validate, then apply by the best honest method. CareerOS never submits a form for you." />
      {params.get('error') && <Notice tone="red">{params.get('error')}</Notice>}
      {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !list.data?.length ? (
        <Empty title="No applications in progress" body={<>Open a job and choose <b>Apply with assistant</b>, or start from <Link className="text-brand-2" href="/matches">AI Job Matches</Link>.</>} />
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {list.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Link href={`/apply/${s.id}`} className="min-w-0 flex-1 hover:text-brand-2">
                  <div className="truncate font-medium">{s.job?.title ?? 'Job removed'}</div>
                  <div className="text-xs text-muted">{s.job?.company ?? ''} · updated {fmtDateTime(s.updatedAt)}</div>
                </Link>
                {s.recommendation && <Badge>{s.recommendation}</Badge>}
                {s.method && <Badge tone="brand">Method {s.method}</Badge>}
                <Badge tone={STATUS[s.status]?.tone ?? 'default'}>{STATUS[s.status]?.label ?? s.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

export default function ApplyPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ApplyList />
    </Suspense>
  );
}
