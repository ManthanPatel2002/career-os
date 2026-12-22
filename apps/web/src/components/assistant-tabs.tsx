'use client';

import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, Notice, Pager, Select } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { KNOWLEDGE_SOURCES, TOOL_LEVEL_LABELS, ago, fmtDateTime } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LEVELS = ['read', 'prepare', 'external'] as const;
const took = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

/** What each specialist is for and how far its tools reach. */
export function AgentsTab() {
  const q = useApi<any[]>(['agents'], '/agents');
  const [check, setCheck] = useState<any>(null);
  const run = useAction(() => api('/agents/check-routing', { method: 'POST' }), { onSuccess: setCheck });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">Each question goes to the one to three specialists it needs. They can look things up on their own. Drafts start from a button on their page, and anything that leaves CareerOS waits for your approval.</p>
        <Button size="sm" onClick={() => run.mutate(undefined)} loading={run.isPending}>Test the routing</Button>
      </div>
      {check && (
        <Notice tone={check.rules.right === check.rules.asked ? 'brand' : 'amber'}>
          Plain questions: {check.rules.right} of {check.rules.asked} went to the right specialist.{' '}
          {check.model ? `Ambiguous questions, with your AI provider: ${check.model.right} of ${check.model.asked}.` : `The ${check.hard} ambiguous test questions need an AI provider and were not tested.`}
          {[...check.rules.misses, ...(check.model?.misses ?? [])].map((m: any) => <div key={m.q} className="mt-1 text-xs text-muted">“{m.q}” went to {m.got ?? 'nobody'}</div>)}
        </Notice>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {q.data!.map((a) => (
          <Card key={a.key} title={a.name} actions={<Link href={a.page.href} className="text-xs text-brand-2 hover:underline">{a.page.label} →</Link>}>
            <p className="text-sm text-muted">{a.role}</p>
            <dl className="mt-3 space-y-2 text-xs">
              {LEVELS.map((l) => {
                const tools = a.tools.filter((t: any) => t.level === l);
                return tools.length ? <div key={l}><dt className={l === 'external' ? 'text-amber-300' : 'text-muted'}>{TOOL_LEVEL_LABELS[l]}</dt><dd>{tools.map((t: any) => t.label).join(' · ')}</dd></div> : null;
              })}
            </dl>
            <p className="mt-3 text-xs text-muted">
              {a.runs ? `Used ${a.runs} time${a.runs > 1 ? 's' : ''} in 30 days${a.failed ? `, ${a.failed} failed` : ''}, last ${ago(a.lastRunAt)}.` : 'Not used in the last 30 days.'} {a.ai === 'not used' ? 'Works without AI.' : a.ai === 'on' ? 'Uses your AI provider for wording.' : 'Works without AI; a provider improves the wording.'}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}

const RUN_TONE = { ok: 'green', partial: 'amber', failed: 'red' } as const;
const RUN_LABEL = { ok: 'Done', partial: 'Partly done', failed: 'Failed' } as const;

/** What the specialists did: tools, timing, model and prompt version. */
export function ActivityTab() {
  const [f, setF] = useState({ page: 1, agent: '', status: '' });
  const agents = useApi<any[]>(['agents'], '/agents');
  const q = useApi<any>(['agent-runs', f], `/agents/runs${qs({ ...f, limit: 20 })}`);
  const name = (k: string) => agents.data?.find((a) => a.key === k)?.name ?? k;
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-muted">Questions, answers and documents are not kept here. Entries are deleted after 180 days. Scheduled work is listed under <Link href="/automation" className="text-brand-2">Automation</Link>.</p>
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Specialist" className="w-52" value={f.agent} onChange={(e) => setF({ ...f, page: 1, agent: e.target.value })}><option value="">All specialists</option>{agents.data?.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</Select>
        <Select aria-label="Result" className="w-40" value={f.status} onChange={(e) => setF({ ...f, page: 1, status: e.target.value })}><option value="">Any result</option>{Object.entries(RUN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
      </div>
      {q.isLoading ? <Loading rows={5} /> : q.isError ? <ErrorBox error={q.error} retry={q.refetch} /> : !q.data.items.length ? (
        <Empty title="Nothing here yet" body="Ask a question or use a draft button on any page." />
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
          {q.data.items.map((r: any) => (
            <li key={r._id}>
              <details className="px-4 py-3">
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                  <Badge tone={RUN_TONE[r.status as 'ok']}>{RUN_LABEL[r.status as 'ok']}</Badge>
                  <span className="font-medium">{r.task}</span>
                  <span className="text-muted">{r.agents.map(name).join(', ')}</span>
                  <span className="ml-auto text-xs text-muted">{took(r.ms)} · {fmtDateTime(r.createdAt)}</span>
                </summary>
                <div className="mt-3 space-y-2 text-xs">
                  {r.steps.map((s: any, i: number) => <div key={i}><Badge tone={s.ok ? 'default' : 'red'}>{s.tool}</Badge> {TOOL_LEVEL_LABELS[s.level as 'read']} · {took(s.ms)}{s.attempts > 1 ? ` · ${s.attempts} attempts` : ''}{s.error ? ` · ${s.error}` : ''}</div>)}
                  {r.models.map((m: any, i: number) => <div key={i}><Badge tone={m.ok ? 'brand' : 'red'}>{m.providerId}</Badge> {m.model} · prompt {m.prompt ?? m.task} · {took(m.ms)}{m.tokens ? ` · ${m.tokens} tokens` : ''}{m.ok ? '' : ' · no usable answer'}</div>)}
                  {!r.models.length && <div className="text-muted">No AI model was used.</div>}
                  {r.trigger === 'chat' && <div className="text-muted">Specialists chosen {r.routedBy === 'model' ? 'by your AI provider' : 'from the words in the question'}.</div>}
                  {r.warnings.map((w: string) => <div key={w} className="text-amber-300">{w}</div>)}
                  {r.error && <div className="text-red-300">{r.error}</div>}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {q.data && <Pager page={f.page} total={q.data.total} limit={20} onPage={(page) => setF({ ...f, page })} />}
    </div>
  );
}

/** Which records answers may draw on, and a search to see what would be found. */
export function KnowledgeTab() {
  const q = useApi<any>(['kb'], '/knowledge/sources');
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState('');
  const [hits, setHits] = useState<any[] | null>(null);
  const inv = [['kb']];
  const toggle = useAction((v: { key: string; on: boolean }) => api('/knowledge/sources', { method: 'PUT', body: { sources: { [v.key]: v.on } } }), { invalidate: inv, onSuccess: () => setHits(null) });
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
                <input type="checkbox" className="mt-1" checked={s.on} disabled={toggle.isPending} onChange={(e) => toggle.mutate({ key: s.key, on: e.target.checked })} />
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
