/** Which resume fits a job, and who got which version of a resume. Counted from the records, without a model. */
import { Controller, Get, Injectable, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { skillRows } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe } from '../../common/common';
import { DbService } from '../../database/database.module';
import { ResumeChecks } from './checks';
import { ResumeDrafts } from './drafts';

export interface SentResume { kind: 'application' | 'email'; resumeId: string; name: string; number: number | null; fixedId: string | null; /** The kept file, exactly as it went out. */ exportId: string | null; to: string; contactId: string | null; href: string; at: Date; state: string }

@Injectable()
export class ResumeConnections {
  constructor(
    private readonly db: DbService,
    private readonly drafts: ResumeDrafts,
    private readonly checks: ResumeChecks,
  ) {}

  /** The resumes that fit a job, best first, each with its reasons. Counts what a resume shows; it says nothing about the chance of an answer. */
  async recommend(userId: string, jobId: string) {
    const job = (await this.db.jobs.exists({ _id: jobId, userId })) ? await this.checks.job(userId, { jobId }) : null;
    if (!job) throw new NotFoundException('Job not found');
    const [rows, mine]: [any[], Awaited<ReturnType<ResumeChecks['skills']>>] = await Promise.all([
      this.db.resumes.find({ userId, kind: 'version', deletedAt: null, archivedAt: null }).select('name status isDefault jobId content facts updatedAt').sort({ isDefault: -1, updatedAt: -1 }).limit(40).lean(),
      this.checks.skills(userId),
    ]);
    const out = await Promise.all(rows.filter((r) => r.content).map(async (r) => {
      const fixed = r.status === 'approved' ? await this.drafts.latest(userId, r._id) : null;
      const document = fixed?.document ?? (await this.drafts.build(userId, r)).document;
      const skills = skillRows({ document, job, ...mine });
      const shown = skills.filter((s) => s.place === 'shown').map((s) => s.skill);
      const forJob = String(r.jobId ?? '') === jobId;
      return {
        id: String(r._id), name: r.name as string, status: r.status as string, number: (fixed?.number ?? null) as number | null, isDefault: !!r.isDefault, forThisJob: forJob,
        found: shown, hidden: skills.filter((s) => ['have', 'unconfirmed'].includes(s.place)).map((s) => s.skill), gaps: skills.filter((s) => s.place === 'gap').map((s) => s.skill), total: skills.length,
        pct: skills.length ? Math.round((100 * shown.length) / skills.length) : null,
        reasons: [
          ...(forJob ? ['Made for this job'] : []),
          ...(skills.length ? [`Shows ${shown.length} of ${skills.length} skills that the job asks for`] : []),
          r.status === 'approved' ? `Approved, version ${fixed?.number ?? 1}` : 'A draft, so approve it before you send it',
          ...(r.isDefault ? ['Your default resume'] : []),
        ],
      };
    }));
    out.sort((a, b) => Number(b.forThisJob) - Number(a.forThisJob) || (b.pct ?? 0) - (a.pct ?? 0) || Number(b.status === 'approved') - Number(a.status === 'approved') || Number(b.isDefault) - Number(a.isDefault));
    return { best: out[0] ?? null, others: out.slice(1, 4), total: out.length };
  }

  /** Who got a resume: one resume, or everything that went to one contact. */
  async sent(userId: string, q: { resumeId?: string; contactId?: string }): Promise<SentResume[]> {
    const ref = q.resumeId ? `resume:${q.resumeId}` : /^resume:/;
    const contact: any = q.contactId ? await this.db.recruiters.findOne({ _id: q.contactId, userId }).select('_id').lean() : null;
    if (q.contactId && !contact) throw new NotFoundException('Contact not found');
    const [apps, emails]: any[][] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, appliedAt: { $ne: null }, resumeVersionId: q.resumeId ?? { $ne: null }, ...(contact ? { recruiterIds: contact._id } : {}) }).select('title company appliedAt status resumeVersionId resumeFixedId recruiterIds').sort({ appliedAt: -1 }).limit(100).lean(),
      this.db.emails.find({ userId, direction: 'outbound', status: 'sent', attachmentIds: ref, ...(contact ? { recruiterId: contact._id } : {}) }).select('to subject sentAt attachmentIds files recruiterId applicationId').sort({ sentAt: -1 }).limit(100).lean(),
    ]);
    const ids = [...new Set([...apps.map((a) => String(a.resumeVersionId)), ...emails.flatMap((e) => (e.attachmentIds as string[]).filter((x) => x.startsWith('resume:')).map((x) => x.slice(7)))])];
    const [resumes, fixed, people]: any[][] = await Promise.all([
      this.db.resumes.find({ userId, _id: { $in: ids } }).select('name').lean(),
      this.db.resumeVersions.find({ userId, _id: { $in: apps.map((a) => a.resumeFixedId).filter(Boolean) } }).select('number name').lean(),
      this.db.recruiters.find({ userId, _id: { $in: emails.map((e) => e.recruiterId).filter(Boolean) } }).select('name company').lean(),
    ]);
    const name = (id: string) => resumes.find((r) => String(r._id) === id)?.name ?? 'Deleted resume';
    const rows: SentResume[] = [
      ...apps.map((a) => {
        const v = fixed.find((x) => String(x._id) === String(a.resumeFixedId));
        return { kind: 'application' as const, resumeId: String(a.resumeVersionId), name: v?.name ?? name(String(a.resumeVersionId)), number: v?.number ?? null, fixedId: v ? String(v._id) : null, exportId: null, to: [a.title, a.company].filter(Boolean).join(', '), contactId: null, href: `/applications/${a._id}`, at: a.appliedAt, state: a.status };
      }),
      ...emails.flatMap((e) =>
        (e.attachmentIds as string[]).filter((x) => (q.resumeId ? x === ref : x.startsWith('resume:'))).map((x) => {
          const f = (e.files ?? []).find((y: any) => y.ref === x);
          const p = people.find((y) => String(y._id) === String(e.recruiterId));
          return { kind: 'email' as const, resumeId: x.slice(7), name: name(x.slice(7)), number: f?.number ?? null, fixedId: f?.fixedId ? String(f.fixedId) : null, exportId: f?.exportId ? String(f.exportId) : null, to: p ? [p.name, p.company].filter(Boolean).join(', ') : e.to, contactId: p ? String(p._id) : null, href: p ? `/recruiters/${p._id}` : '/inbox?view=sent', at: e.sentAt, state: 'sent' };
        }),
      ),
    ];
    return rows.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }
}

const sentQuery = z.object({ contactId: z.string().regex(/^[a-f0-9]{24}$/) });

@ApiTags('resumes')
@Controller()
export class ResumeConnectionsController {
  constructor(private readonly svc: ResumeConnections) {}

  @TokenScope('read')
  @Get('jobs/:id/recommended-resume')
  recommend(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.recommend(u.id, id);
  }
  /** Everything one contact got. */
  @Get('resumes/sent')
  toContact(@CurrentUser() u: AuthUser, @Query(new ZodPipe(sentQuery)) q: z.infer<typeof sentQuery>) {
    return this.svc.sent(u.id, q);
  }
  @Get('resumes/:id/sent')
  sent(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.sent(u.id, { resumeId: id });
  }
}
