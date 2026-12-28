/**
 * The four locks. The QA system refuses to start with your database, your ports, a database name that is not its own,
 * or real keys in the copy. They are checked before anything starts, and again by every test that empties something.
 */
export class LockError extends Error {
  constructor(lock, message) { super(message); this.name = 'LockError'; this.lock = lock; }
}

/** Ports of the real app, and the ones other programs normally use. The QA system never connects to them. */
export const FORBIDDEN_PORTS = [3000, 4000, 27017, 27018, 6379];
export const DB_PREFIX = 'careerways_qa_';
/** The existing tests make their own database names out of these. They may be used only on the QA database server. */
const TEST_DB = /^careeros_(\w+_)?e2e(_\w+)?$/;

const parse = (uri, what) => {
  let u;
  try { u = new URL(uri); } catch { throw new LockError(what, `This address cannot be read: ${what}`); }
  return u;
};
const isLocal = (h) => ['127.0.0.1', 'localhost', '[::1]'].includes(h);

/** Lock 1 and 3: the database server and the database name. */
export function lockDatabase(uri, ports, { tests = false } = {}) {
  if (!uri) throw new LockError('database', 'No QA database is named. The tests empty their database, so nothing starts without it.');
  if (/^mongodb\+srv:/.test(uri) || uri.replace(/^mongodb:\/\//, '').split('/')[0].includes(',')) throw new LockError('database', 'A database outside this computer is refused.');
  const u = parse(uri, 'database');
  const port = Number(u.port || 27017);
  if (u.protocol !== 'mongodb:' || !isLocal(u.hostname)) throw new LockError('database', `A database outside this computer is refused (${u.hostname}).`);
  if (FORBIDDEN_PORTS.includes(port)) throw new LockError('database', `Port ${port} belongs to your own programs. The QA system uses its own database on port ${ports.mongo}.`);
  if (port !== ports.mongo) throw new LockError('database', `Port ${port} is not the QA database (${ports.mongo}).`);
  const name = u.pathname.slice(1);
  if (name.startsWith(DB_PREFIX) && name.length > DB_PREFIX.length) return name;
  if (tests && TEST_DB.test(name)) return name;
  throw new LockError('database name', `"${name || '(none)'}" is not a QA database. Its name must start with ${DB_PREFIX}.`);
}

/** Lock 1 for the queue. */
export function lockRedis(url, ports) {
  const u = parse(url, 'queue');
  if (u.protocol !== 'redis:' || !isLocal(u.hostname)) throw new LockError('queue', 'A queue outside this computer is refused.');
  if (Number(u.port || 6379) !== ports.redis || FORBIDDEN_PORTS.includes(Number(u.port || 6379))) throw new LockError('queue', `Port ${u.port || 6379} is not the QA queue (${ports.redis}).`);
}

/** Lock 2: the ports of the copy. */
export function lockPorts(ports) {
  const seen = new Set();
  for (const [name, p] of Object.entries(ports)) {
    if (FORBIDDEN_PORTS.includes(p)) throw new LockError('ports', `Port ${p} (${name}) belongs to your own programs. Choose another one in qa/config/settings.local.json.`);
    if (seen.has(p)) throw new LockError('ports', `Port ${p} is used twice in the QA settings.`);
    seen.add(p);
  }
}

/** What an invented key of the QA system looks like. Everything else in a secret field counts as real. */
export const FAKE = 'qa-made-up-';
const SECRET = /(KEY|SECRET|TOKEN|PASSWORD|APP_ID|CLIENT_ID|EMAIL)$/;
/** Shapes of real keys, wherever they stand. */
const REAL = /\b(sk-or-v1-(?!fixture-)[a-z0-9]{16}|sk-[A-Za-z0-9]{20}|gh[pousr]_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20}|AIza[A-Za-z0-9_-]{20}|GOCSPX-)/;

/** Lock 4: no real key in the copy. The message names the field, never the value. */
export function lockEnv(env, ports) {
  for (const [k, v] of Object.entries(env)) {
    if (!v) continue;
    if (SECRET.test(k) && !String(v).startsWith(FAKE)) throw new LockError('keys', `${k} holds a value that the QA system did not make up.`);
    if (REAL.test(String(v))) throw new LockError('keys', `${k} looks like it holds a real key.`);
  }
  if (env.MONGODB_URI) lockDatabase(env.MONGODB_URI, ports);
  if (env.REDIS_URL) lockRedis(env.REDIS_URL, ports);
}
