'use client';

import { CheckCircle2, Download, GitCompare, Star } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { JobPicker } from '@/components/job-picker';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, LinkButton, Loading, Modal, Notice, PageHeader, Select, Tabs, Textarea, cn, table } from '@/components/ui';
import { api, download } from '@/lib/api';
import { ago } from '@/lib/constants';
import { useDraft } from '@/lib/draft';
import { useAction, useApi } from '@/lib/hooks';

/** The page as it is exported. The text comes from the same document as the PDF. */
function ResumePreview({ doc }: { doc: any }) {
  return (
    <article aria-label="Resume" className="rounded-xl border border-line bg-white px-5 py-7 text-[13px] leading-relaxed sm:px-10 sm:py-9">
      <header>
        <div className="break-words font-head text-2xl font-bold">{doc.name}</div>
        <div className="mt-0.5 break-words text-soft">{[doc.headline, ...doc.contact].filter(Boolean).join(' · ')}</div>
      </header>
      {doc.summary && <Section title="Summary"><p>{doc.summary}</p></Section>}
      {doc.skills.length > 0 && <Section title="Skills">{doc.skills.map((s: any) => <div key={s.category}><b>{s.category}:</b> {s.items.join(', ')}</div>)}</Section>}
      {doc.experience.length > 0 && (
        <Section title="Experience">
          {doc.experience.map((e: any, i: number) => (
            <div key={i} className="mb-3">
              <div className="flex flex-wrap justify-between gap-x-3"><b>{e.title}{e.organization ? ` · ${e.organization}` : ''}</b><span className="text-soft">{e.dates}</span></div>
              <ul className="list-disc pl-5">{e.bullets.map((b: string, k: number) => <li key={k}>{b}</li>)}</ul>
            </div>
          ))}
        </Section>
      )}
      {doc.projects.length > 0 && (
        <Section title="Projects">
          {doc.projects.map((p: any, i: number) => (
            <div key={i} className="mb-3">
              <div className="flex flex-wrap justify-between gap-x-3"><b>{p.title}</b><span className="text-soft">{p.dates}</span></div>
              {p.subtitle && <div className="text-soft">{p.subtitle}</div>}
              <ul className="list-disc pl-5">{p.bullets.map((b: string, k: number) => <li key={k}>{b}</li>)}</ul>
            </div>
          ))}
        </Section>
      )}
      {doc.education.length > 0 && <Section title="Education">{doc.education.map((e: any, i: number) => <div key={i} className="flex flex-wrap justify-between gap-x-3"><span><b>{e.title}</b>{e.organization ? `, ${e.organization}` : ''}{e.detail ? `, ${e.detail}` : ''}</span><span className="text-soft">{e.dates}</span></div>)}</Section>}
      {doc.certifications.length > 0 && <Section title="Certifications">{doc.certifications.map((c: any, i: number) => <div key={i}>{c.title}{c.organization ? `, ${c.organization}` : ''}</div>)}</Section>}
    </article>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4">
      <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-brand-2">{title}</h3>
      {children}
    </section>
  );
}

function GroundingIssues({ issues }: { issues?: any[] }) {
  if (!issues?.length) return null;
  return (
    <Notice tone="amber">
      <div className="mb-1 font-medium">Review before approving — possible unsupported content:</div>
      <ul className="list-disc pl-5 text-xs">{issues.map((i, k) => <li key={k}>{i.message}</li>)}</ul>
    </Notice>
  );
}

function VersionEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const v = useApi<any>(['resume-version', id], `/resumes/versions/${id}/preview`);
  const items = useApi<any[]>(['items', 'all'], '/profile/items');
  const [c, setC, saved] = useDraft<any, any>(v.data, (d) => d.version.content, id);
  const save = useAction((v: any) => api(`/resumes/versions/${id}`, { method: 'PUT', body: v }), { success: 'Saved (approval reset to draft)', invalidate: [['resume-version', id], ['resume-versions']], onSuccess: (_, v) => saved(v) });
  if (!c || !items.data) return <Loading />;
  const byType = (t: string) => items.data!.filter((i) => i.type === t);
  const toggle = (k: string, id2: string) => setC({ ...c, [k]: c[k].includes(id2) ? c[k].filter((x: string) => x !== id2) : [...c[k], id2] });
  return (
    <Modal open onClose={onClose} title="Edit resume version" wide>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Version name"><Input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
          <Field label="Headline"><Input value={c.headline ?? ''} onChange={(e) => setC({ ...c, headline: e.target.value })} /></Field>
        </div>
        <Field label="Summary"><Textarea rows={4} value={c.summary ?? ''} onChange={(e) => setC({ ...c, summary: e.target.value })} /></Field>
        <Field label="Skills (in order)" hint="comma separated"><Textarea rows={2} value={c.skills.join(', ')} onChange={(e) => setC({ ...c, skills: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></Field>
        {(['experience', 'project', 'education', 'certification'] as const).map((t) => {
          const key = { experience: 'experienceIds', project: 'projectIds', education: 'educationIds', certification: 'certificationIds' }[t];
          return (
            <Field key={t} label={`Include ${t}`}>
              <div className="flex flex-wrap gap-1.5">
                {byType(t).map((i) => (
                  <button key={i._id} type="button" onClick={() => toggle(key, i._id)} className={`rounded-md border px-2 py-1 text-xs ${(c[key] ?? []).includes(i._id) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`} title={i.verification}>
                    {i.title}{i.verification === 'extracted' ? ' (unverified)' : ''}
                  </button>
                ))}
              </div>
            </Field>
          );
        })}
        <p className="text-xs text-muted">Only verified and user-entered items are rendered. Unverified items stay out of exports until you verify them in Career Profile.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={() => save.mutate(c)} loading={save.isPending}>Save</Button>
        </div>
      </div>
    </Modal>
  );
}

interface StudioData {
  versions: Array<{ id: string; name: string; status: string; isDefault: boolean; updatedAt: string; builtFor: { id: string; title: string; company: string | null } | null; keywords: { found: number; total: number; pct: number | null; missing: string[]; basis: 'job' | 'matches' } | null; usedIn: number }>;
  demand: { jobs: number; skills: Array<{ skill: string; posts: number; in: string[] }> };
}

/** How many of the best open jobs ask for each skill, and whether this version shows it. The count stands beside the bar. */
function Keywords({ demand, versionId }: { demand: StudioData['demand']; versionId: string }) {
  if (!demand.skills.length) return <Card title="Keywords in your best matches"><p className="text-sm text-muted">No saved job names its skills yet. Run a scan or import a job first.</p></Card>;
  return (
    <Card title="Keywords in your best matches">
      <p className="mb-3 text-[13px] text-soft">How many of your {demand.jobs} best open {demand.jobs === 1 ? 'job asks' : 'jobs ask'} for each skill, and whether this version shows it.</p>
      <table className="w-full text-[13px]">
        <thead className="sr-only"><tr><th>Skill</th><th>Jobs that ask for it</th><th>In this version</th></tr></thead>
        <tbody>
          {demand.skills.map((k) => {
            const has = k.in.includes(versionId);
            return (
              <tr key={k.skill}>
                <th scope="row" className="max-w-28 truncate py-1.5 pr-2 text-left font-medium" title={k.skill}>{k.skill}</th>
                <td className="w-full py-1.5"><span className="flex items-center gap-2"><span className="h-2 min-w-0 flex-1 rounded-full bg-line-soft"><span className={cn('block h-2 rounded-full', has ? 'bg-brand' : 'bg-freelance')} style={{ width: `${Math.max(4, (100 * k.posts) / demand.jobs)}%` }} /></span><span className="w-5 text-right tabular-nums text-muted">{k.posts}</span></span></td>
                <td className={cn('whitespace-nowrap py-1.5 pl-3 text-right text-xs font-semibold', has ? 'text-ok' : 'text-warn')}>{has ? 'Has it' : 'Missing'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2.5 text-xs text-muted">Only add a skill you have. Put it in your <Link className="font-semibold text-brand-2 hover:underline" href="/skills">skills</Link> first, then in this version.</p>
    </Card>
  );
}

function Versions({ focus, onOpen }: { focus?: string | null; onOpen: (id: string) => void }) {
  const studio = useApi<StudioData>(['resume-versions', 'studio'], '/resumes/studio');
  const [edit, setEdit] = useState(false);
  const [cmp, setCmp] = useState<string>('');
  const rows = studio.data?.versions ?? [];
  const cur = rows.find((r) => r.id === focus) ?? rows[0];
  const sel = cur?.id ?? null;
  const preview = useApi<any>(['resume-version', sel], sel ? `/resumes/versions/${sel}/preview` : null, { keep: true });
  const compare = useApi<any>(['resume-compare', sel, cmp], sel && cmp && cmp !== sel ? `/resumes/versions/${cmp}/compare/${sel}` : null);
  const inv = [['resume-versions'], ['resume-version', sel]];
  const fromProfile = useAction(() => api('/resumes/versions/from-profile', { method: 'POST' }), { success: 'Resume made from your profile', invalidate: inv, onSuccess: (r: any) => onOpen(r._id) });
  const approve = useAction(() => api(`/resumes/versions/${sel}/approve`, { method: 'POST' }), { success: 'Approved', invalidate: inv });
  const setDefault = useAction(() => api(`/resumes/versions/${sel}/default`, { method: 'POST' }), { success: 'Set as default', invalidate: inv });
  const save = (format: 'pdf' | 'docx' | 'txt') => download(`/resumes/versions/${sel}/export?format=${format}`, `resume.${format}`).catch((e) => toast.error(e.message));
  if (studio.isLoading) return <Loading rows={6} />;
  if (studio.error) return <ErrorBox error={studio.error} retry={() => studio.refetch()} />;
  if (!cur)
    return <Empty title="No resume versions yet" body="Create a master resume from your verified profile, then tailor it for a job." action={<Button variant="primary" onClick={() => fromProfile.mutate(undefined)} loading={fromProfile.isPending}>Create master resume</Button>} />;
  const v = preview.data?.version;
  const current = v && String(v._id) === sel ? v : null;
  return (
    <div className="space-y-5">
      <div className={table.wrap}>
        <table className={table.table}>
          <thead><tr>{['Version', 'Built for', 'Keyword match', 'Used in', 'Edited'].map((h) => <th key={h} className={table.th}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={cn(table.row, r.id === sel ? 'bg-brand-soft/50' : 'hover:bg-panel-2')}>
                <th scope="row" className={cn(table.td, 'text-left font-normal')}><span className="flex flex-wrap items-center gap-2"><button type="button" aria-current={r.id === sel || undefined} onClick={() => onOpen(r.id)} className="break-words text-left font-semibold hover:text-brand-2 hover:underline">{r.name}</button>{r.isDefault && <Badge tone="green">Default</Badge>}{r.status !== 'approved' && <Badge tone="amber">Draft</Badge>}</span></th>
                <td className={table.td}>{r.builtFor ? <Link className="hover:text-brand-2" href={`/job/${r.builtFor.id}`}>{r.builtFor.title}{r.builtFor.company ? `, ${r.builtFor.company}` : ''}</Link> : <span className="text-soft">All your experience</span>}</td>
                <td className={cn(table.td, 'whitespace-nowrap')}>{r.keywords ? <span title={`${r.keywords.missing.length ? `Not shown: ${r.keywords.missing.join(', ')}` : 'Shows all of them'}`}><b className="tabular-nums text-brand-2">{r.keywords.found} of {r.keywords.total}</b> <span className="text-xs text-muted">{r.keywords.basis === 'job' ? 'this job asks for' : 'most asked skills'}</span></span> : '—'}</td>
                <td className={cn(table.td, 'whitespace-nowrap')}>{r.usedIn ? `${r.usedIn} application${r.usedIn > 1 ? 's' : ''}` : <span className="text-soft">Not sent</span>}</td>
                <td className={cn(table.td, 'whitespace-nowrap text-soft')}>{ago(r.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto min-w-0 break-words text-[17px] font-bold">{cur.name}</h2>
            <Button size="sm" onClick={() => setEdit(true)}>Edit</Button>
            {cur.status !== 'approved' && <Button size="sm" variant="primary" loading={approve.isPending} onClick={() => approve.mutate(undefined)}><CheckCircle2 className="size-3.5" /> Approve</Button>}
            {!cur.isDefault && <Button size="sm" loading={setDefault.isPending} onClick={() => setDefault.mutate(undefined)}><Star className="size-3.5" /> Make default</Button>}
            {rows.length > 1 && (
              <Select value={cmp} onChange={(e) => setCmp(e.target.value)} className="h-8.5 w-44 text-[13px]" aria-label="Compare with">
                <option value="">Compare with…</option>
                {rows.filter((r) => r.id !== sel).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            )}
          </div>
          <GroundingIssues issues={current?.groundingIssues} />
          {compare.data && (
            <Card title={<span className="flex items-center gap-1.5"><GitCompare className="size-4" /> {compare.data.a.name} → {compare.data.b.name}</span>}>
              <div className="text-sm">
                <div>Skills added: {compare.data.skillsAdded.join(', ') || 'none'}</div>
                <div>Skills removed: {compare.data.skillsRemoved.join(', ') || 'none'}</div>
                <div>Headline {compare.data.headlineChanged ? 'changed' : 'unchanged'} · Summary {compare.data.summaryChanged ? 'changed' : 'unchanged'}</div>
              </div>
            </Card>
          )}
          {preview.isLoading ? <Loading rows={6} /> : preview.isError ? <ErrorBox error={preview.error} /> : preview.data && <ResumePreview doc={preview.data.document} />}
        </div>
        <div className="space-y-4">
          <Keywords demand={studio.data!.demand} versionId={cur.id} />
          <Card title="Export">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void save('pdf')}>PDF</Button>
              <Button size="sm" onClick={() => void save('docx')}>DOCX</Button>
              <Button size="sm" onClick={() => void save('txt')}>Plain text for portals</Button>
            </div>
            <p className="mt-2.5 text-xs text-muted">One column, no tables or images, so the parsers of job portals can read it.{cur.status !== 'approved' ? ' This version is still a draft: approve it before you attach it to an email.' : ''}</p>
          </Card>
          <Button size="sm" variant="ghost" loading={fromProfile.isPending} onClick={() => fromProfile.mutate(undefined)}>New version from my profile</Button>
        </div>
      </div>
      {edit && sel && <VersionEditor id={sel} onClose={() => setEdit(false)} />}
    </div>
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

function Studio() {
  const params = useSearchParams();
  const router = useRouter();
  // Texts about you have their own page now; links that were kept still lead there.
  const moved = params.get('text') || params.get('tab') === 'texts';
  useEffect(() => {
    if (!moved) return;
    const p = new URLSearchParams(params.toString());
    p.delete('tab');
    if (!p.has('text')) p.set('view', 'texts');
    router.replace(`/brand?${p}`);
  }, [moved, params, router]);
  const tab = params.get('doc') || params.get('tab') === 'docs' ? 'docs' : 'resumes';
  const go = (q: string) => router.replace(`/resume-studio${q}`, { scroll: false });
  const [picking, setPicking] = useState(false);
  const tailor = useAction((jobId: string) => api('/application-documents/tailored-resume', { body: { jobId } }), { success: 'Tailored version made. Review it, then approve it.', invalidate: [['resume-versions']], onSuccess: (r: any) => { setPicking(false); go(`?version=${r.resumeVersion._id}`); } });
  if (moved) return <Loading rows={6} />;
  return (
    <>
      <PageHeader title="Resume studio" subtitle="One master resume, plus tailored copies per job. Every application remembers which version it sent." actions={<><LinkButton href="/profile?tab=import">Upload PDF / DOCX</LinkButton><Button variant="primary" onClick={() => setPicking(true)}>Tailor for a job</Button></>} />
      <div className="mb-4"><Tabs value={tab} onChange={(t) => go(t === 'resumes' ? '' : `?tab=${t}`)} items={[{ value: 'resumes', label: 'Resume versions' }, { value: 'docs', label: 'Cover letters & answers' }]} /></div>
      {tab === 'resumes' ? <Versions focus={params.get('version')} onOpen={(id) => go(`?version=${id}`)} /> : <Documents focus={params.get('doc')} />}
      {picking && <JobPicker title="Tailor a resume for a job" hint="Tailoring reorders and rewords confirmed facts from your profile. Nothing new is added." pending={tailor.isPending} onClose={() => setPicking(false)} onPick={(id) => tailor.mutate(id)} />}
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
