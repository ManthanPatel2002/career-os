'use client';

import { Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { PostDetail } from '@/components/post-detail';
import { AddPost } from '@/components/post-add';
import { RiskBadge } from '@/components/post-parts';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, MatchPill, PageHeader, Pager, Select, Split, Tabs, cn } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { POST_KIND_LABELS, ago } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

const LIMIT = 20;
const VIEWS = [['check', 'To check'], ['listed', 'In your list'], ['filed', 'Not openings'], ['dismissed', 'Dismissed']] as const;
type View = (typeof VIEWS)[number][0];
const EMPTY: Record<View, [string, string]> = {
  check: ['Nothing to check', 'Add a post you found: its text, its address, a screenshot or a file. Posts that CareerOS cannot read clearly also wait here.'],
  listed: ['No post in your list yet', 'Openings from posts you added appear here and in Job research.'],
  filed: ['Nothing here', 'Posts that announce no opening, or a closed one, are kept here. You can say when that is wrong.'],
  dismissed: ['Nothing dismissed', 'The text of dismissed posts is deleted after a while. Settings, Privacy says when.'],
};

function Row({ p, active, onOpen }: { p: any; active: boolean; onOpen: () => void }) {
  const first = p.openings.find((o: any) => o.title);
  const more = p.openings.length - 1;
  return (
    <li>
      <button type="button" onClick={onOpen} aria-current={active} className={cn('block w-full border-b border-line-soft px-4 py-3.5 text-left hover:bg-panel-2', active && 'bg-panel-2')}>
        <span className="flex items-start justify-between gap-3"><span className="min-w-0 break-words text-sm font-semibold leading-snug">{first ? first.title.value : p.hasText || p.textRemoved ? POST_KIND_LABELS[(p.kind ?? 'unclear') as 'opening'] : 'Text is missing'}{more > 0 && <span className="font-normal text-muted"> and {more} more</span>}</span>{first && p.state !== 'filed' && <MatchPill score={first.score} />}</span>
        <span className="mt-0.5 block break-words text-[13px] text-muted">{[first?.company?.value, p.author.name].filter(Boolean).join(' · ') || (p.textRemoved ? 'Text deleted' : p.text.slice(0, 90))}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5"><Badge>{p.platformLabel}</Badge>{p.kind && first && p.kind !== 'opening' && <Badge tone="blue">{POST_KIND_LABELS[p.kind as 'opening']}</Badge>}{first?.trust && first.trust.level !== 'low' && <RiskBadge level={first.trust.level} />}<span className="text-xs text-muted">{ago(p.postedAt ?? p.capturedAt)}</span></span>
      </button>
    </li>
  );
}

function Feed() {
  const sp = useSearchParams();
  const router = useRouter();
  const view = (VIEWS.some(([v]) => v === sp.get('view')) ? sp.get('view') : 'check') as View;
  const open = sp.get('open');
  const page = Number(sp.get('page') ?? 1);
  const platform = sp.get('platform') ?? '';
  const words = sp.get('q') ?? '';
  const go = (o: Record<string, string | undefined>) => router.replace(`/hiring-feed${qs({ view: view === 'check' ? undefined : view, platform, q: words, ...o })}`, { scroll: false });
  const [text, setText] = useState(words);
  useEffect(() => {
    if (text.trim() === words) return;
    const t = setTimeout(() => go({ q: text.trim() || undefined }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const q = useApi<any>(['posts', view, platform, words, page], `/posts${qs({ state: view, platform, q: words, page, limit: LIMIT })}`, { keep: true });
  const items: any[] = q.data?.items ?? [];
  const show = open ?? items[0]?.id;
  const adding = sp.get('add') === '1';
  // A new post opens under the tab where it now belongs.
  const added = async (id: string | null) => {
    if (!id) return go({});
    const p = await api<any>(`/posts/${id}`).catch(() => null);
    router.replace(`/hiring-feed${qs({ view: !p || p.state === 'check' ? undefined : p.state, open: id })}`, { scroll: false });
  };
  return (
    <>
      <PageHeader title="Hiring feed" subtitle="Posts that announce work, from people and companies. You see what was read before anything enters your list." actions={<Button variant="primary" onClick={() => go({ add: '1' })}><Plus className="size-4" /> Add a post</Button>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs label="Posts" value={view} onChange={(v) => go({ view: v === 'check' ? undefined : v })} items={VIEWS.map(([value, label]) => ({ value, label, count: q.data?.counts?.[value] ?? 0 }))} />
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Input type="search" aria-label="Search posts" placeholder="Search posts" value={text} onChange={(e) => setText(e.target.value)} className="sm:!w-52" />
          {q.data?.platforms?.length > 1 && <Select aria-label="Platform" value={platform} onChange={(e) => go({ platform: e.target.value || undefined })} className="sm:!w-44"><option value="">All platforms</option>{q.data.platforms.map((p: any) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select>}
        </div>
      </div>
      {q.isLoading ? <Loading rows={6} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !items.length && !open ? (
        words || platform ? <Empty title="No post fits" action={<Button onClick={() => { setText(''); go({ q: undefined, platform: undefined }); }}>Show all</Button>} /> : <Empty title={EMPTY[view][0]} body={EMPTY[view][1]} action={view === 'check' ? <Button variant="primary" onClick={() => go({ add: '1' })}>Add a post</Button> : undefined} />
      ) : (
        <Split wide open={!!open} onBack={() => go({})} back="All posts"
          list={<Card flush><ul aria-label="Posts">{items.map((p) => <Row key={p.id} p={p} active={p.id === show} onOpen={() => go({ open: p.id, page: page > 1 ? String(page) : undefined })} />)}</ul>{!items.length && <p className="p-5 text-sm text-muted">No other post here.</p>}<div className="px-4 pb-3"><Pager page={page} total={q.data.total} limit={LIMIT} onPage={(n) => go({ page: n > 1 ? String(n) : undefined })} /></div></Card>}
          detail={show ? <PostDetail key={show} id={show} onDone={() => go({})} /> : null}
        />
      )}
      <AddPost open={adding} onClose={() => go({ open: open ?? undefined })} onAdded={(id) => void added(id)} />
    </>
  );
}

export default function Page() {
  return <Suspense fallback={<Loading rows={6} />}><Feed /></Suspense>;
}
