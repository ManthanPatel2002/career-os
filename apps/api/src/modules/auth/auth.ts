import {
  Body,
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiTags } from '@nestjs/swagger';
import * as argon2 from 'argon2';
import type { Request, Response } from 'express';
import { changePasswordSchema, loginSchema, registerSchema, type LoginInput, type RegisterInput } from '@careeros/shared';
import { config } from '../../config';
import { AuthUser, CurrentUser, IS_PUBLIC, ObjectIdPipe, Public, ZodPipe } from '../../common/common';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { BootstrapService } from './bootstrap.service';

export const SESSION_COOKIE = 'cos_session';
export const CSRF_COOKIE = 'cos_csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly bootstrap: BootstrapService,
  ) {}

  async registrationOpen(): Promise<boolean> {
    const count = await this.db.users.countDocuments();
    return count === 0 || config().ALLOW_REGISTRATION;
  }

  async register(input: RegisterInput, meta: { ip?: string; ua?: string }) {
    if (!(await this.registrationOpen())) throw new ForbiddenException('Registration is closed');
    const exists = await this.db.users.exists({ email: input.email });
    if (exists) throw new ForbiddenException('An account with this email already exists');
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const user = await this.db.users.create({ email: input.email, name: input.name, passwordHash });
    await this.bootstrap.initUser(String(user._id), input.name, input.email);
    await this.audit.log({ userId: String(user._id), action: 'auth.register', ip: meta.ip, userAgent: meta.ua });
    return this.createSession(String(user._id), meta);
  }

  async login(input: LoginInput, meta: { ip?: string; ua?: string }) {
    const user = await this.db.users.findOne({ email: input.email, deletedAt: null }).select('+passwordHash');
    const fail = async () => {
      await this.audit.log({ userId: user ? String(user._id) : null, action: 'auth.login_failed', ip: meta.ip, userAgent: meta.ua, meta: { email: input.email } });
      throw new UnauthorizedException('Invalid email or password');
    };
    if (!user) {
      await argon2.hash(input.password).catch(() => null); // equalise timing
      return fail();
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) throw new UnauthorizedException('Account temporarily locked after failed attempts. Try again later.');
    const ok = await argon2.verify(user.passwordHash, input.password);
    if (!ok) {
      const failed = (user.failedLogins ?? 0) + 1;
      await this.db.users.updateOne({ _id: user._id }, { failedLogins: failed, lockedUntil: failed >= 5 ? new Date(Date.now() + 15 * 60_000) : null });
      return fail();
    }
    await this.db.users.updateOne({ _id: user._id }, { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() });
    await this.audit.log({ userId: String(user._id), action: 'auth.login', ip: meta.ip, userAgent: meta.ua });
    return this.createSession(String(user._id), meta);
  }

  async createSession(userId: string, meta: { ip?: string; ua?: string }) {
    const token = this.crypto.token(32);
    const csrfToken = this.crypto.token(24);
    const expiresAt = new Date(Date.now() + config().SESSION_TTL_DAYS * 86400_000);
    const s = await this.db.sessions.create({ userId, tokenHash: this.crypto.hash(token), csrfToken, expiresAt, ip: meta.ip, userAgent: meta.ua?.slice(0, 300), lastSeenAt: new Date() });
    return { token, csrfToken, expiresAt, sessionId: String(s._id) };
  }

  async resolve(token: string | undefined): Promise<{ user: AuthUser; csrfToken: string } | null> {
    if (!token || token.length > 200) return null;
    const s = await this.db.sessions.findOne({ tokenHash: this.crypto.hash(token), expiresAt: { $gt: new Date() } });
    if (!s) return null;
    const u = await this.db.users.findOne({ _id: s.userId, deletedAt: null });
    if (!u) return null;
    if (!s.lastSeenAt || Date.now() - s.lastSeenAt.getTime() > 5 * 60_000) {
      await this.db.sessions.updateOne({ _id: s._id }, { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + config().SESSION_TTL_DAYS * 86400_000) });
    }
    return { user: { id: String(u._id), email: u.email, name: u.name, sessionId: String(s._id) }, csrfToken: s.csrfToken };
  }

  async logout(sessionId: string) {
    await this.db.sessions.deleteOne({ _id: sessionId });
  }

  async changePassword(user: AuthUser, current: string, next: string) {
    const u = await this.db.users.findById(user.id).select('+passwordHash');
    if (!u || !(await argon2.verify(u.passwordHash, current))) throw new UnauthorizedException('Current password is incorrect');
    await this.db.users.updateOne({ _id: u._id }, { passwordHash: await argon2.hash(next, { type: argon2.argon2id }) });
    await this.db.sessions.deleteMany({ userId: u._id, _id: { $ne: user.sessionId } });
    await this.audit.log({ userId: user.id, action: 'auth.password_changed' });
  }
}

export function setAuthCookies(res: Response, s: { token: string; csrfToken: string; expiresAt: Date }) {
  const c = config();
  const secure = c.COOKIE_SECURE === 'auto' ? c.NODE_ENV === 'production' : c.COOKIE_SECURE === 'true';
  res.cookie(SESSION_COOKIE, s.token, { httpOnly: true, sameSite: 'lax', secure, expires: s.expiresAt, path: '/' });
  res.cookie(CSRF_COOKIE, s.csrfToken, { httpOnly: false, sameSite: 'strict', secure, expires: s.expiresAt, path: '/' });
}

/** Global guard: session auth + CSRF double-submit check on state-changing requests. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const resolved = await this.auth.resolve(token);
    if (resolved) req.user = resolved.user;
    if (isPublic) return true;
    if (!resolved) throw new UnauthorizedException('Not signed in');
    if (!SAFE_METHODS.has(req.method)) {
      const header = req.headers['x-csrf-token'];
      if (typeof header !== 'string' || header !== resolved.csrfToken) throw new ForbiddenException('Missing or invalid CSRF token');
    }
    return true;
  }
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly db: DbService,
  ) {}

  @Public()
  @Get('status')
  async status(@Req() req: Request & { user?: AuthUser }) {
    return { registrationOpen: await this.auth.registrationOpen(), authenticated: !!req.user, hasUsers: (await this.db.users.estimatedDocumentCount()) > 0 };
  }

  @Public()
  @Post('register')
  async register(@Body(new ZodPipe(registerSchema)) body: RegisterInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const s = await this.auth.register(body, { ip: req.ip, ua: req.headers['user-agent'] });
    setAuthCookies(res, s);
    return { ok: true, csrfToken: s.csrfToken };
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body(new ZodPipe(loginSchema)) body: LoginInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const s = await this.auth.login(body, { ip: req.ip, ua: req.headers['user-agent'] });
    setAuthCookies(res, s);
    return { ok: true, csrfToken: s.csrfToken };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(user.sessionId);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.clearCookie(CSRF_COOKIE, { path: '/' });
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return { id: user.id, email: user.email, name: user.name };
  }

  @Post('change-password')
  @HttpCode(200)
  async changePassword(@CurrentUser() user: AuthUser, @Body(new ZodPipe(changePasswordSchema)) body: { currentPassword: string; newPassword: string }) {
    await this.auth.changePassword(user, body.currentPassword, body.newPassword);
    return { ok: true };
  }

  @Get('sessions')
  async sessions(@CurrentUser() user: AuthUser) {
    const list = await this.db.sessions.find({ userId: user.id }).sort({ lastSeenAt: -1 }).limit(50).lean();
    return list.map((s: any) => ({ id: String(s._id), current: String(s._id) === user.sessionId, ip: s.ip, userAgent: s.userAgent, lastSeenAt: s.lastSeenAt, expiresAt: s.expiresAt }));
  }

  @Delete('sessions/:id')
  async revoke(@CurrentUser() user: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    await this.db.sessions.deleteOne({ _id: id, userId: user.id });
    return { ok: true };
  }
}

@Module({
  providers: [AuthService, BootstrapService, AuthGuard],
  controllers: [AuthController],
  exports: [AuthService, AuthGuard, BootstrapService],
})
export class AuthModule {}
