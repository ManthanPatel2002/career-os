'use client';

import { ArrowDown, ArrowUp, Box, Check, Plus, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { GMAIL_RESULT, useGmailConnect } from '@/components/gmail';
import { GithubSettings } from '@/components/github-settings';
import { PAY_CURRENCIES } from '@/components/profile-form';
import { LoadTrouble } from '@/components/load-trouble';
import { ResumeImport } from '@/components/resume-import';
import { Badge, Button, ErrorBox, Field, Input, LinkButton, Loading, Notice, Select, Textarea, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { DEFAULT_JOB_TITLES, setTimeZone, timeZone, titlesFromProfile } from '@/lib/constants';
import { useAction, useApi, type LocationSettings } from '@/lib/hooks';

const STEPS = ['Resume', 'Accounts', 'Preferences', 'Daily scan'];
const zoneLabel = (z: string) => new Intl.DateTimeFormat('en-GB', { timeZone: z, timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? z;
type Save = () => Promise<void>;
/** Each step hands over what has to be saved when the person goes on. */
interface StepProps { onSave: (save: Save | null) => void }

function Head({ title, children }: { title: string; children: ReactNode }) {
  return <div className="mb-6"><h1 className="text-[26px] font-bold leading-tight sm:text-[28px]">{title}</h1><p className="mt-2 text-[15px] leading-relaxed text-soft">{children}</p></div>;
}

function ResumeStep({ onSave }: StepProps) {
  useEffect(() => onSave(null), [onSave]);
  const items = useApi<any[]>(['items'], '/profile/items');
  return (
    <>
      <Head title="Start with your resume">CareerOS reads it to fill your career profile: skills, roles, projects and education. You can fix anything after. No resume at hand? Press Continue and add things later.</Head>
      <ResumeImport />
      {!!items.data?.length && <p className="mt-4 text-sm text-muted">Your profile has {items.data.length} {items.data.length === 1 ? 'entry' : 'entries'} now.</p>}
    </>
  );
}

function Account({ name, text, state, children }: { name: string; text: string; state?: ReactNode; children?: ReactNode }) {
  return <li className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-line-soft py-4 text-sm"><div className="min-w-0 flex-1 basis-60"><b>{name}</b><div className="text-[13px] text-soft">{text}</div></div>{state}{children}</li>;
}

function AccountsStep({ onSave }: StepProps) {
  useEffect(() => onSave(null), [onSave]);
  const [github, setGithub] = useState(false);
  const gh = useApi<any>(['gh-status'], '/github/status');
  const mail = useApi<any>(['email-status'], '/email/status');
  const connect = useGmailConnect('onboarding');
  const g = mail.data;
  return (
    <>
      <Head title="Connect your accounts">CareerOS never asks for a password. You can skip any of these and add it later under Accounts.</Head>
      <ul>
        <Account name="GitHub" text="Your repositories, for your portfolio and as proof in applications." state={gh.data?.username && <Badge tone="green">Connected: {gh.data.username}</Badge>}><Button onClick={() => setGithub(true)}>{gh.data?.username ? 'Change' : 'Connect'}</Button></Account>
        <Account name="Gmail" text={g && !g.oauthConfigured ? 'Not set up on this computer yet. Until then CareerOS prepares each email and you send it from your own mail program.' : 'Sends the emails you approve. It cannot read your inbox unless you allow that later.'} state={g?.connected && <Badge tone="green">Connected</Badge>}>{g && !g.oauthConfigured ? <Badge>Supported, not configured</Badge> : !g?.connected && <Button disabled={!g} loading={connect.isPending} onClick={() => connect.mutate(false)}>Connect</Button>}</Account>
        <Account name="LinkedIn" text="LinkedIn gives apps like this no access. You paste a job or a hiring post, CareerOS writes the message, you send it on LinkedIn." state={<Badge tone="blue">Nothing to connect</Badge>} />
        <Account name="Naukri" text="Same here: CareerOS opens the search and apply pages and prepares your answers. You press the button there." state={<Badge tone="blue">Nothing to connect</Badge>} />
        <Account name="Indeed" text="Job search through Indeed’s own server, after you sign in there. You find it under Accounts when the setup is done." state={<Badge>Later, in Accounts</Badge>} />
      </ul>
      {github && <GithubSettings onClose={() => setGithub(false)} />}
    </>
  );
}

type Place = { key: string; label: string } & ({ area: { label: string; terms: string[] } } | { tier: number });
const TYPES: Array<[string, string]> = [['full_time', 'Full-time'], ['part_time', 'Part-time'], ['contract', 'Contract'], ['freelance', 'Freelance'], ['internship', 'Internship']];
const MODES: Array<[string, string]> = [['onsite', 'On-site'], ['hybrid', 'Hybrid'], ['remote', 'Remote']];

function Chips({ label, all, value, onChange }: { label: string; all: Array<[string, string]>; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset><legend className="mb-2 text-xs font-semibold text-soft">{label}</legend>
      <div className="flex flex-wrap gap-1.5">{all.map(([k, text]) => { const on = value.includes(k); return <button key={k} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])} className={cn('min-h-9 rounded-full px-3.5 text-[13px] font-medium', on ? 'bg-ink text-white' : 'bg-line-soft text-text hover:bg-panel-2')}>{text}</button>; })}</div>
    </fieldset>
  );
}

function PreferencesStep({ onSave }: StepProps) {
  const loc = useApi<LocationSettings>(['location-settings'], '/jobs/location-settings');
  const prof = useApi<any>(['profile'], '/profile');
  const items = useApi<any[]>(['items'], '/profile/items');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [country, setCountry] = useState<any>(null);
  const [f, setF] = useState<any>(null);
  const [city, setCity] = useState('');
  useEffect(() => {
    if (!loc.data || !prof.data || !items.data || places) return;
    const pr = loc.data.preferences;
    const p = prof.data.preferences ?? {};
    const tiers: number[] = p.locationTiers?.length ? p.locationTiers : [1, 2, 3, 4, 5, 6, 7];
    setCountry(pr.homeCountry);
    setPlaces(tiers.filter((t) => t >= 1 && t <= 8 && (t > 3 || pr.areas[t - 1])).map((t) => (t <= 3 ? { key: `a${t}`, label: pr.areas[t - 1].label, area: pr.areas[t - 1] } : { key: `t${t}`, label: '', tier: t })));
    // A new account starts with CareerOS's own list. Here your resume says more than that list.
    const own = (p.jobTitles ?? []).join('|') !== DEFAULT_JOB_TITLES.join('|');
    const titles: string[] = own ? (p.jobTitles ?? []) : titlesFromProfile(prof.data.headline, items.data.filter((i) => i.type === 'experience'));
    setF({ titles: titles.join(', '), types: p.employmentTypes ?? [], modes: p.workModes ?? [], years: prof.data.totalYearsExperience ?? '', currency: p.salaryCurrency ?? 'INR', pay: p.expectedSalaryMin ?? '', notice: p.noticePeriodDays ?? '' });
  }, [loc.data, prof.data, items.data, places]);
  const state = useRef({ places, country, f });
  state.current = { places, country, f };
  useEffect(() => {
    onSave(async () => {
      const { places: ps, country: c, f: v } = state.current;
      if (!ps || !v) return;
      const titles = v.titles.split(',').map((x: string) => x.trim()).filter((x: string) => x.length >= 2);
      if (!titles.length) throw new Error('Write at least one role you look for.');
      if (!ps.length) throw new Error('Keep at least one place.');
      let n = 0;
      const tiers = ps.map((x) => ('area' in x ? ++n : x.tier));
      await api('/jobs/location-settings', { method: 'PUT', body: { locations: { homeCountry: c, areas: ps.flatMap((x) => ('area' in x ? [x.area] : [])) }, careerFields: loc.data?.careerFields ?? [] } });
      await api('/profile', { method: 'PUT', body: { totalYearsExperience: v.years === '' ? null : Number(v.years), preferences: { locationTiers: tiers, jobTitles: titles, employmentTypes: v.types, workModes: v.modes, salaryCurrency: v.currency, expectedSalaryMin: v.pay === '' ? null : Number(v.pay), noticePeriodDays: v.notice === '' ? null : Number(v.notice) } } });
    });
  }, [onSave, loc.data]);
  if (loc.isError || prof.isError || items.isError) return <ErrorBox error={loc.error ?? prof.error ?? items.error} />;
  if (!places || !f || !country) return <Loading rows={4} />;
  const areas = places.filter((x) => 'area' in x).length;
  const name = (x: Place) => ('area' in x ? x.label : ({ 4: `Remote, ${country.name}`, 5: `Anywhere else in ${country.name}`, 6: 'Remote, worldwide', 7: 'Freelance and contract', 8: 'Another country, on-site' } as Record<number, string>)[x.tier]);
  const missing = [4, 5, 6, 7, 8].filter((t) => !places.some((x) => 'tier' in x && x.tier === t));
  const move = (i: number, by: number) => { const a = [...places]; const [x] = a.splice(i, 1); a.splice(i + by, 0, x); setPlaces(a); };
  const addCity = () => {
    const label = city.trim();
    if (label.length < 2 || areas >= 3) return;
    if (!places.some((x) => 'area' in x && x.label.toLowerCase() === label.toLowerCase())) { const at = places.reduce((n, x, i) => ('area' in x ? i + 1 : n), 0); setPlaces([...places.slice(0, at), { key: `n${label}`, label, area: { label, terms: [label.toLowerCase()] } }, ...places.slice(at)]); }
    setCity('');
  };
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const icon = 'grid size-8 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-text disabled:opacity-30';
  return (
    <>
      <Head title="What are you looking for?">Matching uses these. Put the places you like most at the top. {!loc.data?.saved && 'The list below is only a start: change it to your own places.'}</Head>
      <div className="space-y-5">
        <Field label="Roles you look for" hint="with a comma between them. The scan searches for these words"><Textarea rows={2} placeholder="For example: Ward Nurse, Clinic Manager" value={f.titles} onChange={(e) => set('titles', e.target.value)} /></Field>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold text-soft">Places, in order</legend>
          <ol className="divide-y divide-line-soft rounded-xl border border-line">
            {places.map((x, i) => (
              <li key={x.key} className="flex items-center gap-2 py-1.5 pl-3.5 pr-1.5 text-sm"><span className="w-5 shrink-0 text-muted">{i + 1}</span><span className="min-w-0 flex-1 break-words font-medium">{name(x)}</span>
                <button type="button" className={icon} aria-label={`Move ${name(x)} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></button>
                <button type="button" className={icon} aria-label={`Move ${name(x)} down`} disabled={i === places.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></button>
                <button type="button" className={icon} aria-label={`Remove ${name(x)}`} onClick={() => setPlaces(places.filter((y) => y !== x))}><X className="size-4" /></button>
              </li>
            ))}
          </ol>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {areas < 3 ? <><Input aria-label="City or region" placeholder="City or region" className="w-44" value={city} onChange={(e) => setCity(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCity(); } }} /><Button disabled={city.trim().length < 2} onClick={addCity}><Plus className="size-4" /> Add city</Button></> : <span className="text-[13px] text-muted">Three cities or regions at most. Remove one to add another.</span>}
            {missing.length > 0 && <Select aria-label="Add another kind of place" className="w-auto" value="" onChange={(e) => e.target.value && setPlaces([...places, { key: `t${e.target.value}`, label: '', tier: Number(e.target.value) }])}><option value="">Add another kind…</option>{missing.map((t) => <option key={t} value={t}>{name({ key: '', label: '', tier: t })}</option>)}</Select>}
          </div>
        </fieldset>
        <div className="grid gap-5 sm:grid-cols-2"><Chips label="Work types" all={TYPES} value={f.types} onChange={(v) => set('types', v)} /><Chips label="Where you work" all={MODES} value={f.modes} onChange={(v) => set('modes', v)} /></div>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Home country"><Select value={country.code} onChange={(e) => { const c = loc.data!.presets.find((x) => x.code === e.target.value); if (c) setCountry(structuredClone(c)); }}>{loc.data!.presets.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}{!loc.data!.presets.some((c) => c.code === country.code) && <option value={country.code}>{country.name}</option>}</Select></Field>
          <Field label="Experience (years)" hint="empty: counted from your roles"><Input type="number" min={0} max={60} step="0.5" value={f.years} onChange={(e) => set('years', e.target.value)} /></Field>
          <Field label="Expected pay per year" hint="the least you would take" group><div className="flex gap-2"><Select aria-label="Currency" className="w-24 shrink-0" value={f.currency} onChange={(e) => set('currency', e.target.value)}>{PAY_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select><Input type="number" min={0} aria-label="Expected pay per year" value={f.pay} onChange={(e) => set('pay', e.target.value)} /></div></Field>
          <Field label="Notice period (days)"><Input type="number" min={0} max={365} value={f.notice} onChange={(e) => set('notice', e.target.value)} /></Field>
        </div>
      </div>
    </>
  );
}

function ScanStep({ onSave }: StepProps) {
  const scan = useApi<any>(['automation-scan'], '/automation/scan');
  const sources = useApi<any[]>(['job-sources'], '/job-sources');
  const [f, setF] = useState<any>(null);
  useEffect(() => {
    if (!scan.data || f) return;
    const s = scan.data.schedule ?? { time: '08:00', daysOff: [], recheckEvery: 3, recheckUntil: 21 };
    setF({ ...s, digest: scan.data.digest.on, digestTime: scan.data.digest.time, free: true });
  }, [scan.data, f]);
  const state = useRef(f);
  state.current = f;
  useEffect(() => {
    onSave(async () => {
      const v = state.current;
      if (!v) return;
      if (v.free) await api('/job-sources/enable-free', { body: {} });
      await api('/automation/scan', { method: 'PUT', body: { paused: false, schedule: { time: v.time, daysOff: v.daysOff, recheckEvery: v.recheckEvery, recheckUntil: v.recheckUntil }, ...(scan.data?.digest.gmailConnected ? { digest: { on: v.digest, time: v.digestTime } } : {}) } });
    });
  }, [onSave, scan.data]);
  if (scan.isError) return <ErrorBox error={scan.error} retry={() => scan.refetch()} />;
  if (!f) return <Loading rows={4} />;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const d = scan.data.digest;
  const on = (sources.data ?? []).filter((s) => s.enabled).length;
  const row = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line-soft py-3.5 text-sm';
  return (
    <>
      <Head title="Your daily scan">Once a day CareerOS looks for new openings, scores them against your profile and has them ready for you. Nothing is sent until you press Send.</Head>
      <div className={row}><label htmlFor="scan-time">Run every day at</label><span className="flex items-center gap-2"><Input id="scan-time" type="time" className="w-32" value={f.time} onChange={(e) => e.target.value && set('time', e.target.value)} /><span className="text-muted">{zoneLabel(scan.data.timeZone)}</span></span></div>
      <div className={row}><span className="min-w-0">Email me what is new<span className="block text-[13px] text-muted">{d.gmailConnected ? `One email a day, only to ${d.to}` : 'Needs Gmail. You can switch it on later under Automation.'}</span></span>{d.gmailConnected ? <span className="flex items-center gap-3"><Input type="time" aria-label="Time of the daily email" className="w-32" disabled={!f.digest} value={f.digestTime} onChange={(e) => e.target.value && set('digestTime', e.target.value)} /><input type="checkbox" aria-label="Email me what is new" checked={f.digest} onChange={(e) => set('digest', e.target.checked)} /></span> : <Badge>Off</Badge>}</div>
      <div className={row}><label htmlFor="recheck">Look again during the day</label><Select id="recheck" className="w-auto" value={f.recheckEvery ?? 0} onChange={(e) => set('recheckEvery', Number(e.target.value))}><option value={0}>No</option>{[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n === 1 ? 'Every hour' : `Every ${n} hours`} until {f.recheckUntil}:00</option>)}</Select></div>
      <label className={cn(row, 'cursor-pointer')}><span className="min-w-0 flex-1 basis-60">Search the free job sites<span className="block text-[13px] text-muted">Switches on every source that needs no key and that you have not set yourself.{on ? ` ${on} on now.` : ''} You can change each one under Automation.</span></span><input type="checkbox" checked={f.free} onChange={(e) => set('free', e.target.checked)} /></label>
      <p className="mt-5 rounded-xl bg-bg px-4.5 py-4 text-sm leading-relaxed">The first scan starts as soon as you finish. You can use CareerOS while it runs. The computer has to be on for a scan to run. If it was off, CareerOS catches up when it starts again.</p>
    </>
  );
}

function Onboarding() {
  const router = useRouter();
  const params = useSearchParams();
  const me = useApi<{ name: string; timeZone: string }>(['me'], '/auth/me');
  const settings = useApi<any>(['settings'], '/settings');
  const asked = Number(params.get('step'));
  const [step, setStep] = useState(0);
  const [save, setSave] = useState<Save | null>(null);
  const setter = useRef((s: Save | null) => setSave(() => s));
  if (me.data && me.data.timeZone !== timeZone()) setTimeZone(me.data.timeZone);
  useEffect(() => { if (settings.data && !step) setStep(asked >= 1 && asked <= 4 ? asked : settings.data.onboarding?.finishedAt ? 1 : (settings.data.onboarding?.step ?? 1)); }, [settings.data, step, asked]);
  const came = params.get('gmail');
  const said = useRef(false);
  useEffect(() => {
    if (!came || said.current) return;
    said.current = true;
    const r = GMAIL_RESULT[came] ?? GMAIL_RESULT.error;
    (r.ok ? toast.success : toast.error)(r.text);
    router.replace('/onboarding?step=2');
  }, [came, router]);
  const show = (n: number) => { setSave(null); setStep(n); window.scrollTo(0, 0); api('/settings/onboarding', { method: 'PUT', body: { step: n } }).catch(() => undefined); };
  const keys = [['profile'], ['location-settings'], ['automation-scan'], ['settings'], ['job-sources'], ['jobs'], ['search-history']];
  const next = useAction(async (to: number) => { if (step < 4) await save?.(); return to; }, { invalidate: keys, onSuccess: show });
  const finish = useAction(async () => { await save?.(); await api('/settings/onboarding', { method: 'PUT', body: { step: 4, finished: true } }); }, { invalidate: keys, onSuccess: () => {
    // The scan goes on by itself. The app opens at once, and says so if the scan could not start.
    api<any>('/automation/scan/run', { method: 'POST' }).then((r) => toast.success(r.queued ? 'Your first scan has started' : 'Your first scan is done'), (e) => toast.error(`Saved, but the first scan did not start: ${e.message}`));
    router.replace('/dashboard');
  } });
  const later = useAction(() => api('/settings/onboarding', { method: 'PUT', body: { step } }), { invalidate: [['settings']], onSuccess: () => router.push('/dashboard') });
  // Going back keeps what was filled in, unless it cannot be saved yet. The last step is saved only by Finish.
  const back = async () => { if (step < 4) await save?.().catch(() => undefined); show(step - 1); };
  const busy = next.isPending || finish.isPending;
  const Step = [ResumeStep, AccountsStep, PreferencesStep, ScanStep][step - 1];
  return (
    <main className="flex min-h-screen flex-col items-center gap-7 bg-bg px-4 py-10 max-sm:gap-5 max-sm:py-6">
      <div className="flex items-center gap-2.5"><span className="grid size-8.5 place-items-center rounded-[9px] bg-brand"><Box className="size-4.5 text-white" strokeWidth={2.2} aria-hidden /></span><span className="font-head text-lg font-bold">CareerOS</span></div>
      <ol aria-label="Setup steps" className="flex flex-wrap justify-center gap-2">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const [cur, done] = [n === step, n < step];
          return <li key={label}><button type="button" aria-current={cur ? 'step' : undefined} disabled={busy || !step} onClick={() => n !== step && next.mutate(n)} className={cn('flex min-h-10 items-center gap-2 rounded-full border border-line-strong pl-1.5 pr-3.5 text-[13px] font-semibold', cur ? 'border-ink bg-ink text-white' : 'bg-panel')}><span className={cn('grid size-7 place-items-center rounded-full', cur ? 'bg-brand text-white' : done ? 'bg-brand-soft text-brand-2' : 'bg-line-soft text-soft')}>{done ? <Check className="size-3.5" aria-label="Done" /> : n}</span>{label}</button></li>;
        })}
      </ol>
      <section className="w-full max-w-[760px] rounded-[18px] border border-line bg-panel p-9 max-sm:p-5">
        <LoadTrouble />
        {settings.isError ? <ErrorBox error={settings.error} retry={() => settings.refetch()} /> : !Step ? <Loading rows={4} /> : <Step onSave={setter.current} />}
        {step > 0 && (
          <div className="mt-7 flex flex-wrap items-center gap-2.5 border-t border-line-soft pt-5">
            {step > 1 && <Button disabled={busy} onClick={back}>Back</Button>}
            <button type="button" className="min-h-10 px-1 text-[13px] font-semibold text-soft hover:text-text" disabled={busy} onClick={() => later.mutate(undefined)}>Do the rest later</button>
            <span className="flex-1" />
            {step < 4 ? <Button variant="primary" loading={next.isPending} onClick={() => next.mutate(step + 1)}>Continue</Button> : <Button variant="primary" loading={finish.isPending} onClick={() => finish.mutate(undefined)}>Finish and run first scan</Button>}
          </div>
        )}
      </section>
      {settings.data && !settings.data.onboarding && <div className="w-full max-w-[760px]"><Notice>Your account is older than this page, so everything here is already set. You can still use it to check or change your choices. <LinkButton size="sm" href="/dashboard" className="ml-1">Go to Home</LinkButton></Notice></div>}
    </main>
  );
}

export default function OnboardingPage() {
  return <Suspense fallback={<Loading />}><Onboarding /></Suspense>;
}
