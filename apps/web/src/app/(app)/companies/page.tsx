'use client';

import { Plus, Scale } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CompanyForm } from '@/components/company-form';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, MatchRing, Modal, PageHeader, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { COMPANY_STAGES, COMPANY_STAGE_LABELS, type CompanyStage, fmtDate } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const MAX_COMPARE = 4;

export default function CompaniesPage() {
  const router = useRouter();
  const list = useApi<any[]>(['companies'], '/companies');
  const ideas = useApi<any[]>(['companies', 'suggestions'], '/companies/suggestions');
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [add, setAdd] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const inv = [['companies']];
  const addIdea = useAction((name: string) => api('/companies', { body: { name } }), { success: 'Added to your companies', invalidate: inv });
  const move = useAction((v: { id: string; stage: string }) => api(`/companies/${v.id}/stage`, { body: { stage: v.stage } }), { success: 'Stage updated', invalidate: inv });
  const all = list.data ?? [];
  const shown = all.filter((c) => (!stage || c.stage === stage) && (!q || [c.name, c.industry, ...(c.aliases ?? []), ...(c.tags ?? [])].some((x) => x?.toLowerCase().includes(q.toLowerCase()))));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-MAX_COMPARE)));
  return (
    <>
      <PageHeader
        title="Target Companies"
        subtitle="Companies you want to work with. Roles, contacts and applications are counted from your own records."
        actions={
          <>
            <Button disabled={picked.length < 2} onClick={() => setCompare(true)}><Scale className="size-4" /> Compare{picked.length ? ` (${picked.length})` : ''}</Button>
            <Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" /> Add company</Button>
          </>
        }
      />
      <div className="space-y-4">
        <Card>
          <div className="mb-3 flex flex-wrap gap-2">
            <Input placeholder="Search name, industry, tag…" aria-label="Search companies" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
            <Select value={stage} onChange={(e) => setStage(e.target.value)} className="w-52" aria-label="Stage">
              <option value="">All stages ({all.length})</option>
              {COMPANY_STAGES.map((s) => <option key={s} value={s}>{COMPANY_STAGE_LABELS[s]} ({all.filter((c) => c.stage === s).length})</option>)}
            </Select>
          </div>
          {list.isLoading ? <Loading /> : list.isError ? <ErrorBox error={list.error} /> : !shown.length ? (
            <Empty title={all.length ? 'No companies match' : 'No target companies yet'} body="Add one yourself, or pick from the companies already in your job research below." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-sm">
                <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="w-8 py-2"><span className="sr-only">Compare</span></th><th>Company</th><th>Stage</th><th>Best match</th><th>Open roles</th><th>Contacts</th><th>Applications</th></tr></thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c._id} className="border-b border-line/50 hover:bg-panel-2">
                      <td className="py-2"><input type="checkbox" aria-label={`Compare ${c.name}`} checked={picked.includes(c._id)} onChange={() => toggle(c._id)} /></td>
                      <td className="py-2 pr-3">
                        <Link href={`/companies/${c._id}`} className="font-medium hover:text-brand-2">{c.name}</Link>
                        <div className="text-xs text-muted">{[c.industry, c.boardFollowed && 'job board followed', c.researchCount ? `${c.researchCount} research note${c.researchCount > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="pr-3">
                        <Badge tone={c.stage === 'offer' || c.stage === 'interviewing' ? 'green' : c.stage === 'not_interested' ? 'default' : 'brand'}>{COMPANY_STAGE_LABELS[c.stage as CompanyStage]}</Badge>
                        {c.suggestion && (
                          <button className="mt-1 block text-left text-xs text-brand-2 hover:underline" title={c.suggestion.why} onClick={() => move.mutate({ id: c._id, stage: c.suggestion.stage })}>
                            Move to {COMPANY_STAGE_LABELS[c.suggestion.stage as CompanyStage]}?
                          </button>
                        )}
                      </td>
                      <td>{c.bestMatch == null ? <span className="text-muted">—</span> : <MatchRing score={c.bestMatch} size={36} />}</td>
                      <td>{c.openRoles}{c.fittingRoles ? <span className="text-xs text-muted"> ({c.fittingRoles} fit)</span> : null}</td>
                      <td>{c.contacts}</td>
                      <td>{c.applications}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="From your job research">
          {ideas.isLoading ? <Loading rows={2} /> : ideas.isError ? <ErrorBox error={ideas.error} /> : !ideas.data?.length ? <p className="text-sm text-muted">No other companies in your open jobs or applications.</p> : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {ideas.data.map((i) => (
                <li key={i.name} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium" title={i.name}>{i.name}</div>
                    <div className="text-xs text-muted">{[i.applications ? `${i.applications} application${i.applications > 1 ? 's' : ''}` : null, `${i.openRoles} open role${i.openRoles === 1 ? '' : 's'}`, i.bestMatch != null && `best match ${i.bestMatch}`].filter(Boolean).join(' · ')}</div>
                  </div>
                  <Button size="sm" aria-label={`Add ${i.name}`} loading={addIdea.isPending && addIdea.variables === i.name} onClick={() => addIdea.mutate(i.name)}><Plus className="size-3.5" /> Add</Button>
                </li>
              ))}
            </ul>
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
        <div className="overflow-x-auto">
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
