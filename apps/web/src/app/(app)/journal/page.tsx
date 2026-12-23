'use client';

import { ArrowRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { GoalCard } from '@/components/goal-card';
import { GoalEditor, NEW_GOAL, toForm, type GoalForm } from '@/components/goal-form';
import { JournalEntries } from '@/components/journal-entries';
import { JournalMeetings, RecentMeetings } from '@/components/journal-meetings';
import { Button, Card, Empty, ErrorBox, Loading, PageHeader, Progress, Tabs } from '@/components/ui';
import { useApi } from '@/lib/hooks';

const TABS = [{ value: 'journal', label: 'Journal' }, { value: 'meetings', label: 'Meetings & decisions' }, { value: 'okrs', label: 'OKRs' }] as const;
type Tab = (typeof TABS)[number]['value'];
const atWork = (g: any) => g.kind === 'work';

/** The first open objective at work with its key results. */
function Objective({ onAll }: { onAll: () => void }) {
  const q = useApi<any[]>(['goals'], '/growth/goals');
  const xs = (q.data ?? []).filter((g) => atWork(g) && g.status === 'active');
  const g = xs[0];
  return (
    <Card title="Objective at work" actions={<button type="button" className="text-[13px] font-semibold text-brand-2 hover:underline" onClick={onAll}>{xs.length > 1 ? `All ${xs.length}` : g ? 'Open' : 'Add one'}</button>}>
      {q.isLoading ? <Loading rows={1} /> : q.isError ? <ErrorBox error={q.error} /> : !g ? <p className="text-[13px] text-soft">None yet. An objective with a few key results shows here how far you are.</p> : (
        <>
          <p className="break-words text-sm font-semibold">{g.title}</p>
          {g.criteria.length ? <ul className="mt-3 space-y-3">{g.criteria.map((c: any) => <li key={c._id} className="text-[13px]"><div className="mb-1 flex justify-between gap-3"><span className="min-w-0">{c.text}</span><b className="shrink-0 tabular-nums">{c.progress}%</b></div><Progress pct={c.progress} label={c.text} bare /></li>)}</ul> : <p className="mt-1 text-[13px] text-soft">It has no key results yet, so progress cannot be measured.</p>}
        </>
      )}
    </Card>
  );
}

function Okrs({ focus }: { focus: string | null }) {
  const q = useApi<any[]>(['goals'], '/growth/goals');
  const [form, setForm] = useState<GoalForm | null>(null);
  const [added, setAdded] = useState(focus);
  if (q.isLoading) return <Loading rows={4} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const xs = q.data!.filter(atWork);
  const open = xs.filter((g) => ['active', 'paused'].includes(g.status));
  const closed = xs.filter((g) => !['active', 'paused'].includes(g.status));
  const card = (g: any) => <GoalCard key={g._id} g={g} focus={g._id === added} onEdit={() => setForm(toForm(g))} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-[13px] text-soft">Objectives at work with their key results. They stand under Goals as well, and may appear in a review draft.</p><Button variant="primary" onClick={() => setForm({ ...NEW_GOAL, kind: 'work' })}><Plus className="size-4" /> New objective</Button></div>
      {open.length ? <div className="grid items-start gap-3.5 md:grid-cols-2 xl:grid-cols-3">{open.map(card)}</div> : <Empty title="No open objective" body="Write what your team or you want to reach this quarter, and how you will see it." />}
      {closed.length > 0 && <details><summary className="cursor-pointer text-sm font-semibold text-soft">Closed objectives ({closed.length})</summary><div className="mt-3 grid items-start gap-3.5 md:grid-cols-2 xl:grid-cols-3">{closed.map(card)}</div></details>}
      {form && <GoalEditor goal={form} onClose={(saved) => { if (!form._id && saved) setAdded(saved._id); setForm(null); }} />}
    </div>
  );
}

function Inner({ start, focus }: { start: Tab; focus: string | null }) {
  const [tab, setTab] = useState<Tab>(start);
  return (
    <>
      <PageHeader title="Work journal" subtitle="A private record of your work, also when you are not looking for a job. Optional, and only you can see it." actions={<Tabs label="Parts of the journal" value={tab} onChange={setTab} items={[...TABS]} />} />
      {tab === 'journal' && (
        <JournalEntries focus={focus} side={
          <>
            <RecentMeetings onAll={() => setTab('meetings')} />
            <Objective onAll={() => setTab('okrs')} />
            <Link href="/reviews" className="flex items-center justify-between gap-3 rounded-card border border-line bg-panel px-5 py-4 text-sm font-semibold hover:border-brand/50">Prepare review from journal <ArrowRight aria-hidden className="size-4 text-soft" /></Link>
          </>
        } />
      )}
      {tab === 'meetings' && <JournalMeetings focus={focus} />}
      {tab === 'okrs' && <Okrs focus={focus} />}
    </>
  );
}

function FromUrl() {
  const p = useSearchParams();
  const router = useRouter();
  const asked = p.get('tab');
  // Reviews and the promotion case have their own page now; older links still lead there.
  const moved = asked === 'reviews' ? '/reviews' : asked === 'promotion' ? '/reviews?tab=promotion' : null;
  useEffect(() => { if (moved) router.replace(moved); }, [moved, router]);
  if (moved) return <Loading />;
  // A link inside the page (a source, a reminder) opens the right tab.
  return <Inner key={p.toString()} start={TABS.find((t) => t.value === asked)?.value ?? 'journal'} focus={p.get('open')} />;
}

export default function JournalPage() {
  return <Suspense><FromUrl /></Suspense>;
}
