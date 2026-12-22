'use client';

import { Plus, Scale } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CompanyForm } from '@/components/company-form';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, Modal, PageHeader, cn, table, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { COMPANY_STAGES, COMPANY_STAGE_LABELS, type CompanyStage, daysAgo, fmtDate, plural, shortWhen } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const MAX_COMPARE = 4;
const STAGE_COLOUR: Record<CompanyStage, string> = { interested: '#c2c6c0', researching: '#8d949c', following: '#5b6169', networking: '#1d5fd1', job_found: '#1d5fd1', applied: '#0e7c66', interviewing: '#0e7c66', offer: '#15171a', not_interested: '#e4e6e1' };
const STAGE_TONE: Record<CompanyStage, Tone> = { interested: 'default', researching: 'default', following: 'default', networking: 'default', job_found: 'blue', applied: 'blue', interviewing: 'green', offer: 'green', not_interested: 'default' };

/** What to do next, with its day. A day that has passed stands out. */
function NextStep({ step }: { step: any }) {
  if (!step) return <span className="text-muted">Not interested</span>;
  const late = step.kind === 'follow_up' && step.at && new Date(step.at) < new Date() && shortWhen(step.at) !== shortWhen(new Date());
  return <Link href={step.href} className={cn('hover:text-brand-2 hover:underline', late && 'font-semibold text-warn')}>{step.text}{step.at ? ` · ${late ? 'since ' : ''}${shortWhen(step.at)}` : ''}</Link>;
}

export default function CompaniesPage() {
  const router = useRouter();
  const list = useApi<any[]>(['companies'], '/companies');
  const ideas = useApi<any[]>(['companies', 'suggestions'], '/companies/suggestions');
  const [q, setQ] = useState('');
  const [stage, setStage] = useState<CompanyStage | ''>('');
  const [add, setAdd] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const [showRest, setMore] = useState<boolean | null>(null);
  const inv = [['companies']];
  const addIdea = useAction((name: string) => api('/companies', { body: { name } }), { success: 'Added to your companies', invalidate: inv });
  const move = useAction((v: { id: string; stage: string }) => api(`/companies/${v.id}/stage`, { body: { stage: v.stage } }), { success: 'Stage updated', invalidate: inv });
  const all = list.data ?? [];
  const shown = all.filter((c) => (!stage || c.stage === stage) && (!q || [c.name, c.industry, c.headquarters, ...(c.aliases ?? []), ...(c.tags ?? []), ...(c.stack ?? [])].some((x) => x?.toLowerCase().includes(q.trim().toLowerCase()))));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-MAX_COMPARE)));
  const strong = (ideas.data ?? []).filter((i) => i.suggested);
  const rest = (ideas.data ?? []).filter((i) => !i.suggested);
  // Nothing stands out: show the other companies at once, instead of an empty card.
  const more = showRest ?? !strong.length;
  const adding = (name: string) => addIdea.isPending && addIdea.variables === name;
  return (
    <>
      <PageHeader
        title="Target companies"
        subtitle="Companies you want to work for, tracked from first interest to offer. Research comes only from public sources, with dates."
        actions={
          <>
            <Input placeholder="Search name, industry, stack, tag" aria-label="Search companies" value={q} onChange={(e) => setQ(e.target.value)} className="w-60" />
            <Button disabled={picked.length < 2} title={picked.length < 2 ? `Tick two to ${MAX_COMPARE} companies first` : undefined} onClick={() => setCompare(true)}><Scale className="size-4" /> Compare selected{picked.length ? ` (${picked.length})` : ''}</Button>
            <Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" /> Add company</Button>
          </>
        }
      />
      <div className="space-y-5">
        <div role="group" aria-label="Stage" className="grid grid-cols-3 gap-2 sm:grid-cols-5 xl:grid-cols-9">
          {COMPANY_STAGES.map((s) => (
            <button key={s} type="button" aria-pressed={stage === s} onClick={() => setStage(stage === s ? '' : s)} style={{ borderTopColor: STAGE_COLOUR[s] }} className={cn('min-w-0 rounded-card border border-t-[3px] border-line bg-panel px-3 py-2 text-left transition hover:bg-panel-2', stage === s && 'ring-2 ring-brand/50')}>
              <span className="block text-xs font-semibold text-soft">{COMPANY_STAGE_LABELS[s]}</span>
              <span className="block font-head text-[22px] font-bold leading-tight tabular-nums">{list.isLoading ? '–' : all.filter((c) => c.stage === s).length}</span>
            </button>
          ))}
        </div>
        {list.isLoading ? <Loading /> : list.isError ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !shown.length ? (
          <Empty title={all.length ? 'No companies match' : 'No target companies yet'} body={all.length ? 'Clear the search or choose another stage.' : 'Add one yourself, or pick from the companies already in your job research below.'} action={all.length ? <Button size="sm" onClick={() => { setQ(''); setStage(''); }}>Show all companies</Button> : undefined} />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead><tr><th className={table.th}>Company</th><th className={cn(table.th, 'max-lg:hidden')}>Industry</th><th className={table.th}>Stage</th><th className={cn(table.th, 'max-lg:hidden')}>Stack (from posts)</th><th className={cn(table.th, 'whitespace-normal')}>Open matches</th><th className={cn(table.th, 'max-md:hidden')}>Contacts</th><th className={cn(table.th, 'max-md:hidden')}>Next step</th></tr></thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c._id} className={cn(table.row, 'hover:bg-panel-2')}>
                    <th scope="row" className={cn(table.td, 'min-w-44 text-left font-normal')}>
                      <div className="flex items-start gap-2.5">
                        <input type="checkbox" className="mt-1" aria-label={`Compare ${c.name}`} checked={picked.includes(c._id)} onChange={() => toggle(c._id)} />
                        <div className="min-w-0">
                          <Link href={`/companies/${c._id}`} className="break-words text-[13px] font-semibold hover:text-brand-2">{c.name}</Link>
                          <div className="text-xs text-soft">{[c.headquarters || c.locations?.[0], c.lookedAt ? `researched ${daysAgo(c.lookedAt)}` : 'not researched'].filter(Boolean).join(' · ')}</div>
                          <div className="text-xs text-muted">{[c.boardFollowed && 'job board followed', c.researchCount ? plural(c.researchCount, 'research note') : null, c.applications ? plural(c.applications, 'application') : null].filter(Boolean).join(' · ')}</div>
                          <div className="mt-1 text-xs md:hidden"><NextStep step={c.nextStep} /></div>
                        </div>
                      </div>
                    </th>
                    <td className={cn(table.td, 'max-lg:hidden')}>{c.industry || <span className="text-muted">Not set</span>}</td>
                    <td className={table.td}>
                      <Badge tone={STAGE_TONE[c.stage as CompanyStage]}>{COMPANY_STAGE_LABELS[c.stage as CompanyStage]}</Badge>
                      {c.suggestion && <button type="button" className="mt-1 block text-left text-xs text-brand-2 hover:underline" title={c.suggestion.why} onClick={() => move.mutate({ id: c._id, stage: c.suggestion.stage })}>Move to {COMPANY_STAGE_LABELS[c.suggestion.stage as CompanyStage]}?</button>}
                    </td>
                    <td className={cn(table.td, 'text-[13px] max-lg:hidden')}>{c.stack.length ? c.stack.join(', ') : <span className="text-muted">Unknown</span>}</td>
                    <td className={table.td} title={`${plural(c.openRoles, 'open role')} seen${c.bestMatch != null ? `, best match ${c.bestMatch}%` : ''}`}><span className="font-bold tabular-nums">{c.fittingRoles}</span>{c.openRoles > c.fittingRoles && <span className="text-xs text-muted"> of {c.openRoles}</span>}</td>
                    <td className={cn(table.td, 'tabular-nums max-md:hidden')}>{c.contacts}</td>
                    <td className={cn(table.td, 'min-w-36 text-[13px] max-md:hidden')}><NextStep step={c.nextStep} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Card>
          <div className="flex flex-wrap items-center gap-4">
            <div className="min-w-60 flex-1">
              <h2 className="text-base font-bold">Suggested companies</h2>
              <p className="mt-1 text-[13px] text-soft">Posted 3 or more roles that match your profile in the last 60 days. Add one to start tracking it.</p>
            </div>
            {ideas.isLoading ? <span className="text-sm text-muted">Looking…</span> : strong.map((i) => (
              <button key={i.name} type="button" disabled={adding(i.name)} onClick={() => addIdea.mutate(i.name)} className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-panel-2 px-3 py-1 text-left text-[13px] font-semibold hover:bg-brand/10 disabled:opacity-50"><Plus className="size-3.5 shrink-0" /> <span className="sr-only">Add</span> {i.name} · {plural(i.recentFits, 'role')}</button>
            ))}
          </div>
          {ideas.isError && <ErrorBox error={ideas.error} retry={() => ideas.refetch()} />}
          {!ideas.isLoading && !ideas.isError && !strong.length && <p className="mt-3 text-sm text-muted">None right now. {rest.length ? 'Other companies in your research are below.' : 'Companies appear here as your job research grows.'}</p>}
          {rest.length > 0 && (
            <div className="mt-4 border-t border-line-soft pt-3">
              <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="text-[13px] font-semibold text-brand-2 hover:underline">{more ? 'Hide' : 'Show'} {plural(rest.length, 'other company', 'other companies')} in your job research</button>
              {more && (
                <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {rest.map((i) => (
                    <li key={i.name} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium" title={i.name}>{i.name}</div>
                        <div className="text-xs text-muted">{[i.applications ? plural(i.applications, 'application') : null, plural(i.openRoles, 'open role'), i.bestMatch != null && `best match ${i.bestMatch}%`].filter(Boolean).join(' · ')}</div>
                      </div>
                      <Button size="sm" aria-label={`Add ${i.name}`} loading={adding(i.name)} onClick={() => addIdea.mutate(i.name)}><Plus className="size-3.5" /> Add</Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      </div>
      <Modal open={add} onClose={() => setAdd(false)} title="Add company" wide>
        <CompanyForm onDone={(c) => router.push(`/companies/${c._id}`)} />
      </Modal>
      {compare && <CompareModal ids={picked} onClose={() => setCompare(false)} />}
    </>
  );
}

/** Side-by-side figures. A dash means "not known", which is not the same as zero. */
function CompareModal({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const c = useApi<any[]>(['companies', 'compare', ids], `/companies/compare?ids=${ids.join(',')}`);
  const rows: Array<[string, (x: any) => React.ReactNode]> = [
    ['Stage', (x) => COMPANY_STAGE_LABELS[x.stage as CompanyStage]],
    ['Industry', (x) => x.industry],
    ['Size', (x) => x.size],
    ['Headquarters', (x) => x.headquarters],
    ['Best match', (x) => x.bestMatch],
    ['Open roles seen', (x) => `${x.openRoles} (${x.fittingRoles} fit you)`],
    ['Pay stated in posts', (x) => x.pay.join(', ')],
    ['Work modes in posts', (x) => Object.entries(x.workModes).map(([k, n]) => `${k} ${n}`).join(', ')],
    ['Skills in posts', (x) => x.tech.map((t: any) => `${t.skill}${t.mine ? ' ✓' : ''}`).join(', ')],
    ['Last post seen', (x) => (x.lastPostAt ? fmtDate(x.lastPostAt) : null)],
    ['Contacts', (x) => x.contacts],
    ['Applications', (x) => x.applications],
    ['Research notes', (x) => x.researchCount],
  ];
  return (
    <Modal open onClose={onClose} title="Compare companies" wide>
      {c.isLoading ? <Loading /> : c.isError ? <ErrorBox error={c.error} /> : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left"><th className="py-2"><span className="sr-only">Figure</span></th>{c.data!.map((x) => <th key={x._id} scope="col" className="px-2 py-2">{x.name}</th>)}</tr></thead>
            <tbody>
              {rows.map(([label, get]) => (
                <tr key={label} className="border-b border-line/50 align-top"><th scope="row" className="whitespace-nowrap py-2 pr-3 text-left text-xs font-normal text-muted">{label}</th>{c.data!.map((x) => { const v = get(x); return <td key={x._id} className="px-2 py-2">{v === null || v === undefined || v === '' ? '—' : v}</td>; })}</tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted">✓ marks skills in your profile. Figures cover only posts CareerOS has seen, not the company’s full hiring.</p>
        </div>
      )}
    </Modal>
  );
}
