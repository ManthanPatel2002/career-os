'use client';

import { CalendarClock, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { BriefAnalysis, NewProject } from '@/components/client-project';
import { ContactForm } from '@/components/contact-form';
import { ProposalCard } from '@/components/freelance-proposal';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Select, Textarea, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { FREELANCE_STATUS_LABELS, fmtDate, fmtDateTime, fromTimeInput, timeInput } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LABEL: Record<string, string> = FREELANCE_STATUS_LABELS;
const TONE: Record<string, Tone> = { proposal_ready: 'brand', proposal_sent: 'brand', discussion: 'amber', negotiation: 'amber', won: 'green', in_progress: 'brand', completed: 'green', lost: 'red' };
const inv = [['freelance'], ['recruiters'], ['recruiter']];

function NextStep({ x, save }: { x: any; save: (b: any) => void }) {
  const [text, setText] = useState<string>(x.nextStep?.text ?? '');
  const [at, setAt] = useState<string>(x.nextStep?.at ? timeInput(x.nextStep.at) : '');
  const dirty = text !== (x.nextStep?.text ?? '') || at !== (x.nextStep?.at ? timeInput(x.nextStep.at) : '');
  return (
    <form className="flex flex-wrap items-end gap-2.5" onSubmit={(e) => { e.preventDefault(); save({ nextStep: { text: text.trim(), at: at ? fromTimeInput(at) : null } }); }}>
      <div className="min-w-48 flex-1"><Field label="Next step"><Input value={text} maxLength={200} placeholder="Call them about the scope" onChange={(e) => setText(e.target.value)} /></Field></div>
      <Field label="When" hint="you get a reminder"><Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field>
      <Button type="submit" disabled={!dirty || text.trim().length < 2}>Save</Button>
      {x.nextStep && !dirty && <Button variant="ghost" onClick={() => save({ nextStep: null })}>Done</Button>}
    </form>
  );
}

/** One lead below the board: its proposal first, then everything else you know about it. */
export function LeadDetail({ id, editing, onEdit, onDirty, onProject, onRemoved }: { id: string; editing: boolean; onEdit: (on: boolean) => void; onDirty: (dirty: boolean) => void; onProject: (id: string) => void; onRemoved: () => void }) {
  const d = useApi<any>(['freelance', id], `/freelance/${id}`);
  const people = useApi<any>(['recruiters', 'pick'], '/contacts?limit=100&sort=name');
  const [starting, setStarting] = useState(false);
  const [adding, setAdding] = useState(false);
  const update = useAction((b: any) => api(`/freelance/${id}`, { method: 'PATCH', body: b }), { invalidate: inv, success: 'Saved' });
  const del = useAction(() => api(`/freelance/${id}`, { method: 'DELETE' }), { invalidate: inv, success: 'Removed', onSuccess: onRemoved });
  if (d.isLoading) return <Card><Loading rows={6} /></Card>;
  if (d.isError) return <ErrorBox error={d.error} retry={() => d.refetch()} />;
  const x = d.data;
  const contacts: any[] = people.data?.items ?? [];
  return (
    <div className="min-w-0 space-y-4">
      <ProposalCard lead={x} editing={editing} onEdit={onEdit} onDirty={onDirty} />
      <Card title="This lead">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={TONE[x.status] ?? 'default'}>{LABEL[x.status]}</Badge>
            {x.platform && <Badge>{x.platform}</Badge>}
            {x.budget && <Badge>Budget: {x.budget}</Badge>}
            {x.duration && <Badge>{x.duration}</Badge>}
            {x.deadline && <Badge tone="amber"><CalendarClock className="size-3" /> Due {fmtDate(x.deadline)}</Badge>}
            {x.url && <a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-brand-2 hover:underline">Open the post <ExternalLink className="size-3" /></a>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {x.next.length > 0 && <span className="text-xs text-muted">Move to:</span>}
            {x.next.map((s: string) => <Button key={s} size="sm" disabled={update.isPending} onClick={() => update.mutate({ status: s })}>{LABEL[s]}</Button>)}
            {x.status === 'won' && !x.project && <Button size="sm" variant="primary" onClick={() => setStarting(true)}>Start project</Button>}
            {x.project && <Button size="sm" variant="primary" onClick={() => onProject(x.project._id)}>Open project</Button>}
          </div>
          <NextStep key={JSON.stringify(x.nextStep)} x={x} save={(b) => update.mutate(b)} />
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="min-w-48 flex-1"><Field label="Client’s contact" hint="their address is used when you send by email"><Select value={x.contactId ?? ''} onChange={(e) => update.mutate({ contactId: e.target.value || null })}><option value="">Nobody linked</option>{x.contact && !contacts.some((c) => c._id === x.contactId) && <option value={x.contactId}>{x.contact.name}</option>}{contacts.map((c) => <option key={c._id} value={c._id}>{c.name}{c.company ? `, ${c.company}` : ''}{c.email ? '' : ' (no email)'}</option>)}</Select></Field></div>
            {x.contact ? <Link href={`/contacts/${x.contact._id}`} className="pb-2.5 text-[13px] font-semibold text-brand-2 hover:underline">Open contact</Link> : <Button onClick={() => setAdding(true)}>Add {x.client ? 'them' : 'one'} to contacts</Button>}
          </div>
          <Field label="Client’s brief" hint="paste it as they wrote it"><Textarea rows={4} placeholder={x.job?.description ? 'Taken from the published post. Paste a longer brief if the client sent one.' : 'Paste what the client wrote'} defaultValue={x.brief ?? ''} onBlur={(e) => e.target.value !== (x.brief ?? '') && update.mutate({ brief: e.target.value || null })} /></Field>
          {x.analysis && <details><summary className="cursor-pointer text-[13px] font-semibold text-brand-2">What the brief says, what to ask, what to watch</summary><div className="mt-3"><BriefAnalysis a={x.analysis} /></div></details>}
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Your rate" hint="only what you decide; never filled in for you"><Input defaultValue={x.rate ?? ''} onBlur={(e) => e.target.value !== (x.rate ?? '') && update.mutate({ rate: e.target.value || null })} /></Field>
            <Field label="Notes"><Textarea rows={2} defaultValue={x.notes ?? ''} onBlur={(e) => e.target.value !== (x.notes ?? '') && update.mutate({ notes: e.target.value || null })} /></Field>
          </div>
          <div>
            <h3 className="mb-1.5 text-xs font-semibold text-soft">History</h3>
            <ol className="space-y-1 text-xs text-muted">{(x.history ?? []).map((h: any, i: number) => <li key={i} className="break-words">{fmtDateTime(h.at)} · {LABEL[h.status] ?? h.status}{h.note ? ` · ${h.note}` : ''}</li>)}</ol>
          </div>
          {x.pastProposals?.length > 0 && <details className="text-xs text-muted"><summary className="cursor-pointer">Earlier proposals ({x.pastProposals.length})</summary>{x.pastProposals.map((p: any, i: number) => <div key={i} className="mt-2 rounded-lg border border-line p-2.5"><p>Sent {fmtDate(p.sentAt)}, ended as {LABEL[p.outcome]?.toLowerCase() ?? p.outcome}</p><p className="mt-1 whitespace-pre-line break-words text-text">{p.text}</p></div>)}</details>}
          {!x.project && <div className="flex justify-end"><Button size="sm" variant="ghost" loading={del.isPending} onClick={() => confirm(`Remove “${x.title}” and its proposal?`) && del.mutate(undefined)}>Remove from pipeline</Button></div>}
        </div>
      </Card>
      {starting && <NewProject lead={x} onClose={() => setStarting(false)} onCreated={onProject} />}
      {adding && <Modal open onClose={() => setAdding(false)} title="Add the client to your contacts" wide><ContactForm initial={{ name: x.client ?? '', category: 'client', sourceUrl: x.url ?? '' }} onDone={(c) => { setAdding(false); if (c?._id) update.mutate({ contactId: c._id }); }} /></Modal>}
    </div>
  );
}
