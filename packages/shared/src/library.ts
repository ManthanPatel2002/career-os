/** The Documents page: files the person uploaded and files CareerOS made, in one list. */
import type { LibraryGroup } from './constants';

/** Where a file lives. Each kind keeps its own page and its own rules. */
export const LIBRARY_KINDS = ['resume', 'cv', 'letter', 'upload', 'text', 'review', 'proposal'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

export interface LibraryRow {
  kind: LibraryKind;
  id: string;
  name: string;
  group: LibraryGroup;
  origin: 'uploaded' | 'generated' | 'written';
  /** The version now, and how many are kept with it. */
  version: number;
  versions: number;
  tags: string[];
  size: number | null;
  updatedAt: Date | string;
  status: string | null;
  usedIn: Array<{ label: string; href: string | null }>;
  /** `private`: only on this computer. `assistant`: the assistant may look things up in it. `public`: you said that you published it. */
  access: { key: 'private' | 'assistant' | 'public'; label: string };
  /** The words around a search hit. */
  found?: string | null;
}

/** Words around the first hit, for a search result. Null when the text does not contain it. */
export function snippet(text: string, q: string, around = 60): string | null {
  const flat = text.replace(/\s+/g, ' ');
  const at = flat.toLowerCase().indexOf(q.toLowerCase().replace(/\s+/g, ' ').trim());
  if (at < 0) return null;
  const from = Math.max(0, at - around);
  const to = Math.min(flat.length, at + q.length + around);
  return `${from ? '…' : ''}${flat.slice(from, to).trim()}${to < flat.length ? '…' : ''}`;
}

/** Every text in a stored record, without ids and settings, for searching. */
export function textsOf(v: unknown, skip: RegExp = /^(?:_?id|.*Ids?|kind|status|userId)$/): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map((x) => textsOf(x, skip)).filter(Boolean).join('\n');
  if (v && typeof v === 'object' && !(v instanceof Date)) return Object.entries(v).filter(([k]) => !skip.test(k)).map(([, x]) => textsOf(x, skip)).filter(Boolean).join('\n');
  return '';
}
