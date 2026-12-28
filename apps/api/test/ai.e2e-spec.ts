/** AI through OpenRouter: key, models, free only, quota, privacy. The service is a FAKE on this computer; no real model was asked. */
import { createRequire } from 'node:module';
import { fakeModel, startApp, type Me } from './helpers';

const load = createRequire(__filename);
const { AiService } = load('../dist/modules/ai/ai.js');
const { z } = createRequire(load.resolve('../dist/main.js'))('zod');
const { LlmError, NoProviderError } = createRequire(load.resolve('../dist/main.js'))('@careeros/ai');

const HOLD = 'nvidia/nemotron-3.5-super-vl:free';
const schema = z.object({ a: z.number() });
const ask = (text: string, more: object = {}) => ({ task: 'job_extraction', messages: [{ role: 'system', content: 'Rules' }, { role: 'user', content: text }], containsPersonalData: false, ...more });
const kind = (p: Promise<unknown>) => p.then(() => 'ok', (e: any) => (e instanceof LlmError ? e.kind : e instanceof NoProviderError ? e.message : String(e)));

describe('AI through OpenRouter', () => {
  let s: Awaited<ReturnType<typeof startApp>>;
  let ai: Awaited<ReturnType<typeof fakeModel>>;
  let svc: any;
  let n = 0;
  const fresh = async (on: false | Record<string, unknown> = {}): Promise<Me> => {
    const me = await s.person(`ai${++n}`);
    if (on) await ai.on(s.db, me.id, on);
    return me;
  };
  const put = (me: Me, set: object) => s.db.settings.updateOne({ userId: me.id }, { $set: set });
  const bell = async (me: Me) => ((await s.db.notifications.find({ userId: me.id }).sort({ createdAt: 1 }).lean()) as any[]).map((x) => x.title);

  beforeAll(async () => {
    ai = await fakeModel();
    s = await startApp('ai');
    svc = s.app.get(AiService);
  });
  beforeEach(async () => {
    const reply = ai.or.reply;
    ai.or.reset();
    Object.assign(ai.or, { reply, limit: 5000 });
    ai.asked.length = 0;
    ai.state.reply = { a: 1 };
    svc.resting.clear();
    svc.list.memory = null;
    svc.list.failedAt = 0;
    await s.db.llmModels.deleteMany({});
  });
  afterAll(async () => { await s?.stop(); ai?.stop(); });

  describe('the key', () => {
    it('without a key nothing is asked, and the page says what to do', async () => {
      const me = await fresh(false);
      expect((await me.get('/ai').expect(200)).body).toMatchObject({ key: { set: false }, test: null, freeOnly: true, allowPrivate: false, public: { ready: false, code: 'no_key', text: expect.stringContaining('AI models') } });
      expect(await kind(svc.structured(me.id, ask('x'), schema))).toMatch(/not set up/);
      expect((await me.post('/ai/test').expect(200)).body).toMatchObject({ ok: false, detail: expect.stringMatching(/^Not tested/) });
      expect(ai.or.asked).toEqual([]);
    });
    it('is stored encrypted, checked at once, and shown with its last four characters only', async () => {
      const me = await fresh(false);
      const r = (await me.put('/ai/key', { key: ai.or.KEY }).expect(200)).body;
      expect(r).toMatchObject({ ok: true, key: { set: true, masked: 'sk-or-…abcd', from: 'app' }, test: { ok: true }, quota: { from: 'openrouter', limit: 5000 } });
      const row: any = await s.db.settings.findOne({ userId: me.id }).lean();
      expect(row.ai.openrouter.keyEnc).toMatch(/^v1:/);
      const everything = JSON.stringify([r, row, (await me.get('/settings')).body, (await me.get('/ai')).body, (await me.get('/accounts')).body, (await me.get('/audit-logs')).body, (await me.bytes('/data/export')).body.toString()]);
      expect(everything).not.toContain('fixture-0000');
      expect((await me.bytes('/data/export')).body.toString()).not.toContain('keyEnc');
      expect((await me.del('/ai/key').expect(200)).body.key.set).toBe(false);
    });
    it('a wrong key, or one of another service, is refused with a plain reason', async () => {
      const me = await fresh(false);
      await me.put('/ai/key', { key: 'sk-proj-aaaaaaaaaaaaaaaaaaaaaaaaaaa' }).expect(400);
      const bad = 'sk-or-v1-wrongwrongwrongwrongwrong';
      const r = (await me.put('/ai/key', { key: bad }).expect(200)).body;
      expect(r).toMatchObject({ ok: false, public: { ready: false, code: 'key' } });
      expect(JSON.stringify(r)).not.toContain('wrongwrong');
      expect((await me.get('/accounts')).body.accounts.find((c: any) => c.id === 'ai:openrouter')).toMatchObject({ state: 'error' });
    });
    it('a key that stops working is noticed once and then not used', async () => {
      const me = await fresh();
      ai.or.faults.push(ai.or.FAULTS.wrongKey);
      expect(await kind(svc.structured(me.id, ask('k'), schema))).toBe('key');
      expect(await kind(svc.structured(me.id, ask('k'), schema))).toMatch(/did not accept the key/);
      expect(ai.or.asked).toHaveLength(1);
    });
    it('belongs to one person and is closed to access tokens and strangers', async () => {
      const [a, b] = [await fresh(), await fresh(false)];
      expect((await b.get('/ai')).body.key.set).toBe(false);
      expect((await b.get('/ai/use')).body.models).toEqual([]);
      await svc.structured(a.id, ask('mine'), schema);
      expect((await a.get('/ai/use')).body.today.requests).toBe(1);
      expect((await b.get('/ai/use')).body.today.requests).toBe(0);
      const token = (await a.post('/mcp/tokens', { label: 'x', scopes: ['read'] })).body.token;
      const request = (await import('supertest')).default;
      await request(s.app.getHttpServer()).get('/api/v1/ai').expect(401);
      if (token) expect((await request(s.app.getHttpServer()).get('/api/v1/ai').set('authorization', `Bearer ${token}`)).status).toBeGreaterThanOrEqual(401);
    });
  });

  describe('models', () => {
    it('shows the list with price, form, privacy and end date; a refresh that fails keeps the stored one', async () => {
      ai.or.models.find((m) => m.id === 'z-ai/glm-5.3:free').expiration_date = new Date(Date.now() + 5 * 86400_000).toISOString();
      const me = await fresh({ checks: [] });
      const r = (await me.get('/ai/models').expect(200)).body;
      const of = (id: string) => r.items.find((m: any) => m.id === id);
      expect(r).toMatchObject({ fresh: true, total: 11 });
      expect(of('z-ai/glm-5.3:free')).toMatchObject({ free: true, keepsNothing: true, fixedForm: true, endsSoon: true, test: null });
      expect(of('nvidia/nemotron-3-ultra-550b-a55b:free')).toMatchObject({ fixedForm: false, tools: true, keepsNothing: false });
      expect(of('example/paid-1')).toMatchObject({ free: false });
      ai.or.models = [];
      ai.or.deciders = [];
      expect((await me.post('/ai/models/refresh').expect(200)).body).toMatchObject({ ok: false, detail: expect.stringContaining('stored list stays') });
      expect((await me.get('/ai/models')).body.total).toBe(11);
    });
    it('a model is used only after its small test; the first ones are tested when they are needed', async () => {
      const me = await fresh({ checks: [] });
      ai.or.down.set(HOLD, ai.or.FAULTS.busy);
      await svc.structured(me.id, ask('one'), schema);
      expect(ai.or.asked.map((a) => a.model)).toEqual([HOLD, 'prime-intellect/intellect-4:free', 'prime-intellect/intellect-4:free']);
      expect(ai.or.asked.slice(0, 2).every((a) => a.text.includes('Example Bakery') && !a.text.includes('one\n'))).toBe(true);
      const t = (await me.get('/ai/tasks')).body.find((x: any) => x.work === 'read');
      expect(t.models.slice(0, 2)).toMatchObject([{ id: HOLD, state: 'failed' }, { state: 'ready' }]);
    });
    it('the test button asks one real question per first model, and says how many passed', async () => {
      const me = await fresh({ checks: [] });
      const r = (await me.post('/ai/test').expect(200)).body;
      expect(r).toMatchObject({ ok: true, detail: expect.stringMatching(/(\d) of \1 models passed/) });
      expect(r.models.length).toBe(ai.or.asked.length);
      expect((await me.post('/ai/models/test', { model: 'google/gemma-4-31b-it:free' }).expect(200)).body).toMatchObject({ ok: true });
      await me.post('/ai/models/test', { model: 'nobody/knows' }).expect(404);
    });
    it('your own order and switches count, and the server refuses what does not fit', async () => {
      const me = await fresh();
      await me.put('/ai', { order: { read: ['particle-ai/particle-1:free'] } }).expect(200);
      await svc.structured(me.id, ask('own'), schema);
      expect(ai.or.asked.at(-1)!.model).toBe('particle-ai/particle-1:free');
      await me.put('/ai', { off: ['particle-ai/particle-1:free'] }).expect(200);
      await svc.structured(me.id, ask('own 2'), schema);
      expect(ai.or.asked.at(-1)!.model).not.toBe('particle-ai/particle-1:free');
      for (const [order, why] of [[{ write: [HOLD] }, /keeps nothing/], [{ read: ['example/paid-1'] }, /costs money/], [{ read: ['perplexity/pplx-decider-v1.3:free'] }, /typed questions/], [{ read: ['no/such-model'] }, /not in the list/i]] as const)
        expect((await me.put('/ai', { order }).expect(400)).body.message).toMatch(why);
      await me.put('/ai', { order: { steal: [HOLD] } }).expect(400);
      await me.put('/ai', { keyEnc: 'x' }).expect(400);
    });
    it('a notice comes in time when a model you use ends', async () => {
      ai.or.models.find((m) => m.id === 'z-ai/glm-5.3:free').expiration_date = new Date(Date.now() + 5 * 86400_000).toISOString();
      const me = await fresh();
      await svc.daily();
      await svc.daily();
      expect((await bell(me)).filter((t) => t.startsWith('An AI model ends soon'))).toHaveLength(1);
    });
    it('without a list that is recent enough, prices are not known and nothing is asked', async () => {
      const me = await fresh();
      await me.get('/ai/models').expect(200);
      await s.db.llmModels.updateMany({}, { $set: { listedAt: new Date(Date.now() - 80 * 3600_000) } });
      svc.list.memory = null;
      ai.or.models = [];
      ai.or.deciders = [];
      expect(await kind(svc.structured(me.id, ask('old list'), schema))).toMatch(/prices are not known/);
      expect(ai.or.asked).toEqual([]);
    });
  });

  describe('free means free', () => {
    it('paid models need the switch and a limit, and stop at the limit', async () => {
      const me = await fresh();
      expect((await me.put('/ai', { freeOnly: false }).expect(400)).body.message).toMatch(/monthly limit/);
      await me.put('/ai', { freeOnly: false, monthlyLimitUsd: 1 }).expect(200);
      await me.put('/ai', { order: { read: ['example/paid-1'] } }).expect(200);
      await svc.testModel(me.id, { id: 'example/paid-1', model: (await svc.list.get()).models.find((m: any) => m.id === 'example/paid-1'), state: 'untested', why: null, mode: 'schema' });
      ai.or.cost = 0.6;
      await svc.structured(me.id, ask('p1'), schema);
      await svc.structured(me.id, ask('p2'), schema);
      expect((await me.get('/ai')).body.paused).toBeNull();
      const before = ai.or.asked.length;
      await kind(svc.structured(me.id, ask('p3'), schema));
      expect(ai.or.asked.slice(before).filter((a) => a.model === 'example/paid-1')).toEqual([]);
      // Back to free only: the paid one is out at once, also although it stands in the order.
      await me.put('/ai', { freeOnly: true }).expect(200);
      ai.or.cost = 0;
      await svc.structured(me.id, ask('p4'), schema);
      expect(ai.or.asked.at(-1)!.model).not.toBe('example/paid-1');
    });
    it('a cost reported for a free model stops everything until you decide', async () => {
      const me = await fresh();
      ai.or.cost = 0.01;
      await svc.structured(me.id, ask('c1'), schema);
      expect(await kind(svc.structured(me.id, ask('c2'), schema))).toMatch(/reported a cost/);
      expect(ai.or.asked).toHaveLength(1);
      expect(await bell(me)).toEqual(['AI is stopped: OpenRouter reported a cost']);
      expect((await me.get('/ai')).body).toMatchObject({ paused: { model: HOLD, costUsd: 0.01 }, public: { code: 'cost' } });
      expect((await me.post('/ai/continue').expect(200)).body.paused).toBeNull();
    });
  });

  describe('quota', () => {
    it('counts, keeps a reserve, warns at 70 and 90 percent, and stops before OpenRouter has to', async () => {
      const me = await fresh({ quota: { used: 0, limit: 10, at: new Date() }, budget: null });
      const q0 = (await me.get('/ai/quota').expect(200)).body;
      expect(q0).toMatchObject({ used: 0, limit: 10, left: 10, budgets: { research: { max: 6 }, other: { max: 3 }, reserve: { max: 1 } } });
      expect(new Date(q0.resetsAt).toISOString()).toMatch(/T00:00:00.000Z$/);
      for (let i = 0; i < 6; i++) await svc.structured(me.id, ask(`r${i}`), schema, { budget: 'research' });
      expect(await kind(svc.structured(me.id, ask('r7'), schema, { budget: 'research' }))).toMatch(/for research is used up/);
      for (let i = 0; i < 3; i++) await svc.structured(me.id, ask(`o${i}`), schema);
      expect(await kind(svc.structured(me.id, ask('o4'), schema))).toMatch(/other help is used up/);
      expect(await bell(me)).toEqual(['70% of today’s free AI requests are used', '90% of today’s free AI requests are used']);
      await svc.structured(me.id, ask('last'), schema, { budget: 'reserve' });
      expect((await me.get('/ai/health').expect(200)).body).toMatchObject({ ready: false, code: 'quota' });
      expect(ai.or.asked).toHaveLength(10);
    });
    it('several requests at once cannot go over the limit together', async () => {
      const me = await fresh({ quota: { used: 0, limit: 10, at: new Date() }, budget: { research: 5, other: 0, reserve: 0 } });
      ai.or.delayMs = 60;
      const r = await Promise.all(Array.from({ length: 9 }, (_, i) => kind(svc.structured(me.id, ask(`p${i}`), schema, { budget: 'research' }))));
      expect(ai.or.asked).toHaveLength(5);
      expect(r.filter((x) => x === 'ok')).toHaveLength(5);
    });
    it('a request that ends while the next one is being counted is not lost', async () => {
      const me = await fresh({ quota: { used: 0, limit: 10, at: new Date() }, budget: { research: 5, other: 0, reserve: 0 } });
      // The count reaches the server a little late, as with a busy database.
      const find = s.db.aiUsage.find.bind(s.db.aiUsage);
      const slow = vi.spyOn(s.db.aiUsage, 'find').mockImplementation(((...a: Parameters<typeof find>) => {
        const q = find(...a); const exec = q.exec.bind(q);
        q.exec = async () => { const r = await exec(); await new Promise((ok) => setTimeout(ok, 15)); return r; };
        return q;
      }) as never);
      try {
        ai.or.delayMs = 5;
        const r = await Promise.all(Array.from({ length: 12 }, (_, i) => kind(svc.structured(me.id, ask(`w${i}`), schema, { budget: 'research' }))));
        expect([ai.or.asked.length, r.filter((x) => x === 'ok').length]).toEqual([5, 5]);
      } finally { slow.mockRestore(); }
    });
    it('when OpenRouter says the day is used up, nothing is asked until the time it named', async () => {
      const me = await fresh();
      ai.or.faults.push(ai.or.FAULTS.day);
      expect(await kind(svc.structured(me.id, ask('d1'), schema))).toBe('quota_day');
      expect(await kind(svc.structured(me.id, ask('d2'), schema))).toMatch(/used up/);
      expect(ai.or.asked).toHaveLength(1);
      const { public: p } = (await me.get('/ai')).body;
      expect(Math.round((+new Date(p.at) - Date.now()) / 3600_000)).toBe(5);
      await put(me, { 'ai.openrouter.quota.until': new Date(Date.now() - 1000) });
      expect(await kind(svc.structured(me.id, ask('d3'), schema))).toBe('ok');
    });
    it('uses the higher of both counts, because the account may be used elsewhere', async () => {
      const me = await fresh({ quota: { used: 40, limit: 50, at: new Date(Date.now() - 1000) }, budget: null });
      await svc.structured(me.id, ask('q'), schema);
      expect((await me.get('/ai/quota')).body).toMatchObject({ used: 41, left: 9, from: 'openrouter' });
      // A number from yesterday says nothing about today.
      await put(me, { 'ai.openrouter.quota.at': new Date(Date.now() - 30 * 3600_000) });
      expect((await me.get('/ai/quota')).body).toMatchObject({ used: 1, from: 'own count' });
    });
    it('the same public text is asked once; "again" and another order of models ask anew', async () => {
      const me = await fresh();
      for (let i = 0; i < 3; i++) expect((await svc.structured(me.id, ask('same'), schema)).data).toEqual({ a: 1 });
      expect(ai.or.asked).toHaveLength(1);
      await svc.structured(me.id, ask('same'), schema, { fresh: true });
      expect(ai.or.asked).toHaveLength(2);
      await me.put('/ai', { order: { read: ['particle-ai/particle-1:free'] } }).expect(200);
      await svc.structured(me.id, ask('same'), schema);
      expect(ai.or.asked).toHaveLength(3);
      // Private texts are never kept in the memory.
      await svc.structured(me.id, ask('mine', { task: 'cover_letter', containsPersonalData: true }), schema);
      expect(JSON.stringify(await s.db.llmCache.find({ userId: me.id }).lean())).not.toContain('cover_letter');
    });
  });

  describe('privacy', () => {
    it('contact details leave public texts, and your name and address never go out; the answer gets them back', async () => {
      const me = await fresh();
      await me.put('/profile', { fullName: 'Asha Example', email: 'asha@example.com', phone: '+44 20 7946 0958' }).expect(200);
      await svc.structured(me.id, ask('Write to hr@example.com or +44 20 7946 0111'), schema);
      expect(ai.asked.join()).not.toMatch(/hr@example|7946/);
      ai.state.reply = 'Dear team, I am [name]. Write to [email-1] or [email].';
      const r = await svc.chat(me.id, ask('I am Asha Example, asha@example.com. They wrote [email].', { task: 'cover_letter', containsPersonalData: true }));
      expect(ai.asked.at(-1)).not.toMatch(/Asha|asha@/);
      expect(r.text).toContain('Asha Example');
    });
    it('private texts need your permission and a service that keeps nothing', async () => {
      const me = await fresh({ allowPrivate: false });
      const mine = ask('mine', { task: 'cover_letter', containsPersonalData: true });
      expect(await kind(svc.chat(me.id, mine))).toMatch(/not allowed AI/);
      await me.put('/ai', { allowPrivate: true }).expect(200);
      await svc.chat(me.id, mine);
      expect(ai.or.asked.at(-1)).toMatchObject({ model: 'z-ai/glm-5.3:free', body: { provider: { zdr: true, data_collection: 'deny' } } });
      ai.or.zdr = [];
      await me.post('/ai/models/refresh').expect(200);
      const before = ai.or.asked.length;
      expect(await kind(svc.chat(me.id, mine))).toMatch(/keeps nothing/);
      expect(ai.or.asked).toHaveLength(before);
      expect((await me.get('/ai')).body).toMatchObject({ public: { ready: true }, private: { ready: false, code: 'no_model' } });
    });
    it('an explained match sends years and skills, no name, employer or pay', async () => {
      const me = await fresh({ allowPrivate: false });
      await me.put('/profile', { fullName: 'Asha Example', location: 'Leeds', preferences: { expectedSalaryMin: 987654, salaryCurrency: 'GBP' } }).expect(200);
      await me.post('/profile/items', { type: 'experience', title: 'Developer', organization: 'Secret Employer', startDate: '2019-01', current: true, bullets: ['Built the APIs of Secret Employer with Node.js.'], skills: ['Node.js'], verification: 'verified' }).expect(201);
      await me.post('/profile/items', { type: 'skill', title: 'Node.js', verification: 'verified' }).expect(201);
      await me.post('/jobs/import', { title: 'Backend Developer', company: 'FIXTURE Shop', location: 'Leeds', description: 'We need Node.js and Docker. 3 years of experience. You will build APIs for our shop and care for the servers.' }).expect(201);
      const id = (await me.get('/jobs?limit=5')).body.items[0]._id;
      ai.state.reply = 'It fits.';
      expect((await me.post(`/job-matches/${id}/explain`).expect(201)).body).toMatchObject({ narrative: 'It fits.', providerId: 'openrouter' });
      expect(ai.asked.at(-1)).toContain('Node.js');
      expect(ai.asked.at(-1)).not.toMatch(/Asha|Secret Employer|987654/);
      expect(ai.or.asked.at(-1)!.body.provider.zdr).toBe(true);
    });
    it('"keep my data here" and "AI off" win over everything', async () => {
      for (const [safety, code] of [[{ localOnly: true }, 'local_only'], [{ aiOff: true }, 'off']] as const) {
        const me = await fresh();
        await me.put('/settings/safety', safety).expect(200);
        expect((await me.get('/ai/health')).body).toMatchObject({ ready: false, code });
        await kind(svc.structured(me.id, ask('x'), schema));
        expect((await me.post('/ai/models/test', { model: HOLD }).expect(200)).body.ok).toBe(false);
      }
      expect(ai.or.asked).toEqual([]);
    });
  });

  it('services from before OpenRouter stay stored, are never on, and can be deleted', async () => {
    const me = await fresh(false);
    await put(me, { 'ai.providers': [{ id: 'old', kind: 'ollama', label: 'Old', baseUrl: 'http://127.0.0.1:9', model: 'm', enabled: true, allowPersonalData: true }] });
    expect((await me.get('/settings')).body.ai.providers).toMatchObject([{ id: 'old', enabled: false }]);
    expect((await me.get('/ai')).body.oldServices).toEqual([{ id: 'old', label: 'Old' }]);
    await me.put('/settings/ai/providers/old', { enabled: true }).expect(400);
    expect((await me.post('/settings/ai/providers/old/test').expect(201)).body.ok).toBe(false);
    expect((await me.del('/settings/ai/providers/old').expect(200)).body.ai.providers).toEqual([]);
  });

  it('the address of the service cannot be changed to another place', () => {
    const { openRouterUrl } = load('../dist/config.js');
    const now = process.env.OPENROUTER_BASE_URL;
    try {
      for (const bad of ['https://evil.example/api/v1', 'https://openrouter.ai.evil.example/api/v1', 'http://openrouter.ai/api/v1']) {
        process.env.OPENROUTER_BASE_URL = bad;
        expect(openRouterUrl).toThrow(/sent nowhere else/);
      }
      process.env.NODE_ENV = 'production';
      process.env.OPENROUTER_BASE_URL = now;
      expect(openRouterUrl).toThrow();
    } finally {
      process.env.NODE_ENV = 'test';
      process.env.OPENROUTER_BASE_URL = now;
    }
  });
});
