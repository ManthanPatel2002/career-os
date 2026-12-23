import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { buildResume, entryIds, itemFacts, personFacts, DEFAULT_MATCH_WEIGHTS, LEGACY_MATCH_WEIGHTS, classifyLocation, cleanLocationPreferences, fixEncoding } from '@careeros/shared';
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
      await this.splitOrigin();
      await this.keepResumeFacts();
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

  /**
   * Where an opening was announced and what kind of work it is were one field. A permanent job from a post stood under freelance.
   * The old kind stays in `wasKind`; an older version of CareerOS can read these records as they are.
   */
  private async splitOrigin() {
    const todo: any[] = await this.db.jobs.distinct('userId', { origin: { $exists: false } });
    let posts = 0;
    for (const userId of todo) {
      const p: any = await this.db.profiles.findOne({ userId }).select('preferences.locations').lean();
      const prefs = p?.preferences?.locations ? cleanLocationPreferences(p.preferences.locations) : undefined;
      const moved: unknown[] = [];
      for await (const j of this.db.jobs.find({ userId, origin: { $exists: false }, kind: 'hiring_post' }).select('location country description employmentType workMode').lean().cursor() as AsyncIterable<any>) {
        const kind = j.employmentType === 'freelance' || j.employmentType === 'contract' ? j.employmentType : 'job';
        const loc = classifyLocation({ location: j.location, country: j.country, description: j.description, kind, remote: j.workMode === 'remote' ? true : null }, prefs);
        await this.db.jobs.updateOne({ _id: j._id }, { $set: { origin: 'post', kind, wasKind: 'hiring_post', locationTier: loc.tier, city: loc.city, indiaEligible: loc.indiaEligible } }, { timestamps: false });
        moved.push(j._id);
      }
      posts += moved.length;
      if (moved.length) await this.db.matches.updateMany({ userId, jobId: { $in: moved } }, { $set: { weightsHash: 'stale-origin' } });
      const written = await this.db.jobs.updateMany({ userId, origin: { $exists: false }, importedManually: true, $or: [{ authorName: { $nin: [null, ''] } }, { contact: { $nin: [null, ''] } }] }, { $set: { origin: 'post' } }, { timestamps: false });
      posts += written.modifiedCount;
      await this.db.jobs.updateMany({ userId, origin: { $exists: false } }, { $set: { origin: 'listing' } }, { timestamps: false });
    }
    if (todo.length) this.log.log(`Marked ${posts} openings as read from a post, all others as listings`);
  }

  /**
   * Resumes held ids of profile entries only, so they changed with the profile. Each gets a copy of the facts it shows today,
   * and an approved one gets its first fixed version. An older version of CareerOS ignores both. After it was used again, the
   * entries it added get their facts here.
   */
  private async keepResumeFacts() {
    let copied = 0;
    let fixed = 0;
    for await (const r of this.db.resumes.find({ kind: 'version', content: { $type: 'object' }, deletedAt: null }).select('userId name content facts status jobId').lean().cursor() as AsyncIterable<any>) {
      const ids = entryIds(r.content).filter((x) => /^[a-f0-9]{24}$/.test(String(x)));
      const missing = ids.filter((id) => !r.facts?.items?.[id]);
      const frozen = r.status !== 'approved' || (await this.db.resumeVersions.exists({ resumeId: r._id }));
      if (r.facts && !missing.length && frozen) continue;
      const [p, items, skills]: any[] = await Promise.all([this.db.profiles.findOne({ userId: r.userId }).lean(), this.db.items.find({ userId: r.userId, _id: { $in: ids }, deletedAt: null }).lean(), this.db.items.find({ userId: r.userId, type: 'skill', deletedAt: null }).select('title category verification').lean()]);
      const now = Object.fromEntries(items.map((i: any) => [String(i._id), itemFacts(i)]));
      const facts = { takenAt: r.facts?.takenAt ?? new Date().toISOString(), person: r.facts?.person ?? personFacts(p), items: { ...now, ...(r.facts?.items ?? {}) } };
      if (!r.facts || missing.some((id) => now[id])) {
        await this.db.resumes.updateOne({ _id: r._id }, { $set: { facts } }, { timestamps: false });
        copied++;
      }
      if (frozen) continue;
      // As it was exported until now, also when it holds entries that were never confirmed: those are named in the note.
      const trusted = (v: string | undefined) => v === 'verified' || v === 'user';
      const { document } = buildResume(r.content, facts, { all: true, confirmed: () => true, skills });
      const open = buildResume(r.content, facts, { confirmed: (_, f) => trusted(f.verification), skills: skills.filter((x: any) => trusted(x.verification)) }).leftOut;
      const names = [...open.entries.filter((e) => e.why === 'unconfirmed').map((e) => e.title), ...open.skills];
      const look = { template: null, design: null };
      const note = `Made when CareerOS was updated. Company, titles and dates come from your profile on that day.${names.length ? ` Not confirmed in your profile: ${names.slice(0, 8).join(', ')}.` : ''}`;
      const job: any = r.jobId ? await this.db.jobs.findOne({ _id: r.jobId, userId: r.userId }).select('title company').lean() : null;
      await this.db.resumeVersions
        .create({ userId: r.userId, resumeId: r._id, number: 1, name: r.name, reason: 'upgrade', note, content: r.content, facts, document, look, changes: [], summary: 'First version', jobId: r.jobId ?? undefined, target: { title: job?.title, company: job?.company }, contentHash: createHash('sha256').update(JSON.stringify({ document, look })).digest('hex'), at: new Date() })
        .then(() => fixed++, (e: any) => { if (e?.code !== 11000) throw e; });
    }
    if (copied || fixed) this.log.log(`Copied the facts into ${copied} resumes and fixed ${fixed} approved ones`);
  }
}
