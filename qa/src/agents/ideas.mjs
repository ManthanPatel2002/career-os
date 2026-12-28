/**
 * Help from the free AI models of OpenRouter, only with --ai, only through packages/ai, at most a few requests in one run.
 * It may suggest causes, a summary and scenarios. It never says whether a test passed. Answers are kept, so nothing is asked twice.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ROOT, inLocal } from '../paths.mjs';
import { check } from '../run/form.mjs';
import { IDEAS_SCHEMA, refuseIdea } from '../run/ideas-form.mjs';

const CAUSES = { type: 'object', additionalProperties: false, required: ['summary', 'causes'], properties: { summary: { type: 'string', maxLength: 800 }, causes: { type: 'array', maxItems: 12, items: { type: 'object', additionalProperties: false, required: ['number', 'cause'], properties: { number: { type: 'integer', minimum: 1, maximum: 12 }, cause: { type: 'string', maxLength: 400 } } } } } };
const read = (f, or) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : or; } catch { return or; } };

export async function ideas({ findings, settings, map, log }) {
  const max = settings.ai.maxRequests; let used = 0;
  // Only the line OPENROUTER_API_KEY of your own terminal counts. The file .env of the app is not read.
  const key = process.env.OPENROUTER_API_KEY; const standIn = process.env.QA_AI_STAND_IN;
  if (!key) return { note: 'AI was not used: there is no OPENROUTER_API_KEY in your terminal.', ideas: [] };
  if (standIn && !/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(standIn)) throw new Error('a stand-in for OpenRouter must be on this computer');
  const ai = createRequire(join(ROOT, 'apps/api/package.json'))('@careeros/ai');
  const memoryFile = inLocal('ai-answers.json'); const kept = read(memoryFile, {});
  const client = new ai.OpenRouterClient({ key, baseUrl: standIn ?? ai.OPENROUTER_URL, timeoutMs: 60_000 });
  let models = null;
  const ask = async (name, schema, system, data) => {
    const id = createHash('sha256').update(JSON.stringify([name, system, data])).digest('hex').slice(0, 24);
    if (kept[id]) { log?.(`AI: the answer for "${name}" is known already`); return kept[id]; }
    models ??= (await client.models()).filter((m) => m.free && !m.alias && m.kind === 'chat' && ai.modeOf(m) !== 'text');
    const order = ai.WORKS.understand.order; const rank = (m) => { const i = order.indexOf(m.id); return i < 0 ? 99 : i; };
    for (const model of [...models].sort((a, b) => rank(a) - rank(b) || b.context - a.context).slice(0, 2)) {
      if (used >= max) { log?.(`AI: the limit of ${max} requests is reached`); return null; }
      used++;
      try {
        const a = await client.chat({ model, mode: ai.modeOf(model), schema, keepNothing: false, temperature: 0.2, maxTokens: 1500, messages: [{ role: 'system', content: `${system}\nAnswer only with JSON of the given form.\n${ai.UNTRUSTED_DATA_RULES}` }, { role: 'user', content: ai.wrapUntrusted('DATA', JSON.stringify(data)) }] });
        const out = ai.parseJsonLoose(a.text); const wrong = check(schema, out);
        if (wrong.length) { log?.(`AI: the answer of ${model.id} has a wrong form (${wrong[0]})`); continue; }
        kept[id] = out; writeFileSync(memoryFile, JSON.stringify(Object.fromEntries(Object.entries(kept).slice(-100))), { mode: 0o600 });
        return out;
      } catch (e) { log?.(`AI: ${model.id}: ${ai.hideKeys(e.message).slice(0, 160)}`); if (['key', 'quota_day', 'credits'].includes(e.kind)) { used = max; return null; } }
    }
    return null;
  };
  // What is sent: titles and expected results of tests with invented persons, and code places that are public. No evidence, no pictures.
  const facts = findings.filter((f) => f.bug_id).slice(0, 12).map((f, i) => ({ number: i + 1, title: f.title.slice(0, 200), expected: f.expected.slice(0, 200), area: f.module, route: f.endpoint, files: f.suspected_files }));
  const out = []; let summary = null;
  if (facts.length) {
    const a = await ask('causes', CAUSES, 'You help to sort failed checks of a web app (NestJS, Next.js, MongoDB). Suggest for each number the most likely cause in one short sentence, and a summary of at most three short sentences.', facts);
    summary = a?.summary ?? null; for (const c of a?.causes ?? []) if (facts[c.number - 1]) out.push(`${findings.filter((f) => f.bug_id)[c.number - 1].bug_id}: ${c.cause}`);
  }
  const routes = map.routes.filter((r) => r.method === 'POST' && !r.path.includes(':') && r.inputs?.some((i) => i.kind === 'body' && i.schema?.properties)).map((r) => ({ route: r.key, area: r.module, fields: Object.fromEntries(Object.entries(r.inputs.find((i) => i.kind === 'body').schema.properties).slice(0, 12)) })).filter((r) => !refuseIdea({ module: r.area, route: r.route, title: 'form only', field: Object.keys(r.fields)[0], value: 0, expect: 'works' }, map)?.includes('not open')).slice(0, 25);
  const p = await ask('scenarios', IDEAS_SCHEMA, 'Propose at most eight extra input checks at limits (empty, longest, next to the limit, wrong type). "expect" must follow from the given rule of the field: "refused" or "works".', routes);
  const file = inLocal('ideas.json'); const list = read(file, []); let taken = 0; const thrown = [];
  for (const x of p?.ideas ?? []) { const why = refuseIdea(x, map); if (why) { thrown.push(why); continue; } if (list.some((y) => y.route === x.route && y.field === x.field && JSON.stringify(y.value) === JSON.stringify(x.value))) continue; list.push(x); taken++; out.push(`New scenario from the next run on: ${x.title} (${x.route}, ${x.field}, ${x.expect})`); }
  if (taken) writeFileSync(file, JSON.stringify(list.slice(-200), null, 1), { mode: 0o600 });
  return { note: `${standIn ? 'A stand-in for OpenRouter answered, not a real model. ' : ''}${used} of at most ${max} requests were used. ${summary ? `Summary: ${summary}` : 'There was no usable summary.'}${thrown.length ? ` ${thrown.length} proposal(s) were thrown away: ${[...new Set(thrown)].join('; ')}.` : ''}`, ideas: out, used };
}
