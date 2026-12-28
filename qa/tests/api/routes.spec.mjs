/** Checks made from the project map: every route of the server, also the ones that somebody adds tomorrow. */
import { about, belongings, connect, expect, map, nextAddress, test } from '../fixtures/qa.mjs';
import { fill } from '../fixtures/furnish.mjs';
import { put, valid, wrong } from '../../src/map/sample.mjs';
import { ANSWERS, LENIENT, OWN_TEST, SHARED } from './exceptions.mjs';

const ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const tags = (r, ...more) => [`@${r.module}`, ...more];
const any = (path) => path.replace(/:(\w+)/g, (_m, k) => (k === 'n' ? '1' : ID));
const bodyOf = (r) => r.inputs.find((i) => i.kind === 'body' && i.schema);
const writes = (r) => r.method !== 'GET';

test.describe('without login', () => {
  for (const r of map.routes) test(`${r.key} ${r.public ? 'is open on purpose' : 'refuses without login'}`, { tag: tags(r, '@quick', '@security', '@sev-critical') }, async ({ nobody }) => {
    about({ endpoint: r.key, before: 'Nobody is logged in.', fault: `no-login:${r.key}` });
    nobody.csrf = 'qa';
    const a = await nobody.call(r.method, any(r.path), writes(r) ? {} : undefined);
    if (r.public) expect(a.status, `${r.key} is one of the open routes and must not ask for a login`).not.toBe(401);
    else expect(a.status, `${r.key} must refuse with 401 when nobody is logged in`).toBe(401);
  });
  test('only the known routes are open', { tag: ['@auth', '@security', '@quick', '@sev-critical'] }, () => {
    expect(map.routes.filter((r) => r.public).map((r) => r.key).sort(), 'A new open route needs a decision').toEqual(['GET /auth/status', 'GET /health', 'POST /auth/login', 'POST /auth/register']);
  });
});

test.describe('without the token of the page', () => {
  // Protects against a foreign website that sends a form in your name.
  for (const r of map.routes.filter((x) => writes(x) && !x.public)) test(`${r.key} refuses a change without the token of the page`, { tag: tags(r, '@security', '@sev-high') }, async ({ rich }) => {
    about({ endpoint: r.key, fault: `csrf:${r.key}` });
    const a = await rich.me.call(r.method, any(r.path), {}, { csrf: '', headers: { 'x-forwarded-for': nextAddress() } });
    expect(a.status, `${r.key} must refuse with 403 when the token of the page is missing`).toBe(403);
  });
});

test.describe('wrong input', () => {
  const seen = new Set();
  for (const r of map.routes) {
    if (seen.has(r.handler)) continue;
    const body = bodyOf(r); const query = r.inputs.find((i) => i.kind === 'query' && i.schema);
    const cases = [...(body ? wrong(body.schema).map((c) => ({ ...c, from: 'body' })) : []), ...(query ? wrong(query.schema, { text: true, depth: 1 }).map((c) => ({ ...c, from: 'query' })) : [])];
    if (!cases.length) continue;
    seen.add(r.handler);
    test(`${r.key} refuses wrong input in ${new Set(cases.map((c) => c.path.join('.'))).size} field(s)`, { tag: tags(r) }, async ({ rich }) => {
      about({ endpoint: r.key, fault: `input:${r.handler}` });
      const { me } = rich; const good = body ? valid(body.schema) : undefined;
      const accepted = []; const failed = []; const silent = [];
      for (const c of cases) {
        const name = c.path.join('.');
        if (LENIENT[r.handler]?.includes(name)) continue;
        const headers = { 'x-forwarded-for': nextAddress() };
        const a = c.from === 'body'
          ? await me.call(r.method, any(r.path), put(good, c), { headers })
          : await me.call(r.method, any(r.path), body ? good : undefined, { headers, query: c.gone ? {} : Object.fromEntries(Object.entries(put({}, c)).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)])) });
        const what = `${name} (${c.why})`;
        if (a.status >= 500) failed.push(`${what} → ${a.status}`);
        else if (a.status !== 400) accepted.push(`${what} → ${a.status}`);
        else if (!a.body?.issues?.some((i) => i.path === name || i.path.startsWith(`${name}.`) || name.startsWith(`${i.path}.`) || i.path === '')) silent.push(`${what}: ${JSON.stringify(a.body?.issues ?? a.body?.message)?.slice(0, 120)}`);
      }
      expect(failed, `${r.key} must refuse wrong input, not break`).toEqual([]);
      expect(accepted, `${r.key} must refuse wrong input with 400`).toEqual([]);
      expect(silent, `${r.key} must say which field is wrong`).toEqual([]);
    });
  }
  const withId = map.routes.filter((r) => r.inputs.some((i) => i.kind === 'param' && i.id));
  for (const r of withId) test(`${r.key} refuses a number that is no number of a record`, { tag: tags(r) }, async ({ rich }) => {
    about({ endpoint: r.key, fault: `id:${r.handler}` });
    const path = r.path.replace(/:(\w+)/g, (_m, k) => (r.inputs.find((i) => i.kind === 'param' && i.name === k)?.id ? 'qa-no-id' : k === 'n' ? '1' : 'qa'));
    const body = bodyOf(r);
    const a = await rich.me.call(r.method, path, writes(r) ? (body ? valid(body.schema) : {}) : undefined, { headers: { 'x-forwarded-for': nextAddress() } });
    expect(a.status, `${r.key} must refuse "qa-no-id" with 400`).toBe(400);
  });
});

test.describe('somebody else', () => {
  for (const r of map.routes.filter((x) => x.path.includes(':'))) {
    if (SHARED[r.key]) continue;
    test(`${r.key} keeps the record of another person closed`, { tag: tags(r, '@security', '@sev-critical', '@db') }, async ({ rich, playwright }) => {
      about({ endpoint: r.key, before: 'Person 1 has the record. Person 2 knows its number.', fault: `foreign:${r.key}` });
      const path = fill(r.path, rich.ids);
      test.skip(!path, OWN_TEST[r.key] ?? 'There is no record of this kind in the filled account; it has its own test');
      const two = await stranger(playwright);
      const body = bodyOf(r);
      const before = await belongings(rich.me.id);
      const a = await two.call(r.method, path, writes(r) ? (body ? valid(body.schema) : {}) : undefined, { headers: { 'x-forwarded-for': nextAddress() } });
      expect(a.status, `${r.key} must refuse, not break`).toBeLessThan(500);
      // Some routes answer "done" or an empty list for a record that is not there. That is fine when nothing is told and nothing is changed.
      for (const secret of ['qa_user_001', 'qa Example Works', 'qa_mentor_001', 'qa_recruiter_001', 'qa_opportunity', rich.me.id]) expect(a.bytes.toString(), `${r.key} must not tell person 2 anything about person 1`).not.toContain(secret);
      expect(await belongings(rich.me.id), `${r.key} must leave the records of person 1 exactly as they were`).toEqual(before);
    });
  }
  let two;
  async function stranger(playwright) {
    if (two) return two;
    two = await connect(playwright);
    const { me } = { me: two };
    const r = await me.post('/auth/register', { name: 'qa_user_002', email: `qa_user_002.stranger-${Date.now().toString(36)}-${test.info().workerIndex}@example.com`, password: 'qa-Test-Passw0rd-2' });
    two.csrf = r.body.csrfToken;
    return two;
  }
});

test.describe('reading', () => {
  for (const r of map.routes.filter((x) => x.method === 'GET')) {
    test(`${r.key} answers its owner`, { tag: tags(r) }, async ({ rich }) => {
      about({ endpoint: r.key, before: 'An account with one record of every kind.', fault: `read:${r.key}` });
      test.skip(!!OWN_TEST[r.key], OWN_TEST[r.key]);
      const own = ANSWERS[r.key]?.(rich.ids) ?? {};
      const path = own.path ?? fill(r.path, rich.ids) ?? r.path;
      expect(path, `The record for ${r.key} is missing in the filled account (qa/tests/fixtures/furnish.mjs)`).not.toContain(':');
      const query = r.inputs.find((i) => i.kind === 'query' && i.schema);
      const a = await rich.me.get(path, { query: own.query ?? (query ? valid(query.schema) : undefined), headers: { 'x-forwarded-for': nextAddress() } });
      expect(a.status, `${r.key} must answer its owner: ${a.bytes.toString().slice(0, 200)}`).toBe(own.status ?? 200);
      expect(a.bytes.toString().slice(0, 200_000), 'An answer must not hold a password or a stored key').not.toMatch(/passwordHash|"keyEnc"|\$argon2|tokenHash/);
      if (own.check) own.check(a);
    });
  }
});
