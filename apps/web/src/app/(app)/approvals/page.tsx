'use client';

import { useState } from 'react';
import { PayloadView } from '@/components/approval';
import { Badge, Card, Empty, Loading, PageHeader, Pager, Select } from '@/components/ui';
import { fmtDateTime } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

const TONE: Record<string, any> = { pending: 'amber', approved: 'brand', executed: 'green', rejected: 'default', expired: 'default', failed: 'red' };

export default function ApprovalsPage() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const list = useApi<any>(['approvals', status, page], `/approvals?limit=20&page=${page}${status ? `&status=${status}` : ''}`);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHeader
        title="Approvals"
        subtitle="Every external action (send, submit, publish) is listed here with exactly what was shared. Approvals are one-time, payload-bound and expire after 15 minutes."
        actions={
          <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {Object.keys(TONE).map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        }
      />
      <Card>
        {list.isLoading ? <Loading /> : !list.data?.items?.length ? <Empty title="No approval requests yet" body="They appear when you (or an agent) prepare an external action." /> : (
          <ul className="divide-y divide-line">
            {list.data.items.map((a: any) => (
              <li key={a.id} className="py-3">
                <button className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpen(open === a.id ? null : a.id)}>
                  <Badge tone={TONE[a.status]}>{a.status}</Badge>
                  <span className="font-medium">{a.summary}</span>
                  <span className="text-xs text-muted">{a.action} · by {a.requestedBy} · {fmtDateTime(a.createdAt)}</span>
                </button>
                {open === a.id && <div className="mt-2"><PayloadView payload={a.payload} /></div>}
              </li>
            ))}
          </ul>
        )}
        {list.data && <Pager page={page} total={list.data.total} limit={20} onPage={setPage} />}
      </Card>
    </>
  );
}
