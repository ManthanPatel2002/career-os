/** Small helpers that the journeys share: things a person does on many pages. */
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { extractText, getDocumentProxy } from 'unpdf';
import { expect } from './qa.mjs';
import { opening } from './furnish.mjs';

export const button = (on, name) => on.getByRole('button', { name, exact: typeof name === 'string' });
export const dialog = (page) => page.getByRole('dialog');
export const got = async (page, click) => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 40_000 }), click()]);
  return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) };
};
/** Files are really opened: the text is read out of PDF and Word, pictures are decoded by Chrome. */
export async function pdfText(buf) { const { text, totalPages } = await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true }); return { text, pages: totalPages }; }
export const unzip = (buf) => Object.fromEntries(Object.entries(unzipSync(new Uint8Array(buf))).map(([k, v]) => [k, Buffer.from(v)]));
export function wordText(buf) { return strFromU8(unzipSync(new Uint8Array(buf))['word/document.xml']).replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&'); }
export const picture = (page, buf) => page.evaluate(async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bytes]));
  const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, bmp.width, bmp.height).data; let dark = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) dark++;
  return { width: bmp.width, height: bmp.height, darkShare: dark / (d.length / 4), kind: bytes[0] === 0xff ? 'jpg' : bytes[0] === 0x89 ? 'png' : 'other' };
}, buf.toString('base64'));
/** Switches job sites on for a person and says what the stand-ins answer. */
export async function sites(me, world, all) {
  await world.set({ sites: all });
  for (const k of Object.keys(all)) await me.ok('PUT', `/job-sources/${k}`, { enabled: true });
}
/** Starts a research in the page and waits for its end there. Gives back its number. */
export async function researchInPage(page, sentence, end = 'Finished') {
  await page.goto('/researcher');
  await page.getByLabel('What are you looking for?').fill(sentence);
  await button(page, 'Start research').click();
  await page.waitForURL(/\/researcher\/[a-f0-9]{24}/);
  if (end) await expect(page.getByText(end, { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  return page.url().match(/researcher\/([a-f0-9]{24})/)[1];
}
export { opening };
