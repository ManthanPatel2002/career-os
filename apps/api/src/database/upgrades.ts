import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DEFAULT_MATCH_WEIGHTS, LEGACY_MATCH_WEIGHTS, fixEncoding } from '@careeros/shared';
import { DbService } from './database.module';

/**
 * Data upgrades for v3, run at start. Each only touches records that still have the old shape,
 * so it is safe to run again (for example after restoring an older backup) and never deletes anything.
 */
@Injectable()
export class DataUpgrades implements OnApplicationBootstrap {
  private readonly log = new Logger('DataUpgrades');
  constructor(private readonly db: DbService) {}
  async onApplicationBootstrap() {
    try {
      // Every contact saved before categories existed was added as a recruiter.
      const contacts = await this.db.recruiters.updateMany({ category: { $exists: false } }, { $set: { category: 'recruiter' } });
      // Only settings that still hold exactly the old defaults move to the new ones; customised weights stay.
      const untouched = Object.fromEntries(Object.entries(LEGACY_MATCH_WEIGHTS).map(([k, v]) => [`matchWeights.${k}`, v]));
      const weights = await this.db.settings.updateMany({ ...untouched, 'matchWeights.compensation': { $exists: false } }, { $set: { matchWeights: { ...DEFAULT_MATCH_WEIGHTS } } });
      if (contacts.modifiedCount || weights.modifiedCount) this.log.log(`Upgraded ${contacts.modifiedCount} contacts and ${weights.modifiedCount} settings to v3 M2`);
      await this.repairJobText();
    } catch (e) {
      this.log.error(`Data upgrade failed: ${(e as Error).message}`);
    }
  }

  /** Posts saved while a feed's double-encoded text was stored as it came ("whatâ€™s"). */
  private async repairJobText() {
    const garbled = { $regex: '\\x{00e2}[\\x{0080}-\\x{00bf}]|\\x{00c3}[\\x{0080}-\\x{00bf}]|\\x{00c2}[\\x{0080}-\\x{00bf}]' };
    const jobs: any[] = await this.db.jobs.find({ $or: [{ description: garbled }, { title: garbled }] }).select('title description').limit(5000).lean();
    const ops = jobs
      .map((j) => ({ id: j._id, set: { title: fixEncoding(j.title), description: fixEncoding(j.description ?? '') }, was: j }))
      .filter((x) => x.set.title !== x.was.title || x.set.description !== (x.was.description ?? ''))
      .map((x) => ({ updateOne: { filter: { _id: x.id }, update: { $set: x.set } } }));
    if (ops.length) {
      await this.db.jobs.bulkWrite(ops, { timestamps: false });
      this.log.log(`Repaired garbled characters in ${ops.length} saved jobs`);
    }
  }
}
