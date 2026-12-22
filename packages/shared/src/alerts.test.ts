import { describe, expect, it } from 'vitest';
import { ALERT_LABELS, alertChannel, alertOn, DAILY_LIMITS, limitText, SAFETY_START } from './alerts';
import { NOTIFICATION_TYPES } from './constants';

describe('alerts', () => {
  it('has a label for every kind, and all are on until switched off', () => {
    expect(Object.keys(ALERT_LABELS).sort()).toEqual([...NOTIFICATION_TYPES].sort());
    for (const t of NOTIFICATION_TYPES) expect(alertOn(null, t)).toBe(true);
    expect(alertOn({ types: { follow_up: false } }, 'follow_up')).toBe(false);
    expect(alertOn({ inApp: false, types: { follow_up: true } }, 'follow_up')).toBe(false);
  });
  it('certificates follow the earlier "growth" switch until they get their own', () => {
    expect(alertOn({ types: { growth: false } }, 'certification')).toBe(false);
    expect(alertOn({ types: { growth: false, certification: true } }, 'certification')).toBe(true);
    expect(alertOn({ types: { certification: false } }, 'growth')).toBe(true);
  });
  it('the way is per alert; the old browser switch still counts where none was chosen', () => {
    expect(alertChannel(null, 'interview')).toBe('app');
    expect(alertChannel({ browser: true }, 'interview')).toBe('app_desktop');
    expect(alertChannel({ browser: true, channels: { interview: 'digest' } }, 'interview')).toBe('digest');
  });
  it('limits start below their highest value and explain themselves', () => {
    expect(SAFETY_START).toMatchObject({ emailPerDay: DAILY_LIMITS.email.start, linkedinPerDay: DAILY_LIMITS.linkedin.start, stopOnBlock: true, localOnly: false });
    for (const l of Object.values(DAILY_LIMITS)) expect(l.start).toBeLessThan(l.max);
    expect(limitText('linkedin', 1)).toMatch(/^You have sent 1 LinkedIn message today\. That is the daily limit you set\./);
    expect(limitText('email', 30)).toMatch(/30 emails today/);
  });
});
