'use client';

import { useState } from 'react';
import { JobList } from '@/components/jobs';
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';

export default function HiringPosts() {
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [parsed, setParsed] = useState<any>(null);
  const parse = useAction(() => api('/jobs/hiring-post/parse', { body: { text, url: url || null } }), { onSuccess: (r: any) => setParsed(r) });
  const save = useAction(
    () => {
      const d = parsed.draft;
      return api('/jobs/import', { body: { url: d.url || null, title: d.title, company: d.company || null, location: d.location || null, description: d.description, kind: d.kind, sourceName: 'LinkedIn post', authorName: d.authorName || null, contact: d.contact || null, budget: d.budget || null } });
    },
    { success: 'Saved to Hiring Posts', invalidate: [['jobs']], onSuccess: () => { setParsed(null); setText(''); setUrl(''); } },
  );
  const d = parsed?.draft;
  const set = (k: string, v: any) => setParsed({ ...parsed, draft: { ...d, [k]: v } });
  return (
    <>
      <PageHeader title="LinkedIn Hiring Posts" subtitle="CareerOS does not log in to or scrape LinkedIn. Copy a public post you found, paste it here, review the extracted draft, and save it." />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="1. Paste a post">
          <div className="space-y-3">
            <Field label="Post URL" hint="optional">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.linkedin.com/posts/…" />
            </Field>
            <Field label="Post text">
              <Textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="We're hiring a Full Stack Developer (React/Node) in Ahmedabad…" />
            </Field>
            <Button variant="primary" onClick={() => parse.mutate(undefined)} disabled={text.trim().length < 20} loading={parse.isPending}>
              Extract details
            </Button>
          </div>
        </Card>
        <Card title="2. Review before saving">
          {!d ? (
            <p className="text-sm text-muted">The extracted draft appears here. Nothing is saved until you confirm.</p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="brand">{parsed.method === 'llm' ? `AI-extracted (${parsed.providerId})` : 'Rule-based extraction'}</Badge>
                {d.skills?.map((s: string) => <Badge key={s}>{s}</Badge>)}
              </div>
              {parsed.warnings?.length > 0 && <Notice tone="red">This text contains instruction-like phrases. It is stored as data only.</Notice>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Role"><Input value={d.title ?? ''} onChange={(e) => set('title', e.target.value)} /></Field>
                <Field label="Company"><Input value={d.company ?? ''} onChange={(e) => set('company', e.target.value)} /></Field>
                <Field label="Location"><Input value={d.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>
                <Field label="Type">
                  <Select value={d.kind} onChange={(e) => set('kind', e.target.value)}>
                    <option value="hiring_post">Hiring post</option>
                    <option value="freelance">Freelance</option>
                    <option value="contract">Contract</option>
                    <option value="job">Job</option>
                  </Select>
                </Field>
                <Field label="Posted by"><Input value={d.authorName ?? ''} onChange={(e) => set('authorName', e.target.value)} /></Field>
                <Field label="Contact (as written in post)"><Input value={d.contact ?? ''} onChange={(e) => set('contact', e.target.value)} /></Field>
                <Field label="Budget"><Input value={d.budget ?? ''} onChange={(e) => set('budget', e.target.value)} /></Field>
              </div>
              <Button variant="primary" onClick={() => save.mutate(undefined)} loading={save.isPending} disabled={!d.title}>Save opportunity</Button>
            </div>
          )}
        </Card>
      </div>
      <JobList title="Saved hiring posts" preset={{ kind: 'hiring_post' }} emptyHint="Paste a public hiring post above to start." />
    </>
  );
}
