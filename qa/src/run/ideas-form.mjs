/**
 * The fixed form of a scenario that a free AI model may propose. A proposal becomes a test only when this form accepts it:
 * the route exists, the changed field is in the input rule of that route, and the expected result can be checked.
 * It runs only against the private copy, with a new test account. Everything else is thrown away.
 */
import { MODULE_KEYS } from '../map/modules.mjs';

/** Nothing that sends, deletes everything, starts long work or changes the login. */
const NEVER = /^\/(auth|data|backup|email|mcp|mcp-tokens|ai|settings\/ai|automation|research|approvals|accounts|job-sources|portfolio\/publish|github)(\/|$)/;
const text = (v, max) => typeof v === 'string' && v.trim().length > 4 && v.length <= max;
export const IDEAS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['ideas'],
  properties: { ideas: { type: 'array', maxItems: 8, items: {
    type: 'object', additionalProperties: false, required: ['module', 'route', 'title', 'field', 'value', 'expect'],
    properties: { module: { type: 'string' }, route: { type: 'string' }, title: { type: 'string', maxLength: 120 }, field: { type: 'string' }, value: { type: ['string', 'number', 'boolean', 'null'] }, expect: { type: 'string', enum: ['refused', 'works'] } },
  } } },
};
/** Why a proposal is not taken, or null when it is. */
export function refuseIdea(x, map) {
  if (!x || typeof x !== 'object') return 'no fixed form';
  const extra = Object.keys(x).filter((k) => !['module', 'route', 'title', 'field', 'value', 'expect'].includes(k));
  if (extra.length) return `unknown part "${extra[0]}"`;
  if (!MODULE_KEYS.includes(x.module)) return 'unknown area';
  if (!text(x.title, 120)) return 'no title';
  const r = map.routes.find((m) => m.key === x.route);
  if (!r) return 'there is no such route';
  if (r.method !== 'POST' || r.path.includes(':')) return 'only routes that create a record without another one';
  if (NEVER.test(r.path)) return 'this route is not open for proposals';
  const schema = r.inputs?.find((i) => i.kind === 'body')?.schema; const field = schema?.properties?.[x.field];
  if (!field) return 'the field is not in the input rule of the route';
  if (!['refused', 'works'].includes(x.expect)) return 'the expected result cannot be checked';
  if (typeof x.value === 'string' && x.value.length > 20_000) return 'too long';
  const fits = accepts(field, x.value);
  if (fits === null) return 'the input rule of this field is too open to say what is right';
  if (fits !== (x.expect === 'works')) return 'it contradicts the input rule of the route';
  return null;
}
/** Does the rule of one field accept the value? null: cannot be said with certainty. */
export function accepts(s, v) {
  if (s.anyOf || s.oneOf) { const l = (s.anyOf ?? s.oneOf).map((x) => accepts(x, v)); return l.includes(true) ? true : l.includes(null) ? null : false; }
  if (s.enum) return s.enum.includes(v);
  if ('const' in s) return s.const === v;
  if (s.type === 'string') { if (typeof v !== 'string') return false; if (s.minLength > v.length || s.maxLength < v.length) return false; return s.pattern || s.format ? null : true; }
  if (s.type === 'number' || s.type === 'integer') { if (typeof v !== 'number' || (s.type === 'integer' && !Number.isInteger(v))) return false; return !(v < s.minimum || v > s.maximum || v <= s.exclusiveMinimum || v >= s.exclusiveMaximum); }
  if (s.type === 'boolean') return typeof v === 'boolean';
  if (s.type === 'null') return v === null;
  return null;
}
