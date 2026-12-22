/** What tells you, and how: in the app, on the desktop, or in the daily email. */
import type { NotificationType } from './constants';

export const ALERT_CHANNELS = ['app', 'app_desktop', 'app_digest', 'digest'] as const;
export type AlertChannel = (typeof ALERT_CHANNELS)[number];
export const ALERT_CHANNEL_LABELS: Record<AlertChannel, string> = { app: 'App', app_desktop: 'App + desktop', app_digest: 'App + daily email', digest: 'Daily email' };

/** In the order a person looks for them. */
export const ALERT_LABELS: Record<NotificationType, string> = {
  high_match: 'New match above my threshold',
  target_company: 'New role at a target company',
  recruiter: 'Recruiter or client reply',
  follow_up: 'Follow-up due',
  interview: 'Interview reminder (24 h, 1 h)',
  certification: 'Certificate about to expire',
  growth: 'Goals, learning and portfolio',
  freelance: 'Freelance leads, invoices, milestones',
  daily_report: 'Daily, weekly and monthly reports',
  integration_failure: 'Automation failures',
  system: 'Other messages from CareerOS',
};

export interface AlertPrefs {
  inApp?: boolean;
  browser?: boolean;
  types?: Partial<Record<string, boolean>>;
  channels?: Partial<Record<string, AlertChannel>>;
}

/** Certificates used to belong to "growth": whoever switched that off does not get them back. */
export function alertOn(p: AlertPrefs | null | undefined, type: NotificationType): boolean {
  if (p?.inApp === false) return false;
  return (p?.types?.[type] ?? (type === 'certification' ? p?.types?.growth : undefined)) !== false;
}

/** The chosen way. Before anyone chose per alert, one switch for the browser covered them all. */
export function alertChannel(p: AlertPrefs | null | undefined, type: NotificationType): AlertChannel {
  return p?.channels?.[type] ?? (p?.browser ? 'app_desktop' : 'app');
}

// ---------- limits ----------

/** How many messages a day, so that an account on another site does not look like a robot. Your own setting. */
export const DAILY_LIMITS = { email: { start: 30, max: 100 }, linkedin: { start: 25, max: 50 } } as const;
export type LimitKind = keyof typeof DAILY_LIMITS;

export interface SafetySettings {
  emailPerDay: number;
  linkedinPerDay: number;
  /** A source that answers with a sign-in page, a refusal or a CAPTCHA is left alone for a day. */
  stopOnBlock: boolean;
  /** Online AI services are not used at all, even when one is switched on. */
  localOnly: boolean;
  /** The phone number and pay figures are taken out of every text before it goes to an AI model. */
  hidePrivate: boolean;
  /** No AI model is asked at all, neither online nor on this computer. */
  aiOff: boolean;
}
export const SAFETY_START: SafetySettings = { emailPerDay: DAILY_LIMITS.email.start, linkedinPerDay: DAILY_LIMITS.linkedin.start, stopOnBlock: true, localOnly: false, hidePrivate: true, aiOff: false };

export const limitText = (kind: LimitKind, limit: number) =>
  kind === 'email'
    ? `You have sent ${limit} ${limit === 1 ? 'email' : 'emails'} today. That is the daily limit you set. Send the rest tomorrow, or change the limit in Accounts.`
    : `You have sent ${limit} LinkedIn ${limit === 1 ? 'message' : 'messages'} today. That is the daily limit you set. Go on tomorrow, or change the limit in Accounts.`;
