/** Spelling and grammar on this computer. English only, because the free checker knows no other language. */
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { SKILL_TAXONOMY, checkItem, findingKey, shorten, type CheckFinding, type CheckItem, type CheckPlace, type ResumeDocument } from '@careeros/shared';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { SpellAsk, SpellHit } from './spelling.worker';

const IDLE = 3 * 60_000;
const LONGEST = 25_000;
const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const TECH = new Set(Object.entries(SKILL_TAXONOMY).flatMap(([k, v]) => [k, ...v.aliases]).flatMap(words));

/** Letters to change. One that is missing or swapped is nearer than one that is another letter. */
function far(a: string, b: string): number {
  const d = [...Array(a.length + 1)].map((_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 0.8, d[i - 1]![j - 1]! + (a[i - 1]!.toLowerCase() === b[j - 1]!.toLowerCase() ? 0 : 1.2));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 0.8);
    }
  return d[a.length]![b.length]!;
}
export interface SpellLine { text: string; place?: CheckPlace }
/** The sentences of a resume, each with its place in the form. */
export function linesOf(d: ResumeDocument): SpellLine[] {
  const entries = [...d.experience.map((e) => ({ e, step: 4, section: 'experience' })), ...d.projects.map((e) => ({ e, step: 6, section: 'projects' }))];
  return [
    ...(d.summary ? [{ text: d.summary, place: { step: 3, section: 'summary' } }] : []),
    ...entries.flatMap(({ e, step, section }) => [...(e.intro ? [{ text: e.intro, place: { step, section, entry: e.id } }] : []), ...e.bullets.map((text, line) => ({ text, place: { step, section, entry: e.id, line } }))]),
  ];
}

/** Names of people, companies, places and tools are not in a word list, so they are not reported. */
export function spellFindings(hits: SpellHit[], lines: SpellLine[], own: string): CheckFinding[] {
  const known = new Set([...TECH, ...words(own)]);
  const out: CheckFinding[] = [];
  for (const h of hits) {
    const [before, after] = h.around;
    if (!['Spelling', 'Typo', 'Agreement', 'Repetition', 'Grammar'].includes(h.kind)) continue;
    if (h.kind === 'Spelling' || h.kind === 'Typo') {
      const w = h.problem;
      const starts = !before.trim() || /[.!?:]\s*$/.test(before);
      if (w.length < 3 || /\d|\p{L}\p{Lu}/u.test(w) || (/^\p{Lu}/u.test(w) && !starts) || /[^\p{ASCII}]/u.test(w) || words(w).every((x) => known.has(x))) continue;
      if (/[./@#+_-]$/.test(before) || /^[/@#+_]|^\.\w/.test(after)) continue;
      // Only cut in two or joined: that is a matter of taste or a name of the trade.
      if (h.replace[0] && h.replace[0].replace(/\s/g, '') === w.replace(/\s/g, '')) continue;
    }
    const line = lines[h.text]!;
    const to = [...new Set(h.replace)].filter((x) => x !== h.problem).sort((a, b) => far(h.problem, a) - far(h.problem, b)).slice(0, 3);
    out.push({
      key: findingKey('spelling', line.place?.entry, line.place?.line, h.problem, line.text.slice(0, 20)), text: `“${h.problem}” in “${shorten(`${before.slice(-30)}${h.problem}${after.slice(0, 40)}`.trim(), 90)}”`,
      fix: to.length ? `Perhaps ${to.map((x) => (x ? `“${x}”` : 'nothing')).join(', ')}.` : h.message.replace(/`/g, '“').slice(0, 160), ...(line.place ? { place: { ...line.place, quote: line.text } } : {}), ...(to.length ? { apply: { kind: 'replace' as const, from: h.problem, to } } : {}),
    });
  }
  return [...new Map(out.map((f) => [f.key, f])).values()].slice(0, 25);
}

@Injectable()
export class Spelling implements OnModuleDestroy {
  private readonly log = new Logger('Spelling');
  private worker: Worker | null = null;
  private next = 0;
  private readonly waiting = new Map<number, { ok: (h: SpellHit[]) => void; no: (e: Error) => void }>();
  private idle?: NodeJS.Timeout;

  private stop(why = 'stopped') {
    const w = this.worker;
    this.worker = null;
    for (const x of this.waiting.values()) x.no(new Error(why));
    this.waiting.clear();
    clearTimeout(this.idle);
    void w?.terminate();
  }
  onModuleDestroy() {
    this.stop();
  }
  private start(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(join(__dirname, 'spelling.worker.js'), { resourceLimits: { maxOldGenerationSizeMb: 512 } });
    w.unref();
    w.on('message', (m: { id: number; hits?: SpellHit[]; error?: string }) => {
      const x = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      if (m.hits) x?.ok(m.hits); else x?.no(new Error(m.error));
    });
    w.on('error', (e: Error) => { if (this.worker === w) this.stop(e.message); });
    return (this.worker = w);
  }
  private ask(texts: string[], dialect: SpellAsk['dialect']): Promise<SpellHit[]> {
    clearTimeout(this.idle);
    // The word list takes 200 MB. It is let go when nobody checks for a while.
    this.idle = setTimeout(() => this.stop(), IDLE);
    this.idle.unref();
    const id = ++this.next;
    return new Promise((ok, no) => {
      const t = setTimeout(() => this.stop('took too long'), LONGEST);
      const end = <T,>(f: (x: T) => void) => (x: T) => { clearTimeout(t); f(x); };
      this.waiting.set(id, { ok: end(ok), no: end(no) });
      this.start().postMessage({ id, texts, dialect } satisfies SpellAsk);
    });
  }

  async check(lines: SpellLine[], own: string, language?: string | null): Promise<CheckItem> {
    const label = 'Spelling and grammar';
    const skip = (key: string, text: string): CheckItem => checkItem('content', 'spelling', label, 0, 'info', [{ key, text }]);
    if (!(language ?? 'en').startsWith('en')) return skip('spelling:language', 'Spelling is only checked in English. Read this text once more yourself.');
    if (!lines.length) return checkItem('content', 'spelling', label, 0, 'info', []);
    try {
      const hits = await this.ask(lines.map((l) => l.text.slice(0, 5000)), language === 'en-US' ? 'American' : 'British');
      return checkItem('content', 'spelling', label, 2, 'warn', spellFindings(hits, lines, own));
    } catch (e) {
      this.log.warn(`not checked: ${(e as Error).message}`);
      return skip('spelling:failed', 'Spelling could not be checked this time. Everything else was.');
    }
  }
}
