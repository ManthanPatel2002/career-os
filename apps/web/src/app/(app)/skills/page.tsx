'use client';

import { ChevronDown, FileSearch, Plus } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useMemo, useState } from 'react';
import { ItemModal, PROFILE_KEYS } from '@/components/profile-items';
import { Badge, Button, Card, Empty, ErrorBox, Input, Kpi, LinkButton, Loading, Modal, Notice, PageHeader, Pick, Select, cn, table, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { GAP_LABELS, MIN_SAMPLE, PROFICIENCY_LABELS, monthsAgo, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

type State = keyof typeof GAP_LABELS;
interface GapSkill { skill: string; employers: number; required: number; pct: number; state: State; proficiency: number | null; helpedBy: string[]; learnFirst: string[]; learning?: { id: string; title: string; status: string } | null }
interface Gap { role: string; posts: number; employers: number; years: { median: number | null; posts: number }; rows: GapSkill[]; covered: number; backed: number; next: { learn: GapSkill[]; prove: GapSkill[]; refresh: GapSkill[] }; examples: Array<{ id: string; title: string; company: string | null }> }
interface Skill {
  id: string; name: string; category: string; technical: boolean; strength: 'demonstrated' | 'supported' | 'self_reported'; proficiency: number | null; lastUsed: string | null; confirmed: boolean; refresh: boolean; employers: number; related: string[];
  /** How many different kinds of record show it, and how many of each. */
  kinds: number; by: Record<string, number>; backedBy: Array<{ kind: string; id: string; label: string }>; spanMonths: number; unconfirmed: string[];
}

const LINK = 'text-brand-2 hover:underline';
const TONE: Record<State, Tone> = { backed: 'green', refresh: 'amber', claimed: 'blue', unconfirmed: 'blue', missing: 'amber' };
const KINDS: Record<string, [string, string?]> = { experience: ['role'], project: ['project'], github: ['repository', 'repositories'], achievement: ['achievement'], certification: ['certificate'], document: ['document'], link: ['page'], email: ['email'] };
const backed = (by: Record<string, number>) => Object.entries(by).map(([k, n]) => plural(n, KINDS[k]?.[0] ?? k, KINDS[k]?.[1])).join(' · ');
const span = (m: number) => (m >= 12 ? `${Math.round((m / 12) * 10) / 10} years` : plural(m, 'month'));

/** The same words as on the timeline: verified by a document, shown by work, or only stated. */
function status(s: Skill): { label: string; tone: Tone; title: string } {
  if (!s.confirmed) return { label: 'Not confirmed', tone: 'amber', title: 'Read from a document. Confirm it in your profile.' };
  if (s.refresh) return { label: 'Needs refresh', tone: 'amber', title: 'No confirmed work of the last 12 months shows it.' };
  if (s.by.certification || s.by.document) return { label: 'Verified', tone: 'green', title: 'A certificate or document names it.' };
  if (s.strength === 'demonstrated') return { label: 'Demonstrated', tone: 'blue', title: 'Confirmed work shows it.' };
  return { label: 'Self-reported', tone: 'default', title: 'Your word only, nothing shows it yet.' };
}

function Bars({ n }: { n: number }) {
  const on = Math.min(3, n);
  return <span role="img" aria-label={`${on} of 3`} title={n ? `${plural(n, 'kind')} of record ${n === 1 ? 'shows' : 'show'} it` : 'No record shows it'} className="inline-flex gap-1">{[0, 1, 2].map((i) => <span key={i} className={cn('h-2 w-4.5 rounded-sm', i < on ? 'bg-brand' : 'bg-line-strong/60')} />)}</span>;
}

const SHOW = [['all', 'All skills'], ['now', 'Used now'], ['refresh', 'Needs refreshing'], ['asked', 'Asked by your target roles'], ['unproven', 'Rated 4–5, no work shows it'], ['self', 'Self-reported only']] as const;
type Show = (typeof SHOW)[number][0];
const inShow = (s: Skill, f: Show) => f === 'all' || (f === 'now' ? s.lastUsed === 'present' : f === 'refresh' ? s.refresh : f === 'asked' ? s.employers > 0 : f === 'self' ? !s.kinds : (s.proficiency ?? 0) >= 4 && s.strength !== 'demonstrated');
const RECENT = (s: Skill) => (s.lastUsed === 'present' ? '9999' : (s.lastUsed ?? ''));
const SORT: Record<string, { label: string; by: (a: Skill, b: Skill) => number }> = {
  strong: { label: 'Evidence strength', by: (a, b) => b.kinds - a.kinds || Object.values(b.by).reduce((x, y) => x + y, 0) - Object.values(a.by).reduce((x, y) => x + y, 0) },
  weak: { label: 'Least evidence first', by: (a, b) => a.kinds - b.kinds },
  rating: { label: 'Your rating', by: (a, b) => (b.proficiency ?? 0) - (a.proficiency ?? 0) },
  asked: { label: 'Asked for most', by: (a, b) => b.employers - a.employers },
  recent: { label: 'Last used', by: (a, b) => RECENT(b).localeCompare(RECENT(a)) },
  name: { label: 'Name', by: () => 0 },
};
const FIRST = 12;

function Matrix({ skills, employers }: { skills: Skill[]; employers: number }) {
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('strong');
  const [show, setShow] = useState<Show>('all');
  const [open, setOpen] = useState<string>();
  const [more, setMore] = useState(false);
  const rate = useAction((v: { id: string; proficiency: number | null }) => api(`/profile/items/${v.id}`, { method: 'PATCH', body: { proficiency: v.proficiency } }), { success: 'Rating saved', invalidate: [['skill-matrix'], ['skill-gap'], ['skill-evidence'], ['items']], wait: true });
  const categories = [...new Set(skills.map((s) => s.category))].sort();
  const rows = skills.filter((s) => (!category || s.category === category) && inShow(s, show)).sort((a, b) => SORT[sort].by(a, b) || a.name.localeCompare(b.name));
  const visible = more ? rows : rows.slice(0, FIRST);
  return (
    <Card title="Skill matrix" flush actions={
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Pick label="Category" className="w-40" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</Pick>
        <Pick label="Show" className="w-52" value={show} onChange={(e) => setShow(e.target.value as Show)}>{SHOW.map(([k, l]) => <option key={k} value={k}>{l} ({skills.filter((s) => inShow(s, k)).length})</option>)}</Pick>
        <Pick label="Sort" className="w-44" value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORT).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</Pick>
      </div>
    }>
      <table className={cn(table.table, 'min-w-[54rem]')}>
        <thead><tr>{['Skill', 'Category', 'Your rating', 'Evidence strength', 'Last used', 'Backed by', 'Status'].map((h) => <th key={h} className={table.th}>{h}</th>)}</tr></thead>
        <tbody>
          {visible.map((s) => {
            const st = status(s);
            const on = open === s.id;
            return (
              <Fragment key={s.id}>
                <tr>
                  <th scope="row" className={cn(table.td, 'bg-head text-left text-[13px] font-semibold')}>
                    <button type="button" aria-expanded={on} className="inline-flex items-center gap-1.5 text-left hover:text-brand-2" onClick={() => setOpen(on ? undefined : s.id)}>{s.name}<ChevronDown aria-hidden className={cn('size-3.5 shrink-0 text-muted transition', on && 'rotate-180')} /></button>
                  </th>
                  <td className={table.td}>{s.category}</td>
                  <td className={table.td}>
                    <Select aria-label={`Your rating of ${s.name}`} className="h-8.5 w-34 text-[13px]" value={s.proficiency ?? ''} disabled={rate.isPending && rate.variables?.id === s.id} onChange={(e) => rate.mutate({ id: s.id, proficiency: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">Not rated</option>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{PROFICIENCY_LABELS[n]}</option>)}
                    </Select>
                  </td>
                  <td className={table.td}><Bars n={s.kinds} /></td>
                  <td className={cn(table.td, 'whitespace-nowrap')}>{monthsAgo(s.lastUsed) || <span className="text-muted">Not recorded</span>}</td>
                  <td className={cn(table.td, 'text-soft')}>{backed(s.by) || <Link href="/evidence/new" className={LINK}>Add where you used it</Link>}</td>
                  <td className={table.td}><Badge tone={st.tone} title={st.title}>{st.label}</Badge></td>
                </tr>
                {on && (
                  <tr><td colSpan={7} className="border-b border-line bg-panel-2/60 px-3.5 py-4">
                    <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
                      <div><dt className="text-xs text-muted">Shown in</dt><dd>{s.backedBy.length ? s.backedBy.map((r) => r.label).join(' · ') : 'Nothing recorded'}{s.unconfirmed.length > 0 && <div className="mt-1 text-muted">Not counted until you <Link href="/profile" className={LINK}>confirm</Link>: {s.unconfirmed.join(' · ')}</div>}</dd></div>
                      <div><dt className="text-xs text-muted">Work covering it</dt><dd>{s.spanMonths ? `Up to ${span(s.spanMonths)}, the length of that work` : 'None'}</dd></div>
                      <div><dt className="text-xs text-muted">Asked for by your target roles</dt><dd>{employers ? `${s.employers} of ${employers} employers` : 'No job posts yet'}</dd></div>
                      <div><dt className="text-xs text-muted">Related skills you have</dt><dd>{s.related.join(', ') || 'None listed'}</dd></div>
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-4 text-[13px] font-semibold"><Link href="/evidence/new" className={LINK}>Record where you used it</Link><Link href="/profile?tab=skill" className={LINK}>Edit or confirm it</Link></div>
                  </td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {!rows.length && <p className="px-5 py-6 text-sm text-muted">No skill fits these filters.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <p className="text-xs text-muted">Bars count the different kinds of record that show a skill: work, project, repository, achievement, certificate or document. Your rating is your own judgement. It does not change match scores.</p>
        {rows.length > FIRST && <Button size="sm" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show all ${rows.length}`}</Button>}
      </div>
    </Card>
  );
}

const GROUPS: Array<{ title: string; dot: string; states: State[]; tone: Tone; none: string }> = [
  { title: 'Strengths you can prove', dot: 'bg-brand', states: ['backed'], tone: 'green', none: 'No confirmed work of the last 12 months shows one of these yet.' },
  { title: 'Partial: have it, need stronger evidence', dot: 'bg-info', states: ['claimed', 'unconfirmed', 'refresh'], tone: 'blue', none: 'Nothing here.' },
  { title: 'Missing for this role', dot: 'bg-freelance', states: ['missing'], tone: 'amber', none: 'Every listed skill is in your profile.' },
];

function RoleGap() {
  const roles = useApi<Array<{ role: string; posts: number; employers: number }>>(['skill-roles'], '/skill-intelligence/roles');
  const [picked, setPicked] = useState<string>();
  const [other, setOther] = useState(false);
  const [draft, setDraft] = useState('');
  // Your own order decides, among the roles with enough employers to count.
  const role = picked ?? (roles.data?.find((r) => r.employers >= MIN_SAMPLE) ?? [...(roles.data ?? [])].sort((a, b) => b.employers - a.employers)[0])?.role;
  const gap = useApi<Gap>(['skill-gap', role], role ? `/skill-intelligence/gap?role=${encodeURIComponent(role)}` : null);
  if (roles.isLoading) return <Loading rows={4} />;
  if (roles.isError) return <ErrorBox error={roles.error} retry={() => roles.refetch()} />;
  const custom = picked && !roles.data!.some((r) => r.role === picked) ? picked : null;
  const g = gap.data;
  return (
    <Card title="Gap analysis" actions={
      <Pick label="Target role" className="w-64 max-w-[60vw]" value={other ? '*' : (role ?? '')} onChange={(e) => { if (e.target.value === '*') setOther(true); else { setOther(false); setPicked(e.target.value); } }}>
          {!role && <option value="">No target roles yet</option>}
          {custom && <option value={custom}>{custom}</option>}
          {roles.data!.map((r) => <option key={r.role} value={r.role}>{r.role} ({plural(r.employers, 'employer')})</option>)}
          <option value="*">Another role…</option>
      </Pick>
    }>
      {other && (
        <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim().length > 1) { setPicked(draft.trim()); setOther(false); } }}>
          <Input autoFocus aria-label="Check another role" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Product Manager" maxLength={80} />
          <Button type="submit">Check</Button>
        </form>
      )}
      {!role && !other && <p className="text-sm text-soft">Add job titles in <Link href="/profile?tab=edit" className={LINK}>your profile</Link>, or choose “Another role”.</p>}
      {gap.isLoading && <Loading rows={3} />}
      {gap.isError && <ErrorBox error={gap.error} />}
      {g && !g.posts && <p className="text-sm text-soft">No saved job posts for “{g.role}”. The gap is counted from job posts, so there is nothing to compare yet. Run a <Link href="/jobs" className={LINK}>job scan</Link> for this title first.</p>}
      {g && g.posts > 0 && (
        <>
          <p className="text-[13px] text-soft">Built from {plural(g.posts, 'saved job post')} by {plural(g.employers, 'employer')} for this title. {g.years.median == null ? 'No post states the years of experience.' : `Experience asked for: ${g.years.median} years (middle value of ${plural(g.years.posts, 'post')}).`}</p>
          {g.employers < MIN_SAMPLE && <div className="mt-3"><Notice tone="amber">Only {plural(g.employers, 'employer')} so far. Read this as a hint, not as what the market asks for.</Notice></div>}
          <div className="mt-3 divide-y divide-line-soft border-t border-line-soft">
            {GROUPS.map((x) => {
              const rows = g.rows.filter((r) => x.states.includes(r.state));
              return (
                <section key={x.title} aria-label={x.title} className="py-3.5">
                  <h3 className="flex items-center gap-2.5 font-sans text-sm font-semibold tracking-normal"><span aria-hidden className={cn('size-2.5 rounded-full', x.dot)} />{x.title}</h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">{rows.length ? rows.map((r) => <Badge key={r.skill} tone={x.tone} title={`${r.employers} of ${g.employers} employers name it. ${GAP_LABELS[r.state]}.`}>{r.skill}</Badge>) : <span className="text-[13px] text-muted">{x.none}</span>}</div>
                </section>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-4">
            <LinkButton variant="primary" href={`/goals?tab=plan&role=${encodeURIComponent(g.role)}`}>Turn gaps into a development plan</LinkButton>
          </div>
          <details className="mt-5 border-t border-line-soft pt-4">
            <summary className="cursor-pointer text-sm font-semibold text-brand-2">Every skill, with counts and what to do</summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 pr-3 font-medium">Skill</th><th className="pr-3 font-medium">Employers naming it</th><th className="pr-3 font-medium">You</th><th className="font-medium">Next</th></tr></thead>
                <tbody className="divide-y divide-line-soft">
                  {g.rows.map((r) => (
                    <tr key={r.skill}>
                      <td className="py-2 pr-3 font-medium">{r.skill}</td>
                      <td className="pr-3">
                        <div className="flex items-center gap-2"><div aria-hidden className="hidden h-2 w-32 shrink-0 sm:block"><div className="h-2 rounded-r bg-brand" style={{ width: `${Math.max(2, (r.employers / g.employers) * 100)}%` }} /></div><span className="whitespace-nowrap text-xs text-muted">{r.employers} of {g.employers}</span></div>
                      </td>
                      <td className="pr-3"><Badge tone={TONE[r.state]}>{GAP_LABELS[r.state]}</Badge>{r.proficiency && <span className="ml-1.5 text-xs text-muted">{PROFICIENCY_LABELS[r.proficiency]}</span>}</td>
                      <td className="py-2 text-xs text-muted">
                        {r.learning ? <Link href={`/learning?open=${r.learning.id}`} className={LINK} title={r.learning.title}>{r.learning.status === 'planned' ? 'Planned in Learning' : 'You are learning it'}</Link>
                          : r.state === 'missing' ? <>{r.learnFirst.length > 0 && `Usually after ${r.learnFirst.join(' and ')}. `}{r.helpedBy.length > 0 && `Knowing ${r.helpedBy.slice(0, 3).join(' and ')} helps. `}<Link href="/profile?tab=skill" className={LINK}>I already use it</Link></>
                          : r.state === 'unconfirmed' ? <Link href="/profile?tab=skill" className={LINK}>Confirm it if it is right</Link>
                          : r.state === 'claimed' ? <Link href="/evidence/new" className={LINK}>Record where you used it</Link>
                          : r.state === 'refresh' ? 'No work of the last 12 months shows it' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted">Each employer counts once. A skill is listed when at least two employers name it. A post naming a skill shows demand, not how much of it the job needs. Which skills build on each other comes from a small list made for CareerOS. It is a hint, not a standard.</p>
            <div className="mt-3 text-xs"><span className="text-muted">Some of the posts counted: </span>{g.examples.map((e, i) => <Fragment key={e.id}>{i > 0 && ' · '}<Link href={`/job/${e.id}`} className={LINK}>{e.title}</Link>{e.company && <span className="text-muted">, {e.company}</span>}</Fragment>)}</div>
          </details>
        </>
      )}
    </Card>
  );
}

function Emerging() {
  const q = useApi<{ recent: number; earlier: number; enough: boolean; fields: string[]; rising: Array<{ skill: string; recentN: number; earlierN: number; recentPct: number; earlierPct: number; inProfile: boolean }> }>(['skill-rising'], '/skill-intelligence/rising');
  return (
    <Card title="Emerging in your matches">
      {q.isLoading ? <Loading rows={2} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !q.data!.enough ? (
        <p className="text-[13px] leading-relaxed text-soft">Not enough job posts to see a change. This compares the last 30 days with the 90 days before, and each needs at least 30 employers. There are {q.data!.recent} and {q.data!.earlier} now{q.data!.fields.length ? ` in ${q.data!.fields.join(', ').toLowerCase()}` : ''}. It fills up as CareerOS keeps searching.</p>
      ) : !q.data!.rising.length ? (
        <p className="text-[13px] leading-relaxed text-soft">No clear change. Compared {q.data!.recent} recent and {q.data!.earlier} earlier employers. Every difference is small enough to be chance.</p>
      ) : (
        <>
          <p className="mb-1 text-[13px] text-soft">Named by more employers in the last 30 days than in the 90 days before.</p>
          <ul className="divide-y divide-line-soft">
            {q.data!.rising.map((r) => (
              <li key={r.skill} className="py-2.5 text-sm">
                <div className="flex items-center justify-between gap-3"><span className="font-medium">{r.skill}</span><span className="whitespace-nowrap text-[13px] tabular-nums text-soft">{r.earlierPct}% → {r.recentPct}%</span></div>
                <div className="text-xs text-muted">{r.earlierN} of {q.data!.earlier}, now {r.recentN} of {q.data!.recent} employers{r.inProfile ? ' · in your profile' : ''}</div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">Small numbers. Treat it as a hint, not a trend. Your sources and searches shape it.</p>
        </>
      )}
    </Card>
  );
}

function Found({ onClose }: { onClose: () => void }) {
  const q = useApi<{ resume: string | null; skills: Array<{ name: string; category: string; places: string[] }> }>(['skill-found'], '/skill-intelligence/found');
  const [sel, setSel] = useState<string[]>([]);
  const add = useAction(async (names: string[]) => { for (const n of names) await api('/skills', { body: { title: n, category: q.data!.skills.find((s) => s.name === n)?.category, verification: 'user' } }); return names.length; }, { success: (n) => `${plural(n, 'skill')} added`, invalidate: PROFILE_KEYS, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Skills found in your resume and records" wide>
      {q.isLoading ? <Loading rows={3} /> : q.isError ? <ErrorBox error={q.error} /> : !q.data!.skills.length ? (
        <Empty title="Nothing new found" body={q.data!.resume ? `Every skill that “${q.data!.resume}” and your confirmed records name is already in your profile.` : 'There is no resume here yet, and your records name no other skill.'} action={!q.data!.resume && <LinkButton href="/profile?tab=import">Import a resume</LinkButton>} />
      ) : (
        <>
          <p className="mb-3 text-[13px] text-soft">These words appear in {q.data!.resume ? `“${q.data!.resume}” or ` : ''}your confirmed records and are not in your profile. A word in a text is not yet a skill, so tick only what you can really do.</p>
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {q.data!.skills.map((s) => (
              <li key={s.name}><label className="flex items-start gap-2.5 text-sm"><input type="checkbox" className="mt-0.5" checked={sel.includes(s.name)} onChange={() => setSel((x) => (x.includes(s.name) ? x.filter((y) => y !== s.name) : [...x, s.name]))} /><span className="min-w-0">{s.name}<span className="block truncate text-xs text-muted">{s.places.slice(0, 2).join(' · ')}</span></span></label></li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={!sel.length} loading={add.isPending} onClick={() => add.mutate(sel)}>Add {sel.length ? plural(sel.length, 'skill') : 'skills'}</Button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** Skills a role, project or achievement names while the list does not hold them. Nothing is added by itself. */
function Unlisted({ onOpen }: { onOpen: () => void }) {
  const q = useApi<{ skills: Array<{ name: string }> }>(['skill-found'], '/skill-intelligence/found');
  const names = (q.data?.skills ?? []).map((s) => s.name);
  if (!names.length) return null;
  return (
    <Notice>
      Your resume and records also name {names.slice(0, 4).join(', ')}{names.length > 4 && ` and ${names.length - 4} more`}. {names.length === 1 ? 'It is' : 'They are'} not on your list yet. <button type="button" className="font-semibold text-brand-2 hover:underline" onClick={onOpen}>Look and add</button>
    </Notice>
  );
}

export default function Skills() {
  const q = useApi<{ employers: number; targets: string[]; skills: Skill[] }>(['skill-matrix'], '/skill-intelligence/matrix');
  const [found, setFound] = useState(false);
  const [add, setAdd] = useState(false);
  const skills = useMemo(() => q.data?.skills ?? [], [q.data]);
  const technical = skills.filter((s) => s.technical).length;
  const unrated = skills.length > 0 && skills.every((s) => !s.proficiency);
  return (
    <>
      <PageHeader
        title="Skills & gap analysis"
        subtitle="Mentioning a skill does not count as expertise: strength comes from evidence. Names are matched to one reference list, so “Node” and “Node.js” are one skill."
        actions={<><Button onClick={() => setFound(true)}><FileSearch className="size-4" /> Extract from resume</Button><Button variant="primary" onClick={() => setAdd(true)}><Plus className="size-4" /> Add skill</Button></>}
      />
      {q.isLoading ? <Loading rows={5} /> : q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : (
        <div className="space-y-5">
          {!skills.length ? (
            <Empty title="No skills yet" body="Add the skills you use, or take them from your resume. Then CareerOS compares them with what your target roles ask for." action={<div className="flex flex-wrap justify-center gap-2"><Button onClick={() => setFound(true)}>Extract from resume</Button><Button variant="primary" onClick={() => setAdd(true)}>Add skill</Button></div>} />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                <Kpi label="Skills tracked" value={skills.length} hint={`${technical} technical · ${skills.length - technical} other`} />
                <Kpi label="With strong evidence" value={skills.filter((s) => s.kinds >= 2).length} hint="Two or more kinds of record show it" />
                <Kpi label="Self-reported only" value={skills.filter((s) => !s.kinds).length} hint="Add evidence to strengthen" />
                <Kpi label="Needs refreshing" value={skills.filter((s) => s.refresh).length} hint="Not used in 12 months or more" />
              </div>
              {unrated && <Notice>You have not rated any skill yet. Choose your level in the table. It then stands next to your evidence.</Notice>}
              <Matrix skills={skills} employers={q.data!.employers} />
            </>
          )}
          <Unlisted onOpen={() => setFound(true)} />
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <RoleGap />
            <Emerging />
          </div>
        </div>
      )}
      {found && <Found onClose={() => setFound(false)} />}
      {add && <ItemModal type="skill" item={null} onClose={() => setAdd(false)} />}
    </>
  );
}
