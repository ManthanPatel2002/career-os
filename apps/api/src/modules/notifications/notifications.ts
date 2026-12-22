import { Body, Controller, Get, Injectable, Module, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { alertChannel, alertOn, type NotificationType } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, paged, TokenScope } from '../../common/common';
import { DbService } from '../../database/database.module';

@Injectable()
export class NotificationsService {
  constructor(private readonly db: DbService) {}

  /**
   * Create a notification once per dedupeKey (unique index), and respect what the user chose for
   * this kind of alert. Returns null when suppressed or already sent. An alert that is only wanted in
   * the daily email is kept as read, so it adds nothing to the number in the menu.
   */
  async notify(userId: string, n: { type: NotificationType; title: string; body?: string; link?: string; dedupeKey?: string; data?: Record<string, unknown> }) {
    const s: any = await this.db.settings.findOne({ userId }).select('notifications').lean();
    if (!alertOn(s?.notifications, n.type)) return null;
    const channel = alertChannel(s?.notifications, n.type);
    try {
      return (await this.db.notifications.create({ userId, ...n, channel, readAt: channel === 'digest' ? new Date() : undefined })).toObject();
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return null;
      throw e;
    }
  }

  async list(userId: string, page: number, limit: number, unreadOnly: boolean) {
    const q: Record<string, unknown> = { userId, ...(unreadOnly ? { readAt: null } : {}) };
    const [items, total, unread] = await Promise.all([
      this.db.notifications.find(q).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      this.db.notifications.countDocuments(q),
      this.db.notifications.countDocuments({ userId, readAt: null }),
    ]);
    return { ...paged(items, total, page, limit), unread };
  }
}

const listQuery = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), unread: z.enum(['true', 'false']).optional(), since: z.string().datetime().optional() });

const createSchema = z.object({
  type: z.enum(['follow_up', 'system']).default('system'),
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().max(1000).nullable().optional(),
  link: z.string().regex(/^\/[a-z0-9][a-z0-9/_?=&.-]*$/i, 'Links must be a CareerOS path such as /applications').max(200).nullable().optional(),
});

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly svc: NotificationsService,
    private readonly db: DbService,
  ) {}
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.svc.list(u.id, q.page, q.limit, q.unread === 'true');
  }
  /** v2 M10: a reminder created by you or an MCP client. Links stay inside CareerOS. */
  @TokenScope('prepare')
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(createSchema)) b: z.infer<typeof createSchema>) {
    return this.svc.notify(u.id, { type: b.type, title: b.title, body: b.body ?? undefined, link: b.link ?? undefined, data: { createdVia: u.via === 'token' ? 'mcp' : 'user' } });
  }
  /** Lightweight poll used by the web app for browser notifications. */
  @Get('poll')
  async poll(@CurrentUser() u: AuthUser, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    const since = q.since ? new Date(q.since) : new Date(Date.now() - 60_000);
    const [fresh, unread] = await Promise.all([
      this.db.notifications.find({ userId: u.id, createdAt: { $gt: since } }).sort({ createdAt: -1 }).limit(10).lean(),
      this.db.notifications.countDocuments({ userId: u.id, readAt: null }),
    ]);
    return { fresh: fresh.map((n: any) => ({ ...n, desktop: n.channel === 'app_desktop' })), unread, now: new Date().toISOString() };
  }
  @Post(':id/read')
  async read(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    await this.db.notifications.updateOne({ _id: id, userId: u.id }, { readAt: new Date() });
    return { ok: true };
  }
  @Post('read-all')
  async readAll(@CurrentUser() u: AuthUser) {
    const r = await this.db.notifications.updateMany({ userId: u.id, readAt: null }, { readAt: new Date() });
    return { updated: r.modifiedCount };
  }
}

@Module({ providers: [NotificationsService], controllers: [NotificationsController], exports: [NotificationsService] })
export class NotificationsModule {}
