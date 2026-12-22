'use client';

import { Plus, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { VAULT_KEYS, startAchievement, type Start } from '@/components/achievement-editor';
import { Badge, Button, Card, Empty, ErrorBox, Input, LinkButton, Loading, PageHeader, Select, Tabs, Tick, cn, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { ACHIEVEMENT_CATEGORIES, fmtDay, fmtMonth, plural, type AchievementCategory } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

interface Achievement {
  _id: string; title: string; situation?: string | null; task?: string | null; action?: string | null; result?: string | null; date?: string | null; skills?: string[]; status: 'draft' | 'ready'; visibility: 'private' | 'shareable' | 'public'; strength: 'proven' | 'linked' | 'self_reported';
  category?: AchievementCategory | null; evidenceRefs: Array<{ kind: string; label?: string | null; found: boolean }>; issues: Array<{ level: 'error' | 'warning'; message: string }>; usedIn: Array<{ label: string; href: string }>; employer: { title: string; organization: string | null } | null; project: { title: string } | null;
}
const STRENGTH: Record<Achievement['strength'], { label: string; tone: Tone }> = {
  proven: { label: 'Evidence attached', tone: 'green' },
  linked: { label: 'Linked to your profile', tone: 'blue' },
  self_reported: { label: 'Needs evidence', tone: 'amber' },
};
const SEEN = { private: 'Private', shareable: 'Shareable', public: 'Public' } as const;
const chip = 'inline-flex min-h-6 max-w-full items-center rounded-full border border-line px-2.25 text-xs font-medium text-soft';
const LINK = 'font-semibold text-brand-2 hover:underline';

function Item({ a }: { a: Achievement }) {
  const ready = useAction(() => api(`/evidence/achievements/${a._id}/ready`, { body: { ready: true } }), { success: 'In your vault', invalidate: VAULT_KEYS });
  const errors = a.issues.filter((i) => i.level === 'error');
  const s = STRENGTH[a.strength];
  const cells = [['Situation & task', [a.situation, a.task].filter(Boolean).join(' ')], ['Action', a.action], ['Result', a.result]] as const;
  const proof = a.evidenceRefs.filter((r) => r.found);
  return (
    <article aria-label={a.title} className="rounded-card border border-line bg-panel p-4.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h2 className="min-w-0 text-base font-bold"><Link href={`/evidence/${a._id}`} className="hover:text-brand-2">{a.title}</Link></h2>
        <div className="flex flex-wrap gap-2">
          {a.status === 'draft' && <Badge>Draft</Badge>}
          <Badge tone={s.tone}>{s.label}</Badge>
          <Badge>{SEEN[a.visibility]}</Badge>
        </div>
      </div>
      <p className="mt-1 text-[13px] text-soft">{[a.employer?.organization ?? a.employer?.title, a.project?.title, fmtMonth(a.date), a.category && ACHIEVEMENT_CATEGORIES[a.category]].filter(Boolean).join(' · ') || 'Not linked to a role or project yet'}</p>
      <dl className="mt-3 grid gap-x-5 gap-y-3 text-[13px] leading-relaxed sm:grid-cols-3">
        {cells.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs font-semibold text-muted">{k}</dt><dd className={cn('break-words', !v && 'text-muted')}>{v || 'Not written yet'}</dd></div>)}
      </dl>
      {errors.length > 0 && <ul className="mt-3 space-y-0.5 text-xs text-warn">{errors.map((i) => <li key={i.message}>Needed: {i.message}</li>)}</ul>}
      <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-3">
        <span className={chip}><span className="truncate">{proof.length ? `${plural(proof.length, 'proof', 'proofs')}: ${proof.map((r) => r.label ?? r.kind).join(', ')}` : 'No evidence yet'}{a.evidenceRefs.length > proof.length ? ' (some deleted)' : ''}</span></span>
        {!!a.skills?.length && <span className={chip}><span className="truncate">Skills: {a.skills.join(', ')}</span></span>}
        {a.usedIn.length ? a.usedIn.slice(0, 3).map((u) => <Link key={u.label} href={u.href} className={cn(chip, 'hover:border-brand/50')}><span className="truncate">Used in {u.label}</span></Link>) : <span className={chip}>Not used yet</span>}
        {a.usedIn.length > 3 && <span className={chip}>+{a.usedIn.length - 3}</span>}
        <span className="ml-auto flex items-center gap-3 text-[13px]">
          {a.status === 'draft' && !errors.length && <button type="button" className={LINK} disabled={ready.isPending} onClick={() => ready.mutate(undefined)}>Mark ready</button>}
          <Link href={`/evidence/${a._id}`} aria-label={`Edit ${a.title}`} className={LINK}>Edit</Link>
        </span>
      </div>
    </article>
  );
}

interface OpenClaim { claim: string; line: string; lineNumber: number; reason: 'figure' | 'expertise'; document: { kind: string; id: string; name: string; href: string }; entry: { id: string; type: string; title: string } | null }
function Claims({ onProof }: { onProof: (s: Start) => void }) {
  const q = useApi<{ documents: number; total: number; claims: OpenClaim[] }>(['claims'], '/resumes/claims');
  const [all, setAll] = useState(false);
  if (q.isLoading) return <Loading rows={2} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const { claims, documents, total } = q.data!;
  return (
    <Card title="Claims without evidence">
      <p className="text-[13px] text-soft">{documents ? 'Lines in your current documents that nothing in the vault supports.' : 'Once you have a resume or a letter, its lines are compared with the vault here.'}</p>
      {documents > 0 && !claims.length && <p className="mt-3 text-[13px]">Nothing found in {plural(documents, 'document')}. Every number has a record behind it.</p>}
      {claims.length > 0 && (
        <ul className="mt-2 divide-y divide-line-soft border-t border-line-soft">
          {(all ? claims : claims.slice(0, 5)).map((c, i) => (
            <li key={i} className="flex items-start justify-between gap-3 py-3 text-[13px]">
              <div className="min-w-0"><div title={c.line}>“{c.reason === 'expertise' ? `Expert in ${c.claim}` : c.line.length > 90 ? c.claim : c.line}”</div><Link href={c.document.href} className="text-soft hover:text-brand-2">{c.document.name} · line {c.lineNumber}</Link></div>
              {c.reason === 'figure'
                ? <Button size="sm" className="shrink-0" onClick={() => onProof({ note: c.line, ...(c.entry?.type === 'experience' ? { employerId: c.entry.id } : c.entry?.type === 'project' ? { projectId: c.entry.id } : {}) })}>Add proof</Button>
                : <LinkButton href={c.document.href} size="sm" className="shrink-0">Reword</LinkButton>}
            </li>
          ))}
        </ul>
      )}
      {total > 5 && <button type="button" className={`mt-2 text-[13px] ${LINK}`} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${claims.length < total ? `the first ${claims.length} of ${total}` : `all ${total}`}`}</button>}
    </Card>
  );
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
interface Capture { enabled: boolean; weekday: number; time: string; nextAt: string | null; candidates: Array<{ id: string; date: string; text: string; result: string | null }> }
function Weekly() {
  const router = useRouter();
  const q = useApi<Capture>(['capture'], '/automation/capture');
  const [change, setChange] = useState(false);
  const save = useAction((v: Partial<Capture>) => api('/automation/capture', { method: 'PUT', body: { enabled: q.data!.enabled, weekday: q.data!.weekday, time: q.data!.time, ...v } }), { success: 'Reminder saved', invalidate: [['capture'], ['rules']], wait: true });
  const draft = useAction((id: string) => api<{ achievementId: string }>(`/journal/${id}/achievement`, { method: 'POST' }), { success: 'Draft made from your journal', invalidate: VAULT_KEYS, onSuccess: (a) => router.push(`/evidence/${a.achievementId}`) });
  if (q.isLoading) return <Loading rows={2} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const c = q.data!;
  return (
    <Card title="Weekly capture reminder" actions={<Tick aria-label="Weekly reminder on" checked={c.enabled} busy={save.isPending} onChange={(enabled) => save.mutate({ enabled })} />}>
      <p className="text-[13px] leading-relaxed text-soft">{c.enabled ? `Every ${DAYS[c.weekday]} at ${c.time} CareerOS asks what you finished this week and names the entries of your work journal that could go in here.` : 'Off. When it is on, CareerOS asks once a week what you finished, and names the journal entries that could go in here.'}</p>
      {change ? (
        <div className="mt-3 flex gap-2">
          <Select aria-label="Day" value={c.weekday} disabled={save.isPending} onChange={(e) => save.mutate({ weekday: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select>
          <Input aria-label="Time" type="time" className="w-32" defaultValue={c.time} key={c.time} onBlur={(e) => e.target.value && e.target.value !== c.time && save.mutate({ time: e.target.value })} />
        </div>
      ) : <button type="button" className={`mt-2 text-[13px] ${LINK}`} onClick={() => setChange(true)}>Change schedule</button>}
      {c.candidates.length > 0 && (
        <div className="mt-4 border-t border-line-soft pt-3">
          <h3 className="font-sans text-xs font-semibold tracking-normal text-muted">From your journal this week</h3>
          <ul className="divide-y divide-line-soft">
            {c.candidates.map((x) => <li key={x.id} className="flex items-start justify-between gap-3 py-2.5 text-[13px]"><div className="min-w-0"><div className="line-clamp-2">{x.text}</div><div className="text-xs text-muted">{fmtDay(x.date)}</div></div><Button size="sm" className="shrink-0" loading={draft.isPending && draft.variables === x.id} onClick={() => draft.mutate(x.id)}>Make a draft</Button></li>)}
          </ul>
        </div>
      )}
    </Card>
  );
}

type Filter = 'all' | 'none' | 'draft' | AchievementCategory;
export default function EvidenceVault() {
  const router = useRouter();
  const list = useApi<Achievement[]>(['achievements'], '/evidence/achievements');
  const legacy = useApi<any[]>(['items', 'achievement'], '/profile/items?type=achievement');
  const [note, setNote] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const start = (s: Start) => { startAchievement(s); router.push('/evidence/new'); };
  const all = list.data ?? [];
  const n = (f: Filter) => all.filter((a) => fits(a, f)).length;
  const fits = (a: Achievement, f: Filter) => f === 'all' || (f === 'draft' ? a.status === 'draft' : f === 'none' ? !a.category : a.category === f);
  const pills = ([['all', 'All'], ...Object.entries(ACHIEVEMENT_CATEGORIES), ['none', 'Not sorted'], ['draft', 'Drafts']] as Array<[Filter, string]>).filter(([k]) => k === 'all' || n(k));
  const now = pills.some(([k]) => k === filter) ? filter : 'all';
  return (
    <>
      <PageHeader title="Evidence vault" subtitle="Record wins as they happen. Resumes, letters, interview answers and reviews draw on what is here, and each line links back to its source." actions={<Button variant="primary" onClick={() => router.push('/evidence/new')}><Plus className="size-4" /> Record an achievement</Button>} />
      <form className="flex flex-wrap gap-2.5 rounded-card border border-line bg-panel p-3.5" onSubmit={(e) => { e.preventDefault(); if (note.trim()) start({ note: note.trim() }); }}>
        <Input aria-label="Quick note" className="min-w-0 flex-1 basis-64" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Quick note, for example “Found out why the monthly report was late and fixed it”" maxLength={6000} />
        <Button type="submit" disabled={!note.trim()}><Sparkles className="size-4" /> Turn into STAR</Button>
      </form>
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-3.5">
          {list.isLoading ? <Loading rows={4} /> : list.isError ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !all.length ? (
            <Empty title="No achievements yet" body="Write a sentence or two above about something you did. Start with work you can show." />
          ) : (
            <>
              <Tabs label="Kind" value={now} onChange={setFilter} items={pills.map(([value, label]) => ({ value, label, count: n(value) }))} />
              {all.filter((a) => fits(a, now)).map((a) => <Item key={a._id} a={a} />)}
            </>
          )}
          {!!legacy.data?.length && (
            <Card title="Achievements already in your profile">
              <ul className="divide-y divide-line-soft text-sm">
                {legacy.data.map((i) => (
                  <li key={i._id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">{i.title}{i.description && <div className="text-xs text-muted">{i.description}</div>}</div>
                    <Button size="sm" className="shrink-0" onClick={() => start({ note: [i.title, i.description].filter(Boolean).map((x: string) => x.replace(/([^.!?])$/, '$1.')).join(' ') })}>Use as note</Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Claims onProof={start} />
          <Weekly />
          <p className="px-1 text-[13px] text-soft">Which skills this backs: <Link href="/skills" className={LINK}>Skills & gaps</Link>. When it happened: <Link href="/timeline" className={LINK}>Career timeline</Link>.</p>
        </div>
      </div>
    </>
  );
}
