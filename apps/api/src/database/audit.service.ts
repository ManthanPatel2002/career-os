import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');
  constructor(@InjectConnection() private readonly conn: Connection) {}

  async log(entry: { userId?: string | null; action: string; entity?: string; entityId?: string; ip?: string; userAgent?: string; meta?: Record<string, unknown> }) {
    try {
      await this.conn.model('AuditLog').create(entry);
    } catch (e) {
      this.logger.warn(`audit write failed: ${(e as Error).message}`);
    }
  }
}
