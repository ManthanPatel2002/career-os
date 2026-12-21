'use client';

import { useState } from 'react';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { ApprovalDialog, PayloadView } from '@/components/approval';
import { Badge, Button, Card, Empty, Loading, Modal, Notice, PageHeader, Pager, Select } from '@/components/ui';
import { fmtDateTime } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

const TONE: Record<string, any> = { pending: 'amber', approved: 'brand', executed: 'green', rejected: 'default', expired: 'default', failed: 'red' };

export default function ApprovalsPage() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const list = useApi<any>(['approvals', status, page], `/approvals?limit=20&page=${page}${status ? `&status=${status}` : ''}`);
  const [open, setOpen] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<any>(null);
  const [code, setCode] = useState<string | null>(null);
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
                {a.status === 'pending' && (
                  <div className="mt-2">
                    <Button size="sm" variant="primary" onClick={() => setDeciding(a)}>Review and decide</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {list.data && <Pager page={page} total={list.data.total} limit={20} onPage={setPage} />}
      </Card>
      {deciding && <ApprovalDialog approval={deciding} onClose={() => setDeciding(null)} onApproved={(t) => { setDeciding(null); setCode(t); }} />}
      <Modal open={!!code} onClose={() => setCode(null)} title="Approved">
        <div className="space-y-3">
          <Notice tone="brand">
            Approved for exactly the content you reviewed. If an MCP client (for example via send_approved_email) asked for this, give it this one-time code. It works once, for this payload only, and expires in 15 minutes. CareerOS will not show it again.
          </Notice>
          <div className="flex items-center gap-2">
            <code data-testid="approval-code" className="min-w-0 flex-1 break-all rounded-lg border border-line bg-bg/40 p-2 font-mono text-xs">{code}</code>
            <Button size="sm" aria-label="Copy code" onClick={() => { navigator.clipboard?.writeText(code ?? '').then(() => toast.success('Copied'), () => toast.error('Copy failed: select and copy it by hand')); }}><Copy className="size-3.5" /></Button>
          </div>
          <div className="flex justify-end"><Button variant="primary" onClick={() => setCode(null)}>Done</Button></div>
        </div>
      </Modal>
    </>
  );
}
