import { CronExpressionParser } from 'cron-parser';

export function validateCron(cron: string, tz: string) {
  try {
    const it = CronExpressionParser.parse(cron, { tz });
    const a = it.next().toDate();
    const b = it.next().toDate();
    if (+b - +a < 3600_000) return 'Schedules must be at least one hour apart.';
    return null;
  } catch (e) {
    return `Invalid cron expression: ${(e as Error).message}`;
  }
}

export function previousOccurrence(cron: string, tz: string, now = new Date()): Date | null {
  try {
    return CronExpressionParser.parse(cron, { tz, currentDate: now }).prev().toDate();
  } catch {
    return null;
  }
}

export function nextOccurrence(cron: string, tz: string, now = new Date()): Date | null {
  try {
    return CronExpressionParser.parse(cron, { tz, currentDate: now }).next().toDate();
  } catch {
    return null;
  }
}
