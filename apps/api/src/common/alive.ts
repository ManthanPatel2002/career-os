import type { Model } from 'mongoose';

/** Long work writes this often that it is alive. Four missed signs mean that its program stopped. */
const BEAT_MS = 20_000;
export const DEAD_AFTER_MS = 90_000;

/** Writes `aliveAt` until `stop` is called. */
export function keepAlive(model: Model<any>, id: unknown): { stop: () => void } {
  const timer = setInterval(() => void model.updateOne({ _id: id }, { $set: { aliveAt: new Date() } }).exec().catch(() => undefined), BEAT_MS);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}

/** Work that is still marked as running, but whose program stopped, is marked "interrupted". What it stored stays. Returns how many. */
export async function markInterrupted(model: Model<any>, where: Record<string, unknown> = {}): Promise<number> {
  const old = new Date(Date.now() - DEAD_AFTER_MS);
  const r = await model.updateMany({ ...where, status: 'running', $or: [{ aliveAt: { $lt: old } }, { aliveAt: null, startedAt: { $lt: old } }] }, { $set: { status: 'interrupted', finishedAt: new Date() } });
  return r.modifiedCount;
}
