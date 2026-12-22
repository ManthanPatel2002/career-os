'use client';

import { Check, Download, Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ItemModal } from '@/components/profile-items';
import { ResumeImport } from '@/components/resume-import';
import { Badge, Button, Card, Empty, ErrorBox, Loading, Modal, PageHeader, Segmented, Tabs, cn, type Tone } from '@/components/ui';
import { download } from '@/lib/api';
import { MILESTONE_LABELS, employmentLabel, fmtMonth, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

type Backing = 'verified' | 'demonstrated' | 'self_reported';
interface Entry {
  id: string; type: string; title: string; organization: string | null; location: string | null; startDate: string | null; endDate: string | null; current: boolean; verification: string | null; expired: boolean; expiresAt: string | null;
  text: string | null; url: string | null; employmentType: string | null; milestone: keyof typeof MILESTONE_LABELS | null; evidenceRefs: Array<{ kind: string; label?: string | null; url?: string | null; found: boolean }>; source: string | null;
  backing: Backing; achievements: number; projects: number; changedFrom: string | null;
}
interface ProfileCheck { ok: boolean; key: string; text: string; itemId?: string }

const BACKING: Record<Backing, { label: string; tone: Tone; dot: string; means: string }> = {
  verified: { label: 'Verified', tone: 'green', dot: 'border-brand bg-brand', means: 'backed by a document, certificate or link' },
  demonstrated: { label: 'Demonstrated', tone: 'blue', dot: 'border-info bg-info', means: 'shown by a project, repository or achievement' },
  self_reported: { label: 'Self-reported', tone: 'default', dot: 'border-muted bg-muted', means: 'your word only, nothing backs it yet' },
};
const TYPE: Record<string, string> = { experience: 'Work', project: 'Project', education: 'Education', certification: 'Certification', achievement: 'Achievement', vault: 'Achievement' };
const ADD: Array<[string, string]> = [['experience', 'Role'], ['project', 'Project'], ['education', 'Education'], ['certification', 'Certificate'], ['milestone', 'Promotion or other milestone']];
type Filter = 'all' | 'work' | 'project' | 'education' | 'certification' | 'change' | 'achievement';
const FILTERS: Array<{ value: Filter; label: string; has: (e: Entry) => boolean; always?: boolean }> = [
  { value: 'all', label: 'All', has: () => true, always: true },
  { value: 'work', label: 'Work', has: (e) => e.type === 'experience', always: true },
  { value: 'project', label: 'Projects', has: (e) => e.type === 'project' },
  { value: 'education', label: 'Education', has: (e) => e.type === 'education', always: true },
  { value: 'certification', label: 'Certifications', has: (e) => e.type === 'certification', always: true },
  { value: 'change', label: 'Promotions & transitions', has: (e) => e.type === 'milestone' || !!e.changedFrom, always: true },
  { value: 'achievement', label: 'Achievements', has: (e) => ['vault', 'achievement'].includes(e.type) },
];
const chip = 'inline-flex min-h-6 items-center gap-1 rounded-full border border-line px-2.25 text-xs font-medium text-soft';

function when(e: Entry) {
  if (e.current) return `${fmtMonth(e.startDate) || '?'} – now`;
  if (e.startDate && e.endDate && e.startDate !== e.endDate) return `${fmtMonth(e.startDate)} – ${fmtMonth(e.endDate)}`;
  return fmtMonth(e.startDate ?? e.endDate);
}
const kind = (e: Entry) => (e.type === 'milestone' ? MILESTONE_LABELS[e.milestone ?? 'other'] : [TYPE[e.type] ?? e.type, employmentLabel(e.employmentType)].filter(Boolean).join(' · '));

function Row({ e, last, onEdit }: { e: Entry; last: boolean; onEdit?: () => void }) {
  const b = BACKING[e.backing];
  const place = [e.organization, e.location].filter(Boolean).join(', ');
  const counts = [e.achievements && plural(e.achievements, 'achievement'), e.projects && plural(e.projects, 'project')].filter(Boolean).join(' · ');
  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[8.75rem_1.25rem_minmax(0,1fr)]">
      <div className="pt-0.5 text-right text-xs font-semibold text-soft max-sm:hidden">{when(e) || 'No date'}</div>
      <div aria-hidden className="relative flex justify-center">
        {!last && <span className="absolute bottom-0 top-3 w-px bg-line-strong" />}
        <span className={cn('relative mt-1 grid size-4 place-items-center rounded-full border-2 bg-panel', b.dot.split(' ')[0])}><span className={cn('size-2 rounded-full', b.dot.split(' ')[1])} /></span>
      </div>
      <div className={cn('min-w-0', !last && 'pb-7')}>
        <div className="text-xs font-semibold text-soft sm:hidden">{when(e) || 'No date'}</div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-sans text-[15px] font-semibold tracking-normal">{e.type === 'vault' ? <Link href={`/evidence/${e.id}`} className="hover:text-brand-2">{e.title}</Link> : e.title}</h3>
          <Badge>{kind(e)}</Badge>
          {e.expired && <Badge tone="amber">Expired</Badge>}
          {onEdit && <button type="button" aria-label={`Edit ${e.title}`} className="text-muted hover:text-brand-2" onClick={onEdit}><Pencil className="size-3.5" /></button>}
        </div>
        {(place || e.expiresAt) && <p className="mt-1 text-[13px] text-soft">{[place, e.expiresAt && `${e.expired ? 'expired' : 'expires'} ${fmtMonth(e.expiresAt)}`].filter(Boolean).join(' · ')}</p>}
        {e.changedFrom && <p className="mt-1 text-[13px] text-soft">New title at the same employer. Before: {e.changedFrom}.</p>}
        {e.text && <p className="mt-1.5 line-clamp-3 text-sm">{e.text}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {e.verification === 'extracted' ? <Link href={`/profile?tab=${e.type}`}><Badge tone="amber" title="Read from a document. It counts once you confirm it.">Confirm it</Badge></Link> : <Badge tone={b.tone} title={b.means}>{b.label}</Badge>}
          {e.source && <span className={chip}>Source: {e.source}</span>}
          {counts && <Link href="/evidence" className={cn(chip, 'hover:border-brand/50')}>{counts}</Link>}
          {e.evidenceRefs.map((r, i) => (r.kind === 'link' && r.url && r.found ? <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" className={cn(chip, 'max-w-full hover:border-brand/50')}><span className="truncate">{(r.label ?? r.url).replace(/^https:\/\//, '')}</span></a> : <span key={i} className={cn(chip, 'max-w-full')}><span className="truncate">{r.label ?? r.kind}{r.found ? '' : ' (deleted)'}</span></span>))}
          {e.url && /^https?:/.test(e.url) && <a href={e.url} target="_blank" rel="noopener noreferrer" className={cn(chip, 'hover:border-brand/50')}>{e.type === 'certification' ? 'Credential link' : 'Open link'}</a>}
        </div>
      </div>
    </li>
  );
}

function Health({ checks, onOpen }: { checks: ProfileCheck[]; onOpen: (id: string) => void }) {
  return (
    <Card title="Profile health">
      <p className="mb-2 text-[13px] text-soft">Looked up each time you open this page. Nothing is filled in for you.</p>
      {checks.length ? (
        <ul className="divide-y divide-line-soft">
          {checks.map((c, i) => (
            <li key={`${c.key}${i}`} className="flex gap-3 py-3 text-[13px] leading-relaxed">
              <span aria-hidden className={cn('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold', c.ok ? 'bg-brand-soft text-ok' : 'bg-warn-soft text-warn')}>{c.ok ? <Check className="size-3" /> : '!'}</span>
              <span className="min-w-0"><span className="sr-only">{c.ok ? 'Fine: ' : 'To do: '}</span>{c.text}{!c.ok && c.itemId && <> <button type="button" className="font-semibold text-brand-2 hover:underline" onClick={() => onOpen(c.itemId!)}>Open it</button></>}{c.key === 'unconfirmed' && !c.itemId && <> <Link href="/profile" className="font-semibold text-brand-2 hover:underline">Read them</Link></>}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">The checks start with your first entry.</p>}
    </Card>
  );
}

function Transfer({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'in' | 'out'>('in');
  const save = useAction((format: string) => download(`/evidence/timeline/export?format=${format}`, `career_profile.${format}`), { success: 'File saved' });
  const files: Array<[string, string, string]> = [
    ['json', 'JSON Resume', 'An open format that other resume tools read. You can also bring it back in here.'],
    ['docx', 'Word document', 'Every confirmed entry in order, for reading or editing.'],
    ['pdf', 'PDF', 'The same document, for reading and keeping.'],
  ];
  return (
    <Modal open onClose={onClose} title="Import or export your profile" wide>
      <Segmented label="Direction" value={tab} onChange={setTab} items={[{ value: 'in', label: 'Import' }, { value: 'out', label: 'Export' }]} />
      <div className="mt-4">
        {tab === 'in' ? <ResumeImport /> : (
          <>
            <ul className="divide-y divide-line-soft">
              {files.map(([k, name, what]) => (
                <li key={k} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{name}</div><div className="text-[13px] text-soft">{what}</div></div>
                  <Button size="sm" loading={save.isPending && save.variables === k} onClick={() => save.mutate(k)}><Download className="size-3.5" /> Download</Button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">The file holds your confirmed entries and your contact details. Entries you have not confirmed are left out. It stays on this computer until you send it to someone.</p>
          </>
        )}
      </div>
    </Modal>
  );
}

export default function Timeline() {
  const q = useApi<{ entries: Entry[]; undated: Entry[]; gaps: Array<{ from: string; to: string; months: number }>; checks: ProfileCheck[] }>(['timeline'], '/evidence/timeline');
  const items = useApi<any[]>(['items', 'all'], '/profile/items');
  const [filter, setFilter] = useState<Filter>('all');
  const [edit, setEdit] = useState<{ type: string; item: any } | null>(null);
  const [adding, setAdding] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const open = (id: string) => { const item = items.data?.find((x) => x._id === id); if (item) setEdit({ type: item.type, item }); };
  const all = [...(q.data?.entries ?? []), ...(q.data?.undated ?? [])];
  const f = FILTERS.find((x) => x.value === filter)!;
  const shown = (q.data?.entries ?? []).filter(f.has);
  const undated = (q.data?.undated ?? []).filter(f.has);
  const editable = (e: Entry) => (e.type === 'vault' ? undefined : () => open(e.id));
  return (
    <>
      <PageHeader
        title="Career timeline"
        subtitle="Every role, qualification and milestone in one place. Each entry shows where it came from and what backs it."
        actions={<><Button onClick={() => setTransfer(true)}>Import / export profile</Button><Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" /> Add entry</Button></>}
      />
      {q.isLoading ? <Loading rows={5} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : (
        <>
          <Tabs label="Show" value={filter} onChange={setFilter} items={FILTERS.filter((x) => x.always || all.some(x.has)).map((x) => ({ value: x.value, label: x.label }))} />
          <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="min-w-0 space-y-5">
              {!all.length ? (
                <Empty title="Nothing on your timeline yet" body="Add your roles, projects, education and certificates by hand, or read them from your resume." action={<div className="flex flex-wrap justify-center gap-2"><Button onClick={() => setTransfer(true)}>Import a resume</Button><Button variant="primary" onClick={() => setAdding(true)}>Add entry</Button></div>} />
              ) : !shown.length && !undated.length ? (
                <Empty title="Nothing here yet" body={filter === 'change' ? 'Add a promotion or a change of field. A new title at the same employer shows up here by itself.' : 'No entry of this kind.'} action={<Button onClick={() => (filter === 'change' ? setEdit({ type: 'milestone', item: null }) : setAdding(true))}>Add entry</Button>} />
              ) : (
                <>
                  {shown.length > 0 && <section aria-label="Timeline" className="rounded-card border border-line bg-panel p-5 sm:p-6"><ol>{shown.map((e, i) => <Row key={`${e.type}${e.id}`} e={e} last={i === shown.length - 1} onEdit={editable(e)} />)}</ol></section>}
                  {undated.length > 0 && <Card title="Without dates"><p className="mb-4 text-[13px] text-soft">Add a month or a year, and they take their place above.</p><ol>{undated.map((e, i) => <Row key={`${e.type}${e.id}`} e={e} last={i === undated.length - 1} onEdit={editable(e)} />)}</ol></Card>}
                </>
              )}
            </div>
            <div className="space-y-4">
              <Health checks={q.data!.checks} onOpen={open} />
              <Card title="What the marks mean">
                <ul className="space-y-2.5 text-[13px]">{Object.values(BACKING).map((b) => <li key={b.label}><Badge tone={b.tone}>{b.label}</Badge> <span className="text-soft">{b.means}</span></li>)}</ul>
              </Card>
            </div>
          </div>
        </>
      )}
      {adding && (
        <Modal open onClose={() => setAdding(false)} title="What do you want to add?">
          <div className="grid gap-2 sm:grid-cols-2">
            {ADD.map(([type, label]) => <Button key={type} onClick={() => { setAdding(false); setEdit({ type, item: null }); }}>{label}</Button>)}
            <Button onClick={() => { setAdding(false); setTransfer(true); }}>From a resume</Button>
          </div>
          <p className="mt-3 text-xs text-muted">Something you achieved goes to the <Link href="/evidence/new" className="text-brand-2 hover:underline">Evidence vault</Link>.</p>
        </Modal>
      )}
      {edit && <ItemModal type={edit.type} item={edit.item} onClose={() => setEdit(null)} />}
      {transfer && <Transfer onClose={() => setTransfer(false)} />}
    </>
  );
}
