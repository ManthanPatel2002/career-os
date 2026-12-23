// Import only browser-safe modules from the shared package.
import { calendarDay, dateTimeInput, dayIn, shiftDay, zoneName, zonedTime } from '@careeros/shared/dist/time';

export { DETAIL_KEYS, EXTRA_KINDS, EXTRA_KEYS, RESUME_TYPES, RESUME_LANGUAGES, RESUME_SECTIONS, CORE_SECTIONS, type ExtraKind, type ResumeDocument, type ResumeContent, type ResumeSection, type ResumeChange, type ResumeDesign, type ResumeFacts, type ResumeType, type LeftOut, type FactChange, type ItemFacts } from '@careeros/shared/dist/resume';
export { CHECK_PARTS, RESUME_STEPS, checkScores, stepsDone, type CheckFinding, type CheckItem, type CheckPart, type CheckPlace } from '@careeros/shared/dist/resume-check';
export {
  APPLICATION_STATUSES,
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  PROFICIENCY_LABELS,
  GAP_LABELS,
  MIN_SAMPLE,
  APPLICATION_STATUS_LABELS,
  APPLY_METHOD_LABELS,
  EMPLOYMENT_TYPES,
  INTERVIEW_TYPES,
  interviewLabel,
  interviewName,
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
  RECRUITER_STATUS_LABELS,
  WORK_MODES,
  DEFAULT_MATCH_WEIGHTS,
  DEFAULT_JOB_TITLES,
  titlesFromProfile,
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
  BRAND_TABS,
  LIBRARY_GROUPS,
  ACHIEVEMENT_CATEGORIES,
  MILESTONE_LABELS,
  PROMOTION_AREAS,
} from '@careeros/shared/dist/constants';
export { BACKUP_KEEP, BACKUP_KIND_LABELS, CLOSED_JOB_DAYS, LOCK_MINUTES, LOG_DAYS, POST_DAYS, fileSize, type BackupKind } from '@careeros/shared/dist/data-care';
export { RESEARCH_MODES, RESEARCH_MODE_LABELS, PLAN_KINDS, type ResearchMode, type ResearchPlan } from '@careeros/shared/dist/research';
export { AUTHOR_TYPES, AUTHOR_TYPE_LABELS, CONTACT_WAY_LABELS, MATCH_FACTS, POST_KINDS, POST_KIND_LABELS } from '@careeros/shared/dist/posts';
export { ASK_FIRST, RISK_LABELS, RISK_LEVELS, type RiskLevel } from '@careeros/shared/dist/post-risk';
export { CONTACT_STAGE_LABELS, RELATIONSHIP_LABELS } from '@careeros/shared/dist/contacts';
export { POST_PLATFORMS, platformLabel } from '@careeros/shared/dist/post-opening';
export { recommendationFor, RECOMMENDATION_BANDS } from '@careeros/config';

/** Tiers shown as choices (8 = international onsite is opt-in). */
export const TIER_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type { AchievementCategory, ApplicationStatus, BriefPart, ClientProjectStatus, FreelanceStatus, InvoiceState, LibraryGroup, PresenceType, Pricing, CompanyStage, GoalHorizon, GoalKind, GoalStatus, JournalKind, LearningStatus, LearningType, MockLevel, ReviewType } from '@careeros/shared/dist/constants';

/** The person's own time zone. The shell sets it before it shows a page; until then it is this computer's. */
export const browserZone = () => zoneName(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
let zone = browserZone();
export const setTimeZone = (tz?: string | null) => {
  if (tz) zone = tz;
};
export const timeZone = () => zone;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The day something happened or is due. Dates without a time stay the same day everywhere. */
export const fmtDate = (d?: string | Date | null) => (d ? day(calendarDay(d, zone)) : '—');
/** For dates without a time (stored as midnight UTC): the same day everywhere. */
export const fmtDay = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
/** The value a date input wants. */
export const dayInput = (d?: string | Date | null) => (d ? calendarDay(d, zone) : '');
/** Today where the user is, as a date input wants it; `days` moves it. */
export const localDay = (days = 0) => shiftDay(dayIn(zone), days);
export const fmtTime = (d: string | Date) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone });
export const fmtDateTime = (d?: string | Date | null) => (d ? `${new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: zone })}, ${fmtTime(d)}` : '—');
/** What a date-and-time field wants, and back again, on the person's own clock. */
export const timeInput = (d?: string | Date | null) => dateTimeInput(zone, d);
export const fromTimeInput = (v: string) => zonedTime(v.slice(0, 10), v.slice(11, 16), zone).toISOString();
/** An earlier day stored as noon, so it stays that day in every zone. */
export const noonOf = (d: string) => zonedTime(d, '12:00', zone).toISOString();
export { calendarDay, dayIn, shiftDay };
export const ago = (d?: string | Date | null) => {
  if (!d) return '—';
  const s = (Date.now() - +new Date(d)) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
/** Short for lists: the time today, "Yesterday", then the day. */
export const shortWhen = (d?: string | Date | null) => {
  if (!d) return '';
  const at = dayInput(d);
  return at === localDay() ? fmtTime(d) : at === localDay(-1) ? 'Yesterday' : at === localDay(1) ? 'Tomorrow' : new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: zone });
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** "today", "yesterday", "5 days ago", "3 months ago": for facts where the hour does not matter. */
export const daysAgo = (d?: string | Date | null) => {
  if (!d) return 'never';
  const n = Math.round((Date.parse(`${localDay()}T00:00:00Z`) - Date.parse(`${dayInput(d)}T00:00:00Z`)) / 86400_000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 60 ? `${n} days ago` : n < 730 ? `${Math.round(n / 30.4)} months ago` : `${Math.round(n / 365)} years ago`;
};

/** "full_time" → "Full-time". */
export const employmentLabel = (t?: string | null) => (!t || t === 'unknown' ? '' : t.charAt(0).toUpperCase() + t.slice(1).replace('_', '-'));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2024-03" → "Mar 2024"; a bare year stays a year. */
export const fmtMonth = (d?: string | null) => (!d ? '' : d.length >= 7 ? `${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''} ${d.slice(0, 4)}`.trim() : d);
/** How long ago a month was, in words. */
export const monthsAgo = (d?: string | null) => {
  if (!d) return '';
  if (d === 'present') return 'Now';
  const [y, m] = d.split('-').map(Number);
  const [ty, tm] = localDay().split('-').map(Number);
  const n = (ty - y) * 12 + tm - (m || 12);
  return n <= 0 ? 'This month' : n === 1 ? 'Last month' : n < 24 ? `${n} months ago` : `${Math.floor(n / 12)} years ago`;
};
export { LINE_ACTIONS, RESUME_SECTIONS_EN, SUMMARY_ACTIONS, achievementFromParts, type SuggestTarget } from '@careeros/shared/dist/resume-suggest';
export { IMPORT_LISTS, LIST_TYPE, importKey, type ImportComparison, type ImportList, type ImportField, type ImportMatch, type ParsedResume } from '@careeros/shared/dist/resume-import';
export { EXPORT_DAYS, EXPORT_FORMATS, ZIP_CONTENTS, type ExportFormat, type ZipContents } from '@careeros/shared/dist/resume-export';
export { LETTER_TONES, letterTone, type LetterTone } from '@careeros/shared/dist/letter';
