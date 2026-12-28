/** Agent 2: reads the code and builds the project map. Again only when the code changed. */
import { defineAgent } from './agent.mjs';
import { modulesOfSource } from '../map/modules.mjs';

export const codebase = defineAgent({
  key: 'codebase', name: 'Codebase Agent', duty: 'Builds the project map from the code: pages, routes, input rules, collections, schedules, sources, open markers, buttons without a server part, routes without a page.',
  tools: ['map.build', 'git.changes'],
  async run(ctx) {
    const map = await ctx.use('map.build')();
    const changed = await ctx.use('git.changes')();
    const modules = [...new Set(changed.files.flatMap(modulesOfSource))];
    const findings = [];
    for (const l of map.lost) if (!l.file.endsWith('lib/api.ts')) findings.push({ kind: 'incomplete_functionality', severity: 'MEDIUM', module: null, title: `${l.file.split('/').pop()} asks for ${l.address}, which the server does not have`, expected: 'Every address that a page asks for exists on the server.', actual: `No route fits ${l.address} (${l.file}:${l.line}).`, steps: [`Open ${l.file}, line ${l.line}`], suspected_files: [l.file], endpoint: l.address, fingerprint: `lost:${l.file}:${l.address}` });
    for (const m of map.markers) findings.push({ kind: 'incomplete_functionality', severity: 'INFORMATIONAL', module: modulesOfSource(m.file)[0] ?? null, title: `Open marker in ${m.file}`, expected: 'No unfinished places in the code.', actual: m.text, steps: [`Open ${m.file}, line ${m.line}`], suspected_files: [m.file], fingerprint: `marker:${m.file}:${m.text}` });
    for (const r of map.routes) {
      if (!r.module) findings.push({ kind: 'incomplete_functionality', severity: 'INFORMATIONAL', module: null, title: `${r.key} belongs to no area of the QA system`, expected: 'Every route has an area.', actual: 'Add it to qa/src/map/modules.mjs.', steps: [], suspected_files: [r.file], endpoint: r.key, fingerprint: `area:${r.key}` });
      if (!r.web.length && !r.others.length && !r.without) findings.push({ kind: 'requirement_ambiguity', severity: 'INFORMATIONAL', module: r.module, title: `No page uses ${r.key}`, expected: 'A route is used by a page, or it is written down why not.', actual: 'Neither is the case. Is it finished?', steps: [], suspected_files: [r.file], endpoint: r.key, fingerprint: `unused:${r.key}` });
    }
    return { map, changed, modules, findings, said: `${map.routes.length} routes, ${map.pages.length} pages, ${map.collections.length} collections${map.reused ? ' (unchanged since the last run)' : ''}` };
  },
});
