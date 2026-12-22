'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Download, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { BACKUP_KEEP, BACKUP_KIND_LABELS, ago, fileSize, fmtDateTime, plural, type BackupKind } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Row } from './settings-privacy';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, Select, Tick, table } from './ui';

interface BackupFile { name: string; kind: BackupKind; createdAt: string; size: number; records: number; files: number; opens: 'here' | 'password' | 'no'; hasPassword: boolean }
interface Overview {
  enabled: boolean; time: string; keep: number; nextAt: string | null; lastAt: string | null; lastError: { at: string; text: string } | null; hasPassword: boolean; folder: string; freeBytes: number | null;
  files: BackupFile[]; busy: { what: 'backup' | 'restore'; step: string } | null; last: { what: 'backup' | 'restore'; ok: boolean; at: string; detail: string } | null;
}
const STEPS: Record<string, string> = {
  writing: 'Writing the backup and reading it back…', reading: 'Checking the backup…', safety: 'Saving how things are now, so this can be undone…', checking: 'Checking the backup…', restoring: 'Putting your data back…', undoing: 'Something went wrong. Putting everything back as it was…',
};

/** Reads the state often while something runs, and tells the page when it has finished. */
function useBackup() {
  const [busy, setBusy] = useState(false);
  const q = useApi<Overview>(['backup'], '/backup', busy ? { refetchInterval: 1200 } : {});
  const qc = useQueryClient();
  const what = q.data?.busy?.what ?? null;
  const before = useRef<string | null>(null);
  useEffect(() => {
    setBusy(!!what);
    // A restore changes every record, so every page asks again.
    if (before.current === 'restore' && !what) void qc.invalidateQueries({ predicate: (x) => x.queryKey[0] !== 'backup' });
    before.current = what;
  }, [what, qc]);
  return q;
}

function PasswordModal({ has, onClose }: { has: boolean; onClose: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const save = useAction((password: string | null) => api('/backup/password', { method: 'PUT', body: { password } }), { success: (_r, p) => (p ? 'New backups open with this password' : 'New backups open on this computer only'), invalidate: [['backup']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Backup password">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(a); }}>
        <p className="text-sm text-soft">With a password, a backup also opens on another computer or after a new installation. Write it down somewhere safe: nobody can recover it. It counts for backups made from now on.</p>
        <Field label="Backup password" hint="At least 10 characters"><Input type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} /></Field>
        <Field label="Backup password again"><Input type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></Field>
        {b && a !== b && <p className="text-xs text-accent">The two passwords are not the same.</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {has && <Button type="button" variant="danger" className="mr-auto" onClick={() => confirm('Remove the password? New backups then open on this computer only. Older ones keep theirs.') && save.mutate(null)}>Remove password</Button>}
          <Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={a.length < 10 || a !== b} loading={save.isPending}>Save password</Button>
        </div>
      </form>
    </Modal>
  );
}

/** What is in the backup next to what is there now, and the two things that make sure it is meant. */
function RestoreStep({ file, onBack, onStarted }: { file: BackupFile; onBack: () => void; onStarted: () => void }) {
  const [phrase, setPhrase] = useState('');
  const [f, setF] = useState({ word: '', password: '' });
  const [about, setAbout] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const locked = file.opens === 'password';
  const check = useAction((p: string) => api(`/backup/${file.name}/check`, { body: p ? { backupPassword: p } : {} }).catch((e: Error) => { setError(e.message); throw e; }), { onSuccess: (r) => { setAbout(r); setError(null); } });
  const start = check.mutate;
  useEffect(() => {
    if (!locked) start('');
  }, [locked, start]);
  const go = useAction(() => api(`/backup/${file.name}/restore`, { body: { password: f.password, confirm: f.word, ...(phrase ? { backupPassword: phrase } : {}) } }), { invalidate: [['backup']], onSuccess: onStarted });
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="text-[13px] font-semibold text-brand-2 hover:underline">← All backups</button>
      <p className="text-sm">Backup from <b>{fmtDateTime(file.createdAt)}</b> ({BACKUP_KIND_LABELS[file.kind].toLowerCase()}, {fileSize(file.size)}).</p>
      {error && <Notice tone="red">{error}</Notice>}
      {!about && locked && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); start(phrase); }}>
          <div className="min-w-52 flex-1"><Field label="Backup password" hint="made on another computer"><Input type="password" autoComplete="off" value={phrase} onChange={(e) => setPhrase(e.target.value)} /></Field></div>
          <Button type="submit" disabled={!phrase} loading={check.isPending}>Open</Button>
        </form>
      )}
      {!about && !locked && !error && <Loading rows={3} />}
      {about && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); go.mutate(undefined); }}>
          <div className={table.wrap}>
            <table className={table.table}>
              <thead><tr><th className={table.th}>Records</th><th className={`${table.th} text-right!`}>In the backup</th><th className={`${table.th} text-right!`}>Now</th></tr></thead>
              <tbody>{about.rows.filter((r: any) => r.backup || r.now).map((r: any) => <tr key={r.label} className={table.row}><td className={table.td}>{r.label}</td><td className={`${table.td} text-right tabular-nums`}>{r.backup}</td><td className={`${table.td} text-right tabular-nums`}>{r.now}</td></tr>)}</tbody>
            </table>
          </div>
          <Notice tone="amber">
            Everything in CareerOS becomes as it was in this backup. What you added later is replaced, but a backup of today is made first, so you can go back. Planned emails are cancelled, never sent.
            {about.otherAccount && ' This backup is from another account or computer: sign in to your services again afterwards.'}
          </Notice>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type RESTORE"><Input autoComplete="off" value={f.word} onChange={(e) => setF({ ...f, word: e.target.value })} /></Field>
            <Field label="Your CareerOS password"><Input type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          </div>
          <div className="flex justify-end"><Button type="submit" variant="primary" disabled={f.word !== 'RESTORE' || !f.password} loading={go.isPending}>Restore this backup</Button></div>
        </form>
      )}
    </div>
  );
}

function RestoreModal({ b, onClose }: { b: Overview; onClose: () => void }) {
  const [name, setName] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const inv = [['backup']];
  const add = useAction((file: File) => api<{ name: string }>('/backup/upload', { file }), { invalidate: inv, wait: true, success: 'Backup file added' });
  const remove = useAction((n: string) => api(`/backup/${n}`, { method: 'DELETE' }), { invalidate: inv, wait: true, success: 'Backup deleted' });
  const file = b.files.find((f) => f.name === name);
  return (
    <Modal open wide onClose={onClose} title="Restore from backup">
      {file ? <RestoreStep key={file.name} file={file} onBack={() => setName(null)} onStarted={onClose} /> : (
        <div className="space-y-4">
          {!b.files.length ? <p className="text-sm text-muted">There is no backup yet.</p> : (
            <ul className="divide-y divide-line-soft">
              {b.files.map((f) => (
                <li key={f.name} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-sm">
                  <div className="min-w-0 flex-1 basis-56">
                    <span className="font-semibold">{fmtDateTime(f.createdAt)}</span> <Badge>{BACKUP_KIND_LABELS[f.kind]}</Badge>
                    <span className="mt-0.5 block text-xs text-muted">{plural(f.records, 'record')}, {plural(f.files, 'file')}, {fileSize(f.size)}{f.opens === 'password' ? ' · needs its password' : f.opens === 'no' ? ' · made on another computer without a password, cannot be opened here' : f.hasPassword ? ' · also opens with a password' : ''}</span>
                  </div>
                  <Button size="sm" disabled={f.opens === 'no'} onClick={() => setName(f.name)}>Restore…</Button>
                  {/* A plain link: a large file goes to the disk, not through the memory of the page. */}
                  <a href={`/api/v1/backup/${f.name}/file`} download={f.name} aria-label={`Download the backup from ${fmtDateTime(f.createdAt)}`} title="Download" className="rounded-btn p-2 text-muted hover:bg-panel-2 hover:text-text"><Download className="size-4" /></a>
                  <button type="button" aria-label={`Delete the backup from ${fmtDateTime(f.createdAt)}`} title="Delete" disabled={remove.isPending} className="rounded-btn p-2 text-muted hover:bg-panel-2 hover:text-accent" onClick={() => confirm(`Delete the backup from ${fmtDateTime(f.createdAt)}? This cannot be undone.`) && remove.mutate(f.name)}><Trash2 className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t border-line-soft pt-4">
            <input ref={pick} type="file" accept=".cosbackup" className="hidden" aria-label="Backup file" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) add.mutate(x); }} />
            <Button size="sm" loading={add.isPending} onClick={() => pick.current?.click()}><Upload className="size-4" /> Add a backup file…</Button>
            <span className="text-xs text-muted">A .cosbackup file you downloaded earlier or made on another computer.</span>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function BackupAndRestore() {
  const q = useBackup();
  const [open, setOpen] = useState<'restore' | 'password' | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const save = useAction((b: object) => api('/backup', { method: 'PUT', body: b }), { success: 'Saved', invalidate: [['backup']], wait: true, onSuccess: () => setTime(null) });
  const run = useAction(() => api('/backup/run', { method: 'POST' }), { invalidate: [['backup']], wait: true });
  const b = q.data;
  if (q.isError && !b) return <Card title="Backup & restore"><ErrorBox error={q.error} retry={() => q.refetch()} /></Card>;
  if (!b) return <Card title="Backup & restore"><Loading rows={4} /></Card>;
  const newest = b.files.find((f) => f.kind === 'daily');
  const hint = b.enabled
    ? [newest && b.lastAt ? `Last: ${fmtDateTime(b.lastAt)}, records and documents, ${fileSize(newest.size)}.` : 'No daily backup made yet.', b.nextAt && `Next: ${fmtDateTime(b.nextAt)}. If the computer is off then, it is made when CareerOS starts.`].filter(Boolean).join(' ')
    : 'Off. Switch it on to keep a copy of your records and documents every day.';
  return (
    <Card title="Backup & restore">
      {b.busy ? (
        <div role="status"><Notice><span className="font-semibold">{STEPS[b.busy.step] ?? 'Working…'}</span> {b.busy.what === 'restore' ? 'You can read meanwhile; changes wait until it is finished. Leave the computer on.' : 'You can go on working.'}</Notice></div>
      ) : b.last && Date.now() - +new Date(b.last.at) < 3600_000 ? <div role="status"><Notice tone={b.last.ok ? 'brand' : 'red'}>{b.last.detail} <span className="text-muted">{ago(b.last.at)}</span></Notice></div> : null}
      {b.lastError && <div className="mt-2"><Notice tone="red">The daily backup failed {ago(b.lastError.at)}: {b.lastError.text} CareerOS tries again every hour. Nothing old is deleted until it works.</Notice></div>}
      <div className={b.busy || b.last || b.lastError ? 'mt-3' : ''}>
        <Row htmlFor="backup-on" label="Daily encrypted backup" hint={hint}>
          <Tick id="backup-on" checked={b.enabled} busy={save.isPending} onChange={(enabled) => save.mutate({ enabled })} />
        </Row>
        {b.enabled && (
          <Row label="When, and how many to keep" hint="Backups you make yourself stay until you delete them.">
            <Input type="time" aria-label="Backup time" className="w-28" value={time ?? b.time} disabled={save.isPending} onChange={(e) => setTime(e.target.value)} onBlur={() => (time && time !== b.time ? save.mutate({ time }) : setTime(null))} />
            <Select aria-label="Daily backups to keep" className="w-32" value={b.keep} disabled={save.isPending} onChange={(e) => save.mutate({ keep: Number(e.target.value) })}>{BACKUP_KEEP.map((n) => <option key={n} value={n}>Keep {n}</option>)}</Select>
          </Row>
        )}
        <Row label="Backup folder" hint={b.freeBytes != null ? `${fileSize(b.freeBytes)} free. ${plural(b.files.length, 'backup')} stored.` : undefined}><code className="max-w-full break-all text-xs">{b.folder}</code></Row>
        <Row label="Backup password" hint={b.hasPassword ? 'Set. New backups also open on another computer.' : 'Not set. Backups open on this computer only.'}><Button size="sm" onClick={() => setOpen('password')}>{b.hasPassword ? 'Change…' : 'Set…'}</Button></Row>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button loading={run.isPending || b.busy?.what === 'backup'} disabled={!!b.busy} onClick={() => run.mutate(undefined)}>Back up now</Button>
        <Button disabled={!!b.busy} onClick={() => setOpen('restore')}>Restore from backup…</Button>
      </div>
      <p className="mt-3 text-xs text-muted">Passwords, keys and sign-ins to other services are not in a backup. Copy one to another disk now and then: a broken disk takes the backups on it along.</p>
      {open === 'password' && <PasswordModal has={b.hasPassword} onClose={() => setOpen(null)} />}
      {open === 'restore' && <RestoreModal b={b} onClose={() => setOpen(null)} />}
    </Card>
  );
}
