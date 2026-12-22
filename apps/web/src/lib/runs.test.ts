import { describe, expect, it } from 'vitest';
import { duration, runSummary } from './runs';

describe('run history in words', () => {
  it('says what a scan found and which sources failed', () => {
    expect(runSummary({ mode: 'incremental', status: 'partial', search: { fetched: 686, created: 5, updated: 0 }, failedSources: ['remotive'] })).toBe('686 listings read, 5 new · 1 source failed (remotive)');
  });
  it('leaves out zeros, and says so when nothing was due', () => {
    expect(runSummary({ applications: 1, recruiters: 0, overdueInvoices: 2 })).toBe('1 application to follow up · 2 overdue invoices');
    expect(runSummary({ applications: 0, recruiters: 0 })).toBe('Nothing needed doing.');
    expect(runSummary({ skipped: 'The journal is not in use' })).toBe('Skipped: the journal is not in use.');
    expect(runSummary(undefined)).toBe('');
  });
  it('does not claim a reminder that was held back', () => {
    expect(runSummary({ points: 2, told: false, portfolioScore: 70 })).toBe('2 things to improve · already told you this quarter');
  });
  it('gives how long a run took', () => {
    expect(duration('2026-12-01T08:00:00Z', '2026-12-01T08:02:05Z')).toBe('2 min 5 s');
    expect(duration('2026-12-01T08:00:00Z', '2026-12-01T08:00:00.300Z')).toBe('under a second');
    expect(duration('2026-12-01T08:00:00Z', null)).toBeNull();
  });
});
