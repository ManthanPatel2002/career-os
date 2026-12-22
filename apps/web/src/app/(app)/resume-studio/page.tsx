'use client';

import { CheckCircle2, Download, GitCompare, Star } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ProfileTexts } from '@/components/profile-texts';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Select, Tabs, Textarea } from '@/components/ui';
import { api, download } from '@/lib/api';
import { fmtDate } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

function ResumePreview({ doc }: { doc: any }) {
  return (
    <div className="rounded-lg bg-white p-6 text-[13px] leading-relaxed text-neutral-900 shadow-inner">
      <div className="text-center">
        <div className="text-xl font-bold">{doc.name}</div>
        {doc.headline && <div className="text-neutral-600">{doc.headline}</div>}
        <div className="text-xs text-neutral-500">{doc.contact.join(' · ')}</div>
      </div>
      {doc.summary && <Section title="Summary"><p>{doc.summary}</p></Section>}
      {doc.skills.length > 0 && <Section title="Skills">{doc.skills.map((s: any) => <div key={s.category}><b>{s.category}:</b> {s.items.join(', ')}</div>)}</Section>}
      {doc.experience.length > 0 && (
        <Section title="Experience">
          {doc.experience.map((e: any, i: number) => (
            <div key={i} className="mb-2">
              <div className="flex justify-between"><b>{e.title}{e.organization ? `, ${e.organization}` : ''}</b><span className="text-neutral-500">{e.dates}</span></div>
              <ul className="list-disc pl-5">{e.bullets.map((b: string, k: number) => <li key={k}>{b}</li>)}</ul>
            </div>
          ))}
        </Section>
      )}
      {doc.projects.length > 0 && (
        <Section title="Projects">
          {doc.projects.map((p: any, i: number) => (
            <div key={i} className="mb-2">
              <div className="flex justify-between"><b>{p.title}</b><span className="text-neutral-500">{p.dates}</span></div>
              {p.subtitle && <div className="text-neutral-600">{p.subtitle}</div>}
              <ul className="list-disc pl-5">{p.bullets.map((b: string, k: number) => <li key={k}>{b}</li>)}</ul>
            </div>
          ))}
        </Section>
      )}
      {doc.education.length > 0 && <Section title="Education">{doc.education.map((e: any, i: number) => <div key={i} className="flex justify-between"><span><b>{e.title}</b>{e.organization ? `, ${e.organization}` : ''}{e.detail ? ` — ${e.detail}` : ''}</span><span className="text-neutral-500">{e.dates}</span></div>)}</Section>}
      {doc.certifications.length > 0 && <Section title="Certifications">{doc.certifications.map((c: any, i: number) => <div key={i}>{c.title}{c.organization ? ` — ${c.organization}` : ''}</div>)}</Section>}
    </div>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <div className="mb-1 border-b border-neutral-300 text-xs font-bold uppercase tracking-wider text-neutral-700">{title}</div>
      {children}
    </div>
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
  const [c, setC] = useState<any>(null);
  useEffect(() => {
    if (v.data) setC(structuredClone(v.data.version.content));
  }, [v.data]);
  const save = useAction(() => api(`/resumes/versions/${id}`, { method: 'PUT', body: c }), { success: 'Saved (approval reset to draft)', invalidate: [['resume-version', id], ['resume-versions']] });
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
          <Button variant="primary" onClick={() => save.mutate(undefined)} loading={save.isPending}>Save</Button>
        </div>
      </div>
    </Modal>
  );
}

function Versions({ focus }: { focus?: string | null }) {
  const list = useApi<any[]>(['resume-versions'], '/resumes?kind=version');
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const [edit, setEdit] = useState(false);
  const [cmp, setCmp] = useState<string>('');
  useEffect(() => {
    if (!sel && list.data?.length) setSel(list.data.find((v) => v.isDefault)?._id ?? list.data[0]._id);
  }, [list.data, sel]);
  const preview = useApi<any>(['resume-version', sel], sel ? `/resumes/versions/${sel}/preview` : null);
  const compare = useApi<any>(['resume-compare', sel, cmp], sel && cmp ? `/resumes/versions/${cmp}/compare/${sel}` : null);
  const inv = [['resume-versions'], ['resume-version', sel]];
  const fromProfile = useAction(() => api('/resumes/versions/from-profile', { method: 'POST' }), { success: 'Master resume created', invalidate: inv, onSuccess: (r: any) => setSel(r._id) });
  const approve = useAction(() => api(`/resumes/versions/${sel}/approve`, { method: 'POST' }), { success: 'Approved', invalidate: inv });
  const setDefault = useAction(() => api(`/resumes/versions/${sel}/default`, { method: 'POST' }), { success: 'Set as default', invalidate: inv });
  if (list.isLoading) return <Loading />;
  if (!list.data?.length)
    return <Empty title="No resume versions yet" body="Create a master resume from your verified profile, then tailor it per job from a job page." action={<Button variant="primary" onClick={() => fromProfile.mutate(undefined)} loading={fromProfile.isPending}>Create master resume</Button>} />;
  const v = preview.data?.version;
  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <Card title="Versions" actions={<Button size="sm" onClick={() => fromProfile.mutate(undefined)}>+ From profile</Button>}>
        <ul className="space-y-1">
          {list.data.map((r) => (
            <li key={r._id}>
              <button onClick={() => setSel(r._id)} className={`w-full rounded-lg px-2 py-1.5 text-left text-sm ${sel === r._id ? 'bg-brand/15 text-brand-2' : 'hover:bg-panel-2'}`}>
                <div className="flex items-center gap-1">{r.isDefault && <Star className="size-3 fill-current text-warn" />}{r.name}</div>
                <div className="text-[11px] text-muted">v{r.version} · {r.status} · {fmtDate(r.createdAt)}</div>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <div className="space-y-3 lg:col-span-3">
        {v && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={v.status === 'approved' ? 'green' : 'amber'}>{v.status}</Badge>
            {v.generatedBy && <Badge>{v.generatedBy}</Badge>}
            <div className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setEdit(true)}>Edit</Button>
              <Button size="sm" onClick={() => approve.mutate(undefined)} disabled={v.status === 'approved'}><CheckCircle2 className="size-3.5" /> Approve</Button>
              <Button size="sm" onClick={() => setDefault.mutate(undefined)} disabled={v.isDefault}><Star className="size-3.5" /> Default</Button>
              <Button size="sm" onClick={() => download(`/resumes/versions/${sel}/export?format=pdf`, 'resume.pdf')}><Download className="size-3.5" /> PDF</Button>
              <Button size="sm" onClick={() => download(`/resumes/versions/${sel}/export?format=docx`, 'resume.docx')}><Download className="size-3.5" /> DOCX</Button>
              <Select value={cmp} onChange={(e) => setCmp(e.target.value)} className="h-8 w-44 text-xs" aria-label="Compare with">
                <option value="">Compare with…</option>
                {list.data.filter((r) => r._id !== sel).map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}
              </Select>
            </div>
          </div>
        )}
        <GroundingIssues issues={v?.groundingIssues} />
        {compare.data && (
          <Card title={<span className="flex items-center gap-1"><GitCompare className="size-4" /> {compare.data.a.name} → {compare.data.b.name}</span>}>
            <div className="text-sm">
              <div>Skills added: {compare.data.skillsAdded.join(', ') || 'none'}</div>
              <div>Skills removed: {compare.data.skillsRemoved.join(', ') || 'none'}</div>
              <div>Headline {compare.data.headlineChanged ? 'changed' : 'unchanged'} · Summary {compare.data.summaryChanged ? 'changed' : 'unchanged'}</div>
            </div>
          </Card>
        )}
        {preview.isLoading ? <Loading rows={6} /> : preview.isError ? <ErrorBox error={preview.error} /> : preview.data && <ResumePreview doc={preview.data.document} />}
      </div>
      {edit && sel && <VersionEditor id={sel} onClose={() => setEdit(false)} />}
    </div>
  );
}

function Documents({ focus }: { focus?: string | null }) {
  const list = useApi<any[]>(['app-docs'], '/application-documents');
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const doc = useApi<any>(['app-doc', sel], sel ? `/application-documents/${sel}` : null);
  const [content, setContent] = useState<any>('');
  useEffect(() => {
    if (doc.data) setContent(doc.data.content);
  }, [doc.data]);
  const inv = [['app-docs'], ['app-doc', sel]];
  const save = useAction(() => api(`/application-documents/${sel}`, { method: 'PUT', body: { content } }), { success: 'Saved new version', invalidate: inv });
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
                <Button size="sm" onClick={() => save.mutate(undefined)} loading={save.isPending}>Save edit</Button>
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
  const text = params.get('text');
  const tab = params.get('doc') || params.get('tab') === 'docs' ? 'docs' : text || params.get('tab') === 'texts' ? 'texts' : 'resumes';
  const go = (q: string) => router.replace(`/resume-studio${q}`, { scroll: false });
  return (
    <>
      <PageHeader title="Resume Studio" subtitle="Resumes, application documents and texts about you, built only from verified facts. Review, approve, then export." />
      <div className="mb-4"><Tabs value={tab} onChange={(t) => go(t === 'resumes' ? '' : `?tab=${t}`)} items={[{ value: 'resumes', label: 'Resume versions' }, { value: 'docs', label: 'Cover letters & answers' }, { value: 'texts', label: 'LinkedIn & profile texts' }]} /></div>
      {tab === 'resumes' ? <Versions focus={params.get('version')} /> : tab === 'docs' ? <Documents focus={params.get('doc')} /> : <ProfileTexts focus={text} start={{ type: params.get('type'), subject: params.get('subject') }} onOpen={(id) => go(id ? `?text=${id}` : '?tab=texts')} />}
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
