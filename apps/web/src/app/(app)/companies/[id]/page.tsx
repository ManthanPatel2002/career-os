'use client';

import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { CommHistory } from '@/components/comm-history';
import { CompanyForm } from '@/components/company-form';
import { CompanyBrief, CompanyFindings } from '@/components/company-research';
import { ContactForm } from '@/components/contact-form';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, MatchRing, Modal, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { APPLICATION_STATUS_LABELS, COMPANY_STAGES, COMPANY_STAGE_LABELS, CONTACT_CATEGORY_LABELS, RESEARCH_TOPICS, type CompanyStage, fmtDate, fmtDateTime, interviewName } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const topicLabel = (t: string) => t.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });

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
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const c = q.data;
  const facts: Array<[string, string | null]> = [['Industry', c.industry], ['Size', c.size], ['Headquarters', c.headquarters], ['Locations', c.locations?.join(', ')], ['Products', c.products?.join(', ')], ['Also posts as', c.aliases?.join(', ')]];
  const known = facts.filter(([, v]) => v);
  return (
    <>
      <PageHeader
        title={c.name}
        subtitle={
          <span className="flex flex-wrap gap-3">
            {c.website && <a href={c.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-2">Website <ExternalLink className="size-3" /></a>}
            {c.careersUrl && <a href={c.careersUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-2">Careers page <ExternalLink className="size-3" /></a>}
            {!c.website && !c.careersUrl && 'No website saved'}
          </span>
        }
        actions={
          <>
            <Select value={c.stage} onChange={(e) => move.mutate(e.target.value)} className="w-44" aria-label="Stage">
              {COMPANY_STAGES.map((s) => <option key={s} value={s}>{COMPANY_STAGE_LABELS[s]}</option>)}
            </Select>
            <Button onClick={() => setEdit(true)}><Pencil className="size-4" /> Edit</Button>
            <Button variant="ghost" aria-label="Remove company" onClick={() => confirm(`Remove ${c.name} and its research notes? Jobs, contacts and applications stay.`) && remove.mutate(undefined)}><Trash2 className="size-4" /></Button>
          </>
        }
      />
      {c.suggestion && (
        <div className="mb-4">
          <Notice>
            {c.suggestion.why}.{' '}
            <button className="font-medium underline" onClick={() => move.mutate(c.suggestion.stage)}>Move to {COMPANY_STAGE_LABELS[c.suggestion.stage as CompanyStage]}</button>
          </Notice>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={`Open roles (${c.openRoleCount})`} actions={c.board ? <Badge tone="green">{topicLabel(c.board.source)} board followed</Badge> : <Link href="/integrations?tab=boards" className="text-xs text-brand-2">Follow its job board →</Link>}>
            {c.openRoles.length ? (
              <ul className="divide-y divide-line/50">
                {(allRoles ? c.openRoles : c.openRoles.slice(0, 8)).map((j: any) => (
                  <li key={j._id} className="flex items-center gap-3 py-2">
                    <MatchRing score={j.score} size={36} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/job/${j._id}`} className="block truncate text-sm hover:text-brand-2">{j.title}</Link>
                      <div className="text-xs text-muted">{[j.location, j.salaryText, j.postedAt ? `posted ${fmtDate(j.postedAt)}` : `first seen ${fmtDate(j.firstSeenAt)}`].filter(Boolean).join(' · ')}</div>
                    </div>
                    {j.status !== 'active' && <Badge tone="amber">{j.status.replace(/_/g, ' ')}</Badge>}
                  </li>
                ))}
                {!allRoles && c.openRoles.length > 8 && <li className="pt-2"><button className="text-xs text-brand-2" onClick={() => setAllRoles(true)}>Show {c.openRoles.length - 8} more</button></li>}
              </ul>
            ) : <p className="text-sm text-muted">No open roles seen. You get an alert when a scan finds one.</p>}
          </Card>
          <CompanyFindings company={c} inv={inv} />
          <CompanyBrief company={c} inv={inv} />
          <Research id={id} notes={c.research ?? []} inv={inv} />
          <Card title="Your notes">{c.notes ? <p className="whitespace-pre-wrap text-sm">{c.notes}</p> : <p className="text-sm text-muted">No notes. Use Edit to add some.</p>}</Card>
        </div>
        <div className="space-y-4">
          <Card title="About">
            {known.length ? <dl className="space-y-1 text-sm">{known.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="shrink-0 text-muted">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl> : <p className="text-sm text-muted">Nothing saved. Use Edit to add what you know.</p>}
            {c.tags?.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{c.tags.map((t: string) => <Badge key={t}>{t}</Badge>)}</div>}
          </Card>
          <Card title="What its job posts say">
            {c.postsSeen ? (
              <div className="space-y-3 text-sm">
                <p className="text-xs text-muted">From {c.postsSeen} post{c.postsSeen > 1 ? 's' : ''} CareerOS has seen, which may not be all of its hiring.</p>
                {c.pay.length > 0 && <div><span className="text-muted">Pay stated: </span>{c.pay.join(', ')}</div>}
                {c.tech.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {c.tech.map((t: any) => <Badge key={t.skill} tone={t.mine ? 'green' : 'default'} title={t.mine ? 'In your profile' : 'Not in your profile'}>{t.skill} · {t.posts}</Badge>)}
                  </div>
                )}
                <table className="w-full text-center text-xs">
                  <caption className="pb-1 text-left text-muted">Posts per month</caption>
                  <thead><tr>{c.trend.map((t: any) => <th key={t.month} scope="col" className="font-normal text-muted">{monthLabel(t.month)}</th>)}</tr></thead>
                  <tbody><tr>{c.trend.map((t: any) => <td key={t.month} className="font-medium">{t.posts}</td>)}</tr></tbody>
                </table>
              </div>
            ) : <p className="text-sm text-muted">No posts seen yet.</p>}
          </Card>
          <Card title="Contacts" actions={<button className="text-xs text-brand-2" onClick={() => setAddContact(true)}>Add contact</button>}>
            {c.contacts.length ? c.contacts.map((x: any) => (
              <Link key={x._id} href={`/contacts/${x._id}`} className="block py-1 text-sm hover:text-brand-2">{x.name}<div className="text-xs text-muted">{[CONTACT_CATEGORY_LABELS[x.category as 'recruiter'], x.role, x.lastContactedAt ? `last contact ${fmtDate(x.lastContactedAt)}` : 'not contacted'].filter(Boolean).join(' · ')}</div></Link>
            )) : <p className="text-sm text-muted">Nobody saved here yet.</p>}
          </Card>
          <Card title="Applications">
            {c.applications.length ? c.applications.map((a: any) => <Link key={a._id} href={`/applications/${a._id}`} className="flex items-center justify-between gap-2 py-1 text-sm hover:text-brand-2"><span className="truncate">{a.title}</span><Badge>{APPLICATION_STATUS_LABELS[a.status as 'applied']}</Badge></Link>) : <p className="text-sm text-muted">None.</p>}
            {c.interviews.map((i: any) => <div key={i._id} className="py-1 text-xs text-muted">{interviewName(i.type)} · {fmtDateTime(i.scheduledAt)}</div>)}
          </Card>
          <Card title="Messages and talks"><CommHistory of={`companyId=${c._id}`} show={4} /></Card>
          <Card title="Stage history">
            <ol className="space-y-1 text-sm">{[...(c.stageHistory ?? [])].reverse().map((h: any, i: number) => <li key={i}><span className="text-xs text-muted">{fmtDate(h.at)}</span> {COMPANY_STAGE_LABELS[h.to as CompanyStage]}</li>)}</ol>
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
