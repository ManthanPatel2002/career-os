import type { DbService } from '../database/database.module';
import { oid } from './common';

const DAY = 86400_000;
/** An unanswered message older than this is history, not something waiting. */
const REPLY_DAYS = 60;

/** People whose last recorded message to you has no answer yet, newest first. Do Not Contact is left out. */
export async function waitingReplies(db: DbService, userId: string, now = new Date()) {
  const rows: any[] = await db.recruiters.aggregate([
    { $match: { userId: oid(userId), deletedAt: null, status: { $ne: 'do_not_contact' }, 'communications.0': { $exists: true } } },
    { $project: { name: 1, company: 1, category: 1, communications: 1 } },
    { $unwind: '$communications' },
    { $match: { 'communications.occurredAt': { $ne: null } } },
    { $sort: { 'communications.occurredAt': 1 } },
    { $group: { _id: '$_id', name: { $last: '$name' }, company: { $last: '$company' }, category: { $last: '$category' }, last: { $last: '$communications' } } },
    { $match: { 'last.direction': 'inbound', 'last.occurredAt': { $gte: new Date(+now - REPLY_DAYS * DAY) } } },
    { $sort: { 'last.occurredAt': -1 } },
  ]);
  return rows.map((r) => ({ id: String(r._id), name: r.name as string, company: (r.company ?? null) as string | null, category: (r.category ?? 'professional') as string, channel: r.last.channel, summary: (r.last.summary ?? null) as string | null, at: r.last.occurredAt as Date }));
}
