'use client';

import { ArrowLeft, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { JournalPromotion } from '@/components/journal-promotion';
import { ExportReview, NewReview, Readiness, ReviewDraft, TalkingPoints } from '@/components/journal-reviews';
import { Button, Empty, ErrorBox, Loading, PageHeader, Pick } from '@/components/ui';
import type { ReviewType } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

function Reviews({ linked, promotion }: { linked: string | null; promotion: boolean }) {
  const router = useRouter();
  const all = useApi<any[]>(['reviews'], '/journal/reviews');
  const [making, setMaking] = useState<ReviewType | null>(null);
  const open = linked ?? all.data?.[0]?._id ?? null;
  const show = (id: string | null) => router.replace(id ? `/reviews?open=${id}` : '/reviews', { scroll: false });
  const cur = all.data?.find((r) => r._id === open);
  return (
    <>
      <PageHeader
        title="Review & promotion prep"
        subtitle="Drafts built only from your journal and evidence vault. Every claim names its source."
        actions={
          <>
            {!promotion && !!all.data?.length && <Pick label="Document" className="w-52" value={open ?? ''} onChange={(e) => show(e.target.value)}>{!cur && open && <option value={open}>Not found</option>}{all.data.map((r) => <option key={r._id} value={r._id}>{r.title}</option>)}</Pick>}
            {!promotion && cur && <ExportReview id={cur._id} title={cur.title} />}
            <Button variant={cur && !promotion ? 'secondary' : 'primary'} onClick={() => setMaking('self_assessment')}><Plus className="size-4" /> New draft</Button>
          </>
        }
      />
      {promotion ? (
        <div className="space-y-4">
          <Button size="sm" variant="ghost" className="-ml-2" onClick={() => show(null)}><ArrowLeft className="size-3.5" /> Back to the drafts</Button>
          <JournalPromotion onDraft={() => setMaking('promotion')} />
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="min-w-0">{all.isLoading ? <Loading rows={6} /> : all.isError ? <ErrorBox error={all.error} retry={() => all.refetch()} /> : open ? <ReviewDraft key={open} id={open} onGone={() => show(null)} /> : <Empty title="No drafts yet" body="Choose what it is for and the period. CareerOS sorts what you recorded, and tells you what is missing." action={<Button variant="primary" onClick={() => setMaking('self_assessment')}>New draft</Button>} />}</div>
          <div className="space-y-4">
            <Readiness onOpen={() => router.push('/reviews?tab=promotion')} />
            <TalkingPoints />
          </div>
        </div>
      )}
      {making && <NewReview first={making} onClose={() => setMaking(null)} onMade={(id) => { setMaking(null); show(id); }} />}
    </>
  );
}

function FromUrl() {
  const p = useSearchParams();
  return <Reviews linked={p.get('open')} promotion={p.get('tab') === 'promotion'} />;
}

export default function ReviewsPage() {
  return <Suspense><FromUrl /></Suspense>;
}
