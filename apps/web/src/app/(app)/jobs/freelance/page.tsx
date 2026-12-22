'use client';

import { Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { LeadReply } from '@/components/lead-reply';
import { PastePost } from '@/components/post-dialog';
import { Badge, Button, Empty, ErrorBox, Initials, LinkButton, Loading, MatchPill, PageHeader, Pager, Tabs, cn } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { age, short } from '@/lib/lanes';

const LIMIT = 20;

function LeadCard({ l, chosen, onReply, onHide }: { l: any; chosen: boolean; onReply: (what: 'lead_dm' | 'post_comment') => void; onHide: () => void }) {
  const [more, setMore] = useState(false);
  const who = l.authorName ?? l.company ?? 'Name not given';
  const text = l.text.trim().replace(/\n\s*\n+/g, '\n');
  const long = text.length > 320;
  return (
    <article aria-label={l.title} className={cn('rounded-card border bg-panel p-4.5', chosen ? 'border-brand ring-1 ring-brand' : 'border-line')}>
      <div className="flex items-start gap-3">
        <Initials name={who} round />
        <div className="min-w-0 flex-1">
          <h2 className="break-words font-sans text-[15px] font-semibold leading-snug">{l.title}</h2>
          <p className="mt-0.5 break-words text-[13px] text-muted">{[l.authorName ? `Posted by ${l.authorName}` : null, l.company, short(l.location, 40), age(l), l.sourceLabel].filter(Boolean).join(' · ')}</p>
        </div>
        <MatchPill score={l.score} />
      </div>
      <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed">{more || !long ? text : short(text, 320)}{more && l.more ? '…' : ''}</p>
      {long && <button type="button" className="mt-1 text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => setMore(!more)}>{more ? 'Show less' : 'Show more'}</button>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Badge tone={l.budget ? 'amber' : 'default'}>{l.budget ? short(l.budget, 40) : 'Budget not stated'}</Badge>
        {l.duration && <Badge>{l.duration}</Badge>}
        {l.skills.length > 0 && <Badge className="max-w-full !whitespace-normal">{l.skills.slice(0, 4).join(' · ')}</Badge>}
        {l.places.length > 0 && <Badge title={l.places.join('\n')}>+{l.places.length} more {l.places.length === 1 ? 'place' : 'places'}</Badge>}
        {l.contacted && <Badge tone="blue">Contacted</Badge>}
        {!l.contacted && (l.drafts.lead_dm || l.drafts.post_comment) && <Badge tone="green">Draft saved</Badge>}
        {l.warned && <Badge tone="amber" title="Open the details to see the sentence.">Check the wording</Badge>}
      </div>
      <div className="mt-3.5 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => onReply('lead_dm')}>Draft DM</Button>
        <Button size="sm" onClick={() => onReply('post_comment')}>Draft comment</Button>
        {l.url && <LinkButton size="sm" external href={l.url} rel="noopener noreferrer nofollow">Open post</LinkButton>}
        <Button size="sm" className="ml-auto" onClick={onHide}>{l.hidden ? 'Show again' : 'Hide'}</Button>
      </div>
    </article>
  );
}

function Leads() {
  const sp = useSearchParams();
  const router = useRouter();
  const [picked, setPicked] = useState<{ id: string; focus: 'lead_dm' | 'post_comment' | null; at?: number } | null>(sp.get('open') ? { id: sp.get('open')!, focus: null } : null);
  const [paste, setPaste] = useState(sp.get('paste') === '1');
  const view = sp.get('view') ?? 'all';
  const sort = sp.get('sort') ?? 'newest';
  const page = Number(sp.get('page') ?? 1);
  const go = (o: Record<string, string | undefined>) => router.replace(`/jobs/freelance${qs({ view: view === 'all' ? undefined : view, sort: sort === 'newest' ? undefined : sort, ...o })}`, { scroll: false });
  const q = useApi<any>(['jobs', 'leads', view, sort, page, picked?.id], `/jobs/leads${qs({ view, sort, page, limit: LIMIT, open: picked?.id })}`, { keep: true });
  const hide = useAction((l: any) => api('/jobs/bulk', { body: { ids: l.ids, action: l.hidden ? 'unhide' : 'hide' } }), { invalidate: [['jobs']], success: 'Saved' });
  const items: any[] = q.data?.items ?? [];
  const c = q.data?.counts ?? {};
  const lead = q.data?.picked ?? (picked ? items.find((x) => x._id === picked.id) : null) ?? items[0];
  return (
    <>
      <PageHeader
        title="Freelance leads"
        subtitle="Hiring posts and projects from your sources, and posts you pasted. You decide what is sent."
        actions={<Button onClick={() => setPaste(true)}><Plus className="size-4" /> Paste a post</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs label="Filter" value={view} onChange={(v) => go({ view: v === 'all' ? undefined : v })} items={[{ value: 'all', label: 'All', count: c.all ?? 0 }, { value: 'budget', label: 'Budget stated', count: c.budget ?? 0 }, { value: 'home', label: `Clients in ${q.data?.homeCountry ?? 'your country'}`, count: c.home ?? 0 }, { value: 'contacted', label: 'Contacted', count: c.contacted ?? 0 }, ...(c.hidden || view === 'hidden' ? [{ value: 'hidden', label: 'Hidden', count: c.hidden ?? 0 }] : [])]} />
        <label className="flex items-center gap-2 text-[13px] text-muted">Sort<select className="h-10 rounded-btn border border-line-strong bg-panel px-2.5 text-sm font-medium text-text" value={sort} onChange={(e) => go({ sort: e.target.value === 'newest' ? undefined : e.target.value })}><option value="newest">Newest first</option><option value="score">Best match first</option></select></label>
      </div>
      {q.isLoading ? <Loading rows={6} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !items.length && !lead ? (
        <Empty title={view === 'all' ? 'No leads yet' : 'No lead fits this filter'} body="Leads come from the sources you switched on. You can also paste a public hiring post you found yourself." action={<Button variant="primary" onClick={() => setPaste(true)}>Paste a post</Button>} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
          <div className="min-w-0 space-y-3.5">
            {!items.length && <p className="rounded-card border border-line bg-panel p-5 text-sm text-muted">No lead fits this filter.</p>}
            {items.map((l) => <LeadCard key={l._id} l={l} chosen={lead?._id === l._id} onReply={(focus) => setPicked({ id: l._id, focus, at: Date.now() })} onHide={() => hide.mutate(l)} />)}
            <Pager page={page} total={q.data.total} limit={LIMIT} onPage={(p) => go({ page: p > 1 ? String(p) : undefined })} />
          </div>
          {lead && <aside aria-label="Reply" className="rounded-card border border-line bg-panel p-4.5 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto"><LeadReply key={lead._id} lead={lead} focus={picked?.id === lead._id ? picked!.focus : null} nudge={picked?.at} onSent={() => q.refetch()} /></aside>}
        </div>
      )}
      <PastePost open={paste} onClose={() => { setPaste(false); if (sp.get('paste')) go({}); }} onSaved={(id) => setPicked({ id, focus: null })} />
    </>
  );
}

export default function Page() {
  return <Suspense fallback={<Loading rows={6} />}><Leads /></Suspense>;
}
