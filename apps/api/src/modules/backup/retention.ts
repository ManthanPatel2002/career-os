import { Injectable, Logger } from '@nestjs/common';
import { POST_DAYS_START, dayIn } from '@careeros/shared';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';

const DAY = 86400_000;

/** Deletes old records, only when the person switched it on. A job that anything of theirs refers to is never deleted. */
@Injectable()
export class RetentionService {
  private readonly log = new Logger('Retention');
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** Closed jobs that nobody saved, applied to, wrote about or added by hand, and that no search has seen for this long. */
  private async oldJobs(userId: string, days: number, now: Date) {
    const before = new Date(+now - days * DAY);
    const rows: any[] = await this.db.jobs
      .find({ userId, status: { $in: ['expired', 'closed'] }, saved: { $ne: true }, importedManually: { $ne: true }, mergedInto: null, updatedAt: { $lt: before }, $or: [{ lastSeenAt: { $lt: before } }, { lastSeenAt: null }] })
      .select('_id')
      .limit(20_000)
      .lean();
    if (!rows.length) return [];
    const ids = rows.map((r) => r._id);
    const one = ['applications', 'appDocs', 'outreach', 'interviews', 'preps', 'applySessions', 'freelance', 'resumes', 'learning', 'clientProjects'] as const;
    const used: unknown[][] = await Promise.all([...one.map((c) => (this.db[c].schema.path('jobId') ? this.db[c].distinct('jobId', { userId, jobId: { $in: ids } }) : [])), this.db.recruiters.distinct('jobIds', { userId, jobIds: { $in: ids } })]);
    const keep = new Set(used.flat().map(String));
    return ids.filter((id) => !keep.has(String(id)));
  }

  /** The text of posts you dismissed goes after 30 days, unless you chose another time. What the post was stays, without its words. */
  private dismissedPosts(userId: string, days: number, now: Date) {
    return { userId, state: { $in: ['dismissed', 'filed'] }, jobIds: { $size: 0 }, textRemovedAt: null, capturedAt: { $lt: new Date(+now - days * DAY) } };
  }

  private logFilters(days: number, now: Date) {
    const before = new Date(+now - days * DAY);
    return { runs: { createdAt: { $lt: before } }, calls: { at: { $lt: before } } };
  }

  async overview(userId: string, now = new Date()) {
    const s: any = await this.db.settings.findOne({ userId }).select('retention').lean();
    const r = s?.retention ?? {};
    return { closedJobDays: r.closedJobDays ?? null, logDays: r.logDays ?? null, postDays: r.postDays === undefined ? POST_DAYS_START : r.postDays, lastAt: r.lastAt ?? null, lastJobs: r.lastJobs ?? 0, lastLogs: r.lastLogs ?? 0, closedJobs: await this.db.jobs.countDocuments({ userId, status: { $in: ['expired', 'closed'] } }), now };
  }

  /** What a choice would delete today. */
  async preview(userId: string, q: { closedJobDays?: number; logDays?: number; postDays?: number }, now = new Date()) {
    const f = q.logDays ? this.logFilters(q.logDays, now) : null;
    const [jobs, runs, calls] = await Promise.all([q.closedJobDays ? this.oldJobs(userId, q.closedJobDays, now) : [], f ? this.db.agentRuns.countDocuments({ userId, ...f.runs }) : 0, f ? this.db.mcpLogs.countDocuments({ userId, ...f.calls }) : 0]);
    return { jobs: jobs.length, logs: runs + calls, posts: q.postDays ? await this.db.records.countDocuments(this.dismissedPosts(userId, q.postDays, now)) : 0 };
  }

  async update(userId: string, b: { closedJobDays?: number | null; logDays?: number | null; postDays?: number | null }) {
    const set = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined).map(([k, v]) => [`retention.${k}`, v]));
    if (Object.keys(set).length) await this.db.settings.updateOne({ userId }, { $set: set }, { upsert: true });
    await this.audit.log({ userId, action: 'retention.settings', meta: b });
    return this.overview(userId);
  }

  /** Once a day. */
  async run(userId: string, now = new Date()): Promise<{ jobs: number; logs: number; posts: number } | null> {
    const s: any = await this.db.settings.findOne({ userId }).select('retention').lean();
    const r = s?.retention ?? {};
    const postDays: number | null = r.postDays === undefined ? POST_DAYS_START : r.postDays;
    if (!r.closedJobDays && !r.logDays && !postDays) return null;
    const tz = await this.db.timeZone(userId);
    if (r.lastAt && dayIn(tz, new Date(r.lastAt)) === dayIn(tz, now)) return null;
    // Claimed first, so that two processes never do it twice.
    const mine = await this.db.settings.updateOne({ userId, 'retention.lastAt': r.lastAt ?? null }, { $set: { 'retention.lastAt': now } });
    if (!mine.modifiedCount) return null;
    const out = { jobs: 0, logs: 0, posts: 0 };
    if (postDays) out.posts = (await this.db.records.updateMany(this.dismissedPosts(userId, postDays, now), { $set: { text: '', textRemovedAt: now }, $unset: { reading: 1, edits: 1, found: 1, authorName: 1, authorUrl: 1, authorHeadline: 1 } })).modifiedCount;
    if (r.closedJobDays) {
      const ids = await this.oldJobs(userId, r.closedJobDays, now);
      for (let i = 0; i < ids.length; i += 1000) {
        const part = ids.slice(i, i + 1000);
        await this.db.matches.deleteMany({ userId, jobId: { $in: part } });
        await this.db.chunks.deleteMany({ userId, sourceType: 'job', sourceId: { $in: part.map(String) } });
        out.jobs += (await this.db.jobs.deleteMany({ userId, _id: { $in: part } })).deletedCount;
      }
    }
    if (r.logDays) {
      const f = this.logFilters(r.logDays, now);
      out.logs = (await this.db.agentRuns.deleteMany({ userId, ...f.runs })).deletedCount + (await this.db.mcpLogs.deleteMany({ userId, ...f.calls })).deletedCount;
    }
    await this.db.settings.updateOne({ userId }, { $set: { 'retention.lastJobs': out.jobs, 'retention.lastLogs': out.logs } });
    if (out.jobs || out.logs || out.posts) await this.audit.log({ userId, action: 'retention.deleted', meta: out });
    this.log.log(`old records removed: ${out.jobs} jobs, ${out.logs} log entries, the text of ${out.posts} dismissed posts`);
    return out;
  }
}
