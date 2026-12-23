'use client';

import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, download, qs } from '@/lib/api';
import { CLOSED_JOB_DAYS, LOCK_MINUTES, LOG_DAYS, POST_DAYS, fmtDateTime, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { lockNow } from './lock';
import { ProviderModal } from './settings-ai';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, Select, Tick } from './ui';

/** One setting: what it is on the left, its switch or button on the right. */
export function Row({ label, hint, children, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line-soft py-3 text-sm first:border-t-0">
      <div className="min-w-0 flex-1 basis-52">{htmlFor ? <label htmlFor={htmlFor} className="block font-medium">{label}</label> : <span className="block font-medium">{label}</span>}{hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}</div>
      <div className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  );
}

const isLocal = (p: any) => p.kind === 'ollama';

/** Which AI writes for you, and what it may be told. */
export function AiPrivacy({ s, onServices }: { s: any; onServices: () => void }) {
  const safety = useApi<any>(['safety'], '/settings/safety');
  const [adding, setAdding] = useState(false);
  const inv = [['settings'], ['safety'], ['accounts'], ['agents'], ['sharing']];
  const rules = useAction((b: object) => api('/settings/safety', { method: 'PUT', body: b }), { success: 'Saved', invalidate: inv, wait: true });
  const pick = useAction(async (id: string) => {
    if (id !== 'off') await api('/settings/ai', { method: 'PUT', body: { defaultProviderId: id } });
    if (id === 'off' || safety.data?.aiOff) await api('/settings/safety', { method: 'PUT', body: { aiOff: id === 'off' } });
  }, { success: 'Saved', invalidate: inv, wait: true });
  const consent = useAction((v: { id: string; on: boolean }) => api(`/settings/ai/providers/${v.id}`, { method: 'PUT', body: { allowPersonalData: v.on } }), { success: 'Saved', invalidate: inv, wait: true });
  const on = (s.ai.providers as any[]).filter((p) => p.enabled);
  const off = !!safety.data?.aiOff;
  const cur = off ? null : (on.find((p) => p.id === s.ai.defaultProviderId) ?? on[0] ?? null);
  const blocked = cur && !isLocal(cur) && safety.data?.localOnly;
  const allow = (v: boolean) => {
    if (v && !isLocal(cur) && !confirm(`${cur.label} is an online service. Your resume text, profile and records then leave this computer when you use AI, under the terms of that service. Allow this?`)) return false;
    consent.mutate({ id: cur.id, on: v });
  };
  if (safety.isError) return <Card title="AI & privacy"><ErrorBox error={safety.error} retry={() => safety.refetch()} /></Card>;
  if (!safety.data) return <Card title="AI & privacy"><Loading rows={4} /></Card>;
  return (
    <Card title="AI & privacy">
      <Row htmlFor="ai-provider" label="AI service" hint={off ? 'Off. CareerOS works with rules and templates.' : cur ? `Used for reading, sorting and drafting. ${isLocal(cur) ? 'It runs on this computer.' : 'It is an online service.'}` : 'None set up yet. CareerOS works with rules and templates.'}>
        {on.length > 0 && (
          <Select id="ai-provider" className="w-52" value={off ? 'off' : cur!.id} disabled={pick.isPending} onChange={(e) => pick.mutate(e.target.value)}>
            {on.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            <option value="off">Off</option>
          </Select>
        )}
        {!s.ai.providers.length ? <Button size="sm" onClick={() => setAdding(true)}>Set up…</Button> : <Button size="sm" variant="ghost" onClick={onServices}>Manage</Button>}
      </Row>
      {blocked && <div className="pb-3"><Notice tone="amber">{cur.label} is not used now: “Keep all data on this computer” is on under <Link href="/accounts" className="underline">Accounts</Link>.</Notice></div>}
      <Row htmlFor="ai-personal" label="Send my resume and records to the AI service" hint={!cur ? 'No AI service is in use, so nothing is sent.' : cur.allowPersonalData ? 'On: resume text, profile facts and short excerpts of documents can be sent when you use AI. Files are never sent.' : 'Off: only text without personal data is sent, such as a job post. The rest uses templates.'}>
        <Tick id="ai-personal" checked={!!cur?.allowPersonalData} disabled={!cur} busy={consent.isPending} onChange={allow} />
      </Row>
      <Row htmlFor="ai-hide" label="Hide my pay and phone number from the AI" hint={safety.data.hidePrivate ? 'They are replaced before a text is sent, and put back in the answer.' : 'Off: they are sent when a text contains them.'}>
        <Tick id="ai-hide" checked={!!safety.data.hidePrivate} busy={rules.isPending} onChange={(v) => rules.mutate({ hidePrivate: v })} />
      </Row>
      <Row label="What the assistant can look up" hint="Choose the records its answers may use."><Link href="/assistant?tab=knowledge" className="text-[13px] font-semibold text-brand-2 hover:underline">Choose</Link></Row>
      <Row label="Work journal and reviews" hint="Private. Never used in messages, resumes or applications."><Badge>Private</Badge></Row>
      {adding && <ProviderModal onClose={() => setAdding(false)} />}
    </Card>
  );
}

function PasswordModal({ onClose }: { onClose: () => void }) {
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const change = useAction(() => api('/auth/change-password', { body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } }), { success: 'Password changed. Other browsers were signed out.', invalidate: [['sessions']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Change password">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); change.mutate(undefined); }}>
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
        <Field label="New password" hint="At least 10 characters, with letters and a number"><Input type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
        <Field label="New password again"><Input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
        {pw.confirm && pw.confirm !== pw.newPassword && <p className="text-xs text-accent">The two new passwords are not the same.</p>}
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!pw.currentPassword || pw.newPassword.length < 10 || pw.newPassword !== pw.confirm} loading={change.isPending}>Change password</Button></div>
      </form>
    </Modal>
  );
}

function SessionsModal({ sessions, onClose }: { sessions: any[]; onClose: () => void }) {
  const revoke = useAction((id: string) => api(`/auth/sessions/${id}`, { method: 'DELETE' }), { success: 'Signed out there', invalidate: [['sessions']] });
  return (
    <Modal open onClose={onClose} title="Signed-in browsers">
      <ul className="divide-y divide-line text-sm">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-2 py-2.5">
            <div className="min-w-0 flex-1"><div className="truncate" title={s.userAgent}>{s.userAgent ?? 'Unknown browser'}</div><div className="text-xs text-muted">{s.ip} · last seen {fmtDateTime(s.lastSeenAt)}</div></div>
            {s.current ? <Badge tone="green">This one</Badge> : <Button size="sm" variant="ghost" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}><LogOut className="size-3.5" /> Sign out</Button>}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export function Security() {
  const me = useApi<{ lockAfterMinutes: number | null }>(['me'], '/auth/me');
  const sessions = useApi<any[]>(['sessions'], '/auth/sessions');
  const [open, setOpen] = useState<'password' | 'sessions' | null>(null);
  const save = useAction((minutes: number | null) => api('/auth/lock', { method: 'PUT', body: { minutes } }), { success: (_r, m) => (m ? `CareerOS locks after ${m} minutes without you` : 'CareerOS no longer locks by itself'), invalidate: [['me']], wait: true });
  const minutes = me.data?.lockAfterMinutes ?? null;
  return (
    <Card title="Security">
      <Row label="Account tokens and keys are encrypted on disk"><Badge tone="green">On</Badge></Row>
      <Row htmlFor="lock-on" label="Lock CareerOS when nobody is there" hint={minutes ? `After ${minutes} minutes without a click or a key. Your password opens it again.` : 'Off: it stays open until you sign out.'}>
        <Button size="sm" variant="ghost" onClick={lockNow}>Lock now</Button>
        {minutes && <Select aria-label="Lock after" className="w-32" value={minutes} disabled={save.isPending} onChange={(e) => save.mutate(Number(e.target.value))}>{LOCK_MINUTES.map((m) => <option key={m} value={m}>{m} minutes</option>)}</Select>}
        <Tick id="lock-on" checked={!!minutes} disabled={!me.data} busy={save.isPending} onChange={(v) => save.mutate(v ? 30 : null)} />
      </Row>
      <Row label="Secrets hidden in logs and the change history"><Badge tone="green">Always</Badge></Row>
      <Row label="Password"><Button size="sm" onClick={() => setOpen('password')}>Change password…</Button></Row>
      <Row label="Signed-in browsers" hint={sessions.data ? plural(sessions.data.length, 'browser') : undefined}><Button size="sm" disabled={!sessions.data} onClick={() => setOpen('sessions')}>Show</Button></Row>
      {open === 'password' && <PasswordModal onClose={() => setOpen(null)} />}
      {open === 'sessions' && <SessionsModal sessions={sessions.data ?? []} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function Save({ path, name, children }: { path: string; name: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await download(path, name);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return <Button size="sm" loading={busy} onClick={run}>{children}</Button>;
}

export function ExportAndRetention() {
  const q = useApi<any>(['retention'], '/retention');
  const save = useAction((b: object) => api('/retention', { method: 'PUT', body: b }), { success: 'Saved', invalidate: [['retention'], ['audit']], wait: true });
  const [asking, setAsking] = useState(false);
  /** Says what a shorter time deletes before it is chosen. */
  const choose = async (key: 'closedJobDays' | 'logDays' | 'postDays', value: string) => {
    const n = value ? Number(value) : null;
    const cur = q.data[key] as number | null;
    if (n && (!cur || n < cur)) {
      setAsking(true);
      try {
        const p = await api<{ jobs: number; logs: number; posts: number }>(`/retention/preview${qs({ [key]: n })}`);
        const text = key === 'closedJobDays'
          ? `${p.jobs ? `${plural(p.jobs, 'closed job')} from longer ago will be deleted` : 'No closed job is that old now. Older ones will be deleted'}, checked once a day. Jobs you saved, applied to, added yourself or linked to a contact always stay.`
          : key === 'postDays'
          ? `${p.posts ? `The text of ${plural(p.posts, 'dismissed post')} from longer ago will be deleted` : 'No dismissed post is that old now. The text of older ones will be deleted'}, checked once a day. The address stays, so the same post does not come back. Posts that led to an opening keep their text.`
          : `${p.logs ? `${plural(p.logs, 'log entry', 'log entries')} from longer ago will be deleted` : 'No entry is that old now. Older ones will be deleted'}, checked once a day. Your change history stays.`;
        if (!confirm(`${text}\n\nGo on?`)) return;
      } catch (e) {
        return void toast.error((e as Error).message);
      } finally {
        setAsking(false);
      }
    }
    save.mutate({ [key]: n });
  };
  const busy = !q.data || asking || save.isPending;
  return (
    <Card title="Export & retention">
      <Row label="Export everything" hint="Profile, evidence, applications and your files, as documents and tables. Passwords and keys are not in it."><Save path="/data/export" name="careeros-export.json">One JSON file</Save><Save path="/data/export.zip" name="careeros-export.zip">Export ZIP</Save></Row>
      <Row label="Export profile only"><Save path="/evidence/timeline/export?format=json" name="career-profile.json">Export JSON</Save></Row>
      <Row htmlFor="keep-jobs" label="Delete closed jobs after" hint={q.data?.closedJobDays && q.data.lastAt ? `Last checked ${fmtDateTime(q.data.lastAt)}: ${plural(q.data.lastJobs, 'job')} deleted.` : q.data ? `${plural(q.data.closedJobs, 'closed job')} stored now.` : undefined}>
        <Select id="keep-jobs" className="w-32" value={q.data?.closedJobDays ?? ''} disabled={busy} onChange={(e) => void choose('closedJobDays', e.target.value)}><option value="">Never</option>{CLOSED_JOB_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</Select>
      </Row>
      <Row htmlFor="keep-posts" label="Delete the text of dismissed posts after" hint="Posts you left out or that were not openings. Their address stays, so they do not come back.">
        <Select id="keep-posts" className="w-32" value={q.data?.postDays ?? ''} disabled={busy} onChange={(e) => void choose('postDays', e.target.value)}><option value="">Never</option>{POST_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</Select>
      </Row>
      <Row htmlFor="keep-logs" label="Keep the log of agents and tools for" hint="Standard: agent runs 180 days, tool calls without an end.">
        <Select id="keep-logs" className="w-32" value={q.data?.logDays ?? ''} disabled={busy} onChange={(e) => void choose('logDays', e.target.value)}><option value="">Standard</option>{LOG_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</Select>
      </Row>
      {q.isError && <ErrorBox error={q.error} retry={() => q.refetch()} />}
    </Card>
  );
}

export function DeleteEverything() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ word: '', password: '', keep: true });
  const router = useRouter();
  const qc = useQueryClient();
  const wipe = useAction(() => api<{ backup: string | null }>('/data/delete', { body: { confirm: f.word, password: f.password, keepBackups: f.keep } }), {
    success: (r) => (r.backup ? 'Everything was deleted. A backup from just before is under Backup & restore.' : 'Everything was deleted.'),
    onSuccess: () => { setOpen(false); qc.clear(); router.push('/onboarding'); },
  });
  return (
    <Card className="border-accent/40!" title={<span className="text-accent">Delete all data</span>}>
      <p className="text-sm text-soft">Removes your profile, documents and history from this computer and disconnects every account. Your login stays. Make an export first.</p>
      <Button variant="danger" className="mt-3" onClick={() => { setF({ word: '', password: '', keep: true }); setOpen(true); }}>Delete everything…</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete everything">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); wipe.mutate(undefined); }}>
          <Notice tone="red">Jobs, applications, contacts, documents, messages, journal and settings are deleted. Connected accounts are disconnected.</Notice>
          <label className="flex items-start gap-2.5 text-sm"><input type="checkbox" className="mt-0.5" checked={f.keep} onChange={(e) => setF({ ...f, keep: e.target.checked })} /><span>Make a backup first and keep my backups<span className="block text-xs text-muted">{f.keep ? 'You can undo this with Restore. Delete the backups later if you want no copy.' : 'All backups are deleted too. Nothing can bring the data back.'}</span></span></label>
          <Field label="Type DELETE"><Input value={f.word} autoComplete="off" onChange={(e) => setF({ ...f, word: e.target.value })} /></Field>
          <Field label="Your password"><Input type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" variant="danger" disabled={f.word !== 'DELETE' || !f.password} loading={wipe.isPending}>Delete everything</Button></div>
        </form>
      </Modal>
    </Card>
  );
}
