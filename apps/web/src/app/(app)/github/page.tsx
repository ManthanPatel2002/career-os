'use client';

import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, Field, Input, Loading, Notice, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { ago } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

function GitHub() {
  const status = useApi<any>(['gh-status'], '/github/status');
  const repos = useApi<any[]>(['gh-repos'], '/github/repos');
  const [username, setUsername] = useState('');
  const [token, setToken] = useState('');
  useEffect(() => {
    if (status.data?.username) setUsername(status.data.username);
  }, [status.data]);
  const inv = [['gh-status'], ['gh-repos'], ['items']];
  const saveSettings = useAction(() => api('/github/settings', { method: 'PUT', body: { username, token: token || undefined } }), { success: 'GitHub settings saved', invalidate: inv, onSuccess: () => setToken('') });
  const sync = useAction((includePrivate: boolean) => api('/github/sync', { body: { includePrivate } }), { success: (r: any) => `Synced ${r.synced} of ${r.total} repositories`, invalidate: [...inv, ['portfolio-items']] });
  const include = useAction(({ id, include }: { id: string; include: boolean }) => api(`/github/repos/${id}/include`, { body: { include } }), { success: 'Updated', invalidate: inv });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="GitHub account">
        <div className="space-y-3">
          <Field label="Username"><Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="your-username" /></Field>
          <Field label="Personal access token" hint={status.data?.tokenConfigured ? 'saved (encrypted) — leave blank to keep' : 'optional. Read-only is enough for private repos; portfolio pull requests need Contents and Pull requests write on your portfolio repo only'}>
            <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
          </Field>
          <div className="flex gap-2">
            <Button onClick={() => saveSettings.mutate(undefined)} disabled={!username} loading={saveSettings.isPending}>Save</Button>
            <Button variant="primary" onClick={() => sync.mutate(false)} disabled={!status.data?.username} loading={sync.isPending}><RefreshCw className="size-4" /> Sync public</Button>
            {status.data?.tokenConfigured && <Button onClick={() => sync.mutate(true)}>+ private</Button>}
          </div>
          {(sync.data as any)?.note && <Notice tone="amber">{(sync.data as any).note}</Notice>}
          <p className="text-xs text-muted">{status.data?.repos ?? 0} repositories synced · {status.data?.included ?? 0} included in your profile. Skills are detected from languages and dependency manifests, then added as AI-extracted until you verify them.</p>
        </div>
      </Card>
      <div className="lg:col-span-2">
        <Card title="Repositories">
          {repos.isLoading ? <Loading /> : !repos.data?.length ? (
            <Empty title="No repositories synced" body="Save your GitHub username and press Sync. Your existing projects from the public repos are already in Career Profile → Projects." />
          ) : (
            <div className="space-y-2">
              {repos.data.map((r) => (
                <div key={r._id} className="rounded-lg border border-line bg-panel-2 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <a href={r.htmlUrl} target="_blank" rel="noopener noreferrer" className="font-medium hover:text-brand-2">{r.fullName}</a>
                      <div className="text-xs text-muted">{r.description ?? 'No description'} · pushed {ago(r.pushedAt)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.private && <Badge tone="amber">private</Badge>}
                      {r.fork && <Badge>fork</Badge>}
                      <Button size="sm" variant={r.included ? 'secondary' : 'primary'} onClick={() => include.mutate({ id: r._id, include: !r.included })}>{r.included ? 'Remove from profile' : 'Add to profile'}</Button>
                    </div>
                  </div>
                  {r.detectedSkills?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{r.detectedSkills.map((s: string) => <Badge key={s}>{s}</Badge>)}</div>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function GitHubPage() {
  return (
    <>
      <PageHeader title="GitHub" subtitle="Sync your repositories as evidence for your skills. Turn them into portfolio entries on the Portfolio page." />
      <div className="mb-4"><Notice>Repositories become projects marked “AI-extracted”. Verify them in Career Profile before they count as verified evidence for matching. The token is stored encrypted and is never shown again.</Notice></div>
      <GitHub />
    </>
  );
}
