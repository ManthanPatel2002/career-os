'use client';

import { Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CHANNEL, CommHistory, type HistoryEvent } from '@/components/comm-history';
import { ContactForm } from '@/components/contact-form';
import { MergeDialog } from '@/components/contact-merge';
import { Button, Card, ErrorBox, Field, Initials, Input, LinkButton, Loading, Modal, Notice, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { CONTACT_CATEGORY_LABELS, INTERACTION_CHANNELS, CONTACT_STAGE_LABELS, RECRUITER_STATUSES, RECRUITER_STATUS_LABELS, RELATIONSHIP_LABELS, dayInput, fmtDate, fromTimeInput, platformLabel, plural, timeInput } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const invOf = (id: string) => [['recruiter', id], ['recruiters'], ['communications'], ['company'], ['companies']];
/** The morning of a day, on the person's own clock. */
export const morningOf = (day: string) => fromTimeInput(`${day}T09:00`);

/** Write down a call, a talk or a reply that CareerOS could not see. */
export function LogInteraction({ contact, onClose }: { contact: { _id: string; name: string }; onClose: () => void }) {
  const [f, setF] = useState({ channel: 'linkedin_message', direction: 'inbound', summary: '', at: timeInput(new Date()), next: '' });
  const save = useAction(() => api(`/contacts/${contact._id}/communications`, { body: { channel: f.channel, direction: f.direction, summary: f.summary, occurredAt: f.at ? fromTimeInput(f.at) : undefined, nextFollowUpAt: f.next ? morningOf(f.next) : undefined } }), { invalidate: invOf(contact._id), success: 'Logged', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Log an interaction with ${contact.name}`}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Who started it"><Select value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })}><option value="inbound">They reached out</option><option value="outbound">I reached out</option></Select></Field>
          <Field label="How"><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{INTERACTION_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL[c]}</option>)}</Select></Field>
          <Field label="When"><Input type="datetime-local" value={f.at} max={timeInput(new Date())} onChange={(e) => setF({ ...f, at: e.target.value })} /></Field>
          <Field label="Next follow-up" hint="optional"><Input type="date" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
        </div>
        <Field label="What was said"><Textarea rows={3} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} placeholder="Summary of the message or call" /></Field>
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={!f.summary.trim() || !f.at} loading={save.isPending}>Log</Button></div>
      </form>
    </Modal>
  );
}

function Tags({ tags, onSave }: { tags: string[]; onSave: (tags: string[]) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const add = () => {
    const t = (draft ?? '').trim();
    if (t && !tags.includes(t)) onSave([...tags, t]);
    setDraft(null);
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {tags.map((t) => <span key={t} className="inline-flex min-h-6 items-center gap-1 break-all rounded-full bg-line-soft pl-2.25 pr-1 text-xs font-medium text-soft">{t}<button type="button" aria-label={`Remove tag ${t}`} className="grid size-5 place-items-center rounded-full hover:bg-line" onClick={() => onSave(tags.filter((x) => x !== t))}><X className="size-3" /></button></span>)}
      {draft === null
        ? <button type="button" className="inline-flex min-h-6 items-center gap-1 rounded-full bg-line-soft px-2.25 text-xs font-medium text-soft hover:bg-line" onClick={() => setDraft('')}><Plus className="size-3" /> tag</button>
        : <Input autoFocus aria-label="New tag" value={draft} maxLength={60} className="!h-7 !w-28 text-xs" onChange={(e) => setDraft(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') setDraft(null); }} />}
    </div>
  );
}

const relationWords = (r: { from: number; to: number; talks: number }) => [`${plural(r.to, 'message')} or talks from you`, `${r.from} from them`, r.talks ? `${plural(r.talks, 'talk')} in person or by phone` : ''].filter(Boolean).join(', ');

/** Everything about one person. Shown beside the list, and on their own page (`full`). */
export function ContactPanel({ id, full, onMerged }: { id: string; full?: boolean; onMerged?: (id: string) => void }) {
  const q = useApi<any>(['recruiter', id], `/contacts/${id}`);
  const twins = useApi<any[]>(['contact-pairs', id], `/contacts/duplicates?of=${id}`);
  const merges = useApi<any[]>(['recruiter', id, 'merges'], `/contacts/${id}/merges`);
  const [edit, setEdit] = useState(false);
  const [log, setLog] = useState(false);
  const [merge, setMerge] = useState<any>(null);
  const inv = invOf(id);
  const set = useAction((b: any) => api(`/contacts/${id}`, { method: 'PATCH', body: b }), { invalidate: inv, success: 'Saved' });
  const undo = useAction((m: string) => api(`/contacts/merges/${m}/undo`, { method: 'POST' }), { invalidate: [...inv, ['contact-pairs'], ['freelance'], ['applications']], success: 'Two contacts again' });
  if (q.isLoading) return <Card><Loading rows={5} /></Card>;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const x = q.data;
  const twin = twins.data?.[0];
  const blocked = x.status === 'do_not_contact';
  const events: HistoryEvent[] = [
    { at: x.createdAt, text: 'Contact added' },
    ...(x.applications ?? []).filter((a: any) => a.appliedAt).map((a: any) => ({ at: a.appliedAt, text: `You applied: ${a.title}`, href: `/applications/${a._id}` })),
  ];
  return (
    <Card className="min-w-0">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Initials name={x.name} size="lg" round />
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-[17px] font-bold leading-snug">{full ? x.name : <Link href={`/contacts/${id}`} className="hover:text-brand-2">{x.name}</Link>}</h2>
            <p className="break-words text-[13px] text-soft">{[x.role, x.company].filter(Boolean).join(' · ') || CONTACT_CATEGORY_LABELS[x.category as 'recruiter']}</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setEdit(true)}>Edit</Button>
        </div>
        {blocked && <Notice tone="red">Marked Do Not Contact: outreach is blocked.</Notice>}
        {x.stage && <Notice tone={x.stage === 'follow_up' ? 'amber' : 'brand'}>{CONTACT_STAGE_LABELS[x.stage as 'drafted']}{x.stage === 'drafted' && <>. <Link href={`/contacts/${id}`} className="font-semibold text-brand-2 hover:underline">See the draft</Link></>}</Notice>}
        <Tags tags={x.tags ?? []} onSave={(tags) => set.mutate({ tags })} />
        <dl className="space-y-1.5 text-[13px]">
          <div><dt className="inline text-soft">Profile: </dt><dd className="inline">{x.linkedinUrl ? <a href={x.linkedinUrl} target="_blank" rel="noopener noreferrer" className="text-brand-2 hover:underline">public LinkedIn page ↗</a> : x.profileUrl ? <a href={x.profileUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-brand-2 hover:underline">page on {platformLabel(x.platform) ?? 'their site'} ↗</a> : 'not saved'}</dd></div>
          {x.platform && <div><dt className="inline text-soft">Found on: </dt><dd className="inline">{platformLabel(x.platform)}{x.sourceUrl && <> · <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-brand-2 hover:underline">the post ↗</a></>}</dd></div>}
          <div className="break-words"><dt className="inline text-soft">Email: </dt><dd className="inline">{x.email ?? 'not known · only stored if they share it'}</dd></div>
          {x.phone && <div><dt className="inline text-soft">Phone: </dt><dd className="inline">{x.phone}</dd></div>}
          <div><dt className="inline text-soft">Last contact: </dt><dd className="inline">{x.lastContactedAt ? fmtDate(x.lastContactedAt) : 'not yet'}</dd></div>
          <div><dt className="inline text-soft">Relationship: </dt><dd className="inline">{RELATIONSHIP_LABELS[x.relationship.level as 'none']}{x.relationship.level !== 'none' && <span className="text-muted"> · in the last year {relationWords(x.relationship)}</span>}</dd></div>
          {!full && x.jobs?.length > 0 && <div className="break-words"><dt className="inline text-soft">Openings: </dt><dd className="inline">{x.jobs.slice(0, 3).map((j: any, i: number) => <span key={j._id}>{i ? ', ' : ''}<Link href={`/job/${j._id}`} className="text-brand-2 hover:underline">{j.title}</Link></span>)}{x.jobs.length > 3 ? ` and ${x.jobs.length - 3} more` : ''}</dd></div>}
          {x.goal && <div className="break-words"><dt className="inline text-soft">Goal: </dt><dd className="inline">{x.goal}</dd></div>}
          {x.publicInfo && <div className="break-words"><dt className="inline text-soft">Public info: </dt><dd className="inline">{x.publicInfo}</dd></div>}
          {x.notes && <div className="whitespace-pre-wrap break-words"><dt className="inline text-soft">Notes: </dt><dd className="inline">{x.notes}</dd></div>}
        </dl>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Status"><Select value={x.status} className="!h-9 !py-0 text-[13px]" onChange={(e) => set.mutate({ status: e.target.value })}>{RECRUITER_STATUSES.map((s) => <option key={s} value={s}>{RECRUITER_STATUS_LABELS[s]}</option>)}</Select></Field>
          <Field label="Next follow-up"><Input type="date" className="!h-9 !py-0 text-[13px]" value={dayInput(x.nextFollowUpAt)} onChange={(e) => set.mutate({ nextFollowUpAt: e.target.value ? morningOf(e.target.value) : null })} /></Field>
        </div>
        {twin && <Notice tone="amber">Possible duplicate: “{twin.b.name}”{twin.b.company ? ` (${twin.b.company})` : ''}. {twin.why}. <button type="button" className="font-semibold text-brand-2 underline" onClick={() => setMerge(twin)}>Review merge</button></Notice>}
        {merges.data?.map((m) => <p key={m._id} className="text-xs text-soft">Joined with “{m.otherName}” on {fmtDate(m.createdAt)}. <button type="button" className="font-semibold text-brand-2 hover:underline" onClick={() => undo.mutate(m._id)}>Undo</button></p>)}
        <div>
          <h3 className="mb-2 text-xs font-semibold text-soft">History</h3>
          <CommHistory of={`contactId=${id}`} hide="contact" show={full ? 12 : 5} events={events} />
        </div>
        <div className="flex flex-wrap gap-2">
          {!blocked && <LinkButton href={`/messages?recruiterId=${id}`} variant="primary" className="flex-1">{x.communications?.some((c: any) => c.direction === 'inbound') ? 'Draft reply' : 'Draft message'}</LinkButton>}
          <Button onClick={() => setLog(true)}>Log interaction</Button>
        </div>
        {!full && <Link href={`/contacts/${id}`} className="inline-block text-[13px] font-semibold text-brand-2 hover:underline">Open their page →</Link>}
      </div>
      <Modal open={edit} onClose={() => setEdit(false)} title="Edit contact" wide><ContactForm id={id} initial={x} onDone={() => setEdit(false)} /></Modal>
      {log && <LogInteraction contact={x} onClose={() => setLog(false)} />}
      {merge && <MergeDialog a={merge.a} b={merge.b} onClose={() => setMerge(null)} onMerged={onMerged} />}
    </Card>
  );
}
