import { describe, expect, it } from 'vitest';
import { isPublicHost } from './jobs';

describe('isPublicHost (SSRF guard for job URL preview)', () => {
  it('rejects loopback, private, link-local and metadata addresses', async () => {
    for (const h of ['localhost', 'app.localhost', '127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '[::1]', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', 'db.internal', 'printer.local']) {
      expect(await isPublicHost(h), h).toBe(false);
    }
  });
  it('accepts public IP literals', async () => {
    expect(await isPublicHost('8.8.8.8')).toBe(true);
    expect(await isPublicHost('2606:4700::1111')).toBe(true);
  });
  it('rejects names that do not resolve', async () => {
    expect(await isPublicHost('does-not-exist.invalid')).toBe(false);
  });
});
