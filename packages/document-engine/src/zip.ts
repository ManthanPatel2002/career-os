import { zipSync } from 'fflate';

/** Several finished files as one ZIP. Pictures, PDF and Word are packed already, so nothing is squeezed twice. */
export function zipFiles(files: Array<{ name: string; buf: Buffer }>): Buffer {
  return Buffer.from(zipSync(Object.fromEntries(files.map((f) => [f.name, [new Uint8Array(f.buf), { level: 0, mtime: new Date('2000-01-01T00:00:00Z') }]])) as Parameters<typeof zipSync>[0]));
}
