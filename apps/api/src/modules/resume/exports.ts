/** Downloads: made in the background, kept for a while, each with its record. The same file of the same text is made once. */
import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Logger, NotFoundException, Param, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { pageImage, zipFiles, type Look } from '@careeros/document-engine';
import { EXPORT_DAYS, exportSchema, type ExportFormat, type ExportRequest, type ResumeDocument } from '@careeros/shared';
import type { Response } from 'express';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, fileHeader } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { StorageService } from '../storage/storage.service';
import { ResumeDrafts, contentHash } from './drafts';
import { ResumeFiles } from './files';

export const MIME: Record<ExportFormat, string> = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', zip: 'application/zip',
};
/** An A4 page at 200 dots per inch. */
const WIDTH = 1654;
const MAX_BYTES = 60 * 1024 * 1024;
const MAX_WAITING = 8;
/** Longer than any file takes. After that the work was cut off, for example by a restart. */
const CUT_OFF_MS = 3 * 60_000;
const AT_ONCE = 2;

interface Source { doc: ResumeDocument; look: Look; photo?: string | null; name: string; versionId?: unknown; number?: number }
class TooLarge extends Error {}

@Injectable()
export class ResumeExports {
  private readonly log = new Logger('Exports');
  private readonly line: Array<() => Promise<void>> = [];
  private running = 0;
  constructor(
    private readonly db: DbService,
    private readonly drafts: ResumeDrafts,
    private readonly files: ResumeFiles,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /** Notes a file that was handed out at once: which version, when, how large. No text of the resume. */
  note(userId: string, e: { resumeId?: unknown; documentId?: unknown; versionId?: unknown; number?: number | null; format: string; fileName: string; buf: Buffer; usedFor?: string }) {
    const at = new Date();
    return this.db.resumeExports.create({
      userId, resumeId: e.resumeId, documentId: e.documentId, versionId: e.versionId, number: e.number ?? undefined, format: e.format, fileName: e.fileName, size: e.buf.length,
      sha256: createHash('sha256').update(e.buf).digest('hex'), state: 'done', usedFor: e.usedFor ?? 'download', keep: !!e.usedFor && e.usedFor !== 'download', downloads: 1, downloadedAt: at, at,
    });
  }

  /** Keeps the exact file that is shown for an approval. What goes out later is this file and no other. */
  async pin(userId: string, e: { ref: string; resumeId?: unknown; documentId?: unknown; versionId?: unknown; number?: number | null; name: string; buf: Buffer; usedFor: 'email' | 'application' }) {
    const { path, sha256 } = await this.storage.save('exports', userId, e.buf, 'pdf');
    const x: any = await this.db.resumeExports.create({ userId, resumeId: e.resumeId, documentId: e.documentId, versionId: e.versionId, number: e.number ?? undefined, format: 'pdf', fileName: e.name, size: e.buf.length, sha256, state: 'done', storageKey: basename(path), usedFor: e.usedFor, keep: false, downloads: 0, at: new Date() });
    return { ref: e.ref, exportId: String(x._id), sha256, name: e.name, number: e.number ?? null, fixedId: e.versionId ? String(e.versionId) : null };
  }
  /** The kept file, checked against what was approved. */
  async pinned(userId: string, f: { exportId: string; sha256: string; name: string }) {
    const r: any = await this.db.resumeExports.findOne({ _id: f.exportId, userId }).select('+storageKey').lean();
    const buf = r?.storageKey ? await this.storage.readNamed('exports', userId, r.storageKey).catch(() => null) : null;
    if (!buf || createHash('sha256').update(buf).digest('hex') !== f.sha256) throw new BadRequestException('The attached file is not the one you approved. Prepare the email again.');
    return { buf, name: f.name, mime: MIME.pdf };
  }
  /** It went out: from now on the file is never cleaned up. */
  sentOut(userId: string, exportIds: string[]) {
    return this.db.resumeExports.updateMany({ userId, _id: { $in: exportIds } }, { $set: { keep: true } });
  }

  private async source(userId: string, id: string, number?: number): Promise<Source> {
    const r = await this.drafts.find(userId, id);
    const fixed = number ? await this.drafts.byNumber(userId, id, number) : r.status === 'approved' ? await this.drafts.latest(userId, id) : null;
    const from = fixed ?? r;
    const doc: ResumeDocument = fixed?.document ?? (await this.drafts.build(userId, r)).document;
    return { doc, look: this.drafts.look(from), photo: from.facts?.person?.photo, name: `${doc.name.trim().replace(/\s+/g, '_')}_${String(from.name).replace(/[^\p{L}\p{N}]+/gu, '_')}`.slice(0, 80), versionId: fixed?._id, number: fixed?.number };
  }

  private async build(userId: string, s: Source, format: ExportFormat, o: { page?: number; of?: string }): Promise<Buffer> {
    const file = async (f: 'pdf' | 'docx' | 'txt') => (await this.files.make(userId, s.doc, s.look, f, s.photo)).buf;
    if (format === 'pdf' || format === 'docx' || format === 'txt') return file(format);
    const pdf = await file('pdf');
    if (format !== 'zip') {
      const r = await pageImage(pdf, o.page ?? 1, { format, width: WIDTH });
      if ((o.page ?? 1) > r.pages) throw new BadRequestException(`This resume has ${r.pages} ${r.pages === 1 ? 'page' : 'pages'}.`);
      return r.buf;
    }
    if (o.of === 'all') return zipFiles([{ name: `${s.name}.pdf`, buf: pdf }, { name: `${s.name}.docx`, buf: await file('docx') }, { name: `${s.name}.txt`, buf: await file('txt') }]);
    const out: Array<{ name: string; buf: Buffer }> = [];
    let bytes = 0;
    for (let p = 1, pages = 1; p <= pages; p++) {
      const r = await pageImage(pdf, p, { format: o.of as 'png' | 'jpg', width: WIDTH });
      pages = r.pages;
      bytes += r.buf.length;
      if (pages > 30 || bytes > MAX_BYTES) throw new TooLarge();
      out.push({ name: `${s.name}_page_${p}.${o.of}`, buf: r.buf });
    }
    return zipFiles(out);
  }

  /** Answers at once; the file is made in the background. A file that is there already is not made again. */
  async start(userId: string, id: string, b: ExportRequest) {
    const s = await this.source(userId, id, b.number);
    const options = b.format === 'zip' ? { of: b.of } : b.format === 'png' || b.format === 'jpg' ? { page: b.page } : {};
    const hash = contentHash([b.format, options, s.name, s.doc, s.look, s.look.photo ? (s.photo ?? null) : null]);
    return oneAtATime(`export:${userId}`, async () => {
      const had: any = await this.db.resumeExports.findOne({ userId, resumeId: id, hash, number: s.number ?? null, state: { $in: ['waiting', 'making', 'done'] } }).sort({ at: -1 }).lean();
      if (had && this.view(had).state !== 'failed') return { ...this.view(had), reused: true };
      if ((await this.db.resumeExports.countDocuments({ userId, state: { $in: ['waiting', 'making'] }, at: { $gt: new Date(Date.now() - CUT_OFF_MS) } })) >= MAX_WAITING) throw new BadRequestException('Several files are being made already. Wait a moment.');
      const part = b.format === 'zip' && b.of !== 'all' ? `_${b.of}` : options.page && options.page > 1 ? `_page_${options.page}` : '';
      const row: any = await this.db.resumeExports.create({ userId, resumeId: id, versionId: s.versionId, number: s.number ?? null, format: b.format, fileName: `${s.name}${part}.${b.format}`, options, hash, state: 'waiting', usedFor: 'download', downloads: 0, at: new Date() });
      this.queue(() => this.work(userId, String(row._id), s, b.format, options));
      return { ...this.view(row.toObject()), reused: false };
    });
  }

  private queue(job: () => Promise<void>) {
    this.line.push(job);
    const next = () => {
      if (this.running >= AT_ONCE) return;
      const j = this.line.shift();
      if (!j) return;
      this.running++;
      void j().catch((e: Error) => this.log.warn(`export: ${e.name}`)).finally(() => { this.running--; next(); });
    };
    next();
  }

  private async work(userId: string, exportId: string, s: Source, format: ExportFormat, options: object) {
    // Only who changes it from waiting to making does the work.
    if (!(await this.db.resumeExports.updateOne({ _id: exportId, userId, state: 'waiting' }, { $set: { state: 'making' } })).modifiedCount) return;
    try {
      const make = () => this.build(userId, s, format, options);
      // One more try by itself. A clear answer is not tried again.
      const buf = await make().catch((e) => { if (e instanceof BadRequestException || e instanceof TooLarge) throw e; return make(); });
      if (buf.length > MAX_BYTES) throw new TooLarge();
      const { path, sha256 } = await this.storage.save('exports', userId, buf, format);
      const r = await this.db.resumeExports.updateOne({ _id: exportId, userId }, { $set: { state: 'done', size: buf.length, sha256, storageKey: basename(path) }, $unset: { error: 1 } });
      // Everything was deleted while it was made: leave no file behind.
      if (!r.matchedCount) await this.storage.remove(path);
    } catch (e) {
      // The text of an error can hold words of the resume, so only its kind is written into the log.
      this.log.warn(`export ${exportId} failed: ${(e as Error).name}`);
      const error = e instanceof BadRequestException ? e.message : e instanceof TooLarge ? 'This file would be too large. Choose single pages or the PDF.' : 'This file could not be made. Try again.';
      await this.db.resumeExports.updateOne({ _id: exportId, userId }, { $set: { state: 'failed', error } });
    }
  }

  private view(r: any) {
    const cut = (r.state === 'waiting' || r.state === 'making') && +new Date(r.at) < Date.now() - CUT_OFF_MS;
    return {
      id: String(r._id), resumeId: r.resumeId ? String(r.resumeId) : null, documentId: r.documentId ? String(r.documentId) : null, number: r.number ?? null, format: r.format as ExportFormat, options: r.options ?? {},
      fileName: r.fileName ?? null, size: r.size ?? null, state: cut ? 'failed' : (r.state as string), error: cut ? 'The work was cut off. Try again.' : (r.error ?? null),
      usedFor: r.usedFor, downloads: r.downloads ?? 0, at: r.at, downloadedAt: r.downloadedAt ?? null,
      /** The file itself is still kept. Without it, it is made again from the version. */
      kept: !!r.storageKey, keptUntil: r.storageKey && !r.keep ? new Date(+new Date(r.downloadedAt ?? r.at) + EXPORT_DAYS * 86400_000) : null,
    };
  }

  async list(userId: string, q: { resumeId?: string; documentId?: string }) {
    const rows: any[] = await this.db.resumeExports.find({ userId, ...(q.resumeId ? { resumeId: q.resumeId } : {}), ...(q.documentId ? { documentId: q.documentId } : {}) }).select('+storageKey').sort({ at: -1 }).limit(40).lean();
    return rows.map((r) => this.view(r));
  }
  private async row(userId: string, id: string): Promise<any> {
    const r = await this.db.resumeExports.findOne({ _id: id, userId }).select('+storageKey').lean();
    if (!r) throw new NotFoundException('This download is no longer there.');
    return r;
  }
  async get(userId: string, id: string) {
    return this.view(await this.row(userId, id));
  }

  async retry(userId: string, id: string) {
    const r = await this.row(userId, id);
    if (!r.resumeId) throw new BadRequestException('Download the letter again from its page.');
    if (this.view(r).state === 'failed') await this.db.resumeExports.updateOne({ _id: id, userId }, { $set: { state: 'failed' } });
    return this.start(userId, String(r.resumeId), { page: 1, of: 'all', ...(r.options ?? {}), format: r.format, number: r.number ?? undefined });
  }

  async file(userId: string, id: string, look = false) {
    const r = await this.row(userId, id);
    const buf = r.storageKey && r.state === 'done' ? await this.storage.readNamed('exports', userId, r.storageKey).catch(() => null) : null;
    if (!buf) {
      if (r.state === 'done' && r.storageKey) await this.db.resumeExports.updateOne({ _id: id, userId }, { $set: { state: 'gone' }, $unset: { storageKey: 1 } });
      throw new NotFoundException(r.state === 'waiting' || r.state === 'making' ? 'This file is not ready yet.' : 'This file is no longer kept. Make it again.');
    }
    if (look) return { buf, name: r.fileName as string, mime: MIME[r.format as ExportFormat] };
    await this.db.resumeExports.updateOne({ _id: id, userId }, { $inc: { downloads: 1 }, $set: { downloadedAt: new Date() } });
    await this.audit.log({ userId, action: 'resume.export', entity: 'resume', entityId: String(r.resumeId), meta: { format: r.format, number: r.number ?? null } });
    return { buf, name: r.fileName as string, mime: MIME[r.format as ExportFormat] };
  }

  /** Files that nobody fetched for 30 days and that were never attached to anything go. What was downloaded, and when, stays. */
  async clean(now = new Date()): Promise<number> {
    const before = new Date(+now - EXPORT_DAYS * 86400_000);
    // An email can be planned for 90 days ahead, so a file that waits for one stays longer.
    const waiting = new Date(+now - 120 * 86400_000);
    const rows: any[] = await this.db.resumeExports.find({ storageKey: { $exists: true }, keep: { $ne: true }, $and: [{ $or: [{ usedFor: 'download', at: { $lt: before } }, { at: { $lt: waiting } }] }], $or: [{ downloadedAt: null }, { downloadedAt: { $lt: before } }] }).select('+storageKey userId').limit(2000).lean();
    for (const r of rows) {
      await this.storage.removeNamed('exports', String(r.userId), r.storageKey);
      await this.db.resumeExports.updateOne({ _id: r._id }, { $set: { state: 'gone' }, $unset: { storageKey: 1 } });
    }
    if (rows.length) this.log.log(`old downloads removed: ${rows.length}`);
    return rows.length;
  }
}

const listQuery = z.object({ resumeId: z.string().regex(/^[a-f0-9]{24}$/).optional(), documentId: z.string().regex(/^[a-f0-9]{24}$/).optional() });

@ApiTags('resumes')
@Controller()
export class ResumeExportsController {
  constructor(private readonly svc: ResumeExports) {}

  @Post('resumes/:id/exports')
  @HttpCode(202)
  start(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(exportSchema)) b: ExportRequest) {
    return this.svc.start(u.id, id, b);
  }
  @Get('resume-exports')
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q);
  }
  @Get('resume-exports/:id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Post('resume-exports/:id/retry')
  @HttpCode(202)
  retry(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.retry(u.id, id);
  }
  @Get('resume-exports/:id/file')
  async file(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query('look') look: string | undefined, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.file(u.id, id, look === '1');
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': fileHeader(f.name, look === '1' && f.mime === MIME.pdf ? 'inline' : undefined), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(f.buf);
  }
}
