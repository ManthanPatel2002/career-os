export const KEY: string;
export const FAULTS: Record<string, () => unknown>;
export interface FakeOpenRouter {
  KEY: string;
  FAULTS: Record<'wrongKey' | 'credits' | 'busy' | 'gateway' | 'minute' | 'minuteSilent' | 'day' | 'inside' | 'insideChoice' | 'empty' | 'cut' | 'gone' | 'leak', () => unknown>;
  models: any[]; deciders: any[]; zdr: string[];
  limit: number; used: number; cost: number; delayMs: number;
  asked: Array<{ path: string; model: string; body: any; text: string }>;
  reply: unknown;
  decide: (key: string, question: any, body: any) => unknown;
  faults: Array<() => unknown>;
  down: Map<string, () => unknown>;
  fetch: typeof fetch;
  checks: () => any[];
  reset: () => void;
  listen: (port?: number) => Promise<FakeOpenRouter>;
  url: string;
  stop: () => void;
}
export function fakeOpenRouter(o?: { limit?: number; key?: string }): FakeOpenRouter;
