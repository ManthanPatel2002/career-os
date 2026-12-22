'use client';

import { CheckCircle2, Lock, Pencil, Plus, Share2, Sparkles, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AchievementEditor, type AchievementForm } from '@/components/achievement-editor';
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Notice, PageHeader, Stat, Tabs, Textarea, VerificationBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { PROFICIENCY_LABELS } from '@/lib/constants';

type Tab = 'achievements' | 'skills' | 'timeline';
const INV = [['achievements'], ['skill-evidence'], ['timeline'], ['career-docs']];
const STRENGTH: Record<string, { label: string; tone: 'green' | 'brand' | 'amber' }> = {
  proven: { label: 'Proof linked', tone: 'green' },
  linked: { label: 'Linked to your profile', tone: 'brand' },
  self_reported: { label: 'Your statement only', tone: 'amber' },
  demonstrated: { label: 'Shown in your work', tone: 'green' },
  supported: { label: 'Certificate or document', tone: 'brand' },
};

function Achievements() {
  const list = useApi<any[]>(['achievements'], '/evidence/achievements');
  const legacy = useApi<any[]>(['items', 'achievement'], '/profile/items?type=achievement');
  const [note, setNote] = useState('');
  const [edit, setEdit] = useState<{ item: AchievementForm; questions?: string[]; notice?: string | null } | null>(null);
  const assist = useAction(() => api<any>('/evidence/assist', { body: { note } }), { onSuccess: (r) => setEdit({ item: { ...r.draft, evidenceRefs: [], visibility: 'private' }, questions: r.questions, notice: r.notice }) });
  const ready = useAction((v: { id: string; ready: boolean }) => api(`/evidence/achievements/${v.id}/ready`, { body: { ready: v.ready } }), { success: 'Updated', invalidate: INV });
  const remove = useAction((id: string) => api(`/evidence/achievements/${id}`, { method: 'DELETE' }), { success: 'Deleted', invalidate: INV });
  return (
    <div className="space-y-4">
      <Card title="Achievement Assistant">
        <Field label="What did you do?" hint="a few rough sentences: what was wrong, what you did, what changed">
          <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reports took two days. I was asked to speed them up. I built a shared template. They now go out the same day." />
        </Field>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">Sorts your own words into Situation, Task, Action and Result, then asks for what is missing. Nothing is saved until you save it.</p>
          <div className="flex gap-2">
            <Button onClick={() => setEdit({ item: { title: '', evidenceRefs: [], metrics: [], visibility: 'private' } })}><Plus className="size-4" /> Write it myself</Button>
            <Button variant="primary" disabled={note.trim().length < 15} loading={assist.isPending} onClick={() => assist.mutate(undefined)}><Sparkles className="size-4" /> Draft from note</Button>
          </div>
        </div>
      </Card>
      {list.isLoading ? <Loading rows={3} /> : list.isError ? <ErrorBox error={list.error} /> : !list.data?.length ? (
        <Empty title="No achievements yet" body="Write a few sentences above about something you did. Start with work you can show." />
      ) : (
        list.data.map((a) => (
          <Card key={a._id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-medium">{a.title}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge tone={a.status === 'ready' ? 'green' : 'default'}>{a.status === 'ready' ? 'Ready' : 'Draft'}</Badge>
                  <Badge tone={STRENGTH[a.strength].tone}>{STRENGTH[a.strength].label}</Badge>
                  <Badge>{a.visibility === 'shareable' ? <><Share2 className="size-3" /> Can be used in applications</> : <><Lock className="size-3" /> Private</>}</Badge>
                  {a.date && <Badge>{a.date}</Badge>}
                </div>
              </div>
              <div className="flex gap-1">
                {a.status === 'ready' ? (
                  <Button size="sm" onClick={() => ready.mutate({ id: a._id, ready: false })}>Back to draft</Button>
                ) : (
                  <Button size="sm" variant="primary" disabled={a.issues.some((i: any) => i.level === 'error')} onClick={() => ready.mutate({ id: a._id, ready: true })}><CheckCircle2 className="size-3.5" /> Mark ready</Button>
                )}
                <Button size="sm" variant="ghost" aria-label={`Edit ${a.title}`} onClick={() => setEdit({ item: a, questions: a.questions })}><Pencil className="size-3.5" /></Button>
                <Button size="sm" variant="ghost" aria-label={`Delete ${a.title}`} onClick={() => confirm('Delete this achievement?') && remove.mutate(a._id)}><Trash2 className="size-3.5" /></Button>
              </div>
            </div>
            <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {(['situation', 'task', 'action', 'result'] as const).filter((k) => a[k]).map((k) => (
                <div key={k}><dt className="text-xs capitalize text-muted">{k}</dt><dd>{a[k]}</dd></div>
              ))}
            </dl>
            {a.evidenceRefs?.length > 0 && <div className="mt-2 text-xs text-muted">Evidence: {a.evidenceRefs.map((r: any) => `${r.label ?? r.kind}${r.found ? '' : ' (deleted)'}`).join(' · ')}</div>}
            {a.issues.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs">
                {a.issues.map((i: any, k: number) => <li key={k} className={i.level === 'error' ? 'text-accent' : 'text-muted'}>{i.level === 'error' ? 'Needed: ' : 'Tip: '}{i.message}</li>)}
              </ul>
            )}
          </Card>
        ))
      )}
      {!!legacy.data?.length && (
        <Card title="Achievements already in your profile">
          <ul className="space-y-2 text-sm">
            {legacy.data.map((i) => (
              <li key={i._id} className="flex items-start justify-between gap-3">
                <div>{i.title}{i.description && <div className="text-xs text-muted">{i.description}</div>}</div>
                <Button size="sm" onClick={() => { setNote([i.title, i.description].filter(Boolean).map((x: string) => x.replace(/([^.!?])$/, '$1.')).join(' ')); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Use as note</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {edit && <AchievementEditor {...edit} onClose={(saved) => { setEdit(null); if (saved) setNote(''); }} />}
    </div>
  );
}

const span = (m: number) => (m >= 12 ? `${Math.round((m / 12) * 10) / 10} years` : `${m} months`);

function Skills() {
  const q = useApi<any>(['skill-evidence'], '/evidence/skills');
  if (q.isLoading) return <Loading rows={5} />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const { skills, counts } = q.data;
  if (!skills.length) return <Empty title="No skills yet" body="Add skills in Career Profile." />;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Shown in your work" value={counts.demonstrated} />
        <Stat label="Certificate or document only" value={counts.supported} />
        <Stat label="Your statement only" value={counts.self_reported} />
      </div>
      <Notice>A skill counts as shown when a confirmed role, project, repository or ready achievement mentions it. The period is the length of that work, not time spent on the skill.</Notice>
      <Card title="Skills, least evidence first">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 pr-3">Skill</th><th className="pr-3">Evidence</th><th className="pr-3">Your rating</th><th className="pr-3">Last used</th><th className="pr-3">Work covering it</th><th>Where</th></tr></thead>
            <tbody className="divide-y divide-line">
              {skills.map((s: any) => (
                <tr key={s.id}>
                  <td className="py-2 pr-3"><div className="font-medium">{s.name}</div><div className="text-xs text-muted">{s.category}</div></td>
                  <td className="pr-3"><Badge tone={STRENGTH[s.strength].tone}>{STRENGTH[s.strength].label}</Badge></td>
                  <td className="pr-3">{s.proficiency ? PROFICIENCY_LABELS[s.proficiency] : '—'}</td>
                  <td className="pr-3">{s.lastUsed === 'present' ? 'Now' : (s.lastUsed ?? '—')}</td>
                  <td className="whitespace-nowrap pr-3">{s.spanMonths ? `up to ${span(s.spanMonths)}` : '—'}</td>
                  <td className="text-xs text-muted">{s.refs.slice(0, 3).map((r: any) => r.label).join(' · ') || (s.unconfirmed.length ? '' : '—')}{s.refs.length > 3 ? ` +${s.refs.length - 3}` : ''}{s.unconfirmed.length > 0 && <div>Not counted until you <Link href="/profile?tab=achievement" className="text-brand-2 hover:underline">confirm</Link>: {s.unconfirmed.map((r: any) => r.label).join(' · ')}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

const TYPE: Record<string, string> = { experience: 'Role', project: 'Project', education: 'Education', certification: 'Certification', achievement: 'Achievement', vault: 'Vault achievement' };

function Timeline() {
  const q = useApi<any>(['timeline'], '/evidence/timeline');
  if (q.isLoading) return <Loading rows={4} />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const { entries, undated, gaps } = q.data;
  if (!entries.length && !undated.length) return <Empty title="Nothing on your timeline yet" body="Add roles, projects and education in Career Profile." />;
  const dates = (e: any) => (e.current ? `${e.startDate ?? '?'} – now` : e.startDate && e.endDate && e.startDate !== e.endDate ? `${e.startDate} – ${e.endDate}` : (e.startDate ?? e.endDate));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Timeline" className="lg:col-span-2">
        <ol className="space-y-4 border-l border-line pl-4 text-sm">
          {entries.map((e: any) => (
            <li key={`${e.type}${e.id}`}>
              <div className="text-xs text-muted">{dates(e)} · {TYPE[e.type]}</div>
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{e.title}</span>{e.organization && <span className="text-muted">{e.organization}</span>}{e.verification && <VerificationBadge state={e.verification} />}{e.expired && <Badge tone="amber">Expired</Badge>}</div>
            </li>
          ))}
        </ol>
      </Card>
      <div className="space-y-4">
        {gaps.length > 0 && (
          <Card title="Periods with nothing recorded">
            <ul className="space-y-1 text-sm">{gaps.map((g: any) => <li key={g.from}>{g.from} – {g.to} <span className="text-muted">({g.months} months)</span></li>)}</ul>
            <p className="mt-2 text-xs text-muted">Only you see this. Add a role or course if one is missing, or prepare a short answer.</p>
          </Card>
        )}
        {undated.length > 0 && (
          <Card title="Without dates">
            <ul className="space-y-1 text-sm">{undated.map((e: any) => <li key={e.id}>{e.title} <span className="text-xs text-muted">{TYPE[e.type]}</span></li>)}</ul>
          </Card>
        )}
      </div>
    </div>
  );
}

export default function EvidenceVault() {
  const [tab, setTab] = useState<Tab>('achievements');
  return (
    <>
      <PageHeader title="Evidence Vault" subtitle="What you have done, what proves it, and which skills it backs. Records are private until you allow them in applications." />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'achievements', label: 'Achievements' }, { value: 'skills', label: 'Skill evidence' }, { value: 'timeline', label: 'Career timeline' }]} />
      <div className="mt-4">{tab === 'achievements' ? <Achievements /> : tab === 'skills' ? <Skills /> : <Timeline />}</div>
    </>
  );
}
