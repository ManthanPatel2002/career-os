'use client';

import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EditOpening, FactRow, KnownFacts, OpeningFactsList, OriginalText, PasteText, RiskBadge, RiskReasons } from '@/components/post-parts';
import { ResumeForJob, useTailor } from '@/components/resume/connections';
import { Badge, Button, Card, ErrorBox, LinkButton, Loading, MatchPill, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { AUTHOR_TYPE_LABELS, CONTACT_WAY_LABELS, POST_KINDS, POST_KIND_LABELS, ago, fmtDate } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const SAME: Record<string, string> = { same: 'You already have this opening', repost: 'Posted again: you already have this opening', update: 'A newer text of an opening you have', similar: 'This may be an opening you already have' };
const SURE: Record<string, string> = { high: 'clear', medium: 'probably', low: 'not sure' };

function Opening({ o, choice, onChoice, onEdit, onRemove, open, single, onTailor, tailoring }: { onTailor?: () => void; tailoring: boolean; o: any; choice: string | null | undefined; onChoice: (v: string | null) => void; onEdit: () => void; onRemove: () => void; open: boolean; single: boolean }) {
  return (
    <Card title={o.title?.value ?? 'No role found'} actions={open && <>{onTailor && <Button size="sm" onClick={onTailor} loading={tailoring}>Create tailored resume</Button>}<Button size="sm" onClick={onEdit}>Correct</Button>{!single && <Button size="sm" variant="ghost" onClick={onRemove} aria-label={`${o.title?.value ?? 'This'} is not an opening`}>Not an opening</Button>}</>}>
      <div className="-mt-1 mb-3 flex flex-wrap items-center gap-2"><MatchPill score={o.score} /><RiskBadge level={o.trust?.level} /></div>
      <KnownFacts known={o.known} />
      {o.score == null && o.known && <p className="text-[13px] text-muted">Too little for a match number.</p>}
      {(o.matched?.length > 0 || o.missing?.length > 0) && <p className="mt-1.5 text-[13px]">{o.matched?.length > 0 && <span>You have: {o.matched.join(', ')}. </span>}{o.missing?.length > 0 && <span className="text-muted">Not in your profile: {o.missing.join(', ')}.</span>}</p>}
      <div className="mt-3"><OpeningFactsList o={o} /></div>
      {o.trust?.reasons?.length > 0 && <div className="mt-3 border-t border-line pt-3"><h3 className="mb-2 font-sans text-[13px] font-semibold text-soft">Worth checking</h3><RiskReasons reasons={o.trust.reasons} /></div>}
      {o.same && open && (
        <fieldset className="mt-4 rounded-btn bg-panel-2 p-3.5 text-sm">
          <legend className="sr-only">Same opening</legend>
          <p className="font-semibold">{SAME[o.same.relation]}</p>
          <p className="mt-0.5 text-[13px] text-muted"><Link href={`/job/${o.same.jobId}`} className="font-semibold text-brand-2 hover:underline">{o.same.title}{o.same.company ? `, ${o.same.company}` : ''}</Link>. {o.same.why.join('. ')}.</p>
          <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-2">
            <label className="flex items-center gap-2"><input type="radio" className="size-4.5" checked={choice === o.same.jobId} onChange={() => onChoice(o.same.jobId)} /> Same opening, keep both sources</label>
            <label className="flex items-center gap-2"><input type="radio" className="size-4.5" checked={choice === null} onChange={() => onChoice(null)} /> Another opening</label>
          </div>
        </fieldset>
      )}
    </Card>
  );
}

/** A post: what it is, what was read with the words it comes from, and your decision. */
const HINT: Record<string, string> = { opening: 'a job opening', project: 'an offer of freelance work', not_opening: 'something else than an opening' };

export function PostDetail({ id, onDone }: { id: string; onDone: () => void }) {
  const q = useApi<any>(['posts', 'one', id], `/posts/${id}`);
  const lists = [['posts'], ['jobs'], ['recruiters'], ['contacts']];
  const tailor = useTailor();
  const [editing, setEditing] = useState<string | null>(null);
  const [join, setJoin] = useState<Record<string, string | null>>({});
  const patch = useAction((body: object) => api<any>(`/posts/${id}`, { method: 'PATCH', body }), { invalidate: lists, success: 'Saved', wait: true, onSuccess: () => setEditing(null) });
  const accept = useAction((body: object) => api<any>(`/posts/${id}/accept`, { body }), {
    invalidate: lists, wait: true,
    success: (r) => (r.closed ? 'The opening is marked as closed' : [r.created.length ? `${r.created.length} added to your list` : null, r.joined.length ? `${r.joined.length} joined with an opening you have` : null, r.contact?.created ? `${r.contact.name} added to your contacts` : null].filter(Boolean).join('. ') || 'Nothing new to add'),
  });
  const dismiss = useAction(() => api(`/posts/${id}/dismiss`, { method: 'POST' }), { invalidate: lists, success: 'Dismissed', onSuccess: onDone });
  const reread = useAction(() => api(`/posts/${id}/reread`, { method: 'POST' }), { invalidate: lists, wait: true, success: 'Read again' });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} back={{ href: '/hiring-feed', label: 'All posts' }} />;
  const p = q.data;
  const named = p.openings.filter((o: any) => o.title);
  const undecided = p.state !== 'listed' && !p.textRemoved;
  const listed = ['opening', 'project', 'referral'].includes(p.kind);
  const pub = p.publisher ?? {};
  // A sure match is chosen for you, and you see it. An unsure one asks.
  const chosen = (o: any): string | null | undefined => (o.key in join ? join[o.key] : o.same ? (o.same.sure ? o.same.jobId : undefined) : undefined);
  const asks = named.some((o: any) => o.same && chosen(o) === undefined);
  const contactRows: Array<[string, any, string]> = [['Name', pub.name, pub.name?.value], ['Writes as', pub.type, AUTHOR_TYPE_LABELS[pub.type?.value as 'hr']], ['Email', pub.email, pub.email?.value], ['Phone', pub.phone, pub.phone?.value], ['Application link', pub.link, pub.link?.value], ['How to answer', pub.how, pub.how?.value?.map((w: string) => CONTACT_WAY_LABELS[w as 'email']).join(', ')]].filter(([, f]) => f) as never;
  return (
    <div className="space-y-4">
      <section className="rounded-card border border-line bg-panel px-5 py-4.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold">{p.kind ? POST_KIND_LABELS[p.kind as 'opening'] : 'Not read yet'}{p.sure && p.kind !== 'unclear' ? <span className="ml-2 text-[13px] font-medium text-muted">{SURE[p.sure]}</span> : null}</h2>
            <p className="mt-0.5 text-[13px] text-muted">{[p.platformLabel, p.author.name, p.postedAt ? `posted ${fmtDate(p.postedAt)}` : 'date not given', `added ${ago(p.capturedAt)}`].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {p.url && <LinkButton size="sm" external href={p.url} rel="noopener noreferrer nofollow"><ExternalLink className="size-3.5" /> Open the post</LinkButton>}
            {p.author.url && <LinkButton size="sm" external href={p.author.url} rel="noopener noreferrer nofollow">Open the profile</LinkButton>}
          </div>
        </div>
        {p.reasons.length > 0 && <ul className="mt-3 space-y-1 text-[13px] text-soft">{p.reasons.slice(0, 4).map((r: any) => <li key={`${r.why}${r.quote}`} className="break-words">{r.why}{r.quote ? <span className="text-muted">: “{r.quote}”</span> : null}</li>)}</ul>}
        {p.hint && p.state === 'check' && <p className="mt-2 text-[13px] text-soft">An AI model takes it for {HINT[p.hint.kind] ?? 'an unclear text'}, {Math.round(p.hint.sure * 100)}% sure of itself. You decide.</p>}
        {p.warnings.length > 0 && <div className="mt-3"><Notice tone="amber">{p.warnings.join(' ')}</Notice></div>}
        {p.readBy === 'model' && <p className="mt-2 text-xs text-muted">Read by rules and an AI model. Every value it added stands in the post.</p>}
      </section>

      {p.jobs.length > 0 && (
        <Card title="In your list">
          <ul className="divide-y divide-line-soft">{p.jobs.map((j: any) => <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><Link href={`/job/${j.id}`} className="min-w-0 break-words font-semibold hover:text-brand-2">{j.title}{j.company ? `, ${j.company}` : ''}</Link><Badge tone={['closed', 'expired'].includes(j.status) ? 'red' : 'default'}>{j.status.replace('_', ' ')}</Badge></li>)}</ul>
          {p.contactId && <Link href={`/recruiters/${p.contactId}`} className="mt-2 inline-block text-[13px] font-semibold text-brand-2 hover:underline">Open the contact</Link>}
        </Card>
      )}

      {p.jobs.slice(0, 3).map((j: any) => <ResumeForJob key={j.id} jobId={j.id} title={p.jobs.length > 1 ? `Resume for ${j.title}` : undefined} />)}

      {!p.hasText && !p.textRemoved && <Card title="Paste the text"><p className="-mt-1 mb-3 text-sm text-muted">CareerOS may not open this page by itself. Open the post, copy its text and paste it here.</p><PasteText busy={patch.isPending} onSave={(text) => patch.mutate({ text })} /></Card>}

      {undecided && p.closes && <Notice tone="amber">This post says that the position is closed. It is about <Link href={`/job/${p.closes.jobId}`} className="font-semibold underline">{p.closes.title}{p.closes.company ? `, ${p.closes.company}` : ''}</Link> in your list ({p.closes.why.join(', ').toLowerCase()}).</Notice>}

      {p.kind !== 'closed' && p.openings.map((o: any) => editing === o.key ? (
        <Card key={o.key} title="Correct the details"><EditOpening o={o} busy={patch.isPending} onCancel={() => setEditing(null)} onSave={(e) => patch.mutate(o.key.startsWith('+') ? { added: [e] } : { openings: { [o.key]: e } })} /></Card>
      ) : (
        <Opening key={o.key} o={o} open={undecided} single={p.openings.length === 1} choice={chosen(o)} onChoice={(v) => setJoin({ ...join, [o.key]: v })} onEdit={() => setEditing(o.key)} onRemove={() => patch.mutate({ openings: { [o.key]: { removed: true } } })} tailoring={tailor.isPending} onTailor={o.title && p.text?.length >= 20 ? () => tailor.mutate({ job: { title: o.title.value, company: o.company?.value ?? null, description: p.text } }) : undefined} />
      ))}
      {editing === 'new' && <Card title="Add the opening yourself"><EditOpening o={null} isNew busy={patch.isPending} onCancel={() => setEditing(null)} onSave={(e) => patch.mutate({ kind: listed ? p.kind : 'opening', added: [e] })} /></Card>}

      {undecided && p.hasText && editing === null && (
        <section aria-label="Your decision" className="rounded-card border border-line bg-panel p-4.5">
          {!listed && p.kind !== 'closed' && (
            <div className="mb-3.5 flex flex-wrap items-end gap-3">
              <label className="text-[13px] font-semibold text-soft">What is this post?<Select className="mt-1.5 !w-56" value={p.kind ?? 'unclear'} onChange={(e) => patch.mutate({ kind: e.target.value })}>{POST_KINDS.map((k) => <option key={k} value={k}>{POST_KIND_LABELS[k]}</option>)}</Select></label>
            </div>
          )}
          {asks && <p className="mb-3 text-sm">Say above whether it is the same opening or another one.</p>}
          <div className="flex flex-wrap gap-2.5">
            {p.kind === 'closed'
              ? p.closes && <Button variant="primary" onClick={() => accept.mutate({})} loading={accept.isPending}>Mark that opening as closed</Button>
              : named.length > 0 && <Button variant="primary" disabled={asks || !listed} onClick={() => accept.mutate({ join: Object.fromEntries(named.filter((o: any) => o.same).map((o: any) => [o.key, chosen(o)])) })} loading={accept.isPending}>{named.length === 1 ? 'Add to my list' : `Add ${named.length} openings to my list`}</Button>}
            {p.kind !== 'closed' && <Button onClick={() => setEditing('new')}>{named.length ? 'Add another opening' : 'Enter the role yourself'}</Button>}
            {p.state !== 'dismissed' && !p.jobs.length && <Button onClick={() => dismiss.mutate(undefined)} loading={dismiss.isPending}>Dismiss</Button>}
            <Button variant="ghost" onClick={() => reread.mutate(undefined)} loading={reread.isPending}>{p.state === 'dismissed' ? 'Bring back' : 'Read again'}</Button>
          </div>
          {named.length > 0 && listed && pub.name && <p className="mt-3 text-[13px] text-muted">{pub.name.value} is added to your contacts, with only what the post says.</p>}
        </section>
      )}

      {contactRows.length > 0 && <Card title="Who posted it"><dl>{contactRows.map(([label, f, show]) => <FactRow key={label} label={label} fact={f} show={show} />)}</dl></Card>}
      {(p.hasText || p.textRemoved) && <Card title="Original text"><OriginalText text={p.text} removed={p.textRemoved} />{p.fileName && <p className="mt-2 break-all text-xs text-muted">From {p.fileName}</p>}</Card>}
    </div>
  );
}
