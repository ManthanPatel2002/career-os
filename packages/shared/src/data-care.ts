/** Choices for backups, automatic deletion and the lock. */
import { z } from 'zod';

/** After this long without a click or a key. Null: never. */
export const LOCK_MINUTES = [15, 30, 60, 120] as const;
/** How many daily backups stay. Older ones are removed; backups made by hand stay until you delete them. */
export const BACKUP_KEEP = [3, 7, 14, 30] as const;
/** Days since a closed job was last seen. */
export const CLOSED_JOB_DAYS = [30, 90, 180] as const;
/** Days the record of agent work and tool calls is kept. */
export const LOG_DAYS = [30, 90, 180] as const;

/** Days the text of a dismissed post is kept. */
export const POST_DAYS = [7, 30, 90] as const;
export const POST_DAYS_START = 30;

const oneOf = <T extends number>(xs: readonly T[]) => z.number().refine((n): n is T => (xs as readonly number[]).includes(n), 'Choose one of the listed values');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 02:00');

export const lockSchema = z.object({ minutes: oneOf(LOCK_MINUTES).nullable() });
export const backupSettingsSchema = z.object({ enabled: z.boolean(), time, keep: oneOf(BACKUP_KEEP) }).partial();
export const retentionSchema = z.object({ closedJobDays: oneOf(CLOSED_JOB_DAYS).nullable(), logDays: oneOf(LOG_DAYS).nullable(), postDays: oneOf(POST_DAYS).nullable() }).partial();

export type BackupKind = 'daily' | 'manual' | 'safety' | 'uploaded';
export const BACKUP_KIND_LABELS: Record<BackupKind, string> = { daily: 'Daily', manual: 'Made by you', safety: 'Before a restore or deletion', uploaded: 'Added from a file' };

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
