/** Runs beside the server: loading the English word list takes a second and 200 MB, and neither should hold up a page. */
import { parentPort } from 'node:worker_threads';

export interface SpellAsk { id: number; texts: string[]; dialect: 'British' | 'American' }
export interface SpellHit { text: number; kind: string; problem: string; message: string; start: number; end: number; replace: string[]; /** The word after and before, as written. */ around: [string, string] }

// The package is an ES module, and this file is compiled to CommonJS, where a plain import() would become require().
const load = new Function('name', 'return import(name)') as (name: string) => Promise<any>;
let ready: Promise<any> | null = null;
const linter = async () => {
  const [h, { binary }] = await Promise.all([load('harper.js'), load('harper.js/binary')]);
  const l = new h.LocalLinter({ binary, dialect: h.Dialect.British });
  await l.setup();
  return { h, l, dialect: 'British' };
};

parentPort?.on('message', async (ask: SpellAsk) => {
  try {
    const x = await (ready ??= linter());
    if (x.dialect !== ask.dialect) {
      await x.l.setDialect(x.h.Dialect[ask.dialect]);
      x.dialect = ask.dialect;
    }
    const hits: SpellHit[] = [];
    for (const [text, s] of ask.texts.entries())
      for (const p of await x.l.lint(s, { language: 'plaintext' })) {
        const span = p.span();
        // 0 replace, 1 remove, 2 insert after
        const replace = (p.suggestions() as any[]).slice(0, 4).map((x) => (x.kind() === 1 ? '' : x.kind() === 2 ? p.get_problem_text() + x.get_replacement_text() : x.get_replacement_text()));
        hits.push({ text, kind: p.lint_kind(), problem: p.get_problem_text(), message: p.message(), start: span.start, end: span.end, replace, around: [s.slice(0, span.start), s.slice(span.end)] });
      }
    parentPort!.postMessage({ id: ask.id, hits });
  } catch (e) {
    ready = null;
    parentPort!.postMessage({ id: ask.id, error: (e as Error).message });
  }
});
