import { relative } from 'node:path';
import { MARK, cut } from './reporters.mjs';

const root = process.env.QA_ROOT ?? process.cwd();
const line = (o) => `${MARK}${JSON.stringify(o)}\n`;
/** Reporter of node --test. Groups are not counted, only tests. */
export default async function* (source) {
  const names = new Map();
  for await (const { type, data } of source) {
    const file = data.file ? relative(root, data.file) : '';
    if (type === 'test:start') { names.set(`${file}|${data.nesting}`, data.name); yield line({ t: 'now', title: data.name }); }
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    // A group fails also when only one of its tests fails. Its own failure (before, after) is kept.
    if (data.details?.type === 'suite' && (type === 'test:pass' || data.details.error?.failureType === 'subtestsFailed')) continue;
    const e = data.details?.error;
    const above = [...Array(data.nesting).keys()].map((n) => names.get(`${file}|${n}`)).filter(Boolean);
    if (type === 'test:fail' && data.details?.type !== 'test' && e?.failureType === 'testCodeFailure' && !above.length && data.name.endsWith('.mjs') && file === '') continue;
    yield line({ t: 'result', file, title: [...above, data.name].join(' > '), status: data.skip !== undefined ? 'skipped' : type === 'test:pass' ? 'passed' : 'failed', ms: Math.round(data.details?.duration_ms ?? 0), why: typeof data.skip === 'string' ? data.skip : undefined, error: type === 'test:fail' ? cut(e?.cause?.stack ?? e?.cause?.message ?? e?.message ?? 'failed') : undefined });
  }
}
