/** Puts a small starter "careerways" into ~/.local/bin. No administrator password. `--remove` takes it away again. */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const MARK = '# starter of the CareerWays QA agent';
const dir = process.env.CAREERWAYS_BIN_DIR ?? join(homedir(), '.local/bin');
const file = join(dir, 'careerways');
const target = resolve(import.meta.dirname, '../bin/careerways.mjs');
const ours = existsSync(file) && readFileSync(file, 'utf8').includes(MARK);
if (existsSync(file) && !ours) { console.error(`${file} exists already and is not ours. Nothing was changed.`); process.exit(2); }
if (process.argv.includes('--remove')) { rmSync(file, { force: true }); console.log(ours ? `Removed ${file}.` : 'There was no starter.'); process.exit(0); }
mkdirSync(dir, { recursive: true });
const quote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
// The Node of today is named, because a timer does not know the settings of your terminal.
writeFileSync(file, `#!/bin/sh\n${MARK}\nnode=${quote(process.execPath)}\n[ -x "$node" ] || node=node\nexec "$node" ${quote(target)} "$@"\n`);
chmodSync(file, 0o755);
console.log(`Installed: ${file}\nTry it: careerways qa --help`);
if (!(process.env.PATH ?? '').split(':').includes(dir)) console.log(`Your terminal does not look into ${dir} yet. Close the terminal and open it again. If "careerways" is still unknown, add this line to ~/.bashrc:\n  export PATH="$HOME/.local/bin:$PATH"`);
