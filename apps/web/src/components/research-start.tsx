'use client';

import { Play, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { AiState } from '@/lib/ai';
import { api } from '@/lib/api';
import { RESEARCH_MODES, RESEARCH_MODE_LABELS, plural, type ResearchMode } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { EXAMPLES, RESEARCH_KEYS, type PlanLine, type Run, type RunRow } from '@/lib/research';
import { QuotaBar } from './ai-models';
import { Badge, Button, Card, ErrorBox, Field, Input, LinkButton, Loading, Notice, Select, Textarea, Tick, cn } from './ui';

const chip = 'inline-flex min-h-8 items-center rounded-full border border-line-strong bg-panel px-3 text-left text-[13px] font-medium text-soft hover:text-text';
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8);
const KINDS = [['', 'As in the sentence'], ['job', 'Job'], ['contract', 'Contract'], ['freelance', 'Freelance'], ['internship', 'Internship']] as const;
const WORK = [['', 'As in the sentence'], ['remote', 'Remote'], ['hybrid', 'Hybrid'], ['onsite', 'On site']] as const;

/** What the rules understood, and the words they did not. */
export function PlanView({ lines, unread, fromProfile }: { lines: PlanLine[]; unread?: string[]; fromProfile?: string[] }) {
  return (
    <div className="space-y-2 text-sm">
      <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[auto_1fr]">
        {lines.map((l) => (
          <div key={l.key} className="contents"><dt className="text-muted">{l.label}</dt><dd className="break-words font-medium max-sm:mb-1.5">{l.value}{fromProfile?.includes(l.key) && <span className="font-normal text-muted"> (from your profile)</span>}</dd></div>
        ))}
      </dl>
      {!!unread?.length && <p className="text-[13px] text-warn">Not understood, so not used: {unread.join(', ')}</p>}
    </div>
  );
}

interface More { places: string; work: string; kind: string; years: string; minScore: string; without: string }
const NONE: More = { places: '', work: '', kind: '', years: '', minScore: '', without: '' };

export function ResearchStart() {
  const router = useRouter();
  const again = useSearchParams().get('from');
  const old = useApi<Run>(['research', again], again ? `/research/${again}` : null);
  const sources = useApi<any[]>(['job-sources'], '/job-sources');
  const ai = useApi<AiState>(['ai'], '/ai');
  const recent = useApi<{ items: RunRow[] }>(['research', 'list', 1], '/research?page=1&limit=20');
  const [sentence, setSentence] = useState('');
  const [mode, setMode] = useState<ResearchMode>('all');
  const [dates, setDates] = useState({ from: '', to: '' });
  const [more, setMore] = useState<More>(NONE);
  const [wide, setWide] = useState(false);
  const [off, setOff] = useState<string[]>([]);

  useEffect(() => {
    if (!old.data) return;
    setSentence(old.data.sentence);
    setMode(RESEARCH_MODES.includes(old.data.mode as ResearchMode) && old.data.mode !== 'dates' ? (old.data.mode as ResearchMode) : 'all');
    const e = (old.data.input?.edits ?? {}) as { places?: string[]; work?: string; kinds?: string[]; years?: { max?: number }; minScore?: number; without?: string[] };
    setMore({ places: e.places?.join(', ') ?? '', work: e.work ?? '', kind: e.kinds?.[0] ?? '', years: e.years?.max != null ? String(e.years.max) : '', minScore: e.minScore != null ? String(e.minScore) : '', without: e.without?.join(', ') ?? '' });
    if (old.data.input?.edits) setWide(true);
  }, [old.data]);

  const readable = (sources.data ?? []).filter((s) => s.enabled && !['manual_only', 'needs_credentials'].includes(s.state));
  const waiting = (sources.data ?? []).filter((s) => s.enabled && s.state === 'needs_credentials');
  const chosen = readable.filter((s) => !off.includes(s.key));
  const edits = {
    ...(more.places.trim() ? { places: list(more.places) } : {}), ...(more.work ? { work: more.work } : {}), ...(more.kind ? { kinds: [more.kind] } : {}), ...(more.years ? { years: { min: 0, max: Number(more.years) } } : {}),
    ...(more.minScore ? { minScore: Number(more.minScore) } : {}), ...(more.without.trim() ? { without: list(more.without) } : {}),
  };
  const body = { sentence, mode, ...(mode === 'dates' ? { from: dates.from || undefined, to: dates.to || undefined } : {}), ...(Object.keys(edits).length ? { edits } : {}), ...(off.length ? { sources: chosen.map((s) => s.key) } : {}) };
  // The rules read the sentence while you write. No model is asked and nothing is searched.
  const [asked, setAsked] = useState('');
  const now = JSON.stringify({ sentence, mode: mode === 'dates' ? 'all' : mode, edits });
  useEffect(() => { const t = setTimeout(() => setAsked(now), 400); return () => clearTimeout(t); }, [now]);
  const [plan, setPlan] = useState<{ lines: PlanLine[]; unread: string[]; fromProfile: string[] } | null>(null);
  useEffect(() => {
    if (!asked) return;
    let on = true;
    api('/research/plan', { body: JSON.parse(asked) }).then((r) => on && setPlan(r)).catch(() => on && setPlan(null));
    return () => { on = false; };
  }, [asked]);

  const start = useAction(() => api<{ id: string }>('/research', { body }), { invalidate: RESEARCH_KEYS, onSuccess: (r) => router.push(`/researcher/${r.id}`) });
  const free = useAction(() => api<{ enabled: unknown[] }>('/job-sources/enable-free', { body: {} }), {
    invalidate: [['job-sources']],
    // One that you switched off yourself stays off, so it can be that none is left.
    success: (r) => (r.enabled.length ? `${r.enabled.length} free job sites are switched on` : 'Nothing was switched on, because you switched these sites off yourself. Choose them under Job sources.'),
  });
  const running = recent.data?.items.find((r) => r.status === 'running');
  const missingDates = mode === 'dates' && !dates.from && !dates.to;
  const set = (k: keyof More) => (e: { target: { value: string } }) => setMore({ ...more, [k]: e.target.value });

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        {running && <Notice><span>A research is running: “{running.sentence || 'your profile'}”. </span><Link className="font-semibold underline" href={`/researcher/${running.id}`}>Watch it</Link></Notice>}
        <Card>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); start.mutate(undefined); }}>
            <Field label="What are you looking for?" hint="Write it as you would say it: work, place, days, pay, what you do not want.">
              <Textarea autoFocus rows={3} maxLength={1000} value={sentence} onChange={(e) => setSentence(e.target.value)} placeholder="Remote jobs for a bookkeeper from the last week, not part time" />
            </Field>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Examples">
              {EXAMPLES.map((x) => <button key={x} type="button" className={chip} onClick={() => setSentence(x)}>{x}</button>)}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Which openings"><Select value={mode} onChange={(e) => setMode(e.target.value as ResearchMode)}>{RESEARCH_MODES.map((m) => <option key={m} value={m}>{RESEARCH_MODE_LABELS[m]}</option>)}</Select></Field>
              {mode === 'dates' && <Field label="Published from"><Input type="date" value={dates.from} max={dates.to || undefined} onChange={(e) => setDates({ ...dates, from: e.target.value })} /></Field>}
              {mode === 'dates' && <Field label="Until"><Input type="date" value={dates.to} min={dates.from || undefined} onChange={(e) => setDates({ ...dates, to: e.target.value })} /></Field>}
            </div>
            {mode === 'new' && <p className="text-[13px] text-muted">Shows only what this question has not shown you before, and openings that changed.</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" loading={start.isPending} disabled={!!running || missingDates || (sources.isSuccess && !chosen.length) || !plan?.lines.some((l) => ['titles', 'companies'].includes(l.key))}><Play className="size-4" /> Start research</Button>
              <Button type="button" aria-expanded={wide} aria-controls="research-more" onClick={() => setWide(!wide)}>More choices</Button>
            </div>
            {sources.isSuccess && !chosen.length && (
              <Notice tone="amber">
                <span>{readable.length ? 'You left out every source, so there is nothing to ask. Choose at least one under More choices.' : 'No job source is switched on, so there is nothing to ask yet.'} </span>
                {!readable.length && <span className="mt-2 flex flex-wrap items-center gap-2"><Button type="button" size="sm" loading={free.isPending} onClick={() => free.mutate(undefined)}>Switch on the free job sites</Button><Link className="font-semibold underline" href="/integrations">Choose them yourself</Link></span>}
              </Notice>
            )}
            {wide && (
              <div id="research-more" className="space-y-4 border-t border-line-soft pt-4">
                <p className="text-[13px] text-muted">What you choose here counts more than the sentence.</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Places"><Input value={more.places} maxLength={200} placeholder="Pune, Mumbai" onChange={set('places')} /></Field>
                  <Field label="Way of working"><Select value={more.work} onChange={set('work')}>{WORK.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
                  <Field label="Kind"><Select value={more.kind} onChange={set('kind')}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
                  <Field label="Asks for at most (years)"><Input inputMode="numeric" value={more.years} maxLength={2} onChange={(e) => setMore({ ...more, years: e.target.value.replace(/\D/g, '') })} /></Field>
                  <Field label="Lowest match (%)"><Input inputMode="numeric" value={more.minScore} maxLength={3} onChange={(e) => setMore({ ...more, minScore: e.target.value.replace(/\D/g, '') && String(Math.min(100, Number(e.target.value.replace(/\D/g, '')))) })} /></Field>
                  <Field label="Not wanted"><Input value={more.without} maxLength={200} placeholder="agency, night shift" onChange={set('without')} /></Field>
                </div>
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold">Sources to ask ({chosen.length} of {readable.length})</legend>
                  <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                    {readable.map((s) => (
                      <label key={s.key} className="flex items-start gap-2 text-sm">
                        <Tick checked={!off.includes(s.key)} onChange={(on) => setOff(on ? off.filter((k) => k !== s.key) : [...off, s.key])} className="mt-0.5" />
                        <span className="min-w-0"><span className="block font-medium">{s.label}</span><span className="block text-xs text-muted">{s.abilities.limits.join('. ')}</span></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            )}
          </form>
        </Card>
        <Card title="What CareerOS understood">
          {plan?.lines.length ? <PlanView {...plan} /> : <p className="flex items-center gap-2 text-sm text-muted"><Search className="size-4 shrink-0" aria-hidden /> <span>Write which work you look for, or add target roles to your <Link href="/profile" className="underline">profile</Link>.</span></p>}
        </Card>
      </div>
      <div className="space-y-4">
        <Card title="Sources">
          {sources.isError ? <ErrorBox error={sources.error} retry={() => sources.refetch()} /> : !sources.data ? <Loading rows={3} /> : (
            <div className="space-y-3 text-sm">
              <p><b>{readable.length}</b> switched on{readable.length ? `, ${readable.filter((s) => s.state === 'connected').length} tested and working` : ''}.</p>
              {!!waiting.length && <p className="text-warn">{waiting.map((s) => s.label).join(', ')}: a key is missing.</p>}
              <ul className="space-y-1">
                {[...new Set(readable.map((s) => s.abilities.group as string))].map((g) => <li key={g} className="flex justify-between gap-2"><span className="text-soft">{g}</span><span className="tabular-nums">{readable.filter((s) => s.abilities.group === g).length}</span></li>)}
              </ul>
              {!sources.data.some((s) => s.key === 'brave_search' && s.enabled) && <p className="text-[13px] text-muted">Web search is off. It needs your own Brave key.</p>}
              <LinkButton size="sm" href="/integrations">{readable.length ? 'Change sources' : 'Switch on sources'}</LinkButton>
            </div>
          )}
        </Card>
        <Card title="AI for this research">
          {ai.isError ? <ErrorBox error={ai.error} retry={() => ai.refetch()} /> : !ai.data ? <Loading rows={2} /> : (
            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-2"><Badge tone={ai.data.public.ready ? 'green' : 'default'} className="shrink-0">{ai.data.public.ready ? 'Ready' : 'Not used'}</Badge><span className={cn('min-w-0', !ai.data.public.ready && 'text-muted')}>{ai.data.public.ready ? 'Free models read listings that rules do not understand.' : `${ai.data.public.text} The research works with rules alone.`}</span></div>
              {ai.data.key.set && <QuotaBar q={ai.data.quota} budget="research" />}
              <LinkButton size="sm" href="/ai-models">AI models</LinkButton>
            </div>
          )}
        </Card>
        {!!recent.data?.items.length && <p className="px-1 text-[13px] text-muted">{plural(recent.data.items.length, 'research', 'researches')} in the <Link className="underline" href="/researcher?tab=history">history</Link>.</p>}
      </div>
    </div>
  );
}
