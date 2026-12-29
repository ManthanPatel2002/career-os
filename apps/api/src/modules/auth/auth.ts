import {
  Body,
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiTags } from '@nestjs/swagger';
import * as argon2 from 'argon2';
import type { Request, Response } from 'express';
import { changePasswordSchema, lockSchema, loginSchema, registerSchema, type LoginInput, type RegisterInput } from '@careeros/shared';
import { config } from '../../config';
import { AllowLocked, AuthUser, CurrentUser, IS_PUBLIC, WHEN_LOCKED, ObjectIdPipe, Public, TOKEN_SCOPE, ZodPipe, type TokenScopeName } from '../../common/common';
import { z } from 'zod';
import { oneAtATime } from '../../common/one-at-a-time';
import { CryptoService } from '../../common/crypto.service';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { BootstrapService } from './bootstrap.service';

export const SESSION_COOKIE = 'cos_session';
export const CSRF_COOKIE = 'cos_csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** The page reports activity once a minute; the server waits this much longer before it locks on its own. */
const LOCK_GRACE_MS = 90_000;
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;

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
    await this.bootstrap.initUser(String(user._id), input.name, input.email, input.timeZone);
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
    const answer = await this.tryPassword(String(user._id), input.password);
    if (answer === 'locked') throw new UnauthorizedException('Account temporarily locked after failed attempts. Try again later.');
    if (answer === 'wrong') return fail();
    await this.db.users.updateOne({ _id: user._id }, { lastLoginAt: new Date() });
    await this.audit.log({ userId: String(user._id), action: 'auth.login', ip: meta.ip, userAgent: meta.ua });
    return this.createSession(String(user._id), meta);
  }

  /**
   * The only place that compares a password. One guess after the other for each account, so that guesses that arrive at the same
   * moment cannot pass the limit together. The count is raised in one step in the database.
   */
  private tryPassword(userId: string, password: string): Promise<'right' | 'wrong' | 'locked'> {
    return oneAtATime(`password:${userId}`, async () => {
      const u = await this.db.users.findOne({ _id: userId, deletedAt: null }).select('+passwordHash');
      if (!u) return 'wrong';
      if (u.lockedUntil && u.lockedUntil > new Date()) return 'locked';
      if (await argon2.verify(u.passwordHash, password)) {
        if (u.failedLogins || u.lockedUntil) await this.db.users.updateOne({ _id: u._id }, { failedLogins: 0, lockedUntil: null });
        return 'right';
      }
      const until = new Date(Date.now() + LOCK_MS);
      await this.db.users.updateOne({ _id: u._id }, [
        { $set: { failedLogins: { $add: [{ $ifNull: ['$failedLogins', 0] }, 1] } } },
        { $set: { lockedUntil: { $cond: [{ $gte: ['$failedLogins', MAX_FAILED] }, until, null] } } },
      ]);
      return 'wrong';
    });
  }

  /** The password again, for a step that must not happen by itself. Wrong attempts count like those at the login. */
  async confirmPassword(userId: string, password: string, what: string, wrong = 'The password is not right.') {
    const answer = await this.tryPassword(userId, password);
    if (answer === 'locked') throw new ForbiddenException({ message: 'Too many wrong passwords. Try again in 15 minutes.', code: 'WRONG_PASSWORD' });
    if (answer === 'wrong') {
      await this.audit.log({ userId, action: 'auth.password_wrong', meta: { for: what } });
      throw new ForbiddenException({ message: wrong, code: 'WRONG_PASSWORD' });
    }
  }

  // ---------- lock after idle time ----------

  /** Null switches it off. Every open session starts counting now. */
  async setLock(user: AuthUser, minutes: number | null) {
    await this.db.users.updateOne({ _id: user.id }, minutes ? { $set: { lockAfterMinutes: minutes } } : { $unset: { lockAfterMinutes: 1 } });
    await this.db.sessions.updateMany({ userId: user.id, lockedAt: null }, { $set: { activeAt: new Date() } });
    await this.audit.log({ userId: user.id, action: 'auth.lock_setting', meta: { minutes } });
    return { lockAfterMinutes: minutes };
  }

  async active(sessionId: string) {
    await this.db.sessions.updateOne({ _id: sessionId, lockedAt: null }, { $set: { activeAt: new Date() } });
    return { ok: true };
  }

  /** A page thinks nobody is there. Another tab of the same browser may know better, so the server decides. */
  async idle(user: AuthUser) {
    const [u, s]: any[] = await Promise.all([this.db.users.findById(user.id).select('lockAfterMinutes').lean(), this.db.sessions.findById(user.sessionId).lean()]);
    if (!s || s.lockedAt) return { locked: !!s?.lockedAt };
    if (!u?.lockAfterMinutes || Date.now() - +new Date(s.activeAt ?? s.createdAt) < u.lockAfterMinutes * 60_000 - 5000) return { locked: false };
    return this.lock(user, 'idle');
  }

  async lock(user: AuthUser, why: 'idle' | 'user' = 'user') {
    const r = await this.db.sessions.updateOne({ _id: user.sessionId, lockedAt: null }, { $set: { lockedAt: new Date() } });
    if (r.modifiedCount) await this.audit.log({ userId: user.id, action: 'auth.locked', meta: { why } });
    return { locked: true };
  }

  async unlock(user: AuthUser, password: string) {
    await this.confirmPassword(user.id, password, 'unlock');
    await this.db.sessions.updateOne({ _id: user.sessionId }, { $set: { activeAt: new Date() }, $unset: { lockedAt: 1 } });
    await this.audit.log({ userId: user.id, action: 'auth.unlocked' });
    return { locked: false };
  }

  async createSession(userId: string, meta: { ip?: string; ua?: string }) {
    const token = this.crypto.token(32);
    const csrfToken = this.crypto.token(24);
    const expiresAt = new Date(Date.now() + config().SESSION_TTL_DAYS * 86400_000);
    const s = await this.db.sessions.create({ userId, tokenHash: this.crypto.hash(token), csrfToken, expiresAt, ip: meta.ip, userAgent: meta.ua?.slice(0, 300), lastSeenAt: new Date(), activeAt: new Date() });
    return { token, csrfToken, expiresAt, sessionId: String(s._id) };
  }

  async resolve(token: string | undefined): Promise<{ user: AuthUser; csrfToken: string; locked: boolean; restoring: boolean } | null> {
    if (!token || token.length > 200) return null;
    const s = await this.db.sessions.findOne({ tokenHash: this.crypto.hash(token), expiresAt: { $gt: new Date() } });
    if (!s) return null;
    const u = await this.db.users.findOne({ _id: s.userId, deletedAt: null });
    if (!u) return null;
    if (!s.lastSeenAt || Date.now() - s.lastSeenAt.getTime() > 5 * 60_000) {
      await this.db.sessions.updateOne({ _id: s._id }, { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + config().SESSION_TTL_DAYS * 86400_000) });
    }
    const user = { id: String(u._id), email: u.email, name: u.name, sessionId: String(s._id) };
    // A browser that was closed, or a computer that slept, never said that nobody was there.
    const quiet = !s.lockedAt && !!u.lockAfterMinutes && Date.now() - +(s.activeAt ?? s.createdAt) > u.lockAfterMinutes * 60_000 + LOCK_GRACE_MS;
    if (quiet) await this.lock(user, 'idle');
    return { user, csrfToken: s.csrfToken, locked: quiet || !!s.lockedAt, restoring: u.dataTask?.what === 'restore' };
  }

  async logout(sessionId: string) {
    await this.db.sessions.deleteOne({ _id: sessionId });
  }

  async changePassword(user: AuthUser, current: string, next: string) {
    // Not 401: that would mean "not signed in", and the page would leave for the login.
    await this.confirmPassword(user.id, current, 'change password', 'Current password is incorrect');
    await this.db.users.updateOne({ _id: user.id }, { passwordHash: await argon2.hash(next, { type: argon2.argon2id }) });
    await this.db.sessions.deleteMany({ userId: user.id, _id: { $ne: user.sessionId } });
    await this.audit.log({ userId: user.id, action: 'auth.password_changed' });
  }
}

export function setAuthCookies(res: Response, s: { token: string; csrfToken: string; expiresAt: Date }) {
  const c = config();
  const secure = c.COOKIE_SECURE === 'auto' ? c.NODE_ENV === 'production' : c.COOKIE_SECURE === 'true';
  res.cookie(SESSION_COOKIE, s.token, { httpOnly: true, sameSite: 'lax', secure, expires: s.expiresAt, path: '/' });
  res.cookie(CSRF_COOKIE, s.csrfToken, { httpOnly: false, sameSite: 'strict', secure, expires: s.expiresAt, path: '/' });
}

export const TOKEN_PREFIX = 'cos_pat_';
const tokenCreateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  scopes: z.array(z.enum(['read', 'prepare', 'send_approved'])).min(1).max(3).default(['read']),
  expiresInDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)]).default(90),
});

/**
 * v2 M10: MCP access tokens. A token reaches only endpoints marked with @TokenScope, and only with the
 * scope it was given. Approving an action, confirming a submission, marking a message sent, settings,
 * accounts and token management stay session-only, so an MCP client can never approve its own actions.
 */
@Injectable()
export class AccessTokenService {
  constructor(
    private readonly db: DbService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  list(userId: string) {
    return this.db.apiTokens.find({ userId }).sort({ createdAt: -1 }).limit(50).lean();
  }

  async create(userId: string, input: { name: string; scopes: TokenScopeName[]; expiresInDays: number }) {
    const active = await this.db.apiTokens.countDocuments({ userId, revokedAt: null, expiresAt: { $gt: new Date() } });
    if (active >= 10) throw new ForbiddenException('You already have 10 active tokens. Revoke one first.');
    const token = TOKEN_PREFIX + this.crypto.token(32);
    const scopes = [...new Set(input.scopes)];
    const doc = await this.db.apiTokens.create({ userId, name: input.name, prefix: token.slice(0, 14), tokenHash: this.crypto.hash(token), scopes, expiresAt: new Date(Date.now() + input.expiresInDays * 86400_000) });
    await this.audit.log({ userId, action: 'api_token.created', entity: 'api_token', entityId: String(doc._id), meta: { scopes, expiresInDays: input.expiresInDays } });
    const { tokenHash: _h, ...rest } = doc.toObject();
    return { ...rest, token, note: 'Copy this token now. CareerOS stores only a hash and cannot show it again.' };
  }

  async revoke(userId: string, id: string) {
    const r = await this.db.apiTokens.updateOne({ _id: id, userId, revokedAt: null }, { revokedAt: new Date() });
    if (!r.matchedCount) throw new NotFoundException('Token not found or already revoked');
    await this.audit.log({ userId, action: 'api_token.revoked', entity: 'api_token', entityId: id });
    return { ok: true };
  }

  async resolve(raw: string): Promise<{ user: AuthUser; scopes: TokenScopeName[]; restoring: boolean } | null> {
    if (!raw.startsWith(TOKEN_PREFIX) || raw.length > 200) return null;
    const t: any = await this.db.apiTokens.findOne({ tokenHash: this.crypto.hash(raw), revokedAt: null, expiresAt: { $gt: new Date() } }).lean();
    if (!t) return null;
    const u = await this.db.users.findOne({ _id: t.userId, deletedAt: null });
    if (!u) return null;
    if (!t.lastUsedAt || Date.now() - new Date(t.lastUsedAt).getTime() > 60_000) await this.db.apiTokens.updateOne({ _id: t._id }, { lastUsedAt: new Date() });
    return { user: { id: String(u._id), email: u.email, name: u.name, sessionId: `token:${t._id}`, via: 'token', tokenId: String(t._id) }, scopes: t.scopes, restoring: u.dataTask?.what === 'restore' };
  }
}

const RESTORING = () => new HttpException({ message: 'Your data is being restored. Wait until it has finished.', code: 'RESTORING' }, 409);

/**
 * Global guard: session auth + CSRF double-submit check on state-changing requests, or an MCP access
 * token (Authorization: Bearer cos_pat_…) on endpoints that allow it. Browsers never attach that header
 * on their own, so token requests need no CSRF token.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly tokens: AccessTokenService,
  ) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const authz = req.headers.authorization;
    if (typeof authz === 'string' && /^Bearer\s+/i.test(authz)) {
      const raw = authz.replace(/^Bearer\s+/i, '').trim();
      const t = await this.tokens.resolve(raw);
      if (isPublic) return true;
      if (!t) throw new UnauthorizedException({ message: 'Invalid, expired or revoked access token', code: 'TOKEN_INVALID' });
      const need = this.reflector.getAllAndOverride<TokenScopeName | undefined>(TOKEN_SCOPE, [ctx.getHandler(), ctx.getClass()]);
      if (!need) throw new ForbiddenException({ message: 'This action is not available to access keys. Do it in the CareerOS web app.', code: 'TOKEN_NOT_ALLOWED' });
      if (!t.scopes.includes(need)) throw new ForbiddenException({ message: `This access token does not have the “${need}” scope.`, code: 'TOKEN_SCOPE_MISSING' });
      if (t.restoring && !SAFE_METHODS.has(req.method)) throw RESTORING();
      req.user = t.user;
      return true;
    }
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const resolved = await this.auth.resolve(token);
    if (resolved) req.user = { ...resolved.user, via: 'session' };
    if (isPublic) return true;
    if (!resolved) throw new UnauthorizedException('Not signed in');
    if (!SAFE_METHODS.has(req.method)) {
      const header = req.headers['x-csrf-token'];
      if (typeof header !== 'string' || header !== resolved.csrfToken) throw new ForbiddenException('Missing or invalid CSRF token');
    }
    if (!this.reflector.getAllAndOverride<boolean>(WHEN_LOCKED, [ctx.getHandler(), ctx.getClass()])) {
      if (resolved.locked) throw new HttpException({ message: 'CareerOS is locked. Type your password to go on.', code: 'SESSION_LOCKED' }, 423);
      if (resolved.restoring && !SAFE_METHODS.has(req.method)) throw RESTORING();
    }
    return true;
  }
}

@ApiTags('mcp-tokens')
@Controller('mcp-tokens')
export class AccessTokenController {
  constructor(private readonly svc: AccessTokenService) {}
  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.id);
  }
  @Post()
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(tokenCreateSchema)) b: z.infer<typeof tokenCreateSchema>) {
    return this.svc.create(u.id, b);
  }
  @Delete(':id')
  revoke(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.revoke(u.id, id);
  }
}

const passwordBody = z.object({ password: z.string().min(1).max(200) });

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

  @AllowLocked()
  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(user.sessionId);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.clearCookie(CSRF_COOKIE, { path: '/' });
    return { ok: true };
  }

  @AllowLocked()
  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    const [timeZone, u, s]: any[] = await Promise.all([this.db.timeZone(user.id), this.db.users.findById(user.id).select('lockAfterMinutes').lean(), this.db.sessions.findById(user.sessionId).select('lockedAt').lean()]);
    return { id: user.id, email: user.email, name: user.name, timeZone, lockAfterMinutes: u?.lockAfterMinutes ?? null, locked: !!s?.lockedAt };
  }

  @Put('lock')
  setLock(@CurrentUser() user: AuthUser, @Body(new ZodPipe(lockSchema)) b: z.infer<typeof lockSchema>) {
    return this.auth.setLock(user, b.minutes);
  }
  @Post('active')
  @HttpCode(200)
  active(@CurrentUser() user: AuthUser) {
    return this.auth.active(user.sessionId);
  }
  @AllowLocked()
  @Post('idle')
  @HttpCode(200)
  idle(@CurrentUser() user: AuthUser) {
    return this.auth.idle(user);
  }
  @AllowLocked()
  @Post('lock')
  @HttpCode(200)
  lock(@CurrentUser() user: AuthUser) {
    return this.auth.lock(user);
  }
  @AllowLocked()
  @Post('unlock')
  @HttpCode(200)
  unlock(@CurrentUser() user: AuthUser, @Body(new ZodPipe(passwordBody)) b: z.infer<typeof passwordBody>) {
    return this.auth.unlock(user, b.password);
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
  providers: [AuthService, BootstrapService, AccessTokenService, AuthGuard],
  controllers: [AuthController, AccessTokenController],
  exports: [AuthService, AuthGuard, BootstrapService, AccessTokenService],
})
export class AuthModule {}
