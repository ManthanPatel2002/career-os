import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipEntry {
  name: string;
  data: Buffer;
  at?: Date;
}

const MAX = 0xffffffff;

/** A ZIP file, entry by entry, so that a large export is never held in memory as a whole. */
export async function* zip(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): AsyncGenerator<Buffer> {
  const directory: Buffer[] = [];
  const used = new Set<string>();
  let offset = 0;
  for await (const e of entries) {
    const name = Buffer.from(unique(e.name, used), 'utf8');
    const packed = deflateRawSync(e.data);
    const store = packed.length >= e.data.length;
    const body = store ? e.data : packed;
    const at = e.at ?? new Date();
    const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
    const date = ((Math.max(1980, at.getFullYear()) - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // version needed
    common.writeUInt16LE(0x0800, 2); // names are UTF-8
    common.writeUInt16LE(store ? 0 : 8, 4);
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(e.data), 10);
    common.writeUInt32LE(body.length, 14);
    common.writeUInt32LE(e.data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const head = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, name]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, name]));
    offset += head.length + body.length;
    if (offset > MAX || directory.length > 65_000) throw new Error('This export is too large for one ZIP file. Use a backup instead.');
    yield head;
    yield body;
  }
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length, 8);
  end.writeUInt16LE(directory.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  yield dir;
  yield end;
}

/** Two documents with one name become "plan.pdf" and "plan (2).pdf". No name leaves its folder. */
function unique(raw: string, used: Set<string>): string {
  const clean = raw.split('/').map((p) => p.replace(/[\\:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_').slice(0, 120) || '_').join('/');
  const dot = clean.lastIndexOf('.');
  const [stem, ext] = dot > clean.lastIndexOf('/') ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ''];
  let name = clean;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem} (${n})${ext}`;
  used.add(name.toLowerCase());
  return name;
}
