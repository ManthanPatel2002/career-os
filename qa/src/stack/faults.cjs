// Ten faults that the test of the QA system builds into the private copy (scripts/self-test.mjs). The code of the app is not changed:
// the text of one file is changed while the program loads it. Loaded only with QA_FAULT, which the command refuses outside of that test.
const { readFileSync, writeSync } = require('node:fs');
const Module = require('node:module');
const all = require('./faults.json');

const names = process.env.QA_FAULT === 'all' ? Object.keys(all) : (process.env.QA_FAULT ?? '').split(',').filter(Boolean);
const unknown = names.find((n) => !all[n]);
if (unknown) throw new Error(`There is no built-in fault "${unknown}". Known: ${Object.keys(all).join(', ')}`);
const website = process.env.QA_PART === 'website';
const files = names.map((n) => ({ name: n, ...all[n] })).filter((f) => f.file);

if (!website && files.length) {
  const load = Module._extensions['.js'];
  Module._extensions['.js'] = function (module, path) {
    const mine = files.filter((f) => path.replaceAll('\\', '/').endsWith(f.file));
    if (!mine.length) return load(module, path);
    let text = readFileSync(path, 'utf8');
    for (const f of mine) {
      if (text.split(f.from).length !== 2) throw new Error(`The built-in fault "${f.name}" does not fit any more: its place in ${f.file} has changed. Correct qa/src/stack/faults.json.`);
      text = text.replace(f.from, () => f.to);
      writeSync(2, `built-in fault: ${f.name}\n`);
    }
    module._compile(text, path);
  };
}
if (website) {
  const http = require('node:http');
  const pages = new Map(names.map((n) => all[n]).filter((f) => f.page).map((f) => [f.page, f.script]));
  const emit = http.Server.prototype.emit;
  if (pages.size) http.Server.prototype.emit = function (event, req, res, ...rest) {
    const script = event === 'request' && !req.headers.rsc && pages.get(req.url.split('?')[0]);
    if (script) {
      delete req.headers['accept-encoding'];
      const set = res.setHeader; res.setHeader = function (k, v) { return /^content-length$/i.test(k) ? this : set.call(this, k, v); }; // the page gets longer
      const end = res.end;
      res.end = function (chunk, ...x) { if (/html/.test(String(res.getHeader('content-type')))) { if (chunk && typeof chunk !== 'function') res.write(chunk); return end.call(res, `<script>${script}</script>`); } return end.call(res, chunk, ...x); };
    }
    return emit.call(this, event, req, res, ...rest);
  };
}
