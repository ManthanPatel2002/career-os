'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { MODE, OriginalText, TYPE, RiskBadge, RiskReasons } from '@/components/post-parts';
import { Badge, Button, Card, ErrorBox, Field, Input, LinkButton, Loading, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { INTERACTION_CHANNELS, fmtDate, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { CHANNEL } from './comm-history';

/** Where an opening comes from: somebody's post, or a listing on a job site. */
export const OriginBadge = ({ origin }: { origin?: string | null }) => (origin === 'post' ? <Badge tone="blue" title="Somebody wrote this in a post. It is not a listing on a job site.">Hiring post</Badge> : <Badge title="A listing on a job site or a company page">Formal job</Badge>);

export const verifiedOf = (own?: { verdict?: string } | null) => (own?.verdict === 'real' ? 'Checked by you' : own?.verdict === 'suspicious' ? 'Reported by you' : null);

export function useReport(id: string) {
  return useAction((verdict: 'suspicious' | 'real' | null) => api(`/jobs/${id}/report`, { body: { verdict } }), { invalidate: [['job', id], ['jobs']], success: 'Saved' });
}

/** What is worth a second look before you answer. Separate from the match. */
export function RiskCard({ job }: { job: any }) {
  const act = useReport(job._id);
  if (!job.trust) return null;
  const { level, reasons, own } = job.trust;
  return (
    <Card title="Worth checking" actions={<RiskBadge level={level} />}>
      <p className="-mt-2 mb-3 text-[13px] text-muted">Signs in the text only. Nobody is called dishonest here, and the match does not change.</p>
      {own && <p className="mb-3 text-sm font-medium">{own.verdict === 'suspicious' ? 'You reported this opening as suspicious' : 'You checked this opening and found it genuine'} on {fmtDate(own.at)}. <button type="button" className="font-semibold text-brand-2 hover:underline" onClick={() => act.mutate(null)}>Take back</button></p>}
      <RiskReasons reasons={reasons ?? []} />
      {!own && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" loading={act.isPending && act.variables === 'suspicious'} onClick={() => act.mutate('suspicious')}>Report as suspicious</Button>
          <Button size="sm" loading={act.isPending && act.variables === 'real'} onClick={() => act.mutate('real')}>I checked it, it is genuine</Button>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">Your report stays in CareerOS. Nothing is sent to the site or to the person. Never pay for a job, and send no ID before you know the company.</p>
    </Card>
  );
}

const DETAIL = { company: 'Company', place: 'Place', work: 'Work arrangement', employment: 'Kind of employment', years: 'Years of experience', pay: 'Pay', skill: 'A skill it does not ask for' } as const;
type Detail = keyof typeof DETAIL;
const said = (f: Detail, v: any): string => (v == null ? 'not stated' : f === 'work' ? (MODE[v] ?? v) : f === 'employment' ? (TYPE[v] ?? v) : f === 'years' && typeof v === 'object' ? (v.max != null ? `${v.min} to ${v.max}` : `${v.min}+`) : String(v));

/** A detail was read wrongly: you put it right here. The words of the listing stay, and later scans keep your value. */
export function WrongDetail({ job }: { job: any }) {
  const id = job._id as string;
  const inv = [['job', id], ['jobs'], ['research']];
  const [f, setF] = useState<Detail | ''>('');
  const [v, setV] = useState('');
  const [max, setMax] = useState('');
  const [none, setNone] = useState(false);
  const pick = (x: Detail | '') => { setF(x); setV(''); setMax(''); setNone(false); };
  const save = useAction((b: object) => api(`/jobs/${id}/correct`, { body: b }), { invalidate: inv, success: 'Corrected. The match was worked out again.', onSuccess: () => pick('') });
  const undo = useAction((c: { field: string; skill?: string }) => api(`/jobs/${id}/correct/undo`, { body: { field: c.field, ...(c.skill ? { skill: c.skill } : {}) } }), { invalidate: inv, success: 'As it was read' });
  const sources = useApi<any>(['job', id, 'sources'], job.origin === 'post' ? `/jobs/${id}/sources` : null);
  const box = useRef<HTMLDivElement>(null);
  // The page fills in after it opens, so the browser cannot jump here by itself.
  useEffect(() => { if (location.hash === '#wrong') box.current?.scrollIntoView(); }, []);
  if (job.mergedInto) return null;
  const post = sources.data?.sources.find((s: any) => s.kind === 'post' && /^[a-f0-9]{24}$/.test(s.id) && s.id !== id);
  const skills = [...(job.requirements?.requiredSkills ?? []), ...(job.requirements?.preferredSkills ?? [])] as string[];
  const value = none ? null : f === 'years' ? (v === '' ? undefined : { min: Number(v), max: max === '' ? null : Number(max) }) : v.trim() || undefined;
  const ready = f === 'skill' ? !!v : value !== undefined;
  return (
    <div ref={box} id="wrong" className="scroll-mt-20"><Card title="Wrong detail?">
      {job.origin === 'post' || job.facts?.title ? (
        <p className="text-sm text-muted">This comes from a short text. {post ? <>Correct its details next to its words in the <Link href={`/hiring-feed?view=listed&open=${post.id}`} className="font-semibold text-brand-2 underline">Hiring feed</Link>.</> : 'Its details are corrected in the Hiring feed.'}</p>
      ) : (
        <>
          {job.corrections?.length > 0 && (
            <ul className="mb-3 space-y-1.5 text-sm" aria-label="Your corrections">
              {job.corrections.map((c: any) => <li key={c.field + (c.skill ?? '')} className="break-words">{c.field === 'skill' ? <>“{c.skill}” is not asked for</> : <>{DETAIL[c.field as Detail]}: <b className="font-semibold">{said(c.field, c.value)}</b> <span className="text-muted">(was {said(c.field, c.was)})</span></>} <button type="button" className="font-semibold text-brand-2 hover:underline" disabled={undo.isPending} onClick={() => undo.mutate(c)}>Undo</button></li>)}
            </ul>
          )}
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(f === 'skill' ? { field: f, skill: v, value: null } : { field: f, value }); }}>
            <Field label="What is wrong"><Select value={f} onChange={(e) => pick(e.target.value as Detail | '')}><option value="">Choose…</option>{(Object.keys(DETAIL) as Detail[]).filter((k) => k !== 'skill' || skills.length).map((k) => <option key={k} value={k}>{DETAIL[k]}</option>)}</Select></Field>
            {f && f !== 'skill' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={none} onChange={(e) => setNone(e.target.checked)} /> The listing does not say it</label>}
            {f === 'skill' && <Field label="Which one"><Select value={v} onChange={(e) => setV(e.target.value)}><option value="">Choose…</option>{skills.map((s) => <option key={s}>{s}</option>)}</Select></Field>}
            {(f === 'work' || f === 'employment') && !none && <Field label="Right is"><Select value={v} onChange={(e) => setV(e.target.value)}><option value="">Choose…</option>{Object.entries(f === 'work' ? MODE : TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
            {(f === 'company' || f === 'place' || f === 'pay') && !none && <Field label="Right is"><Input value={v} maxLength={200} onChange={(e) => setV(e.target.value)} /></Field>}
            {f === 'years' && !none && <div className="grid grid-cols-2 gap-3"><Field label="At least"><Input type="number" min={0} max={60} value={v} onChange={(e) => setV(e.target.value)} /></Field><Field label="At most (optional)"><Input type="number" min={0} max={60} value={max} onChange={(e) => setMax(e.target.value)} /></Field></div>}
            {f && <Button size="sm" type="submit" variant="primary" disabled={!ready} loading={save.isPending}>Correct it</Button>}
          </form>
          <p className="mt-3 text-xs text-muted">Stays in CareerOS. The text of the listing does not change, and later scans and AI keep your value.</p>
        </>
      )}
    </Card></div>
  );
}

const WHY: Record<string, string> = { same: 'Same opening', repost: 'Posted again', update: 'Newer text', similar: 'Similar opening' };

/** Every place where the opening was seen, with the original words, and what was joined. */
export function SeenCard({ job }: { job: any }) {
  const id = job._id as string;
  const q = useApi<any>(['job', id, 'sources'], `/jobs/${id}/sources`);
  const inv = [['job', id], ['jobs'], ['posts']];
  const split = useAction((mergeId: string) => api(`/jobs/${id}/split`, { body: { mergeId } }), { invalidate: inv, success: 'Two openings again' });
  const decide = useAction((v: { otherId: string; apart: boolean }) => api(`/jobs/${id}/merge`, { body: v }), { invalidate: inv, success: (_r: any) => 'Saved' });
  const [open, setOpen] = useState<string | null>(null);
  if (q.isLoading) return <Loading rows={2} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const { sources, joined, maybeSame, timesPosted, repostedAt } = q.data;
  return (
    <Card title="Where it was seen" actions={<Badge>{plural(sources.length, 'source')}</Badge>}>
      {timesPosted > 1 && <p className="-mt-2 mb-2 text-[13px] text-muted">Posted {timesPosted} times{repostedAt ? `, last on ${fmtDate(repostedAt)}` : ''}.</p>}
      <ul className="divide-y divide-line-soft">
        {sources.map((s: any) => (
          <li key={s.id} className="py-2.5 text-sm first:pt-0">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words"><b className="font-semibold">{s.label}</b> <span className="text-[13px] text-muted">{[s.author, s.at ? `posted ${fmtDate(s.at)}` : s.seenAt ? `seen ${fmtDate(s.seenAt)}, no post date` : null].filter(Boolean).join(' · ')}</span></span>
              <span className="flex gap-3 text-[13px] font-semibold">
                {s.text && <button type="button" aria-expanded={open === s.id} className="text-brand-2 hover:underline" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'Hide text' : 'Original text'}</button>}
                {s.url && <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="text-brand-2 hover:underline" aria-label={`Open the original on ${s.label}`}>Open ↗</a>}
              </span>
            </div>
            {open === s.id && <OriginalText text={s.text} className="mt-2 !max-h-80" />}
          </li>
        ))}
      </ul>
      {joined.map((m: any) => (
        <p key={m.mergeId} className="mt-2 text-[13px] text-soft">{WHY[m.relation] ?? 'Joined'}{m.title ? `: “${m.title}”` : ''}, joined {m.by === 'you' ? 'by you' : 'by rule'} on {fmtDate(m.at)}{m.why.length ? ` (${m.why.join(', ')})` : ''}. <button type="button" className="font-semibold text-brand-2 hover:underline" disabled={split.isPending} onClick={() => split.mutate(m.mergeId)}>Undo</button></p>
      ))}
      {maybeSame.map((m: any) => (
        <div key={m._id} className="mt-3 rounded-btn bg-panel-2 p-3 text-sm">
          <p>Maybe the same opening: <Link href={`/job/${m._id}`} className="font-semibold text-brand-2 hover:underline">{m.title}{m.company ? `, ${m.company}` : ''}</Link></p>
          <p className="mt-0.5 text-[13px] text-muted">{m.why.join('. ')}</p>
          {m.ai && <p className="mt-0.5 text-[13px] text-muted">An AI model takes them for {m.ai.same ? 'the same opening' : 'two openings'}, {Math.round(m.ai.sure * 100)}% sure of itself. You decide.</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ otherId: m._id, apart: false })}>Join them</Button>
            <Button size="sm" variant="ghost" disabled={decide.isPending} onClick={() => decide.mutate({ otherId: m._id, apart: true })}>Two openings</Button>
          </div>
        </div>
      ))}
    </Card>
  );
}

/** The person behind the opening: into your contacts, and "I wrote to them" once you really did. */
export function PublisherActions({ job }: { job: any }) {
  const [asking, setAsking] = useState(false);
  const [channel, setChannel] = useState('linkedin_message');
  const inv = [['job', job._id], ['jobs'], ['recruiters'], ['recruiter'], ['communications']];
  const add = useAction((contacted?: string) => api<any>(`/contacts/from-job/${job._id}`, { body: contacted ? { contacted } : {} }).then((r) => ({ ...r, contacted })), { invalidate: inv, success: (r: any) => (r.contacted ? `Written down for ${r.name}` : r.created ? `${r.name} is in your contacts` : `${r.name} was already in your contacts`), onSuccess: () => setAsking(false) });
  const has = job.recruiters?.length > 0;
  if (!has && !job.authorName) return null;
  return (
    <div className="mt-3 border-t border-line-soft pt-3">
      <div className="flex flex-wrap gap-2">
        {job.authorUrl && <LinkButton size="sm" external href={job.authorUrl} rel="noopener noreferrer nofollow">Open their profile</LinkButton>}
        {!has && <Button size="sm" loading={add.isPending && !add.variables} onClick={() => add.mutate(undefined)}>Add to contacts</Button>}
        <Button size="sm" aria-expanded={asking} onClick={() => setAsking(!asking)}>I wrote to them</Button>
      </div>
      {asking && (
        <form className="mt-2.5 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(channel); }}>
          <Select aria-label="How you wrote" className="w-44" value={channel} onChange={(e) => setChannel(e.target.value)}>{INTERACTION_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL[c]}</option>)}</Select>
          <Button type="submit" size="sm" variant="primary" loading={add.isPending}>Write it down</Button>
        </form>
      )}
    </div>
  );
}

export function MergedNotice({ into }: { into?: string | null }) {
  return into ? <div className="mb-4"><Notice>This opening was joined with another one. <Link href={`/job/${into}`} className="font-semibold underline">Open the one that stayed</Link></Notice></div> : null;
}
