'use client';

import { useEffect, useState } from 'react';
import { Button, Input, Pick } from '@/components/ui';
import { MIN_SAMPLE, plural } from '@/lib/constants';
import { useApi } from '@/lib/hooks';

interface RoleRow { role: string; posts: number; employers: number }
/** The person's own order decides, among the roles with enough employers to count. */
export const firstRole = (roles?: RoleRow[]) => (roles?.find((r) => r.employers >= MIN_SAMPLE) ?? [...(roles ?? [])].sort((a, b) => b.employers - a.employers)[0])?.role ?? null;

/** Choose one of your target roles, or type another. Starts with the first role that has posts to compare with. */
export function RolePick({ value, onChange }: { value: string | null; onChange: (role: string) => void }) {
  const roles = useApi<RoleRow[]>(['skill-roles'], '/skill-intelligence/roles');
  const [other, setOther] = useState(false);
  const [draft, setDraft] = useState('');
  const start = firstRole(roles.data);
  useEffect(() => { if (!value && start) onChange(start); }, [value, start, onChange]);
  const custom = value && !roles.data?.some((r) => r.role === value) ? value : null;
  const choose = (r: string) => { setOther(false); onChange(r); };
  return (
    <>
      <Pick label="Role" className="w-64 max-w-[60vw]" value={other ? '*' : (value ?? '')} onChange={(e) => (e.target.value === '*' ? setOther(true) : choose(e.target.value))}>
        {!value && <option value="">No target roles yet</option>}
        {custom && <option value={custom}>{custom}</option>}
        {roles.data?.map((r) => <option key={r.role} value={r.role}>{r.role} ({plural(r.employers, 'employer')})</option>)}
        <option value="*">Another role…</option>
      </Pick>
      {other && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (draft.trim().length > 1) choose(draft.trim()); }}>
          <Input autoFocus aria-label="Another role" className="w-52" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Product Manager" maxLength={80} />
          <Button type="submit">Show plan</Button>
        </form>
      )}
    </>
  );
}
