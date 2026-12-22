'use client';

import { useState } from 'react';
import { Button, Field, Input, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';

const TEXT = ['name', 'website', 'careersUrl', 'industry', 'headquarters', 'size', 'notes'] as const;
const LISTS = ['aliases', 'locations', 'products', 'tags'] as const;
type Form = Record<(typeof TEXT)[number] | (typeof LISTS)[number], string>;

/** Add or edit a target company. Every field except the name is optional: leave out what you do not know. */
export function CompanyForm({ initial, id, onDone }: { initial?: any; id?: string; onDone: (c: any) => void }) {
  const [f, setF] = useState<Form>(() => ({ ...Object.fromEntries(TEXT.map((k) => [k, initial?.[k] ?? ''])), ...Object.fromEntries(LISTS.map((k) => [k, (initial?.[k] ?? []).join(', ')])) }) as Form);
  const body = () => ({
    ...Object.fromEntries(TEXT.map((k) => [k, f[k].trim() || (k === 'name' ? '' : null)])),
    ...Object.fromEntries(LISTS.map((k) => [k, f[k].split(',').map((x) => x.trim()).filter(Boolean)])),
  });
  const save = useAction(() => api(id ? `/companies/${id}` : '/companies', { method: id ? 'PATCH' : 'POST', body: body() }), { success: 'Company saved', invalidate: [['companies'], ['company', id]], onSuccess: onDone });
  const input = (k: keyof Form, label: string, hint?: string, placeholder?: string) => <Field label={label} hint={hint}><Input value={f[k]} placeholder={placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        {input('name', 'Company name')}
        {input('aliases', 'Other names', 'comma separated; names it posts jobs under')}
        {input('website', 'Website', undefined, 'https://')}
        {input('careersUrl', 'Careers page', undefined, 'https://')}
        {input('industry', 'Industry')}
        {input('size', 'Size', 'as the company states it')}
        {input('headquarters', 'Headquarters')}
        {input('locations', 'Locations', 'comma separated')}
        {input('products', 'Products or services', 'comma separated')}
        {input('tags', 'Tags', 'comma separated')}
      </div>
      <Field label="Notes"><Textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="flex justify-end"><Button type="submit" variant="primary" disabled={!f.name.trim()} loading={save.isPending}>Save company</Button></div>
    </form>
  );
}
