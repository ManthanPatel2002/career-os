'use client';

import { useQueryClient } from '@tanstack/react-query';
import { LockKeyhole } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { idleFor, isLocked, noteInput, setLocked } from '@/lib/lock';
import { Button, Input } from './ui';

const LOOK_EVERY = 15_000;
const TELL_EVERY = 60_000;

/** Locks this browser now. If the server cannot be reached, the screen is covered all the same. */
export const lockNow = () => api('/auth/lock', { method: 'POST' }).catch(() => undefined).then(() => setLocked(true));

/** Watches for a person at the computer, tells the server about them, and locks when nobody was there for long enough. */
export function IdleWatch({ minutes }: { minutes: number | null }) {
  useEffect(() => {
    if (!minutes) return;
    const limit = minutes * 60_000;
    let told = 0;
    let asking = false;
    const look = async () => {
      if (isLocked() || asking || idleFor() < limit) return;
      asking = true;
      // Another window may know better, so the server decides. Without an answer the safe choice is to lock.
      const r = await api<{ locked: boolean }>('/auth/idle', { method: 'POST' }).catch(() => ({ locked: true }));
      asking = false;
      if (r.locked) setLocked(true);
    };
    let last = 0;
    const input = () => {
      if (isLocked() || Date.now() - last < 1000) return;
      last = Date.now();
      // The first touch after a long time away is not a sign that somebody was here.
      if (idleFor() >= limit) return void look();
      noteInput();
      if (Date.now() - told > TELL_EVERY) {
        told = Date.now();
        void api('/auth/active', { method: 'POST' }).catch(() => undefined);
      }
    };
    const shown = () => document.visibilityState === 'visible' && void look();
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, input, { passive: true, capture: true });
    document.addEventListener('visibilitychange', shown);
    const t = setInterval(look, LOOK_EVERY);
    return () => {
      for (const e of events) window.removeEventListener(e, input, { capture: true });
      document.removeEventListener('visibilitychange', shown);
      clearInterval(t);
    };
  }, [minutes]);
  return null;
}

/** Covers everything until the password is given. The page below stays as it was. */
export function LockScreen({ name }: { name: string }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    field.current?.focus();
    // Keys belong to the lock, not to the page below: Escape would close a dialog there.
    const h = (e: KeyboardEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      e.stopImmediatePropagation();
      field.current?.focus();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);
  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/auth/unlock', { body: { password } });
      await qc.invalidateQueries({ queryKey: ['me'] });
      setLocked(false);
    } catch (x) {
      setError((x as Error).message);
      setPassword('');
      setBusy(false);
      field.current?.focus();
    }
  };
  const leave = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setLocked(false);
    router.push('/login');
  };
  return (
    <div className="on-ink fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-ink p-4 text-ink-text" onKeyDown={(e) => e.stopPropagation()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label="CareerOS is locked" className="w-full max-w-sm rounded-card border border-line bg-panel p-6 text-text shadow-2xl">
        <LockKeyhole className="size-6 text-brand" aria-hidden />
        <h1 className="mt-3 text-xl font-bold">CareerOS is locked</h1>
        <p className="mt-1.5 text-sm text-soft">Signed in as {name}. What you had open is still there.</p>
        <form onSubmit={unlock} className="mt-4 space-y-3">
          <Input ref={field} type="password" autoComplete="current-password" aria-label="Password" placeholder="Your password" value={password} aria-invalid={!!error} aria-describedby="lock-error" onChange={(e) => setPassword(e.target.value)} />
          <p id="lock-error" role="alert" className="text-[13px] text-accent empty:hidden">{error}</p>
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={leave} className="text-[13px] font-semibold text-muted hover:text-text hover:underline">Sign out instead</button>
            <Button type="submit" variant="primary" disabled={!password} loading={busy}>Unlock</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
