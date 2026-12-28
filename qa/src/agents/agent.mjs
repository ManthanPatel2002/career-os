/**
 * The pattern of the 27 agents of the app, used for the QA agents: a name, one duty, a fixed list of tools, a log.
 * An agent can only do what its list allows. A tool that is not on the list is refused, and the attempt is written down.
 */
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

export class ToolRefused extends Error {}
export const AGENTS = [];
export function defineAgent(a) {
  for (const k of ['key', 'name', 'duty', 'tools', 'run']) if (!a[k]) throw new Error(`Agent without "${k}"`);
  AGENTS.push(a);
  return a;
}

const short = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? null) ?? ''; return s.length > 300 ? `${s.slice(0, 300)}…` : s; };
/** Lets an agent do its work. Returns what it gives back; the log gets start, tools, end and result in numbers. */
export async function runAgent(agent, run, input = {}) {
  const say = (o) => { if (run.dir) appendFileSync(join(run.dir, 'agents.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), agent: agent.key, ...o })}\n`); };
  const from = Date.now();
  const ctx = {
    ...run, input,
    use(name) {
      if (!agent.tools.includes(name)) { say({ event: 'refused', tool: name }); throw new ToolRefused(`${agent.name} may not use "${name}".`); }
      const tool = run.tools[name];
      if (!tool) throw new Error(`There is no tool "${name}".`);
      return async (...args) => {
        const t = Date.now();
        try { const r = await tool(...args); say({ event: 'tool', tool: name, ms: Date.now() - t }); return r; } catch (e) { say({ event: 'tool failed', tool: name, ms: Date.now() - t, why: short(e.message) }); throw e; }
      };
    },
    log: (text) => { say({ event: 'note', text: short(text) }); run.log?.(`${agent.name}: ${short(text)}`); },
  };
  say({ event: 'start', duty: agent.duty, input: short(Object.keys(input)) });
  try {
    const out = await agent.run(ctx, input);
    say({ event: 'end', ms: Date.now() - from, result: short(out?.said ?? 'done') });
    return out;
  } catch (e) { say({ event: 'failed', ms: Date.now() - from, why: short(e.message) }); throw e; }
}
