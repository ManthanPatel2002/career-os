'use client';

import { ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useAction } from '@/lib/hooks';
import { Badge, Button, Modal, Notice } from './ui';

/** Render the exact payload the user is approving, readably. Values are text, never HTML. */
export function PayloadView({ payload }: { payload: unknown }) {
  if (payload === null || payload === undefined) return <span className="text-muted">—</span>;
  if (typeof payload !== 'object') return <span className="whitespace-pre-wrap break-words">{String(payload)}</span>;
  return (
    <dl className="space-y-2 text-sm">
      {Object.entries(payload as Record<string, unknown>).map(([k, v]) => (
        <div key={k} className="rounded-lg border border-line bg-bg/40 p-2">
          <dt className="mb-1 text-[11px] uppercase tracking-wide text-muted">{k.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
          <dd className="whitespace-pre-wrap break-words font-mono text-xs">{typeof v === 'string' ? v : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.join('\n') || 'none' : JSON.stringify(v, null, 2)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The confirmation screen for one external action. Approving returns a one-time token to the
 * caller, which then runs the action with exactly this payload.
 */
export function ApprovalDialog({ approval, onClose, onApproved }: { approval: any; onClose: () => void; onApproved: (token: string) => void }) {
  const decide = useAction((approve: boolean) => api<any>(`/approvals/${approval.id ?? approval._id}/decision`, { body: { approve } }), {
    invalidate: [['approvals']],
    onSuccess: (r) => {
      if (r.status === 'approved') onApproved(r.approvalToken);
      else onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title="Approve this external action?" wide>
      <div className="space-y-3">
        <Notice tone="amber">
          This sends, submits or changes something outside CareerOS. Check every field below. Nothing happens unless you approve, and the approval works once, for exactly this content, within 15 minutes.
        </Notice>
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge tone="red">{approval.tier}</Badge>
          {approval.platform && <Badge>{approval.platform}</Badge>}
          {approval.target && <Badge tone="brand">{approval.target}</Badge>}
          <Badge>requested by {approval.requestedBy}</Badge>
          {approval.expiresAt && <span className="text-xs text-muted">expires {fmtDateTime(approval.expiresAt)}</span>}
        </div>
        <div className="font-medium">{approval.summary}</div>
        <PayloadView payload={approval.payload} />
        <div className="flex justify-end gap-2">
          <Button onClick={() => decide.mutate(false)} disabled={decide.isPending}>
            Reject
          </Button>
          <Button variant="primary" onClick={() => decide.mutate(true)} loading={decide.isPending}>
            <ShieldCheck className="size-4" /> Approve and run
          </Button>
        </div>
      </div>
    </Modal>
  );
}
