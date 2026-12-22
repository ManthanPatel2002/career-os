'use client';

import { CheckCheck, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Select, Tabs, Textarea, VerificationBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { LocationsCard } from '@/components/locations';
import { EMPLOYMENT_TYPES, PROFICIENCY_LABELS, TIER_CHOICES, WORK_MODES } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';

type Tab = 'overview' | 'experience' | 'skill' | 'project' | 'education' | 'certification' | 'achievement' | 'import';
const TYPE_LABEL: Record<string, string> = { experience: 'Experience', skill: 'Skills', project: 'Projects', education: 'Education', certification: 'Certifications', achievement: 'Achievements' };
const csv = (a?: string[]) => (a ?? []).join(', ');
const fromCsv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** Locations and career fields are saved by their own card (which re-classifies jobs); the profile form leaves them alone. */
function withoutLocations(p: any) {
  const { locations: _l, careerFields: _c, ...rest } = p ?? {};
  return rest;
}

function Overview() {
  const tierLabel = useLocationLabels();
  const p = useApi<any>(['profile'], '/profile');
  const c = useApi<any>(['completeness'], '/profile/completeness');
  const [f, setF] = useState<any>(null);
  useEffect(() => {
    if (p.data) setF(structuredClone(p.data));
  }, [p.data]);
  const save = useAction(
    () =>
      api('/profile', {
        method: 'PUT',
        body: {
          fullName: f.fullName, headline: f.headline, summary: f.summary, email: f.email, phone: f.phone, location: f.location,
          links: f.links ?? {}, totalYearsExperience: f.totalYearsExperience === '' || f.totalYearsExperience == null ? null : Number(f.totalYearsExperience),
          softSkills: f.softSkills ?? [], preferences: withoutLocations(f.preferences),
        },
      }),
    { success: 'Profile saved', invalidate: [['profile'], ['completeness'], ['dashboard']] },
  );
  if (p.isLoading || !f) return <Loading rows={5} />;
  if (p.isError) return <ErrorBox error={p.error} />;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const pref = f.preferences ?? {};
  const setPref = (k: string, v: any) => setF({ ...f, preferences: { ...pref, [k]: v } });
  const toggle = (k: string, v: any) => setPref(k, (pref[k] ?? []).includes(v) ? pref[k].filter((x: any) => x !== v) : [...(pref[k] ?? []), v]);
  const fv = f.fieldVerification ?? {};
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card title="Identity">
          <div className="grid gap-3 sm:grid-cols-2">
            {(['fullName', 'headline', 'email', 'phone', 'location'] as const).map((k) => (
              <Field key={k} label={{ fullName: 'Full name', headline: 'Headline', email: 'Email', phone: 'Phone', location: 'Location' }[k]}>
                <div className="flex items-center gap-2">
                  <Input value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} />
                  {fv[k] && <VerificationBadge state={fv[k]} />}
                </div>
              </Field>
            ))}
            <Field label="Total experience (years)" hint="leave blank to compute from dates">
              <Input type="number" step="0.5" min={0} value={f.totalYearsExperience ?? ''} onChange={(e) => set('totalYearsExperience', e.target.value)} />
            </Field>
          </div>
          <div className="mt-3">
            <Field label="Professional summary">
              <Textarea rows={5} value={f.summary ?? ''} onChange={(e) => set('summary', e.target.value)} />
            </Field>
          </div>
        </Card>
        <Card title="Links">
          <div className="grid gap-3 sm:grid-cols-2">
            {(['github', 'linkedin', 'portfolio', 'website'] as const).map((k) => (
              <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
                <Input value={f.links?.[k] ?? ''} placeholder="https://…" onChange={(e) => set('links', { ...(f.links ?? {}), [k]: e.target.value || null })} />
              </Field>
            ))}
          </div>
        </Card>
        <Card title="Job preferences">
          <div className="space-y-3">
            <Field label="Location priority">
              <div className="flex flex-wrap gap-1.5">
                {TIER_CHOICES.map((t) => (
                  <button key={t} type="button" onClick={() => toggle('locationTiers', t)} className={`rounded-md border px-2 py-1 text-xs ${(pref.locationTiers ?? []).includes(t) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}>
                    {t}. {tierLabel[t as number]}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Target job titles" hint="comma separated">
              <Textarea rows={3} value={csv(pref.jobTitles)} onChange={(e) => setPref('jobTitles', fromCsv(e.target.value))} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Employment types">
                <div className="flex flex-wrap gap-1.5">
                  {EMPLOYMENT_TYPES.map((t) => (
                    <button key={t} type="button" onClick={() => toggle('employmentTypes', t)} className={`rounded-md border px-2 py-1 text-xs ${(pref.employmentTypes ?? []).includes(t) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}>{t.replace('_', ' ')}</button>
                  ))}
                </div>
              </Field>
              <Field label="Work modes">
                <div className="flex flex-wrap gap-1.5">
                  {WORK_MODES.filter((w) => w !== 'unknown').map((t) => (
                    <button key={t} type="button" onClick={() => toggle('workModes', t)} className={`rounded-md border px-2 py-1 text-xs ${(pref.workModes ?? []).includes(t) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}>{t}</button>
                  ))}
                </div>
              </Field>
              <Field label="Pay currency"><Select value={pref.salaryCurrency ?? 'INR'} onChange={(e) => setPref('salaryCurrency', e.target.value)}>{['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'AED', 'CHF', 'NZD'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
              <Field label="Expected pay, minimum per year" hint="compared with posts in the same currency"><Input type="number" value={pref.expectedSalaryMin ?? ''} onChange={(e) => setPref('expectedSalaryMin', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label="Expected pay, maximum per year"><Input type="number" value={pref.expectedSalaryMax ?? ''} onChange={(e) => setPref('expectedSalaryMax', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label="Current pay (private)"><Input type="number" value={pref.currentSalary ?? ''} onChange={(e) => setPref('currentSalary', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label="Notice period (days)"><Input type="number" value={pref.noticePeriodDays ?? ''} onChange={(e) => setPref('noticePeriodDays', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label="Minimum match score for alerts"><Input type="number" min={0} max={100} value={pref.minMatchScore ?? 60} onChange={(e) => setPref('minMatchScore', Number(e.target.value))} /></Field>
              <Field label="Open to relocation">
                <Select value={pref.openToRelocation ? 'yes' : 'no'} onChange={(e) => setPref('openToRelocation', e.target.value === 'yes')}>
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </Select>
              </Field>
            </div>
          </div>
        </Card>
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => save.mutate(undefined)} loading={save.isPending}>Save profile</Button>
        </div>
        <LocationsCard />
      </div>
      <Card title={`Completeness · ${c.data?.percent ?? 0}%`}>
        <div className="mb-3 h-2 rounded bg-panel-2"><div className="h-2 rounded bg-brand" style={{ width: `${c.data?.percent ?? 0}%` }} /></div>
        <ul className="space-y-2 text-sm">
          {c.data?.checks.map((x: any) => (
            <li key={x.key} className="flex gap-2">
              <span className={x.ok ? 'text-ok' : 'text-accent'}>{x.ok ? '✓' : '○'}</span>
              <div>
                {x.label}
                {!x.ok && <div className="text-xs text-muted">{x.hint}</div>}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** Earlier skills used words for the level. */
const LEVEL_TO_PROFICIENCY: Record<string, number> = { beginner: 1, intermediate: 3, advanced: 4, expert: 5 };
const BLANK = { title: '', organization: '', location: '', startDate: '', endDate: '', current: false, description: '', bullets: '', skills: '', url: '', level: '', category: '', proficiency: '', expiresAt: '', credentialId: '' };

function ItemModal({ type, item, onClose }: { type: string; item: any | null; onClose: () => void }) {
  const [f, setF] = useState<any>(BLANK);
  useEffect(() => {
    setF(item ? { ...BLANK, ...item, bullets: (item.bullets ?? []).join('\n'), skills: csv(item.skills), startDate: item.startDate ?? '', endDate: item.endDate ?? '', proficiency: item.proficiency ?? LEVEL_TO_PROFICIENCY[item.level] ?? '' } : BLANK);
  }, [item]);
  const body = () => ({
    type, title: f.title, organization: f.organization || null, location: f.location || null, startDate: f.startDate || null, endDate: f.current ? null : f.endDate || null, current: !!f.current,
    description: f.description || null, bullets: f.bullets.split('\n').map((b: string) => b.trim()).filter(Boolean), skills: fromCsv(f.skills), url: f.url || null, level: f.level || null, category: f.category || null,
    ...(type === 'skill' ? { proficiency: f.proficiency ? Number(f.proficiency) : null } : {}), ...(type === 'certification' ? { expiresAt: f.expiresAt || null, credentialId: f.credentialId || null } : {}),
  });
  const save = useAction(() => (item?._id ? api(`/profile/items/${item._id}`, { method: 'PATCH', body: body() }) : api('/profile/items', { body: { ...body(), verification: 'user' } })), { success: 'Saved', invalidate: [['items'], ['completeness']], onSuccess: onClose });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const dated = ['experience', 'project', 'education', 'certification'].includes(type);
  return (
    <Modal open onClose={onClose} title={`${item?._id ? 'Edit' : 'Add'} ${TYPE_LABEL[type].replace(/s$/, '').toLowerCase()}`} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={type === 'skill' ? 'Skill' : type === 'education' ? 'Degree' : 'Title'}><Input value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
        {type !== 'skill' && <Field label={type === 'education' ? 'Institution' : type === 'certification' ? 'Issuer' : 'Organization'}><Input value={f.organization ?? ''} onChange={(e) => set('organization', e.target.value)} /></Field>}
        {type === 'skill' && <Field label="Category"><Input value={f.category ?? ''} onChange={(e) => set('category', e.target.value)} /></Field>}
        {type === 'skill' && <Field label="Your rating"><Select value={f.proficiency ?? ''} onChange={(e) => set('proficiency', e.target.value)}><option value="">—</option>{Object.entries(PROFICIENCY_LABELS).map(([k, l]) => <option key={k} value={k}>{k} · {l}</option>)}</Select></Field>}
        {type === 'certification' && <Field label="Credential ID"><Input value={f.credentialId ?? ''} onChange={(e) => set('credentialId', e.target.value)} /></Field>}
        {type === 'certification' && <Field label="Expires (YYYY-MM)" hint="leave empty if it does not expire"><Input value={f.expiresAt ?? ''} onChange={(e) => set('expiresAt', e.target.value)} /></Field>}
        {dated && <Field label="Start (YYYY-MM)"><Input value={f.startDate} onChange={(e) => set('startDate', e.target.value)} placeholder="2023-01" /></Field>}
        {dated && (
          <Field label="End (YYYY-MM)" group>
            <div className="flex items-center gap-2">
              <Input aria-label="End (YYYY-MM)" value={f.endDate} disabled={f.current} onChange={(e) => set('endDate', e.target.value)} />
              <label className="flex items-center gap-1 text-xs text-muted"><input type="checkbox" checked={!!f.current} onChange={(e) => set('current', e.target.checked)} /> current</label>
            </div>
          </Field>
        )}
        {['experience', 'education'].includes(type) && <Field label="Location"><Input value={f.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>}
        {['project', 'certification', 'achievement'].includes(type) && <Field label="URL"><Input value={f.url ?? ''} onChange={(e) => set('url', e.target.value)} /></Field>}
      </div>
      {type !== 'skill' && (
        <div className="mt-3 space-y-3">
          <Field label="Description"><Textarea rows={3} value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
          {['experience', 'project'].includes(type) && <Field label="Bullets" hint="one per line; only real, verifiable facts"><Textarea rows={5} value={f.bullets} onChange={(e) => set('bullets', e.target.value)} /></Field>}
          {['experience', 'project'].includes(type) && <Field label="Skills used" hint="comma separated"><Input value={f.skills} onChange={(e) => set('skills', e.target.value)} /></Field>}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!f.title} onClick={() => save.mutate(undefined)} loading={save.isPending}>Save</Button>
      </div>
    </Modal>
  );
}

function Items({ type }: { type: string }) {
  const items = useApi<any[]>(['items', type], `/profile/items?type=${type}`);
  const [edit, setEdit] = useState<any | null | undefined>(undefined);
  const verify = useAction((ids: string[]) => api('/profile/items/verify', { body: { ids, state: 'verified' } }), { success: 'Marked verified', invalidate: [['items'], ['completeness']] });
  const remove = useAction((id: string) => api(`/profile/items/${id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: [['items'], ['completeness']] });
  const unverified = (items.data ?? []).filter((i) => i.verification === 'extracted');
  return (
    <Card
      title={TYPE_LABEL[type]}
      actions={
        <>
          {unverified.length > 0 && <Button size="sm" onClick={() => confirm(`Mark ${unverified.length} AI-extracted item(s) as verified? Only do this after checking each one.`) && verify.mutate(unverified.map((i) => i._id))}><CheckCheck className="size-3.5" /> Verify all ({unverified.length})</Button>}
          <Button size="sm" variant="primary" onClick={() => setEdit(null)}><Plus className="size-3.5" /> Add</Button>
        </>
      }
    >
      {items.isLoading ? <Loading /> : !items.data?.length ? (
        <Empty title={`No ${TYPE_LABEL[type].toLowerCase()} yet`} body="Add manually, import from a resume, or (for projects) include GitHub repositories." />
      ) : type === 'skill' ? (
        <div className="flex flex-wrap gap-2">
          {items.data.map((s) => (
            <div key={s._id} className="group flex items-center gap-1.5 rounded-lg border border-line bg-panel-2 px-2 py-1 text-sm">
              <span>{s.title}</span>
              <VerificationBadge state={s.verification} />
              {s.verification === 'extracted' && <button title="Verify" className="text-xs text-ok" onClick={() => verify.mutate([s._id])}>✓</button>}
              <button title="Edit" className="hidden text-muted group-hover:inline" onClick={() => setEdit(s)}><Pencil className="size-3" /></button>
              <button title="Remove" className="hidden text-muted hover:text-accent group-hover:inline" onClick={() => remove.mutate(s._id)}><Trash2 className="size-3" /></button>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {items.data.map((i) => (
            <div key={i._id} className="rounded-lg border border-line bg-panel-2 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{i.title}</div>
                  <div className="text-xs text-muted">{[i.organization, i.location, i.startDate && `${i.startDate} – ${i.current ? 'Present' : i.endDate ?? '?'}`].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="flex items-center gap-1">
                  <VerificationBadge state={i.verification} />
                  {i.source && <Badge>{i.source}</Badge>}
                  {i.verification === 'extracted' && <Button size="sm" onClick={() => verify.mutate([i._id])}>Verify</Button>}
                  <Button size="sm" variant="ghost" aria-label="Edit" onClick={() => setEdit(i)}><Pencil className="size-3.5" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => confirm('Remove this item?') && remove.mutate(i._id)}><Trash2 className="size-3.5" /></Button>
                </div>
              </div>
              {i.description && <p className="mt-2 text-sm text-text/85">{i.description}</p>}
              {i.bullets?.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-text/85">{i.bullets.map((b: string, k: number) => <li key={k}>{b}</li>)}</ul>}
              {i.skills?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{i.skills.map((s: string) => <Badge key={s}>{s}</Badge>)}</div>}
              {i.evidence?.length > 0 && <div className="mt-2 text-[11px] text-muted">Evidence: {i.evidence.join('; ')}</div>}
            </div>
          ))}
        </div>
      )}
      {edit !== undefined && <ItemModal type={type} item={edit} onClose={() => setEdit(undefined)} />}
    </Card>
  );
}

function ImportResume() {
  const uploads = useApi<any[]>(['resume-uploads'], '/resumes?kind=upload');
  const [file, setFile] = useState<File | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [result, setResult] = useState<any>(null);
  const [sel, setSel] = useState<any>(null);
  const upload = useAction(() => { const fd = new FormData(); fd.append('file', file!); return api(`/resumes/upload?useAi=${useAi}`, { form: fd }); }, {
    invalidate: [['resume-uploads']],
    onSuccess: (r: any) => {
      setResult(r);
      const p = r.parsed;
      setSel({ profileFields: ['fullName', 'headline', 'summary', 'email', 'phone', 'location'].filter((k) => p[k]), experiences: p.experiences.map((_: any, i: number) => i), projects: p.projects.map((_: any, i: number) => i), education: p.education.map((_: any, i: number) => i), certifications: p.certifications.map((_: any, i: number) => i), skills: p.skills.map((s: any) => s.name ?? s), markVerified: false });
    },
  });
  const doImport = useAction(() => api(`/resumes/${result.id}/import`, { body: { parsed: result.parsed, ...sel } }), { success: (r: any) => `Imported (${r.skippedDuplicates} duplicates skipped)`, invalidate: [['items'], ['profile'], ['completeness']], onSuccess: () => setResult(null) });
  const toggle = (k: string, v: any) => setSel({ ...sel, [k]: sel[k].includes(v) ? sel[k].filter((x: any) => x !== v) : [...sel[k], v] });
  const p = result?.parsed;
  return (
    <div className="space-y-4">
      <Card title="Upload resume (PDF or DOCX, max 5 MB)">
        <div className="flex flex-wrap items-center gap-3">
          <Input type="file" accept=".pdf,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="max-w-sm py-1.5" />
          <label className="flex items-center gap-1.5 text-sm text-muted"><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> Improve with local AI (if configured)</label>
          <Button variant="primary" disabled={!file} onClick={() => upload.mutate(undefined)} loading={upload.isPending}><Upload className="size-4" /> Parse</Button>
        </div>
        <p className="mt-2 text-xs text-muted">Files stay on this machine. Hosted AI providers only see it if you enabled personal-data consent for them.</p>
      </Card>
      {p && sel && (
        <Card title="Review extracted data — choose what to import" actions={<Badge tone="brand">{result.parseMethod}</Badge>}>
          {p.warnings?.length > 0 && <div className="mb-3"><Notice tone="amber">{p.warnings.join(' · ')}</Notice></div>}
          <div className="space-y-4 text-sm">
            <div>
              <div className="mb-1 text-xs font-medium text-muted">Profile fields</div>
              {['fullName', 'headline', 'summary', 'email', 'phone', 'location'].filter((k) => p[k]).map((k) => (
                <label key={k} className="flex gap-2"><input type="checkbox" checked={sel.profileFields.includes(k)} onChange={() => toggle('profileFields', k)} /> <span className="text-muted">{k}:</span> <span className="line-clamp-2">{p[k]}</span></label>
              ))}
            </div>
            {(['experiences', 'projects', 'education', 'certifications'] as const).map((k) => p[k]?.length > 0 && (
              <div key={k}>
                <div className="mb-1 text-xs font-medium text-muted">{k}</div>
                {p[k].map((it: any, i: number) => (
                  <label key={i} className="flex gap-2"><input type="checkbox" checked={sel[k].includes(i)} onChange={() => toggle(k, i)} /> {it.title ?? it.degree ?? it.name} {it.organization || it.institution ? `— ${it.organization ?? it.institution}` : ''} <span className="text-muted">{[it.startDate, it.endDate ?? (it.current ? 'Present' : '')].filter(Boolean).join(' – ')}</span></label>
                ))}
              </div>
            ))}
            <div>
              <div className="mb-1 text-xs font-medium text-muted">Skills ({sel.skills.length} selected)</div>
              <div className="flex flex-wrap gap-1">{p.skills.map((s: any) => { const n = s.name ?? s; return <button key={n} onClick={() => toggle('skills', n)} className={`rounded border px-1.5 py-0.5 text-xs ${sel.skills.includes(n) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted line-through'}`}>{n}</button>; })}</div>
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={sel.markVerified} onChange={(e) => setSel({ ...sel, markVerified: e.target.checked })} /> I reviewed every selected item and it is accurate (mark as verified)</label>
            <Button variant="primary" onClick={() => doImport.mutate(undefined)} loading={doImport.isPending}>Import selected</Button>
          </div>
        </Card>
      )}
      <Card title="Uploaded resumes">
        {uploads.data?.length ? (
          <ul className="space-y-1 text-sm">{uploads.data.map((u) => <li key={u._id} className="flex justify-between"><span>{u.name}</span><Badge tone={u.status === 'parsed' ? 'green' : 'red'}>{u.status}</Badge></li>)}</ul>
        ) : <p className="text-sm text-muted">None yet.</p>}
      </Card>
    </div>
  );
}

export default function ProfilePage() {
  return <Suspense fallback={<Loading />}><Profile /></Suspense>;
}
function Profile() {
  const asked = useSearchParams().get('tab');
  const [tab, setTab] = useState<Tab>(asked === 'import' || (asked && asked in TYPE_LABEL) ? (asked as Tab) : 'overview');
  return (
    <>
      <PageHeader title="Career Profile" subtitle="Your single source of truth. Every fact is labelled Verified, User-entered, AI-extracted or Missing; generated documents only use Verified and User-entered facts." />
      <div className="mb-4 overflow-x-auto">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'overview', label: 'Overview & preferences' }, ...Object.entries(TYPE_LABEL).map(([value, label]) => ({ value: value as Tab, label })), { value: 'import', label: 'Import resume' }]} />
      </div>
      {tab === 'overview' ? <Overview /> : tab === 'import' ? <ImportResume /> : <Items type={tab} />}
    </>
  );
}
