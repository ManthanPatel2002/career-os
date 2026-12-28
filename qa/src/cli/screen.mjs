/** The ten steps. All numbers are counted: done of planned, passed, failed, skipped, time. In a log file it prints plain lines. */
export const STEPS = ['Repository inspection', 'Environment validation', 'Frontend startup', 'Backend health', 'Database validation', 'Chrome initialization', 'Browser E2E testing', 'API and business logic', 'Integration and security', 'Report generation'];

export const time = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`; };
const COLOUR = { PASS: 32, FAIL: 31, BLOCKED: 33, RUNNING: 36, SKIPPED: 90, PENDING: 90 };

export function createScreen({ out = process.stdout, live = !!out.isTTY && !process.env.NO_COLOR, everyMs = 20_000 } = {}) {
  const steps = STEPS.map((name) => ({ name, state: 'PENDING', planned: 0, done: 0, passed: 0, failed: 0, skipped: 0, flaky: 0, note: '', from: 0, to: 0 }));
  const begun = Date.now();
  let now = ''; let drawn = 0; let timer = null; let lastPlain = Date.now(); let title = 'CAREERWAYS AUTONOMOUS QA';
  const paint = (state) => (live ? `\u001b[${COLOUR[state] ?? 0}m${state}\u001b[0m` : state);
  const counts = (s) => (s.planned || s.done ? `  ${s.done}/${s.planned} · ${s.passed} passed · ${s.failed} failed · ${s.skipped} skipped${s.flaky ? ` · ${s.flaky} unreliable` : ''}` : '');
  const row = (s, i) => `[${i + 1}/10] ${`${s.name} `.padEnd(28, '.')} ${paint(s.state)}${counts(s)}${s.note ? `  ${s.note}` : ''}${s.to ? `  (${time(s.to - s.from)})` : ''}`;
  const width = () => out.columns || 100;
  const fit = (l) => { const plain = l.replace(/\u001b\[\d+m/g, ''); return plain.length < width() ? l : plain.slice(0, width() - 2) + '…'; };
  const draw = () => {
    if (!live) return;
    const lines = [title, '', ...steps.map(row), '', now ? `  now: ${now}` : '', `  time: ${time(Date.now() - begun)}`].map(fit);
    out.write(`${drawn ? `\u001b[${drawn}A` : ''}${lines.map((l) => `\u001b[2K${l}`).join('\n')}\n`);
    drawn = lines.length;
  };
  const plain = (l) => { if (!live) { out.write(`${l}\n`); lastPlain = Date.now(); } };
  return {
    steps,
    open(t) { title = t ?? title; if (live) { draw(); timer = setInterval(draw, 500); timer.unref(); } else { plain(title); plain(''); timer = setInterval(() => { if (Date.now() - lastPlain >= everyMs) steps.forEach((s, i) => s.state === 'RUNNING' && plain(`${row(s, i)}${now ? `  now: ${now}` : ''}`)); }, 1000); timer.unref(); } },
    start(i, note = '') { const s = steps[i - 1]; if (s.state === 'RUNNING') return; s.state = 'RUNNING'; s.from ||= Date.now(); s.note = note; plain(row(s, i - 1)); draw(); },
    note(i, note) { steps[i - 1].note = note; draw(); },
    now(t) { now = t; },
    plan(i, n) { steps[i - 1].planned += n; },
    count(i, status) { const s = steps[i - 1]; s.done++; s[status === 'failed' ? 'failed' : status === 'skipped' ? 'skipped' : 'passed']++; if (status === 'flaky') s.flaky++; if (s.done > s.planned) s.planned = s.done; },
    end(i, state, note) { const s = steps[i - 1]; s.state = state; s.from ||= Date.now(); s.to = Date.now(); if (note !== undefined) s.note = note; plain(row(s, i - 1)); draw(); },
    close() { if (timer) clearInterval(timer); timer = null; now = ''; draw(); drawn = 0; },
    print(t = '') { out.write(`${t}\n`); drawn = 0; },
    elapsed: () => Date.now() - begun,
  };
}
