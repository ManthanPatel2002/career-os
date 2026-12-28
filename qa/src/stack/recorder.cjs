// Writes down every request a CareerOS server answers: method, address, status, milliseconds. The app is not changed.
// Loaded with NODE_OPTIONS=--require. QA_RECORD_DIR says where; each process writes its own file.
// Only the path is kept. Query values, bodies, headers and cookies are never written.
const { appendFileSync, mkdirSync } = require('node:fs');
const http = require('node:http');
const { join } = require('node:path');

const dir = process.env.QA_RECORD_DIR;
// The website passes requests on to the server. Counting there too would count everything twice.
const isWebsite = Boolean(process.env.API_INTERNAL_URL) && !process.env.API_PORT;

if (dir && !isWebsite) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${process.env.QA_RECORD_SUITE ?? 'run'}-${process.pid}.jsonl`);
  // One line at once: a server that is stopped has no time left to empty a buffer.
  const keep = (x) => { try { appendFileSync(file, `${JSON.stringify(x)}\n`); } catch { /* the folder was removed: the run is over */ } };
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (event, req, res, ...rest) {
    if (event === 'request' && req?.url?.startsWith('/api/')) {
      const from = process.hrtime.bigint();
      const path = (req.originalUrl ?? req.url).split('?')[0];
      const method = req.method;
      res.once('close', () => {
        keep({ t: Date.now(), m: method, p: path, s: res.statusCode, ms: Math.round(Number(process.hrtime.bigint() - from) / 1e4) / 100, done: res.writableFinished, ...(req.headers['sec-fetch-mode'] ? { b: 1 } : {}) }); // b: asked by a page in the browser
      });
    }
    return emit.call(this, event, req, res, ...rest);
  };
}
