'use client';

import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, plural } from '@/lib/constants';
import { useAction } from '@/lib/hooks';

const FIELD_LABEL: Record<string, string> = { website: 'Website', careersUrl: 'Careers page', industry: 'Industry', headquarters: 'Headquarters', size: 'Size', products: 'Products' };
const SOURCE_LABEL: Record<string, string> = { website: 'Company website', job_board: 'Job board', github: 'GitHub', wikidata: 'Wikidata', wikipedia: 'Wikipedia', job_posts: 'Job posts' };
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
};
export const SourceLink = ({ url }: { url: string }) => <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-2">{host(url)} <ExternalLink className="size-3" /></a>;

/** Reads the public sources again. Shared by the button at the top and the card with the findings. */
export const useResearch = (id: string, inv: string[][]) => useAction(() => api<any>(`/companies/${id}/research/run`, { method: 'POST' }), { success: (r) => (r.findings.length ? `Found ${r.findings.length} to look at` : 'Nothing new found'), invalidate: inv });

/** Public facts found about a company. The user keeps or dismisses each one before it counts. */
export function CompanyFindings({ company: c, inv }: { company: any; inv: string[][] }) {
  const findings: any[] = c.findings ?? [];
  const ids = findings.map((f) => f._id).join();
  const [picked, setPicked] = useState<string[]>([]);
  const [apply, setApply] = useState(true);
  useEffect(() => setPicked(ids ? ids.split(',') : []), [ids]);
  const decide = useAction((action: 'keep' | 'dismiss') => api(`/companies/${c._id}/findings`, { body: { ids: picked, action, apply: action === 'keep' && apply } }), { success: 'Saved', invalidate: inv });
  const skipped: any[] = c.researchRun?.skipped ?? [];
  const fills = findings.filter((f) => f.field && picked.includes(f._id));
  return (
    <Card title={findings.length ? `New findings (${findings.length})` : 'New findings'}>
      {!findings.length && <p className="text-sm text-muted">{c.researchRun ? `Last looked ${fmtDate(c.researchRun.at)}. Nothing is waiting for you.` : `Reads the company’s website, job board, GitHub page, Wikidata and Wikipedia, plus the job posts you saved. People are never looked up.${c.website ? '' : ' Add the website first for better results.'}`}</p>}
      {findings.length > 0 && (
        <>
          <p className="mb-2 text-sm text-soft">Check these before keeping them. Only what you keep is used in your company notes, interview practice and answers.</p>
          <ul className="divide-y divide-line/50">
            {findings.map((f) => {
              const now = f.field ? [c[f.field]].flat().filter(Boolean).join(', ') : '';
              return (
                <li key={f._id}>
                  <label className="flex cursor-pointer items-start gap-3 py-2 text-sm">
                    <input type="checkbox" className="mt-1" aria-label={f.text} checked={picked.includes(f._id)} onChange={(e) => setPicked(e.target.checked ? [...picked, f._id] : picked.filter((x) => x !== f._id))} />
                    <span className="min-w-0 flex-1 break-words">
                      {f.text}
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">{SOURCE_LABEL[f.source] ?? f.source} <SourceLink url={f.sourceUrl} />{f.field && <span>{FIELD_LABEL[f.field]}: {f.value}{now ? ` (replaces ${now})` : ''}</span>}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="primary" size="sm" disabled={!picked.length} loading={decide.isPending} onClick={() => decide.mutate('keep')}>Keep {picked.length} selected</Button>
            <Button size="sm" disabled={!picked.length || decide.isPending} onClick={() => decide.mutate('dismiss')}>Dismiss selected</Button>
            {fills.length > 0 && <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={apply} onChange={(e) => setApply(e.target.checked)} /> Also fill in {[...new Set(fills.map((f) => FIELD_LABEL[f.field].toLowerCase()))].join(', ')}</label>}
          </div>
        </>
      )}
      {skipped.length > 0 && (
        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer">Not read ({skipped.length})</summary>
          <ul className="mt-1 space-y-1">{skipped.map((s, i) => <li key={i}>{SOURCE_LABEL[s.source] ?? s.source}: {s.reason}</li>)}</ul>
        </details>
      )}
    </Card>
  );
}

/** A summary that rests only on kept notes; every point links to its page, and every page says when it was read. */
export function CompanyBrief({ company: c, inv }: { company: any; inv: string[][] }) {
  const sourced: any[] = (c.research ?? []).filter((n: any) => n.sourceUrl);
  const make = useAction(() => api(`/companies/${c._id}/brief`, { method: 'POST' }), { success: 'Summary updated', invalidate: inv });
  const b = c.brief;
  const by = new Map<number, any>((b?.sources ?? []).map((s: any) => [s.n, s]));
  const pages = new Map<string, string>();
  for (const n of sourced) if (!pages.has(n.sourceUrl) || n.recordedAt > pages.get(n.sourceUrl)!) pages.set(n.sourceUrl, n.recordedAt);
  return (
    <Card title="Research summary" actions={sourced.length ? <Button size="sm" onClick={() => make.mutate(undefined)} loading={make.isPending}>{b ? 'Update' : 'Summarise my research'}</Button> : null}>
      {b ? (
        <>
          <ul className="space-y-1.5 text-sm leading-relaxed">{b.points.map((p: any, i: number) => <li key={i} className="min-w-0 break-words">{p.text} <span className="text-xs">{p.refs.filter((r: number) => by.has(r)).map((r: number) => <span key={r} className="mr-2"><SourceLink url={by.get(r).url} /></span>)}</span></li>)}</ul>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted"><Badge tone={b.providerId === 'offline' ? 'default' : 'brand'}>{b.providerId === 'offline' ? 'Your notes, one per topic' : `Written by ${b.providerId} from your notes`}</Badge>{fmtDate(b.at)}{b.dropped ? ` · ${plural(b.dropped, 'point')} left out because no note backs ${b.dropped > 1 ? 'them' : 'it'}` : ''}</p>
          {c.researchedAt && new Date(c.researchedAt) > new Date(b.at) && <div className="mt-2"><Notice>Your research changed after this summary was made.</Notice></div>}
        </>
      ) : <p className="text-sm text-soft">{sourced.length ? 'Not summarised yet. The summary uses only research notes that have a source link.' : 'Nothing kept yet. Use “Research this company” above, then keep what is right. The summary uses only notes with a source link.'}</p>}
      {(pages.size > 0 || c.postsSeen > 0) && (
        <div className="mt-4 text-[13px]">
          <h3 className="mb-1.5 text-xs font-semibold text-soft">Sources</h3>
          <ul className="space-y-1">
            {[...pages.entries()].slice(0, 8).map(([url, at]) => <li key={url} className="min-w-0 break-words"><SourceLink url={url} /> <span className="text-soft">· read {fmtDate(at)}</span></li>)}
            {pages.size > 8 && <li className="text-muted">and {pages.size - 8} more, in the notes below</li>}
            {c.postsSeen > 0 && <li>{plural(c.postsSeen, 'job post')} in your job research{c.lastPostAt ? <span className="text-soft"> · last seen {fmtDate(c.lastPostAt)}</span> : null}</li>}
          </ul>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">CareerOS does not guess internal team details or private information.</p>
    </Card>
  );
}
