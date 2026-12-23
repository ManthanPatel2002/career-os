'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { CHANNEL } from '@/components/comm-history';
import { ContactForm } from '@/components/contact-form';
import { DuplicateList } from '@/components/contact-merge';
import { ContactPanel } from '@/components/contact-panel';
import { Badge, Button, Empty, ErrorBox, Input, Loading, Modal, PageHeader, Pager, Select, Split, cn, table, type Tone } from '@/components/ui';
import { qs } from '@/lib/api';
import { CONTACT_CATEGORIES, CONTACT_CATEGORY_LABELS, CONTACT_STAGE_LABELS, RECRUITER_STATUSES, RECRUITER_STATUS_LABELS, dayInput, daysAgo, localDay, plural, shortWhen } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

type Focus = '' | 'due' | 'quiet';
const LIMIT = 25;
const TONE: Record<string, Tone> = { recruiter: 'blue', hiring_manager: 'blue', mentor: 'green', client: 'amber' };
const MANY: Record<string, string> = { recruiter: 'Recruiters', hiring_manager: 'Hiring managers', colleague: 'Former colleagues', mentor: 'Mentors', founder: 'Founders', client: 'Clients', professional: 'Other professionals', community: 'Community', collaborator: 'Collaborators' };
/** Short names for the narrow column. */
const SHORT: Record<string, string> = { ...CHANNEL, linkedin_message: 'LinkedIn', linkedin_connection: 'LinkedIn' };
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Due({ at }: { at?: string | null }) {
  if (!at) return <span className="text-muted">—</span>;
  const day = dayInput(at);
  if (day < localDay()) return <span className="font-semibold text-warn">Overdue · {shortWhen(at)}</span>;
  return day === localDay() ? <span className="font-semibold text-accent">Today</span> : <>{shortWhen(at)}</>;
}
const linked = (l: any) => [l?.applications && plural(l.applications, 'application'), l?.leads && plural(l.leads, 'lead'), l?.projects && plural(l.projects, 'project')].filter(Boolean).join(', ');

/** All contacts, or one category of them (`preset`). */
export function ContactsPage(p: { preset?: 'recruiter' }) {
  return <Suspense><Contacts {...p} /></Suspense>;
}

function Contacts({ preset }: { preset?: 'recruiter' }) {
  const sp = useSearchParams();
  const [page, setPage] = useState(1);
  const [f, setF] = useState({ q: sp.get('q') ?? '', status: '', category: (preset ?? sp.get('category') ?? '') as string, focus: (sp.get('due') ? 'due' : '') as Focus });
  const [open, setOpen] = useState<string | null>(sp.get('open'));
  const [add, setAdd] = useState(false);
  const [pairs, setPairs] = useState(false);
  const set = (v: Partial<typeof f>) => { setF({ ...f, ...v }); setPage(1); setOpen(null); };
  const params = { page, limit: LIMIT, q: f.q, status: f.focus === 'quiet' || f.status.startsWith('stage:') ? '' : f.status, stage: f.focus !== 'quiet' && f.status.startsWith('stage:') ? f.status.slice(6) : '', category: f.category, followUpDue: f.focus === 'due' ? 'true' : '', quiet: f.focus === 'quiet' ? 'true' : '' };
  const list = useApi<any>(['recruiters', params], `/contacts${qs(params)}`);
  const sum = useApi<any>(['recruiters', 'summary'], '/contacts/summary');
  const twins = useApi<any[]>(['contact-pairs', 'all'], '/contacts/duplicates');
  const noun = preset ? 'recruiter' : 'contact';
  const items: any[] = list.data?.items ?? [];
  const chosen = open ?? items[0]?._id ?? null;
  const pill = (on: boolean, amber = false) => cn('inline-flex min-h-8 items-center rounded-full px-3 text-[13px] font-semibold transition', on ? (amber ? 'bg-warn text-white' : 'bg-text text-white') : amber ? 'bg-warn-soft text-warn hover:bg-warn/20' : 'bg-line-soft text-soft hover:bg-line');
  const filtered = !!(f.q || f.status || f.focus || (!preset && f.category));
  return (
    <>
      <PageHeader
        title={preset ? 'Recruiters' : 'Contacts'}
        subtitle={preset ? <>Recruiters, conversations and follow-ups. <Link href="/contacts" className="font-semibold text-brand-2">See all contacts</Link></> : 'Recruiters, hiring managers, colleagues, mentors and clients, with every conversation and the next follow-up.'}
        actions={
          <>
            <Input placeholder="Search name, company, tag" aria-label="Search contacts" value={f.q} onChange={(e) => set({ q: e.target.value })} className="w-52" />
            <Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" /> Add {noun}</Button>
          </>
        }
      />
      <div className={cn('mb-5 flex flex-wrap items-center gap-2', open && 'max-xl:hidden')}>
        {!preset && (
          <div role="group" aria-label="Category" className="contents">
            <button type="button" aria-pressed={!f.category && !f.focus} className={pill(!f.category && !f.focus)} onClick={() => set({ category: '', focus: '' })}>All{sum.data ? ` · ${sum.data.total}` : ''}</button>
            {CONTACT_CATEGORIES.filter((c) => sum.data?.categories[c] || f.category === c).map((c) => <button key={c} type="button" aria-pressed={f.category === c} className={pill(f.category === c)} onClick={() => set({ category: f.category === c ? '' : c })}>{MANY[c]} · {sum.data?.categories[c] ?? 0}</button>)}
          </div>
        )}
        <button type="button" aria-pressed={f.focus === 'due'} className={pill(f.focus === 'due', true)} onClick={() => set({ focus: f.focus === 'due' ? '' : 'due' })}>Follow-up due{sum.data && !preset ? ` · ${sum.data.due}` : ''}</button>
        <button type="button" aria-pressed={f.focus === 'quiet'} className={pill(f.focus === 'quiet')} title="Nothing from either side for 60 days" onClick={() => set({ focus: f.focus === 'quiet' ? '' : 'quiet' })}>Gone quiet</button>
        <Select value={f.status} disabled={f.focus === 'quiet'} onChange={(e) => set({ status: e.target.value })} className="!h-8 !w-36 !py-0 text-[13px]" aria-label="Status">
          <option value="">Any status</option>
          {RECRUITER_STATUSES.map((s) => <option key={s} value={s}>{RECRUITER_STATUS_LABELS[s]}</option>)}
          <option value="stage:not_contacted">{CONTACT_STAGE_LABELS.not_contacted}</option>
          <option value="stage:drafted">{CONTACT_STAGE_LABELS.drafted}</option>
        </Select>
        {!!twins.data?.length && <button type="button" className="text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => setPairs(true)}>{plural(twins.data.length, 'possible duplicate')}: review</button>}
      </div>
      {list.isLoading ? <Loading /> : list.isError ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !items.length ? (
        <Empty title={filtered ? 'No contacts match' : `No ${noun}s yet`} body={filtered ? 'Clear the search or choose another group.' : 'Add people you meet at work, events, on LinkedIn or on company sites. CareerOS never scrapes profiles or guesses contact details.'} action={filtered ? <Button size="sm" onClick={() => set({ q: '', status: '', focus: '', category: preset ?? '' })}>Show all</Button> : undefined} />
      ) : (
        <Split
          side
          open={!!open}
          onBack={() => setOpen(null)}
          back={preset ? 'Recruiters' : 'Contacts'}
          list={
            <>
              <div className={table.wrap}>
                <table className={table.table}>
                  <thead><tr><th className={table.th}>Name</th><th className={cn(table.th, 'max-sm:hidden')}>Relationship</th><th className={cn(table.th, 'max-md:hidden')}>Last contact</th><th className={table.th}>Next follow-up</th><th className={cn(table.th, 'max-md:hidden')}>Linked</th></tr></thead>
                  <tbody>
                    {items.map((r) => (
                      <tr key={r._id} aria-current={chosen === r._id || undefined} onClick={() => setOpen(r._id)} className={cn(table.row, 'cursor-pointer hover:bg-panel-2', chosen === r._id && 'xl:bg-brand-soft/60')}>
                        <th scope="row" className={cn(table.td, 'min-w-40 text-left font-normal')}>
                          <button type="button" className="break-words text-left text-[13px] font-semibold hover:text-brand-2" onClick={(e) => { e.stopPropagation(); setOpen(r._id); }}>{r.name}</button>
                          <div className="break-words text-xs text-soft">{[r.role, r.company].filter(Boolean).join(' · ')}</div>
                          <div className="mt-1 sm:hidden"><Badge tone={TONE[r.category]}>{CONTACT_CATEGORY_LABELS[r.category as 'recruiter'] ?? 'Contact'}</Badge></div>
                          {r.status === 'do_not_contact' ? <Badge tone="red">do not contact</Badge> : (r.stage || r.status !== 'new') && <span className="mt-0.5 block text-xs text-muted">{r.stage ? CONTACT_STAGE_LABELS[r.stage as 'drafted'] : RECRUITER_STATUS_LABELS[r.status as 'new']}</span>}
                        </th>
                        <td className={cn(table.td, 'max-sm:hidden')}><Badge tone={TONE[r.category]}>{CONTACT_CATEGORY_LABELS[r.category as 'recruiter'] ?? 'Contact'}</Badge></td>
                        <td className={cn(table.td, 'text-[13px] max-md:hidden')}>{r.lastContactedAt ? `${upper(daysAgo(r.lastContactedAt))}${r.lastChannel ? ` · ${SHORT[r.lastChannel] ?? r.lastChannel}` : ''}` : <span className="text-muted">Not yet</span>}</td>
                        <td className={cn(table.td, 'text-[13px]')}><Due at={r.nextFollowUpAt} /></td>
                        <td className={cn(table.td, 'text-[13px] max-md:hidden')}>{linked(r.linked) || <span className="text-muted">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager page={page} total={list.data.total} limit={LIMIT} onPage={(n) => { setPage(n); setOpen(null); }} />
            </>
          }
          detail={chosen ? <ContactPanel key={chosen} id={chosen} onMerged={setOpen} /> : null}
        />
      )}
      <Modal open={add} onClose={() => setAdd(false)} title={`Add ${noun}`} wide>
        <ContactForm onDone={() => setAdd(false)} />
      </Modal>
      {pairs && <DuplicateList onClose={() => setPairs(false)} onMerged={setOpen} />}
    </>
  );
}
