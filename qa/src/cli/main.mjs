import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPORTS, ROOT } from '../paths.mjs';
import { settings as readSettings } from '../settings.mjs';
import { KINDS, SEVERITIES } from '../report/findings.mjs';
import { isOpen, isSecurity, loadBugs, move, saveBugs, sorted } from '../report/bugs.mjs';
import { endAll, run as sh } from '../stack/processes.mjs';
import { LockError } from '../stack/locks.mjs';
import { HELP, UsageError, parseArgs } from './args.mjs';
import { BusyError, takeLock } from './lock.mjs';
import { createScreen, time } from './screen.mjs';

const say = (t = '') => process.stdout.write(`${t}\n`);
const fail = (t) => process.stderr.write(`${t}\n`);

export async function main(argv) {
  let a;
  try { a = parseArgs(argv); } catch (e) { if (!(e instanceof UsageError)) throw e; fail(`${e.message}\nHelp: careerways qa --help`); process.exitCode = 2; return; }
  try { process.exitCode = await COMMANDS[a.command](a); } catch (e) {
    if (e instanceof BusyError || e instanceof LockError) fail(e instanceof LockError ? `Refused to start: ${e.message}` : e.message);
    else fail(`The QA system could not go on: ${process.env.QA_DEBUG ? e.stack : e.message}`);
    await endAll();
    process.exitCode = 2;
  }
}

const COMMANDS = {
  async help() { say(HELP); return 0; },
  async run(a) {
    const settings = readSettings();
    if (a.options.fault && !process.env.QA_LOCAL_DIR) throw new Error('A built-in fault is only for the test of the QA system itself (qa/scripts/self-test.mjs).');
    if (a.options.headed && process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) { fail('A visible Chrome needs a screen, and this terminal has none. Without --headed it works everywhere.'); return 2; }
    try { takeLock(a.profile); } catch (e) { if (a.options.timer && e instanceof BusyError) (await import('../daily/daily.mjs')).note('not done', 'Another QA run was working at that time.'); throw e; }
    if (a.options.daily) { const d = await (await import('../daily/daily.mjs')).beforeDaily({ settings, timer: !!a.options.timer, say }); if (d.stop) return d.code; }
    // When memory runs out, the system shall end a program of this run, never one of your own.
    try { writeFileSync('/proc/self/oom_score_adj', '600'); } catch { /* another system */ }
    const stopper = new AbortController();
    let asked = 0;
    const onSignal = () => {
      asked++;
      if (asked > 1) { fail('Stopping at once.'); process.exit(130); }
      stopper.abort();
      fail('\nStopping. I close everything that this run started.');
      void endAll();
    };
    process.on('SIGINT', onSignal); process.on('SIGTERM', onSignal); process.on('SIGHUP', onSignal);
    const screen = createScreen();
    screen.open();
    let r;
    try {
      const { qaRun } = await import('./run.mjs');
      r = await qaRun({ profile: a.profile, options: a.options, settings, screen, signal: stopper.signal });
    } catch (e) {
      screen.close();
      await endAll();
      if (stopper.signal.aborted) { fail('Stopped by you. Nothing is left running.'); return 130; }
      throw e;
    }
    screen.close();
    await endAll();
    summary(screen, r);
    if (a.options.daily) await (await import('../daily/daily.mjs')).afterDaily({ settings, result: r });
    if (r.stopped) { screen.print('Stopped by you. Nothing is left running.'); return 130; }
    const code = r.status.word === 'BLOCKED' || r.status.word === 'INCOMPLETE' ? 2 : r.findings.some((f) => f.bug_id && f.severity !== 'INFORMATIONAL') ? 1 : 0;
    if (a.options.fix) { process.off('SIGINT', onSignal); process.off('SIGTERM', onSignal); process.off('SIGHUP', onSignal); return (await import('../agents/developer.mjs')).fixApproved({ settings, say, base: r }); }
    return code;
  },
  async stop() {
    const settings = readSettings(); takeLock('stop');
    say((await (await import('../stack/copy.mjs')).stopLeftover({ settings })) ? 'The private copy is closed.' : 'No private copy was left open.');
    return 0;
  },
  async report() {
    const f = (await import('../report/write.mjs')).latestReport();
    if (!f || !existsSync(f)) { fail('There is no report yet. Start with: careerways qa'); return 2; }
    const real = join(REPORTS, 'latest', 'index.html');
    say(readFileSync(join(REPORTS, 'latest', 'summary.md'), 'utf8').split('\n## Areas')[0].trim());
    say(`\nThe complete report: ${f}`);
    if (process.stdout.isTTY || process.env.QA_OPEN) {
      const opener = process.env.QA_OPEN ?? (process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open');
      const r = await sh(opener, [real], { timeout: 15_000 });
      if (r.code) say('It could not be opened by itself. Open the file above in Chrome.');
    }
    return 0;
  },
  async bugs(a) {
    const list = loadBugs();
    if (a.id) {
      const b = list.bugs[a.id];
      if (!b) { fail(`There is no bug ${a.id}.`); return 2; }
      say(`${b.bug_id}  ${b.severity}  ${b.status}\n${b.title}\n`);
      for (const [k, v] of [['Kind', KINDS[b.kind]], ['Area', b.module ?? 'general'], ['Route', b.endpoint], ['Expected', b.expected], ['Happened', b.actual], ['Test', b.test && `${b.test.file}: ${b.test.title}`], ['Look at', b.suspected_files?.join(', ')], ['Cause', b.verified_root_cause ?? (b.suspected_cause && `suspected: ${b.suspected_cause}`) ?? 'not known yet'], ['First seen', b.first_seen?.slice(0, 16)], ['Last seen', b.last_seen?.slice(0, 16)], ['Seen in', `${b.times} run(s)`], ['Repair', b.repair?.branch && `branch ${b.repair.branch}`]]) if (v) say(`${`${k}:`.padEnd(12)}${v}`);
      if (b.steps?.length) say(`\nSteps:\n${b.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`);
      if (b.repair_plan) say(`\nRepair plan:\n  Cause: ${b.repair_plan.root_cause}\n${b.repair_plan.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}\n  Files: ${b.repair_plan.files.join(', ')}\n  Risk: ${b.repair_plan.risk}`);
      if (b.fix) say(`\nRepaired on the branch ${b.fix.branch}. Look: git diff HEAD...${b.fix.branch}`);
      say(`\nHistory:\n${b.history.map((h) => `  ${h.at.slice(0, 16).replace('T', ' ')}  ${h.from ? `${h.from} → ` : ''}${h.to}  (${h.by}${h.why ? `: ${h.why}` : ''})`).join('\n')}`);
      return 0;
    }
    const show = sorted(list).filter((b) => a.options.all || isOpen(b));
    if (!show.length) { say(a.options.all ? 'The bug list is empty.' : 'No open bug.'); return 0; }
    for (const b of show) say(`${b.bug_id}  ${b.severity.padEnd(13)} ${b.status.padEnd(12)} ${(b.module ?? 'general').padEnd(13)} ${b.title}`);
    say(`\n${show.length} bug(s)${a.options.all ? '' : '. Finished ones too: --all'}. Details: careerways qa bugs ${show[0].bug_id}`);
    return 0;
  },
  async approve(a) {
    takeLock('approve');
    const list = loadBugs(); let bad = 0;
    for (const id of a.ids) {
      const b = list.bugs[id];
      if (!b) { fail(`${id}: there is no such bug.`); bad++; continue; }
      if (b.kind === 'suspected_bug') { fail(`${id}: this is only a suspicion. It must be confirmed by a second run first.`); bad++; continue; }
      if (b.status === 'APPROVED' && !(isSecurity(b) && a.options.confirm && !b.confirmed)) { say(`${id} is approved already.`); continue; }
      if (isSecurity(b) && a.options.confirm) {
        if (!b.repair_plan) { fail(`${id}: there is no repair plan yet. Approve it first without --confirm, then start: careerways qa --fix`); bad++; continue; }
        b.confirmed = new Date().toISOString();
      }
      try { if (b.status === 'NEW') move(b, 'TRIAGED', { by: 'you' }); move(b, 'APPROVED', { by: 'you', why: a.options.confirm ? 'plan confirmed' : 'approved' }); } catch (e) { fail(e.message); bad++; continue; }
      say(`${id} is approved: ${b.title}`);
      if (isSecurity(b) && !b.confirmed) say(`  It is a ${b.severity === 'CRITICAL' ? 'CRITICAL' : 'security'} bug. "careerways qa --fix" will first only write a repair plan. The repair starts after you confirmed the plan with: careerways qa approve ${id} --confirm`);
    }
    saveBugs(list);
    if (!bad) say('Start the repair with: careerways qa --fix');
    return bad ? 2 : 0;
  },
  async schedule(a) { return (await import('../daily/schedule.mjs')).schedule({ options: a.options, settings: readSettings(), say, fail }); },
};

function summary(screen, r) {
  const p = (t) => screen.print(t); const T = r.totals;
  p(''); p(r.stopped ? 'CAREERWAYS QA STOPPED' : 'CAREERWAYS QA COMPLETED'); p('');
  p(`Result:   ${r.status.word}. ${r.status.text}`);
  p(`Tests:    ${T.total} · ${T.passed} passed · ${T.failed} failed · ${T.skipped} skipped · ${T.flaky} unreliable`);
  p(`Bugs:     ${SEVERITIES.map((s) => `${s.toLowerCase()} ${r.bySeverity[s]}`).join(' · ')}`);
  if (r.coverage) p(`Covered:  ${r.coverage.routes.withSuccess} of ${r.coverage.routes.all} routes with success · ${r.coverage.pages.opened} of ${r.coverage.pages.all} pages opened`);
  if (r.compared?.with) p(`Compared: ${r.compared.newlyFailed.length} newly failed · ${r.compared.repaired.length} repaired · ${r.compared.stillFailed.length} still failing`);
  p(`Time:     ${time(r.ms)}`);
  p(`Tested:   ${r.source?.label ?? 'nothing'}${r.source && !r.source.same ? '. WARNING: not the same version as the code in this folder' : ''}`);
  for (const b of r.blocked) p(`BLOCKED:  ${b.what}. ${b.why}`);
  for (const f of r.findings.filter((x) => x.bug_id && x.severity !== 'INFORMATIONAL').slice(0, 12)) p(`  ${f.bug_id}  ${f.severity}  ${f.title}`);
  p(''); p(`Report:   ${join(r.dir, 'index.html')}`); p(`          (folder ${relative(ROOT, r.dir)}, or: careerways qa --report)`);
}
