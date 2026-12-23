'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Field, Input, Modal, Notice } from './ui';

export const GITHUB_KEYS = [['gh-status'], ['gh-repos'], ['items'], ['portfolio-items'], ['profile'], ['accounts']];

/** The username and the optional token. Reading the repositories starts right after saving. */
export function GithubSettings({ onClose }: { onClose: () => void }) {
  const status = useApi<any>(['gh-status'], '/github/status');
  const [username, setUsername] = useState('');
  const [token, setToken] = useState('');
  const [priv, setPriv] = useState(false);
  const known = status.data?.username;
  useEffect(() => { if (known) setUsername(known); }, [known]);
  const save = useAction(async () => {
    await api('/github/settings', { method: 'PUT', body: { username: username.trim(), token: token || undefined } });
    return api<any>('/github/sync', { body: { includePrivate: priv } });
  }, { success: (r) => `Read ${r.synced} of ${r.total} repositories`, invalidate: GITHUB_KEYS, onSuccess: (r) => { setToken(''); if (!r.note) onClose(); } });
  const saved = !!status.data?.tokenConfigured;
  return (
    <Modal open onClose={onClose} title="GitHub settings">
      <div className="space-y-3.5">
        <Field label="GitHub username"><Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="your-username" autoComplete="off" /></Field>
        <Field label="Access token" hint={saved ? 'saved. Leave empty to keep it' : 'optional'}><Input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></Field>
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
          <li>Without a token CareerOS reads your public repositories only.</li>
          <li>A token that may only read adds your yearly activity and, if you want, private repositories.</li>
          <li>To propose changes to your portfolio it needs Contents and Pull requests, on that one repository.</li>
          <li>It is stored encrypted on this computer and never shown again.</li>
        </ul>
        {(saved || token) && <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} /> Read private repositories too</label>}
        {(save.data as any)?.note && <Notice tone="amber">{(save.data as any).note}</Notice>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!username.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save and read repositories</Button></div>
      </div>
    </Modal>
  );
}
