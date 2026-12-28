// The internet guard. Loaded in front of the server, the worker, the website and every existing test (NODE_OPTIONS=--require).
// It refuses each connection and each name lookup that leaves this computer, and writes the attempt down.
// It works on sockets, below fetch, so no library gets around it. It also keeps the file .env (real keys) from being read.
const { appendFileSync, mkdirSync } = require('node:fs');
const dgram = require('node:dgram');
const dns = require('node:dns');
const net = require('node:net');
const { syncBuiltinESMExports } = require('node:module');
const { dirname } = require('node:path');

const LOG = process.env.QA_GUARD_LOG;
/** Names of the stand-in world. A lookup gets an invented public address; the connection itself is still refused. */
const NAMES = () => (process.env.QA_WORLD_NAMES ?? '').split(',').filter(Boolean);
const note = (what, target) => {
  const from = (new Error().stack ?? '').split('\n').slice(3).find((l) => !l.includes('node:') && !l.includes('guard.cjs'))?.trim() ?? '';
  const line = `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, part: process.env.QA_PART ?? 'test', what, target: String(target).slice(0, 200), from: from.slice(0, 300) })}\n`;
  if (!LOG) return;
  try { mkdirSync(dirname(LOG), { recursive: true }); appendFileSync(LOG, line); } catch { /* the run is over */ }
};
const local = (host) => {
  if (host === undefined || host === null || host === '') return true;
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '').replace(/^::ffff:/, '');
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '::' || h === '0.0.0.0' || (net.isIP(h) === 4 && h.startsWith('127.'));
};
const refused = (host) => Object.assign(new Error(`QA internet guard: ${host} is outside this computer`), { code: 'ECONNREFUSED', syscall: 'connect', address: String(host) });
const unknown = (host) => Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND', errno: -3008, syscall: 'getaddrinfo', hostname: String(host) });

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  // net.connect hands over an array [options, callback] that was sorted before.
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = first && typeof first === 'object' ? (first.path ? null : first.host) : typeof args[1] === 'string' ? args[1] : null;
  if (!local(host)) {
    note('connection', `${host}:${first?.port ?? first}`);
    process.nextTick(() => this.destroy(refused(host)));
    return this;
  }
  return connect.apply(this, args);
};

const lookup = dns.lookup;
const invented = (host) => (NAMES().includes(String(host).toLowerCase()) ? { address: '203.0.113.10', family: 4 } : null);
dns.lookup = function (host, options, callback) {
  const cb = typeof options === 'function' ? options : callback;
  const o = typeof options === 'object' && options ? options : {};
  if (local(host) || net.isIP(String(host))) return lookup.call(dns, host, options, callback);
  const a = invented(host);
  if (a) return process.nextTick(() => (o.all ? cb(null, [a]) : cb(null, a.address, a.family)));
  note('name lookup', host);
  process.nextTick(() => cb(unknown(host)));
};
const plookup = dns.promises.lookup;
dns.promises.lookup = async function (host, options) {
  if (local(host) || net.isIP(String(host))) return plookup.call(dns.promises, host, options);
  const a = invented(host);
  if (a) return options?.all ? [a] : a;
  note('name lookup', host);
  throw unknown(host);
};
for (const where of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype])
  for (const name of Object.getOwnPropertyNames(where)) {
    if (!/^(resolve|reverse)/.test(name) || typeof where[name] !== 'function') continue;
    where[name] = function (host, ...rest) {
      note('name lookup', host);
      const cb = rest.at(-1);
      if (typeof cb === 'function') return void process.nextTick(() => cb(unknown(host)));
      return Promise.reject(unknown(host));
    };
  }
for (const name of ['send', 'connect']) {
  const real = dgram.Socket.prototype[name];
  dgram.Socket.prototype[name] = function (...args) {
    const host = args.find((a) => typeof a === 'string' && (net.isIP(a) || a.includes('.')));
    if (host && !local(host)) { note('datagram', host); throw refused(host); }
    return real.apply(this, args);
  };
}

// The server reads .env by itself. In the QA copy and in the tests that file is never opened.
process.loadEnvFile = () => {};
syncBuiltinESMExports();
