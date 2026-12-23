import { RISK_LABELS, type RiskLevel } from '@careeros/shared';
import type { DbService } from '../database/database.module';

export interface Caution {
  level: RiskLevel;
  label: string;
  /** The opening the documents belong to. */
  title: string;
  reasons: string[];
}

/**
 * Documents that would go to somebody whose opening looks suspicious. The opening is found through the message, the
 * application, the contact or the address. An opening you checked yourself asks nothing.
 */
export async function cautionFor(db: DbService, userId: string, emailId: unknown): Promise<Caution | null> {
  const e: any = await db.emails.findOne({ _id: emailId as any, userId }).select('to recruiterId applicationId outreachId attachmentIds').lean();
  if (!e?.attachmentIds?.length) return null;
  const [o, a, c]: any[] = await Promise.all([
    e.outreachId ? db.outreach.findOne({ _id: e.outreachId, userId }).select('jobId').lean() : null,
    e.applicationId ? db.applications.findOne({ _id: e.applicationId, userId }).select('jobId').lean() : null,
    e.recruiterId ? db.recruiters.findOne({ _id: e.recruiterId, userId }).select('jobIds').lean() : null,
  ]);
  const ids = [o?.jobId, a?.jobId, ...(c?.jobIds ?? [])].filter(Boolean);
  const to = String(e.to ?? '').trim().toLowerCase();
  const jobs: any[] = await db.jobs.find({ userId, riskLevel: { $in: ['suspicious', 'high'] }, 'trust.own.verdict': { $ne: 'real' }, $or: [{ _id: { $in: ids } }, { contactEmail: to }] }).select('title trust riskLevel').limit(10).lean();
  const j = jobs.find((x) => x.riskLevel === 'high') ?? jobs[0];
  return j ? { level: j.riskLevel, label: RISK_LABELS[j.riskLevel as RiskLevel], title: j.title, reasons: [...(j.trust?.own?.verdict === 'suspicious' ? ['You marked this opening as suspicious.'] : []), ...(j.trust?.reasons ?? []).map((r: any) => r.why as string)].slice(0, 6) } : null;
}
