import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FAKE, FORBIDDEN_PORTS, LockError, lockDatabase, lockEnv, lockPorts, lockRedis } from '../src/stack/locks.mjs';
import { settings } from '../src/settings.mjs';

const { ports } = settings();
const refuses = (f, lock) => assert.throws(f, (e) => e instanceof LockError && e.lock === lock);

test('lock 1: every other database is refused, also none at all', () => {
  assert.equal(lockDatabase(`mongodb://127.0.0.1:${ports.mongo}/careerways_qa_app`, ports), 'careerways_qa_app');
  for (const uri of [undefined, '', 'mongodb://127.0.0.1:27018/careerways_qa_app', 'mongodb://127.0.0.1:27017/careerways_qa_app', 'mongodb://127.0.0.1/careerways_qa_app', `mongodb://db.example.com:${ports.mongo}/careerways_qa_app`, 'mongodb+srv://cluster.example.com/careerways_qa_app', `mongodb://127.0.0.1:${ports.mongo},db.example.com:27017/careerways_qa_app`, 'mongodb://127.0.0.1:5555/careerways_qa_app', 'no address']) refuses(() => lockDatabase(uri, ports), 'database');
});
test('lock 1: the queue of your app and queues elsewhere are refused', () => {
  lockRedis(`redis://127.0.0.1:${ports.redis}/0`, ports);
  for (const u of ['redis://127.0.0.1:6379/7', 'redis://127.0.0.1', `redis://cache.example.com:${ports.redis}`, `rediss://127.0.0.1:${ports.redis}`]) refuses(() => lockRedis(u, ports), 'queue');
});
test('lock 2: the ports of your own programs are refused, and one port for two parts', () => {
  lockPorts(ports);
  for (const p of FORBIDDEN_PORTS) for (const k of Object.keys(ports)) refuses(() => lockPorts({ ...ports, [k]: p }), 'ports');
  refuses(() => lockPorts({ ...ports, api: ports.web }), 'ports');
});
test('lock 3: a database name that is not from the QA system is refused, on the right server too', () => {
  for (const n of ['careeros', 'admin', '', 'careerways_qa_', 'my_careerways_qa_app', 'careeros_ui_e2e']) refuses(() => lockDatabase(`mongodb://127.0.0.1:${ports.mongo}/${n}`, ports), 'database name');
  assert.equal(lockDatabase(`mongodb://127.0.0.1:${ports.mongo}/careeros_ui_e2e_main`, ports, { tests: true }), 'careeros_ui_e2e_main');
  refuses(() => lockDatabase(`mongodb://127.0.0.1:${ports.mongo}/careeros`, ports, { tests: true }), 'database name');
});
test('lock 4: a real key is refused, and the message never shows it', () => {
  lockEnv({ GOOGLE_CLIENT_SECRET: `${FAKE}x`, ADZUNA_APP_KEY: '' }, ports);
  const real = `sk-or-v1-${'0123456789abcdef'.repeat(2)}`;
  for (const env of [{ ADZUNA_APP_KEY: 'something' }, { CAREEROS_MASTER_KEY: 'something' }, { ANYTHING: `text ${real}` }]) assert.throws(() => lockEnv(env, ports), (/** @type {any} */ e) => e.lock === 'keys' && !e.message.includes('something') && !e.message.includes(real));
  refuses(() => lockEnv({ MONGODB_URI: 'mongodb://127.0.0.1:27018/careeros' }, ports), 'database');
});
