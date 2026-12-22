/** Where one conversation stands: who has to act next. Worked out from what was sent, received and planned. */
export type ThreadState = 'needs_reply' | 'follow_up' | 'waiting' | 'done';

/** An unanswered message older than this is history, not something waiting. */
export const REPLY_DAYS = 60;
/** After this long without an answer a sent message is no longer "waiting". */
export const WAITING_DAYS = 45;
const DAY = 86400_000;
const CLOSED = ['rejected', 'withdrawn', 'archived'];

export interface ThreadFacts {
  /** The last message, and whether the user wrote it. Null when nothing was written yet. */
  last: { own: boolean; at: Date } | null;
  /** The user said that no answer is needed, up to this moment. */
  handledAt: Date | null;
  followUpAt: Date | null;
  applicationStatus: string | null;
  doNotContact: boolean;
}

/** `endOfToday`: a follow-up planned for later today is due today. */
export function threadState(t: ThreadFacts, now: Date, endOfToday: Date): ThreadState {
  if (t.doNotContact || CLOSED.includes(t.applicationStatus ?? '')) return 'done';
  if (t.last && !t.last.own && +now - +t.last.at <= REPLY_DAYS * DAY && !(t.handledAt && t.handledAt >= t.last.at)) return 'needs_reply';
  if (t.followUpAt && t.followUpAt <= endOfToday) return 'follow_up';
  if (t.last?.own && +now - +t.last.at <= WAITING_DAYS * DAY) return 'waiting';
  return 'done';
}
