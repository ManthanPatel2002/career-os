import { relative } from 'node:path';
import { cut, say } from './reporters.mjs';

const root = process.env.QA_ROOT ?? process.cwd();
export default class {
  onTestModuleCollected(m) { say({ t: 'plan', n: [...m.children.allTests()].length }); }
  onTestCaseReady(c) { say({ t: 'now', title: c.fullName }); }
  onTestCaseResult(c) {
    const r = c.result();
    const d = c.diagnostic();
    say({ t: 'result', file: relative(root, c.module.moduleId), title: c.fullName, status: r.state === 'passed' ? 'passed' : r.state === 'skipped' ? 'skipped' : 'failed', ms: Math.round(d?.duration ?? 0), error: r.errors?.length ? cut(r.errors.map((e) => `${e.message}\n${e.stack ?? ''}${e.diff ? `\n${e.diff}` : ''}`).join('\n')) : undefined });
  }
  onTestModuleEnd(m) {
    const e = m.errors();
    if (e.length) say({ t: 'result', file: relative(root, m.moduleId), title: '(the file itself)', status: 'failed', ms: 0, error: cut(e.map((x) => x.stack ?? x.message).join('\n')) });
  }
}
