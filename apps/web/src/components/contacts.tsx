'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ContactForm } from '@/components/contact-form';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, Modal, PageHeader, Pager, Select } from '@/components/ui';
import { qs } from '@/lib/api';
import { CONTACT_CATEGORIES, CONTACT_CATEGORY_LABELS, RECRUITER_STATUSES, fmtDate } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

type Focus = '' | 'due' | 'quiet';

/** All contacts, or one category of them (`preset`). */
export function ContactsPage({ preset }: { preset?: 'recruiter' }) {
  const [page, setPage] = useState(1);
  const [f, setF] = useState({ q: '', status: '', category: preset ?? '', focus: '' as Focus });
  const [add, setAdd] = useState(false);
  const set = (v: Partial<typeof f>) => { setF({ ...f, ...v }); setPage(1); };
  const params = { page, limit: 25, q: f.q, status: f.focus === 'quiet' ? '' : f.status, category: f.category, followUpDue: f.focus === 'due' ? 'true' : '', quiet: f.focus === 'quiet' ? 'true' : '' };
  const list = useApi<any>(['recruiters', params], `/contacts${qs(params)}`);
  const noun = preset ? 'recruiter' : 'contact';
  return (
    <>
      <PageHeader
        title={preset ? 'Recruiter CRM' : 'Contacts'}
        subtitle={preset ? <>Recruiters, conversations and follow-ups. <Link href="/contacts" className="text-brand-2">See all contacts</Link></> : 'Recruiters, managers, mentors, clients and everyone else you work with. Messages are drafted for you and sent only after your approval.'}
        actions={<Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" /> Add {noun}</Button>}
      />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <Input placeholder="Search name, company, email, tag…" value={f.q} onChange={(e) => set({ q: e.target.value })} className="max-w-sm" />
          {!preset && (
            <Select value={f.category} onChange={(e) => set({ category: e.target.value as 'recruiter' })} className="w-52" aria-label="Category">
              <option value="">All categories</option>
              {CONTACT_CATEGORIES.map((c) => <option key={c} value={c}>{CONTACT_CATEGORY_LABELS[c]}</option>)}
            </Select>
          )}
          <Select value={f.status} disabled={f.focus === 'quiet'} onChange={(e) => set({ status: e.target.value })} className="w-44" aria-label="Status">
            <option value="">All statuses</option>
            {RECRUITER_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </Select>
          <Select value={f.focus} onChange={(e) => set({ focus: e.target.value as Focus })} className="w-56" aria-label="Show">
            <option value="">Everyone</option>
            <option value="due">Follow-up due</option>
            <option value="quiet">Gone quiet (60+ days)</option>
          </Select>
        </div>
        {list.isLoading ? <Loading /> : list.isError ? <ErrorBox error={list.error} /> : !list.data?.items.length ? (
          <Empty title={f.q || f.status || f.focus || (!preset && f.category) ? 'No contacts match' : `No ${noun}s yet`} body="Add people you meet at work, events, on LinkedIn or on company sites. CareerOS never scrapes profiles or guesses contact details." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-sm">
                <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="py-2">Name</th><th>Company</th>{!preset && <th>Category</th>}<th>Status</th><th>Last contact</th><th>Next follow-up</th></tr></thead>
                <tbody>
                  {list.data.items.map((r: any) => (
                    <tr key={r._id} className="border-b border-line/50 hover:bg-panel-2">
                      <td className="py-2"><Link href={`/contacts/${r._id}`} className="hover:text-brand-2">{r.name}</Link><div className="text-xs text-muted">{[r.role, ...(r.tags ?? []).map((t: string) => `#${t}`)].filter(Boolean).join(' · ')}</div></td>
                      <td>{r.company ?? '—'}</td>
                      {!preset && <td>{CONTACT_CATEGORY_LABELS[r.category as 'recruiter'] ?? '—'}</td>}
                      <td><Badge tone={r.status === 'do_not_contact' ? 'red' : r.status === 'replied' || r.status === 'engaged' ? 'green' : 'default'}>{r.status.replace(/_/g, ' ')}</Badge></td>
                      <td>{fmtDate(r.lastContactedAt)}</td>
                      <td className={r.nextFollowUpAt && new Date(r.nextFollowUpAt) < new Date() ? 'text-accent' : ''}>{fmtDate(r.nextFollowUpAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={list.data.total} limit={25} onPage={setPage} />
          </>
        )}
      </Card>
      <Modal open={add} onClose={() => setAdd(false)} title={`Add ${noun}`} wide>
        <ContactForm onDone={() => setAdd(false)} />
      </Modal>
    </>
  );
}
