/** Pages as pictures, and photos made safe to store. The picture code is loaded only when it is used. */
export type PageFormat = 'png' | 'jpg';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const canvas = () => require('@napi-rs/canvas') as typeof import('@napi-rs/canvas');

/** One page of a PDF as a picture. `width` in pixels. */
export async function pageImage(pdf: Buffer, page: number, o: { format?: PageFormat; width?: number } = {}): Promise<{ buf: Buffer; pages: number }> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const unpdf: any = require('unpdf');
  const doc = await unpdf.getDocumentProxy(new Uint8Array(pdf));
  try {
    const n = Math.min(Math.max(1, page), doc.numPages);
    const size = (await doc.getPage(n)).getViewport({ scale: 1 });
    const scale = (o.width ?? 1240) / size.width;
    const png = Buffer.from(await unpdf.renderPageAsImage(new Uint8Array(pdf), n, { canvasImport: async () => canvas(), scale }));
    if (o.format !== 'jpg') return { buf: png, pages: doc.numPages };
    // JPG knows no transparency: white paper first.
    const { createCanvas, loadImage } = canvas();
    const img = await loadImage(png);
    const c = createCanvas(img.width, img.height);
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0);
    return { buf: c.toBuffer('image/jpeg', 90), pages: doc.numPages };
  } finally {
    await doc.destroy?.();
  }
}

/** Draws a picture anew as JPEG, not larger than `max`. Place, camera and everything else hidden in the file is gone afterwards. */
export async function cleanPicture(buf: Buffer, max: number, square = false): Promise<Buffer> {
  const { createCanvas, loadImage } = canvas();
  const img = await loadImage(buf);
  const side = Math.min(img.width, img.height);
  const [sw, sh] = square ? [side, side] : [img.width, img.height];
  const k = Math.min(1, max / Math.max(sw, sh));
  const c = createCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)));
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, c.width, c.height);
  // A square photo keeps a little more of the upper part, where the face is.
  x.drawImage(img, (img.width - sw) / 2, square ? (img.height - sh) * 0.3 : 0, sw, sh, 0, 0, c.width, c.height);
  return c.toBuffer('image/jpeg', 88);
}
