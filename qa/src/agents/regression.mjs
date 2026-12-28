/** Agent 8: the memory of the QA system. */
import { defineAgent } from './agent.mjs';

export const regression = defineAgent({
  key: 'regression', name: 'Regression Agent', duty: 'Keeps the bug list: bugs that come back, bugs that are gone, unreliable tests, comparison with earlier runs.',
  tools: ['tests.choose', 'bugs.record', 'history.compare', 'history.keep'],
  async run(ctx, { phase, findings }) {
    if (phase === 'plan') return ctx.use('tests.choose')({ folders: ['regression'], existing: () => false });
    if (phase === 'keep') return ctx.use('history.keep')(ctx.input);
    const compared = await ctx.use('history.compare')();
    const r = await ctx.use('bugs.record')(findings);
    return { ...r, compared: compared.compared, unreliable: compared.unreliable, said: `${r.fresh.length} new, ${r.still.length} known, ${r.back.length} came back, ${r.gone.length} gone` };
  },
});
