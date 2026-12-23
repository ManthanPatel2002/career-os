import { BadRequestException } from '@nestjs/common';
import { dirname, join } from 'node:path';
import { oneAtATime } from './one-at-a-time';

/** PNG, JPEG or WebP, by the first bytes. The name of the file and what the browser says do not count. */
export function sniffPicture(b: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (b.length < 16) return null;
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp' : null;
}

/** Width and height from the header, so a picture that would fill the memory is refused before it is opened. */
export function pictureSize(b: Buffer): { w: number; h: number } | null {
  const kind = sniffPicture(b);
  if (kind === 'png' && b.length > 24) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (kind === 'jpg') {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1]!;
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  if (kind === 'webp' && b.length > 30) {
    const f = b.subarray(12, 16).toString('latin1');
    if (f === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (f === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (f === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
  }
  return null;
}

const MAX_PIXELS = 40_000_000;
const TIME_LIMIT = 60_000;

/**
 * The words in a picture, read on this computer. The picture goes to no service, and the word list for English comes with the
 * installation, so nothing is downloaded either. One picture at a time.
 */
export function readPicture(buf: Buffer): Promise<{ text: string; confidence: number }> {
  const size = pictureSize(buf);
  if (!size || !size.w || !size.h) throw new BadRequestException('This picture could not be opened. Save it as PNG or JPEG and try again.');
  if (size.w * size.h > MAX_PIXELS) throw new BadRequestException('This picture is too large. Cut out the part with the post.');
  return oneAtATime('picture', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createWorker } = require('tesseract.js') as typeof import('tesseract.js');
    const langPath = join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
    let failed: (e: Error) => void = () => undefined;
    const broken = new Promise<never>((_r, reject) => (failed = reject));
    broken.catch(() => undefined);
    const worker = await createWorker('eng', 1, { langPath, gzip: true, cacheMethod: 'none', errorHandler: (e: unknown) => failed(new Error(String(e))) });
    const timer = setTimeout(() => failed(new Error('too slow')), TIME_LIMIT);
    try {
      const { data } = await Promise.race([worker.recognize(buf), broken]);
      return { text: data.text.replace(/[ \t]+\n/g, '\n').trim(), confidence: Math.round(data.confidence) };
    } catch {
      throw new BadRequestException('The words in this picture could not be read. Copy the text of the post instead.');
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  });
}
