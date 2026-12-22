'use client';

import { useState } from 'react';
import { Badge, Button, ErrorBox, Initials, Loading, Modal, Notice, Segmented } from '@/components/ui';
import { api } from '@/lib/api';
import { CONTACT_CATEGORY_LABELS, fmtDate, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const inv = [['recruiters'], ['recruiter'], ['contact-pairs'], ['communications'], ['company'], ['freelance'], ['applications']];
const MOVES: Record<string, [string, string]> = { history: ['conversation', 'conversations'], applications: ['application', 'applications'], messages: ['message', 'messages'], emails: ['email', 'emails'], leads: ['lead', 'leads'], projects: ['client project', 'client projects'] };
const FIELD: Record<string, string> = { email: 'email', phone: 'phone', linkedinUrl: 'LinkedIn', role: 'role', company: 'company', notes: 'notes', publicInfo: 'public info', tags: 'tags', goal: 'goal', sourceUrl: 'where you found them', lastContactedAt: 'last contact', nextFollowUpAt: 'next follow-up', status: 'status' };
const text = (field: string, v: any) => (field === 'category' ? (CONTACT_CATEGORY_LABELS[v as 'recruiter'] ?? v) : field === 'status' ? String(v).replace(/_/g, ' ') : v);

/** Two records side by side. You choose which one stays and, where they differ, whose value counts. */
export function MergeDialog({ a, b, onClose, onMerged }: { a: any; b: any; onClose: () => void; onMerged?: (keptId: string) => void }) {
  const [keep, setKeep] = useState<string>(a._id);
  const [other, first] = keep === a._id ? [b, a] : [a, b];
  const [take, setTake] = useState<string[]>([]);
  const p = useApi<any>(['contact-pairs', 'preview', keep, other._id], `/contacts/merge-preview?keep=${keep}&other=${other._id}`);
  const merge = useAction(() => api<any>(`/contacts/${keep}/merge`, { body: { otherId: other._id, take, confirm: true } }), { success: 'Joined into one contact. You can undo it on their page.', invalidate: inv, onSuccess: (r) => { onMerged?.(r.keptId); onClose(); } });
  const apart = useAction(() => api('/contacts/apart', { body: { a: a._id, b: b._id } }), { success: 'Noted. CareerOS will not ask again about these two.', invalidate: [['contact-pairs']], onSuccess: onClose });
  const moves = Object.entries(p.data?.moves ?? {}).filter(([, n]) => (n as number) > 0).map(([k, n]) => plural(n as number, ...MOVES[k]!));
  const adds = (p.data?.adds ?? []).filter((f: string) => FIELD[f]).map((f: string) => FIELD[f]);
  return (
    <Modal open onClose={onClose} title="Are these the same person?" wide>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {[a, b].map((x) => (
            <div key={x._id} className="min-w-0 rounded-card border border-line p-3.5">
              <div className="flex items-center gap-2.5"><Initials name={x.name} size="sm" round /><div className="min-w-0"><div className="break-words text-sm font-semibold">{x.name}</div><div className="break-words text-xs text-soft">{[x.role, x.company].filter(Boolean).join(' · ') || 'No role or company'}</div></div></div>
              <dl className="mt-2.5 space-y-0.5 text-xs text-soft">
                <div className="break-words">{x.email ?? 'No email'}{x.phone ? ` · ${x.phone}` : ''}</div>
                <div>Added {fmtDate(x.createdAt)}{x.lastContactedAt ? ` · last contact ${fmtDate(x.lastContactedAt)}` : ''}</div>
              </dl>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-sm">
          <span>Keep this record:</span>
          <Segmented label="Keep this record" value={keep} onChange={(v) => { setKeep(v); setTake([]); }} items={[a, b].map((x, i) => ({ value: x._id, label: `${i ? 'Right' : 'Left'}: ${x.name}`.slice(0, 40) }))} />
        </div>
        {p.isLoading ? <Loading rows={2} /> : p.isError ? <ErrorBox error={p.error} /> : (
          <>
            {p.data.conflicts.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="mb-1 text-[13px] font-semibold">They differ here. Whose value counts?</legend>
                {p.data.conflicts.map((c: any) => (
                  <div key={c.field} role="radiogroup" aria-label={c.label} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span className="w-24 shrink-0 text-soft">{c.label}</span>
                    {[c.keep, c.other].map((v, i) => (
                      <label key={i} className="flex min-w-0 items-center gap-2 break-words"><input type="radio" name={`merge-${c.field}`} checked={take.includes(c.field) === !!i} onChange={() => setTake(i ? [...take, c.field] : take.filter((x) => x !== c.field))} /> {text(c.field, v)}</label>
                    ))}
                  </div>
                ))}
              </fieldset>
            )}
            <ul className="list-disc space-y-1 pl-5 text-[13px] text-soft">
              <li>{adds.length ? `Taken over from the other record: ${adds.join(', ')}.` : 'Nothing is missing on the record you keep.'}</li>
              <li>{moves.length ? `Moved to ${first.name}: ${moves.join(', ')}.` : 'The other record has no conversations or links to move.'}</li>
              <li>The other record leaves your list. You can undo this.</li>
            </ul>
          </>
        )}
        {[a, b].some((x) => x.status === 'do_not_contact') && <Notice tone="amber">One of them is marked Do Not Contact. The joined contact keeps that mark.</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={() => apart.mutate(undefined)} loading={apart.isPending}>Two different people</Button>
          <Button variant="primary" onClick={() => merge.mutate(undefined)} loading={merge.isPending} disabled={!p.data}>Same person: join them</Button>
        </div>
      </div>
    </Modal>
  );
}

/** Every likely pair in your contacts, one after the other. */
export function DuplicateList({ onClose, onMerged }: { onClose: () => void; onMerged: (id: string) => void }) {
  const q = useApi<any[]>(['contact-pairs', 'all'], '/contacts/duplicates');
  const [pair, setPair] = useState<any>(null);
  if (pair) return <MergeDialog a={pair.a} b={pair.b} onClose={() => setPair(null)} onMerged={onMerged} />;
  return (
    <Modal open onClose={onClose} title="Possible duplicates" wide>
      {q.isLoading ? <Loading rows={2} /> : q.isError ? <ErrorBox error={q.error} /> : !q.data!.length ? <p className="text-sm text-muted">No two contacts look like the same person.</p> : (
        <ul className="divide-y divide-line-soft">
          {q.data!.map((x) => (
            <li key={`${x.a._id}${x.b._id}`} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-60"><div className="break-words font-semibold">{x.a.name} · {x.b.name}</div><div className="text-xs text-soft">{x.why}</div></div>
              <Badge tone={x.sure ? 'amber' : 'default'}>{x.sure ? 'Very likely' : 'Maybe'}</Badge>
              <Button size="sm" onClick={() => setPair(x)} aria-label={`Review ${x.a.name}`}>Review</Button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
