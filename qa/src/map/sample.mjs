/** Makes values out of the input rules of the server: a body that fits, and for each field a value that must be refused. */
const real = (s) => {
  if (!s) return {};
  const any = s.anyOf ?? s.oneOf;
  if (any) return { ...real(any.find((x) => x.type !== 'null') ?? any[0]), nullable: any.some((x) => x.type === 'null') };
  if (s.allOf) return Object.assign({}, ...s.allOf.map(real));
  return s;
};
/** @type {Array<[RegExp, string|null]>} */
const TEXT = [[/email/i, 'qa_recruiter_001@example.com'], [/(url|link|website)$/i, 'https://example.com/qa'], [/time$/i, '10:00'], [/(date|At|On|month)$/i, null]];
const byPattern = (p) => {
  if (!p) return null;
  if (p.includes('[a-f0-9]{24}') || p.includes('[0-9a-f]{24}')) return 'aaaaaaaaaaaaaaaaaaaaaaaa';
  for (const v of ['2026-06-15', '2026-06', '10:00', 'https://example.com/qa', 'qa', 'QA', 'INR', '9876543210', '+91 98765 43210', 'a'.repeat(32)]) if (new RegExp(p, 'u').test(v)) return v;
  return null;
};
/** A value that fits the rule. Only fields that must be there are filled in. */
export function valid(schema, name = '') {
  const s = real(schema);
  if (s.const !== undefined) return s.const;
  if (s.enum) return s.enum[0];
  if (s.default !== undefined && s.type !== 'object') return s.default;
  const type = Array.isArray(s.type) ? s.type[0] : s.type;
  if (type === 'object' || s.properties) return Object.fromEntries((s.required ?? []).map((k) => [k, valid(s.properties[k], k)]));
  if (type === 'array') return Array.from({ length: s.minItems ?? 0 }, () => valid(s.items, name));
  if (type === 'boolean') return false;
  if (type === 'integer' || type === 'number') { const min = s.minimum ?? (s.exclusiveMinimum !== undefined ? s.exclusiveMinimum + 1 : 1); return Math.max(Math.abs(min) > 1e14 ? 1 : min, Math.min(1, s.maximum ?? 1)); }
  if (s.format === 'date-time') return '2026-06-15T10:00:00.000Z';
  if (s.format === 'email') return 'qa_recruiter_001@example.com';
  if (s.format === 'uri') return 'https://example.com/qa';
  const p = byPattern(s.pattern); if (p) return p;
  const t = TEXT.find(([re, v]) => v && re.test(name))?.[1] ?? `qa ${name || 'text'}`;
  return t.padEnd(s.minLength ?? 0, ' qa text').slice(0, s.maxLength ?? 5000);
}

/** For each field one or more values that the rule refuses: { path, value, why }. `text` for addresses, where all values are text. */
export function wrong(schema, { text = false, depth = 2 } = {}, at = [], out = []) {
  const s = real(schema);
  for (const k of s.required ?? []) out.push({ path: [...at, k], gone: true, why: 'missing' });
  for (const [k, sub] of Object.entries(s.properties ?? {})) {
    const f = real(sub); const path = [...at, k];
    const type = Array.isArray(f.type) ? f.type[0] : f.type;
    const add = (value, why) => out.push({ path, value, why });
    if (f.enum) add('qa-not-a-choice', 'not in the list');
    else if (f.const !== undefined) add(typeof f.const === 'string' ? 'qa-not-a-choice' : 'qa', 'another value');
    else if (type === 'string') {
      if (!text) add({ qa: true }, 'not a text');
      if (f.maxLength && f.maxLength <= 60_000) add('x'.repeat(f.maxLength + 1), `longer than ${f.maxLength}`);
      if (f.minLength && !f.default) add(' '.repeat(0), 'empty');
      if (f.format || f.pattern) add('qa not fitting \u0000'.slice(0, Math.min(14, f.maxLength ?? 14)), 'wrong form');
    } else if (type === 'integer' || type === 'number') {
      add('qa', 'not a number');
      if (f.maximum !== undefined && f.maximum < 1e14) add(text ? String(f.maximum + 1) : f.maximum + 1, `more than ${f.maximum}`);
      if (f.minimum !== undefined && f.minimum > -1e14) add(text ? String(f.minimum - 1) : f.minimum - 1, `less than ${f.minimum}`);
    } else if (type === 'boolean') add('qa', 'not yes or no');
    else if (type === 'array') {
      if (!text) add('qa', 'not a list');
      const one = valid(f.items ?? {}, k);
      if (f.maxItems && f.maxItems <= 1000 && !text) add(Array.from({ length: f.maxItems + 1 }, (_, i) => (typeof one === 'string' && !real(f.items).enum && !real(f.items).pattern ? `${one}${i}`.slice(-(real(f.items).maxLength ?? 99)) : one)), `more than ${f.maxItems} entries`);
      if (f.minItems) add([], 'empty list');
    } else if (type === 'object' && f.properties) { add('qa', 'not a group'); if (depth > 1) wrong(f, { text, depth: depth - 1 }, path, out); }
  }
  return out;
}
export const put = (body, { path, value, gone }) => {
  const out = structuredClone(body ?? {}); let o = out;
  for (const k of path.slice(0, -1)) o = o[k] ??= {};
  if (gone) delete o[path.at(-1)]; else o[path.at(-1)] = value;
  return out;
};
export const objectSchema = (s) => real(s);
