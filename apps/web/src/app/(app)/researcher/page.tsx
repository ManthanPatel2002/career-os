'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ResearchHistory, SavedResearches } from '@/components/research-history';
import { ResearchStart } from '@/components/research-start';
import { Loading, PageHeader, Tabs } from '@/components/ui';

const TABS = [{ value: 'new', label: 'New research' }, { value: 'saved', label: 'Saved' }, { value: 'history', label: 'History' }] as const;
type Tab = (typeof TABS)[number]['value'];

function Inner() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab: Tab = TABS.find((t) => t.value === sp.get('tab'))?.value ?? 'new';
  return (
    <>
      <PageHeader title="AI Job Researcher" subtitle="Say what you look for. CareerOS asks your job sources, reads what they answer and tells you what fits, and why." />
      <div className="mb-5"><Tabs label="AI Job Researcher" value={tab} onChange={(v) => router.replace(v === 'new' ? '/researcher' : `/researcher?tab=${v}`, { scroll: false })} items={[...TABS]} /></div>
      {tab === 'new' ? <ResearchStart key={sp.get('from')} /> : tab === 'saved' ? <SavedResearches /> : <ResearchHistory />}
    </>
  );
}

export default function ResearcherPage() {
  return <Suspense fallback={<Loading />}><Inner /></Suspense>;
}
