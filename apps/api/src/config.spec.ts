import { afterEach, describe, expect, it, vi } from 'vitest';

describe('folders in the settings', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  it('a line without a value means the normal folder, not the folder of the program', async () => {
    for (const k of ['BACKUP_DIR', 'BACKUP_DIR_NAME', 'STORAGE_DIR']) vi.stubEnv(k, '');
    const { config } = await import('./config');
    expect(config().BACKUP_DIR).toBeUndefined();
    expect(config().BACKUP_DIR_NAME).toBeUndefined();
    expect(config().STORAGE_DIR).toMatch(/\/storage$/);
  });
  it('a value is kept', async () => {
    vi.stubEnv('BACKUP_DIR', '/data/backups');
    const { config } = await import('./config');
    expect(config().BACKUP_DIR).toBe('/data/backups');
  });
});
