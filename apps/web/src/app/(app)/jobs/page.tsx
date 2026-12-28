'use client';

import { Bookmark, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { FindMore } from '@/components/find-more';
import { ImportJobModal } from '@/components/import-job';
import { OriginBadge } from '@/components/job-post';
import { JobCard } from '@/components/jobs';
import { MODE, RiskBadge, TYPE } from '@/components/post-parts';
import { Badge, Button, Empty, ErrorBox, Field, Input, LinkButton, Loading, Modal, PageHeader, Pager, Segmented, Select, Tabs, cn, table } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { POST_PLATFORMS, RISK_LABELS, RISK_LEVELS, platformLabel } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';
import { LANE, age, applyHref, short } from '@/lib/lanes';

const LIMIT = 25;
const KEYS = ['author', 'lane', 'q', 'source', 'postedWithinDays', 'maxYears', 'minScore', 'hideApplied', 'sort', 'fresh', 'saved', 'origin', 'view', 'platform', 'title', 'company', 'recruiter', 'skills', 'place', 'workMode', 'employmentType', 'kind', 'payMin', 'payMax', 'payCurrency', 'minYears', 'verified', 'risk', 'over', 'hasContact', 'hasLink'] as const;
/** The filters behind "More filters". */
const MORE = ['platform', 'title', 'company', 'recruiter', 'skills', 'place', 'workMode', 'employmentType', 'kind', 'payMin', 'payMax', 'payCurrency', 'minYears', 'verified', 'risk', 'over', 'hasContact', 'hasLink'] as const;
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'SGD'];
type Filters = Partial<Record<(typeof KEYS)[number], string>>;
/** Ten ready views on the same list. Each only sets filters that can be changed one by one, too. */
const VIEWS: Array<[string, string, Filters]> = [
  ['all', 'All openings', {}], ['formal', 'Formal jobs', { origin: 'listing' }], ['remote', 'Remote', { lane: 'remote' }], ['posts', 'Hiring posts', { origin: 'post' }], ['freelance', 'Freelance', { kind: 'freelance' }],
  ['contract', 'Contract', { kind: 'contract' }], ['recruiters', 'Posts by recruiters and HR', { origin: 'post', author: 'recruiters' }], ['high', 'High match', { minScore: '80' }], ['saved', 'Saved', { saved: 'true', hideApplied: 'false', minScore: '0' }], ['check', 'To check: possible risk', { risk: 'ask', minScore: '0' }],
];
const VIEW_KEYS = ['origin', 'lane', 'kind', 'author', 'minScore', 'saved', 'risk', 'hideApplied'] as const;
const SORTS: Array<[string, string]> = [['posted', 'Newest first'], ['score', 'Best match first'], ['discovered', 'Found last first'], ['company', 'Company A to Z']];
const pick = 'h-10 rounded-btn border border-line-strong bg-panel px-2.5 text-sm font-medium text-text focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return (
    <label className="flex items-center gap-2 text-[13px] text-muted">
      {label}
      <select aria-label={label} className={`${pick} w-34`} value={value} onChange={(e) => onChange(e.target.value)}>
        {!options.some(([v]) => v === value) && <option value={value}>{value}</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

/** Text filters apply together, so typing does not reload the list at every letter. */
function MoreFilters({ f, go }: { f: Filters; go: (next: Filters) => void }) {
  const TEXT = ['title', 'company', 'recruiter', 'skills', 'place', 'payMin', 'payMax', 'minYears'] as const;
  const now = Object.fromEntries(TEXT.map((k) => [k, f[k] ?? ''])) as Record<(typeof TEXT)[number], string>;
  const [t, setT] = useState(now);
  const [currency, setCurrency] = useState(f.payCurrency ?? 'INR');
  const whole = JSON.stringify(now);
  useEffect(() => setT(JSON.parse(whole)), [whole]);
  const text = (k: (typeof TEXT)[number], label: string, more: object = {}) => <Field label={label}><Input value={t[k]} maxLength={120} onChange={(e) => setT({ ...t, [k]: e.target.value })} {...more} /></Field>;
  const digits = (s: string) => s.replace(/\D/g, '') || undefined;
  const choose = (k: keyof Filters, label: string, options: Array<[string, string]>) => <Field label={label}><Select value={f[k] ?? ''} onChange={(e) => go({ [k]: e.target.value || undefined })}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>;
  return (
    <form
      id="more-filters"
      aria-label="More filters"
      className="mb-5 space-y-4 rounded-card border border-line bg-panel p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const [payMin, payMax] = [digits(t.payMin), digits(t.payMax)];
        go({ ...Object.fromEntries((['title', 'company', 'recruiter', 'skills', 'place'] as const).map((k) => [k, t[k].trim() || undefined])), minYears: digits(t.minYears), payMin, payMax, payCurrency: payMin || payMax ? currency : undefined });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {text('title', 'Role')}
        {text('company', 'Company')}
        {text('recruiter', 'Recruiter or author')}
        {text('place', 'Place')}
        {text('skills', 'Skills', { placeholder: 'React, Node.js' })}
        {text('minYears', 'Asks for at least (years)', { inputMode: 'numeric' })}
        <Field label="Pay in a year" group>
          <div className="flex items-center gap-1.5">
            <Input aria-label="Lowest pay in a year" inputMode="numeric" value={t.payMin} onChange={(e) => setT({ ...t, payMin: e.target.value })} />
            <span className="text-sm text-muted">to</span>
            <Input aria-label="Highest pay in a year" inputMode="numeric" value={t.payMax} onChange={(e) => setT({ ...t, payMax: e.target.value })} />
          </div>
        </Field>
        <Field label="Currency"><Select value={currency} onChange={(e) => setCurrency(e.target.value)}>{[...new Set([...CURRENCIES, currency])].map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
        {choose('workMode', 'Work arrangement', [['', 'Any'], ...Object.entries(MODE)])}
        {choose('employmentType', 'Employment', [['', 'Any'], ...Object.entries(TYPE)])}
        {choose('platform', 'Platform of the post', [['', 'Any'], ...POST_PLATFORMS.map((p): [string, string] => [p, platformLabel(p) ?? p])])}
        {choose('verified', 'Checked by you', [['', 'Either'], ['true', 'Yes'], ['false', 'Not yet']])}
        {choose('risk', 'Risk', [['', 'Any'], ...RISK_LEVELS.map((r): [string, string] => [r, RISK_LABELS[r]]), ['ask', 'Suspicious or high']])}
        {choose('over', 'Expired and closed', [['', 'Leave out'], ['with', 'Show too'], ['only', 'Only these']])}
        {choose('hasContact', 'Contact details', [['', 'Any'], ['true', 'Given']])}
        {choose('hasLink', 'Application link', [['', 'Any'], ['true', 'Given']])}
      </div>
      <p className="text-[13px] text-muted">Openings that do not state their pay are left out when you filter by pay.</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" onClick={() => go(Object.fromEntries(MORE.map((k) => [k, undefined])))}>Clear these</Button>
        <Button type="submit" variant="primary">Apply filters</Button>
      </div>
    </form>
  );
}

/** The place as a coloured chip: the colour is the lane, the words say which place. */
function Place({ j, labels }: { j: any; labels: Record<number, string> }) {
  const text = j.lane === 'remote' ? 'Remote' : j.lane === 'freelance' ? 'Freelance' : j.lane === 'local' ? j.city || labels[j.locationTier] : j.city || short(j.location, 24) || 'Not given';
  return <Badge tone={LANE[j.lane]?.chip ?? 'default'} title={j.location ?? undefined}>{text}</Badge>;
}

function Discover() {
  const sp = useSearchParams();
  const router = useRouter();
  const labels = useLocationLabels();
  const profile = useApi<any>(['automation-scan'], '/automation/scan');
  const page = Number(sp.get('page') ?? 1);
  const f: Filters = Object.fromEntries(KEYS.map((k) => [k, sp.get(k) ?? undefined]).filter(([, v]) => v));
  // Never above the score from which you get an alert: what Home and the menu count is always in this list.
  const floor = String(Math.min(profile.data?.minMatchScore ?? 60, profile.data?.alerts?.threshold ?? 100));
  const min = f.minScore ?? floor;
  const go = (next: Filters & { page?: string }) => router.replace(`/jobs${qs({ ...f, page: undefined, ...next })}`, { scroll: false });

  const [text, setText] = useState(f.q ?? '');
  useEffect(() => setText(f.q ?? ''), [f.q]);
  useEffect(() => {
    if (text.trim() === (f.q ?? '')) return;
    const t = setTimeout(() => go({ q: text.trim() || undefined }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const { view: _view, ...asked } = f;
  const cards = f.view === 'cards';
  const extra = MORE.filter((k) => f[k] && k !== 'payCurrency').length;
  const [wide, setWide] = useState(extra > 0);
  const params = { ...asked, unscored: f.minScore ? undefined : 'true', minScore: Number(min) ? min : undefined, hideApplied: f.hideApplied ?? 'true', sort: f.sort ?? 'posted' };
  const res = useApi<any>(['jobs', 'discover', params, page], profile.isLoading ? null : `/jobs${qs({ ...params, counts: 'true', page, limit: LIMIT })}`, { keep: true });
  const stats = useApi<any>(['jobs', 'stats'], '/jobs/stats');
  const sources = useApi<any[]>(['job-sources'], '/job-sources');
  const searches = useApi<any[]>(['jobs', 'searches'], '/jobs/searches');
  const items: any[] = res.data?.items ?? [];
  const lanes = res.data?.lanes ?? {};
  const origins = res.data?.origins ?? {};
  /** Openings that only the lowest score leaves out. */
  const below: number = Number(min) ? (res.data?.below ?? 0) : 0;

  const [chosen, setChosen] = useState<string[]>([]);
  const here = items.filter((j) => chosen.includes(j._id)).map((j) => j._id as string);
  const [importOpen, setImportOpen] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [report, setReport] = useState<any>(null);
  const bulk = useAction((action: 'save' | 'hide') => api<any>('/jobs/bulk', { body: { ids: here, action } }).then((r) => ({ ...r, action })), { invalidate: [['jobs']], success: (r) => `${r.changed} ${r.action === 'save' ? 'saved' : 'hidden'}`, onSuccess: () => setChosen([]) });
  const draft = useAction(() => api<any>('/outreach/bulk', { body: { jobIds: here } }), { invalidate: [['jobs'], ['outreach'], ['applications']], onSuccess: (r) => { setChosen([]); setReport(r); } });
  const saveSearch = useAction(() => api('/jobs/searches', { body: { name: naming, params: { ...f, ...(f.minScore ? {} : { minScore: floor }) } } }), { invalidate: [['jobs', 'searches']], success: 'Search saved', onSuccess: () => setNaming(null) });
  const removeSearch = useAction((id: string) => api(`/jobs/searches/${id}`, { method: 'DELETE' }), { invalidate: [['jobs', 'searches']], success: 'Search deleted' });
  const open = (s: any) => { void api(`/jobs/searches/${s.id}/open`, { method: 'POST' }).then(() => searches.refetch()); router.replace(`/jobs${qs(s.params)}`); };

  const total = Object.values(lanes).reduce((a: number, b: any) => a + b, 0) as number;
  const sourceName = (k: string) => sources.data?.find((s) => s.key === k)?.label ?? k.replace(/^manual:?/, 'Pasted: ').replace(/_/g, ' ').replace(/: $/, '');
  const narrowed = Object.keys(f).some((k) => !['sort', 'lane', 'view'].includes(k));
  const view = VIEWS.find(([, , v]) => VIEW_KEYS.every((k) => (f[k] ?? '') === (v[k] ?? '')))?.[0] ?? 'own';
  const local = [labels[1], labels[2]].filter(Boolean).join(' and ');
  return (
    <>
      <PageHeader
        title="Job research"
        subtitle={`Every opening the scan found, scored against your profile. ${SORTS.find(([k]) => k === params.sort)?.[1] ?? 'Newest first'}.`}
        actions={
          <>
            <input type="search" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search jobs" placeholder="Search role, company, skill" className={`${pick} w-full font-normal sm:w-64`} />
            <Button onClick={() => setNaming(f.q ?? '')}>Save this search</Button>
            <Button onClick={() => setImportOpen(true)}><Plus className="size-4" /> Import job</Button>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Kind of opening" value={f.origin ?? ''} onChange={(v) => go({ origin: v || undefined })} items={[{ value: '', label: `All ${(origins.listing ?? 0) + (origins.post ?? 0)}` }, { value: 'listing', label: `Formal jobs ${origins.listing ?? 0}` }, { value: 'post', label: `Hiring posts ${origins.post ?? 0}` }]} />
        <div className="flex flex-wrap items-center gap-2.5">
          <Filter label="Show" value={view} onChange={(v) => { const x = VIEWS.find(([k]) => k === v); if (x) go({ ...Object.fromEntries(VIEW_KEYS.map((k) => [k, undefined])), ...x[2] }); }} options={[...(view === 'own' ? [['own', 'Own filters'] as [string, string]] : []), ...VIEWS.map(([k, l]): [string, string] => [k, l])]} />
          <Button size="sm" aria-expanded={wide} aria-controls="more-filters" onClick={() => setWide(!wide)}>More filters{extra ? ` (${extra})` : ''}</Button>
          <Segmented label="View" value={cards ? 'cards' : ''} onChange={(v) => go({ view: v || undefined, page: page > 1 ? String(page) : undefined })} items={[{ value: '', label: 'List' }, { value: 'cards', label: 'Cards' }]} />
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <Tabs label="Lane" value={f.lane ?? ''} onChange={(v) => go({ lane: v || undefined })} items={[{ value: '', label: 'All', count: total }, { value: 'local', label: local || 'Local', count: lanes.local ?? 0 }, { value: 'remote', label: 'Remote', count: lanes.remote ?? 0 }, { value: 'freelance', label: 'Freelance', count: lanes.freelance ?? 0 }, { value: 'other', label: 'Elsewhere', count: lanes.other ?? 0 }]} />
        <label className="flex items-center gap-2 text-[13px] text-soft"><input type="checkbox" className="size-4.5" checked={f.saved === 'true'} onChange={(e) => go({ saved: e.target.checked ? 'true' : undefined })} /> Saved only</label>
      </div>
      {!!searches.data?.length && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px]" role="group" aria-label="Saved searches">
          <Bookmark className="size-4 text-muted" aria-hidden />
          {searches.data.map((s) => (
            <span key={s.id} className="inline-flex items-center rounded-full border border-line-strong bg-panel">
              <button type="button" onClick={() => open(s)} className="py-1.5 pl-3 pr-1.5 font-medium hover:text-brand-2">{s.name}{s.fresh ? <span className="ml-1.5 font-semibold text-brand-2">{s.fresh >= 100 ? '100+' : s.fresh} new</span> : null}</button>
              <button type="button" onClick={() => confirm(`Delete the search “${s.name}”?`) && removeSearch.mutate(s.id)} aria-label={`Delete the search ${s.name}`} className="mr-1 grid size-6 place-items-center rounded-full text-muted hover:bg-panel-2"><X className="size-3.5" /></button>
            </span>
          ))}
        </div>
      )}
      <div className="mb-5 flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-card border border-line bg-panel px-3.5 py-3.5">
        <Filter label="Source" value={f.source ?? ''} onChange={(v) => go({ source: v || undefined })} options={[['', 'All sources'], ...Object.keys(stats.data?.bySource ?? {}).map((k): [string, string] => [k, sourceName(k)])]} />
        <Filter label="Posted" value={f.fresh ? 'fresh' : (f.postedWithinDays ?? '')} onChange={(v) => go({ fresh: v === 'fresh' ? 'true' : undefined, postedWithinDays: v && v !== 'fresh' ? v : undefined })} options={[['', 'Any time'], ['fresh', 'Found in 24 hours'], ['1', 'Last 24 hours'], ['3', 'Last 3 days'], ['7', 'Last 7 days'], ['30', 'Last 30 days']]} />
        <Filter label="Experience" value={f.maxYears ?? ''} onChange={(v) => go({ maxYears: v || undefined })} options={[['', 'Any'], ['1', 'Up to 1 year'], ['2', 'Up to 2 years'], ['4', 'Up to 4 years'], ['6', 'Up to 6 years'], ['10', 'Up to 10 years']]} />
        <Filter label="Min match" value={min} onChange={(v) => go({ minScore: v })} options={[...new Set([0, 50, 60, 70, 80, 90, Number(floor)])].sort((a, b) => a - b).map((n): [string, string] => [String(n), n ? `${n}%+` : 'Any'])} />
        <label className="flex items-center gap-2 text-[13px] text-soft"><input type="checkbox" className="size-4.5" checked={f.hideApplied !== 'false'} onChange={(e) => go({ hideApplied: e.target.checked ? undefined : 'false' })} /> Hide applied</label>
        <span className="sm:ml-auto"><Filter label="Sort" value={params.sort} onChange={(v) => go({ sort: v === 'posted' ? undefined : v })} options={SORTS} /></span>
      </div>
      {wide && <MoreFilters f={f} go={go} />}
      {here.length > 0 && (
        <div role="region" aria-label="Chosen jobs" className="mb-5 flex flex-wrap items-center gap-3 rounded-card bg-ink px-3.5 py-2.5 text-ink-text">
          <span className="text-sm font-semibold text-white">{here.length} selected</span>
          <span className="min-w-0 flex-1 basis-60 text-[13px]">Bulk actions draft one message per job. You still review each before it sends.</span>
          <Button size="sm" className="!border-ink-4 !bg-ink-3 !text-white" onClick={() => bulk.mutate('hide')} loading={bulk.isPending && bulk.variables === 'hide'}>Hide</Button>
          <Button size="sm" className="!border-ink-4 !bg-ink-3 !text-white" onClick={() => bulk.mutate('save')} loading={bulk.isPending && bulk.variables === 'save'}>Save</Button>
          <Button size="sm" variant="primary" disabled={here.length > 10} title={here.length > 10 ? 'At most 10 at once' : undefined} onClick={() => draft.mutate(undefined)} loading={draft.isPending}>Draft applications</Button>
        </div>
      )}
      {res.isLoading || profile.isLoading ? <Loading rows={6} /> : res.isError ? <ErrorBox error={res.error} retry={() => { if (profile.isError) void profile.refetch(); void res.refetch(); }} /> : !items.length ? (
        <Empty title={below ? `${below === 1 ? 'One opening is' : `${below} openings are`} below ${min}%` : stats.data && !Object.keys(stats.data.bySource ?? {}).length ? 'No listings yet' : 'No listing fits these filters'} body={below ? `Only a match from ${min}% is shown and counted here. The score comes from the skills in your profile.` : narrowed ? 'Take a filter away, or run a search.' : 'Run a search below, or import a listing you found yourself.'} action={below ? <Button variant="primary" onClick={() => go({ minScore: '0' })}>Show every score</Button> : narrowed ? <Button onClick={() => router.replace('/jobs?minScore=0')}>Clear the filters</Button> : undefined} />
      ) : (
        <>
          {below > 0 && <p className="mb-3 text-[13px] text-muted">{below === 1 ? 'One more opening is' : `${below} more openings are`} below {min}% and not counted above. <button type="button" className="font-semibold text-brand-2 hover:underline" onClick={() => go({ minScore: '0' })}>Show every score</button></p>}
          {cards ? <div className="space-y-3">{items.map((j) => <JobCard key={j._id} job={j} />)}</div> : <div className={table.wrap}>
            <table className={`${table.table} md:min-w-[860px]`}>
              <thead>
                <tr>
                  <th className={`${table.th} w-10`}><input type="checkbox" className="size-4.5" aria-label="Select all on this page" checked={here.length === items.length} onChange={(e) => setChosen(e.target.checked ? items.map((j) => j._id) : [])} /></th>
                  {['Role', 'Location', 'Source', 'Salary', 'Match', 'Posted'].map((h) => <th key={h} scope="col" className={cn(table.th, !['Role', 'Match'].includes(h) && 'max-md:hidden')}>{h}</th>)}
                  <th className={table.th}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((j) => {
                  const r = j.requirements;
                  const years = r?.minYears != null ? `${r.minYears}${r.maxYears ? `–${r.maxYears}` : '+'} yrs` : null;
                  const pay = j.salaryText || j.budget;
                  return (
                    <tr key={j._id} className={table.row}>
                      <td className={table.td}><input type="checkbox" className="size-4.5" aria-label={`Select ${j.title}`} checked={chosen.includes(j._id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, j._id] : chosen.filter((x) => x !== j._id))} /></td>
                      <td className={`${table.td} max-w-80`}>
                        <Link href={`/job/${j._id}`} className="block break-words text-sm font-semibold leading-snug hover:text-brand-2">{j.title}</Link>
                        <span className="mt-0.5 block text-[13px] text-muted">{[j.company ?? j.authorName ?? 'Company not given', years, j.origin === 'post' && j.company && j.authorName ? `by ${j.authorName}` : null].filter(Boolean).join(' · ')}</span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted md:hidden"><Place j={j} labels={labels} /> {[pay && short(pay, 22), age(j)].filter(Boolean).join(' · ')}</span>
                        <span className="mt-1 flex flex-wrap gap-1"><OriginBadge origin={j.origin} />{j.riskLevel && j.riskLevel !== 'low' && <RiskBadge level={j.riskLevel} />}</span>
                        {(j.saved || j.application || j.wordingWarnings?.length > 0 || j.injectionWarnings?.length > 0) && (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {j.saved && <Badge tone="brand">Saved</Badge>}
                            {j.application && <Badge tone="blue">{j.application.appliedAt ? 'Applied' : 'In your tracker'}</Badge>}
                            {(j.wordingWarnings?.length > 0 || j.injectionWarnings?.length > 0) && <Badge tone="amber" title="Open the job to see the sentence.">Check the wording</Badge>}
                          </span>
                        )}
                      </td>
                      <td className={cn(table.td, 'max-md:hidden')}><Place j={j} labels={labels} /></td>
                      <td className={cn(table.td, 'text-soft max-md:hidden')}>{short(j.sourceLabel ?? j.source, 22)}{j.sources?.length > 1 ? ` +${j.sources.length - 1}` : ''}</td>
                      <td className={cn(table.td, 'text-soft max-md:hidden')} title={pay ?? undefined}>{pay ? short(pay, 22) : <span className="text-muted">Not stated</span>}</td>
                      <td className={`${table.td} font-bold tabular-nums ${j.match?.score >= 75 ? 'text-ok' : j.match?.score >= 50 ? 'text-warn' : 'text-muted'}`}>{j.match?.score != null ? `${Math.round(j.match.score)}%` : <span className="font-normal" title={j.match ? 'The text says too little for a match number' : undefined}>{j.match ? 'too little said' : 'not scored'}</span>}</td>
                      <td className={cn(table.td, 'whitespace-nowrap text-[13px] text-muted max-md:hidden')}>{age(j).replace(' ago', '')}</td>
                      <td className={table.td}>{j.application ? <LinkButton size="sm" href={`/applications/${j.application.id}`} aria-label={`Open the application for ${j.title}`}>Open</LinkButton> : <LinkButton size="sm" href={applyHref(j)} aria-label={`${j.lane === 'freelance' ? 'Reply to' : 'Apply for'} ${j.title}`}>{j.lane === 'freelance' ? 'Reply' : 'Apply'}</LinkButton>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>}
          <p className="mt-3 text-[13px] text-muted">Showing {items.length} of {res.data.total}{f.fresh ? ' found in the last 24 hours' : ''}. The match says how well a listing fits your profile, not your chance of being hired.</p>
          <Pager page={page} total={res.data.total} limit={LIMIT} onPage={(p) => { setChosen([]); go({ page: p > 1 ? String(p) : undefined }); }} />
        </>
      )}
      <h2 className="mb-3 mt-9 text-lg font-bold">Find more</h2>
      <FindMore />

      <ImportJobModal open={importOpen} onClose={() => setImportOpen(false)} />
      <Modal open={naming !== null} onClose={() => setNaming(null)} title="Save this search">
        <form onSubmit={(e) => { e.preventDefault(); saveSearch.mutate(undefined); }} className="space-y-4">
          <Field label="Name"><Input autoFocus value={naming ?? ''} maxLength={60} onChange={(e) => setNaming(e.target.value)} placeholder="Remote React roles" /></Field>
          <p className="text-[13px] text-muted">The filters as they stand now are saved. The name then shows how many listings were found since you last opened it.</p>
          <div className="flex justify-end gap-2"><Button type="button" onClick={() => setNaming(null)}>Cancel</Button><Button type="submit" variant="primary" disabled={!naming?.trim()} loading={saveSearch.isPending}>Save</Button></div>
        </form>
      </Modal>
      <Modal open={!!report} onClose={() => setReport(null)} title={report?.drafted ? `${report.drafted} ${report.drafted === 1 ? 'draft is' : 'drafts are'} ready for your review` : 'No new draft was written'}>
        <ul className="divide-y divide-line text-sm">
          {report?.results.map((r: any) => (
            <li key={r.jobId} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0"><span className="block break-words font-medium">{r.title}</span>{r.note && <span className="block text-[13px] text-muted">{r.note}</span>}</span>
              <Badge tone={r.state === 'drafted' ? 'green' : r.state === 'exists' ? 'default' : 'red'}>{r.state === 'drafted' ? 'draft written' : r.state === 'exists' ? 'kept as it is' : 'not possible'}</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-muted">Nothing was sent. The drafts come from templates and your confirmed facts, and can be changed one by one.</p>
        <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setReport(null)}>Close</Button><LinkButton variant="primary" href="/messages">Review the drafts</LinkButton></div>
      </Modal>
    </>
  );
}

export default function Page() {
  return <Suspense fallback={<Loading rows={6} />}><Discover /></Suspense>;
}
