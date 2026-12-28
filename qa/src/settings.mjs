/** The settings: config/settings.json, then config/settings.local.json (yours, not in Git), then QA_* names for one run. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { QA } from './paths.mjs';

const LOCAL_FILE = () => process.env.QA_SETTINGS_FILE ?? join(QA, 'config/settings.local.json');
const read = (f) => {
  if (!existsSync(f)) return {};
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { throw new Error(`${f} is not valid JSON: ${e.message}`); }
};
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
export const merge = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = plain(v) && plain(a?.[k]) ? merge(a[k], v) : v;
  return out;
};

export function settings() {
  const s = merge(read(join(QA, 'config/settings.json')), read(LOCAL_FILE()));
  if (process.env.QA_SOURCE) s.source = process.env.QA_SOURCE;
  if (process.env.QA_BROWSER) s.browser = process.env.QA_BROWSER;
  if (!['auto', 'image', 'build'].includes(s.source)) throw new Error('"source" must be auto, image or build.');
  for (const [k, v] of Object.entries(s.ports)) if (!Number.isInteger(v) || v < 1024 || v > 65535) throw new Error(`Port "${k}" must be a number from 1024 to 65535.`);
  return s;
}

/** Changes your own settings only. */
export function saveSettings(change) {
  const f = LOCAL_FILE();
  writeFileSync(f, `${JSON.stringify(merge(read(f), change), null, 2)}\n`);
}
