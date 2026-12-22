'use client';

import { useSyncExternalStore } from 'react';

/**
 * Whether this browser is locked. While it is, reading waits until the password was given, so an open page keeps what it
 * shows and what was typed into it. All tabs share one session, so they lock and unlock together.
 */
let locked = false;
let waiting: Array<() => void> = [];
const listeners = new Set<() => void>();
type Word = 'locked' | 'unlocked' | 'active';
const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('careeros-lock');
/** The last sign of a person in any tab. */
let lastInput = Date.now();

const change = (to: boolean) => {
  if (locked === to) return;
  locked = to;
  if (!to) {
    lastInput = Date.now();
    const go = waiting;
    waiting = [];
    go.forEach((f) => f());
  }
  listeners.forEach((f) => f());
};
if (others) others.onmessage = (e: MessageEvent<Word>) => {
  if (e.data === 'active') lastInput = Date.now();
  else change(e.data === 'locked');
};

export const isLocked = () => locked;
export function setLocked(to: boolean) {
  if (locked === to) return;
  change(to);
  others?.postMessage(to ? 'locked' : 'unlocked');
}
/** Resolves at once, or when the lock is opened. */
export const whenOpen = () => (locked ? new Promise<void>((r) => waiting.push(r)) : Promise.resolve());
export const idleFor = () => Date.now() - lastInput;
export function noteInput() {
  lastInput = Date.now();
  others?.postMessage('active');
}
export const useLocked = () => useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), isLocked, () => false);
