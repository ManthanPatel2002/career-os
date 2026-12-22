'use client';

import { ExternalLink, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ChartCard } from '@/components/charts';
import { CommHistory } from '@/components/comm-history';
import { CompanyForm } from '@/components/company-form';
import { CompanyBrief, CompanyFindings, SourceLink, useResearch } from '@/components/company-research';
import { ContactForm } from '@/components/contact-form';
import { Badge, Button, Card, ErrorBox, Field, Initials, Input, LinkButton, Loading, MatchPill, Modal, Notice, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { APPLICATION_STATUS_LABELS, COMPANY_STAGES, COMPANY_STAGE_LABELS, CONTACT_CATEGORY_LABELS, RESEARCH_TOPICS, type CompanyStage, daysAgo, fmtDate, fmtDateTime, interviewName, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const topicLabel = (t: string) => t.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
const FEW = 8;

export default function CompanyDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const q = useApi<any>(['company', id], `/companies/${id}`);
  const [edit, setEdit] = useState(false);
  const [allRoles, setAllRoles] = useState(false);
  const [addContact, setAddContact] = useState(false);
  const inv = [['company', id], ['companies']];
  const move = useAction((stage: string) => api(`/companies/${id}/stage`, { body: { stage } }), { success: 'Stage updated', invalidate: inv });
  const remove = useAction(() => api(`/companies/${id}`, { method: 'DELETE' }), { success: 'Company removed', invalidate: [['companies']], onSuccess: () => router.push('/companies') });
  const look = useResearch(id, inv);
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} back={{ href: '/companies', label: 'All companies' }} />;
  const c = q.data;
  const facts: Array<[string, string | null]> = [['Industry', c.industry], ['Size', c.size], ['Headquarters', c.headquarters], ['Locations', c.locations?.join(', ')], ['Products', c.products?.join(', ')], ['Also posts as', c.aliases?.join(', ')]];
  const known = facts.filter(([, v]) => v);
  const lookedAt = c.researchRun?.at ?? c.researchedAt;
  const next = [...c.interviews].reverse().find((i: any) => i.scheduledAt && new Date(i.scheduledAt) > new Date() && (i.outcome ?? 'pending') === 'pending');
  const role = c.openRoles.find((j: any) => j.applicationId) ?? c.openRoles[0];
  const prepare = next ? `/interviews?open=${next._id}` : role ? `/interviews?jobId=${role._id}` : '/interviews';
  const fits = c.openRoles.filter((j: any) => j.fits);
  const shown = allRoles ? c.openRoles : (fits.length ? fits : c.openRoles).slice(0, FEW);
  return (
    <>
      <Link href="/companies" className="mb-4 inline-block text-[13px] font-semibold text-brand-2 hover:underline">← Target companies</Link>
      <Card className="mb-5">
        <div className="flex flex-wrap items-center gap-x-4.5 gap-y-4">
          <Initials name={c.name} size="lg" />
          <div className="min-w-56 flex-1">
            <h1 className="break-words text-[26px] font-bold leading-tight tracking-tight">{c.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-soft">
              {[c.industry, c.headquarters || c.locations?.[0]].filter(Boolean).map((x: string) => <span key={x}>{x} ·</span>)}
              {c.website ? <a href={c.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-2 hover:underline">Website <ExternalLink className="size-3" /></a> : <span>No website saved</span>}
              {c.careersUrl && <>· <a href={c.careersUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-2 hover:underline">Careers page <ExternalLink className="size-3" /></a></>}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <Select value={c.stage} onChange={(e) => move.mutate(e.target.value)} className="!h-8 !w-40 !py-0 text-[13px]" aria-label="Stage">
                {COMPANY_STAGES.map((s) => <option key={s} value={s}>{COMPANY_STAGE_LABELS[s]}</option>)}
              </Select>
              {c.size && <Badge>Size: {c.size}</Badge>}
              <Badge>{lookedAt ? `Research updated ${daysAgo(lookedAt)}` : 'Not researched yet'}</Badge>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button onClick={() => look.mutate(undefined)} loading={look.isPending}><Search className="size-4" /> {c.researchRun ? 'Refresh research' : 'Research this company'}</Button>
            <LinkButton href={prepare} variant="primary">Prepare interview</LinkButton>
            <Button variant="ghost" aria-label="Edit company" title="Edit" onClick={() => setEdit(true)}><Pencil className="size-4" /></Button>
            <Button variant="ghost" aria-label="Remove company" title="Remove" onClick={() => confirm(`Remove ${c.name} and its research notes? Jobs, contacts and applications stay.`) && remove.mutate(undefined)}><Trash2 className="size-4" /></Button>
          </div>
        </div>
      </Card>
      {c.suggestion && (
        <div className="mb-5">
          <Notice>
            {c.suggestion.why}.{' '}
            <button type="button" className="font-semibold underline" onClick={() => move.mutate(c.suggestion.stage)}>Move to {COMPANY_STAGE_LABELS[c.suggestion.stage as CompanyStage]}</button>
          </Notice>
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <CompanyBrief company={c} inv={inv} />
          <CompanyFindings company={c} inv={inv} />
          <ChartCard title="Hiring history" points={c.trend.map((t: any) => ({ key: t.month, label: monthLabel(t.month), value: t.posts }))} unit="posts" first="Month" empty="No posts from this company in the last six months." note={`Posts CareerOS saw per month, from ${plural(c.postsSeen, 'post')} in all. That may not be all of its hiring.`} />
          <Card title={fits.length && !allRoles ? `Open roles that match you (${fits.length})` : `Open roles (${c.openRoleCount})`} actions={c.board ? <Badge tone="green">{topicLabel(c.board.source)} board followed</Badge> : <Link href="/integrations?tab=boards" className="text-xs text-brand-2 hover:underline">Follow its job board →</Link>}>
            {c.openRoles.length ? (
              <ul className="divide-y divide-line-soft">
                {shown.map((j: any) => (
                  <li key={j._id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                    <div className="min-w-48 flex-1">
                      <Link href={`/job/${j._id}`} className="block break-words text-sm font-semibold hover:text-brand-2">{j.title}</Link>
                      <div className="text-xs text-muted">{[j.location, j.salaryText, j.postedAt ? `posted ${fmtDate(j.postedAt)}` : `first seen ${fmtDate(j.firstSeenAt)}`].filter(Boolean).join(' · ')}</div>
                    </div>
                    {j.status !== 'active' && <Badge tone="amber">{j.status.replace(/_/g, ' ')}</Badge>}
                    <MatchPill score={j.score} />
                    {j.applicationId ? <Link href={`/applications/${j.applicationId}`}><Badge tone="green">In pipeline</Badge></Link> : <LinkButton size="sm" href={`/apply?jobId=${j._id}`} aria-label={`Prepare ${j.title}`}>Prepare</LinkButton>}
                  </li>
                ))}
                {!allRoles && c.openRoles.length > shown.length && <li className="pt-2.5"><button type="button" className="text-xs font-semibold text-brand-2 hover:underline" onClick={() => setAllRoles(true)}>Show {c.openRoles.length - shown.length} more</button></li>}
              </ul>
            ) : <p className="text-sm text-muted">No open roles seen. You get an alert when a scan finds one.</p>}
          </Card>
          <Research id={id} notes={c.research ?? []} inv={inv} />
        </div>
        <div className="min-w-0 space-y-4">
          <Card title="People" actions={<button type="button" className="text-xs font-semibold text-brand-2 hover:underline" onClick={() => setAddContact(true)}>Add contact</button>}>
            {c.contacts.length ? (
              <ul className="divide-y divide-line-soft">
                {c.contacts.map((x: any) => (
                  <li key={x._id}>
                    <Link href={`/contacts?open=${x._id}`} className="flex items-center gap-3 py-2.5 hover:text-brand-2">
                      <Initials name={x.name} size="sm" round />
                      <span className="min-w-0"><span className="block break-words text-sm font-semibold">{x.name}</span><span className="block text-xs text-soft">{[x.role || CONTACT_CATEGORY_LABELS[x.category as 'recruiter'], x.lastContactedAt ? `last contact ${daysAgo(x.lastContactedAt)}` : 'not contacted'].join(' · ')}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Nobody saved here yet. Add only people you know or who are named publicly.</p>}
            <Link href={`/contacts?q=${encodeURIComponent(c.name)}`} className="mt-3 inline-block text-[13px] font-semibold text-brand-2 hover:underline">Open in Contacts CRM</Link>
          </Card>
          <Card title="Interview angle">
            {c.angle.length ? (
              <ul className="list-disc space-y-2 pl-4 text-[13px] leading-relaxed">
                {c.angle.map((p: any) => (
                  <li key={p.text}>{p.text} {p.ref && <Link href={p.ref.kind === 'achievement' ? `/evidence/${p.ref.id}` : '/timeline'} className="text-brand-2 hover:underline">Open it</Link>}{p.url && <SourceLink url={p.url} />}<span className="block text-xs text-muted">{p.basis}</span></li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Points appear here when their job posts or your research name something you have confirmed work for.</p>}
          </Card>
          <Card title="Your notes" actions={<button type="button" className="text-xs font-semibold text-brand-2 hover:underline" onClick={() => setEdit(true)}>Edit</button>}>{c.notes ? <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed">{c.notes}</p> : <p className="text-sm text-muted">No notes yet.</p>}</Card>
          <Card title="Applications">
            {c.applications.length ? c.applications.map((a: any) => <Link key={a._id} href={`/applications/${a._id}`} className="flex items-center justify-between gap-2 py-1 text-sm hover:text-brand-2"><span className="min-w-0 break-words">{a.title}</span><Badge>{APPLICATION_STATUS_LABELS[a.status as 'applied']}</Badge></Link>) : <p className="text-sm text-muted">None.</p>}
            {c.interviews.map((i: any) => <Link key={i._id} href={`/interviews?open=${i._id}`} className="block py-1 text-xs text-soft hover:text-brand-2">{interviewName(i.type)} · {i.scheduledAt ? fmtDateTime(i.scheduledAt) : 'no time yet'}</Link>)}
          </Card>
          <Card title="What its job posts say">
            {c.postsSeen ? (
              <div className="space-y-3 text-[13px]">
                {c.pay.length > 0 && <div><span className="text-muted">Pay stated: </span>{c.pay.join(', ')}</div>}
                {c.tech.length > 0 && <div className="flex flex-wrap gap-1.5">{c.tech.map((t: any) => <Badge key={t.skill} tone={t.mine ? 'green' : 'default'} title={t.mine ? 'In your profile' : 'Not in your profile'}>{t.skill} · {t.posts}</Badge>)}</div>}
                <p className="text-xs text-muted">Number of posts that name each skill, of {c.postsSeen} seen. Green: in your profile.</p>
              </div>
            ) : <p className="text-sm text-muted">No posts seen yet.</p>}
          </Card>
          <Card title="About">
            {known.length ? <dl className="space-y-1 text-[13px]">{known.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="shrink-0 text-muted">{k}</dt><dd className="min-w-0 break-words text-right">{v}</dd></div>)}</dl> : <p className="text-sm text-muted">Nothing saved. Use Edit to add what you know.</p>}
            {c.tags?.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{c.tags.map((t: string) => <Badge key={t}>{t}</Badge>)}</div>}
          </Card>
          <Card title="Messages and talks"><CommHistory of={`companyId=${c._id}`} show={4} /></Card>
          <Card title="Stage history">
            <ol className="space-y-1 text-[13px]">{[...(c.stageHistory ?? [])].reverse().map((h: any, i: number) => <li key={i}><span className="text-xs text-muted">{fmtDate(h.at)}</span> {COMPANY_STAGE_LABELS[h.to as CompanyStage]}</li>)}</ol>
          </Card>
        </div>
      </div>
      <Modal open={edit} onClose={() => setEdit(false)} title={`Edit ${c.name}`} wide><CompanyForm id={id} initial={c} onDone={() => setEdit(false)} /></Modal>
      <Modal open={addContact} onClose={() => setAddContact(false)} title="Add contact" wide><ContactForm initial={{ company: c.name }} onDone={() => setAddContact(false)} /></Modal>
    </>
  );
}

/** Notes with a source link count as sourced; the rest are shown as the user's own. */
function Research({ id, notes, inv }: { id: string; notes: any[]; inv: string[][] }) {
  const blank = { topic: 'overview', text: '', sourceUrl: '' };
  const [f, setF] = useState(blank);
  const add = useAction(() => api(`/companies/${id}/research`, { body: { ...f, sourceUrl: f.sourceUrl || null } }), { success: 'Research saved', invalidate: inv, onSuccess: () => setF(blank) });
  const del = useAction((noteId: string) => api(`/companies/${id}/research/${noteId}`, { method: 'DELETE' }), { success: 'Note deleted', invalidate: inv });
  return (
    <Card title={`Research notes (${notes.length})`}>
      <form className="mb-4 space-y-2" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }}>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Topic"><Select value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })}>{RESEARCH_TOPICS.map((t) => <option key={t} value={t}>{topicLabel(t)}</option>)}</Select></Field>
          <Field label="Source link" hint="leave empty for your own note"><Input type="url" value={f.sourceUrl} placeholder="https://" onChange={(e) => setF({ ...f, sourceUrl: e.target.value })} /></Field>
        </div>
        <Field label="What you found"><Textarea rows={2} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
        <div className="flex justify-end"><Button type="submit" size="sm" disabled={f.text.trim().length < 3} loading={add.isPending}><Plus className="size-3.5" /> Save research</Button></div>
      </form>
      {notes.length ? (
        <ul className="space-y-3">
          {[...notes].reverse().map((n) => (
            <li key={n._id} className="flex gap-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <Badge>{topicLabel(n.topic)}</Badge>
                  {n.sourceUrl ? <a href={n.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-2">{new URL(n.sourceUrl).hostname} <ExternalLink className="size-3" /></a> : <Badge tone="amber">Your note, no source</Badge>}
                  {fmtDate(n.recordedAt)}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words">{n.text}</p>
              </div>
              <Button variant="ghost" size="sm" aria-label="Delete note" onClick={() => confirm('Delete this note?') && del.mutate(n._id)}><Trash2 className="size-3.5" /></Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">Nothing saved yet. Keep a finding from above, or add what you found yourself.</p>}
    </Card>
  );
}
