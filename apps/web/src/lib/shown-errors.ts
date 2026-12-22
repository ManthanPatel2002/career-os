import { useEffect, useSyncExternalStore } from 'react';

/** Error texts that stand on the page right now, so the line at the top does not say them a second time. */
const shown = new Map<string, number>();
const listeners = new Set<() => void>();
let texts = '';
const tell = () => {
  texts = [...shown.keys()].join('\n');
  listeners.forEach((f) => f());
};

export function useShowsError(text: string) {
  useEffect(() => {
    shown.set(text, (shown.get(text) ?? 0) + 1);
    tell();
    return () => {
      const n = shown.get(text)! - 1;
      if (n) shown.set(text, n);
      else shown.delete(text);
      tell();
    };
  }, [text]);
}

export function useShownErrors(): string[] {
  const all = useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => texts, () => '');
  return all ? all.split('\n') : [];
}
