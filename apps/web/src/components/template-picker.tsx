'use client';

import Link from 'next/link';
import { useApi } from '@/lib/hooks';
import { ErrorBox, Loading, Modal } from './ui';

export interface Template { key: string; name: string; channel: string; whenToUse: string; subject: string | null; body: string; builtIn: boolean; copiedFrom: string | null; used: { sent: number; replied: number; rate: number | null } }

/** Pick a template for one channel. */
export function TemplatePicker({ channel, onClose, onPick }: { channel: 'email' | 'linkedin'; onClose: () => void; onPick: (key: string) => void }) {
  const q = useApi<{ templates: Template[] }>(['templates'], '/templates');
  const fits = (q.data?.templates ?? []).filter((t) => (channel === 'email' ? t.channel === 'email' : t.channel.startsWith('linkedin')));
  return (
    <Modal open onClose={onClose} title="Start from a template">
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
        <ul className="space-y-2">
          {fits.map((t) => (
            <li key={t.key}><button type="button" onClick={() => onPick(t.key)} className="w-full rounded-xl border border-line px-4 py-3 text-left hover:border-brand/50">
              <span className="block text-sm font-semibold">{t.name}</span>
              <span className="mt-0.5 block text-xs text-muted">{t.whenToUse || 'Your own template'}</span>
            </button></li>
          ))}
          {!fits.length && <li className="text-sm text-muted">No template for this channel yet.</li>}
        </ul>
      )}
      <Link href="/templates" className="mt-4 inline-block text-sm font-semibold text-brand-2 hover:underline">All templates</Link>
    </Modal>
  );
}
