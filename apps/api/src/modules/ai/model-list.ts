import { Injectable, Logger } from '@nestjs/common';
import { OpenRouterClient, type ModelInfo } from '@careeros/ai';
import { config, openRouterUrl } from '../../config';
import { oneAtATime } from '../../common/one-at-a-time';
import { DbService } from '../../database/database.module';

const HOUR = 3600_000;
/** Read again after a day. */
const OLD_MS = 24 * HOUR;
/** A price from a list older than this is not trusted: no request goes out until the list was read again. */
export const STALE_MS = 72 * HOUR;

/** The public model list of OpenRouter, kept in the database. It needs no key and says nothing about any person. */
@Injectable()
export class ModelList {
  private readonly log = new Logger('ModelList');
  private memory: { at: number; readAt: Date | null; models: ModelInfo[] } | null = null;
  private failedAt = 0;
  constructor(private readonly db: DbService) {}

  async refresh(): Promise<{ total: number; free: number; at: Date }> {
    return oneAtATime('model-list', async () => {
      const models = await new OpenRouterClient({ key: null, baseUrl: openRouterUrl(), title: config().OPENROUTER_APP_TITLE }).models();
      // An empty or tiny answer is a mistake of the service, not the end of all models.
      if (!models.length) throw new Error('OpenRouter sent an empty model list. The old one stays.');
      const at = new Date();
      await this.db.llmModels.bulkWrite(models.map((m) => ({ updateOne: { filter: { id: m.id }, update: { $set: { ...m, listedAt: at, goneAt: null } }, upsert: true } })), { ordered: false });
      await this.db.llmModels.updateMany({ listedAt: { $lt: at }, goneAt: null }, { $set: { goneAt: at } });
      this.memory = null;
      return { total: models.length, free: models.filter((m) => m.free).length, at };
    });
  }

  /** The list as it is stored. Read again first when it is old; if that fails, the stored one is used while it can be trusted. */
  async get(): Promise<{ models: ModelInfo[]; readAt: Date | null; fresh: boolean }> {
    if (!this.memory || Date.now() - this.memory.at > 60_000) await this.load();
    const age = () => (this.memory!.readAt ? Date.now() - +this.memory!.readAt : Infinity);
    if (age() > OLD_MS && Date.now() - this.failedAt > 5 * 60_000) {
      try {
        await this.refresh();
        await this.load();
      } catch (e) {
        this.failedAt = Date.now();
        this.log.warn(`model list: ${(e as Error).message}`);
      }
    }
    return { models: this.memory!.models, readAt: this.memory!.readAt, fresh: age() < STALE_MS };
  }

  private async load() {
    const rows: any[] = await this.db.llmModels.find({ goneAt: null }).lean();
    this.memory = { at: Date.now(), readAt: rows[0]?.listedAt ? new Date(Math.max(...rows.map((r) => +new Date(r.listedAt)))) : null, models: rows.map((r) => ({ ...r, endsAt: r.endsAt ? new Date(r.endsAt) : null, reasoning: r.reasoning ?? null }) as ModelInfo) };
  }

  /** After a test or a restore changed the stored list. */
  forget() {
    this.memory = null;
    this.failedAt = 0;
  }
}
