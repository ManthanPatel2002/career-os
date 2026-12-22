'use client';

import { useState } from 'react';
import { Badge, Button, Field, Input, Modal, Notice, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';

/** Paste a public post, check what was read from it, then save it. Nothing is stored before that. */
export function PastePost({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved?: (id: string) => void }) {
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [parsed, setParsed] = useState<any>(null);
  const close = () => { setParsed(null); onClose(); };
  const parse = useAction(() => api('/jobs/hiring-post/parse', { body: { text, url: url || null } }), { onSuccess: (r: any) => setParsed(r) });
  const d = parsed?.draft;
  const set = (k: string, v: string) => setParsed({ ...parsed, draft: { ...d, [k]: v } });
  const save = useAction(
    () => api<any>('/jobs/import', { body: { url: d.url || null, title: d.title, company: d.company || null, location: d.location || null, description: d.description, kind: d.kind, sourceName: /linkedin\.com/i.test(d.url ?? '') || !d.url ? 'LinkedIn post' : new URL(d.url).hostname, authorName: d.authorName || null, contact: d.contact || null, budget: d.budget || null } }),
    { success: (r) => (r.duplicate ? 'This post is already in your list' : 'Saved and scored'), invalidate: [['jobs']], onSuccess: (r) => { setParsed(null); setText(''); setUrl(''); onSaved?.(r.id); onClose(); } },
  );
  return (
    <Modal open={open} onClose={close} title={d ? 'Check what was read from the post' : 'Paste a hiring post'} wide>
      {!d ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">CareerOS does not sign in to LinkedIn or read it by itself. Copy a public post you found and paste it here.</p>
          <Field label="Post URL" hint="optional"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.linkedin.com/posts/…" /></Field>
          <Field label="Post text"><Textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder="Looking for a freelance developer to build…" /></Field>
          <div className="flex justify-end gap-2"><Button onClick={close}>Cancel</Button><Button variant="primary" onClick={() => parse.mutate(undefined)} disabled={text.trim().length < 20} loading={parse.isPending}>Extract details</Button></div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5"><Badge tone="brand">{parsed.method === 'llm' ? `Read by AI (${parsed.providerId})` : 'Read by rules'}</Badge>{d.skills?.map((s: string) => <Badge key={s}>{s}</Badge>)}</div>
          {parsed.warnings?.length > 0 && <Notice tone="red">This text contains phrases that read like instructions. It is stored as data only.</Notice>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Role"><Input value={d.title ?? ''} onChange={(e) => set('title', e.target.value)} /></Field>
            <Field label="Type"><Select value={d.kind} onChange={(e) => set('kind', e.target.value)}><option value="freelance">Freelance</option><option value="hiring_post">Hiring post</option><option value="contract">Contract</option><option value="job">Job</option></Select></Field>
            <Field label="Posted by"><Input value={d.authorName ?? ''} onChange={(e) => set('authorName', e.target.value)} /></Field>
            <Field label="Company"><Input value={d.company ?? ''} onChange={(e) => set('company', e.target.value)} /></Field>
            <Field label="Location"><Input value={d.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>
            <Field label="Budget"><Input value={d.budget ?? ''} onChange={(e) => set('budget', e.target.value)} /></Field>
            <Field label="Contact" hint="as written in the post"><Input value={d.contact ?? ''} onChange={(e) => set('contact', e.target.value)} /></Field>
          </div>
          <div className="flex justify-end gap-2"><Button onClick={() => setParsed(null)}>Back</Button><Button variant="primary" onClick={() => save.mutate(undefined)} loading={save.isPending} disabled={!d.title}>Save opportunity</Button></div>
        </div>
      )}
    </Modal>
  );
}
