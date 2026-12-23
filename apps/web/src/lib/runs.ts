/** What a scheduled run did, in words. The stored result keeps every figure; this shows the ones that say something. */

export const TASK_NAMES: Record<string, string> = {
  full_scan: 'Full scan', incremental_scan: 'Hourly scan', email_digest: 'Daily email to yourself', daily_report: 'Daily report', daily_research: 'Job research', research_full: 'Your researches', research_new: 'Your researches, only new', match_refresh: 'Match scores', expiry_check: 'Expiry check',
  follow_up_reminders: 'Follow-up reminders', growth_reminders: 'Growth reminders', journal_weekly: 'Journal week', weekly_report: 'Weekly report', monthly_report: 'Monthly report', portfolio_review: 'Resume and portfolio check',
};
export const RUN_STATUS: Record<string, string> = { queued: 'waiting', running: 'running', succeeded: 'done', failed: 'failed', dead_letter: 'gave up', missed: 'missed' };
export const TRIGGERS: Record<string, string> = { schedule: 'on schedule', manual: 'started by you', catch_up: 'caught up later' };

/** [key in the result, one, more than one] */
const COUNTS: Array<[string, string, string]> = [
  ['researches', 'research', 'researches'], ['newOpenings', 'new opening', 'new openings'], ['waitingForAi', 'opening waits for AI', 'openings wait for AI'],
  ['newListings', 'new listing', 'new listings'], ['newJobs', 'new job', 'new jobs'], ['computed', 'job scored', 'jobs scored'],
  ['expiredByDate', 'listing past its date', 'listings past their date'], ['expiredDeadline', 'listing past its deadline', 'listings past their deadline'], ['expiredUnseen', 'listing gone from its source', 'listings gone from their source'], ['possiblyActive', 'listing not seen lately', 'listings not seen lately'],
  ['applications', 'application to follow up', 'applications to follow up'], ['recruiters', 'contact to reach', 'contacts to reach'], ['interviews', 'interview', 'interviews'], ['interviewFollowUps', 'interview to follow up', 'interviews to follow up'],
  ['thankYou', 'thank-you to write', 'thank-yous to write'], ['interviewNews', 'interview without news', 'interviews without news'], ['meetingActions', 'meeting action', 'meeting actions'], ['meetingFollowUps', 'meeting to follow up', 'meetings to follow up'],
  ['leadNextSteps', 'step with a client', 'steps with clients'], ['overdueInvoices', 'overdue invoice', 'overdue invoices'], ['clientMilestones', 'client milestone', 'client milestones'], ['unansweredProposals', 'proposal without an answer', 'proposals without an answer'],
  ['goals', 'goal reminder', 'goal reminders'], ['tasks', 'goal task due', 'goal tasks due'], ['learning', 'learning reminder', 'learning reminders'], ['certificates', 'certificate running out', 'certificates running out'],
  ['applied', 'application sent', 'applications sent'], ['learningMinutes', 'minute of learning', 'minutes of learning'], ['entries', 'journal entry', 'journal entries'], ['withoutResult', 'entry without a result', 'entries without a result'], ['points', 'thing to improve', 'things to improve'],
];

export function runSummary(result: any): string {
  if (!result || typeof result !== 'object') return '';
  if (typeof result.skipped === 'string') return `Skipped: ${result.skipped.charAt(0).toLowerCase()}${result.skipped.slice(1)}.`;
  const out: string[] = [];
  const s = result.search;
  if (s) out.push(`${s.fetched ?? 0} listings read, ${s.created ?? 0} new${s.updated ? `, ${s.updated} updated` : ''}`);
  if (result.month) out.push(String(result.month));
  for (const [key, one, many] of COUNTS) if (typeof result[key] === 'number' && result[key] > 0) out.push(`${result[key]} ${result[key] === 1 ? one : many}`);
  if (result.failedSources?.length) out.push(`${result.failedSources.length} ${result.failedSources.length === 1 ? 'source' : 'sources'} failed (${result.failedSources.join(', ')})`);
  if (result.told === false && result.points) out.push('already told you this quarter');
  return out.length ? out.join(' · ') : 'Nothing needed doing.';
}

/** "4 s", "2 min 5 s". */
export function duration(from?: string | null, to?: string | null): string | null {
  if (!from || !to) return null;
  const s = Math.max(0, Math.round((+new Date(to) - +new Date(from)) / 1000));
  return s < 1 ? 'under a second' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
}
