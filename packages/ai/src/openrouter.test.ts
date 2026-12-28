/** The door to AI, against a FAKE OpenRouter (testing/fake-openrouter.cjs). No real model was asked. */
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fakeOpenRouter } from '../testing/fake-openrouter.cjs';
import { LlmError, LlmRouter, NoProviderError, OpenRouterClient, WORKS, errorOf, hideKeys, jsonSchemaOf, modelOf, nextUtcDay, probeModel, rankModels, workOf, type AiWork, type ModelCheck, type ModelChoice, type ModelInfo, type UsageRecord } from './index';

const or = fakeOpenRouter();
const client = (over = {}) => new OpenRouterClient({ key: or.KEY, fetch: or.fetch, ...over });
const free: ModelChoice = { freeOnly: true, off: [], order: {} };
let models: ModelInfo[];
let used: UsageRecord[];
beforeEach(async () => { or.reset(); models = await client().models(); used = []; });

const router = (choice: ModelChoice = free, checks: ModelCheck[] = or.checks(), c = client()) =>
  new LlmRouter({ client: c, ready: async (work, data) => rankModels(work, data, models, checks, choice).filter((m) => m.state === 'ready'), claim: async () => undefined, used: async (u) => void used.push(u) });
const pub = { task: 'job_extraction', messages: [{ role: 'user' as const, content: 'x' }], containsPersonalData: false };
const mine = { task: 'cover_letter', messages: [{ role: 'user' as const, content: 'x' }], containsPersonalData: true };
const kindOf = (p: Promise<unknown>) => p.then(() => 'no error', (e) => e.kind ?? e.name);

describe('what goes out', () => {
  it('a public text goes to the first fitting model, with a maximum price of 0 and no title or address by default', async () => {
    or.reply = 'hello';
    const r = await router().chat(pub);
    expect(r).toMatchObject({ text: 'hello', providerId: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free' });
    expect(or.asked[0]!.body.provider).toEqual({ require_parameters: true, max_price: { prompt: 0, completion: 0, request: 0, image: 0 } });
    expect(or.asked[0]!.body).not.toHaveProperty('models');
  });
  it('a private text goes only to a service that keeps nothing, and says so in the request', async () => {
    or.reply = 'Dear team';
    await router().chat(mine);
    expect(or.asked[0]).toMatchObject({ model: 'z-ai/glm-5.3:free', body: { provider: { data_collection: 'deny', zdr: true, max_price: { prompt: 0 } } } });
    or.zdr = [];
    models = await client().models();
    or.asked.length = 0;
    await expect(router().chat(mine)).rejects.toBeInstanceOf(NoProviderError);
    expect(or.asked).toHaveLength(0);
  });
  it('the key is only sent in the header, and a redirect is refused', async () => {
    let init: any;
    await client({ title: 'CareerOS', appUrl: null, fetch: async (_u: any, i: any) => { init = i; return Response.json({ data: {} }); } }).keyInfo();
    expect(init.redirect).toBe('error');
    expect(init.headers).toMatchObject({ authorization: `Bearer ${or.KEY}`, 'x-openrouter-title': 'CareerOS' });
    expect(init.headers).not.toHaveProperty('http-referer');
    let listed: any;
    await client({ fetch: async (_u: any, i: any) => { listed = i; return Response.json({ data: [] }); } }).models();
    expect(listed.headers).not.toHaveProperty('authorization');
  });
  it('each model is asked in a way it can answer: fixed form, plain JSON or one empty tool', async () => {
    or.reply = { a: 1 };
    const schema = z.object({ a: z.number() });
    const by = (id: string) => router({ ...free, order: { read: [id] } }).structured(pub, schema);
    for (const id of ['nvidia/nemotron-3.5-super-vl:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3-ultra-550b-a55b:free']) expect((await by(id)).data).toEqual({ a: 1 });
    const [a, b, c] = or.asked.map((x) => x.body);
    expect(a.response_format).toMatchObject({ type: 'json_schema', json_schema: { strict: true, schema: { type: 'object', required: ['a'], additionalProperties: false } } });
    expect(b.response_format).toEqual({ type: 'json_object' });
    expect(c).toMatchObject({ tools: [{ function: { name: 'answer' } }], tool_choice: { function: { name: 'answer' } }, reasoning: { effort: 'none', exclude: true } });
    expect(c).not.toHaveProperty('response_format');
    // This one names no steps, and thinks at full length unless it is told not to.
    expect(a.reasoning).toEqual({ enabled: false, exclude: true });
  });
  it('a model that must think gets more room and low effort', async () => {
    or.reply = 'ok';
    await router({ ...free, order: { read: ['prime-intellect/intellect-4:free'] } }).chat({ ...pub, maxTokens: 500 });
    expect(or.asked[0]!.body).toMatchObject({ max_tokens: 3000, reasoning: { effort: 'low', exclude: true } });
  });
});

describe('free means free', () => {
  it('lock 1 and 3: a paid model is in no list, also when somebody puts it into the order', () => {
    const order = Object.fromEntries(Object.keys(WORKS).map((w) => [w, ['example/paid-1']]));
    for (const w of Object.keys(WORKS) as AiWork[]) {
      const list = rankModels(w, 'public', models, [...or.checks(), { model: 'example/paid-1', at: new Date(), ok: true }], { ...free, order });
      expect(list.find((m) => m.id === 'example/paid-1')).toMatchObject({ state: 'unfit' });
      expect(list.filter((m) => m.state === 'ready').every((m) => m.model!.free)).toBe(true);
    }
    // A paid one is never a stand-in, only where you put it yourself.
    expect(rankModels('read', 'public', models, [{ model: 'example/paid-1', at: new Date(), ok: true }], { ...free, freeOnly: false }).map((m) => m.id)).not.toContain('example/paid-1');
    expect(rankModels('read', 'public', models, [{ model: 'example/paid-1', at: new Date(), ok: true }], { freeOnly: false, off: [], order }).find((m) => m.id === 'example/paid-1')!.state).toBe('ready');
  });
  it('lock 2: a model that became paid since the list was read is refused by the price limit', async () => {
    or.models.find((m) => m.id === 'nvidia/nemotron-3.5-super-vl:free').pricing = { prompt: '0.000003', completion: '0' };
    or.reply = 'from the next one';
    const r = await router().chat(pub);
    expect(r.model).toBe('prime-intellect/intellect-4:free');
    expect(or.asked).toHaveLength(2);
  });
  it('free is only what costs nothing in every respect', () => {
    const m = (pricing: unknown) => modelOf({ id: 'example/x', pricing }, 'chat', new Set())!.free;
    expect(m({ prompt: '0', completion: '0' })).toBe(true);
    expect([{ prompt: '0' }, {}, { prompt: '0', completion: '0', request: '0.01' }, { prompt: '0', completion: '0', web_search: '0.01' }, { prompt: '-1', completion: '-1' }, { prompt: '0', completion: '0', overrides: [{ prompt: '1' }] }, { prompt: 'free', completion: 'free' }].map(m)).toEqual(Array(7).fill(false));
  });
  it('the cost that OpenRouter reports is passed on for the fourth lock', async () => {
    or.reply = 'x';
    or.cost = 0.002;
    await router().chat(pub);
    expect(used[0]).toMatchObject({ ok: true, costUsd: 0.002, free: true });
  });
});

describe('faults', () => {
  it.each([
    ['wrongKey', 'key', 1], ['credits', 'credits', 1], ['busy', 'busy', 2], ['gateway', 'busy', 2], ['minute', 'rate_minute', 2], ['minuteSilent', 'rate_minute', 2], ['day', 'quota_day', 1],
    ['inside', 'busy', 2], ['insideChoice', 'busy', 2], ['empty', 'empty', 2], ['cut', 'cut', 2], ['gone', 'gone', 2], ['leak', 'bad_request', 2],
  ] as const)('%s is recognised as "%s" and costs %i requests at most', async (fault, kind, tries) => {
    or.faults.push(...Array(6).fill(or.FAULTS[fault]));
    expect(await kindOf(router().chat(pub))).toBe(kind);
    expect(or.asked).toHaveLength(tries);
    expect(used).toHaveLength(tries);
    expect(used.every((u) => !u.ok && u.why === kind)).toBe(true);
    expect(JSON.stringify(used)).not.toContain('fixture-0000');
  });
  it('fault 7 of the plan: a wrong form and a broken service together still cost two requests', async () => {
    or.reply = 'no json';
    or.faults.push(or.FAULTS.busy);
    expect(await kindOf(router().structured(pub, z.object({ a: z.number() })))).toBe('format');
    expect(or.asked).toHaveLength(2);
  });
  it('fault 7 of the plan: the same model is not asked again after "too many requests"', async () => {
    or.down.set('z-ai/glm-5.3:free', or.FAULTS.minute);
    expect(await kindOf(router().chat(mine))).toBe('rate_minute');
    expect(or.asked).toHaveLength(1);
  });
  it('the next tested model takes over, and is told what was wrong with the first answer', async () => {
    or.reply = (_t: string, body: any) => (body.model.includes('super') ? { a: 'word' } : { a: 5 });
    const r = await router().structured(pub, z.object({ a: z.number() }));
    expect(r).toMatchObject({ data: { a: 5 }, response: { model: 'prime-intellect/intellect-4:free' } });
    expect(or.asked[1]!.text).toContain('did not match the required schema (a:');
    expect(used.map((u) => [u.ok, u.why, u.second])).toEqual([[false, 'format', false], [true, undefined, true]]);
  });
  it('the waiting time comes from the service; without one it is one minute, or the next day in UTC', () => {
    const now = Date.parse('2026-12-23T10:00:00Z');
    const at = (body: object, h = {}) => errorOf(429, { error: body }, new Headers(h), now);
    // The free model is overloaded at its service (a real answer of 2026-12-28): not your own limit.
    expect(at({ message: 'Provider returned error', code: 429, metadata: { raw: 'z-ai/glm-5.3:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key', provider_error_code: 'overloaded', limit_source: 'upstream_provider_shared_pool' } })).toMatchObject({ kind: 'busy', tryNextModel: true });
    expect(at({ code: 429 }, { 'retry-after': '20' })).toMatchObject({ kind: 'rate_minute', retryAt: new Date(now + 20_000) });
    expect(at({ code: 429 })).toMatchObject({ kind: 'rate_minute', retryAt: new Date(now + 60_000) });
    expect(at({ message: 'free-models-per-day' })).toMatchObject({ kind: 'quota_day', retryAt: new Date('2026-12-24T00:00:00Z') });
    expect(at({ code: 429 }, { 'x-ratelimit-reset': String(now + 5 * 3600_000) })).toMatchObject({ kind: 'quota_day', retryAt: new Date(now + 5 * 3600_000) });
    // A time far in the future is a mistake of the service, not a reason to wait for weeks.
    expect(+at({ code: 429 }, { 'retry-after': '99999999' }).retryAt! - now).toBeLessThanOrEqual(48 * 3600_000);
    expect(nextUtcDay(new Date('2026-12-31T23:30:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
  it('keys are cut out of every text', () => {
    expect(hideKeys(`a sk-or-v1-abcdef123456 b Bearer abc.def`)).toBe('a sk-… b Bearer …');
    expect(errorOf(400, { error: { message: `used ${or.KEY}` } }).message).not.toContain('fixture');
  });
  it('stops at once when you cancel, and does not ask again', async () => {
    const stop = new AbortController();
    or.delayMs = 50;
    setTimeout(() => stop.abort(), 10);
    expect(await kindOf(router().chat({ ...pub, signal: stop.signal }))).toBe('cancelled');
    expect(or.asked).toHaveLength(1);
  });
});

describe('models', () => {
  it('only tested models are used, a failed test holds for a while, and others that passed stand in', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    const ago = (min: number) => new Date(+now - min * 60_000);
    const states = (checks: ModelCheck[]) => Object.fromEntries(rankModels('read', 'public', models, checks, free, now).map((m) => [m.id.split('/')[1], m.state]));
    expect(states([])).toEqual({ 'nemotron-3.5-super-vl:free': 'untested', 'intellect-4:free': 'untested', 'particle-1:free': 'untested', 'glm-5.3:free': 'untested' });
    expect(states([{ model: 'nvidia/nemotron-3.5-super-vl:free', at: ago(5), ok: false, kind: 'busy' }, { model: 'prime-intellect/intellect-4:free', at: ago(30), ok: false, kind: 'busy' }, { model: 'z-ai/glm-5.3:free', at: ago(90), ok: false, kind: 'format' }, { model: 'google/gemma-4-31b-it:free', at: ago(1), ok: true }]))
      .toEqual({ 'nemotron-3.5-super-vl:free': 'failed', 'intellect-4:free': 'untested', 'particle-1:free': 'untested', 'glm-5.3:free': 'failed', 'gemma-4-31b-it:free': 'ready' });
  });
  it('a model that ended, is gone or was switched off is not used, with the reason', () => {
    models.find((m) => m.id.includes('super'))!.endsAt = new Date('2026-01-01');
    const list = rankModels('read', 'public', models.filter((m) => !m.id.includes('particle')), or.checks(), { ...free, off: ['prime-intellect/intellect-4:free'] });
    expect(list.map((m) => m.why)).toEqual(expect.arrayContaining(['It has ended', 'You switched it off', 'Not in the list of OpenRouter any more']));
    expect(list.find((m) => m.state === 'ready')!.id).toBe('z-ai/glm-5.3:free');
  });
  it('the random choice never gets anything but public text', () => {
    const order = { write: ['openrouter/free'], explain: ['openrouter/free'] };
    models.find((m) => m.id === 'openrouter/free')!.keepsNothing = true;
    for (const w of ['write', 'explain'] as const) expect(rankModels(w, WORKS[w].data, models, or.checks(), { ...free, order }).find((m) => m.id === 'openrouter/free')!.state).toBe('unfit');
  });
  it('an unknown task counts as work with your own texts', () => {
    expect([workOf('hiring_post_extraction'), workOf('something_new'), workOf('something_new', 'public')]).toEqual(['read', 'write', 'short']);
  });
  it('the small test: a right answer passes, a wrong one does not, for chat and decision models', async () => {
    const m = (id: string) => rankModels(id.includes('decider') ? 'sort' : 'read', 'public', models, [], { ...free, order: { read: [id], sort: [id] } })[0]!;
    await expect(probeModel(client(), m('nvidia/nemotron-3.5-super-vl:free'))).resolves.toMatchObject({ usage: { costUsd: 0 } });
    await expect(probeModel(client(), m('perplexity/pplx-decider-v1.3:free'))).resolves.toBeTruthy();
    or.decide = () => ({ type: 'noul', noul: 0.1, confidence: 0.9 });
    await expect(probeModel(client(), m('perplexity/pplx-decider-v1.3:free'))).rejects.toBeInstanceOf(LlmError);
  });
});

describe('decisions', () => {
  const ask = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`q${i}`, { type: 'noul' as const, instructions: 'Is it one?', criteria: { true: 'yes', false: 'no' } }]));
  it('what is refused, missing, unknown or of another kind is not answered, and never a yes', async () => {
    const said: any = { q0: { type: 'noul', noul: 0.9, confidence: 0.8 }, q1: { type: 'refusal' }, q2: undefined, q3: { type: 'choice', choice: 'true' }, q4: { type: 'noul', noul: 'yes' }, q5: { type: 'noul', noul: false, confidence: 7 } };
    or.decide = (k) => said[k];
    const { answers } = await router().decide({ task: 'research_sort', state: 'x', questions: ask(6), containsPersonalData: false });
    expect(answers).toEqual({ q0: { value: true, sure: 0.8 }, q1: null, q2: null, q3: null, q4: null, q5: { value: false, sure: 1 } });
    expect(or.asked[0]).toMatchObject({ path: '/decisions', model: 'perplexity/pplx-decider-v1.3:free' });
  });
  it('a choice outside the list is not an answer', async () => {
    or.decide = () => ({ type: 'choice', choice: 'constructor', confidence: 1 });
    const { answers } = await router().decide({ task: 'research_sort', state: 'x', questions: { a: { type: 'choice', instructions: '?', criteria: { one: '1', two: '2' } } }, containsPersonalData: false });
    expect(answers.a).toBeNull();
  });
});

it('forms with defaults and changes on the way still give a schema', () => {
  expect(jsonSchemaOf(z.object({ a: z.string().trim().default('x'), b: z.preprocess((v) => v, z.array(z.string())) }))).toMatchObject({ type: 'object', properties: { a: { type: 'string' } } });
  expect(jsonSchemaOf(z.string())).toEqual({ type: 'object' });
});
