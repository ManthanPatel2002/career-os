import type { DbService } from '../../database/database.module';

const HOLDERS = ['applications', 'appDocs', 'outreach', 'interviews', 'preps', 'applySessions', 'freelance', 'resumes', 'learning', 'clientProjects'] as const;

/** Which of these openings a record of yours refers to: an application, a letter, a resume, an interview, a contact. */
export async function usedJobs(db: DbService, userId: string, ids: unknown[]): Promise<Set<string>> {
  const used: unknown[][] = await Promise.all([
    ...HOLDERS.map((c) => (db[c].schema.path('jobId') ? db[c].distinct('jobId', { userId, jobId: { $in: ids } }) : [])),
    db.recruiters.distinct('jobIds', { userId, jobIds: { $in: ids } }),
  ]);
  return new Set(used.flat().map(String));
}

/** Deletes openings with their match and their search index. Ask `usedJobs` first. */
export async function dropJobs(db: DbService, userId: string, ids: unknown[]): Promise<number> {
  let n = 0;
  for (let i = 0; i < ids.length; i += 1000) {
    const part = ids.slice(i, i + 1000);
    await db.matches.deleteMany({ userId, jobId: { $in: part } });
    await db.chunks.deleteMany({ userId, sourceType: 'job', sourceId: { $in: part.map(String) } });
    n += (await db.jobs.deleteMany({ userId, _id: { $in: part } })).deletedCount;
  }
  return n;
}
