'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { daysAgo, plural } from '@/lib/constants';
import { useApi, useLocationLabels } from '@/lib/hooks';
import { payText, rateText } from '@/lib/pay';
import { Completeness } from './profile-form';
import { ItemModal, TYPE_LABEL } from './profile-items';
import { Button, Card, ErrorBox, Initials, LinkButton, Loading, Notice, VerificationBadge, cn, tones } from './ui';

const OPEN_TO: Array<[string, string, string]> = [['full_time', 'full-time', tones.green], ['remote', 'remote', tones.blue], ['freelance', 'freelance', tones.amber], ['contract', 'contract', tones.default], ['part_time', 'part-time', tones.default], ['internship', 'internships', tones.default]];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (d?: string | null) => { const m = d?.match(/^(\d{4})(?:-(\d{2}))?/); return m ? `${m[2] ? `${MONTHS[Number(m[2]) - 1]} ` : ''}${m[1]}` : ''; };
const span = (i: any) => { const [a, b] = [month(i.startDate), i.current ? 'Present' : month(i.endDate)]; return a && b ? `${a} – ${b}` : a || b; };
const label = 'text-xs font-semibold text-soft';
const GROUPS_SHOWN = 6;
const waiting = (i: any) => i.verification === 'extracted';

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return <div className="min-w-0"><div className={label}>{name}</div><div className="mt-0.5 break-words text-sm">{children ?? <span className="text-muted">Not set</span>}</div></div>;
}

function Skills({ onAdd }: { onAdd: () => void }) {
  const q = useApi<any[]>(['items', 'skill-groups'], '/profile/skill-groups');
  const [all, setAll] = useState(false);
  const more = (q.data?.length ?? 0) > GROUPS_SHOWN + 1;
  return (
    <Card title="Skills" className="min-w-0" actions={<><span className="text-xs text-soft">Bold = core skills used for matching</span><LinkButton size="sm" href="/profile?tab=skill">Edit</LinkButton></>}>
      {q.isError ? <ErrorBox error={q.error} /> : !q.data ? <Loading rows={3} /> : !q.data.length ? <div className="py-4 text-center text-sm text-muted">No skills yet. <button type="button" className="font-semibold text-brand-2 hover:underline" onClick={onAdd}>Add your first skill</button></div> : (all || !more ? q.data : q.data.slice(0, GROUPS_SHOWN)).map((g) => (
        <div key={g.name} className="grid gap-x-4 gap-y-2 border-t border-line-soft py-3.5 sm:grid-cols-[108px_1fr]">
          <div className="pt-1 text-xs font-semibold text-soft">{g.name}</div>
          <ul className="flex flex-wrap gap-1.5">
            {g.skills.map((s: any) => (
              <li key={s.id}><Link href={`/skills?skill=${encodeURIComponent(s.title)}`} title={waiting(s) ? 'Read from your resume. Confirm it before it is used.' : s.proof ? 'You have proof for this skill' : undefined} className={cn('inline-flex min-h-7 items-center rounded-full px-2.75 text-[13px]', waiting(s) ? 'border border-dashed border-line-strong text-muted' : s.core ? 'bg-brand-soft font-bold text-brand-2' : 'bg-line-soft text-text')}>{s.title}{waiting(s) && <span className="sr-only"> (not confirmed)</span>}</Link></li>
            ))}
          </ul>
        </div>
      ))}
      {more && <div className="border-t border-line-soft pt-3.5"><Button size="sm" onClick={() => setAll(!all)}>{all ? 'Show fewer groups' : `Show all ${q.data!.length} groups`}</Button></div>}
    </Card>
  );
}

function Role({ i, onEdit }: { i: any; onEdit: () => void }) {
  const [more, setMore] = useState(false);
  const text = [i.description, ...(i.bullets ?? [])].filter(Boolean);
  const shown = more ? text : text.slice(0, 2);
  return (
    <li className="flex gap-3.5 border-t border-line-soft py-4">
      <Initials name={i.organization || i.title} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="min-w-0 break-words font-semibold">{i.title}</h3><span className="flex items-center gap-2"><VerificationBadge state={i.verification} /><button type="button" aria-label={`Edit ${i.title}`} className="text-[13px] font-semibold text-brand-2 hover:underline" onClick={onEdit}>Edit</button></span></div>
        <div className="break-words text-[13px] text-soft">{[[i.organization, i.location].filter(Boolean).join(', '), span(i)].filter(Boolean).join(' · ')}</div>
        {shown.length > 0 && <div className="mt-1.5 space-y-1 text-sm leading-relaxed">{shown.map((t: string, k: number) => <p key={k} className="break-words">{t}</p>)}</div>}
        {text.length > 2 && <button type="button" className="mt-1 text-[13px] font-semibold text-brand-2 hover:underline" onClick={() => setMore(!more)}>{more ? 'Show less' : `Show ${text.length - 2} more`}</button>}
      </div>
    </li>
  );
}

function Short({ title, items, type, onAdd }: { title: string; items: any[]; type: string; onAdd: () => void }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-2"><h2 className="text-[17px] font-bold">{title}</h2><Link href={`/profile?tab=${type}`} className="text-[13px] font-semibold text-brand-2 hover:underline">{items.length > 3 ? `All ${items.length}` : 'Edit'}</Link></div>
      {items.length ? <ul className="space-y-2.5">{items.slice(0, 3).map((i) => <li key={i._id} className="min-w-0 text-sm"><div className="break-words font-semibold">{i.title}{waiting(i) && <span className="font-normal text-muted"> (not confirmed)</span>}</div><div className="break-words text-[13px] text-soft">{[[i.organization, i.location].filter(Boolean).join(', '), type === 'certification' && i.expiresAt ? `valid until ${month(i.expiresAt)}` : span(i)].filter(Boolean).join(' · ')}</div></li>)}</ul> : <button type="button" className="text-sm font-semibold text-brand-2 hover:underline" onClick={onAdd}>Add</button>}
    </div>
  );
}

function Preferences({ p, years }: { p: any; years: number | null }) {
  const tiers = useLocationLabels();
  const scan = useApi<any>(['automation-scan'], '/automation/scan');
  const pref = p.preferences ?? {};
  const places: number[] = pref.locationTiers ?? [];
  const skip: string[] = scan.data?.rules?.skipWords ?? [];
  return (
    <Card title="Job preferences" className="min-w-0">
      <p className="-mt-2 mb-3.5 text-[13px] text-soft">The daily scan and match scores read these.</p>
      <div className="space-y-3.5">
        <div><div className={cn(label, 'mb-1')}>Locations, in order</div>{places.length ? <ol className="space-y-1 text-sm">{places.map((t, k) => <li key={t}>{k + 1}. {tiers[t]}</li>)}</ol> : <p className="text-sm text-muted">Any place</p>}</div>
        <Fact name="Target roles">{pref.jobTitles?.length ? pref.jobTitles.join(', ') : null}</Fact>
        <div className="grid grid-cols-2 gap-3">
          <Fact name="Expected pay">{payText(pref.expectedSalaryMin, pref.expectedSalaryMax, pref.salaryCurrency)}</Fact>
          <Fact name="Notice period">{pref.noticePeriodDays == null ? null : pref.noticePeriodDays === 0 ? 'None' : plural(pref.noticePeriodDays, 'day')}</Fact>
          <Fact name="Experience">{years == null ? null : years ? plural(years, 'year') : null}</Fact>
          <Fact name="Freelance rate">{rateText(pref.freelanceRate, pref.freelanceCurrency ?? pref.salaryCurrency)}</Fact>
        </div>
        <div><div className={cn(label, 'mb-1.5')}>Skip jobs that mention</div>{skip.length ? <ul className="flex flex-wrap gap-1.5">{skip.map((w) => <li key={w} className="inline-flex min-h-7 items-center rounded-full bg-line-soft px-2.75 text-[13px]">{w}</li>)}</ul> : <p className="text-sm text-muted">Nothing yet</p>}</div>
        <LinkButton href="/automation" className="w-full justify-center">Edit search rules</LinkButton>
      </div>
    </Card>
  );
}

function Links({ p }: { p: any }) {
  const l = p.links ?? {};
  const rows = ([['Portfolio', l.portfolio], ['Website', l.website], ['GitHub', l.github], ['LinkedIn', l.linkedin]] as const).filter(([, u]) => u);
  const text = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const a = 'break-words font-medium text-brand-2 hover:underline';
  const naukri = l.naukri || p.naukriUpdatedAt;
  return (
    <Card title="Links" className="min-w-0">
      {!rows.length && !naukri ? <p className="text-sm text-muted">No links yet. <Link className={a} href="/profile?tab=edit">Add them</Link></p> : (
        <ul className="space-y-2 text-sm">
          {rows.map(([name, u]) => <li key={name}><a href={u} target="_blank" rel="noopener noreferrer" className={a}>{name} · {text(u)}</a></li>)}
          {naukri && <li>{l.naukri ? <a href={l.naukri} target="_blank" rel="noopener noreferrer" className={a}>Naukri profile</a> : 'Naukri profile'}<span className="text-muted"> · {p.naukriUpdatedAt ? `updated ${daysAgo(p.naukriUpdatedAt)}` : 'no update written down'}</span></li>}
        </ul>
      )}
    </Card>
  );
}

/** The profile as you would read it: who you are, what you can do, what you want. */
export function ProfileView() {
  const p = useApi<any>(['profile'], '/profile');
  const items = useApi<any[]>(['items'], '/profile/items');
  const sum = useApi<any>(['profile', 'summary'], '/profile/summary');
  const [edit, setEdit] = useState<{ type: string; item: any | null } | null>(null);
  if (p.isError || items.isError) return <ErrorBox error={p.error ?? items.error} retry={() => { p.refetch(); items.refetch(); }} />;
  if (!p.data || !items.data) return <Loading rows={6} />;
  const d = p.data;
  const pref = d.preferences ?? {};
  const of = (t: string) => items.data!.filter((i) => i.type === t);
  const open = items.data.filter(waiting);
  const first = Object.keys(TYPE_LABEL).find((t) => open.some((i) => i.type === t));
  const roles = of('experience').sort((a, b) => Number(!!b.current) - Number(!!a.current) || String(b.startDate ?? '').localeCompare(String(a.startDate ?? '')));
  const chips = OPEN_TO.filter(([k]) => (k === 'remote' ? pref.workModes : pref.employmentTypes)?.includes(k));
  const add = (type: string) => setEdit({ type, item: null });
  return (
    <div className="space-y-4">
      <section aria-label="You" className="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-card border border-line bg-panel px-6 py-6 max-sm:px-4.5">
        <Initials name={d.fullName || 'You'} round size="xl" />
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="break-words text-[26px] font-bold leading-tight">{d.fullName || 'Your name'}</h1>
          <p className="mt-1 break-words text-[15px] text-soft">{[d.headline, d.location].filter(Boolean).join(' · ') || 'Add a headline and where you live'}</p>
          {chips.length > 0 && <ul className="mt-2.5 flex flex-wrap gap-2">{chips.map(([, t, c]) => <li key={t} className={cn('inline-flex min-h-7 items-center rounded-full px-2.75 text-[13px] font-medium', c)}>Open to {t}</li>)}</ul>}
        </div>
        <div className="flex flex-wrap gap-2.5"><LinkButton href="/profile?tab=import">Import from resume</LinkButton><LinkButton variant="primary" href="/profile?tab=edit">Edit profile</LinkButton></div>
      </section>
      {open.length > 0 && <Notice tone="amber">{plural(open.length, 'entry was', 'entries were')} read from your resume or GitHub and not confirmed yet. CareerOS does not use them in applications until you say they are true. <Link href={`/profile?tab=${first}`} className="font-semibold underline">Check them</Link></Notice>}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <Skills onAdd={() => add('skill')} />
          <Card title="Experience" className="min-w-0" actions={<Button size="sm" onClick={() => add('experience')}><Plus className="size-3.5" /> Add role</Button>}>
            {roles.length ? <ul>{roles.map((i) => <Role key={i._id} i={i} onEdit={() => setEdit({ type: 'experience', item: i })} />)}</ul> : <p className="py-4 text-center text-sm text-muted">No roles yet. Add one, or import your resume.</p>}
          </Card>
          <section aria-label="Education and certifications" className="grid gap-x-8 gap-y-6 rounded-card border border-line bg-panel p-5.5 sm:grid-cols-2 max-sm:p-4.5">
            <Short title="Education" type="education" items={of('education')} onAdd={() => add('education')} />
            <Short title="Certifications" type="certification" items={of('certification')} onAdd={() => add('certification')} />
          </section>
          <nav aria-label="More of your profile" className="flex flex-wrap gap-x-5 gap-y-2 px-1 text-[13px]">
            <Link className="font-semibold text-brand-2 hover:underline" href="/profile?tab=project">Projects ({of('project').length})</Link>
            <Link className="font-semibold text-brand-2 hover:underline" href="/profile?tab=achievement">Achievements ({of('achievement').length})</Link>
            <Link className="font-semibold text-brand-2 hover:underline" href="/evidence">Evidence vault</Link>
          </nav>
        </div>
        <div className="min-w-0 space-y-4">
          <Preferences p={d} years={sum.data?.totalYears ?? null} />
          <Links p={d} />
          <Completeness short />
        </div>
      </div>
      {edit && <ItemModal type={edit.type} item={edit.item} onClose={() => setEdit(null)} />}
    </div>
  );
}
