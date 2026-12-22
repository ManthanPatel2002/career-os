'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { EMPLOYMENT_TYPES, TIER_CHOICES, WORK_MODES, dayInput, localDay, noonOf } from '@/lib/constants';
import { useAction, useApi, useLocationLabels } from '@/lib/hooks';
import { LocationsCard } from './locations';
import { PROFILE_KEYS } from './profile-items';
import { Button, Card, ErrorBox, Field, Input, Loading, Progress, Select, Textarea, VerificationBadge } from './ui';

export const PAY_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'AED', 'CHF', 'NZD'];
const csv = (a?: string[]) => (a ?? []).join(', ');
const fromCsv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** Locations and career fields are saved by their own card (which re-classifies jobs); the profile form leaves them alone. */
function withoutLocations(p: any) {
  const { locations: _l, careerFields: _c, ...rest } = p ?? {};
  return rest;
}

export function ProfileForm({ onSaved }: { onSaved: () => void }) {
  const tierLabel = useLocationLabels();
  const p = useApi<any>(['profile'], '/profile');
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
          naukriUpdatedAt: f.naukriUpdatedAt ?? null,
          softSkills: f.softSkills ?? [], preferences: withoutLocations(f.preferences),
        },
      }),
    { success: 'Profile saved', invalidate: PROFILE_KEYS, onSuccess: onSaved },
  );
  if (p.isError) return <ErrorBox error={p.error} retry={() => p.refetch()} />;
  if (p.isLoading || !f) return <Loading rows={5} />;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const pref = f.preferences ?? {};
  const setPref = (k: string, v: any) => setF({ ...f, preferences: { ...pref, [k]: v } });
  const toggle = (k: string, v: any) => setPref(k, (pref[k] ?? []).includes(v) ? pref[k].filter((x: any) => x !== v) : [...(pref[k] ?? []), v]);
  const fv = f.fieldVerification ?? {};
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <div className="min-w-0 space-y-4 lg:col-span-2">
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
            {(['portfolio', 'website', 'github', 'linkedin', 'naukri'] as const).map((k) => (
              <Field key={k} label={{ portfolio: 'Portfolio', website: 'Other website', github: 'GitHub', linkedin: 'LinkedIn', naukri: 'Naukri profile' }[k]}>
                <Input value={f.links?.[k] ?? ''} placeholder="https://…" onChange={(e) => set('links', { ...(f.links ?? {}), [k]: e.target.value || null })} />
              </Field>
            ))}
            <Field label="Naukri updated on" hint="recruiters there see recently changed profiles first" group>
              <div className="flex items-center gap-2">
                <Input type="date" aria-label="Naukri updated on" max={localDay()} value={f.naukriUpdatedAt ? dayInput(f.naukriUpdatedAt) : ''} onChange={(e) => set('naukriUpdatedAt', e.target.value ? noonOf(e.target.value) : null)} />
                <Button onClick={() => set('naukriUpdatedAt', noonOf(localDay()))}>Today</Button>
              </div>
            </Field>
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
              <Field label="Pay currency"><Select value={pref.salaryCurrency ?? 'INR'} onChange={(e) => setPref('salaryCurrency', e.target.value)}>{PAY_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
              <Field label="Expected pay, minimum per year" hint="compared with posts in the same currency"><Input type="number" value={pref.expectedSalaryMin ?? ''} onChange={(e) => setPref('expectedSalaryMin', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label="Expected pay, maximum per year"><Input type="number" value={pref.expectedSalaryMax ?? ''} onChange={(e) => setPref('expectedSalaryMax', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label="Current pay (private)"><Input type="number" value={pref.currentSalary ?? ''} onChange={(e) => setPref('currentSalary', e.target.value ? Number(e.target.value) : null)} /></Field>
              <Field label="Freelance rate per hour"><div className="flex gap-2"><Input type="number" min={0} aria-label="Freelance rate per hour" value={pref.freelanceRate ?? ''} onChange={(e) => setPref('freelanceRate', e.target.value ? Number(e.target.value) : null)} /><Select aria-label="Currency of the freelance rate" className="w-24 shrink-0" value={pref.freelanceCurrency ?? pref.salaryCurrency ?? 'INR'} onChange={(e) => setPref('freelanceCurrency', e.target.value)}>{PAY_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></div></Field>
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
      <Completeness />
    </div>
  );
}

/** What is still missing, shown until nothing is. */
export function Completeness({ short }: { short?: boolean }) {
  const c = useApi<any>(['completeness'], '/profile/completeness');
  if (!c.data) return null;
  const checks = short ? c.data.checks.filter((x: any) => !x.ok).slice(0, 4) : c.data.checks;
  if (short && !checks.length) return null;
  return (
    <Card title={`Profile ${c.data.percent}% complete`} className="min-w-0">
      <Progress pct={c.data.percent} label="Profile complete" />
      <ul className="mt-3 space-y-2 text-sm">
        {checks.map((x: any) => (
          <li key={x.key} className="flex gap-2">
            <span aria-hidden className={x.ok ? 'text-ok' : 'text-muted'}>{x.ok ? '✓' : '○'}</span>
            <div className="min-w-0">{x.label}{!x.ok && <div className="text-xs text-muted">{x.hint}</div>}</div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
