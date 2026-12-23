import { Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { postAddSchema } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AccessTokenService, AuthModule } from '../auth/auth';
import { PostsModule, PostsService } from './posts';

const keySchema = z.object({ name: z.string().trim().min(2).max(60).default('Browser button') });

/** What the browser button may do: hand over the text you selected. Its key opens nothing else, and the answer says nothing about your data. */
@Injectable()
export class CaptureService {
  constructor(
    private readonly db: DbService,
    private readonly tokens: AccessTokenService,
    private readonly posts: PostsService,
  ) {}

  async status(userId: string) {
    const [keys, last, added]: any[] = await Promise.all([
      this.db.apiTokens.find({ userId, scopes: 'capture', revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).select('name prefix createdAt lastUsedAt expiresAt').lean(),
      this.db.records.findOne({ userId, channel: 'button' }).sort({ capturedAt: -1 }).select('capturedAt').lean(),
      this.db.records.countDocuments({ userId, channel: 'button' }),
    ]);
    return { keys, lastAt: last?.capturedAt ?? null, added };
  }

  createKey(userId: string, name: string) {
    return this.tokens.create(userId, { name, scopes: ['capture'], expiresInDays: 365 });
  }

  async removeKey(userId: string, id: string) {
    if (!(await this.db.apiTokens.exists({ _id: id, userId, scopes: 'capture' }))) throw new NotFoundException('Key not found');
    return this.tokens.revoke(userId, id);
  }

  async add(userId: string, b: z.infer<typeof postAddSchema>) {
    const r = await this.posts.addPasted(userId, b, 'button');
    return { ok: true, known: r.duplicate, needsText: !r.hasText };
  }
}

@ApiTags('capture')
@Controller('capture')
export class CaptureController {
  constructor(private readonly svc: CaptureService) {}
  /** For the test in the settings of the button: does this key work? */
  @TokenScope('capture')
  @Get('check')
  check() {
    return { ok: true };
  }
  @TokenScope('capture')
  @AgentTask('hiring_posts', 'Read a post sent with the browser button')
  @Post()
  add(@CurrentUser() u: AuthUser, @Body(new ZodPipe(postAddSchema)) b: z.infer<typeof postAddSchema>) {
    return this.svc.add(u.id, b);
  }
  @Get('keys')
  status(@CurrentUser() u: AuthUser) {
    return this.svc.status(u.id);
  }
  @Post('keys')
  createKey(@CurrentUser() u: AuthUser, @Body(new ZodPipe(keySchema)) b: z.infer<typeof keySchema>) {
    return this.svc.createKey(u.id, b.name);
  }
  @Delete('keys/:id')
  removeKey(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.removeKey(u.id, id);
  }
}

@Module({ imports: [AuthModule, PostsModule], providers: [CaptureService], controllers: [CaptureController], exports: [CaptureService] })
export class CaptureModule {}
