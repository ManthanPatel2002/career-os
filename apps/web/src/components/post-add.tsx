'use client';

import { FileUp } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Field, Input, Modal, Segmented, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';

const EMPTY = { text: '', url: '', authorName: '', authorUrl: '', authorHeadline: '', postedAt: '' };
const ACCEPT = '.png,.jpg,.jpeg,.webp,.pdf,.docx,.txt,.eml,image/png,image/jpeg,image/webp,application/pdf,message/rfc822,text/plain';

/** Add a post by its text, its address or a file. It is read at once and shown for you to check. */
export function AddPost({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string | null) => void }) {
  const [way, setWay] = useState<'text' | 'file'>('text');
  const [f, setF] = useState(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const done = (r: any) => {
    setF(EMPTY);
    setFile(null);
    onClose();
    if (r.alert) {
      toast.success(r.alert.known ? 'This job alert was read before. Nothing was added.' : `${r.alert.label}: ${r.alert.total} jobs read, ${r.alert.created} new. They are in Job research.`);
      return onAdded(null);
    }
    toast.success(r.duplicate ? 'You added this post before. Here it is.' : r.hasText ? 'Read. Check what was found.' : 'The address is saved. Paste the text to go on.');
    onAdded(r.id);
  };
  const lists = [['posts'], ['jobs']];
  const add = useAction(() => api<any>('/posts', { body: { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim())), ...(f.text.trim() ? { text: f.text } : {}) } }), { invalidate: lists, onSuccess: done });
  const send = useAction(
    () => {
      const form = new FormData();
      for (const k of ['url', 'authorName', 'authorUrl', 'postedAt'] as const) if (f[k].trim()) form.append(k, f[k].trim());
      form.append('file', file!);
      return api<any>('/posts/file', { form });
    },
    { invalidate: lists, onSuccess: done },
  );
  const ready = way === 'file' ? !!file : f.text.trim().length >= 20 || (!f.text.trim() && /^https?:\/\/\S+$/i.test(f.url.trim()));
  const busy = add.isPending || send.isPending;
  return (
    <Modal open={open} onClose={onClose} title="Add a post" wide>
      <form onSubmit={(e) => { e.preventDefault(); (way === 'file' ? send : add).mutate(undefined); }} className="space-y-4">
        <Segmented label="How to add" value={way} onChange={setWay} items={[{ value: 'text', label: 'Text or address' }, { value: 'file', label: 'Picture or file' }]} />
        {way === 'text' ? (
          <Field label="Text of the post"><Textarea rows={8} value={f.text} onChange={set('text')} placeholder="Copy the whole post and paste it here" /></Field>
        ) : (
          <div>
            <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Picture or file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); setFile(e.dataTransfer.files[0] ?? null); }} className="flex flex-col items-center gap-2.5 rounded-card border border-dashed border-line-strong px-4 py-8 text-center">
              <Button type="button" onClick={() => input.current?.click()}><FileUp className="size-4" /> {file ? 'Choose another file' : 'Choose a file'}</Button>
              <p className="break-all text-sm" aria-live="polite">{file ? file.name : 'or drop it here'}</p>
              <p className="text-[13px] text-muted">Screenshot (PNG, JPEG, WebP), PDF, Word, text, or a saved email (.eml). A picture is read on this computer and goes to no service.</p>
            </div>
          </div>
        )}
        <Field label="Address of the post" hint="optional"><Input type="url" value={f.url} onChange={set('url')} placeholder="https://" /></Field>
        <details className="rounded-btn border border-line px-3.5 py-2.5">
          <summary className="cursor-pointer text-sm font-semibold">Who wrote it and when <span className="font-normal text-muted">(optional)</span></summary>
          <div className="mt-3 grid gap-3 pb-1.5 sm:grid-cols-2">
            <Field label="Name"><Input value={f.authorName} onChange={set('authorName')} /></Field>
            <Field label="Address of the profile"><Input type="url" value={f.authorUrl} onChange={set('authorUrl')} placeholder="https://" /></Field>
            {way === 'text' && <Field label="Line under the name"><Input value={f.authorHeadline} onChange={set('authorHeadline')} /></Field>}
            <Field label="Date of the post"><Input type="date" value={f.postedAt} onChange={set('postedAt')} /></Field>
          </div>
        </details>
        <p className="text-[13px] text-muted">CareerOS does not open LinkedIn, Naukri, Indeed and similar sites. With only an address from there, it keeps the address and asks you for the text. Faster ways: the <Link className="font-semibold text-brand-2 hover:underline" href="/accounts?open=browser_button">browser button</Link> and <Link className="font-semibold text-brand-2 hover:underline" href="/accounts?open=gmail">job alerts from Gmail</Link>.</p>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!ready} loading={busy}>{send.isPending ? 'Reading the file' : 'Read the post'}</Button></div>
      </form>
    </Modal>
  );
}
