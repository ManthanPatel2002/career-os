// Import only the browser-safe constants module from the shared package.
export {
  APPLICATION_STATUSES,
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  PROFICIENCY_LABELS,
  GAP_LABELS,
  MIN_SAMPLE,
  APPLICATION_STATUS_LABELS,
  EMPLOYMENT_TYPES,
  INTERVIEW_TYPES,
  OPPORTUNITY_KINDS,
  OUTREACH_CHANNELS,
  INTERACTION_CHANNELS,
  CONTACT_CATEGORIES,
  CONTACT_CATEGORY_LABELS,
  COMPANY_STAGES,
  COMPANY_STAGE_LABELS,
  RESEARCH_TOPICS,
  KNOWLEDGE_SOURCES,
  TOOL_LEVEL_LABELS,
  RECRUITER_STATUSES,
  WORK_MODES,
  DEFAULT_MATCH_WEIGHTS,
  NOTIFICATION_TYPES,
  DEFAULT_LOCATION_TIERS,
  GOAL_KIND_LABELS,
  GOAL_HORIZONS,
  GOAL_STATUS_LABELS,
  PACE_LABELS,
  LEARNING_TYPE_LABELS,
  LEARNING_STATUS_LABELS,
  INTERVIEW_STAGE_LABELS,
  MOCK_LEVELS,
  JOURNAL_KIND_LABELS,
  REVIEW_TYPES,
  withoutMarks,
  FREELANCE_STATUS_LABELS,
  CLIENT_PROJECT_STATUSES,
  PRICING_LABELS,
  CURRENCIES,
  INVOICE_STATE_LABELS,
  BRIEF_PARTS,
  formatAmount,
  roundMoney,
  PRESENCE_TYPES,
  SUBJECT_TYPES,
} from '@careeros/shared/dist/constants';
export { recommendationFor, RECOMMENDATION_BANDS } from '@careeros/config';

/** Tiers shown as choices (8 = international onsite is opt-in). */
export const TIER_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type { ApplicationStatus, BriefPart, ClientProjectStatus, FreelanceStatus, InvoiceState, PresenceType, Pricing, CompanyStage, GoalHorizon, GoalKind, GoalStatus, JournalKind, LearningStatus, LearningType, MockLevel, ReviewType } from '@careeros/shared/dist/constants';

export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');
/** For dates without a time (stored as midnight UTC): the same day everywhere. */
export const fmtDay = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
/** The value a date input wants. */
export const dayInput = (d?: string | Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');
/** Today where the user is, as a date input wants it; `days` moves it. */
export const localDay = (days = 0) => new Date(Date.now() + days * 86400_000).toLocaleDateString('en-CA');
export const fmtDateTime = (d?: string | Date | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—');
export const ago = (d?: string | Date | null) => {
  if (!d) return '—';
  const s = (Date.now() - +new Date(d)) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
