/**
 * CareerOS redesign R7 (e2e): encrypted backup and restore, lock after idle time, clean-up of old records, exports, "Delete
 * everything", AI privacy, the log of agent work, MCP details and the career report.
 * Real MongoDB (database careeros_settings_e2e) and real files. The AI service and Google are FAKES (mocked fetch); all data are FIXTURES.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import request from 'supertest';
import { fakeModel } from './helpers';
import { KEY as fakeKey } from '../../../packages/ai/testing/fake-openrouter.cjs';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, 'careeros_settings_e2e');
const STORAGE = join(__dirname, '../.e2e-storage-settings');
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = STORAGE;

const load = createRequire(__filename);
const { createApp } = load('../dist/main.js');
const { DbService } = load('../dist/database/database.module.js');
const { CryptoService } = load('../dist/common/crypto.service.js');
const { BackupService } = load('../dist/modules/backup/backup.js');
const { DataCareService } = load('../dist/modules/backup/data-care.js');
const { extractText } = load('@careeros/document-engine');

const DAY = 86400_000;
const PASSWORD = 'Correct-Horse-9-Battery';
const PHONE = '+91 98765 43210';
const SECRET_KEY = fakeKey;
const OLD_KEY = 'fixture-ai-key-000111222';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reads a ZIP file the way an unpacker does: from the list at its end. */
function unzip(b: Buffer): Map<string, Buffer> {
  const end = b.length - 22;
  expect(b.readUInt32LE(end)).toBe(0x06054b50);
  const out = new Map<string, Buffer>();
  let p = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    const [method, size, nameLen, extra, comment, at] = [b.readUInt16LE(p + 10), b.readUInt32LE(p + 20), b.readUInt16LE(p + 28), b.readUInt16LE(p + 30), b.readUInt16LE(p + 32), b.readUInt32LE(p + 42)];
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    const body = b.subarray(start, start + size);
    out.set(name, method === 8 ? inflateRawSync(body) : body);
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

describe('CareerOS redesign: settings, backup, privacy and reports (e2e)', () => {
  let app: INestApplication;
  let db: any;
  const realFetch = globalThis.fetch;
  /** What the FAKE AI service was asked, and what it answers. */
  let askedOld = 0;
  let ai: Awaited<ReturnType<typeof fakeModel>>;
  let aiAnswer: (prompt: string) => string = () => 'ok';
  let revokedAtGoogle = 0;

  const login = (a: ReturnType<typeof request.agent>, token: string) => {
    const w = (r: request.Test) => r.set('x-csrf-token', token);
    return {
      get: (u: string) => a.get(`/api/v1${u}`), post: (u: string, b: object = {}) => w(a.post(`/api/v1${u}`)).send(b), put: (u: string, b: object) => w(a.put(`/api/v1${u}`)).send(b),
      del: (u: string) => w(a.delete(`/api/v1${u}`)), file: (u: string) => a.get(`/api/v1${u}`).buffer(true).parse((res, cb) => { const xs: Buffer[] = []; res.on('data', (c: Buffer) => xs.push(c)); res.on('end', () => cb(null, Buffer.concat(xs))); }),
      raw: (u: string, b: Buffer) => w(a.post(`/api/v1${u}`)).set('content-type', 'application/octet-stream').send(b),
      attach: (u: string, name: string, b: Buffer) => w(a.post(`/api/v1${u}`)).attach('file', b, { filename: name, contentType: 'text/plain' }),
    };
  };
  type Me = ReturnType<typeof login> & { id: string; email: string; agent: ReturnType<typeof request.agent> };
  let count = 0;
  const person = async (): Promise<Me> => {
    const email = `settings${++count}@example.com`;
    const agent = request.agent(app.getHttpServer());
    const token = (await agent.post('/api/v1/auth/register').send({ name: 'FIXTURE Person', email, password: PASSWORD, timeZone: 'Asia/Kolkata' }).expect(201)).body.csrfToken;
    return { ...login(agent, token), id: String((await db.users.findOne({ email }).lean())._id), email, agent };
  };
  /** An account with records of many kinds, two versions of a file, a sign-in, a key, and an email that waits for its time. */
  const filled = async (): Promise<Me> => {
    const me = await person();
    await me.put('/profile', { fullName: 'FIXTURE Person', headline: 'Ward nurse', email: me.email, phone: PHONE, location: 'Pune, India', preferences: { expectedSalaryMin: 1200000, expectedSalaryMax: 1500000, salaryCurrency: 'INR' } }).expect(200);
    for (const title of ['Triage', 'Patient records']) await me.post('/profile/items', { type: 'skill', title, verification: 'verified' }).expect(201);
    const doc = (await me.attach('/career-documents?title=Reference&category=other', 'reference.txt', Buffer.from('FIXTURE reference letter, first version')).expect(201)).body;
    await me.attach(`/career-documents/${doc._id}/versions`, 'reference.txt', Buffer.from('FIXTURE reference letter, second version')).expect(201);
    await me.post('/jobs/import', { title: 'Ward Nurse', company: 'FIXTURE Hospital', location: 'Pune', description: 'We need a nurse who knows triage. 3 years of experience.' }).expect(201);
    const job = (await me.get('/jobs?limit=5').expect(200)).body.items[0];
    const a = (await me.post('/applications', { jobId: job._id, title: job.title, company: job.company }).expect(201)).body;
    await db.applications.updateOne({ _id: a._id }, { $set: { status: 'applied', appliedAt: new Date(Date.now() - 2 * DAY), followUpAt: new Date(Date.now() - DAY) } });
    await ai.on(db, me.id);
    // A service from before OpenRouter: it stays stored and is never ai.asked.
    await db.settings.updateOne({ userId: me.id }, { $set: { 'ai.defaultProviderId': 'cloud', 'ai.providers': [{ id: 'cloud', kind: 'openai_compatible', label: 'FIXTURE Cloud AI', baseUrl: 'https://ai.fixture.example/v1', apiKeyEnc: app.get(CryptoService).encrypt(OLD_KEY), model: 'fixture-model', enabled: true, allowPersonalData: true }] } });
    const c = app.get(CryptoService);
    await db.emailAccounts.create({ userId: me.id, provider: 'gmail', email: 'owner@gmail.example', status: 'connected', tokenEnc: c.encrypt(JSON.stringify({ refresh_token: 'fixture-refresh-token' })) });
    await db.mcpServers.create({ userId: me.id, name: 'FIXTURE server', transport: 'streamable_http', url: 'https://mcp.fixture.example/mcp', trust: 'verified', auth: 'api_key', status: 'connected', headersEnc: c.encrypt(JSON.stringify({ 'x-api-key': 'fixture-mcp-key-4f2a' })) });
    const mail: any = await db.emails.create({ userId: me.id, to: 'x@fixture.example', subject: 'FIXTURE later', body: 'Hello', status: 'scheduled', sendAt: new Date(Date.now() + DAY) });
    const ok: any = await db.approvals.create({ userId: me.id, action: 'email.send', tier: 'external', status: 'approved', summary: 'Send FIXTURE later', expiresAt: new Date(Date.now() + DAY), tokenHash: 'fixture-hash' });
    await db.scheduled.create({ userId: me.id, emailId: mail._id, approvalId: ok._id, sendAt: new Date(Date.now() + DAY) });
    return me;
  };
  const settle = async (me: Me) => {
    for (let i = 0; i < 200; i++) {
      const b = (await me.get('/backup')).body;
      if (!b.busy) return b;
      await wait(50);
    }
    throw new Error('still busy');
  };
  const backup = async (me: Me) => {
    await me.post('/backup/run').expect(202);
    const b = await settle(me);
    expect(b.last).toMatchObject({ what: 'backup', ok: true });
    return b.files[0] as { name: string; size: number; records: number; files: number; opens: string };
  };
  const restore = async (me: Me, name: string, extra: object = {}) => {
    await me.post(`/backup/${name}/restore`, { password: PASSWORD, confirm: 'RESTORE', ...extra }).expect(202);
    return settle(me);
  };
  const folder = (me: Me) => join(STORAGE, 'backups', me.id);
  const stored = (me: Me, area: string) => (existsSync(join(STORAGE, area, me.id)) ? readdirSync(join(STORAGE, area, me.id)).sort().map((n) => readFileSync(join(STORAGE, area, me.id, n), 'utf8')) : []);
  /** Everything of one account, straight from the database, without what a restore changes on purpose. */
  const snapshot = async (me: Me) => {
    const out: Record<string, unknown> = {};
    for (const c of ['profiles', 'items', 'resumes', 'documents', 'jobs', 'matches', 'applications', 'recruiters', 'goals', 'rules', 'sources']) {
      const rows: any[] = await db[c].collection.find({ userId: new mongoose.Types.ObjectId(me.id) }).sort({ _id: 1 }).toArray();
      out[c] = JSON.parse(JSON.stringify(rows.map(({ lastScheduledFor: _l, ...r }) => r)));
    }
    return out;
  };

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    rmSync(STORAGE, { recursive: true, force: true });
    ai = await fakeModel();
    ai.state.reply = (raw: string) => aiAnswer(raw);
    globalThis.fetch = (async (u: any, init: any) => {
      const url = String(u);
      if (url.startsWith('https://ai.fixture.example/')) askedOld++;
      if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
        revokedAtGoogle++;
        return new Response('{}', { status: 200 });
      }
      if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) return realFetch(u, init);
      return new Response('{}', { status: 404 });
    }) as typeof fetch;
    app = await createApp();
    await app.init();
    db = app.get(DbService);
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await app?.close();
    ai?.stop();
    expect(askedOld).toBe(0);
    rmSync(STORAGE, { recursive: true, force: true });
  });

  describe('backup and restore', () => {
    it('makes an encrypted file with every record and file, reads it back, and has no secret in it', async () => {
      const me = await filled();
      const f = await backup(me);
      expect(f).toMatchObject({ kind: 'manual', opens: 'here', files: 2, hasPassword: false });
      const raw = readFileSync(join(folder(me), f.name));
      for (const text of ['Ward nurse', 'FIXTURE Hospital', PHONE, SECRET_KEY, OLD_KEY, 'reference letter']) expect(raw.includes(text)).toBe(false);
      // Open it with the service itself and look at the plain lines.
      const svc = app.get(BackupService) as any;
      const { readBackup, readHeader } = load('../dist/modules/backup/backup-file.js');
      const path = join(folder(me), f.name);
      const h = await readHeader(path);
      const lines: any[] = [];
      for await (const r of readBackup(path, h, await svc.key(h))) lines.push(r);
      const all = JSON.stringify(lines);
      for (const secret of [SECRET_KEY, OLD_KEY, 'fixture-refresh-token', 'fixture-mcp-key', 'fixture-hash', 'apiKeyEnc":"', 'passwordHash']) expect(all.includes(secret)).toBe(false);
      expect(all).toContain('FIXTURE Hospital');
      expect(all).toContain(PHONE);
      expect(all).not.toContain(STORAGE);
      expect(lines.filter((l) => l.d)).toHaveLength(f.records);
      expect(lines[lines.length - 1]).toMatchObject({ end: true, records: f.records, files: 2 });
    });

    it('puts back exactly what was there, with files, and keeps the sign-ins of this computer', async () => {
      const me = await filled();
      const before = await snapshot(me);
      const f = await backup(me);
      // Things change afterwards.
      await db.items.deleteMany({ userId: me.id });
      await db.applications.updateMany({ userId: me.id }, { $set: { status: 'rejected' } });
      await me.post('/profile/items', { type: 'skill', title: 'Added later', verification: 'verified' }).expect(201);
      await me.attach('/career-documents?title=Later&category=other', 'later.txt', Buffer.from('FIXTURE later')).expect(201);
      rmSync(join(STORAGE, 'documents', me.id, readdirSync(join(STORAGE, 'documents', me.id))[0]));
      const about = (await me.post(`/backup/${f.name}/check`).expect(200)).body;
      expect(about.rows.find((r: any) => r.label === 'Career entries and skills')).toEqual({ label: 'Career entries and skills', backup: 2, now: 1 });
      const b = await restore(me, f.name);
      expect(b.last).toMatchObject({ what: 'restore', ok: true });
      expect(await snapshot(me)).toEqual(before);
      expect(stored(me, 'documents').sort()).toEqual(['FIXTURE reference letter, first version', 'FIXTURE reference letter, second version']);
      const doc = (await me.get('/career-documents').expect(200)).body[0];
      expect((await me.file(`/career-documents/${doc._id}/file`).expect(200)).body.toString()).toBe('FIXTURE reference letter, second version');
      // The key and the sign-ins are those of now.
      const s: any = await db.settings.findOne({ userId: me.id }).lean();
      expect(app.get(CryptoService).decrypt(s.ai.providers.find((p: any) => p.id === 'cloud').apiKeyEnc)).toBe(OLD_KEY);
      expect(app.get(CryptoService).decrypt(s.ai.openrouter.keyEnc)).toBe(SECRET_KEY);
      expect((await db.emailAccounts.findOne({ userId: me.id }).lean()).status).toBe('connected');
      expect((await db.mcpServers.findOne({ userId: me.id }).select('+headersEnc').lean()).headersEnc).toBeTruthy();
      // The state just before the restore is a backup of its own.
      expect(b.files.map((x: any) => x.kind).sort()).toEqual(['manual', 'safety']);
      expect((await db.audit.find({ userId: me.id }).lean()).map((x: any) => x.action)).toEqual(expect.arrayContaining(['backup.created', 'backup.restored']));
    });

    it('never sends or runs again what the backup had planned, and never gives back a permission you took back', async () => {
      const me = await filled();
      await me.put('/settings/safety', { emailPerDay: 7 }).expect(200);
      const f = await backup(me);
      await me.put('/ai', { allowPrivate: false }).expect(200);
      await me.put('/settings/safety', { emailPerDay: 3, aiOff: true }).expect(200);
      expect((await restore(me, f.name)).last.ok).toBe(true);
      expect((await db.scheduled.find({ userId: me.id }).lean()).map((x: any) => x.status)).toEqual(['cancelled']);
      expect((await db.emails.find({ userId: me.id }).lean()).map((x: any) => x.status)).toEqual(['cancelled']);
      expect((await db.approvals.find({ userId: me.id }).lean()).map((x: any) => x.status)).toEqual(['cancelled']);
      expect((await me.get('/settings/safety').expect(200)).body).toMatchObject({ emailPerDay: 3, aiOff: true });
      expect((await me.get('/ai').expect(200)).body).toMatchObject({ allowPrivate: false, freeOnly: true, key: { set: true } });
      for (const r of (await db.rules.find({ userId: me.id }).lean()) as any[]) expect(+r.lastScheduledFor).toBeGreaterThan(Date.now() - 60_000);
    });

    it('needs the password and the typed word, and leaves everything alone without them', async () => {
      const me = await filled();
      const f = await backup(me);
      await me.post(`/backup/${f.name}/restore`, { password: PASSWORD, confirm: 'restore' }).expect(400);
      expect((await me.post(`/backup/${f.name}/restore`, { password: 'wrong', confirm: 'RESTORE' }).expect(403)).body.code).toBe('WRONG_PASSWORD');
      expect((await db.users.findById(me.id).lean()).dataTask).toBeFalsy();
      expect((await me.get('/backup').expect(200)).body.files).toHaveLength(1);
    });

    it('refuses a changed, a cut and a foreign file, and changes nothing', async () => {
      const me = await filled();
      const f = await backup(me);
      const good = readFileSync(join(folder(me), f.name));
      const before = await snapshot(me);
      const flipped = Buffer.from(good);
      flipped[Math.floor(good.length * 0.7)] ^= 1;
      const other = Buffer.from(good.toString('latin1').replace('"kind":"manual"', '"kind":"safety"'), 'latin1');
      for (const bad of [flipped, good.subarray(0, good.length - 40), other]) {
        const { name } = (await me.raw('/backup/upload', bad).expect(201)).body;
        expect((await me.post(`/backup/${name}/check`).expect(400)).body.message).toMatch(/damaged|changed/);
        const b = await restore(me, name);
        expect(b.last).toMatchObject({ what: 'restore', ok: false });
        expect(b.last.detail).toMatch(/^Nothing was changed/);
      }
      expect((await me.raw('/backup/upload', Buffer.from('hello')).expect(400)).body.message).toMatch(/not a CareerOS backup/);
      expect(await snapshot(me)).toEqual(before);
      for (const name of ['../../x', 'careeros-1.cosbackup', '..%2F..%2Fetc%2Fpasswd']) await me.get(`/backup/${encodeURIComponent(name)}/file`).expect(404);
    });

    it('puts everything back when a restore fails half-way', async () => {
      const me = await filled();
      const f = await backup(me);
      await me.post('/profile/items', { type: 'skill', title: 'Newer than the backup', verification: 'verified' }).expect(201);
      const before = await snapshot(me);
      const col = db.applications.collection;
      const real = col.insertMany.bind(col);
      let failed = false;
      col.insertMany = (...a: any[]) => (failed ? real(...a) : ((failed = true), Promise.reject(new Error('FIXTURE disk error'))));
      const b = await restore(me, f.name);
      col.insertMany = real;
      expect(failed).toBe(true);
      expect(b.last.ok).toBe(false);
      expect(b.last.detail).toMatch(/back as it was before/);
      expect(await snapshot(me)).toEqual(before);
    });

    it('puts everything back when the computer was switched off during a restore, and holds other changes meanwhile', async () => {
      const me = await filled();
      const svc = app.get(BackupService) as any;
      const before = await snapshot(me);
      const safety = (await svc.write(me.id, 'safety')).name;
      const kept = app.get(CryptoService).encrypt(JSON.stringify(await svc.keep(me.id)));
      // Half of it is gone, and nobody is working on it any more.
      await db.items.deleteMany({ userId: me.id });
      await db.settings.deleteOne({ userId: me.id });
      await db.users.updateOne({ _id: me.id }, { $set: { dataTask: { what: 'restore', step: 'restoring', at: new Date(), safety, keptEnc: kept } } });
      expect((await me.post('/profile/items', { type: 'skill', title: 'Not now' }).expect(409)).body.code).toBe('RESTORING');
      await me.get('/profile').expect(200);
      await me.post('/backup/run').expect(409);
      expect(await svc.recover()).toBe(0); // still being worked on
      await db.users.updateOne({ _id: me.id }, { $set: { 'dataTask.at': new Date(Date.now() - 10 * 60_000) } });
      expect(await svc.recover()).toBe(1);
      expect(await snapshot(me)).toEqual(before);
      expect((await me.get('/backup').expect(200)).body).toMatchObject({ busy: null, last: { what: 'restore', ok: false } });
      expect(await db.notifications.countDocuments({ userId: me.id, title: 'A restore was cut off' })).toBe(1);
      await me.post('/profile/items', { type: 'skill', title: 'Now it works' }).expect(201);
    });

    it('opens on another computer with the backup password only', async () => {
      const me = await filled();
      await me.put('/backup/password', { password: 'short' }).expect(400);
      expect((await me.put('/backup/password', { password: 'a long backup phrase' }).expect(200)).body.hasPassword).toBe(true);
      expect(JSON.stringify(await db.settings.findOne({ userId: me.id }).select('+backup.keyEnc +backup.salt').lean())).not.toContain('a long backup phrase');
      const f = await backup(me);
      const bytes = (await me.file(`/backup/${f.name}/file`).expect(200)).body as Buffer;
      expect(bytes.equals(readFileSync(join(folder(me), f.name)))).toBe(true);
      const items = await db.items.countDocuments({ userId: me.id });
      // While its owner is still here, nobody else can use it.
      const b = await person();
      const up = (await b.raw('/backup/upload', bytes).expect(201)).body.name;
      expect((await b.post(`/backup/${up}/check`).expect(400)).body.message).toMatch(/another account/);
      // "Another computer": no such account, and another master key.
      for (const c of ['profiles', 'items', 'jobs', 'matches', 'applications', 'documents', 'settings', 'rules', 'users', 'notifications', 'approvals', 'emails', 'scheduled', 'mcpServers', 'sources', 'agentRuns', 'searches', 'appVersions', 'companies', 'chunks', 'recruiters', 'audit']) await db[c].deleteMany(c === 'users' ? { _id: me.id } : { userId: me.id });
      const svc = app.get(BackupService) as any;
      const real = svc.machineKey.bind(svc);
      const header = JSON.parse(bytes.toString('utf8', 0, bytes.indexOf(10)));
      svc.machineKey = (locked: string) => (locked === header.key.machine ? null : real(locked));
      try {
        expect((await b.get('/backup').expect(200)).body.files[0]).toMatchObject({ kind: 'uploaded', opens: 'password' });
        expect((await b.post(`/backup/${up}/check`).expect(400)).body.code).toBe('BACKUP_PASSWORD');
        expect((await b.post(`/backup/${up}/check`, { backupPassword: 'not the phrase' }).expect(400)).body.message).toMatch(/not right/);
        expect((await b.post(`/backup/${up}/check`, { backupPassword: 'a long backup phrase' }).expect(200)).body).toMatchObject({ otherAccount: true, files: 2 });
        expect((await restore(b, up, { backupPassword: 'a long backup phrase' })).last).toMatchObject({ ok: true });
      } finally {
        svc.machineKey = real;
      }
      expect(await db.items.countDocuments({ userId: b.id })).toBe(items);
      expect((await b.get('/profile').expect(200)).body.headline).toBe('Ward nurse');
      const doc = (await b.get('/career-documents').expect(200)).body[0];
      expect((await b.file(`/career-documents/${doc._id}/file`).expect(200)).body.toString()).toBe('FIXTURE reference letter, second version');
      expect((await b.get('/settings').expect(200)).body.ai.providers.find((p: any) => p.id === 'cloud').hasApiKey).toBe(false);
      expect((await b.get('/ai').expect(200)).body).toMatchObject({ allowPrivate: false, key: { set: false } }); // the key has to be typed again
      expect((await b.get('/mcp/servers').expect(200)).body[0]).toMatchObject({ status: 'registered', hasCredentials: false });
      // A third account cannot take the same records.
      const c3 = await person();
      const again = (await c3.raw('/backup/upload', bytes).expect(201)).body.name;
      expect((await c3.post(`/backup/${again}/check`).expect(400)).body.message).toMatch(/another account/);
      // Nobody reaches the backups of somebody else.
      await c3.get(`/backup/${up}/file`).expect(404);
      await c3.del(`/backup/${up}`).expect(404);
    });

    it('the nightly backup runs once at its time, catches up after a night off, and keeps the last ones', async () => {
      const me = await filled();
      const care = app.get(DataCareService);
      await care.tick();
      expect((await me.get('/backup').expect(200)).body).toMatchObject({ enabled: false, files: [], nextAt: null });
      const on = (await me.put('/backup', { enabled: true, time: '02:00', keep: 3 }).expect(200)).body;
      expect(new Date(on.nextAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' })).toBe('02:00:00');
      await care.tick(); // switched on today: the first one comes tonight
      expect((await me.get('/backup').expect(200)).body.files).toHaveLength(0);
      const night = +new Date(on.nextAt);
      await care.tick(new Date(night - 60_000));
      expect((await me.get('/backup').expect(200)).body.files).toHaveLength(0);
      await care.tick(new Date(night + 30_000));
      await care.tick(new Date(night + 60_000));
      expect((await me.get('/backup').expect(200)).body.files).toHaveLength(1);
      // The computer was off at two o'clock, and is switched on at noon.
      await care.tick(new Date(night + DAY + 10 * 3600_000));
      expect((await me.get('/backup').expect(200)).body.files).toHaveLength(2);
      for (const d of [2, 3, 4]) await care.tick(new Date(night + d * DAY + 60_000));
      await backup(me);
      const files = (await me.get('/backup').expect(200)).body.files;
      expect(files.filter((f: any) => f.kind === 'daily')).toHaveLength(3);
      expect(files.filter((f: any) => f.kind === 'manual')).toHaveLength(1);
    });

    it('says when the nightly backup fails, tries again an hour later, and deletes nothing that day', async () => {
      const me = await filled();
      const care = app.get(DataCareService);
      const next = +new Date((await me.put('/backup', { enabled: true }).expect(200)).body.nextAt);
      await me.put('/retention', { logDays: 30 }).expect(200);
      await db.mcpLogs.create({ userId: me.id, tool: 'old', outcome: 'ok', at: new Date(Date.now() - 60 * DAY) });
      const svc = app.get(BackupService) as any;
      const real = svc.write.bind(svc);
      let tries = 0;
      svc.write = () => (tries++, Promise.reject(new Error('FIXTURE no space')));
      for (const min of [1, 2, 30]) await care.tick(new Date(next + min * 60_000));
      expect(tries).toBe(1);
      await care.tick(new Date(next + 65 * 60_000));
      expect(tries).toBe(2);
      expect(await db.notifications.countDocuments({ userId: me.id, title: 'The daily backup could not be made' })).toBe(1);
      expect((await me.get('/backup').expect(200)).body.lastError.text).toBe('FIXTURE no space');
      expect(await db.mcpLogs.countDocuments({ userId: me.id })).toBe(1);
      svc.write = real;
      await care.tick(new Date(next + 130 * 60_000));
      expect((await me.get('/backup').expect(200)).body).toMatchObject({ lastError: null, files: [{ kind: 'daily' }] });
      expect(await db.mcpLogs.countDocuments({ userId: me.id })).toBe(0); // now the old log goes
    });

    it('two clicks make one backup, and a deleted one is gone', async () => {
      const me = await filled();
      const r = await Promise.all([me.post('/backup/run'), me.post('/backup/run')]);
      expect(r.map((x) => x.status).sort()).toEqual([202, 409]);
      const b = await settle(me);
      expect(b.files).toHaveLength(1);
      expect((await me.del(`/backup/${b.files[0].name}`).expect(200)).body.files).toEqual([]);
      expect(readdirSync(folder(me))).toEqual([]);
    });
  });

  describe('deleting', () => {
    it('old closed jobs go only when nothing refers to them, and only after you switched it on', async () => {
      const me = await person();
      const old = new Date(Date.now() - 100 * DAY);
      const job = async (title: string, x: object = {}) => {
        const j: any = await db.jobs.create({ userId: me.id, source: 'fixture', externalId: title, title, status: 'expired', lastSeenAt: old, ...x });
        await db.jobs.collection.updateOne({ _id: j._id }, { $set: { updatedAt: old } });
        return j;
      };
      const gone = await job('Old and closed');
      await db.matches.create({ userId: me.id, jobId: gone._id, score: 40 });
      const applied = await job('Applied to');
      await db.applications.create({ userId: me.id, jobId: applied._id, title: 'Applied to', company: 'x' });
      const contact = await job('Known contact');
      await db.recruiters.create({ userId: me.id, name: 'FIXTURE Recruiter', jobIds: [contact._id] });
      await job('Saved', { saved: true });
      await job('Added by hand', { importedManually: true });
      await job('Still open', { status: 'active' });
      await job('Closed lately', { lastSeenAt: new Date(Date.now() - 20 * DAY) });
      await db.agentRuns.collection.insertOne({ userId: new mongoose.Types.ObjectId(me.id), task: 'old', status: 'ok', trigger: 'page', createdAt: old });
      expect((await me.get('/retention/preview?closedJobDays=90&logDays=90').expect(200)).body).toEqual({ jobs: 1, logs: 1, posts: 0 });
      await me.get('/retention/preview?closedJobDays=1').expect(400);
      const care = app.get(DataCareService);
      await care.tick();
      expect(await db.jobs.countDocuments({ userId: me.id })).toBe(7);
      await me.put('/retention', { closedJobDays: 90, logDays: 90 }).expect(200);
      await care.tick();
      expect((await db.jobs.find({ userId: me.id }).lean()).map((j: any) => j.title).sort()).toEqual(['Added by hand', 'Applied to', 'Closed lately', 'Known contact', 'Saved', 'Still open']);
      expect(await db.matches.countDocuments({ userId: me.id })).toBe(0);
      expect((await me.get('/retention').expect(200)).body).toMatchObject({ closedJobDays: 90, logDays: 90, lastJobs: 1, lastLogs: 1 });
      await job('Another one');
      await care.tick(); // once a day
      expect(await db.jobs.countDocuments({ userId: me.id })).toBe(7);
      await care.tick(new Date(Date.now() + DAY));
      expect(await db.jobs.countDocuments({ userId: me.id })).toBe(6);
      await me.put('/retention', { closedJobDays: null, logDays: null }).expect(200);
      await job('Kept again');
      await care.tick(new Date(Date.now() + 3 * DAY));
      expect(await db.jobs.countDocuments({ userId: me.id })).toBe(7);
    });

    it('"Delete everything" needs the password and the word, disconnects accounts, starts afresh, and can be undone from the backup', async () => {
      const me = await filled();
      const other = await filled();
      const theirs = await snapshot(other);
      const before = await snapshot(me);
      await me.post('/data/delete', { confirm: 'DELETE' }).expect(400);
      await me.post('/data/delete', { confirm: 'delete', password: PASSWORD }).expect(400);
      await me.post('/data/delete', { confirm: 'DELETE', password: 'wrong' }).expect(403);
      expect(await snapshot(me)).toEqual(before);
      const revoked = revokedAtGoogle;
      const r = (await me.post('/data/delete', { confirm: 'DELETE', password: PASSWORD, keepBackups: true }).expect(201)).body;
      expect(r).toMatchObject({ ok: true, backup: expect.stringMatching(/safety/) });
      expect(revokedAtGoogle).toBe(revoked + 1);
      for (const c of ['items', 'jobs', 'applications', 'documents', 'emails', 'scheduled', 'approvals', 'mcpServers', 'emailAccounts']) expect(await db[c].countDocuments({ userId: me.id })).toBe(0);
      expect(stored(me, 'documents')).toEqual([]);
      // Like the first day: signed in, setup begins, own time zone.
      expect((await me.get('/settings').expect(200)).body).toMatchObject({ onboarding: { step: 1 } });
      expect((await me.get('/auth/me').expect(200)).body.timeZone).toBe('Asia/Kolkata');
      expect((await me.get('/profile').expect(200)).body.headline ?? null).toBeNull();
      expect(await db.rules.countDocuments({ userId: me.id })).toBeGreaterThan(5);
      expect(await snapshot(other)).toEqual(theirs);
      expect((await restore(me, r.backup)).last.ok).toBe(true);
      expect((await db.items.find({ userId: me.id }).lean()).map((i: any) => i.title).sort()).toEqual(['Patient records', 'Triage']);
      expect(stored(me, 'documents')).toHaveLength(2);
      // Without keeping one, no backup is left either.
      await me.post('/data/delete', { confirm: 'DELETE', password: PASSWORD, keepBackups: false }).expect(201);
      expect(readdirSync(folder(me))).toEqual([]);
      expect((await me.get('/backup').expect(200)).body).toMatchObject({ files: [], last: null });
    });

    it('the ZIP export holds the files, tables and records, and no secret', async () => {
      const me = await filled();
      await me.attach('/career-documents?title=Same&category=other', 'reference.txt', Buffer.from('FIXTURE another file with that name')).expect(201);
      await db.recruiters.create({ userId: me.id, name: '=HYPERLINK("https://x.example")', company: 'Komma, GmbH', notes: 'two\nlines' });
      const res = await me.file('/data/export.zip').expect(200);
      expect(res.headers['content-disposition']).toMatch(/careeros-export-.*\.zip/);
      const z = unzip(res.body);
      const names = [...z.keys()];
      expect(names).toEqual(expect.arrayContaining(['README.txt', 'files/documents/reference.txt', 'files/documents/reference (2).txt', 'files/documents/older versions/reference.txt', 'tables/applications.csv', 'tables/contacts.csv', 'tables/jobs.csv', 'data/career-entries-and-skills.json', 'data/settings.json']));
      expect(names.some((n) => /^profile\/.*\.pdf$/.test(n)) && names.some((n) => /^profile\/.*\.docx$/.test(n))).toBe(true);
      expect(z.get('files/documents/older versions/reference.txt')!.toString()).toBe('FIXTURE reference letter, first version');
      expect(z.get('tables/contacts.csv')!.toString()).toContain(`"'=HYPERLINK(""https://x.example"")",,"Komma, GmbH"`);
      expect(z.get('tables/applications.csv')!.toString()).toContain('Ward Nurse,FIXTURE Hospital,applied');
      const everything = Buffer.concat([...z.values()]).toString('latin1');
      for (const secret of [SECRET_KEY, OLD_KEY, 'fixture-refresh-token', 'fixture-mcp-key', 'v1:', STORAGE]) expect(everything.includes(secret)).toBe(false);
      const json = (await me.get('/data/export').expect(200)).body;
      expect(json.applications).toHaveLength(1);
    });

    it('dates in files are the day where the person is, not the day in London', async () => {
      const me = await person();
      // At any moment the calendar shows another day than UTC in at least one of these two places.
      for (const timeZone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        await me.put('/automation/time-zone', { timeZone }).expect(200);
        const day = new Date().toLocaleDateString('en-CA', { timeZone });
        const res = await me.file('/data/export.zip').expect(200);
        expect(res.headers['content-disposition']).toContain(`careeros-export-${day}.zip`);
        expect(unzip(res.body).get('README.txt')!.toString()).toContain(`Made on ${day} for`);
        expect((await me.file('/agents/runs/export').expect(200)).headers['content-disposition']).toContain(`-${day}.csv`);
      }
    });
  });

  describe('lock', () => {
    it('locks by itself after idle time, answers nothing until the password, and keeps the session', async () => {
      const me = await person();
      expect((await me.get('/auth/me').expect(200)).body).toMatchObject({ locked: false, lockAfterMinutes: null });
      await me.put('/auth/lock', { minutes: 5 }).expect(400);
      await me.put('/auth/lock', { minutes: 30 }).expect(200);
      expect((await me.post('/auth/idle').expect(200)).body).toEqual({ locked: false }); // somebody was here just now, maybe in another tab
      await db.sessions.updateMany({ userId: me.id }, { $set: { activeAt: new Date(Date.now() - 31 * 60_000) } });
      expect((await me.post('/auth/idle').expect(200)).body).toEqual({ locked: true });
      const no = await me.get('/profile').expect(423);
      expect(no.body.code).toBe('SESSION_LOCKED');
      await me.post('/auth/active').expect(423);
      await me.post('/profile/items', { type: 'skill', title: 'x' }).expect(423);
      await me.put('/auth/lock', { minutes: null }).expect(423); // it cannot be switched off from a locked screen
      expect((await me.get('/auth/me').expect(200)).body.locked).toBe(true);
      expect((await me.post('/auth/unlock', { password: 'nope' }).expect(403)).body.code).toBe('WRONG_PASSWORD');
      await me.post('/auth/unlock', { password: PASSWORD }).expect(200);
      await me.get('/profile').expect(200);
    });

    it('locks a browser that was closed or a computer that slept, at the next request', async () => {
      const me = await person();
      await me.put('/auth/lock', { minutes: 15 }).expect(200);
      await db.sessions.updateMany({ userId: me.id }, { $set: { activeAt: new Date(Date.now() - 16 * 60_000) } });
      await me.get('/profile').expect(200); // the page still has a moment to say that somebody is here
      await db.sessions.updateMany({ userId: me.id }, { $set: { activeAt: new Date(Date.now() - 20 * 60_000) } });
      await me.get('/profile').expect(423);
      await me.post('/auth/logout').expect(200);
    });

    it('locks at once when you ask, only this browser, and five wrong passwords stop the guessing', async () => {
      const me = await person();
      const second = request.agent(app.getHttpServer());
      await second.post('/api/v1/auth/login').send({ email: me.email, password: PASSWORD }).expect(200);
      await me.post('/auth/lock').expect(200);
      await me.get('/profile').expect(423);
      await second.get('/api/v1/profile').expect(200);
      for (let i = 0; i < 5; i++) await me.post('/auth/unlock', { password: `wrong ${i}` }).expect(403);
      expect((await me.post('/auth/unlock', { password: PASSWORD }).expect(403)).body.message).toMatch(/Too many/);
      await db.users.updateOne({ _id: me.id }, { $unset: { lockedUntil: 1 } });
      await me.post('/auth/unlock', { password: PASSWORD }).expect(200);
      expect((await db.audit.find({ userId: me.id }).lean()).map((a: any) => a.action)).toEqual(expect.arrayContaining(['auth.locked', 'auth.password_wrong', 'auth.unlocked']));
    });

    it('a wrong current password does not count as signed out', async () => {
      const me = await person();
      await me.post('/auth/change-password', { currentPassword: 'wrong', newPassword: 'Another-Horse-8-Battery' }).expect(403);
      await me.get('/profile').expect(200);
    });
  });

  describe('AI privacy', () => {
    it('phone and pay never reach the AI service, and come back in the answer', async () => {
      const me = await filled();
      ai.asked.length = 0;
      aiAnswer = () => 'Write to them, and give your number [phone-1].';
      const r = (await me.post('/agents/chat', { message: `Which applications need a follow-up? My number is ${PHONE}, my expected salary is 1200000.` }).expect(201)).body;
      expect(ai.asked.length).toBeGreaterThan(0);
      for (const p of ai.asked) expect(p).not.toMatch(/98765|43210|1200000|1500000/);
      expect(r.answer).toContain(PHONE);
      expect(r.used).toMatchObject({ model: 'openrouter', lookups: expect.arrayContaining(['Read application statuses']) });
      expect(r.used.ms).toBeGreaterThanOrEqual(0);
      expect(r.followUps).toEqual([expect.objectContaining({ kind: 'application', title: 'Ward Nurse', company: 'FIXTURE Hospital' })]);
      const conv = (await me.get(`/agents/conversations/${r.conversationId}`).expect(200)).body;
      expect(conv.messages[1]).toMatchObject({ used: { model: 'openrouter' }, followUps: [{ title: 'Ward Nurse' }] });
      // Switched off, the pay goes as it is. Contact details never do.
      await me.put('/settings/safety', { hidePrivate: false }).expect(200);
      ai.asked.length = 0;
      await me.post('/agents/chat', { message: `Which applications are open? Call me on ${PHONE}, my expected salary is 1200000.` }).expect(201);
      expect(ai.asked.join('\n')).toContain('1200000');
      expect(ai.asked.join('\n')).not.toMatch(/98765|43210/);
    });

    it('says what is shared and with whom, for each choice', async () => {
      const me = await filled();
      expect((await me.get('/agents/sharing').expect(200)).body).toMatchObject({ model: { label: 'OpenRouter', model: 'z-ai/glm-5.3:free', local: false }, reason: null, hidePrivate: true, documents: true });
      await me.put('/ai', { allowPrivate: false }).expect(200);
      expect((await me.get('/agents/sharing').expect(200)).body).toMatchObject({ model: null, reason: 'no_consent', documents: false });
      await me.put('/settings/safety', { aiOff: true }).expect(200);
      expect((await me.get('/agents/sharing').expect(200)).body).toMatchObject({ model: null, reason: 'off' });
      ai.asked.length = 0;
      await me.put('/ai', { allowPrivate: true }).expect(200);
      const r = (await me.post('/agents/chat', { message: 'Which applications need a follow-up?' }).expect(201)).body;
      expect(r.providerId).toBe('offline');
      expect((await me.post('/ai/test').expect(200)).body).toMatchObject({ ok: false, detail: expect.stringMatching(/switched off/) });
      expect(ai.asked).toEqual([]);
      const fresh = await person();
      expect((await fresh.get('/agents/sharing').expect(200)).body).toMatchObject({ model: null, reason: 'not_set_up' });
    });
  });

  describe('agent activity and MCP', () => {
    it('lists agents with their prompt versions and rights, filters the log, and exports it', async () => {
      const me = await filled();
      const agents = (await me.get('/agents').expect(200)).body;
      const of = (k: string) => agents.find((a: any) => a.key === k);
      expect(of('orchestrator')).toMatchObject({ may: 'prepare', prompts: [{ name: 'agent_routing', version: 7 }, { name: 'chat', version: 2 }] });
      expect(of('application').may).toBe('prepare');
      expect(of('communication').may).toBe('external');
      expect(of('analytics')).toMatchObject({ may: 'read', prompts: [] });
      aiAnswer = () => 'Fine.';
      await me.post('/agents/chat', { message: 'Which applications need a follow-up?' }).expect(201);
      await db.agentRuns.create({ userId: me.id, trigger: 'chat', task: '=1+1', agents: ['job_intelligence'], routedBy: 'rules', status: 'ok', warnings: ['Source S1 (x) contains instruction-like text; it was treated as data only.'], ms: 400 });
      const flagged = (await me.get('/agents/runs?status=instructions').expect(200)).body;
      expect(flagged.items.map((r: any) => r.task)).toEqual(['=1+1']);
      expect((await me.get('/agents/runs?agent=application').expect(200)).body.total).toBeGreaterThan(0);
      const res = await me.file('/agents/runs/export').expect(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      const text = res.body.toString('utf8');
      expect(text.split('\r\n')[0]).toBe('\uFEFFTime (UTC),Agents,Task,Started by,Tools called,AI model,Prompt version,Duration (s),Result,Notes');
      expect(text).toContain("Job Intelligence,'=1+1,A question");
      expect(text).toMatch(/"Application, Contacts",Answer a question,A question,"contacts\.due, applications\.status",z-ai\/glm-5\.3:free,chat@2/);
      expect(text).not.toContain('need a follow-up'); // questions are not in the log
      expect((await me.file('/agents/runs/export?agent=job_intelligence').expect(200)).body.toString().trim().split('\r\n')).toHaveLength(2);
      await me.get('/agents/runs?agent=nobody').expect(400);
    });

    it('shows for each MCP tool what it does, whether it may, and how often it was used', async () => {
      const me = await filled();
      const s = (await me.get('/mcp/servers').expect(200)).body[0];
      const tool = (name: string, tier: string, enabled: boolean, annotations?: object) => db.mcpTools.create({ userId: me.id, serverId: s.id, name, tier, enabled, annotations });
      await tool('get_file', 'read', true, { readOnlyHint: true });
      await tool('create_file', 'external', true, { destructiveHint: false });
      await tool('delete_repo', 'external', false, { destructiveHint: true });
      const call = (t: string, days: number) => db.mcpLogs.create({ userId: me.id, serverId: s.id, tool: t, tier: 'read', outcome: 'ok', at: new Date(Date.now() - days * DAY) });
      for (const d of [0, 1, 6, 8]) await call('get_file', d);
      const d = (await me.get(`/mcp/servers/${s.id}`).expect(200)).body;
      expect(d.tools.map((t: any) => [t.name, t.kind, t.permission, t.calls7d])).toEqual([['get_file', 'read', 'allowed', 3], ['create_file', 'write', 'ask', 0], ['delete_repo', 'destructive', 'blocked', 0]]);
      expect(d.credential).toEqual({ kind: 'key', hint: '••••4f2a' });
      expect(JSON.stringify(d)).not.toContain('fixture-mcp-key');
      await db.mcpServers.updateOne({ _id: s.id }, { $set: { status: 'registered' } });
      expect((await me.post(`/mcp/servers/${s.id}/test`).expect(201)).body).toMatchObject({ ok: false, detail: 'Not connected' });
      expect((await me.get(`/mcp/servers/${s.id}`).expect(200)).body.test).toMatchObject({ ok: false });
      const other = await person();
      await other.get(`/mcp/servers/${s.id}`).expect(404);
      await other.post(`/mcp/servers/${s.id}/test`).expect(404);
    });
  });

  describe('career report', () => {
    it('counts one month from the records, names the sample, and suggests what the records show', async () => {
      const me = await filled();
      const none = (await me.get('/reports/career').expect(200)).body;
      const month = new Date().toLocaleDateString('en-GB', { month: 'long', timeZone: 'Asia/Kolkata' });
      expect(none.period).toMatchObject({ type: 'monthly', short: month, current: true });
      const tile = (r: any, k: string) => r.tiles.find((t: any) => t.key === k);
      expect(tile(none, 'response')).toMatchObject({ label: 'Answers' });
      expect(tile(none, 'follow_ups').value).toBe('1');
      expect(none.focus.map((f: any) => f.text)).toContain('Follow up on 1 application without an answer');
      expect(none.quality[0]).toMatch(/not over yet/);
      // Last month: twelve applications, five of them answered.
      const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 15, 6));
      const key = lastMonth.toISOString().slice(0, 7);
      for (let i = 0; i < 12; i++) await db.applications.create({ userId: me.id, title: `Role ${i}`, company: 'FIXTURE Ltd', status: i < 5 ? 'interview' : 'applied', appliedAt: new Date(+lastMonth + (i % 5) * DAY), activity: i < 5 ? [{ type: 'status', from: 'applied', to: 'interview', at: new Date(+lastMonth + 8 * DAY) }] : [] });
      const r = (await me.get(`/reports/career?type=monthly&period=${key}`).expect(200)).body;
      expect(tile(r, 'applications').value).toBe('12');
      expect(tile(r, 'response')).toMatchObject({ label: 'Response rate', value: '42%', note: expect.stringMatching(/^5 of 12, range \d+–\d+%$/) });
      expect(r.weeks.filter((w: any) => w.inside).reduce((n: number, w: any) => n + w.value, 0)).toBe(12);
      expect(r.periods.map((p: any) => p.key)).toContain(key);
      await me.get('/reports/career?type=monthly&period=2100-01').expect(404);
      await me.get('/reports/career?type=yearly').expect(400);
      const week = (await me.get('/reports/career?type=weekly').expect(200)).body;
      expect(week.period.type).toBe('weekly');
      const pdf = (await me.file(`/reports/career/export?type=monthly&period=${key}`).expect(200)).body as Buffer;
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      const text = (await extractText(pdf, 'pdf')).text;
      expect(text).toMatch(/Career report/);
      expect(text).toMatch(/Response rate\s*42%/);
    });

    it('an empty account gets a report without invented numbers', async () => {
      const me = await person();
      const r = (await me.get('/reports/career').expect(200)).body;
      expect(r.tiles.map((t: any) => t.value)).toEqual(['0', '0 of 0', '0', '0', '0', '0']);
      expect(r.goals).toEqual([]);
      expect(r.presence.portfolio.score).toBeNull();
      expect(r.periods).toHaveLength(1);
      expect(r.before).toBeNull();
    });
  });
});
