'use client';

import { Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, VerificationBadge, table } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDay } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
const CERT: Record<string, [string, 'green' | 'amber' | 'red' | 'default']> = { valid: ['Valid', 'green'], expiring: ['Expires soon', 'amber'], expired: ['Expired', 'red'], no_expiry: ['No end date', 'default'] };

function CertificateForm({ c, onClose }: { c: any | null; onClose: () => void }) {
  const [f, setF] = useState({ title: c?.title ?? '', organization: c?.issuer ?? '', startDate: c?.issued ?? '', expiresAt: c?.expiresAt ?? '', credentialId: c?.credentialId ?? '', url: c?.url ?? '' });
  const save = useAction(() => api(c ? `/profile/items/${c.id}` : '/profile/items', { method: c ? 'PATCH' : 'POST', body: { ...(c ? {} : { type: 'certification' }), title: f.title, organization: f.organization || null, startDate: f.startDate || null, expiresAt: f.expiresAt || null, credentialId: f.credentialId || null, url: f.url || null } }), { success: 'Certificate saved', invalidate: [['certificates'], ['items'], ['timeline'], ['skill-evidence']], onSuccess: onClose });
  const text = (k: keyof typeof f, label: string, hint?: string, placeholder?: string) => <Field label={label} hint={hint}><Input value={f[k]} placeholder={placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <Modal open onClose={onClose} title={c ? 'Edit certificate' : 'Add certificate'}>
      <div className="space-y-3">
        {text('title', 'Name')}
        {text('organization', 'Issued by')}
        <div className="grid gap-3 sm:grid-cols-2">{text('startDate', 'Issued', 'YYYY-MM', '2025-03')}{text('expiresAt', 'Valid until', 'YYYY-MM or YYYY-MM-DD', '2028-03')}</div>
        {text('credentialId', 'Certificate number', 'optional')}
        {text('url', 'Link to check it', 'optional', 'https://…')}
        <div className="flex justify-end"><Button variant="primary" disabled={!f.title.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

/** Certificates you have, and the ones you plan to get. */
export function Certificates({ planned, onOpen }: { planned: any[]; onOpen: (id: string) => void }) {
  const q = useApi<any[]>(['certificates'], '/growth/certificates');
  const [form, setForm] = useState<any | null | undefined>(undefined);
  return (
    <Card title="Certifications" flush actions={<Button size="sm" variant="ghost" onClick={() => setForm(null)}><Plus className="size-3.5" /> Add certificate</Button>}>
      {q.isLoading ? <div className="px-5 pb-5"><Loading rows={2} /></div> : q.isError ? <div className="px-5 pb-5"><ErrorBox error={q.error} retry={() => q.refetch()} /></div> : !q.data!.length && !planned.length ? (
        <p className="px-5 pb-5 text-sm text-soft">Certificates from your CV or profile appear here with their end dates.</p>
      ) : (
        <table className={table.table}>
          <thead><tr><th className={table.th}>Certificate</th><th className={table.th}>Status</th><th className={table.th}><span className="sr-only">Edit</span></th></tr></thead>
          <tbody>
            {q.data!.map((c) => (
              <tr key={c.id}>
                <td className={table.td}>
                  <span className="block break-words text-[13px] font-semibold">{c.title}</span>
                  <span className="block text-xs text-muted">{[c.issuer, c.issued && `issued ${c.issued}`, c.expiresAt && `valid until ${c.expiresAt}`, c.credentialId && `no. ${c.credentialId}`].filter(Boolean).join(' · ')}{c.url && <> · <a href={c.url} target="_blank" rel="noopener noreferrer" className={LINK}>check it</a></>}</span>
                  {c.verification !== 'verified' && <span className="mt-1 block"><VerificationBadge state={c.verification} /></span>}
                </td>
                <td className={table.td}><Badge tone={CERT[c.state][1]}>{c.state === 'expiring' ? `${c.daysLeft} ${c.daysLeft === 1 ? 'day' : 'days'} left` : CERT[c.state][0]}</Badge></td>
                <td className={table.td}><Button size="sm" variant="ghost" aria-label={`Edit ${c.title}`} onClick={() => setForm(c)}><Pencil className="size-3.5" /></Button></td>
              </tr>
            ))}
            {planned.map((l) => (
              <tr key={l._id}>
                <td className={table.td}>
                  <button type="button" onClick={() => onOpen(l._id)} className="block break-words text-left text-[13px] font-semibold hover:text-brand-2">{l.title}</button>
                  <span className="block text-xs text-muted">{l.targetDate ? `Planned for ${fmtDay(l.targetDate)}` : 'Planned'} · {l.url ? <a href={l.url} target="_blank" rel="noopener noreferrer" className={LINK}>check requirements on the issuer’s site</a> : 'check requirements on the issuer’s site'}</span>
                </td>
                <td className={table.td}><Badge tone={l.status === 'in_progress' ? 'brand' : 'default'}>{l.status === 'in_progress' ? 'In progress' : 'Not started'}</Badge></td>
                <td className={table.td} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="px-5 py-3.5 text-xs text-muted">You are reminded 60, 30 and 7 days before one runs out, by the daily check in <Link href="/automation" className={LINK}>Automation</Link>.</p>
      {form !== undefined && <CertificateForm c={form} onClose={() => setForm(undefined)} />}
    </Card>
  );
}
