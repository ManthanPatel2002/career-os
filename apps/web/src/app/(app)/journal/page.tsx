'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { JournalEntries } from '@/components/journal-entries';
import { JournalMeetings } from '@/components/journal-meetings';
import { JournalPromotion } from '@/components/journal-promotion';
import { JournalReviews } from '@/components/journal-reviews';
import { PageHeader, Tabs } from '@/components/ui';

const TABS = [{ value: 'journal', label: 'Journal' }, { value: 'meetings', label: 'Meetings' }, { value: 'reviews', label: 'Reviews' }, { value: 'promotion', label: 'Promotion' }] as const;
type Tab = (typeof TABS)[number]['value'];

function Inner({ start, focus }: { start: Tab; focus: string | null }) {
  const [tab, setTab] = useState<Tab>(start);
  return (
    <>
      <PageHeader title="Work Journal" subtitle="A private record of your work, and review drafts made from it." actions={<Tabs value={tab} onChange={setTab} items={[...TABS]} />} />
      {tab === 'journal' && <JournalEntries focus={focus} />}
      {tab === 'meetings' && <JournalMeetings focus={focus} />}
      {tab === 'reviews' && <JournalReviews />}
      {tab === 'promotion' && <JournalPromotion onDraft={() => setTab('reviews')} />}
    </>
  );
}

function FromUrl() {
  const p = useSearchParams();
  const tab = TABS.find((t) => t.value === p.get('tab'))?.value ?? 'journal';
  // A link inside the page (a source, a reminder) opens the right tab.
  return <Inner key={p.toString()} start={tab} focus={p.get('open')} />;
}

export default function JournalPage() {
  return <Suspense><FromUrl /></Suspense>;
}
