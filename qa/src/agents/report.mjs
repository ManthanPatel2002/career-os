/** Agent 9: writes the report. All its numbers are handed to it, it makes none. */
import { defineAgent } from './agent.mjs';
export const report = defineAgent({
  key: 'report', name: 'Report Agent', duty: 'Summary, details, bug list, pictures and traces. Writes only what was counted.',
  tools: ['report.write'],
  async run(ctx, { data }) { const dir = await ctx.use('report.write')(data); return { dir, said: dir }; },
});
