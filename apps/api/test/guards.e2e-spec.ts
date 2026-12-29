/** Guards that must hold: the limit for wrong passwords, foreign MCP servers, and pages that point into the own network. Invented data. */
import { createServer, type Server } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp, type Me } from './helpers';

const PASSWORD = 'Correct-Horse-9-Battery';

describe('guards (e2e)', () => {
  let s: Awaited<ReturnType<typeof startApp>>;
  const auth = () => s.app.get(s.load('../dist/modules/auth/auth.js').AuthService);
  const counted = async (me: Me) => (await s.db.users.findById(me.id).lean()) as any;
  const many = <T>(n: number, f: (i: number) => Promise<T>) => Promise.allSettled(Array.from({ length: n }, (_, i) => f(i)));
  beforeAll(async () => { s = await startApp('guards'); });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(() => s?.stop());

  it('login: only five guesses are looked at, also when many arrive at the same moment', async () => {
    const me = await s.person('guess');
    const email = (await counted(me)).email;
    const all = await many(20, (i) => auth().login({ email, password: `wrong-${i}` }, {}));
    expect(all.filter((r) => r.status === 'rejected' && /Invalid email/.test(r.reason.message))).toHaveLength(5);
    expect(all.filter((r) => r.status === 'rejected' && /temporarily locked/.test(r.reason.message))).toHaveLength(15);
    await expect(auth().login({ email, password: PASSWORD }, {})).rejects.toThrow(/temporarily locked/);
  });

  it('the right password at the same moment always works, and sets the count back', async () => {
    const me = await s.person('right');
    const email = (await counted(me)).email;
    for (let i = 0; i < 3; i++) await expect(auth().login({ email, password: 'wrong' }, {})).rejects.toThrow(/Invalid/);
    expect((await many(8, () => auth().login({ email, password: PASSWORD }, {}))).every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await counted(me)).toMatchObject({ failedLogins: 0, lockedUntil: null });
  });

  it('unlocking and changing the password share the same limit', async () => {
    const me = await s.person('steps');
    const user = { id: me.id, sessionId: '0'.repeat(24) };
    const all = await many(20, (i) => (i % 2 ? auth().unlock(user, `wrong-${i}`) : auth().changePassword(user, `wrong-${i}`, 'Another-Horse-9-Battery')));
    expect(all.filter((r) => r.status === 'rejected' && /Too many/.test(r.reason.message))).toHaveLength(15);
    const r = await me.post('/auth/change-password', { currentPassword: PASSWORD, newPassword: 'Another-Horse-9-Battery' }).expect(403);
    expect(r.body.message).toMatch(/Too many/);
  });

  it('an MCP server of another person cannot be looked at or cut off', async () => {
    const [me, other] = [await s.person('owner'), await s.person('stranger')];
    const id = (await me.post('/mcp/servers', { name: 'FIXTURE server', url: 'http://127.0.0.1:9/mcp', acknowledge: true }).expect(201)).body.id;
    const { pool } = s.app.get(s.load('../dist/modules/mcp/mcp.js').McpService) as any;
    const close = vi.fn(async () => undefined);
    pool.set(id, { ping: async () => 7, close });
    await other.post(`/mcp/servers/${id}/health`).expect(404);
    await other.del(`/mcp/servers/${id}`).expect(404);
    expect(close).not.toHaveBeenCalled();
    expect((await me.post(`/mcp/servers/${id}/health`).expect(201)).body).toEqual({ ok: true, detail: 'Ping 7 ms' });
    await me.del(`/mcp/servers/${id}`).expect(200);
    expect(close).toHaveBeenCalled();
  });

  it('importing a page: neither the page nor its robots.txt leads into the own network', async () => {
    const seen: string[] = [];
    const inside: Server = createServer((q, r) => { seen.push(q.url!); r.end('User-agent: *\nDisallow:'); });
    await new Promise<void>((ok) => inside.listen(0, '127.0.0.1', ok));
    const port = (inside.address() as { port: number }).port;
    const me = await s.person('import');
    const real = globalThis.fetch;
    // 8.8.4.4 stands for a public site that sends its visitor on. Nothing leaves this computer.
    const site = (robots: string | null, page: string | null) => vi.stubGlobal('fetch', async (input: any, init: RequestInit = {}) => {
      const u = new URL(String(input?.url ?? input));
      if (u.hostname !== '8.8.4.4') return real(input, init);
      const to = u.pathname === '/robots.txt' ? robots : page;
      if (!to) return new Response(u.pathname === '/robots.txt' ? '' : '<title>FIXTURE</title>');
      return init.redirect === 'manual' ? new Response(null, { status: 302, headers: { location: to } }) : real(to, init);
    });
    const preview = async () => (await me.post('/jobs/import-url/preview', { url: 'https://8.8.4.4/job' }).expect(201)).body;
    site(`http://127.0.0.1:${port}/robots`, null);
    expect(await preview()).toMatchObject({ fetched: true });
    for (const host of ['127.0.0.1', '[::ffff:127.0.0.1]', '[::ffff:7f00:1]', '[64:ff9b::7f00:1]']) {
      site(null, `http://${host}:${port}/page`);
      expect(await preview(), host).toMatchObject({ fetched: false, reason: expect.stringMatching(/disallowed address/) });
    }
    expect(seen).toEqual([]);
    await new Promise((ok) => inside.close(ok));
  });
});
