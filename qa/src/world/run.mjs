/** The stand-in world as a program of its own, so that a copy that is left open keeps working. */
import { startWorld } from './server.mjs';
const w = await startWorld(Number(process.argv[2]), { onFinding: (e) => console.error(e) });
console.log(`stand-in world on ${w.port}`);
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { w.stop(); process.exit(0); });
