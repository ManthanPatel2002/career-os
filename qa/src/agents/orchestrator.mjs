/** Agent 1: understands the wanted run, prepares the copy, gives work to the others, collects, compares, reports. */
import { existsSync } from 'node:fs';
import { defineAgent, runAgent } from './agent.mjs';
import { codebase } from './codebase.mjs';
import { api, browser, connections, rules, security } from './specialists.mjs';
import { regression } from './regression.mjs';
import { report } from './report.mjs';
import { totalsOf } from '../report/compare.mjs';
import { findingsOf, group } from '../report/findings.mjs';

export const SPECIALISTS = [browser, api, rules, connections, security, regression];

export const orchestrator = defineAgent({
  key: 'orchestrator', name: 'Orchestrator', duty: 'Reads the command, plans the run, starts the other agents, avoids double work, collects the results.',
  tools: ['plan.make', 'computer.look', 'source.prepare', 'services.start', 'copy.start', 'copy.check', 'copy.stop', 'chrome.check', 'tests.jobs', 'tests.run', 'facts.read', 'coverage.count', 'ai.ideas'],
  async run(ctx) {
    const { screen, options, settings } = ctx;
    const blocked = []; const facts = {}; let findings = []; let results = []; let broken = []; let ran = [];
    const agents = [];
    const work = async (agent, input) => { const out = await runAgent(agent, ctx, { ...input, key: agent.key }); if (out?.said) { const i = agents.findIndex((a) => a.key === agent.key); const row = { key: agent.key, name: agent.name, duty: agent.duty, said: out.said }; if (i >= 0) agents[i] = row; else agents.push(row); } return out; };
    const block = (what, why, ...steps) => { blocked.push({ what, why }); for (const s of steps) if (!['BLOCKED', 'PASS'].includes(screen.steps[s - 1].state)) screen.end(s, 'BLOCKED', why.slice(0, 90)); };
    const stopIf = () => { if (ctx.signal.aborted) throw Object.assign(new Error('stopped'), { stopped: true }); };

    // 1 the code
    screen.start(1);
    const known = await work(codebase, {});
    findings.push(...known.findings);
    const map = known.map;
    screen.end(1, 'PASS', known.said);
    const plan = await ctx.use('plan.make')(known.modules);
    stopIf();

    // 2 the computer
    screen.start(2);
    const computer = await ctx.use('computer.look')();
    const low = computer.memory.freeMb < settings.memory.neededMb;
    if (low) { block('Everything', `Only ${computer.memory.freeMb} MB memory is free, ${settings.memory.neededMb} MB are needed. Close some programs and try again.`, 2, 3, 4, 5, 6, 7, 8, 9); return end('memory'); }
    if (computer.diskFreeMb !== null && computer.diskFreeMb < 1500) { block('Everything', `Only ${computer.diskFreeMb} MB disk space is free, 1500 MB are needed.`, 2, 3, 4, 5, 6, 7, 8, 9); return end('disk'); }
    if (!computer.docker) block('Everything that needs the private copy', 'Docker does not answer. Start Docker, then try again.', 3, 4, 5);
    if (!computer.browser) block('Pages in Chrome', 'No Chrome was found. Install Google Chrome.', 6, 7);
    screen.end(2, computer.docker && computer.browser ? 'PASS' : 'BLOCKED', `Node ${computer.node}, ${computer.memory.freeMb} MB free`);
    stopIf();

    // 3 to 5 the private copy
    let copy = null; let source = null; let services = null;
    if (computer.docker) {
      try {
        source = await ctx.use('source.prepare')();
        services = await ctx.use('services.start')();
        stopIf();
        if (plan.needsCopy) { screen.start(3); screen.start(4); copy = await ctx.use('copy.start')({ source, services }); }
        const h = await ctx.use('copy.check')({ copy, services });
        screen.end(5, h.database ? 'PASS' : 'FAIL', h.databaseText);
        screen.end(4, !copy ? 'SKIPPED' : h.server ? 'PASS' : 'FAIL', copy ? h.serverText : 'not needed for this run');
        screen.end(3, !copy ? 'SKIPPED' : h.website ? 'PASS' : 'FAIL', copy ? h.websiteText : 'not needed for this run');
        facts.memory = { start: copy?.memory() };
      } catch (e) {
        if (e.stopped || ctx.signal.aborted) throw Object.assign(e, { stopped: true });
        ctx.log(`the copy did not start: ${e.message}`);
        block('Everything that needs the private copy', e.message.split('\n')[0], 3, 4, 5);
        broken.push({ suite: 'private copy', step: 3, why: e.message.slice(0, 300), tail: e.message });
        copy = null;
      }
    }
    stopIf();

    // 6 Chrome
    let chrome = null;
    if (computer.browser && copy) {
      screen.start(6);
      try { chrome = await ctx.use('chrome.check')({ copy, browser: computer.browser }); screen.end(6, 'PASS', chrome.text); } catch (e) { block('Pages in Chrome', `Chrome did not start: ${e.message.split('\n')[0]}`, 6, 7); broken.push({ suite: 'Chrome', step: 6, why: e.message.slice(0, 300), tail: e.message }); }
    } else if (computer.browser) { chrome = { text: computer.browser.version }; screen.end(6, copy || !plan.needsCopy ? 'PASS' : 'BLOCKED', computer.browser.version); }

    // 7 to 9 the specialists plan, one queue does the work, the specialists look at what came back
    const wishes = [];
    for (const a of SPECIALISTS) wishes.push({ agent: a.key, ...(await work(a, { phase: 'plan' })) });
    const jobs = await ctx.use('tests.jobs')({ plan, wishes, copy, source, services, computer, chrome, map });
    if (jobs.length) {
      const r = await ctx.use('tests.run')(jobs);
      results = r.results; broken.push(...r.broken); ran = r.ran; if (r.lost) block('The rest of the tests', r.lost); facts.parallel = r.parallel;
    }
    for (const s of [7, 8, 9]) { const x = screen.steps[s - 1]; if (x.state === 'BLOCKED') continue; const bad = broken.some((b) => b.step === s); screen.end(s, ctx.signal.aborted ? 'SKIPPED' : x.failed || bad ? 'FAIL' : x.done ? 'PASS' : 'SKIPPED', x.done ? '' : 'nothing to do in this run'); }
    if (copy) facts.memory = { ...facts.memory, end: copy.memory() };
    Object.assign(facts, await ctx.use('facts.read')({ copy, services, results }));
    findings.push(...facts.findings); delete facts.findings;
    findings.push(...findingsOf(results, { broken, source, map }));
    const reviews = {};
    for (const a of SPECIALISTS.filter((x) => x !== regression)) { reviews[a.key] = await work(a, { phase: 'review', results }); findings.push(...reviews[a.key].findings); Object.assign(facts, reviews[a.key].facts); }
    return end();

    async function end(reason) {
      if (!ctx.signal.aborted) screen.start(10); else screen.steps[9].state = 'RUNNING';
      findings = group(findings);
      const cover = facts.requests ? await ctx.use('coverage.count')({ map, requests: facts.requests, results, pages: facts.pages ?? [], plan }) : null;
      const done = await work(regression, { phase: 'review', findings, results, plan });
      facts.unreliable = done.unreliable;
      if (options.ai && done.findings.length) facts.ai = await ctx.use('ai.ideas')(done.findings).catch((e) => ({ note: `AI was not used: ${e.message}`, ideas: [] }));
      const data = {
        id: ctx.id, at: ctx.at, profile: plan?.profile ?? ctx.profile, profileName: plan?.name ?? ctx.profile, scope: plan?.scope ?? null, scopeNames: plan?.scope ?? [], ms: screen.elapsed(), stopped: ctx.signal.aborted, commit: computer.commit, computer, source, yours: ctx.yours(),
        results, totals: totalsOf(results), findings: done.findings, blocked, facts, coverage: cover, compared: done.compared, questions: ctx.questions, steps: screen.steps, jobs: ran, agents, reason, changes: { fresh: done.fresh, back: done.back, gone: done.gone },
      };
      screen.steps[9].state = 'PASS'; screen.steps[9].to = Date.now();
      await work(report, { data });
      if (results.length) await work(regression, { phase: 'keep', data });
      if (existsSync(ctx.dir)) screen.end(10, 'PASS');
      return { ...data, said: `${data.totals.total} tests, ${data.totals.failed} failed` };
    }
  },
});
