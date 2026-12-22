'use client';

import { Code2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { GITHUB_KEYS, GithubSettings } from '@/components/github-settings';
import { EntryEditor, PortfolioEntries, PublishTarget, STATUS_LABEL, STATUS_TONE, usePublish } from '@/components/portfolio-entries';
import { PortfolioHealthCard } from '@/components/portfolio-health';
import { Badge, Button, cn, Empty, ErrorBox, Initials, LinkButton, Loading, Modal, Notice, PageHeader, Tick } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, daysAgo, fmtDate, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const card = 'min-w-0 rounded-card border border-line bg-panel p-4.5';
const small = 'text-[13px] text-soft';
const FIRST = 9;

function Tops({ o, onSettings }: { o: any; onSettings: () => void }) {
  const { github: g, site: s, activity: a } = o;
  const changes = s.drafts + s.ready;
  const host = s.url?.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return (
    <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
      <section aria-label="GitHub" className={cn(card, 'flex items-center gap-3.5')}>
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-btn bg-ink text-white"><Code2 className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="break-words font-semibold">{g.username ?? 'GitHub'}</div>
          <div className={small}>{g.username ? `${plural(g.repos, 'repo')} · ${g.syncedAt ? `read ${ago(g.syncedAt)}` : 'not read yet'}` : 'Your repositories show what you can do.'}</div>
          <button type="button" className="mt-0.5 text-[13px] font-semibold text-brand-2 hover:underline" onClick={onSettings}>{g.username ? 'GitHub settings' : 'Connect GitHub'}</button>
        </div>
        {g.username && <Badge tone="green">Connected</Badge>}
      </section>
      <section aria-label="Portfolio site" className={cn(card, 'flex items-center gap-3.5')}>
        <Initials name={host ?? 'P'} />
        <div className="min-w-0 flex-1">
          <div className="break-words font-semibold">{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer" className="hover:text-brand-2">{host}</a> : 'Portfolio site'}</div>
          <div className={small}>{s.publishedAt ? `Last change merged ${daysAgo(s.publishedAt)}` : s.repo ? `Goes to ${s.repo}. Nothing published from here yet.` : 'Choose your portfolio repository below.'}</div>
          {!s.url && <LinkButton size="sm" className="mt-2" href="/profile?tab=edit">Add your site’s address</LinkButton>}
        </div>
        {(changes > 0 || s.waiting > 0) && <Badge tone="amber">{changes ? plural(changes, 'change') : 'Waiting on GitHub'}</Badge>}
      </section>
      <section aria-label="Last 12 months" className={card}>
        <div className={small}>Last 12 months</div>
        {a ? <div className="font-head text-[26px] font-bold leading-tight tabular-nums">{plural(a.total, 'contribution')}</div> : <p className="my-1 text-sm">{g.username ? (g.tokenConfigured ? 'Press Sync GitHub to read your activity.' : 'GitHub shows yearly activity only to a signed-in reader. Add a read-only token in GitHub settings to see it here.') : 'Shown once GitHub is connected.'}</p>}
        {o.languages.length > 0 && <div className="mt-0.5 text-[13px] text-muted" title="Share of code in the repositories you changed in the last 12 months">Most active: {o.languages.map((l: any) => l.name).join(', ')}</div>}
      </section>
    </div>
  );
}

/** A project read from GitHub or a CV is named to employers only after you said its text is true. */
function ConfirmProject({ p, onClose }: { p: any; onClose: () => void }) {
  const yes = useAction(() => api('/profile/items/verify', { body: { ids: [p.projectId], state: 'user' } }), { success: 'Can be used in applications now', invalidate: GITHUB_KEYS, onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Is this true? ${p.name}`}>
      <div className="space-y-3 text-sm">
        <p className="text-muted">CareerOS wrote this from the repository or your CV. It goes into resumes and messages only when you confirm it.</p>
        <div className="space-y-2 rounded-xl bg-panel-2 p-4">
          <p className="break-words">{p.text?.description || 'No description yet.'}</p>
          {p.text?.bullets?.length > 0 && <ul className="list-disc space-y-0.5 pl-5">{p.text.bullets.map((b: string, i: number) => <li key={i}>{b}</li>)}</ul>}
          {p.text?.skills?.length > 0 && <p className="text-[13px] text-muted">{p.text.skills.join(' · ')}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2"><LinkButton href="/profile?tab=project">Change the text</LinkButton><Button variant="primary" loading={yes.isPending} onClick={() => yes.mutate(undefined)}>Yes, this is true</Button></div>
      </div>
    </Modal>
  );
}

function Project({ p, onEntry, onConfirm }: { p: any; onEntry: (id: string) => void; onConfirm: (p: any) => void }) {
  const inv = { invalidate: GITHUB_KEYS, wait: true };
  const show = useAction((on: boolean) => (on ? api<any>('/portfolio/items', { body: p.repoId ? { repoId: p.repoId } : { profileItemId: p.projectId } }) : api<any>(`/portfolio/items/${p.entry.id}`, { method: 'DELETE' })), { ...inv, onSuccess: (r, on) => { if (on) onEntry(r._id); else toast.success(r.note ?? 'Taken off'); } });
  const use = useAction((on: boolean) => api<any>('/portfolio/use', { method: 'PUT', body: { repoId: p.repoId ?? undefined, projectId: p.projectId ?? undefined, use: on } }), { ...inv, onSuccess: (r, on) => { if (r.use === 'confirm') onConfirm({ ...p, projectId: r.projectId, text: p.text ?? { description: p.description, bullets: [], skills: p.stack } }); else toast.success(on ? 'Can be used in applications' : 'Not used in applications any more'); } });
  const label = 'flex items-center gap-2.5 text-sm';
  return (
    <article className={cn(card, 'flex flex-col gap-2.5')} aria-label={p.name}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="min-w-0 break-words text-base font-bold">{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer" className="hover:text-brand-2">{p.name}</a> : p.name}</h3>
        <span className="text-xs text-muted">{[p.stars != null && `★ ${p.stars}`, p.pushedAt && `updated ${daysAgo(p.pushedAt)}`, p.private && 'private', p.fork && 'fork', p.archived && 'archived', !p.repoId && 'from your profile'].filter(Boolean).join(' · ')}</span>
      </div>
      <p className="break-words text-sm">{p.description ?? 'No description yet.'}</p>
      {p.stack.length > 0 && <p className="text-xs text-soft">{p.stack.join(' · ')}</p>}
      {p.tip && <p className="rounded-lg bg-warn-soft px-2.5 py-2 text-xs leading-relaxed text-warn">{p.tip}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line-soft pt-3">
        <label className={label}><Tick checked={!!p.entry} busy={show.isPending} onChange={(on) => show.mutate(on)} /> On portfolio</label>
        <label className={label}><Tick checked={p.use !== 'off'} busy={use.isPending} onChange={(on) => use.mutate(on)} /> Use in applications</label>
      </div>
      {(p.entry || p.use === 'confirm') && (
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          {p.entry && <button type="button" className="inline-flex items-center gap-1.5 font-semibold text-brand-2 hover:underline" onClick={() => onEntry(p.entry.id)}><Badge tone={STATUS_TONE[p.entry.status]}>Portfolio: {STATUS_LABEL[p.entry.status] ?? p.entry.status}</Badge> {p.entry.status === 'draft' ? 'Check the text' : 'Open'}</button>}
          {p.use === 'confirm' && <button type="button" className="font-semibold text-warn hover:underline" onClick={() => onConfirm(p)}>Confirm the text first</button>}
        </div>
      )}
    </article>
  );
}

function PortfolioPage() {
  const router = useRouter();
  const asked = useSearchParams().get('settings') === 'github';
  const q = useApi<any>(['portfolio-items', 'overview'], '/portfolio/overview');
  const items = useApi<any>(['portfolio-items'], '/portfolio/items');
  const [settings, setSettings] = useState(false);
  const [entry, setEntry] = useState<string | null>(null);
  const [ask, setAsk] = useState<any>(null);
  const [all, setAll] = useState(false);
  const publish = usePublish();
  const sync = useAction(() => api<any>('/github/sync', { body: { includePrivate: (q.data?.projects ?? []).some((p: any) => p.private) } }), { success: (r) => `Read ${r.synced} of ${r.total} repositories`, invalidate: GITHUB_KEYS });
  const o = q.data;
  const rank = (p: any) => (p.entry ? 0 : 1) + (p.use !== 'off' ? 0 : 2) + (p.fork || p.archived ? 4 : 0);
  const projects: any[] = [...(o?.projects ?? [])].sort((a, b) => rank(a) - rank(b));
  const shown = all ? projects : projects.slice(0, FIRST);
  const open = entry && (items.data?.items ?? []).find((x: any) => x._id === entry);
  const start = () => (o.site.ready ? publish.start(o.site.readyIds) : toast.message(o.site.drafts ? 'Check the text of your drafts first: open each one and press “I reviewed this entry”.' : 'Nothing new to publish. Tick “On portfolio” on a project first.'));
  const closeSettings = () => { setSettings(false); if (asked) router.replace('/portfolio'); };
  return (
    <>
      <PageHeader title="Portfolio & GitHub" subtitle="Choose which projects show on your portfolio site and which may be named in applications." actions={o && <><Button disabled={!o.github.username} loading={sync.isPending} onClick={() => sync.mutate(undefined)}>Sync GitHub</Button><Button variant="primary" loading={publish.pending} onClick={start}>Publish portfolio{o.site.ready > 0 && ` (${o.site.ready})`}</Button></>} />
      {q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !o ? <Loading rows={5} /> : (
        <div className="space-y-5">
          <Tops o={o} onSettings={() => setSettings(true)} />
          {(sync.data as any)?.note && <Notice tone="amber">{(sync.data as any).note}</Notice>}
          <section>
            <h2 className="mb-3 text-[17px] font-bold">Projects</h2>
            {!projects.length ? <Empty title="No projects yet" body="Connect GitHub to read your repositories, or add a project by hand in your career profile." action={<div className="flex flex-wrap justify-center gap-2"><Button variant="primary" onClick={() => setSettings(true)}>Connect GitHub</Button><LinkButton href="/profile?tab=project">Add a project</LinkButton></div>} /> : (
              <>
                <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">{shown.map((p) => <Project key={p.id} p={p} onEntry={setEntry} onConfirm={setAsk} />)}</div>
                {projects.length > FIRST && <Button className="mt-3" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${projects.length}`}</Button>}
              </>
            )}
            <p className="mt-3 text-xs text-muted">Publishing opens a pull request in your portfolio repository after you approve the exact change. Your host builds the site when you merge it. {o.site.publishedAt && `Last merge: ${fmtDate(o.site.publishedAt)}.`}</p>
          </section>
          <div className="grid items-start gap-4 xl:grid-cols-3">
            <div className="min-w-0 xl:col-span-2"><PortfolioEntries /></div>
            <PublishTarget />
          </div>
          <PortfolioHealthCard />
          <p className="px-1 text-[13px] text-soft">Certificates, references and other files are in <Link href="/documents" className="text-brand-2 hover:underline">Documents</Link>.</p>
        </div>
      )}
      {(settings || asked) && <GithubSettings onClose={closeSettings} />}
      {open && <EntryEditor key={open._id} item={open} onClose={() => setEntry(null)} />}
      {ask && <ConfirmProject p={ask} onClose={() => setAsk(null)} />}
      {publish.dialog}
    </>
  );
}

export default function Portfolio() {
  return <Suspense fallback={<Loading />}><PortfolioPage /></Suspense>;
}
