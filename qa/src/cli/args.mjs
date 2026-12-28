import { MODULES, MODULE_KEYS } from '../map/modules.mjs';

export class UsageError extends Error {}

export const HELP = `careerways qa   tests your CareerWays app in a private copy and writes a report

  careerways qa                  the complete suite, with stand-ins for outside services
  careerways qa --quick          login, main pages, one journey, all routes without login
  careerways qa --full           the complete suite, then speed (3 times), memory growth
                                 and the real checks that you switched on
  careerways qa --module=resume  one area only (list below)
  careerways qa --regression     only the tests of earlier bugs
  careerways qa --daily          the daily run
  careerways qa --fix            test, report, then repair the bugs that you approved
  careerways qa --report         open the last report
  careerways qa --help           this help

  can be added:
  --headed                       with a visible Chrome
  --headless                     without a visible Chrome (normal)
  --ai                           let free AI models suggest causes and ideas (at most 5 requests)
  --keep                         leave the private copy open to look at it (http://localhost:3900);
                                 the next run closes it and starts a new one
  --stop                         close a private copy that was left open

  careerways qa bugs             the list of bugs (--all: also the finished ones)
  careerways qa bugs QA-0007     one bug with everything known about it
  careerways qa approve QA-0007  allow the repair of this bug
  careerways qa approve QA-0007 --confirm
                                 needed in addition for CRITICAL and security bugs
  careerways qa schedule --time 09:00   run every day at this time
  careerways qa schedule --status | --off

Areas for --module:
${MODULES.map((m) => `  ${m.key.padEnd(14)}${m.name}`).join('\n')}

Your real app, your data and the internet are never touched.
Result: 0 = no open finding, 1 = findings, 2 = could not run, 130 = stopped by you.`;

const FLAGS = ['quick', 'full', 'regression', 'daily', 'fix', 'report', 'headed', 'headless', 'ai', 'keep', 'stop', 'help', 'confirm', 'all', 'off', 'status', 'timer'];
const VALUES = ['module', 'time', 'zone', 'fault', 'only'];

export function parseArgs(argv) {
  const words = []; const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { o.help = true; continue; }
    if (!a.startsWith('--')) { words.push(a); continue; }
    const [k, ...rest] = a.slice(2).split('=');
    if (FLAGS.includes(k)) { if (rest.length) throw new UsageError(`--${k} takes no value.`); o[k] = true; continue; }
    if (!VALUES.includes(k)) throw new UsageError(`I do not know --${k}.`);
    const v = rest.length ? rest.join('=') : argv[++i];
    if (!v || v.startsWith('--')) throw new UsageError(`--${k} needs a value, for example --${k}=${k === 'module' ? 'resume' : k === 'time' ? '09:00' : '…'}`);
    o[k] = v;
  }
  if (words[0] === 'help' || (!words.length && o.help) || (!words.length && !Object.keys(o).length)) return { command: 'help', options: o };
  if (words[0] !== 'qa') throw new UsageError(words.length ? `I do not know "${words[0]}".` : 'The command is "careerways qa".');
  const sub = words[1];
  if (o.help || sub === 'help') return { command: 'help', options: o };
  if (sub === 'bugs') { if (words[2]) bugId(words[2]); return { command: 'bugs', id: words[2]?.toUpperCase(), options: o }; }
  if (sub === 'approve') {
    if (!words[2]) throw new UsageError('Which bug? For example: careerways qa approve QA-0007');
    return { command: 'approve', ids: words.slice(2).map(bugId), options: o };
  }
  if (sub === 'schedule') {
    if (o.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(o.time)) throw new UsageError('The time looks like 09:00 or 18:30.');
    if ([o.time, o.off, o.status].filter(Boolean).length > 1) throw new UsageError('Use only one of --time, --off and --status.');
    return { command: 'schedule', options: o };
  }
  if (sub) throw new UsageError(`I do not know "qa ${sub}".`);
  if (o.module) {
    o.module = o.module.toLowerCase();
    if (!MODULE_KEYS.includes(o.module)) throw new UsageError(`There is no area "${o.module}". Areas: ${MODULE_KEYS.join(', ')}.`);
  }
  if (o.headed && o.headless) throw new UsageError('Use only one of --headed and --headless.');
  const ways = ['quick', 'full', 'regression', 'daily', 'module', 'report', 'stop'].filter((k) => o[k]);
  if (ways.length > 1) throw new UsageError(`Use only one of ${ways.map((k) => `--${k}`).join(' and ')}.`);
  if (o.report) return { command: 'report', options: o };
  if (o.stop) return { command: 'stop', options: o };
  return { command: 'run', profile: ways[0] ?? 'complete', options: o };
}
const bugId = (w) => { if (!/^QA-\d{4,}$/i.test(w)) throw new UsageError(`"${w}" is not a bug number. They look like QA-0007.`); return w.toUpperCase(); };
