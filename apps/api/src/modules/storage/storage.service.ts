import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { config } from '../../config';

/** Every area. Backup, restore and "delete everything" go through this list. */
export const STORAGE_AREAS = ['resumes', 'documents', 'exports', 'photos'] as const;
export type StorageArea = (typeof STORAGE_AREAS)[number];

/** Local file storage under STORAGE_DIR/<area>/<userId>/. Paths never come from user input. */
@Injectable()
export class StorageService {
  private root = resolve(config().STORAGE_DIR);

  private dir(area: StorageArea, userId: string) {
    const d = join(this.root, area, userId.replace(/[^a-f0-9]/gi, ''));
    mkdirSync(d, { recursive: true, mode: 0o700 });
    return d;
  }

  async save(area: StorageArea, userId: string, buf: Buffer, ext: string): Promise<{ path: string; sha256: string }> {
    const safeExt = ext.replace(/[^a-z0-9]/gi, '').slice(0, 5);
    const p = join(this.dir(area, userId), `${randomUUID()}.${safeExt}`);
    await writeFile(p, buf, { mode: 0o600 });
    return { path: p, sha256: createHash('sha256').update(buf).digest('hex') };
  }

  private assertInside(p: string) {
    const r = resolve(p);
    if (!r.startsWith(this.root + sep)) throw new Error('Path outside storage');
    return r;
  }

  read(p: string) {
    return readFile(this.assertInside(p));
  }

  /** A file by its own name, for records that keep the name only. It can never lead out of the user's folder. */
  async readNamed(area: StorageArea, userId: string, name: string) {
    if (!/^[\w-]{1,80}\.[a-z0-9]{1,5}$/i.test(name)) throw new Error('Not a stored file');
    return this.read(join(this.dir(area, userId), name));
  }
  async removeNamed(area: StorageArea, userId: string, name: string) {
    if (/^[\w-]{1,80}\.[a-z0-9]{1,5}$/i.test(name)) await this.remove(join(this.dir(area, userId), name));
  }

  async remove(p: string | null | undefined) {
    if (!p) return;
    await unlink(this.assertInside(p)).catch(() => undefined);
  }
}
