/**
 * The backup file: one line that says what it is, then one record per line, compressed and encrypted (AES-256-GCM).
 *
 * Each file has its own key. That key is stored in the first line, locked twice: with this installation's master key, and with
 * the backup password when there is one, so the file can also be opened on another computer. The first line is part of what is
 * authenticated: changing a single character of the file makes it unreadable instead of wrong.
 */
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rename, rm, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import { StringDecoder } from 'node:string_decoder';
import { createGunzip, createGzip } from 'node:zlib';
import type { BackupKind } from '@careeros/shared';

export const BACKUP_VERSION = 1;
const FORMAT = 'careeros-backup';
const TAG = 16;
const HEADER_MAX = 8192;

export interface BackupHeader {
  format: typeof FORMAT;
  version: number;
  kind: BackupKind;
  createdAt: string;
  /** The account it was made from. */
  owner: string;
  records: number;
  files: number;
  iv: string;
  key: { machine: string; password?: { salt: string; locked: string } };
}
export interface OpenedHeader {
  header: BackupHeader;
  raw: Buffer;
  size: number;
}

export class DamagedBackup extends Error {
  constructor(detail = 'This backup is damaged or was changed. Nothing was read from it.') {
    super(detail);
  }
}

/** About a tenth of a second and 32 MB: guessing a password costs that much each time. */
export const passwordKey = (password: string, salt: Buffer): Promise<Buffer> =>
  new Promise((ok, fail) => scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k))));

export function lockKey(key: Buffer, by: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', by, iv);
  const body = Buffer.concat([c.update(key), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

/** Null: the wrong password. */
export function unlockKey(locked: string, by: Buffer): Buffer | null {
  try {
    const b = Buffer.from(locked, 'base64');
    const d = createDecipheriv('aes-256-gcm', by, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  } catch {
    return null;
  }
}

/** Written beside the target first: a power cut leaves no half file under the real name. */
export async function writeBackup(path: string, header: Omit<BackupHeader, 'format' | 'version' | 'iv'>, key: Buffer, lines: AsyncIterable<string>): Promise<number> {
  const iv = randomBytes(12);
  const head = Buffer.from(`${JSON.stringify({ format: FORMAT, version: BACKUP_VERSION, ...header, iv: iv.toString('base64') })}\n`);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(head);
  const part = `${path}.part`;
  const out = createWriteStream(part, { mode: 0o600, flush: true });
  try {
    out.write(head);
    await pipeline(Readable.from(lines, { objectMode: true }), createGzip(), cipher, out, { end: false });
    out.end(cipher.getAuthTag());
    await finished(out);
    await rename(part, path);
  } catch (e) {
    out.destroy();
    await rm(part, { force: true });
    throw e;
  }
  return (await stat(path)).size;
}

export async function readHeader(path: string): Promise<OpenedHeader> {
  const f = await open(path, 'r');
  try {
    const buf = Buffer.alloc(HEADER_MAX);
    const { bytesRead } = await f.read(buf, 0, HEADER_MAX, 0);
    const end = buf.subarray(0, bytesRead).indexOf(10);
    const raw = Buffer.from(buf.subarray(0, end + 1));
    const header = end > 0 ? (JSON.parse(raw.toString('utf8')) as BackupHeader) : null;
    if (header?.format !== FORMAT || typeof header.version !== 'number' || !header.key?.machine || !header.iv) throw new Error('not a backup');
    return { header, raw, size: (await f.stat()).size };
  } catch {
    throw new DamagedBackup('This file is not a CareerOS backup.');
  } finally {
    await f.close();
  }
}

/**
 * The records of a backup. Only a reader that got to the end knows the file is whole: the check comes with the last byte.
 * So a restore reads everything once without using it, and only then starts.
 */
export async function* readBackup(path: string, h: OpenedHeader, key: Buffer): AsyncGenerator<any> {
  if (h.header.version > BACKUP_VERSION) throw new DamagedBackup('This backup was made by a newer version of CareerOS. Update CareerOS first.');
  const f = await open(path, 'r');
  const tag = Buffer.alloc(TAG);
  await f.read(tag, 0, TAG, h.size - TAG);
  await f.close();
  if (h.size < h.raw.length + TAG + 1) throw new DamagedBackup();
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(h.header.iv, 'base64'));
  d.setAAD(h.raw);
  d.setAuthTag(tag);
  const src = createReadStream(path, { start: h.raw.length, end: h.size - TAG - 1 });
  const plain = createGunzip();
  const whole = pipeline(src, d, plain);
  whole.catch(() => undefined);
  const text = new StringDecoder('utf8');
  let parts: string[] = [];
  let ended = false;
  try {
    for await (const chunk of plain) {
      const pieces = text.write(chunk as Buffer).split('\n');
      for (let i = 0; i < pieces.length - 1; i++) {
        const row = JSON.parse(parts.length ? parts.join('') + pieces[i] : pieces[i]);
        parts = [];
        if (row.end) ended = true;
        yield row;
      }
      if (pieces[pieces.length - 1]) parts.push(pieces[pieces.length - 1]);
    }
    await whole;
  } catch (e) {
    if (e instanceof SyntaxError || (e as { code?: string }).code || /auth|state|unable/i.test((e as Error).message)) throw new DamagedBackup();
    throw e;
  } finally {
    src.destroy();
  }
  if (!ended) throw new DamagedBackup();
}
