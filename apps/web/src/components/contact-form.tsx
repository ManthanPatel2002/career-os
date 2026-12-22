'use client';

import { useState } from 'react';
import { Button, Field, Input, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { CONTACT_CATEGORIES, CONTACT_CATEGORY_LABELS } from '@/lib/constants';
import { useAction } from '@/lib/hooks';

const BLANK = { category: 'recruiter', goal: '', name: '', company: '', role: '', email: '', linkedinUrl: '', phone: '', sourceUrl: '', publicInfo: '', notes: '' };

export function ContactForm({ initial, onDone, id }: { initial?: any; onDone: (contact?: any) => void; id?: string }) {
  const [f, setF] = useState<any>({ ...BLANK, ...initial });
  const [tags, setTags] = useState<string>((initial?.tags ?? []).join(', '));
  const body = () => ({ ...Object.fromEntries(Object.entries(f).filter(([k]) => k in BLANK).map(([k, v]) => [k, v === '' ? null : v])), tags: tags.split(',').map((t) => t.trim()).filter(Boolean) });
  const save = useAction((force: boolean) => (id ? api(`/contacts/${id}`, { method: 'PATCH', body: body() }) : api(`/contacts${force ? '?force=true' : ''}`, { body: body() })), { success: 'Saved', invalidate: [['recruiters'], ['recruiter', id], ['contact-pairs'], ['company'], ['companies'], ['freelance']], onSuccess: onDone });
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="How you know them"><Select value={f.category ?? 'recruiter'} onChange={(e) => set('category', e.target.value)}>{CONTACT_CATEGORIES.map((c) => <option key={c} value={c}>{CONTACT_CATEGORY_LABELS[c]}</option>)}</Select></Field>
        <Field label="Company"><Input value={f.company ?? ''} onChange={(e) => set('company', e.target.value)} /></Field>
        <Field label="Role"><Input value={f.role ?? ''} onChange={(e) => set('role', e.target.value)} placeholder="Talent Acquisition, Engineering Manager…" /></Field>
        <Field label="Email"><Input type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="LinkedIn URL"><Input value={f.linkedinUrl ?? ''} onChange={(e) => set('linkedinUrl', e.target.value)} /></Field>
        <Field label="Phone"><Input value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Where you found them" hint="URL"><Input value={f.sourceUrl ?? ''} onChange={(e) => set('sourceUrl', e.target.value)} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Goal" hint="what you want from this contact"><Input value={f.goal ?? ''} onChange={(e) => set('goal', e.target.value)} placeholder="Advice on moving into management" /></Field>
        <Field label="Tags" hint="comma separated"><Input value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
      </div>
      <Field label="Public info" hint="only what they published publicly"><Textarea rows={2} value={f.publicInfo ?? ''} onChange={(e) => set('publicInfo', e.target.value)} /></Field>
      <Field label="Notes"><Textarea rows={2} value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
      <div className="flex justify-end"><Button variant="primary" disabled={!f.name} loading={save.isPending} onClick={() => save.mutate(false, { onError: (e: any) => e.status === 409 && confirm(`${e.message}\nSave anyway?`) && save.mutate(true) })}>Save</Button></div>
    </div>
  );
}

