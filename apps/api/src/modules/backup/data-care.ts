import { Body, Controller, Delete, Get, HttpCode, Injectable, Logger, Module, Param, Post, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CLOSED_JOB_DAYS, LOG_DAYS, backupSettingsSchema, retentionSchema } from '@careeros/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe } from '../../common/common';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { DataUpgrades } from '../../database/upgrades';
import { AuthModule, AuthService } from '../auth/auth';
import { NotificationsModule } from '../notifications/notifications';
import { ResumeExports } from '../resume/exports';
import { ResumeModule } from '../resume/resume.module';
import { BackupService } from './backup';
import { RetentionService } from './retention';

/** What happens on its own: the nightly backup, then the clean-up, and putting right a restore that was cut off. */
@Injectable()
export class DataCareService {
  private readonly log = new Logger('DataCare');
  constructor(
    private readonly db: DbService,
    private readonly backup: BackupService,
    private readonly retention: RetentionService,
    private readonly exports: ResumeExports,
  ) {}

  async tick(now = new Date()) {
    await this.backup.recover();
    await this.exports.clean(now).catch((e: Error) => this.log.warn(`old downloads: ${e.name}`));
    await this.retention.shortLived(now).catch((e: Error) => this.log.warn(`short copies: ${e.message}`));
    const due: any[] = await this.db.settings.find({ $or: [{ 'backup.enabled': true }, { 'retention.closedJobDays': { $gt: 0 } }, { 'retention.logDays': { $gt: 0 } }] }).select('userId').lean();
    for (const s of due) {
      const userId = String(s.userId);
      const b = await this.backup.daily(userId, now);
      // Nothing is deleted on a day the backup did not work.
      if (b !== 'failed' && !(await this.backup.behind(userId, now))) await this.retention.run(userId, now).catch((e: Error) => this.log.warn(`clean-up: ${e.message}`));
    }
  }
}

const passwordSchema = z.object({ password: z.string().min(10, 'Use at least 10 characters').max(200).nullable() });
const openSchema = z.object({ backupPassword: z.string().max(200).optional() });
const restoreSchema = openSchema.extend({ password: z.string().min(1).max(200), confirm: z.literal('RESTORE') });
const days = <T extends number>(xs: readonly T[]) => z.coerce.number().refine((n) => (xs as readonly number[]).includes(n), 'Choose one of the listed values').optional();
const previewQuery = z.object({ closedJobDays: days(CLOSED_JOB_DAYS), logDays: days(LOG_DAYS) });

@ApiTags('backup')
@Controller()
export class DataCareController {
  constructor(
    private readonly svc: BackupService,
    private readonly keep: RetentionService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  @Get('backup')
  overview(@CurrentUser() u: AuthUser) {
    return this.svc.overview(u.id);
  }
  @Put('backup')
  update(@CurrentUser() u: AuthUser, @Body(new ZodPipe(backupSettingsSchema)) b: z.infer<typeof backupSettingsSchema>) {
    return this.svc.update(u.id, b);
  }
  @Put('backup/password')
  password(@CurrentUser() u: AuthUser, @Body(new ZodPipe(passwordSchema)) b: z.infer<typeof passwordSchema>) {
    return this.svc.setPassword(u.id, b.password);
  }
  /** Answers at once; the work goes on. */
  @Post('backup/run')
  @HttpCode(202)
  async run(@CurrentUser() u: AuthUser) {
    return { started: (await this.svc.start(u.id)).started };
  }
  @Post('backup/upload')
  upload(@CurrentUser() u: AuthUser, @Req() req: Request) {
    return this.svc.receive(u.id, req);
  }
  @Get('backup/:name/file')
  async file(@CurrentUser() u: AuthUser, @Param('name') name: string, @Res({ passthrough: true }) res: Response) {
    const size = await this.svc.sizeOf(u.id, name);
    await this.audit.log({ userId: u.id, action: 'backup.downloaded', entity: 'backup', entityId: name });
    res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"`, 'Content-Length': String(size), 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(this.svc.download(u.id, name));
  }
  @Post('backup/:name/check')
  @HttpCode(200)
  check(@CurrentUser() u: AuthUser, @Param('name') name: string, @Body(new ZodPipe(openSchema)) b: z.infer<typeof openSchema>) {
    return this.svc.inspect(u.id, name, b.backupPassword);
  }
  /** Replaces everything in this account. Needs the password of the account and the typed word. */
  @Post('backup/:name/restore')
  @HttpCode(202)
  async restore(@CurrentUser() u: AuthUser, @Param('name') name: string, @Body(new ZodPipe(restoreSchema)) b: z.infer<typeof restoreSchema>) {
    await this.auth.confirmPassword(u.id, b.password, 'restore');
    return { started: (await this.svc.restore(u.id, name, b.backupPassword)).started };
  }
  @Delete('backup/:name')
  remove(@CurrentUser() u: AuthUser, @Param('name') name: string) {
    return this.svc.remove(u.id, name);
  }

  @Get('retention')
  retention(@CurrentUser() u: AuthUser) {
    return this.keep.overview(u.id);
  }
  @Get('retention/preview')
  preview(@CurrentUser() u: AuthUser, @Query(new ZodPipe(previewQuery)) q: z.infer<typeof previewQuery>) {
    return this.keep.preview(u.id, q);
  }
  @Put('retention')
  setRetention(@CurrentUser() u: AuthUser, @Body(new ZodPipe(retentionSchema)) b: z.infer<typeof retentionSchema>) {
    return this.keep.update(u.id, b);
  }
}

@Module({
  imports: [AuthModule, NotificationsModule, ResumeModule],
  providers: [BackupService, RetentionService, DataCareService, DataUpgrades],
  controllers: [DataCareController],
  exports: [BackupService, RetentionService, DataCareService],
})
export class DataCareModule {}
