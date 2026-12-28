/** A small check for the fixed forms in qa/schemas. It knows the few words that these forms use, and refuses a form that uses another one. */
const KNOWN = ['$schema', 'title', 'type', 'enum', 'const', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems', 'items', 'required', 'properties', 'additionalProperties'];
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
/** Gives back what is wrong, each with its place. An empty list: it fits. */
export function check(s, v, at = 'value') {
  const strange = Object.keys(s).find((k) => !KNOWN.includes(k)); if (strange) throw new Error(`The form uses "${strange}", which this check does not know.`);
  const t = typeOf(v); const out = [];
  if (s.type) { const ok = [s.type].flat(); if (!ok.includes(t) && !(t === 'integer' && ok.includes('number'))) return [`${at} is ${t}, not ${ok.join(' or ')}`]; }
  if ('const' in s && v !== s.const) out.push(`${at} must be ${JSON.stringify(s.const)}`);
  if (s.enum && !s.enum.includes(v)) out.push(`${at} is not one of ${s.enum.join(', ')}`);
  if (t === 'string') { if (s.minLength > v.length) out.push(`${at} is empty or too short`); if (s.maxLength < v.length) out.push(`${at} is too long`); if (s.pattern && !new RegExp(s.pattern).test(v)) out.push(`${at} has a wrong form`); }
  if (typeof v === 'number') { if (v < s.minimum || v > s.maximum) out.push(`${at} is out of range`); }
  if (t === 'array') { if (v.length < s.minItems || v.length > s.maxItems) out.push(`${at} has ${v.length} entries`); if (s.items) v.forEach((x, i) => out.push(...check(s.items, x, `${at}[${i}]`))); }
  if (t === 'object') {
    for (const k of s.required ?? []) if (!(k in v)) out.push(`${at}.${k} is missing`);
    for (const [k, x] of Object.entries(v)) { if (s.properties?.[k]) out.push(...check(s.properties[k], x, `${at}.${k}`)); else if (s.additionalProperties === false) out.push(`${at}.${k} is not allowed`); }
  }
  return out;
}
