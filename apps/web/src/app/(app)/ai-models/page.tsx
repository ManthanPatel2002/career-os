'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { AiConnection, AiModelList, AiTasks, AiUse } from '@/components/ai-models';
import { ErrorBox, Loading, PageHeader, Tabs } from '@/components/ui';
import type { AiState } from '@/lib/ai';
import { useApi } from '@/lib/hooks';

const TABS = [{ value: 'connection', label: 'Connection & limits' }, { value: 'work', label: 'Work' }, { value: 'models', label: 'Models' }, { value: 'use', label: 'Use & faults' }] as const;
type Tab = (typeof TABS)[number]['value'];

function Inner() {
  const wanted = useSearchParams().get('tab');
  const router = useRouter();
  const tab: Tab = TABS.find((t) => t.value === wanted)?.value ?? 'connection';
  const s = useApi<AiState>(['ai'], '/ai');
  return (
    <>
      <PageHeader title="AI models" subtitle="All AI in CareerOS goes through OpenRouter. The rules and scores work without it." />
      <div className="mb-5"><Tabs label="AI models" value={tab} onChange={(v) => router.replace(`/ai-models?tab=${v}`, { scroll: false })} items={[...TABS]} /></div>
      {s.isError ? <ErrorBox error={s.error} retry={() => s.refetch()} /> : !s.data ? <Loading rows={6} /> : tab === 'connection' ? <AiConnection s={s.data} /> : tab === 'work' ? <AiTasks /> : tab === 'models' ? <AiModelList s={s.data} /> : <AiUse />}
    </>
  );
}

export default function AiModelsPage() {
  return <Suspense fallback={<Loading />}><Inner /></Suspense>;
}
