'use client';

import { Link2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Field, Input, Modal, Notice, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';

const EMPTY = { url: '', title: '', company: '', location: '', description: '', kind: 'job', sourceName: '', deadline: '' };

export function ImportJobModal({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Partial<typeof EMPTY> }) {
  const router = useRouter();
  const [f, setF] = useState({ ...EMPTY, ...initial });
  const [note, setNote] = useState('');
  const preview = useAction((url: string) => api('/jobs/import-url/preview', { body: { url } }), {
    onSuccess: (r: any) => {
      setNote(r.fetched ? 'Read the structured job data from the page. Check it before saving.' : r.reason);
      if (r.fetched) setF((x) => ({ ...x, ...Object.fromEntries(Object.entries(r.draft).filter(([, v]) => v)) }));
    },
  });
  const save = useAction(() => api('/jobs/import', { body: { ...f, url: f.url || null, deadline: f.deadline ? new Date(f.deadline).toISOString() : null, sourceName: f.sourceName || null } }), {
    success: (r: any) => (r.duplicate ? 'Already in your list (duplicate)' : 'Imported and scored'),
    invalidate: [['jobs'], ['dashboard']],
    onSuccess: (r: any) => {
      setF(EMPTY);
      setNote('');
      onClose();
      // The list may hide it under the lowest match shown, so open the job itself.
      router.push(`/job/${r.id}`);
    },
  });
  return (
    <Modal open={open} onClose={onClose} title="Import a job manually" wide>
      <div className="space-y-3">
        <Field label="Job URL" hint="optional; LinkedIn/Naukri/Indeed pages are never fetched" group>
          <div className="flex gap-2">
            <Input aria-label="Job URL" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…" />
            <Button onClick={() => preview.mutate(f.url)} disabled={!/^https?:\/\//.test(f.url)} loading={preview.isPending}>
              <Link2 className="size-4" /> Read page
            </Button>
          </div>
        </Field>
        {note && <Notice tone="amber">{note}</Notice>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title">
            <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          <Field label="Company">
            <Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} />
          </Field>
          <Field label="Location">
            <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="City, region / Remote (India)" />
          </Field>
          <Field label="Type">
            <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              <option value="job">Job</option>
              <option value="contract">Contract</option>
              <option value="freelance">Freelance</option>
              <option value="hiring_post">Hiring post</option>
            </Select>
          </Field>
          <Field label="Where did you find it?">
            <Input value={f.sourceName} onChange={(e) => setF({ ...f, sourceName: e.target.value })} placeholder="LinkedIn, Naukri, referral…" />
          </Field>
          <Field label="Deadline">
            <Input type="date" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />
          </Field>
        </div>
        <Field label="Full description" hint="paste everything, including requirements">
          <Textarea rows={10} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => save.mutate(undefined)} loading={save.isPending} disabled={f.title.length < 2 || f.description.length < 20}>
            Save &amp; score
          </Button>
        </div>
      </div>
    </Modal>
  );
}

