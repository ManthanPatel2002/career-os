import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  createParamDecorator,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  PipeTransform,
  SetMetadata,
} from '@nestjs/common';
import { LLM_ERROR_TEXT, LlmError, NoProviderError } from '@careeros/ai';
import { Types } from 'mongoose';
import type { Request, Response } from 'express';
import { z, ZodError } from 'zod';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Works while the session is locked, and while a restore runs. */
export const WHEN_LOCKED = 'whenLocked';
export const AllowLocked = () => SetMetadata(WHEN_LOCKED, true);
/**
 * Marks an endpoint as reachable with an MCP access token, and the scope it needs. Endpoints without it
 * are session-only: approving actions, confirming submissions, settings, accounts and token management.
 */
export const TOKEN_SCOPE = 'tokenScope';
export type TokenScopeName = 'read' | 'prepare' | 'send_approved' | 'capture';
export const TokenScope = (scope: TokenScopeName) => SetMetadata(TOKEN_SCOPE, scope);

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  sessionId: string;
  /** Set when the request was made with an MCP access token instead of a browser session. */
  via?: 'session' | 'token';
  tokenId?: string;
}

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
  return req.user as AuthUser;
});

@Injectable()
export class ZodPipe<T extends z.ZodTypeAny> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.infer<T> {
    const r = this.schema.safeParse(value ?? {});
    if (!r.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return r.data;
  }
}

/** Validate a Mongo ObjectId route param. */
@Injectable()
export class ObjectIdPipe implements PipeTransform {
  transform(value: string) {
    if (!Types.ObjectId.isValid(value)) throw new BadRequestException('Invalid id');
    return value;
  }
}

export function oid(id: string | Types.ObjectId): Types.ObjectId {
  return typeof id === 'string' ? new Types.ObjectId(id) : id;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export function paged<T>(items: T[], total: number, page: number, limit: number): Paged<T> {
  return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

export function parseSort(sort: string | undefined, allowed: string[], fallback: Record<string, 1 | -1>): Record<string, 1 | -1> {
  if (!sort) return fallback;
  const desc = sort.startsWith('-');
  const key = desc ? sort.slice(1) : sort;
  if (!allowed.includes(key)) return fallback;
  return { [key]: desc ? -1 : 1, _id: -1 };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { message: 'Internal server error' };
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      body = typeof r === 'string' ? { message: r } : (r as Record<string, unknown>);
    } else if (exception instanceof ZodError) {
      status = 400;
      body = { message: 'Validation failed', issues: exception.issues };
    } else if (exception instanceof NoProviderError) {
      status = HttpStatus.FAILED_DEPENDENCY;
      body = { message: exception.message, code: 'NO_AI_PROVIDER', retryAt: exception.retryAt ?? null };
    } else if (exception instanceof LlmError) {
      status = HttpStatus.BAD_GATEWAY;
      body = { message: `AI did not answer: ${LLM_ERROR_TEXT[exception.kind]}`, code: 'AI_PROVIDER_ERROR', retryAt: exception.retryAt ?? null };
    } else if ((exception as { code?: number })?.code === 11000) {
      status = HttpStatus.CONFLICT;
      body = { message: 'Duplicate record', code: 'DUPLICATE' };
    } else if ((exception as Error)?.name === 'CastError') {
      status = 400;
      body = { message: 'Invalid identifier' };
    } else if ((exception as { type?: string })?.type === 'entity.too.large') {
      status = HttpStatus.PAYLOAD_TOO_LARGE;
      body = { message: 'This is too much text for one request. Shorten it, or upload it as a file.', code: 'TOO_LARGE' };
    } else {
      this.logger.error(`${req.method} ${req.url}: ${(exception as Error)?.stack ?? exception}`);
    }
    res.status(status).json({ statusCode: status, path: req.url, ...body });
  }
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function toDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v.length === 7 ? `${v}-01` : v);
  return isNaN(d.getTime()) ? null : d;
}

/** `attachment; …` with a name in any script: a plain form for old programs and the real one behind it. A sign outside Latin-1 breaks a header. */
export function fileHeader(name: string, how: 'attachment' | 'inline' = 'attachment'): string {
  const plain = name.replace(/ł/g, 'l').replace(/Ł/g, 'L').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `${how}; filename="${plain}"${plain === name ? '' : `; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`}`;
}
