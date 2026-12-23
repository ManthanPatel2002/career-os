import { dayIn } from '@careeros/shared';
import { Injectable } from '@nestjs/common';
import { readFile, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { AuthUser } from '../../common/common';
import { csv } from '../../common/csv';
import { zip, type ZipEntry } from '../../common/zip';
import { config } from '../../config';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { USER_COLLECTIONS, scrub, type UserCollection } from '../../database/user-data';
import { AuthService } from '../auth/auth';
import { BootstrapService } from '../auth/bootstrap.service';
import { AutomationScheduler } from '../automation/automation';
import { BackupService } from '../backup/backup';
import { EmailService } from '../email/email';
import { EvidenceService } from '../evidence/evidence';
import { McpService } from '../mcp/mcp';
import { STORAGE_AREAS, StorageService } from '../storage/storage.service';

/** File names a person understands. What is not listed keeps the name of its collection. */
const NAMES: Partial<Record<UserCollection, string>> = {
  resumeVersions: 'fixed-resume-versions', resumeExports: 'resume-downloads', resumeChecks: 'resume-checks', resumeSuggestions: 'resume-suggestions', profiles: 'profile', items: 'career-entries-and-skills', appVersions: 'application-versions', appDocs: 'letters-and-answers', recruiters: 'contacts', contactMerges: 'merged-contacts', records: 'original-posts', jobMerges: 'joined-openings', outreach: 'messages', preps: 'interview-preparation', aiUsage: 'ai-usage', agentRuns: 'agent-activity', chunks: 'knowledge-base',
  rules: 'automation-rules', runs: 'automation-runs', cursors: 'source-positions', mcpServers: 'mcp-servers', mcpTools: 'mcp-tools', mcpLogs: 'mcp-calls', freelance: 'freelance-leads', applySessions: 'apply-sessions', apiTokens: 'access-tokens', journalDrafts: 'journal-drafts', promotions: 'promotion-case', presence: 'public-texts', clientProjects: 'freelance-projects', savedSearches: 'saved-searches', scheduled: 'scheduled-emails', inboxMarks: 'inbox-marks', repos: 'github-repositories',
  researchRuns: 'researches', researchEvents: 'research-steps', researchSync: 'research-positions', rawItems: 'texts-from-sources', llmCache: 'saved-ai-answers',
};

const README = (name: string, day: string) => `CareerOS export

Made on ${day} for ${name}.

profile/        Your confirmed career profile (JSON Resume format, PDF, Word).
files/          The resumes and documents you uploaded, as they were.
tables/         Applications, contacts and jobs for Excel or another spreadsheet.
data/           Every record CareerOS keeps about you, one JSON file per kind.

Passwords, keys and sign-ins are not in this export.
This file is not protected. Keep it in a safe place.
To move CareerOS to another computer, use a backup instead (Settings, Backup & restore).
`;

@Injectable()
export class MyDataService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly bootstrap: BootstrapService,
    private readonly backup: BackupService,
    private readonly storage: StorageService,
    private readonly evidence: EvidenceService,
    private readonly email: EmailService,
    private readonly mcp: McpService,
    private readonly scheduler: AutomationScheduler,
  ) {}

  /** All records in one JSON file, without secrets and file paths. */
  async json(u: AuthUser) {
    const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), user: { name: u.name, email: u.email } };
    for (const c of USER_COLLECTIONS) out[c] = scrub(await this.db[c].find({ userId: u.id }).lean());
    await this.audit.log({ userId: u.id, action: 'data.export' });
    return Buffer.from(JSON.stringify(out, null, 2));
  }

  async zip(u: AuthUser) {
    await this.audit.log({ userId: u.id, action: 'data.export', meta: { format: 'zip' } });
    return zip(this.entries(u));
  }

  private async *entries(u: AuthUser): AsyncGenerator<ZipEntry> {
    const userId = u.id;
    yield { name: 'README.txt', data: Buffer.from(README(u.name, dayIn(await this.db.timeZone(u.id)))) };
    for (const f of ['json', 'pdf', 'docx'] as const) {
      const p = await this.evidence.exportProfile(userId, f);
      yield { name: `profile/${p.name}`, data: p.buf };
    }
    yield* this.files(userId);
    const apps: any[] = await this.db.applications.find({ userId, deletedAt: null }).sort({ createdAt: 1 }).lean();
    yield { name: 'tables/applications.csv', data: csv(['Title', 'Company', 'Status', 'Source', 'Applied', 'Follow-up', 'Link', 'Notes'], apps.map((a) => [a.title, a.company, a.status, a.source, a.appliedAt, a.followUpAt, a.url, a.notes])) };
    const people: any[] = await this.db.recruiters.find({ userId, deletedAt: null }).sort({ name: 1 }).lean();
    yield { name: 'tables/contacts.csv', data: csv(['Name', 'Role', 'Company', 'Email', 'Phone', 'LinkedIn', 'Status', 'Last contact', 'Notes'], people.map((c) => [c.name, c.role, c.company, c.email, c.phone, c.linkedinUrl, c.status, c.lastContactedAt, c.notes])) };
    const jobs: any[] = await this.db.jobs.find({ userId }).select('title company location source status salaryText postedAt url saved').sort({ createdAt: 1 }).lean();
    yield { name: 'tables/jobs.csv', data: csv(['Title', 'Company', 'Location', 'Source', 'Status', 'Pay', 'Posted', 'Link', 'Saved'], jobs.map((j) => [j.title, j.company, j.location, j.source, j.status, j.salaryText, j.postedAt, j.url, j.saved ? 'yes' : ''])) };
    for (const c of USER_COLLECTIONS) {
      const rows = await this.db[c].find({ userId }).lean();
      if (rows.length) yield { name: `data/${NAMES[c] ?? c}.json`, data: Buffer.from(JSON.stringify(scrub(rows), null, 2)) };
    }
  }

  private async *files(userId: string): AsyncGenerator<ZipEntry> {
    const read = async (folder: string, f: any): Promise<ZipEntry | null> => {
      const data = f.storagePath && (await this.storage.read(f.storagePath).catch(() => null));
      return data ? { name: `files/${folder}/${(f.fileName ?? 'file').replace(/\//g, '_')}`, data, at: f.at ?? f.createdAt } : null;
    };
    for (const r of (await this.db.resumes.find({ userId, deletedAt: null }).select('fileName createdAt +storagePath').lean()) as any[]) {
      const e = await read('resumes', r);
      if (e) yield e;
    }
    for (const d of (await this.db.documents.find({ userId, deletedAt: null }).select('+storagePath +previousVersions.storagePath').lean()) as any[]) {
      for (const [folder, f] of [['documents', d], ...(d.previousVersions ?? []).map((v: any) => ['documents/older versions', v])] as Array<[string, any]>) {
        const e = await read(folder, f);
        if (e) yield e;
      }
    }
    const photos = join(resolve(config().STORAGE_DIR), 'photos', userId.replace(/[^a-f0-9]/gi, ''));
    for (const name of await readdir(photos).catch(() => [])) yield { name: `files/photos/${name}`, data: await readFile(join(photos, name)) };
  }

  /** Everything goes and every account is disconnected. The login stays, with an empty account as on the first day. */
  async deleteEverything(u: AuthUser, b: { password: string; keepBackups: boolean }) {
    await this.auth.confirmPassword(u.id, b.password, 'delete');
    const tz = await this.db.timeZone(u.id);
    const kept = b.keepBackups ? await this.backup.beforeDeletion(u.id) : null;
    const google = await this.email.disconnect(u.id).catch(() => ({ ok: false }));
    for (const s of (await this.db.mcpServers.find({ userId: u.id }).select('_id').lean()) as any[]) await this.mcp.disconnect(u.id, String(s._id), true).catch(() => undefined);
    const deleted: Record<string, number> = {};
    for (const c of [...USER_COLLECTIONS, 'emailAccounts', 'audit'] as const) deleted[c] = (await this.db[c].deleteMany({ userId: u.id })).deletedCount;
    for (const area of STORAGE_AREAS) await rm(join(resolve(config().STORAGE_DIR), area, u.id.replace(/[^a-f0-9]/gi, '')), { recursive: true, force: true });
    if (!b.keepBackups) await this.backup.removeAll(u.id);
    await this.db.users.updateOne({ _id: u.id }, { $unset: { lockAfterMinutes: 1, lastDataTask: 1 } });
    await this.bootstrap.initUser(u.id, u.name, u.email, tz);
    await this.scheduler.syncAll().catch(() => undefined);
    const records = Object.values(deleted).reduce((a, n) => a + n, 0);
    await this.audit.log({ userId: u.id, action: 'data.delete', meta: { records, backupKept: kept } });
    return { ok: true, records, deleted, backup: kept, google };
  }
}
