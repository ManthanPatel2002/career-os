'use client';

import { Check, Copy, Download, History, Minus, RefreshCw, Sparkles, TriangleAlert, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { ProfileTexts } from '@/components/profile-texts';
import { Badge, Button, Card, ErrorBox, Loading, Modal, Notice, PageHeader, Segmented, Tabs, Textarea, cn } from '@/components/ui';
import { api, download } from '@/lib/api';
import { BRAND_TABS, PRESENCE_TYPES, fmtDate, fmtDateTime, type PresenceType } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LINK = 'text-brand-2 hover:underline';
const KEYS = [['presence'], ['library']];
type Tab = (typeof BRAND_TABS)[number] | 'other';
const LABEL: Record<Tab, string> = { linkedin_headline: 'LinkedIn headline', linkedin_about: 'LinkedIn About', biography: 'Professional bio', freelance_profile: 'Freelance profile', portfolio_profile: 'Portfolio intro', github_profile: 'GitHub profile README', other: 'All texts' };
const FROM: Record<string, string> = { pasted: 'Pasted', github: 'Read from GitHub', published: 'Published by you' };
const n = (x: number) => x.toLocaleString('en-US');

interface Doc { _id: string; text: string; version: number; status: 'draft' | 'approved'; generatedBy: string; notice?: string | null; sources: any[]; missing: string[]; versions?: any[]; liveVersion?: number | null; issues: Array<{ level: 'error' | 'warning'; message: string }> }
interface Studio { type: PresenceType; doc: Doc | null; current: { text: string; at: string | null; from: string } | null; checks: Array<{ key: string; state: 'ok' | 'warn' | 'fail' | 'none'; text: string }>; open: { url: string; label: string; how: string } | null; github: string | null }

const MARK = { ok: ['bg-brand-soft text-brand-2', Check, 'Fine'], warn: ['bg-warn-soft text-warn', TriangleAlert, 'Look at this'], fail: ['bg-accent-soft text-accent', X, 'Must fix'], none: ['bg-panel-2 text-muted', Minus, 'Not checked'] } as const;

/** What is public today. The person pastes it; only GitHub can be read. */
function Current({ s }: { s: Studio }) {
  const [text, setText] = useState<string | null>(null);
  const save = useAction((t: string) => api(`/presence/studio/${s.type}/current`, { method: 'PUT', body: { text: t } }), { success: 'Saved for comparison', invalidate: KEYS, onSuccess: () => setText(null) });
  const read = useAction(() => api(`/presence/studio/github_profile/read`, { method: 'POST' }), { success: 'Read from your GitHub profile', invalidate: KEYS });
  const c = s.current;
  return (
    <Card title="Current" className="min-w-0" actions={c && text === null && <Badge title={c.at ? fmtDateTime(c.at) : undefined}>{FROM[c.from] ?? 'Pasted'}{c.at && ` ${fmtDate(c.at)}`}</Badge>}>
      {text !== null ? (
        <div className="space-y-2.5">
          <Textarea autoFocus aria-label="Your current text" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the text that is public today" />
          <div className="flex flex-wrap gap-2"><Button variant="primary" loading={save.isPending} disabled={text === (c?.text ?? '')} onClick={() => save.mutate(text)}>Save</Button><Button variant="ghost" onClick={() => setText(null)}>Cancel</Button></div>
        </div>
      ) : c ? (
        <>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text">{c.text}</p>
          <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" onClick={() => setText(c.text)}>Change</Button>{s.type === 'github_profile' && s.github && <Button size="sm" loading={read.isPending} onClick={() => read.mutate(undefined)}><RefreshCw className="size-3.5" /> Read again</Button>}</div>
        </>
      ) : (
        <>
          <p className="text-sm text-soft">Paste the text that is public today. It is then compared with your records and with the suggestion. CareerOS does not read your LinkedIn page.</p>
          <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" onClick={() => setText('')}>Paste current text</Button>{s.type === 'github_profile' && (s.github ? <Button size="sm" loading={read.isPending} onClick={() => read.mutate(undefined)}>Read from GitHub</Button> : <Link href="/portfolio?settings=github" className={cn(LINK, 'self-center text-[13px]')}>Set your GitHub name to read it</Link>)}</div>
        </>
      )}
    </Card>
  );
}

function Sources({ sources, onClose }: { sources: any[]; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="Written from these records" wide>
      <ul className="divide-y divide-line-soft">{sources.map((x) => <li key={`${x.kind}-${x.id}-${x.n}`} className="py-2.5 text-sm"><div className="font-semibold">{x.label}</div><p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] text-soft">{x.text}</p></li>)}</ul>
    </Modal>
  );
}

function Versions({ d, onRestore, pending, onClose }: { d: Doc; onRestore: (version: number) => void; pending: boolean; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="Earlier versions" wide>
      {d.versions?.length ? <ul className="space-y-3">{[...d.versions].reverse().map((v) => <li key={v.version} className="rounded-btn border border-line p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted">Version {v.version}, until {fmtDateTime(v.at)}{d.liveVersion === v.version && ' · the one you published'}</span><Button size="sm" aria-label={`Restore version ${v.version}`} loading={pending} onClick={() => onRestore(v.version)}>Restore</Button></div><p className="mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap break-words text-[13px]">{v.text}</p></li>)}</ul> : <p className="text-sm text-soft">There is no earlier version yet. Each saved change keeps the one before.</p>}
    </Modal>
  );
}

function StudioTab({ type, draft, setDraft }: { type: PresenceType; draft: string | null; setDraft: (t: string | null) => void }) {
  const q = useApi<Studio>(['presence', 'studio', type], `/presence/studio/${type}`);
  const [voice, setVoice] = useState<'first' | 'third'>(type.startsWith('biography') ? 'third' : 'first');
  const [dialog, setDialog] = useState<'sources' | 'history' | null>(null);
  const d = q.data?.doc?.text?.trim() ? q.data.doc : null;
  const act = useAction((v: { path?: string; method?: string; body?: object; done?: string }) => api<any>(`/presence/${d!._id}${v.path ?? ''}`, { method: v.method ?? 'POST', body: v.body }), { invalidate: KEYS, success: (_r, v) => v.done ?? 'Saved' });
  const write = useAction((useAi: boolean) => (d ? api<any>(`/presence/${d._id}/redraft`, { body: { useAi, voice } }) : api<any>('/presence', { body: { type, voice, useAi } })), { success: d ? 'Written again. The version before is kept.' : 'Written from your records', invalidate: KEYS, onSuccess: () => setDraft(null) });
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const s = q.data!;
  const t = PRESENCE_TYPES[type];
  const text = draft ?? d?.text ?? '';
  const dirty = draft !== null && draft !== d?.text;
  const errors = d?.issues.filter((i) => i.level === 'error') ?? [];
  const approved = d?.status === 'approved';
  const live = !!d && d.liveVersion === d.version;
  const copy = () => navigator.clipboard.writeText(text).then(() => toast.success('Copied'), () => toast.error('Your browser did not allow copying. Select the text and copy it.'));
  // The click is the approval: the text goes to the clipboard and the page opens; nothing is posted by CareerOS.
  const use = async () => {
    await copy();
    if (s.open) window.open(s.open.url, '_blank', 'noopener,noreferrer');
    if (!approved) act.mutate({ path: '/approve', done: 'Approved' });
  };
  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <Current key={type} s={s} />
        <Card title="Suggested" className="min-w-0 border-brand" actions={(d || draft !== null) && <Badge tone={text.length > t.max ? 'red' : 'green'}>{n(text.length)} / {n(t.max)} characters</Badge>}>
          {!d ? (
            <div className="space-y-4">
              <p className="text-sm text-soft">{t.hint} It is written from your confirmed records only.</p>
              <Voice value={voice} onChange={setVoice} />
              <div className="flex flex-wrap gap-2.5"><Button variant="primary" loading={write.isPending && !write.variables} onClick={() => write.mutate(false)}>Write from my records</Button><Button loading={write.isPending && !!write.variables} onClick={() => write.mutate(true)}><Sparkles className="size-4" /> Word it with AI</Button></div>
            </div>
          ) : (
            <>
              {d.notice && <div className="mb-3"><Notice tone="amber">{d.notice}</Notice></div>}
              {draft !== null ? <Textarea autoFocus aria-label="Suggested text" rows={14} value={draft} onChange={(e) => setDraft(e.target.value)} /> : <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{d.text}</p>}
              {d.sources.length > 0 && <div className="mt-3.5 flex flex-wrap gap-1.5" aria-label="Written from">{d.sources.slice(0, 8).map((x) => <button key={`${x.kind}-${x.id}-${x.n}`} type="button" onClick={() => setDialog('sources')} className="max-w-full truncate rounded-full bg-info-soft px-2.5 py-1 text-xs font-semibold text-info hover:underline">{x.label}</button>)}{d.sources.length > 8 && <button type="button" onClick={() => setDialog('sources')} className={cn(LINK, 'px-1 text-xs font-semibold')}>and {d.sources.length - 8} more</button>}</div>}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {draft === null ? <Button size="sm" onClick={() => setDraft(d.text)}>Edit</Button> : <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>{dirty ? 'Undo my changes' : 'Stop editing'}</Button>}
                <Button size="sm" loading={write.isPending && !write.variables} onClick={() => write.mutate(false)}><RefreshCw className="size-3.5" /> Write again</Button>
                <Button size="sm" loading={write.isPending && !!write.variables} onClick={() => write.mutate(true)}><Sparkles className="size-3.5" /> With AI</Button>
                <Voice value={voice} onChange={setVoice} />
              </div>
            </>
          )}
        </Card>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card title="Checks" className="min-w-0">
          {dirty && <p className="-mt-1 mb-2 text-[13px] text-soft">For the last saved text. Save your changes to check them.</p>}
          {s.checks.length ? <ul className="divide-y divide-line-soft border-t border-line-soft">{s.checks.map((c, i) => { const [cls, Icon, word] = MARK[c.state]; return <li key={i} className="flex items-start gap-3 py-3 text-sm"><span className={cn('grid size-6 shrink-0 place-items-center rounded-full', cls)}><Icon className="size-3.5" aria-label={word} /></span><span className="min-w-0 break-words pt-0.5">{c.text}</span></li>; })}</ul> : <p className="text-sm text-soft">Write a suggestion or paste your current text, and the checks appear here.</p>}
          {!!d?.missing.length && <details className="mt-2 border-t border-line-soft pt-3 text-sm"><summary className="cursor-pointer font-semibold text-brand-2">What would make it better ({d.missing.length})</summary><ul className="mt-2 list-disc space-y-1 pl-5 text-[13px]">{d.missing.map((m) => <li key={m}>{m}</li>)}</ul></details>}
        </Card>
        <Card title="Use it">
          <div className="space-y-2.5 [&>button]:w-full">
            <Button disabled={!text.trim()} onClick={copy}><Copy className="size-4" /> Copy text</Button>
            <Button disabled={!dirty || !text.trim()} loading={act.isPending && act.variables?.method === 'PATCH'} onClick={() => act.mutate({ method: 'PATCH', body: { text }, done: 'Saved. The version before is kept.' }, { onSuccess: () => setDraft(null) })}>Save version</Button>
            <Button variant="primary" disabled={!d || dirty || !!errors.length} loading={act.isPending && act.variables?.path === '/approve'} onClick={use} className="h-auto min-h-10 whitespace-normal py-2">{approved ? (s.open ? `Copy and open ${s.open.label}` : 'Copy the approved text') : s.open ? `Approve, copy and open ${s.open.label}` : 'Approve and copy'}</Button>
            {approved && !live && <Button loading={act.isPending && act.variables?.path === '/published'} onClick={() => act.mutate({ path: '/published', done: 'Noted. It is your current version now.' })}><Check className="size-4" /> I have published it</Button>}
          </div>
          {live && <p className="mt-3 text-[13px] font-semibold text-ok">You published this version{s.current?.at && ` on ${fmtDate(s.current.at)}`}.</p>}
          {dirty ? <p className="mt-3 text-[13px] text-soft">Save your changes first.</p> : errors.length > 0 ? <p className="mt-3 text-[13px] text-accent">Fix the red points in the checks first.</p> : null}
          <p className="mt-3 text-xs leading-relaxed text-muted">{s.open ? <>{s.open.how} CareerOS cannot change {s.open.label === 'your site' ? 'your site' : s.open.label} for you, and nothing is posted without you.</> : 'Paste it where you need it. CareerOS posts nothing for you.'}</p>
          {d && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line-soft pt-3 text-[13px]">
              <button type="button" className={cn(LINK, 'inline-flex items-center gap-1')} onClick={() => setDialog('history')}><History className="size-3.5" /> History ({d.versions?.length ?? 0})</button>
              {!dirty && ([['docx', 'Word'], ['pdf', 'PDF'], ['md', 'Markdown']] as const).map(([f, l]) => <button key={f} type="button" className={cn(LINK, 'inline-flex items-center gap-1')} onClick={() => download(`/presence/${d._id}/export?format=${f}`, `text.${f}`)}><Download className="size-3.5" /> {l}</button>)}
            </div>
          )}
        </Card>
      </div>
      {dialog === 'sources' && d && <Sources sources={d.sources} onClose={() => setDialog(null)} />}
      {dialog === 'history' && d && <Versions d={d} pending={act.isPending} onClose={() => setDialog(null)} onRestore={(version) => act.mutate({ path: '/restore', body: { version }, done: 'Restored' }, { onSuccess: () => { setDraft(null); setDialog(null); } })} />}
    </div>
  );
}

function Voice({ value, onChange }: { value: 'first' | 'third'; onChange: (v: 'first' | 'third') => void }) {
  return <label className="inline-flex items-center gap-2 text-[13px] text-soft">Written as<select className="h-8.5 rounded-btn border border-line-strong bg-panel px-2 text-[13px]" value={value} onChange={(e) => onChange(e.target.value as 'first' | 'third')}><option value="first">I …</option><option value="third">Your name …</option></select></label>;
}

function Brand() {
  const params = useSearchParams();
  const router = useRouter();
  const asked = params.get('tab');
  const id = params.get('text');
  const tab: Tab = id || params.get('view') === 'texts' ? 'other' : ((BRAND_TABS as readonly string[]).includes(asked ?? '') ? (asked as Tab) : 'linkedin_about');
  const go = (q: string) => router.replace(`/brand${q}`, { scroll: false });
  const [short, setShort] = useState(false);
  // Unsaved changes stay while you look at another tab.
  const [drafts, setDrafts] = useState<Partial<Record<PresenceType, string | null>>>({});
  const type: PresenceType | null = tab === 'other' ? null : tab === 'biography' && short ? 'biography_short' : tab;
  return (
    <>
      <PageHeader title="Personal brand studio" subtitle="LinkedIn, bios and profiles written from your evidence. Compare with what is live, then approve, copy and publish it yourself." />
      <div className="space-y-5">
        <Tabs label="Text" value={tab} onChange={(t) => go(t === 'other' ? '?view=texts' : `?tab=${t}`)} items={[...BRAND_TABS, 'other' as const].map((value) => ({ value: value as Tab, label: LABEL[value] }))} />
        {tab === 'biography' && <Segmented label="Length" value={short ? 'short' : 'long'} onChange={(v) => setShort(v === 'short')} items={[{ value: 'long', label: 'Long' }, { value: 'short', label: 'Short' }]} />}
        {type ? <StudioTab key={type} type={type} draft={drafts[type] ?? null} setDraft={(t) => setDrafts((x) => ({ ...x, [type]: t }))} /> : <ProfileTexts focus={id} start={{ type: params.get('type'), subject: params.get('subject') }} onOpen={(x) => go(x ? `?text=${x}` : '?view=texts')} />}
      </div>
    </>
  );
}

export default function BrandPage() {
  return <Suspense><Brand /></Suspense>;
}
