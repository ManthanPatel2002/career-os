'use client';

import { useParams } from 'next/navigation';
import { ResearchRun } from '@/components/research-run';
import { ErrorBox, Loading, PageHeader } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import type { Run } from '@/lib/research';

export default function ResearchPage() {
  const { id } = useParams<{ id: string }>();
  const q = useApi<Run>(['research', id], `/research/${id}`);
  const back = { href: '/researcher', label: 'AI Job Researcher' };
  return (
    <>
      <PageHeader back={back} title={q.data ? q.data.sentence || 'Fitting your profile' : 'Research'} />
      {q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} back={back} /> : !q.data ? <Loading rows={6} /> : <ResearchRun run={q.data} />}
    </>
  );
}
