/**
 * A stand-in for OpenRouter for tests, written after its public documentation as of 2026-12-23. No test needs a key or costs
 * quota. It keeps the rules a real request would meet: the key, the price limit, "keep nothing", the parameters a model
 * knows and the daily quota. What it answers is told by the test. It is not a model, and it proves nothing about real ones.
 */
const { createServer } = require('node:http');

const KEY = 'sk-or-v1-fixture-0000000000000000000000000000abcd';
const ALL = ['max_tokens', 'temperature', 'reasoning', 'response_format', 'structured_outputs', 'tools', 'tool_choice'];
const chat = (id, params, more = {}) => ({ id, name: id, context_length: 131072, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' }, top_provider: { max_completion_tokens: 32000 }, supported_parameters: params, expiration_date: null, ...more });
const MODELS = () => [
  chat('nvidia/nemotron-3-ultra-550b-a55b:free', ['max_tokens', 'temperature', 'reasoning', 'tools', 'tool_choice'], { reasoning: { mandatory: false, supported_efforts: ['high', 'medium', 'none'] } }),
  chat('nvidia/nemotron-3.5-super-vl:free', ALL, { reasoning: { mandatory: false } }),
  chat('nvidia/nemotron-3.5-lightning:free', ['max_tokens', 'temperature', 'tools', 'tool_choice']),
  chat('prime-intellect/intellect-4:free', ALL, { reasoning: { mandatory: true, supported_efforts: ['max', 'high', 'low'] } }),
  chat('z-ai/glm-5.3:free', ALL, { reasoning: { mandatory: true, supported_efforts: [] } }),
  chat('particle-ai/particle-1:free', ALL),
  chat('google/gemma-4-31b-it:free', ['max_tokens', 'temperature', 'response_format', 'tools']),
  chat('openrouter/free', ALL),
  chat('example/paid-1', ALL, { pricing: { prompt: '0.000001', completion: '0.000002' } }),
];
const DECIDERS = () => ['perplexity/pplx-decider-v1.3:free', 'perplexity/pplx-decider-flash-v1.3:free'].map((id) => chat(id, [], { architecture: { input_modalities: ['text'], output_modalities: ['decisions'] } }));
const KEEPS_NOTHING = () => ['z-ai/glm-5.3:free', 'perplexity/pplx-decider-v1.3:free', 'perplexity/pplx-decider-flash-v1.3:free', 'example/paid-1'];

const error = (status, message, metadata, headers = {}) => ({ status, headers, body: { error: { code: status, message, ...(metadata ? { metadata } : {}) } } });

/** Ready-made faults, as OpenRouter documents them. */
const FAULTS = {
  wrongKey: () => error(401, 'User not found.'),
  credits: () => error(402, 'Insufficient credits', { error_type: 'payment_required' }),
  busy: () => error(503, 'No instances available', { error_type: 'provider_unavailable' }),
  gateway: () => ({ status: 502, headers: {}, body: '<html>Bad gateway</html>' }),
  minute: () => error(429, 'Rate limit exceeded: free-models-per-min.', { error_type: 'rate_limit_exceeded' }, { 'retry-after': '20' }),
  minuteSilent: () => error(429, 'Provider returned error', { error_type: 'rate_limit_exceeded' }),
  day: () => error(429, 'Rate limit exceeded: free-models-per-day.', { error_type: 'rate_limit_exceeded' }, { 'x-ratelimit-limit': '50', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Date.now() + 5 * 3600_000) }),
  inside: () => ({ status: 200, headers: {}, body: { error: { code: 502, message: 'Provider returned error', metadata: { error_type: 'provider_overloaded' } } } }),
  insideChoice: () => ({ status: 200, headers: {}, body: { id: 'x', choices: [{ error: { code: 502, message: 'Provider disconnected' }, message: { content: '' } }] } }),
  empty: () => ({ status: 200, headers: {}, body: { choices: [{ finish_reason: 'stop', message: { content: '' } }], usage: { prompt_tokens: 5, completion_tokens: 0, cost: 0 } } }),
  cut: () => ({ status: 200, headers: {}, body: { choices: [{ finish_reason: 'length', message: { content: '' } }], usage: { prompt_tokens: 5, completion_tokens: 900, cost: 0 } } }),
  gone: () => error(404, 'No endpoints found for this model.'),
  leak: () => error(400, `Bad request with header Authorization: Bearer ${KEY}`),
};

/** What it reads out of the invented listing of the model test. */
const PROBE = { title: 'Baker', place: 'Springfield' };

function make({ limit = 50, key = KEY } = {}) {
  const f = {
    KEY: key, FAULTS,
    models: MODELS(), deciders: DECIDERS(), zdr: KEEPS_NOTHING(),
    limit, used: 0, cost: 0, delayMs: 0,
    /** Every question that reached a model: { path, model, body, text }. */
    asked: [],
    /** The answer to the next questions: a value, or a function of the request. An object is sent as JSON. */
    reply: {},
    decide: () => ({ type: 'noul', noul: 0.9, confidence: 0.8 }),
    /** Faults to use first, one per request; or for one model until it is taken away: `down.set(id, fault)`. */
    faults: [], down: new Map(),
    reset() { Object.assign(f, { reply: {}, decide: () => ({ type: 'noul', noul: 0.9, confidence: 0.8 }), used: 0, limit, cost: 0, delayMs: 0, models: MODELS(), deciders: DECIDERS(), zdr: KEEPS_NOTHING() }); f.asked.length = 0; f.faults.length = 0; f.down.clear(); },
  };
  f.handle = async (method, url, headers, raw) => {
    const u = new URL(url, 'http://x');
    const path = u.pathname.replace(/^\/api\/v1/, '');
    const ok = (body) => ({ status: 200, headers: {}, body });
    if (method === 'GET' && path === '/models') return ok({ data: u.searchParams.get('output_modalities') === 'decisions' ? f.deciders : f.models });
    if (method === 'GET' && path === '/endpoints/zdr') return ok({ data: f.zdr.map((model_id) => ({ model_id, status: 0 })) });
    if (headers.authorization !== `Bearer ${f.KEY}`) return headers.authorization ? FAULTS.wrongKey() : error(401, 'No cookie auth credentials found');
    if (method === 'GET' && path === '/key') return ok({ data: { label: 'fixture', is_free_tier: true, free_model_daily_requests: { used: f.used, limit: f.limit, remaining: Math.max(0, f.limit - f.used) } } });
    const body = JSON.parse(raw || '{}');
    const m = [...f.models, ...f.deciders].find((x) => x.id === body.model);
    const text = path === '/decisions' ? String(body.state ?? '') : (body.messages ?? []).map((x) => x.content).join('\n\n');
    f.asked.push({ path, model: body.model, body, text });
    if (f.delayMs) await new Promise((r) => setTimeout(r, f.delayMs));
    if (f.down.has(body.model)) return f.down.get(body.model)();
    if (f.faults.length) return f.faults.shift()();
    if (!m) return error(404, `${body.model} is not a valid model ID`);
    const max = body.provider?.max_price;
    if (max && (Number(m.pricing.prompt) * 1e6 > max.prompt || Number(m.pricing.completion) * 1e6 > max.completion)) return error(404, 'No endpoints found that match the requested price.');
    if ((body.provider?.zdr || body.provider?.data_collection === 'deny') && !f.zdr.includes(m.id)) return error(404, 'No endpoints found matching your data policy (Zero data retention).');
    if (path !== '/decisions' && body.provider?.require_parameters) {
      const known = { response_format: 'response_format', tools: 'tools', tool_choice: 'tool_choice', temperature: 'temperature', max_tokens: 'max_tokens', reasoning: 'reasoning' };
      const wrong = Object.keys(known).find((p) => body[p] !== undefined && !m.supported_parameters.includes(known[p])) ?? (body.response_format?.type === 'json_schema' && !m.supported_parameters.includes('structured_outputs') ? 'structured_outputs' : null);
      if (wrong) return error(404, `No endpoints found that support the requested parameters: ${wrong}`);
    }
    if (Number(m.pricing.prompt) === 0) {
      if (f.used >= f.limit) return FAULTS.day();
      f.used++;
    }
    const usage = { prompt_tokens: Math.ceil(text.length / 4), completion_tokens: 40, cost: f.cost };
    if (path === '/decisions') return ok({ id: 'd', model: m.id, answers: Object.fromEntries(Object.entries(body.questions).map(([k, q]) => [k, f.decide(k, q, body)])), usage: { input_tokens: usage.prompt_tokens, output_tokens: 5, cost: f.cost } });
    const said = text.includes('Example Bakery is looking for a Baker') ? PROBE : typeof f.reply === 'function' ? await f.reply(text, body) : f.reply;
    const content = typeof said === 'string' ? said : JSON.stringify(said);
    return ok({ id: 'c', model: m.id, choices: [{ finish_reason: 'stop', message: body.tools ? { content: null, tool_calls: [{ type: 'function', function: { name: 'answer', arguments: content } }] } : { content } }], usage });
  };
  /** For tests without a server. */
  f.fetch = async (url, init = {}) => {
    const r = await f.handle(init.method ?? 'GET', String(url), init.headers ?? {}, init.body);
    init.signal?.throwIfAborted();
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status, headers: r.headers });
  };
  /** Settings as they are after a key was entered and every model passed its test. */
  f.checks = () => [...f.models, ...f.deciders].filter((m) => m.id !== 'example/paid-1').map((m) => ({ model: m.id, at: new Date(), ok: true, mode: m.supported_parameters.includes('structured_outputs') ? 'schema' : m.supported_parameters.includes('response_format') ? 'object' : 'tool' }));
  f.listen = async (port = 0) => {
    const server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', async () => {
        const r = await f.handle(req.method, req.url, req.headers, raw).catch((e) => error(500, String(e)));
        res.writeHead(r.status, { 'content-type': 'application/json', ...r.headers });
        res.end(typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
      });
    });
    await new Promise((r) => server.listen(port, '127.0.0.1', r));
    f.url = `http://127.0.0.1:${server.address().port}/api/v1`;
    f.stop = () => { server.closeAllConnections?.(); server.close(); };
    return f;
  };
  return f;
}

module.exports = { fakeOpenRouter: make, KEY, FAULTS };
