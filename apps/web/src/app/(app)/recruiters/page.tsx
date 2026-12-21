'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { RecruiterForm } from '@/components/recruiter-form';
import { Badge, Button, Card, Empty, Input, Loading, Modal, PageHeader, Pager, Select } from '@/components/ui';
import { qs } from '@/lib/api';
import { RECRUITER_STATUSES, fmtDate } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

export default function Recruiters() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [due, setDue] = useState(false);
  const [add, setAdd] = useState(false);
  const params = { page, limit: 25, q, status, followUpDue: due ? 'true' : '' };
  const list = useApi<any>(['recruiters', params], `/recruiters${qs(params)}`);
  return (
    <>
      <PageHeader title="Recruiter CRM" subtitle="Contacts, conversations and follow-ups. Outreach is drafted for you and only sent after your approval." actions={<Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" /> Add recruiter</Button>} />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <Input placeholder="Search name, company, email…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="max-w-sm" />
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-44" aria-label="Status">
            <option value="">All statuses</option>
            {RECRUITER_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </Select>
          <label className="flex items-center gap-1.5 text-sm text-muted"><input type="checkbox" checked={due} onChange={(e) => setDue(e.target.checked)} /> Follow-up due</label>
        </div>
        {list.isLoading ? <Loading /> : !list.data?.items.length ? (
          <Empty title="No recruiters yet" body="Add recruiters you find on LinkedIn, company sites or hiring posts. CareerOS never scrapes profiles." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr className="border-b border-line"><th className="py-2">Name</th><th>Company</th><th>Status</th><th>Last contact</th><th>Next follow-up</th></tr></thead>
                <tbody>
                  {list.data.items.map((r: any) => (
                    <tr key={r._id} className="border-b border-line/50 hover:bg-panel-2">
                      <td className="py-2"><Link href={`/recruiters/${r._id}`} className="hover:text-brand-2">{r.name}</Link><div className="text-xs text-muted">{r.role}</div></td>
                      <td>{r.company ?? '—'}</td>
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
      <Modal open={add} onClose={() => setAdd(false)} title="Add recruiter" wide>
        <RecruiterForm onDone={() => setAdd(false)} />
      </Modal>
    </>
  );
}
