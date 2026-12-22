'use client';

import { useState } from 'react';
import { fromTimeInput, localDay } from '@/lib/constants';
import { Button, Field, Input, Modal, Notice } from './ui';

const monday = () => {
  for (let i = 1; i < 8; i++) if (new Date(`${localDay(i)}T12:00:00Z`).getUTCDay() === 1) return localDay(i);
  return localDay(7);
};

/** Choose when an email goes out. The time is part of what the user then approves. */
export function ScheduleModal({ onClose, onPick, pending }: { onClose: () => void; onPick: (iso: string) => void; pending?: boolean }) {
  const [at, setAt] = useState(`${localDay(1)}T09:30`);
  return (
    <Modal open onClose={onClose} title="Send later">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onPick(fromTimeInput(at)); }}>
        <div className="flex flex-wrap gap-2">
          {[['Tomorrow 09:30', localDay(1)], ['Monday 09:30', monday()]].map(([l, d]) => <Button key={l} type="button" size="sm" aria-pressed={at === `${d}T09:30`} onClick={() => setAt(`${d}T09:30`)}>{l}</Button>)}
        </div>
        <Field label="Send at (your time)"><Input type="datetime-local" className="w-60" required value={at} onChange={(e) => setAt(e.target.value)} /></Field>
        <Notice>Next you approve this exact text, address and time. Any change ends that approval. CareerOS must be running then: if it was off, the email is not sent late, and you are asked again.</Notice>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={pending} disabled={at.length < 16}>Next: check and approve</Button></div>
      </form>
    </Modal>
  );
}
