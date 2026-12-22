const running = new Map<string, Promise<unknown>>();

/**
 * Runs work with the same key one after the other. For "look whether it exists, then add it": a double click or a second tab
 * sends the same request twice within milliseconds, and both would find nothing. CareerOS runs one API process, so this is enough.
 */
export function oneAtATime<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = running.get(key) ?? Promise.resolve();
  const mine = before.catch(() => undefined).then(work);
  const kept = mine.catch(() => undefined);
  running.set(key, kept);
  void kept.then(() => { if (running.get(key) === kept) running.delete(key); });
  return mine;
}
