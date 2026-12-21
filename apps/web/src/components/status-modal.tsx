'use client';

import { useState } from 'react';
import { APPLICATION_STATUS_LABELS } from '@/lib/constants';
import { Button, Field, Modal, Notice, Textarea } from './ui';

/** Moving to "Applied" requires the user to confirm they submitted it themselves. */
export function ConfirmAppliedModal({ open, onClose, onConfirm, title }: { open: boolean; onClose: () => void; onConfirm: (note: string) => void; title: string }) {
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState('');
  return (
    <Modal open={open} onClose={onClose} title={`Mark “${title}” as ${APPLICATION_STATUS_LABELS.applied}`}>
      <div className="space-y-3">
        <Notice tone="amber">CareerOS never submits applications. Only confirm if you submitted this application yourself on the official site.</Notice>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" />
          I submitted this application myself.
        </label>
        <Field label="Note (optional)">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Applied via company careers page…" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!checked} onClick={() => { onConfirm(note); setChecked(false); setNote(''); }}>Confirm</Button>
        </div>
      </div>
    </Modal>
  );
}
