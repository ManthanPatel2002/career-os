import type { DbService } from '../database/database.module';

const FOLLOW_UP_MS = 7 * 86400_000;

export interface SentMessage {
  at: Date;
  channel: string;
  /** One line for the contact's log. */
  summary: string;
  to?: string | null;
  recruiterId?: unknown;
  applicationId?: unknown;
  emailId?: unknown;
  outreachId?: unknown;
}

/**
 * Write down a message that was really sent, by Gmail or by the user, on the contact and the application it belongs to.
 * A follow-up is planned a week later unless the contact already has one ahead.
 */
export async function recordSent(db: DbService, userId: string, m: SentMessage) {
  if (m.recruiterId) {
    const _id = m.recruiterId as any;
    await db.recruiters.updateOne(
      { _id, userId },
      { $max: { lastContactedAt: m.at }, $push: { communications: { channel: m.channel, direction: 'outbound', summary: m.summary.slice(0, 300), occurredAt: m.at, emailId: m.emailId, outreachId: m.outreachId } } },
    );
    await db.recruiters.updateOne({ _id, userId, $or: [{ nextFollowUpAt: null }, { nextFollowUpAt: { $lte: m.at } }] }, { $set: { nextFollowUpAt: new Date(m.at.getTime() + FOLLOW_UP_MS) } });
    await db.recruiters.updateOne({ _id, userId, status: 'new' }, { status: 'contacted' });
  }
  if (m.applicationId) {
    const where = m.channel === 'email' ? 'Email' : m.channel.startsWith('linkedin') ? 'LinkedIn message' : 'Message';
    await db.applications.updateOne({ _id: m.applicationId as any, userId }, { $push: { activity: { at: m.at, type: m.channel === 'email' ? 'email' : 'message', note: `${where} sent${m.to ? ` to ${m.to}` : ''}: ${m.summary.slice(0, 160)}` } } });
  }
  // A sent reply to a freelance lead moves its record on, so the pipeline and the list of leads say the same.
  if (m.outreachId) {
    const o: any = await db.outreach.findOne({ _id: m.outreachId as any, userId, messageType: { $in: ['lead_dm', 'freelance_proposal'] }, jobId: { $ne: null } }).select('jobId').lean();
    if (o) await db.freelance.updateOne({ userId, jobId: o.jobId, status: { $in: ['discovered', 'interested'] } }, { $set: { status: 'contacted' }, $push: { history: { status: 'contacted', at: m.at, note: 'You wrote to them' } } });
  }
}
