import { relative } from 'node:path';
import { cut, say } from './reporters.mjs';

const root = process.env.QA_ROOT ?? process.cwd();
/** Notes that a test leaves for the report: test.info().annotations with a type "qa:…". */
const notes = (list) => Object.fromEntries(list.filter((a) => a.type.startsWith('qa:')).map((a) => { let v = a.description; try { v = JSON.parse(v); } catch { /* plain text */ } return [a.type.slice(3), v]; }));
/** The named steps of a test, up to the one that failed: they are the way to see the fault again. */
const stepsOf = (list, out = []) => { for (const s of list) { if (s.category !== 'test.step') continue; out.push(s.error ? `${s.title}  ← here` : s.title); if (s.steps?.length && s.error) stepsOf(s.steps, out); } return out; };
/** The file of the test itself. A test made by a helper, such as a rule, would otherwise name the helper. */
const fileOf = (test) => { for (let s = test.parent; s; s = s.parent) if (s.type === 'file') return s.location?.file ?? test.location.file; return test.location.file; };
export default class {
  onBegin(_c, suite) { say({ t: 'plan', n: suite.allTests().length }); }
  onTestBegin(test) { say({ t: 'now', title: test.titlePath().slice(3).join(' > '), tags: test.tags }); }
  onError(e) { say({ t: 'broken', error: cut(e.stack ?? e.message) }); }
  onTestEnd(test, result) {
    const last = result.status === test.expectedStatus || result.status === 'skipped' || result.retry >= test.retries;
    if (!last) return;
    const first = test.results[0];
    // Requests at the same moment: a fault shows only now and then. Passing the second time proves nothing.
    const race = result.retry > 0 && test.results.find((r) => r.status === 'failed' && r.annotations?.some((a) => a.type === 'moment'));
    const ok = result.status === test.expectedStatus && !race;
    // Picture, trace and video belong to the same try as the error text.
    const tries = test.results.filter((r) => r.status !== 'passed'); if (!ok) tries.reverse();
    const files = tries.flatMap((r) => r.attachments.filter((a) => a.path).map((a) => ({ name: a.name, path: a.path, type: a.contentType })));
    say({
      t: 'result', project: test.parent.project()?.name, file: relative(root, fileOf(test)), line: fileOf(test) === test.location.file ? test.location.line : undefined, title: test.titlePath().slice(3).join(' > '), tags: test.tags,
      status: result.status === 'skipped' ? 'skipped' : ok ? (result.retry ? 'flaky' : 'passed') : 'failed', ms: result.duration, tries: result.retry + 1,
      error: ok && !result.retry ? undefined : cut((ok ? first : race || result).errors.map((e) => e.stack ?? e.message ?? e.value).join('\n\n')),
      steps: ok ? undefined : stepsOf((race || result).steps),
      why: result.status === 'skipped' ? test.annotations.find((a) => a.type === 'skip')?.description : undefined,
      notes: notes([...test.annotations, ...result.annotations ?? []]), files: files.length ? files : undefined,
    });
  }
}
