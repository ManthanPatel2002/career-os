import { BadRequestException } from '@nestjs/common';
import { SAFETY_START, dayIn, limitText, zonedTime, type LimitKind, type SafetySettings } from '@careeros/shared';
import type { DbService } from '../database/database.module';

/** The user's own limits and data rules, with the starting values for what they never set. */
export async function safetyOf(db: DbService, userId: string): Promise<SafetySettings> {
  const s: any = await db.settings.findOne({ userId }).select('safety').lean();
  return { ...SAFETY_START, ...Object.fromEntries(Object.entries(s?.safety ?? {}).filter(([, v]) => v != null)) };
}

/** What went out today, in the user's own time zone. The daily email to yourself does not count. */
export async function sentToday(db: DbService, userId: string, now = new Date()): Promise<Record<LimitKind, number>> {
  const tz = await db.timeZone(userId);
  const start = zonedTime(dayIn(tz, now), '00:00', tz);
  const [email, linkedin] = await Promise.all([
    db.emails.countDocuments({ userId, direction: 'outbound', $or: [{ status: 'sent', sentAt: { $gte: start } }, { status: 'sending', updatedAt: { $gte: start } }] }),
    db.outreach.countDocuments({ userId, channel: { $in: ['linkedin_message', 'linkedin_connection'] }, sentAt: { $gte: start } }),
  ]);
  return { email, linkedin };
}

export async function limitsOf(db: DbService, userId: string, now = new Date()) {
  const [s, n] = await Promise.all([safetyOf(db, userId), sentToday(db, userId, now)]);
  return { email: { limit: s.emailPerDay, sent: n.email, left: Math.max(0, s.emailPerDay - n.email) }, linkedin: { limit: s.linkedinPerDay, sent: n.linkedin, left: Math.max(0, s.linkedinPerDay - n.linkedin) } };
}

/** Stops an email that would go over the user's own daily limit. */
export async function assertEmailLimit(db: DbService, userId: string, now = new Date()) {
  const { email } = await limitsOf(db, userId, now);
  if (!email.left) throw new BadRequestException({ message: limitText('email', email.limit), code: 'DAILY_LIMIT' });
}
