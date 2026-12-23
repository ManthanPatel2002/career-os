'use client';

import { CheckCircle2, Download } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { JobPicker } from '@/components/job-picker';
import { LookSettings, PhotoBox, TemplateGallery, useTemplates } from '@/components/resume/look';
import { CheckTab } from '@/components/resume/check';
import { NewResume, StartActions, StartPage, useStudio } from '@/components/resume/start';
import { ResumeImport } from '@/components/resume-import';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Notice, PageHeader, Select, Tabs, Textarea } from '@/components/ui';
import { api, download } from '@/lib/api';
import { RESUME_LANGUAGES, type ResumeDesign } from '@/lib/constants';
import { useDraft } from '@/lib/draft';
import { useAction, useApi } from '@/lib/hooks';

function GroundingIssues({ issues }: { issues?: any[] }) {
  if (!issues?.length) return null;
  return (
    <Notice tone="amber">
      <div className="mb-1 font-medium">Review before approving — possible unsupported content:</div>
      <ul className="list-disc pl-5 text-xs">{issues.map((i, k) => <li key={k}>{i.message}</li>)}</ul>
    </Notice>
  );
}

function Documents({ focus }: { focus?: string | null }) {
  const list = useApi<any[]>(['app-docs'], '/application-documents');
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const doc = useApi<any>(['app-doc', sel], sel ? `/application-documents/${sel}` : null);
  const [typed, setContent, saved] = useDraft<any, any>(doc.data, (d) => d.content, sel);
  const content = typed ?? '';
  const inv = [['app-docs'], ['app-doc', sel]];
  const save = useAction((v: any) => api(`/application-documents/${sel}`, { method: 'PUT', body: { content: v } }), { success: 'Saved new version', invalidate: inv, onSuccess: (_, v) => saved(v) });
  const approve = useAction(() => api(`/application-documents/${sel}/approve`, { method: 'POST' }), { success: 'Approved', invalidate: inv });
  if (list.isLoading) return <Loading />;
  if (!list.data?.length) return <Empty title="No cover letters or answers yet" body="Open a job and use the Application kit to draft a cover letter or application answers." />;
  const d = doc.data;
  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <Card title="Documents">
        <ul className="space-y-1">
          {list.data.map((x) => (
            <li key={x._id}>
              <button onClick={() => setSel(x._id)} className={`w-full rounded-lg px-2 py-1.5 text-left text-sm ${sel === x._id ? 'bg-brand/15 text-brand-2' : 'hover:bg-panel-2'}`}>
                <div className="line-clamp-1">{x.title}</div>
                <div className="text-[11px] text-muted">{x.type.replace('_', ' ')} · v{x.version} · {x.status}</div>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <div className="space-y-3 lg:col-span-3">
        {!d ? <p className="text-sm text-muted">Select a document.</p> : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={d.status === 'approved' ? 'green' : 'amber'}>{d.status}</Badge>
              <Badge>{d.generatedBy}</Badge>
              <div className="ml-auto flex gap-2">
                <Button size="sm" onClick={() => save.mutate(content)} loading={save.isPending}>Save edit</Button>
                <Button size="sm" onClick={() => approve.mutate(undefined)} disabled={d.status === 'approved'}><CheckCircle2 className="size-3.5" /> Approve</Button>
                {d.type === 'cover_letter' && <Button size="sm" onClick={() => download(`/application-documents/${sel}/export?format=pdf`, 'cover-letter.pdf')}><Download className="size-3.5" /> PDF</Button>}
                {d.type === 'cover_letter' && <Button size="sm" onClick={() => download(`/application-documents/${sel}/export?format=docx`, 'cover-letter.docx')}><Download className="size-3.5" /> DOCX</Button>}
              </div>
            </div>
            <GroundingIssues issues={d.groundingIssues} />
            {typeof content === 'string' ? (
              <Textarea rows={22} value={content} onChange={(e) => setContent(e.target.value)} className="font-[inherit] leading-relaxed" />
            ) : (
              <div className="space-y-3">
                {Object.entries(content ?? {}).map(([k, val]) => (
                  <Field key={k} label={k.replace(/([A-Z])/g, ' $1').toLowerCase()}>
                    <Textarea rows={4} value={String(val)} onChange={(e) => setContent({ ...content, [k]: e.target.value })} />
                  </Field>
                ))}
              </div>
            )}
            {d.previousVersions?.length > 0 && <p className="text-xs text-muted">{d.previousVersions.length} earlier version(s) kept.</p>}
          </>
        )}
      </div>
    </div>
  );
}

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
  const tailor = useAction((jobId: string) => api('/application-documents/tailored-resume', { body: { jobId, ...(from ? { baseResumeVersionId: from } : {}) } }), { success: 'Tailored version made. Review it, then approve it.', invalidate: [['resume-versions']], onSuccess: (r: any) => { setFrom(undefined); router.push(`/resume-studio/${r.resumeVersion._id}?step=10`); } });
  if (moved || version) return <Loading rows={6} />;
  return (
    <>
      <PageHeader title="Resume studio" subtitle="Facts live in your career profile. Each resume tells them in its own words. What you approved or sent never changes." actions={<StartActions onNew={() => setMaking(true)} onTailor={() => setFrom(null)} />} />
      <div className="mb-4"><Tabs label="Parts of the studio" value={tab} onChange={(t) => go(t === 'resumes' ? '' : `?tab=${t}`)} items={[{ value: 'resumes', label: 'Resumes' }, ...(tab === 'import' ? [{ value: 'import' as const, label: 'Import' }] : []), { value: 'templates', label: 'Templates' }, { value: 'check', label: 'Check' }, { value: 'docs', label: 'Cover letters & answers' }, { value: 'settings', label: 'Settings' }]} /></div>
      {tab === 'resumes' ? <StartPage onNew={() => setMaking(true)} onTailor={(id) => setFrom(id ?? null)} /> : tab === 'templates' ? <Gallery /> : tab === 'check' ? <CheckTab /> : tab === 'settings' ? <StudioSettings /> : tab === 'import' ? <Card title="Import a file" className="max-w-3xl"><p className="mb-3 text-[13px] text-soft">The file is read on this computer. You see what was found, correct it, and choose what is saved. The original file is kept apart and does not change.</p><ResumeImport toResume /></Card> : <Documents focus={params.get('doc')} />}
      {making && <NewResume onClose={() => setMaking(false)} />}
      {from !== undefined && <JobPicker title="Tailor a resume for a job" hint="Tailoring reorders and rewords confirmed facts from your profile. Nothing new is added." pending={tailor.isPending} onClose={() => setFrom(undefined)} onPick={(id) => tailor.mutate(id)} />}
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
