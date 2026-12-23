/**
 * Backup and restore of one account, inside the app. A backup holds every record and every uploaded file of the account. It
 * holds no password, key or sign-in: on this computer those stay as they are, on another one you sign in again.
 *
 * A restore first reads the whole file to see that it is sound, then makes a safety backup of what is there now, and only then
 * replaces the data. If that fails half-way, or the computer is switched off, the safety backup is put back.
 */
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { mongo, Types } from 'mongoose';
import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, statfsSync } from 'node:fs';
import { readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { dayIn, fileSize, shiftDay, zonedTime, type BackupKind } from '@careeros/shared';
import { CryptoService } from '../../common/crypto.service';
import { config } from '../../config';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { DataUpgrades } from '../../database/upgrades';
import { SIGN_IN_FIELDS, USER_COLLECTIONS, mapPaths, without, type UserCollection } from '../../database/user-data';
import { STORAGE_AREAS } from '../storage/storage.service';
import { NotificationsService } from '../notifications/notifications';
import { DamagedBackup, lockKey, passwordKey, readBackup, readHeader, unlockKey, writeBackup, type OpenedHeader } from './backup-file';

const { EJSON } = mongo.BSON;
const oid = (id: string) => new Types.ObjectId(id);

/** The search index is built again from the records. Access tokens for other programs stay as they are now. */
const LEFT_OUT = new Set<UserCollection>(['chunks', 'apiTokens']);
const COLLECTIONS = USER_COLLECTIONS.filter((c) => !LEFT_OUT.has(c));
const AREAS = STORAGE_AREAS;
const NAME = /^careeros-\d{8}-\d{6}-[a-z0-9]{4}-(daily|manual|safety|uploaded)\.cosbackup$/;
const STALE_MS = 2 * 60_000;
const BATCH = 500;
const BATCH_BYTES = 8 * 1024 * 1024;
const ELSEWHERE = 'This backup belongs to another account on this computer. Sign in there to restore it.';
const NOT_SENT = 'A backup was restored. Look at it again before it is sent.';

export type TaskStep = 'reading' | 'safety' | 'writing' | 'checking' | 'restoring' | 'undoing';
export interface TaskResult {
  what: 'backup' | 'restore';
  ok: boolean;
  at: Date;
  detail: string;
  file?: string | null;
}
/** What stays as it is now, whatever the backup says. */
interface Kept {
  backup?: any;
  retention?: any;
  safety?: any;
  digest?: any;
  githubTokenEnc?: string | null;
  openrouter?: any;
  providers: Array<{ id: string; apiKeyEnc?: string | null; allowPersonalData?: boolean }>;
  servers: Array<{ id: string; authEnc?: string; headersEnc?: string; status?: string }>;
  toolsOff: string[];
}

@Injectable()
export class BackupService {
  private readonly log = new Logger('Backup');
  private readonly root = resolve(config().STORAGE_DIR);
  private readonly dir = resolve(config().BACKUP_DIR ?? join(config().STORAGE_DIR, 'backups'));
  /** Set by the scheduler: schedules follow the restored rules. */
  onRestored: () => Promise<void> = async () => undefined;

  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly upgrades: DataUpgrades,
  ) {}

  // ---------- files ----------

  private folder(userId: string) {
    const d = join(this.dir, userId.replace(/[^a-f0-9]/gi, ''));
    mkdirSync(d, { recursive: true, mode: 0o700 });
    return d;
  }

  private path(userId: string, name: string) {
    if (!NAME.test(name)) throw new NotFoundException('Backup not found');
    return join(this.folder(userId), name);
  }

  private async open(userId: string, name: string): Promise<OpenedHeader & { path: string }> {
    const path = this.path(userId, name);
    if (!(await stat(path).catch(() => null))) throw new NotFoundException('Backup not found');
    try {
      return { ...(await readHeader(path)), path };
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  private newName(kind: BackupKind, at = new Date()) {
    const s = at.toISOString();
    return `careeros-${s.slice(0, 10).replace(/-/g, '')}-${s.slice(11, 19).replace(/:/g, '')}-${randomBytes(2).toString('hex')}-${kind}.cosbackup`;
  }

  async files(userId: string) {
    const names = (await readdir(this.folder(userId)).catch(() => [])).filter((n) => NAME.test(n));
    const rows = await Promise.all(
      names.map(async (name) => {
        const kind = NAME.exec(name)![1] as BackupKind;
        try {
          const { header, size } = await readHeader(join(this.folder(userId), name));
          return { name, kind, createdAt: header.createdAt, size, records: header.records, files: header.files, opens: this.machineKey(header.key.machine) ? ('here' as const) : header.key.password ? ('password' as const) : ('no' as const), hasPassword: !!header.key.password };
        } catch {
          return { name, kind, createdAt: null, size: 0, records: 0, files: 0, opens: 'no' as const, hasPassword: false };
        }
      }),
    );
    return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  private machineKey(locked: string): Buffer | null {
    const k = this.crypto.decrypt(locked);
    return k ? Buffer.from(k, 'base64') : null;
  }

  private freeBytes(): number | null {
    try {
      const s = statfsSync(this.dir);
      return s.bavail * s.bsize;
    } catch {
      return null;
    }
  }

  // ---------- settings ----------

  private async settings(userId: string): Promise<any> {
    const s: any = await this.db.settings.findOne({ userId }).select('+backup.salt +backup.keyEnc').lean();
    return { enabled: false, time: '02:00', keep: 7, ...Object.fromEntries(Object.entries(s?.backup ?? {}).filter(([, v]) => v != null)) };
  }

  /** The last time a daily backup was due, and the next one. */
  private slots(time: string, tz: string, now: Date) {
    const today = dayIn(tz, now);
    const t = zonedTime(today, time, tz);
    return t <= now ? { last: t, next: zonedTime(shiftDay(today, 1), time, tz) } : { last: zonedTime(shiftDay(today, -1), time, tz), next: t };
  }

  async overview(userId: string, now = new Date()) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const [s, tz, user, files]: any[] = await Promise.all([this.settings(userId), this.db.timeZone(userId), this.db.users.findById(userId).select('dataTask lastDataTask').lean(), this.files(userId)]);
    const t = user?.dataTask;
    return {
      enabled: s.enabled,
      time: s.time,
      keep: s.keep,
      nextAt: s.enabled ? this.slots(s.time, tz, now).next : null,
      lastAt: s.lastAt ?? null,
      lastError: s.lastErrorAt && (!s.lastAt || s.lastErrorAt > s.lastAt) ? { at: s.lastErrorAt, text: s.lastError } : null,
      hasPassword: !!s.keyEnc,
      folder: config().BACKUP_DIR_NAME ?? this.dir,
      freeBytes: this.freeBytes(),
      files,
      busy: t && Date.now() - +t.at < STALE_MS ? { what: t.what, step: t.step } : null,
      last: user?.lastDataTask ?? null,
    };
  }

  async update(userId: string, b: { enabled?: boolean; time?: string; keep?: number }) {
    const cur = await this.settings(userId);
    const set: Record<string, unknown> = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined).map(([k, v]) => [`backup.${k}`, v]));
    // Switched on at three in the afternoon: the first one is tonight's, not last night's.
    if (b.enabled && !cur.enabled) set['backup.since'] = new Date();
    if (Object.keys(set).length) await this.db.settings.updateOne({ userId }, { $set: set }, { upsert: true });
    await this.audit.log({ userId, action: 'backup.settings', meta: b });
    return this.overview(userId);
  }

  /** The password itself is never stored, only the key made from it, encrypted. */
  async setPassword(userId: string, password: string | null) {
    if (password === null) await this.db.settings.updateOne({ userId }, { $unset: { 'backup.keyEnc': 1, 'backup.salt': 1 } });
    else {
      const salt = randomBytes(16);
      const key = await passwordKey(password, salt);
      await this.db.settings.updateOne({ userId }, { $set: { 'backup.salt': salt.toString('base64'), 'backup.keyEnc': this.crypto.encrypt(key.toString('base64')) } }, { upsert: true });
    }
    await this.audit.log({ userId, action: password === null ? 'backup.password_removed' : 'backup.password_set' });
    return this.overview(userId);
  }

  // ---------- one piece of work at a time ----------

  /** Waits while a restore runs, so that no automation writes into it. */
  async settled(userId?: string, maxMs = 15 * 60_000) {
    const end = Date.now() + maxMs;
    while (Date.now() < end && (await this.db.users.exists({ ...(userId ? { _id: userId } : {}), 'dataTask.what': 'restore' }))) await new Promise((r) => setTimeout(r, 2000));
  }

  private heartbeat(userId: string) {
    const beat = setInterval(() => void this.db.users.updateOne({ _id: userId, dataTask: { $ne: null } }, { $set: { 'dataTask.at': new Date() } }).catch(() => undefined), 15_000);
    beat.unref();
    return () => clearInterval(beat);
  }
  private finish(userId: string, what: 'backup' | 'restore', last: Omit<TaskResult, 'what' | 'at'>) {
    return this.db.users.updateOne({ _id: userId }, { $unset: { dataTask: 1 }, $set: { lastDataTask: { what, at: new Date(), ...last } } });
  }

  private async claim(userId: string, what: 'backup' | 'restore', step: TaskStep) {
    const free = { $or: [{ dataTask: null }, { 'dataTask.at': { $lt: new Date(Date.now() - STALE_MS) }, 'dataTask.what': 'backup' }] };
    const r = await this.db.users.updateOne({ _id: userId, ...free }, { $set: { dataTask: { what, step, at: new Date() } } });
    if (!r.modifiedCount) throw new ConflictException('A backup or restore is already running. Wait until it has finished.');
    if (what === 'restore' && (await this.db.runs.exists({ userId, status: 'running', startedAt: { $gt: new Date(Date.now() - 30 * 60_000) } }))) {
      await this.db.users.updateOne({ _id: userId }, { $unset: { dataTask: 1 } });
      throw new ConflictException('An automation is running right now. Try again when it has finished.');
    }
    const stop = this.heartbeat(userId);
    return {
      step: (step: TaskStep, extra: Record<string, unknown> = {}) => this.db.users.updateOne({ _id: userId }, { $set: { 'dataTask.step': step, 'dataTask.at': new Date(), ...extra } }),
      done: async (last: Omit<TaskResult, 'what' | 'at'>) => {
        stop();
        await this.finish(userId, what, last);
      },
    };
  }

  // ---------- making one ----------

  private async *lines(userId: string, count: { records: number; files: number }): AsyncGenerator<string> {
    for (const area of AREAS) {
      const dir = join(this.root, area, userId);
      for (const name of (await readdir(dir).catch(() => [])).sort()) {
        count.files++;
        yield `${JSON.stringify({ f: `${area}/${name}`, b: (await readFile(join(dir, name))).toString('base64') })}\n`;
      }
    }
    const signIns = new Set(SIGN_IN_FIELDS);
    for (const c of COLLECTIONS) {
      yield `${JSON.stringify({ c })}\n`;
      // Straight from the database, so that fields the app normally hides are in it too.
      for await (const doc of this.db[c].collection.find({ userId: oid(userId) }, { batchSize: 200 })) {
        count.records++;
        const d = mapPaths(without(doc, signIns), (p) => `${basename(dirname(dirname(p)))}/${basename(p)}`);
        yield `${JSON.stringify({ c, d: EJSON.serialize(d, { relaxed: true }) })}\n`;
      }
    }
    yield `${JSON.stringify({ end: true, ...count })}\n`;
  }

  private async count(userId: string) {
    const [docs, files] = await Promise.all([Promise.all(COLLECTIONS.map((c) => this.db[c].countDocuments({ userId }))), Promise.all(AREAS.map((a) => readdir(join(this.root, a, userId)).catch(() => [])))]);
    return { records: docs.reduce((n, x) => n + x, 0), files: files.reduce((n, x) => n + x.length, 0) };
  }

  /** Writes the file and reads it back. A damaged backup must show now, not on the day it is needed. */
  private async write(userId: string, kind: BackupKind, at = new Date()) {
    const name = this.newName(kind, at);
    const path = this.path(userId, name);
    const free = this.freeBytes();
    const last = Math.max(0, ...(await this.files(userId)).map((f) => f.size));
    if (free !== null && free < last * 1.5 + 50 * 1024 * 1024) throw new BadRequestException(`There is not enough free space for a backup (${fileSize(free)} left).`);
    const [s, about] = await Promise.all([this.settings(userId), this.count(userId)]);
    const key = randomBytes(32);
    const byPassword = s.keyEnc && this.machineKey(s.keyEnc);
    const count = { records: 0, files: 0 };
    const size = await writeBackup(path, { kind, createdAt: at.toISOString(), owner: userId, ...about, key: { machine: this.crypto.encrypt(key.toString('base64')), ...(byPassword ? { password: { salt: s.salt, locked: lockKey(key, byPassword) } } : {}) } }, key, this.lines(userId, count));
    try {
      const read = await this.tally(path, await readHeader(path), key);
      if (read.records !== count.records || read.files !== count.files) throw new DamagedBackup();
    } catch (e) {
      await rm(path, { force: true });
      throw e;
    }
    await this.audit.log({ userId, action: 'backup.created', entity: 'backup', entityId: name, meta: { kind, size, ...count } });
    return { name, size, ...count };
  }

  /** Starts a backup and answers at once. `wait` resolves when it is finished. */
  async start(userId: string) {
    const task = await this.claim(userId, 'backup', 'writing');
    const wait = this.write(userId, 'manual')
      .then((r) => task.done({ ok: true, file: r.name, detail: `Backup made: ${r.records} records and ${r.files} files, ${fileSize(r.size)}. It was read back and is in order.` }))
      .catch(async (e: Error) => {
        this.log.warn(`backup failed: ${e.message}`);
        await task.done({ ok: false, detail: `The backup could not be made: ${e.message}` });
      });
    return { started: true, wait };
  }

  /** The nightly backup, or the one that was missed because the computer was off. */
  async daily(userId: string, now = new Date()): Promise<'made' | 'not due' | 'failed'> {
    const [s, tz] = await Promise.all([this.settings(userId), this.db.timeZone(userId)]);
    if (!s.enabled) return 'not due';
    const { last } = this.slots(s.time, tz, now);
    if (+new Date(s.lastAt ?? s.since ?? 0) >= +last) return 'not due';
    // After a failure: once an hour, not every half minute.
    if (s.lastErrorAt && +now - +new Date(s.lastErrorAt) < 3600_000) return 'not due';
    let task;
    try {
      task = await this.claim(userId, 'backup', 'writing');
    } catch {
      return 'not due';
    }
    try {
      const r = await this.write(userId, 'daily', now);
      await this.db.settings.updateOne({ userId }, { $set: { 'backup.lastAt': now, 'backup.lastError': null, 'backup.lastErrorAt': null } });
      await this.prune(userId, s.keep);
      await task.done({ ok: true, file: r.name, detail: `Daily backup made: ${fileSize(r.size)}.` });
      return 'made';
    } catch (e) {
      const text = (e as Error).message.slice(0, 200);
      await this.db.settings.updateOne({ userId }, { $set: { 'backup.lastError': text, 'backup.lastErrorAt': now } });
      await task.done({ ok: false, detail: `The daily backup could not be made: ${text}` });
      await this.notifications.notify(userId, { type: 'integration_failure', title: 'The daily backup could not be made', body: text, link: '/settings?tab=backup', dedupeKey: `backup_fail:${dayIn(tz, now)}` });
      return 'failed';
    }
  }

  /** Switched on, and the backup that was due last is not there. */
  async behind(userId: string, now = new Date()) {
    const [s, tz] = await Promise.all([this.settings(userId), this.db.timeZone(userId)]);
    return s.enabled && +new Date(s.lastAt ?? s.since ?? 0) < +this.slots(s.time, tz, now).last;
  }

  /** Only daily backups are removed by themselves. */
  private async prune(userId: string, keep: number) {
    const old = (await this.files(userId)).filter((f) => f.kind === 'daily').slice(keep);
    for (const f of old) await rm(this.path(userId, f.name), { force: true });
  }

  // ---------- opening one ----------

  private async key(h: OpenedHeader, password?: string): Promise<Buffer> {
    const here = this.machineKey(h.header.key.machine);
    if (here) return here;
    const p = h.header.key.password;
    if (!p) throw new BadRequestException({ message: 'This backup was made on another computer without a backup password. It can only be opened where it was made.', code: 'BACKUP_LOCKED' });
    if (!password) throw new BadRequestException({ message: 'This backup was made on another computer. Type its backup password.', code: 'BACKUP_PASSWORD' });
    const key = unlockKey(p.locked, await passwordKey(password, Buffer.from(p.salt, 'base64')));
    if (!key) throw new BadRequestException({ message: 'The backup password is not right.', code: 'BACKUP_PASSWORD' });
    return key;
  }

  /** Reads the whole file without using it. */
  private async tally(path: string, h: OpenedHeader, key: Buffer) {
    const by: Record<string, number> = {};
    let files = 0;
    let records = 0;
    let profile: string | null = null;
    for await (const r of readBackup(path, h, key)) {
      if (r.f) files++;
      else if (r.d) {
        records++;
        by[r.c] = (by[r.c] ?? 0) + 1;
        if (r.c === 'profiles') profile = r.d._id?.$oid ?? null;
      }
    }
    return { files, records, by, profile };
  }

  private async mayUse(userId: string, h: OpenedHeader) {
    if (h.header.owner !== userId && (await this.db.users.exists({ _id: h.header.owner }))) throw new BadRequestException(ELSEWHERE);
  }
  /** Reads all of it, and refuses what somebody else on this computer has already restored. */
  private async check(userId: string, path: string, h: OpenedHeader, key: Buffer) {
    const t = await this.tally(path, h, key);
    if (t.profile && (await this.db.profiles.exists({ _id: t.profile, userId: { $ne: userId } }))) throw new BadRequestException(ELSEWHERE);
    return t;
  }

  /** What is in a backup, next to what is there now. */
  async inspect(userId: string, name: string, password?: string) {
    const h = await this.open(userId, name);
    const key = await this.key(h, password);
    await this.mayUse(userId, h);
    let t: Awaited<ReturnType<BackupService['tally']>>;
    try {
      t = await this.check(userId, h.path, h, key);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const rows: Array<[string, UserCollection[]]> = [['Jobs', ['jobs']], ['Applications', ['applications']], ['Contacts', ['recruiters']], ['Career entries and skills', ['items']], ['Achievements', ['achievements']], ['Resumes and documents', ['resumes', 'documents']], ['Interviews', ['interviews']], ['Goals and learning', ['goals', 'learning']], ['Journal and meetings', ['journal', 'meetings']], ['Freelance projects and invoices', ['clientProjects', 'invoices']]];
    const now = await Promise.all(rows.map(([, cs]) => Promise.all(cs.map((c) => this.db[c].countDocuments({ userId }))).then((x) => x.reduce((a, b) => a + b, 0))));
    return { name, createdAt: h.header.createdAt, records: t.records, files: t.files, otherAccount: h.header.owner !== userId, rows: rows.map(([label, cs], i) => ({ label, backup: cs.reduce((n, c) => n + (t.by[c] ?? 0), 0), now: now[i] })) };
  }

  download(userId: string, name: string) {
    return createReadStream(this.path(userId, name));
  }
  async sizeOf(userId: string, name: string) {
    return (await this.open(userId, name)).size;
  }

  async remove(userId: string, name: string) {
    await this.open(userId, name).catch((e) => { if (e instanceof NotFoundException) throw e; });
    await rm(this.path(userId, name), { force: true });
    await this.audit.log({ userId, action: 'backup.deleted', entity: 'backup', entityId: name });
    return this.overview(userId);
  }
  async removeAll(userId: string) {
    for (const f of await this.files(userId)) await rm(this.path(userId, f.name), { force: true });
  }

  /** An uploaded file, straight to the disk, so a large backup never fills the memory. */
  async receive(userId: string, body: Readable) {
    const max = config().MAX_BACKUP_MB * 1024 * 1024;
    const temp = join(this.folder(userId), `${randomBytes(8).toString('hex')}.incoming`);
    let size = 0;
    const limit = new Transform({
      transform(chunk, _enc, cb) {
        size += chunk.length;
        cb(size > max ? new BadRequestException(`The file is larger than ${fileSize(max)}.`) : null, chunk);
      },
    });
    try {
      await pipeline(body, limit, createWriteStream(temp, { mode: 0o600 }));
    } catch (e) {
      await rm(temp, { force: true });
      throw e instanceof BadRequestException ? e : new BadRequestException('The file did not arrive complete. Try again.');
    }
    return this.add(userId, temp);
  }

  /** A backup file from another computer or an old copy. Only its first line is read here. */
  private async add(userId: string, temp: string) {
    try {
      const h = await readHeader(temp);
      const name = this.newName('uploaded', new Date(h.header.createdAt));
      const to = this.path(userId, name);
      await rename(temp, to);
      await this.audit.log({ userId, action: 'backup.added', entity: 'backup', entityId: name, meta: { size: h.size } });
      return { name };
    } catch (e) {
      await rm(temp, { force: true });
      throw new BadRequestException((e as Error).message);
    }
  }

  // ---------- putting one back ----------

  /** Checks what can be checked at once, then works on. The page asks for the progress. */
  async restore(userId: string, name: string, password?: string) {
    const h = await this.open(userId, name);
    const key = await this.key(h, password);
    await this.mayUse(userId, h);
    const task = await this.claim(userId, 'restore', 'checking');
    return { started: true, wait: this.replace(userId, h, key, task, name) };
  }

  private async replace(userId: string, h: OpenedHeader & { path: string }, key: Buffer, task: Awaited<ReturnType<BackupService['claim']>>, name: string) {
    let safety: string | null = null;
    let kept: Kept | null = null;
    try {
      await this.check(userId, h.path, h, key);
      await task.step('safety');
      const s = await this.write(userId, 'safety');
      safety = s.name;
      kept = await this.keep(userId);
      await task.step('restoring', { 'dataTask.safety': safety, 'dataTask.keptEnc': this.crypto.encrypt(JSON.stringify(kept)) });
      const r = await this.apply(userId, h, key, kept);
      await this.after(userId, 'backup.restored', name, r);
      await task.done({ ok: true, file: name, detail: `Restored: ${r.records} records and ${r.files} files. What was there before is in the safety backup.` });
    } catch (e) {
      const why = e instanceof DamagedBackup || e instanceof BadRequestException ? (e as Error).message : 'Something went wrong while writing.';
      this.log.error(`restore failed: ${(e as Error).message}`);
      if (!kept || !safety) return void (await task.done({ ok: false, detail: `Nothing was changed. ${why}` }));
      await task.step('undoing');
      await this.putBack(userId, safety, kept, (last) => task.done(last), why);
    }
  }

  private async putBack(userId: string, safety: string, kept: Kept, done: (r: Omit<TaskResult, 'what' | 'at'>) => Promise<unknown>, why: string) {
    try {
      const h = await this.open(userId, safety);
      const r = await this.apply(userId, h, await this.key(h), kept);
      await this.after(userId, 'backup.restore_undone', safety, r);
      await done({ ok: false, file: safety, detail: `${why} Your data is back as it was before.` });
    } catch (e) {
      this.log.error(`safety backup could not be put back: ${(e as Error).message}`);
      await done({ ok: false, file: safety, detail: `${why} Your data from before is in the safety backup of just now: restore that one.` });
    }
  }

  /** A restore that was cut off: the computer was switched off, or CareerOS was stopped. Put back what was there before. */
  async recover() {
    const cut: any[] = await this.db.users.find({ 'dataTask.what': 'restore', 'dataTask.at': { $lt: new Date(Date.now() - STALE_MS) } }).select('+dataTask.keptEnc').lean();
    for (const u of cut) {
      const mine = await this.db.users.updateOne({ _id: u._id, 'dataTask.at': u.dataTask.at }, { $set: { 'dataTask.at': new Date(), 'dataTask.step': 'undoing' } });
      if (!mine.modifiedCount) continue;
      const userId = String(u._id);
      const stop = this.heartbeat(userId);
      const done = async (last: Omit<TaskResult, 'what' | 'at'>) => {
        stop();
        await this.finish(userId, 'restore', last);
      };
      const kept = JSON.parse(this.crypto.decrypt(u.dataTask.keptEnc) ?? 'null') as Kept | null;
      const why = 'The restore was cut off.';
      if (!u.dataTask.safety || !kept) await done({ ok: false, detail: `${why} Nothing was changed.` });
      else await this.putBack(userId, u.dataTask.safety, kept, done, why);
      await this.notifications.notify(userId, { type: 'integration_failure', title: 'A restore was cut off', body: 'CareerOS put your data back as it was before.', link: '/settings?tab=backup' });
    }
    return cut.length;
  }

  /** Sign-ins, and permissions you took back since: a restore never gives those back. */
  private async keep(userId: string): Promise<Kept> {
    const [s, servers, tools]: any[] = await Promise.all([
      this.db.settings.findOne({ userId }).select('+githubTokenEnc +backup.salt +backup.keyEnc').lean(),
      this.db.mcpServers.find({ userId }).select('+authEnc +headersEnc status').lean(),
      this.db.mcpTools.find({ userId, enabled: false }).select('_id').lean(),
    ]);
    return {
      backup: s?.backup, retention: s?.retention, safety: s?.safety, digest: s?.digest, githubTokenEnc: s?.githubTokenEnc ?? null,
      openrouter: s?.ai?.openrouter,
      providers: (s?.ai?.providers ?? []).map((p: any) => ({ id: p.id, apiKeyEnc: p.apiKeyEnc ?? null, allowPersonalData: !!p.allowPersonalData })),
      servers: servers.map((x: any) => ({ id: String(x._id), authEnc: x.authEnc, headersEnc: x.headersEnc, status: x.status })),
      toolsOff: tools.map((t: any) => String(t._id)),
    };
  }

  /** One record as it goes back in. */
  private revive(c: UserCollection, d: any, uid: Types.ObjectId, k: Kept) {
    d.userId = uid;
    const now = new Date();
    if (c === 'settings') {
      for (const f of ['backup', 'retention', 'safety'] as const) {
        delete d[f];
        if (k[f]) d[f] = reviveDates(k[f]);
      }
      if (d.digest?.enabled && !k.digest?.enabled) d.digest.enabled = false;
      if (k.githubTokenEnc) d.githubTokenEnc = k.githubTokenEnc;
      if (d.ai?.openrouter || k.openrouter) {
        const o: any = { ...d.ai?.openrouter };
        const mine = k.openrouter ?? {};
        // The key of now, the cost locks of now and today's count: an old file must not open what is closed.
        for (const f of ['keyEnc', 'keyAt', 'test', 'quota', 'paused']) {
          delete o[f];
          if (mine[f] !== undefined && mine[f] !== null) o[f] = mine[f];
        }
        o.allowPrivate = !!o.allowPrivate && !!mine.allowPrivate;
        o.freeOnly = o.freeOnly !== false || mine.freeOnly !== false;
        o.monthlyLimitUsd = mine.monthlyLimitUsd ?? null;
        d.ai = { ...d.ai, openrouter: o };
      }
      if (d.knowledge) delete d.knowledge.signature;
      for (const p of d.ai?.providers ?? []) {
        const mine = k.providers.find((x) => x.id === p.id);
        if (mine?.apiKeyEnc) p.apiKeyEnc = mine.apiKeyEnc;
        // Sending personal data to a service is a consent: it has to be given now, not in an old file.
        if (p.kind !== 'ollama') p.allowPersonalData = !!p.allowPersonalData && !!mine?.allowPersonalData;
      }
    } else if (c === 'mcpServers') {
      const mine = k.servers.find((x) => x.id === String(d._id));
      if (mine?.authEnc) d.authEnc = mine.authEnc;
      if (mine?.headersEnc) d.headersEnc = mine.headersEnc;
      d.status = mine?.status ?? 'registered';
    } else if (c === 'mcpTools') {
      if (k.toolsOff.includes(String(d._id))) d.enabled = false;
    } else if (c === 'approvals') {
      if (['pending', 'approved'].includes(d.status)) Object.assign(d, { status: 'cancelled', result: { error: NOT_SENT } });
    } else if (c === 'emails') {
      if (['pending_approval', 'scheduled', 'sending'].includes(d.status)) Object.assign(d, { status: 'cancelled', error: NOT_SENT });
    } else if (c === 'scheduled') {
      if (['scheduled', 'sending'].includes(d.status)) Object.assign(d, { status: 'cancelled', reason: NOT_SENT, finishedAt: now });
    } else if (c === 'outreach') {
      if (d.status === 'approved') d.status = 'draft';
    } else if (c === 'rules') d.lastScheduledFor = now; // Nothing that ran since the backup runs a second time.
    return d;
  }

  private async apply(userId: string, h: OpenedHeader & { path: string }, key: Buffer, kept: Kept) {
    const uid = oid(userId);
    const dirs = Object.fromEntries(AREAS.map((a) => [a, join(this.root, a, userId)])) as Record<(typeof AREAS)[number], string>;
    const area = (p: string) => {
      const [a, name] = p.split('/');
      return AREAS.includes(a as 'resumes') && /^[\w-]{1,80}\.[a-z0-9]{1,5}$/i.test(name ?? '') ? { a: a as (typeof AREAS)[number], name } : null;
    };
    const seen = new Set<string>();
    const written = new Set<string>();
    let records = 0;
    let cur: UserCollection | null = null;
    let batch: any[] = [];
    let bytes = 0;
    const flush = async () => {
      if (batch.length && cur) await this.db[cur].collection.insertMany(batch, { ordered: false });
      records += batch.length;
      batch = [];
      bytes = 0;
    };
    // Nothing planned before may go out while the records are being replaced.
    await this.db.scheduled.updateMany({ userId, status: 'scheduled' }, { $set: { status: 'cancelled', reason: NOT_SENT, finishedAt: new Date() } });
    for await (const row of readBackup(h.path, h, key)) {
      if (row.f) {
        const f = area(row.f);
        if (!f) continue;
        mkdirSync(dirs[f.a], { recursive: true, mode: 0o700 });
        await writeFile(join(dirs[f.a], f.name), Buffer.from(row.b, 'base64'), { mode: 0o600 });
        written.add(`${f.a}/${f.name}`);
      } else if (row.c && (COLLECTIONS as string[]).includes(row.c)) {
        if (row.c !== cur) {
          await flush();
          cur = row.c as UserCollection;
          if (!seen.has(cur)) await this.db[cur].collection.deleteMany({ userId: uid });
          seen.add(cur);
        }
        if (!row.d) continue;
        const d = mapPaths(EJSON.deserialize(row.d, { relaxed: true }), (p) => {
          const f = area(p);
          return f ? join(dirs[f.a], f.name) : null;
        });
        batch.push(this.revive(cur!, d, uid, kept));
        bytes += JSON.stringify(row.d).length;
        if (batch.length >= BATCH || bytes > BATCH_BYTES) await flush();
      }
    }
    await flush();
    // What did not exist yet when the backup was made, and the search index, which is built again.
    for (const c of [...COLLECTIONS.filter((x) => !seen.has(x)), 'chunks' as const]) await this.db[c].collection.deleteMany({ userId: uid });
    for (const a of AREAS) for (const name of await readdir(dirs[a]).catch(() => [])) if (!written.has(`${a}/${name}`)) await rm(join(dirs[a], name), { force: true });
    return { records, files: written.size };
  }

  private async after(userId: string, action: string, name: string, r: { records: number; files: number }) {
    await this.upgrades.onApplicationBootstrap();
    await this.onRestored().catch((e: Error) => this.log.warn(`schedules after a restore: ${e.message}`));
    await this.audit.log({ userId, action, entity: 'backup', entityId: name, meta: r });
  }

  /** For “Delete everything”: a last backup before it, when the person wants to keep one. */
  async beforeDeletion(userId: string) {
    const task = await this.claim(userId, 'backup', 'safety');
    try {
      const r = await this.write(userId, 'safety');
      await task.done({ ok: true, file: r.name, detail: 'Backup made before everything was deleted.' });
      return r.name;
    } catch (e) {
      await task.done({ ok: false, detail: (e as Error).message });
      throw new BadRequestException(`Nothing was deleted, because the backup could not be made: ${(e as Error).message}`);
    }
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
/** Dates that went through JSON on their way. */
function reviveDates(v: any): any {
  if (typeof v === 'string') return DATE.test(v) ? new Date(v) : v;
  if (Array.isArray(v)) return v.map(reviveDates);
  return v && typeof v === 'object' && !(v instanceof Date) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reviveDates(x)])) : v;
}
