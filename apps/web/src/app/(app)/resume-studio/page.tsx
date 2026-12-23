'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { LookSettings, PhotoBox, TemplateGallery, useTemplates } from '@/components/resume/look';
import { Letters } from '@/components/resume/letters';
import { CheckTab } from '@/components/resume/check';
import { TailorDialog } from '@/components/resume/tailor';
import { NewResume, StartActions, StartPage, useStudio } from '@/components/resume/start';
import { ResumeImport } from '@/components/resume-import';
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Tabs } from '@/components/ui';
import { api } from '@/lib/api';
import { RESUME_LANGUAGES, type ResumeDesign } from '@/lib/constants';
import { useDraft } from '@/lib/draft';
import { useAction, useApi } from '@/lib/hooks';

/** What a new resume begins with, and your photo. */
function StudioSettings() {
  const p = useApi<any>(['profile'], '/profile');
  const t = useTemplates();
  const [f, setF, saved] = useDraft<any, { template?: string | null; language?: string | null; country?: string | null; design?: ResumeDesign | null }>(p.data, (d) => d.preferences?.resume ?? {});
  const save = useAction((v: NonNullable<typeof f>) => api('/profile', { method: 'PUT', body: { preferences: { resume: v } } }), { success: 'Saved for new resumes', invalidate: [['profile']], onSuccess: (_, v) => saved(v) });
  if (p.isError) return <ErrorBox error={p.error} retry={() => p.refetch()} />;
  if (!f || !t.data) return <Loading />;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card title="New resumes begin with">
        <div className="space-y-4">
          <p className="text-[13px] text-soft">Resumes that you have already made do not change.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Template"><Select value={f.template ?? ''} onChange={(e) => setF({ ...f, template: e.target.value || null })}><option value="">Modern single column</option>{t.data.templates.filter((x) => x.key !== 'modern-single-column').map((x) => <option key={x.key} value={x.key}>{x.name}{x.ats === 'first' ? ' (ATS-first)' : ''}</option>)}</Select></Field>
            <Field label="Language of the headings"><Select value={f.language ?? 'en-GB'} onChange={(e) => setF({ ...f, language: e.target.value })}>{Object.entries(RESUME_LANGUAGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label="Country you apply in" hint="sets the paper size"><Input value={f.country ?? ''} maxLength={80} onChange={(e) => setF({ ...f, country: e.target.value || null })} /></Field>
          </div>
          <LookSettings template={f.template ?? 'modern-single-column'} design={f.design} onChange={(design) => setF({ ...f, design })} />
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(f)}>Save</Button>
        </div>
      </Card>
      <Card title="Your photo"><PhotoBox /></Card>
    </div>
  );
}

/** Templates with a resume of yours in them. */
function Gallery() {
  const q = useStudio();
  const router = useRouter();
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = q.data?.versions.filter((r) => !r.archived) ?? [];
  const cur = rows.find((r) => r.id === chosen) ?? rows[0];
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={6} />;
  const use = async (key: string) => { setBusy(true); try { await api(`/resumes/${cur!.id}`, { method: 'PATCH', body: { template: key, note: 'template changed' } }); router.push(`/resume-studio/${cur!.id}?panel=look`); } catch (e) { toast.error((e as Error).message); } setBusy(false); };
  return (
    <div className="space-y-4">
      {cur && <div className="max-w-sm"><Field label="Show it with"><Select value={cur.id} onChange={(e) => setChosen(e.target.value)}>{rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field></div>}
      <TemplateGallery resumeId={cur?.id} stamp={cur?.updatedAt} value={cur?.template.key} busy={busy} onPick={cur ? (t) => void use(t.key) : undefined} />
    </div>
  );
}

const TABS = ['resumes', 'templates', 'check', 'docs', 'settings', 'import'] as const;
type Tab = (typeof TABS)[number];
function Studio() {
  const params = useSearchParams();
  const router = useRouter();
  // Texts about you have their own page now, and each resume has one too. Links that were kept still lead there.
  const moved = params.get('text') || params.get('tab') === 'texts';
  const version = params.get('version');
  useEffect(() => {
    if (version) { router.replace(`/resume-studio/${version}`); return; }
    if (!moved) return;
    const p = new URLSearchParams(params.toString());
    p.delete('tab');
    if (!p.has('text')) p.set('view', 'texts');
    router.replace(`/brand?${p}`);
  }, [moved, params, router, version]);
  const asked = params.get('tab') as Tab;
  const tab: Tab = params.get('doc') ? 'docs' : TABS.includes(asked) ? asked : 'resumes';
  const go = (q: string) => router.replace(`/resume-studio${q}`, { scroll: false });
  const [making, setMaking] = useState(false);
  const [from, setFrom] = useState<string | null | undefined>(undefined);
  if (moved || version) return <Loading rows={6} />;
  return (
    <>
      <PageHeader title="Resume studio" subtitle="Facts live in your career profile. Each resume tells them in its own words. What you approved or sent never changes." actions={<StartActions onNew={() => setMaking(true)} onTailor={() => setFrom(null)} />} />
      <div className="mb-4"><Tabs label="Parts of the studio" value={tab} onChange={(t) => go(t === 'resumes' ? '' : `?tab=${t}`)} items={[{ value: 'resumes', label: 'Resumes' }, ...(tab === 'import' ? [{ value: 'import' as const, label: 'Import' }] : []), { value: 'templates', label: 'Templates' }, { value: 'check', label: 'Check' }, { value: 'docs', label: 'Cover letters & answers' }, { value: 'settings', label: 'Settings' }]} /></div>
      {tab === 'resumes' ? <StartPage onNew={() => setMaking(true)} onTailor={(id) => setFrom(id ?? null)} /> : tab === 'templates' ? <Gallery /> : tab === 'check' ? <CheckTab /> : tab === 'settings' ? <StudioSettings /> : tab === 'import' ? <Card title="Import a file" className="max-w-3xl"><p className="mb-3 text-[13px] text-soft">The file is read on this computer. You see what was found, correct it, and choose what is saved. The original file is kept apart and does not change.</p><ResumeImport toResume /></Card> : <Letters focus={params.get('doc')} />}
      {making && <NewResume onClose={() => setMaking(false)} />}
      {from !== undefined && <TailorDialog from={from} onClose={() => setFrom(undefined)} />}
    </>
  );
}

export default function ResumeStudioPage() {
  return (
    <Suspense>
      <Studio />
    </Suspense>
  );
}
