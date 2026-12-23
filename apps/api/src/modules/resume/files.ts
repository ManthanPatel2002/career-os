/** Makes the files of a resume: for the preview, the template gallery, downloads and attachments. Keeps photos and project pictures. */
import { BadRequestException, Controller, Delete, Get, Injectable, NotFoundException, Param, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { ATS_TEST, FONTS, TEMPLATES, cleanPicture, pageImage, renderResume, renderResumeDocx, renderResumeText, resolveLook, type Look, type RenderImages } from '@careeros/document-engine';
import { RESUME_SECTIONS, type ResumeDocument } from '@careeros/shared';
import type { Response } from 'express';
import { basename } from 'node:path';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, fileHeader } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { pictureSize, sniffPicture } from '../../common/picture';
import { DbService } from '../../database/database.module';
import { ProfileService } from '../profile/profile';
import { StorageService } from '../storage/storage.service';
import { ResumeDrafts, contentHash } from './drafts';

export type FileFormat = 'pdf' | 'docx' | 'txt';
export interface MadeFile { buf: Buffer; pages: number | null; /** Signs no font could write. */ missing: string[]; hash: string }
const KEEP_BYTES = 40 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;

@Injectable()
export class ResumeFiles {
  /** Finished files by what they were made from. The same page is not drawn twice. */
  private readonly done = new Map<string, MadeFile>();
  private bytes = 0;
  constructor(
    private readonly db: DbService,
    private readonly drafts: ResumeDrafts,
    private readonly profile: ProfileService,
    private readonly storage: StorageService,
  ) {}

  private keep(key: string, f: MadeFile) {
    this.done.set(key, f);
    this.bytes += f.buf.length;
    for (const [k, old] of this.done) {
      if (this.bytes <= KEEP_BYTES || k === key) break;
      this.done.delete(k);
      this.bytes -= old.buf.length;
    }
    return f;
  }
  private async remembered(key: string, make: () => Promise<MadeFile>): Promise<MadeFile> {
    return oneAtATime(`resume-file:${key}`, async () => {
      const had = this.done.get(key);
      if (!had) return this.keep(key, await make());
      this.done.delete(key);
      this.done.set(key, had);
      return had;
    });
  }

  private async images(userId: string, doc: ResumeDocument, look: Look, photo?: string | null): Promise<RenderImages> {
    const read = (key: string) => this.storage.readNamed('photos', userId, key).catch(() => null);
    const pictures: Record<string, Buffer> = {};
    if (look.pictures)
      for (const { picture } of doc.projects) {
        const buf = picture && (await read(picture));
        if (picture && buf) pictures[picture] = buf;
      }
    return { photo: look.photo && photo ? await read(photo) : null, pictures };
  }

  /** The file for exactly this text and look. The key holds the user, so nobody gets the file of somebody else. */
  async make(userId: string, doc: ResumeDocument, look: Look, format: FileFormat, photo?: string | null): Promise<MadeFile> {
    const key = contentHash([userId, format, doc, look, look.photo ? (photo ?? null) : null]);
    return this.remembered(key, async () => {
      if (format === 'txt') return { buf: Buffer.from(renderResumeText(doc, look.order), 'utf8'), pages: null, missing: [], hash: key };
      const images = await this.images(userId, doc, look, photo);
      if (format === 'docx') return { buf: await renderResumeDocx(doc, look, images), pages: null, missing: [], hash: key };
      return { ...(await renderResume(doc, look, images)), hash: key };
    });
  }

  /** The draft as it is now, an earlier state, or a fixed version. `template` tries another template without saving it. */
  async page(userId: string, id: string, q: { number?: number; state?: string; template?: string }): Promise<MadeFile> {
    const r = await this.drafts.find(userId, id);
    if (q.number) {
      const v = await this.drafts.byNumber(userId, id, q.number);
      return this.make(userId, v.document, this.drafts.look(v), 'pdf', v.facts?.person?.photo);
    }
    const parts = q.state ? (r.history ?? []).find((h: any) => String(h._id) === q.state) : r;
    if (!parts) throw new NotFoundException('This state is no longer kept.');
    const { document } = await this.drafts.build(userId, parts);
    const look = q.template ? resolveLook(q.template, null, parts.content?.country ?? parts.facts?.person?.country, parts.content?.language) : this.drafts.look(parts);
    return this.make(userId, document, look, 'pdf', parts.facts?.person?.photo);
  }
  async image(userId: string, id: string, q: { number?: number; state?: string; template?: string; page: number; width: number }) {
    const pdf = await this.page(userId, id, q);
    return this.remembered(`${pdf.hash}:${q.page}:${q.width}`, async () => ({ ...(await pageImage(pdf.buf, q.page, { width: q.width })), missing: pdf.missing, hash: pdf.hash }));
  }

  templates() {
    return TEMPLATES.map((t) => ({
      key: t.key, name: t.name, about: t.about, for: t.for, ats: t.ats, tested: t.ats === 'first' ? ATS_TEST : null, columns: t.side.length ? 2 : 1, photo: t.photo, pictures: t.pictures,
      font: t.font, size: t.size, spacing: t.spacing, margin: t.margin, accent: t.accent, order: t.order, side: t.side, sections: RESUME_SECTIONS, headings: ['Name', 'Section', 'Entry'], formats: ['pdf', 'docx', 'txt'],
    }));
  }
  fonts() {
    return Object.entries(FONTS).map(([key, f]) => ({ key, label: f.label, word: f.word }));
  }

  // ---------- photos and pictures ----------

  private async store(userId: string, file: Express.Multer.File | undefined, max: number, square: boolean) {
    if (!file?.buffer?.length) throw new BadRequestException('Choose a picture first.');
    if (!sniffPicture(file.buffer)) throw new BadRequestException('Only PNG, JPEG and WebP pictures can be used.');
    const size = pictureSize(file.buffer);
    if (!size?.w || !size.h || size.w * size.h > MAX_PIXELS) throw new BadRequestException('This picture could not be opened or is too large. Save it smaller as JPEG and try again.');
    const buf = await cleanPicture(file.buffer, max, square).catch(() => { throw new BadRequestException('This picture could not be opened. Save it as JPEG and try again.'); });
    const { path } = await this.storage.save('photos', userId, buf, 'jpg');
    return { key: basename(path), size: buf.length };
  }
  /** Deletes a picture that no resume, earlier state or fixed version shows. */
  private async forget(userId: string, key?: string | null) {
    if (!key) return;
    const holds = (v: unknown) => JSON.stringify(v ?? null).includes(key);
    for (const c of [this.db.resumeVersions, this.db.resumes] as any[]) for await (const r of c.find({ userId }).select('facts history.facts').lean().cursor()) if (holds(r)) return;
    await this.storage.removeNamed('photos', userId, key);
  }

  async setPhoto(userId: string, file?: Express.Multer.File) {
    const old = ((await this.profile.get(userId)) as any).photo?.key;
    const photo = file ? { ...(await this.store(userId, file, 700, true)), at: new Date() } : null;
    await this.db.profiles.updateOne({ userId }, photo ? { $set: { photo } } : { $unset: { photo: 1 } });
    await this.forget(userId, old);
    return { photo };
  }
  async picture(userId: string, key: string) {
    return this.storage.readNamed('photos', userId, key).catch(() => { throw new NotFoundException('This picture is no longer there.'); });
  }
  async setPicture(userId: string, itemId: string, file?: Express.Multer.File) {
    const item: any = await this.db.items.findOne({ _id: itemId, userId, type: 'project', deletedAt: null }).lean();
    if (!item) throw new NotFoundException('Project not found');
    const old = item.details?.picture;
    const key = file ? (await this.store(userId, file, 1400, false)).key : null;
    const next = await this.profile.updateItem(userId, itemId, { details: { ...(item.details ?? {}), picture: key } } as any);
    await this.forget(userId, old);
    return next;
  }
}

const version = { number: z.coerce.number().int().min(1).optional(), state: z.string().regex(/^[a-f0-9]{24}$/).optional(), template: z.string().max(40).regex(/^[a-z-]+$/).optional() };
const previewQuery = z.object(version);
const imageQuery = z.object({ ...version, page: z.coerce.number().int().min(1).max(30).default(1), width: z.coerce.number().int().min(120).max(1600).default(420) });
const upload = () => FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

@ApiTags('resumes')
@Controller()
export class ResumeFilesController {
  constructor(private readonly files: ResumeFiles) {}

  @Get('resume-templates')
  templates() {
    return { templates: this.files.templates(), fonts: this.files.fonts() };
  }
  /** The real file, shown in the editor. Not a download, so it is not written into the history. */
  @Get('resumes/:id/preview.pdf')
  async preview(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(previewQuery)) q: z.infer<typeof previewQuery>, @Res({ passthrough: true }) res: Response) {
    const f = await this.files.page(u.id, id, q);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': fileHeader('preview.pdf', 'inline'), 'Cache-Control': 'private, no-store', 'X-Missing-Signs': encodeURIComponent(f.missing.slice(0, 20).join('')) });
    return new StreamableFile(f.buf);
  }
  @Get('resumes/:id/page.png')
  async image(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(imageQuery)) q: z.infer<typeof imageQuery>, @Res({ passthrough: true }) res: Response) {
    const f = await this.files.image(u.id, id, q);
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=60', 'X-Pages': String(f.pages), 'X-Missing-Signs': encodeURIComponent(f.missing.slice(0, 20).join('')) });
    return new StreamableFile(f.buf);
  }

  @Post('profile/photo')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(upload())
  setPhoto(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a picture first.');
    return this.files.setPhoto(u.id, file);
  }
  @Delete('profile/photo')
  dropPhoto(@CurrentUser() u: AuthUser) {
    return this.files.setPhoto(u.id);
  }
  @Get('profile/pictures/:key')
  async picture(@CurrentUser() u: AuthUser, @Param('key') key: string, @Res({ passthrough: true }) res: Response) {
    const buf = await this.files.picture(u.id, key);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(buf);
  }
  @Post('profile/items/:id/picture')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(upload())
  setPicture(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a picture first.');
    return this.files.setPicture(u.id, id, file);
  }
  @Delete('profile/items/:id/picture')
  dropPicture(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.files.setPicture(u.id, id);
  }
}
