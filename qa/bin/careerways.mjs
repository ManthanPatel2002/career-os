#!/usr/bin/env node
// Looks first whether the program can run at all, and says it in plain words. Everything else is loaded afterwards.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const qa = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  console.error(`careerways needs Node 22.12 or newer. This is Node ${process.versions.node}.`);
  process.exit(2);
}
if (!existsSync(join(qa, 'node_modules/@playwright/test')) || !existsSync(join(qa, 'node_modules/mongodb'))) {
  console.error(`The programs that the QA agent needs are not installed yet. Run this once:\n  cd ${resolve(qa, '..')} && pnpm install`);
  process.exit(2);
}
const { main } = await import('../src/cli/main.mjs');
await main(process.argv.slice(2));
