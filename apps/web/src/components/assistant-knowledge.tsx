'use client';

import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, ErrorBox, Input, Loading, Select, Tick } from '@/components/ui';
import { api } from '@/lib/api';
import { KNOWLEDGE_SOURCES, ago } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

/** Which records answers may draw on, and a search to see what would be found. */
export function KnowledgeTab() {
  const q = useApi<any>(['kb'], '/knowledge/sources');
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState('');
  const [hits, setHits] = useState<any[] | null>(null);
  const inv = [['kb']];
  const toggle = useAction((v: { key: string; on: boolean }) => api('/knowledge/sources', { method: 'PUT', body: { sources: { [v.key]: v.on } } }), { invalidate: inv, wait: true, onSuccess: () => setHits(null) });
  const update = useAction(() => api('/knowledge/reindex', { method: 'POST' }), { success: (r: any) => (r.newChunks || r.removed ? `Updated: ${r.newChunks} passages added, ${r.removed} records removed` : 'Already up to date'), invalidate: inv });
  const search = useAction(() => api('/knowledge/search', { body: { query, k: 8, ...(only ? { sourceTypes: [only] } : {}) } }), { onSuccess: (r: any) => setHits(r) });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={q.refetch} />;
  const k = q.data;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="What the assistant can look up" actions={<Button size="sm" onClick={() => update.mutate(undefined)} loading={update.isPending}><RefreshCw className="size-3.5" /> Update now</Button>}>
        <p className="mb-3 text-sm text-muted">Changes are picked up by themselves before each answer. Switching a source off deletes what was indexed from it; your records stay.</p>
        <ul className="divide-y divide-line/50">
          {k.sources.map((s: any) => (
            <li key={s.key}>
              <label className="flex cursor-pointer items-start gap-3 py-2 text-sm">
                <Tick className="mt-1" checked={s.on} busy={toggle.isPending} onChange={(on) => toggle.mutate({ key: s.key, on })} />
                <span className="flex-1">{s.label}{s.note && <span className="block text-xs text-muted">{s.note}</span>}</span>
                <span className="text-xs text-muted">{s.on ? `${s.chunks} passage${s.chunks === 1 ? '' : 's'}` : 'off'}</span>
              </label>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">{k.total} passages{k.indexedAt ? `, updated ${ago(k.indexedAt)}` : ', not indexed yet'}.{k.models.length ? ` Compared with ${k.models.join(', ')}.` : ''}</p>
      </Card>
      <Card title="Try a search">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (query.trim()) search.mutate(undefined); }}>
          <Input className="min-w-40 flex-1" aria-label="Search your records" placeholder="e.g. led a team through a system change" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Select aria-label="Source" className="w-44" value={only} onChange={(e) => setOnly(e.target.value)}><option value="">All sources</option>{k.sources.filter((s: any) => s.on).map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
          <Button type="submit" disabled={!query.trim()} loading={search.isPending}>Search</Button>
        </form>
        {hits && (
          <ul className="mt-3 space-y-2 text-sm">
            {hits.length ? hits.map((h) => (
              <li key={h.id} className="rounded-lg border border-line bg-panel-2 p-2">
                <div className="flex justify-between gap-2 text-xs text-muted"><Link href={h.href} className="truncate text-brand-2 hover:underline">{h.title}</Link><span className="shrink-0">{KNOWLEDGE_SOURCES[h.sourceType as 'profile']?.label ?? h.sourceType}</span></div>
                <div className="mt-1 line-clamp-3 whitespace-pre-wrap">{h.text}</div>
              </li>
            )) : <li className="text-muted">Nothing in these records is close to that.</li>}
          </ul>
        )}
      </Card>
    </div>
  );
}
