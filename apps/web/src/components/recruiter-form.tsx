'use client';

import { useState } from 'react';
import { Button, Field, Input, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';

const BLANK = { name: '', company: '', role: '', email: '', linkedinUrl: '', phone: '', sourceUrl: '', publicInfo: '', notes: '' };

export function RecruiterForm({ initial, onDone, id }: { initial?: any; onDone: () => void; id?: string }) {
  const [f, setF] = useState<any>({ ...BLANK, ...initial });
  const body = () => Object.fromEntries(Object.entries(f).filter(([k]) => k in BLANK).map(([k, v]) => [k, v === '' ? null : v]));
  const save = useAction((force: boolean) => (id ? api(`/recruiters/${id}`, { method: 'PATCH', body: body() }) : api(`/recruiters${force ? '?force=true' : ''}`, { body: body() })), { success: 'Saved', invalidate: [['recruiters'], ['recruiter', id]], onSuccess: onDone });
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Company"><Input value={f.company ?? ''} onChange={(e) => set('company', e.target.value)} /></Field>
        <Field label="Role"><Input value={f.role ?? ''} onChange={(e) => set('role', e.target.value)} placeholder="Talent Acquisition, Engineering Manager…" /></Field>
        <Field label="Email"><Input type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="LinkedIn URL"><Input value={f.linkedinUrl ?? ''} onChange={(e) => set('linkedinUrl', e.target.value)} /></Field>
        <Field label="Phone"><Input value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Where you found them" hint="URL"><Input value={f.sourceUrl ?? ''} onChange={(e) => set('sourceUrl', e.target.value)} /></Field>
      </div>
      <Field label="Public info" hint="only what they published publicly"><Textarea rows={2} value={f.publicInfo ?? ''} onChange={(e) => set('publicInfo', e.target.value)} /></Field>
      <Field label="Notes"><Textarea rows={2} value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
      <div className="flex justify-end"><Button variant="primary" disabled={!f.name} loading={save.isPending} onClick={() => save.mutate(false, { onError: (e: any) => e.status === 409 && confirm(`${e.message}\nSave anyway?`) && save.mutate(true) })}>Save</Button></div>
    </div>
  );
}

