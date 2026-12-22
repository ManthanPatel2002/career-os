'use client';

import { ExternalLink, Play } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { TIER_CHOICES, DEFAULT_LOCATION_TIERS, ago } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';

const RUN_TONE: Record<string, 'green' | 'amber' | 'default' | 'red'> = { completed: 'green', partial: 'amber', skipped: 'default', running: 'default' };

/** Search now in chosen places, see the last runs, and open the same search on sites CareerOS may not read. */
export function FindMore() {
  const tierLabel = useLocationLabels();
  const sources = useApi<any[]>(['job-sources'], '/job-sources');
  const history = useApi<any>(['search-history'], '/job-search/history?limit=5');
  const links = useApi<any[]>(['search-links'], '/job-sources/search-links');
  const [tiers, setTiers] = useState<number[]>([...DEFAULT_LOCATION_TIERS]);
  const [linkKey, setLinkKey] = useState('linkedin');
  const [lastRun, setLastRun] = useState<any>(null);
  const enabled = (sources.data ?? []).filter((s) => s.enabled && s.access !== 'manual');
  const run = useAction(() => api('/job-search/run', { body: { tiers, includeFreelance: true } }), {
    invalidate: [['jobs'], ['search-history'], ['matches'], ['job-sources']],
    onSuccess: (r: any) => setLastRun(r),
    success: (r: any) => (r.noSourcesEnabled ? 'No sources enabled' : `${r.totals.created} new, ${r.totals.duplicates} duplicates`),
  });
  const set = links.data?.find((l) => l.key === linkKey);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <Card title="Search now">
        <div className="mb-2 text-[13px] text-muted">Places, in order of priority</div>
        <div className="flex flex-wrap gap-1.5">
          {TIER_CHOICES.map((t) => (
            <button key={t} type="button" aria-pressed={tiers.includes(t)} onClick={() => setTiers(tiers.includes(t) ? tiers.filter((x) => x !== t) : [...tiers, t].sort((a, b) => a - b))} className={`rounded-full border px-2.5 py-1 text-xs font-medium ${tiers.includes(t) ? 'border-brand/50 bg-brand-soft text-brand-2' : 'border-line-strong text-muted'}`}>
              {t}. {tierLabel[t as number]}
            </button>
          ))}
        </div>
        <p className="my-3 text-[13px] text-muted">
          Reads: {enabled.length ? enabled.map((s) => s.label).join(', ') : sources.isSuccess ? <Link href="/automation" className="text-brand-2 underline">no source yet, choose some</Link> : '…'}
        </p>
        <Button variant="primary" onClick={() => run.mutate(undefined)} loading={run.isPending}><Play className="size-4" /> Run search</Button>
      </Card>
      <Card title="Last runs" actions={<Link href="/automation" className="text-[13px] font-semibold text-brand-2 hover:underline">All runs</Link>}>
        {lastRun && (
          <div className="mb-3 space-y-1 text-[13px]">
            {lastRun.perSource.map((s: any) => (
              <div key={s.source} className="flex justify-between gap-2">
                <span>{enabled.find((e) => e.key === s.source)?.label ?? s.source}</span>
                {s.error ? <Badge tone="red" title={s.error}>failed</Badge> : <span className="text-muted">{s.fetched} found · {s.created} new</span>}
              </div>
            ))}
          </div>
        )}
        {history.data?.items?.length ? (
          <ul className="space-y-2 text-[13px]">
            {history.data.items.map((h: any) => (
              <li key={h._id} className="flex items-center justify-between gap-2">
                <span className="text-muted">{ago(h.startedAt)} · {h.trigger === 'manual' ? 'by you' : 'on schedule'}</span>
                <span><Badge tone={RUN_TONE[h.status] ?? 'red'}>{h.status}</Badge> {h.totals?.created ?? 0} new</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{history.isSuccess ? 'No searches yet.' : history.isError ? 'Could not be loaded.' : 'Loading…'}</p>
        )}
      </Card>
      <Card title="Search manually on other platforms">
        <Select value={linkKey} onChange={(e) => setLinkKey(e.target.value)} aria-label="Platform">
          {(links.data ?? []).map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
        </Select>
        <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-[13px]">
          {set?.links.slice(0, 12).map((l: any) => (
            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-soft hover:text-brand-2"><ExternalLink className="size-3.5 shrink-0" /> {l.title}, {l.location}</a>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">These sites do not allow automated reading. Found something? Use “Import job” and paste the description.</p>
      </Card>
    </div>
  );
}
