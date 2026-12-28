import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const QA = resolve(import.meta.dirname, '..');
/** The project: the folder that holds apps/, packages/ and qa/. */
export const ROOT = resolve(QA, '..');
/** Everything that stays on this computer: bug list, login files, project map, program files taken out of the images. */
export const LOCAL = process.env.QA_LOCAL_DIR ? resolve(process.env.QA_LOCAL_DIR) : join(QA, '.local');
export const REPORTS = process.env.QA_REPORTS_DIR ? resolve(process.env.QA_REPORTS_DIR) : join(QA, 'reports');
export const inLocal = (...p) => { mkdirSync(LOCAL, { recursive: true, mode: 0o700 }); return join(LOCAL, ...p); };
