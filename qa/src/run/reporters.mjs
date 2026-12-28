/** One form for the results of every test program. Each reporter prints lines "@@QA {…}"; the command reads them while the tests run. */
import { writeSync } from 'node:fs';
export const MARK = '@@QA ';
export const say = (o) => {
  const line = Buffer.from(`${MARK}${JSON.stringify(o)}\n`);
  for (let from = 0; from < line.length;) try { from += writeSync(1, line, from); } catch (e) { if (e.code !== 'EAGAIN') throw e; }
};
const noColour = (s) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');
export const cut = (s, n = 3000) => noColour(s).slice(0, n);
