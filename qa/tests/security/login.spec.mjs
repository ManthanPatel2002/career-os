/** Login, sessions and the lock. */
import { about, atOnce, connect, expect, nextAddress, register, run, test } from '../fixtures/qa.mjs';
import { profile } from '../fixtures/furnish.mjs';

const T = (...t) => ({ tag: ['@auth', '@security', ...t] });
const login = (n, email, password) => n.call('POST', '/auth/login', { email, password });

test('five wrong passwords lock the account for a while, and the answer never says which part was wrong', T('@sev-critical', '@db'), async ({ me, nobody, db }) => {
  const unknown = await login(nobody, 'qa_nobody@example.com', 'qa-Wrong-1234');
  for (let n = 0; n < 5; n++) { const r = await login(nobody, me.email, `qa-Wrong-${n}-1234`); expect(r.status).toBe(401); if (!n) expect(r.body.message, 'Known and unknown address get the same words').toBe(unknown.body.message); }
  expect((await login(nobody, me.email, me.password)).status, 'Also the right password waits now').toBe(401);
  expect((await me.get('/auth/me')).status, 'Who is logged in stays logged in').toBe(200);
  await db.collection('users').updateOne({ email: me.email }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
  expect((await login(nobody, me.email, me.password)).status, 'After the time it works again').toBeLessThan(300);
});
test('guesses at the same moment cannot pass the limit of five together', T('@sev-critical', '@db'), async ({ me, nobody }) => {
  let n = 0; const all = await atOnce(nobody, () => login(nobody, me.email, `qa-Wrong-${n++}-1234`));
  expect(all.map((r) => r.status), 'Every guess is refused').toEqual(Array(12).fill(401));
  expect(all.filter((r) => !/locked/i.test(r.body.message)).length, 'Guesses that were compared with the password').toBe(5);
  expect((await login(nobody, me.email, me.password)).status, 'The account is locked').toBe(401);
});
test('the session cookie cannot be read by a page, and the database holds only its fingerprint', T('@sev-critical', '@db'), async ({ playwright, me, db }) => {
  const n = await connect(playwright);
  const r = await n.ctx.post('/api/v1/auth/login', { data: { email: me.email, password: me.password } });
  const cookies = r.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value);
  const session = cookies.find((c) => /httponly/i.test(c));
  expect(session, 'One cookie is closed to pages').toBeTruthy();
  expect(session).toMatch(/samesite=(lax|strict)/i);
  const value = decodeURIComponent(session.split(';')[0].split('=').slice(1).join('='));
  expect(value.length).toBeGreaterThan(30);
  expect(JSON.stringify(await db.collection('sessions').find({}).toArray()).includes(value), 'The database does not hold it as it is').toBe(false);
  const user = await db.collection('users').findOne({ email: me.email });
  expect(user.passwordHash).toMatch(/^\$argon2id\$/);
  await n.ctx.dispose();
});
test('sessions are listed, one can be ended, and logout ends its own at once', T('@sev-high'), async ({ playwright, me }) => {
  const second = await connect(playwright); const r = await login(second, me.email, me.password); second.csrf = r.body.csrfToken;
  const list = await me.ok('GET', '/auth/sessions'); const all = list.items ?? list;
  expect(all.length).toBe(2);
  const other = all.find((s) => !s.current);
  await me.ok('DELETE', `/auth/sessions/${other.id ?? other._id}`);
  expect((await second.get('/auth/me')).status).toBe(401);
  const saved = await me.ctx.storageState();
  await me.ok('POST', '/auth/logout');
  const again = await connect(playwright, { storageState: saved });
  expect((await again.get('/auth/me')).status, 'A copied cookie is worth nothing after logout').toBe(401);
  await second.ctx.dispose(); await again.ctx.dispose();
});
test('nobody can end or see a session of somebody else', T('@sev-critical'), async ({ me, other }) => {
  const mine = await me.ok('GET', '/auth/sessions'); const id = (mine.items ?? mine)[0].id ?? (mine.items ?? mine)[0]._id;
  await other.call('DELETE', `/auth/sessions/${id}`);
  expect((await me.get('/auth/me')).status).toBe(200);
  expect(JSON.stringify(await other.ok('GET', '/auth/sessions'))).not.toContain(id);
});
test('a session that ran out is refused', T('@sev-high', '@db'), async ({ me, db }) => {
  const { ObjectId } = await import('../fixtures/qa.mjs');
  await db.collection('sessions').updateMany({ userId: new ObjectId(me.id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  expect((await me.get('/auth/me')).status).toBe(401);
});
test('a made-up, empty or changed cookie opens nothing', T('@sev-critical'), async ({ playwright, me }) => {
  const s = await me.ctx.storageState();
  for (const change of [() => 'x', (v) => `${v}x`, (v) => v.slice(0, -1), () => '{"$ne":null}', () => 'null']) {
    const n = await connect(playwright, { storageState: { ...s, cookies: s.cookies.map((c) => (c.httpOnly ? { ...c, value: change(c.value) } : c)) } });
    expect((await n.get('/profile')).status).toBe(401);
    await n.ctx.dispose();
  }
});
test('the lock answers nothing until the password is given', T('@sev-high'), async ({ me }) => {
  await profile(me);
  await me.ok('PUT', '/auth/lock', { minutes: 15 }); await me.ok('POST', '/auth/lock');
  for (const p of ['/profile', '/jobs', '/data/export', '/backup']) { const r = await me.get(p); expect(r.status, p).toBe(423); expect(JSON.stringify(r.body)).not.toContain('qa Example'); }
  expect((await me.call('POST', '/auth/unlock', { password: 'qa-Wrong-1234' })).status).toBe(403);
  await me.ok('POST', '/auth/unlock', { password: me.password });
  expect((await me.get('/profile')).status).toBe(200);
});
test('a weak password and a second account with the same address are refused', T('@sev-medium'), async ({ nobody, me }) => {
  for (const password of ['short1', 'onlyletterslong', '1234567890123']) expect((await nobody.call('POST', '/auth/register', { name: 'qa_user_009', email: `qa_weak_${password.length}@example.com`, password })).status, password).toBe(400);
  expect((await nobody.call('POST', '/auth/register', { name: 'qa_user_009', email: me.email.toUpperCase(), password: 'qa-Test-Passw0rd-1' })).status).toBeGreaterThanOrEqual(400);
});
test('nobody gives themselves more rights while signing up or saving the profile', T('@sev-critical', '@db'), async ({ playwright, nobody, me, db }) => {
  const email = `qa_user_mass.${Date.now().toString(36)}@example.com`;
  await nobody.call('POST', '/auth/register', { name: 'qa_user_009', email, password: 'qa-Test-Passw0rd-1', role: 'owner', isOwner: true, failedLogins: -100, _id: '0123456789abcdef01234567' });
  const u = await db.collection('users').findOne({ email });
  const plain = await register(playwright, 'plain'); const p = await db.collection('users').findOne({ email: plain.email });
  if (u) { expect(u.role).toBe(p.role); expect(String(u._id)).not.toBe('0123456789abcdef01234567'); expect(u.failedLogins ?? 0).toBe(0); }
  const id = me.id; await me.call('PUT', '/profile', { headline: 'x', userId: plain.id, role: 'owner' });
  const mine = await db.collection('profiles').findOne({ headline: 'x' });
  if (mine) expect(String(mine.userId)).toBe(id);
  await plain.ctx.dispose();
});
test('more than 300 requests a minute from one address are slowed down, and others go on', T('@sev-high'), async ({ playwright, me }) => {
  const at = nextAddress(); const n = await connect(playwright, { address: at });
  const codes = []; for (let k = 0; k < 7; k++) codes.push(...await Promise.all(Array.from({ length: 50 }, () => n.get('/auth/status').then((r) => r.status))));
  expect(codes.filter((c) => c === 200).length, 'Allowed in one minute').toBe(300);
  expect(codes.filter((c) => c === 429).length, 'Refused').toBe(50);
  expect((await me.get('/auth/me')).status, 'Somebody else is not touched').toBe(200);
  await n.ctx.dispose(); void run;
});
test('a page of somebody else cannot send a request in the name of the person (CSRF)', { tag: ['@auth', '@security', '@sev-critical', '@db'] }, async ({ me }) => {
  about({ problem: 'A foreign page can send requests in the name of the person', expected: 'A writing request needs the token of the page, the cookie alone is not enough.' });
  for (const csrf of ['', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']) expect((await me.call('POST', '/contacts', { name: 'qa_mentor_001', category: 'mentor' }, { csrf })).status).toBe(403);
  expect((await me.ok('GET', '/contacts')).items?.length ?? 0, 'Nothing was saved').toBe(0);
});
