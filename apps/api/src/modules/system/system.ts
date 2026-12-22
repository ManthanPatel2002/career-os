import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { extractText, sniffDocument } from '@careeros/document-engine';
import { DOCUMENT_CATEGORIES, dayIn, paginationSchema } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, Public, ZodPipe, paged } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { config } from '../../config';
import { StorageService } from '../storage/storage.service';
import { AuthModule } from '../auth/auth';
import { AutomationModule, AutomationScheduler } from '../automation/automation';
import { DataCareModule } from '../backup/data-care';
import { EmailModule } from '../email/email';
import { EvidenceModule } from '../evidence/evidence';
import { KnowledgeModule, KnowledgeService } from '../knowledge/knowledge';
import { McpModule } from '../mcp/mcp';
import { MyDataService } from './my-data';

const TEXT_MIME = /^text\/(plain|markdown)$/;

@Injectable()
export class CareerDocumentsService {
  constructor(
    private readonly db: DbService,
    private readonly storage: StorageService,
    private readonly kb: KnowledgeService,
    private readonly audit: AuditService,
  ) {}

  /** Check, read and store a file. The name is cleaned; the path never comes from the user. */
  private async store(userId: string, file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('No file uploaded (field "file")');
    if (file.size > config().MAX_UPLOAD_MB * 1024 * 1024) throw new BadRequestException(`File exceeds ${config().MAX_UPLOAD_MB} MB`);
    const kind = sniffDocument(file.buffer);
    const isText = !kind && TEXT_MIME.test(file.mimetype) && !file.buffer.subarray(0, 4096).includes(0);
    if (!kind && !isText) throw new BadRequestException('Accepted: PDF, DOCX, TXT, MD');
    const ext = kind ?? (file.mimetype === 'text/markdown' ? 'md' : 'txt');
    let text = '';
    try {
      text = kind ? (await extractText(file.buffer, kind)).text : file.buffer.toString('utf8');
    } catch {
      text = '';
    }
    const { path, sha256 } = await this.storage.save('documents', userId, file.buffer, ext);
    const fileName = file.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const mime = kind === 'pdf' ? 'application/pdf' : kind === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : file.mimetype;
    return { fileName, mime, size: file.size, storagePath: path, sha256, text: text.slice(0, 200_000) };
  }

  async upload(userId: string, file: Express.Multer.File | undefined, meta: z.infer<typeof uploadMeta>) {
    const f = await this.store(userId, file);
    const doc = await this.db.documents.create({ userId, title: meta.title || f.fileName, category: meta.category, ...f, indexInKnowledgeBase: meta.index !== 'false' });
    let chunks = 0;
    if (meta.index !== 'false' && f.text.trim()) chunks = await this.kb.upsert(userId, 'document', String(doc._id), doc.title, f.text, { category: meta.category });
    await this.audit.log({ userId, action: 'document.upload', entity: 'career_document', entityId: String(doc._id), meta: { size: f.size } });
    const { storagePath: _p, text: _t, ...rest } = doc.toObject();
    return { ...rest, textExtracted: f.text.length > 0, chunks };
  }

  /** Replace the file with a newer one. The old file is kept and can still be downloaded. */
  async addVersion(userId: string, id: string, file: Express.Multer.File | undefined) {
    const cur: any = await this.db.documents.findOne({ _id: id, userId, deletedAt: null }).select('+storagePath').lean();
    if (!cur) throw new NotFoundException('Document not found');
    if ((cur.previousVersions?.length ?? 0) >= 50) throw new BadRequestException('This document has 50 earlier versions. Start a new document.');
    const f = await this.store(userId, file);
    if (f.sha256 === cur.sha256) {
      await this.storage.remove(f.storagePath);
      throw new ConflictException('This is the same file as the current version.');
    }
    const version = cur.version ?? 1;
    const previous = { version, fileName: cur.fileName, mime: cur.mime, size: cur.size, sha256: cur.sha256, storagePath: cur.storagePath, at: new Date() };
    const doc: any = await this.db.documents.findOneAndUpdate({ _id: id, userId, sha256: cur.sha256, deletedAt: null }, { $set: { ...f, version: version + 1 }, $push: { previousVersions: previous } }, { new: true }).lean();
    if (!doc) {
      await this.storage.remove(f.storagePath);
      throw new ConflictException('This document was changed at the same time. Reload and try again.');
    }
    if (doc.indexInKnowledgeBase) {
      if (f.text.trim()) await this.kb.upsert(userId, 'document', id, doc.title, f.text, { category: doc.category });
      else await this.kb.remove(userId, 'document', id);
    }
    await this.audit.log({ userId, action: 'document.version', entity: 'career_document', entityId: id, meta: { version: version + 1 } });
    return doc;
  }

  /** Documents with how many achievements rely on each. */
  async list(userId: string) {
    const [docs, uses] = await Promise.all([
      this.db.documents.find({ userId, deletedAt: null }).sort({ createdAt: -1 }).lean(),
      this.db.achievements.find({ userId, deletedAt: null, 'evidenceRefs.kind': 'document' }).select('evidenceRefs').lean(),
    ]);
    const n = new Map<string, number>();
    for (const a of uses as any[]) for (const id of new Set(a.evidenceRefs.filter((r: any) => r.kind === 'document').map((r: any) => r.id as string))) n.set(id as string, (n.get(id as string) ?? 0) + 1);
    return docs.map((d: any) => ({ ...d, usedAsEvidence: n.get(String(d._id)) ?? 0 }));
  }

  async update(userId: string, id: string, b: z.infer<typeof updateMeta>) {
    const d: any = await this.db.documents.findOneAndUpdate({ _id: id, userId, deletedAt: null }, { $set: b }, { new: true }).select('+text').lean();
    if (!d) throw new NotFoundException('Document not found');
    if (b.indexInKnowledgeBase === false) await this.kb.remove(userId, 'document', id);
    if (b.indexInKnowledgeBase === true && d.text) await this.kb.upsert(userId, 'document', id, d.title, d.text, { category: d.category });
    const { text: _t, ...rest } = d;
    return rest;
  }

  async file(userId: string, id: string, version?: number) {
    let d: any = await this.db.documents.findOne({ _id: id, userId, deletedAt: null }).select('+storagePath +previousVersions.storagePath').lean();
    if (d && version && version !== (d.version ?? 1)) d = d.previousVersions?.find((v: any) => v.version === version);
    if (!d) throw new NotFoundException('Document not found');
    return { buf: await this.storage.read(d.storagePath), name: d.fileName, mime: d.mime };
  }

  async remove(userId: string, id: string) {
    const d: any = await this.db.documents.findOne({ _id: id, userId }).select('+storagePath +previousVersions.storagePath').lean();
    if (!d) return { ok: true };
    for (const f of [d, ...(d.previousVersions ?? [])]) await this.storage.remove(f.storagePath);
    await this.db.documents.updateOne({ _id: id }, { deletedAt: new Date(), storagePath: null, text: null, previousVersions: [] });
    await this.kb.remove(userId, 'document', id);
    return { ok: true };
  }
}

const fileQuery = z.object({ version: z.coerce.number().int().min(1).max(1000).optional() });
const uploadMeta = z.object({ title: z.string().trim().max(160).optional(), category: z.enum(DOCUMENT_CATEGORIES).default('other'), index: z.enum(['true', 'false']).optional() });
const updateMeta = z.object({ title: z.string().trim().min(1).max(160).optional(), category: z.enum(DOCUMENT_CATEGORIES).optional(), indexInKnowledgeBase: z.boolean().optional(), tags: z.array(z.string().trim().min(1).max(40)).max(20).optional() });

@ApiTags('career-documents')
@Controller('career-documents')
export class CareerDocumentsController {
  constructor(private readonly svc: CareerDocumentsService) {}
  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1 } }))
  upload(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File, @Query(new ZodPipe(uploadMeta)) q: z.infer<typeof uploadMeta>) {
    return this.svc.upload(u.id, file, q);
  }
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(updateMeta)) b: z.infer<typeof updateMeta>) {
    return this.svc.update(u.id, id, b);
  }
  @Post(':id/versions')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1 } }))
  addVersion(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @UploadedFile() file: Express.Multer.File) {
    return this.svc.addVersion(u.id, id, file);
  }
  @Get(':id/file')
  async file(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(fileQuery)) q: z.infer<typeof fileQuery>, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.file(u.id, id, q.version);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name}"`, 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(f.buf);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

const deleteSchema = z.object({ confirm: z.literal('DELETE'), password: z.string().min(1, 'Type your password').max(200), keepBackups: z.boolean().default(true) });

@ApiTags('system')
@Controller()
export class SystemController {
  constructor(
    @InjectConnection() private readonly conn: Connection,
    private readonly db: DbService,
    private readonly scheduler: AutomationScheduler,
    private readonly data: MyDataService,
  ) {}

  @Public()
  @Get('health')
  async health() {
    const mongo = this.conn.readyState === 1;
    const auto = await this.scheduler.status();
    let ollama: 'up' | 'down' = 'down';
    try {
      const r = await fetch(`${config().OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(1500) });
      ollama = r.ok ? 'up' : 'down';
    } catch {
      ollama = 'down';
    }
    return { status: mongo ? 'ok' : 'degraded', time: new Date().toISOString(), version: '0.1.0', checks: { mongodb: mongo ? 'up' : 'down', redis: !auto.enabled ? 'disabled' : auto.state === 'ready' ? 'up' : auto.state, ollama, gmailOAuthConfigured: !!(config().GOOGLE_CLIENT_ID && config().GOOGLE_CLIENT_SECRET) } };
  }

  @Get('audit-logs')
  async auditLogs(@CurrentUser() u: AuthUser, @Query(new ZodPipe(paginationSchema)) q: z.infer<typeof paginationSchema>) {
    const [items, total] = await Promise.all([this.db.audit.find({ userId: u.id }).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.db.audit.countDocuments({ userId: u.id })]);
    return paged(items, total, q.page, q.limit);
  }

  /** Full JSON export of the user's data (secrets and file paths removed). */
  @Get('data/export')
  async exportData(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    const buf = await this.data.json(u);
    res.set({ 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="careeros-export-${dayIn(await this.db.timeZone(u.id))}.json"` });
    return new StreamableFile(buf);
  }

  /** The records, the uploaded files, a readable profile and tables, in one ZIP file. */
  @Get('data/export.zip')
  async exportZip(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    const parts = await this.data.zip(u);
    res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="careeros-export-${dayIn(await this.db.timeZone(u.id))}.zip"` });
    return new StreamableFile(Readable.from(parts));
  }

  /** Deletes everything and disconnects every account. Keeps the login. Needs the password and the word DELETE. */
  @Post('data/delete')
  deleteData(@CurrentUser() u: AuthUser, @Body(new ZodPipe(deleteSchema)) b: z.infer<typeof deleteSchema>) {
    return this.data.deleteEverything(u, b);
  }
}

@Module({ imports: [AuthModule, AutomationModule, DataCareModule, EmailModule, EvidenceModule, KnowledgeModule, McpModule], providers: [CareerDocumentsService, MyDataService, StorageService], controllers: [CareerDocumentsController, SystemController] })
export class SystemModule {}
