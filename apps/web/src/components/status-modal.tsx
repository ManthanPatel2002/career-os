'use client';

import { useState } from 'react';
import { APPLICATION_STATUS_LABELS } from '@/lib/constants';
import { Button, Field, Input, Modal, Notice, Select, Textarea } from './ui';

export interface SubmissionEvidence { note?: string; method?: string; reference?: string; submittedAt?: string }
/** Local calendar date as yyyy-mm-dd (toISOString would give the UTC day). */
const today = () => new Date().toLocaleDateString('en-CA');

/** Moving to "Applied" requires the user to confirm they submitted it themselves. */
export function ConfirmAppliedModal({ open, onClose, onConfirm, title }: { open: boolean; onClose: () => void; onConfirm: (e: SubmissionEvidence) => void; title: string }) {
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState('');
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(today);
  return (
    <Modal open={open} onClose={onClose} title={`Mark “${title}” as ${APPLICATION_STATUS_LABELS.applied}`}>
      <div className="space-y-3">
        <Notice tone="amber">CareerOS never submits applications. Only confirm if you submitted this application yourself on the official site.</Notice>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" />
          I submitted this application myself.
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Submitted on"><Input type="date" aria-label="Submitted on" max={today()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Where (optional)">
            <Select aria-label="Where you submitted it" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">—</option>
              <option value="company_site">Company site</option>
              <option value="job_board">Job board</option>
              <option value="email">Email</option>
              <option value="referral">Referral</option>
              <option value="in_person">In person</option>
              <option value="other">Other</option>
            </Select>
          </Field>
        </div>
        <Field label="Reference number (optional)"><Input aria-label="Reference number" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="From the confirmation page or email" /></Field>
        <p className="text-xs text-muted">CareerOS keeps a permanent copy of the job text, resume, cover letter and answers as they are now.</p>
        <Field label="Note (optional)">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Applied via company careers page…" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!checked} onClick={() => {
            // Today means "now"; an earlier day is stored as local noon so it never shifts to another date.
            onConfirm({ note: note || undefined, method: method || undefined, reference: reference || undefined, submittedAt: date && date !== today() ? new Date(`${date}T12:00:00`).toISOString() : undefined });
            setChecked(false); setNote(''); setMethod(''); setReference(''); setDate(today());
          }}>Confirm</Button>
        </div>
      </div>
    </Modal>
  );
}
