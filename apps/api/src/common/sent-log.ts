import type { DbService } from '../database/database.module';

const FOLLOW_UP_MS = 7 * 86400_000;

/** The statuses an answer moves on from. What you set by hand later than that stays. */
export const BEFORE_REPLY = ['new', 'connection_requested', 'connected', 'contacted'];
/** A connection request is not a message yet, so it has its own status. */
export const afterSending = (channel: string) => (channel === 'linkedin_connection' ? { from: ['new'], to: 'connection_requested' } : { from: ['new', 'connection_requested', 'connected'], to: 'contacted' });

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
    const next = afterSending(m.channel);
    await db.recruiters.updateOne({ _id, userId, status: { $in: next.from } }, { status: next.to });
  }
  if (m.applicationId) {
    const where = m.channel === 'email' ? 'Email' : m.channel.startsWith('linkedin') ? 'LinkedIn message' : m.channel === 'whatsapp' ? 'WhatsApp message' : 'Message';
    await db.applications.updateOne({ _id: m.applicationId as any, userId }, { $push: { activity: { at: m.at, type: m.channel === 'email' ? 'email' : 'message', note: `${where} sent${m.to ? ` to ${m.to}` : ''}: ${m.summary.slice(0, 160)}` } } });
  }
  // A proposal that went out by email. An edit ends the request, so the current version is the one that was sent.
  if (m.outreachId) {
    const o: any = await db.outreach.findOne({ _id: m.outreachId as any, userId, leadId: { $ne: null } }).select('leadId').lean();
    const lead: any = o && (await db.freelance.findOne({ _id: o.leadId, userId, sentAt: null }).select('version').lean());
    if (lead) await db.freelance.updateOne({ _id: lead._id, userId, sentAt: null }, { $set: { status: 'proposal_sent', sentAt: m.at, sentVersion: lead.version ?? 0 }, $push: { history: { status: 'proposal_sent', at: m.at, note: `Sent by email${m.to ? ` to ${m.to}` : ''} after your approval` } } });
  }
  // A sent reply to a freelance lead moves its record on, so the pipeline and the list of leads say the same.
  if (m.outreachId) {
    const o: any = await db.outreach.findOne({ _id: m.outreachId as any, userId, messageType: { $in: ['lead_dm', 'freelance_proposal'] }, jobId: { $ne: null } }).select('jobId').lean();
    if (o) await db.freelance.updateOne({ userId, jobId: o.jobId, status: { $in: ['discovered', 'interested'] } }, { $set: { status: 'contacted' }, $push: { history: { status: 'contacted', at: m.at, note: 'You wrote to them' } } });
  }
}

export interface ReceivedMessage {
  at: Date;
  channel: string;
  text: string;
  recruiterId?: unknown;
  applicationId?: unknown;
  emailId?: unknown;
  /** The message it answers, when that is known. */
  outreachId?: unknown;
}

/** The message they answered counts as answered. Reply rates of templates rest on this. */
export async function markAnswered(db: DbService, userId: string, m: Pick<ReceivedMessage, 'at' | 'recruiterId' | 'applicationId' | 'outreachId'>) {
  const which = m.outreachId ? { _id: m.outreachId } : m.recruiterId ? { recruiterId: m.recruiterId } : m.applicationId ? { applicationId: m.applicationId } : null;
  if (!which) return null;
  return db.outreach.findOneAndUpdate({ userId, status: 'sent', sentAt: { $lte: m.at }, ...(which as object) }, { $set: { status: 'replied', repliedAt: m.at } }, { sort: { sentAt: -1 }, new: true }).lean();
}

/** Write down an answer: on the contact, on the application, and on the message it answers. */
export async function recordReceived(db: DbService, userId: string, m: ReceivedMessage) {
  if (m.recruiterId) {
    const _id = m.recruiterId as any;
    await db.recruiters.updateOne({ _id, userId }, { $max: { lastContactedAt: m.at }, $push: { communications: { channel: m.channel, direction: 'inbound', summary: m.text.slice(0, 4000), occurredAt: m.at, emailId: m.emailId } } });
    await db.recruiters.updateOne({ _id, userId, status: { $in: BEFORE_REPLY } }, { status: 'replied' });
  }
  if (m.applicationId) await db.applications.updateOne({ _id: m.applicationId as any, userId }, { $push: { activity: { at: m.at, type: m.channel === 'email' ? 'email' : 'message', note: `Answer received: ${m.text.replace(/\s+/g, ' ').slice(0, 160)}` } } });
  await markAnswered(db, userId, m);
}
