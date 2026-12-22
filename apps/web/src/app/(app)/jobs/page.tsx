'use client';

import { ExternalLink, Play, Plus } from 'lucide-react';
import { ImportJobModal } from '@/components/import-job';
import Link from 'next/link';
import { useState } from 'react';
import { JobList } from '@/components/jobs';
import { Badge, Button, Card, PageHeader, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { TIER_CHOICES, DEFAULT_LOCATION_TIERS, ago } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';

export default function JobResearch() {
  const tierLabel = useLocationLabels();
  const sources = useApi<any[]>(['job-sources'], '/job-sources');
  const history = useApi<any>(['search-history'], '/job-search/history?limit=5');
  const links = useApi<any[]>(['search-links'], '/job-sources/search-links');
  const [tiers, setTiers] = useState<number[]>([...DEFAULT_LOCATION_TIERS]);
  const [importOpen, setImportOpen] = useState(false);
  const [linkKey, setLinkKey] = useState('linkedin');
  const [lastRun, setLastRun] = useState<any>(null);
  const enabled = (sources.data ?? []).filter((s) => s.enabled && s.access !== 'manual');
  const run = useAction(() => api('/job-search/run', { body: { tiers, includeFreelance: true } }), {
    invalidate: [['jobs'], ['search-history'], ['dashboard'], ['matches'], ['job-sources']],
    onSuccess: (r: any) => setLastRun(r),
    success: (r: any) => (r.noSourcesEnabled ? 'No sources enabled' : `${r.totals.created} new, ${r.totals.duplicates} duplicates`),
  });
  const linkSet = links.data?.find((l) => l.key === linkKey);
  return (
    <>
      <PageHeader
        title="Job Research"
        subtitle="Searches only sources that allow automated access. Login-walled platforms are handled with deep links and manual import."
        actions={
          <>
            <Button onClick={() => setImportOpen(true)}>
              <Plus className="size-4" /> Import job
            </Button>
            <Button variant="primary" onClick={() => run.mutate(undefined)} loading={run.isPending}>
              <Play className="size-4" /> Run search
            </Button>
          </>
        }
      />
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card title="Search scope">
          <div className="mb-2 text-xs text-muted">Location priority (each tier is a separate section)</div>
          <div className="flex flex-wrap gap-1.5">
            {TIER_CHOICES.map((t) => (
              <button key={t} onClick={() => setTiers(tiers.includes(t) ? tiers.filter((x) => x !== t) : [...tiers, t].sort((a, b) => a - b))} className={`rounded-md border px-2 py-1 text-xs ${tiers.includes(t) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}>
                {t}. {tierLabel[t as number]}
              </button>
            ))}
          </div>
          <div className="mt-3 text-xs text-muted">
            Enabled sources: {enabled.length ? enabled.map((s) => s.label).join(', ') : <Link href="/integrations" className="text-brand-2 underline">none — enable some in Integrations</Link>}
          </div>
        </Card>
        <Card title="Last runs">
          {lastRun && (
            <div className="mb-3 space-y-1 text-xs">
              {lastRun.perSource.map((s: any) => (
                <div key={s.source} className="flex justify-between gap-2">
                  <span>{s.source}</span>
                  {s.error ? <Badge tone="red" title={s.error}>failed</Badge> : <span className="text-muted">{s.fetched} found · {s.created} new</span>}
                </div>
              ))}
            </div>
          )}
          {history.data?.items?.length ? (
            <ul className="space-y-1 text-xs">
              {history.data.items.map((h: any) => (
                <li key={h._id} className="flex justify-between">
                  <span className="text-muted">{ago(h.startedAt)} · {h.trigger}</span>
                  <span>
                    <Badge tone={h.status === 'completed' ? 'green' : h.status === 'partial' ? 'amber' : h.status === 'skipped' ? 'default' : 'red'}>{h.status}</Badge> {h.totals?.created ?? 0} new
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No searches yet.</p>
          )}
        </Card>
        <Card title="Search manually on other platforms">
          <Select value={linkKey} onChange={(e) => setLinkKey(e.target.value)} aria-label="Platform">
            {(links.data ?? []).map((l) => (
              <option key={l.key} value={l.key}>{l.label}</option>
            ))}
          </Select>
          <div className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs">
            {linkSet?.links.slice(0, 12).map((l: any) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-muted hover:text-brand-2">
                <ExternalLink className="size-3" /> {l.title} — {l.location}
              </a>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">Found something? Use “Import job” and paste the description.</p>
        </Card>
      </div>
      <JobList title="All open listings" preset={{}} />
      <ImportJobModal open={importOpen} onClose={() => setImportOpen(false)} />
    </>
  );
}
