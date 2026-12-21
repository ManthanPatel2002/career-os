import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { config } from '../config';

/** AES-256-GCM encryption for credentials at rest (API keys, OAuth tokens). */
@Injectable()
export class CryptoService {
  private readonly key: Buffer;
  constructor() {
    this.key = scryptSync(config().CAREEROS_MASTER_KEY, 'careeros-v1-salt', 32);
  }
  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
  }
  decrypt(blob: string | null | undefined): string | null {
    if (!blob) return null;
    const [v, iv, tag, data] = blob.split(':');
    if (v !== 'v1') return null;
    try {
      const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64'));
      d.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }
  token(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }
  hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
  safeEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    return ba.length === bb.length && timingSafeEqual(ba, bb);
  }
  /** Show only the last 4 chars of a secret. */
  mask(secret: string | null | undefined): string | null {
    if (!secret) return null;
    return secret.length <= 4 ? '••••' : `••••${secret.slice(-4)}`;
  }
}
