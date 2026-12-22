'use client';

import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApi } from '@/lib/hooks';
import { Button, Input, Select } from './ui';

export interface EvidenceLink { kind: string; id?: string | null; url?: string | null; label?: string | null; found?: boolean }
/** What the API accepts: without the looked-up state. */
export const linkInput = ({ kind, id, url, label }: EvidenceLink) => ({ kind, id: id ?? null, url: url ?? null, label: label ?? null });

/** Links to your own records or a web page, numbered so other fields can point at them. */
export function EvidenceLinks({ refs, onAdd, onRemove }: { refs: EvidenceLink[]; onAdd: (r: EvidenceLink) => void; onRemove: (i: number) => void }) {
  const [link, setLink] = useState('');
  const options = useApi<Array<{ kind: string; id: string; label: string }>>(['evidence-options'], '/evidence/options');
  const free = useMemo(() => (options.data ?? []).filter((o) => !refs.some((r) => r.kind === o.kind && r.id === o.id)), [options.data, refs]);
  return (
    <div>
      {refs.map((r, i) => (
        <div key={`${r.kind}${r.id ?? r.url}`} className="mb-1 flex items-center justify-between gap-2 rounded-lg border border-line px-2 py-1 text-sm">
          <span className="min-w-0 truncate">{i + 1}. {r.label ?? r.url ?? r.kind}{r.found === false ? ' (deleted)' : ''}</span>
          <button type="button" aria-label={`Remove evidence ${i + 1}`} onClick={() => onRemove(i)}><X className="size-3.5 text-muted" /></button>
        </div>
      ))}
      <div className="grid gap-2 sm:grid-cols-2">
        <Select aria-label="Link a record" value="" onChange={(e) => { const o = free.find((x) => `${x.kind}:${x.id}` === e.target.value); if (o) onAdd({ ...o, found: true }); }}>
          <option value="">Link a document, repository or profile item…</option>
          {free.map((o) => <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>{o.label} ({o.kind})</option>)}
        </Select>
        <div className="flex gap-2">
          <Input aria-label="Link a page" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
          <Button disabled={!/^https:\/\/\S+\.\S+/i.test(link)} onClick={() => { onAdd({ kind: 'link', url: link.trim(), label: link.trim(), found: true }); setLink(''); }}>Add</Button>
        </div>
      </div>
    </div>
  );
}
