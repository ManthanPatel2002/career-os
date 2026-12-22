'use client';

import Link from 'next/link';
import { fmtDate } from '@/lib/constants';

export const SENT_LABEL: Record<string, string> = { thank_you: 'Thank-you', interview_follow_up: 'Follow-up', interview_confirm: 'Confirmation', interview_reschedule: 'Request to move' };

/** What to write around this interview, and what you already sent. */
export function InterviewMessages({ i }: { i: any }) {
  if (!i.scheduledAt || i.outcome === 'cancelled') return null;
  const past = new Date(i.scheduledAt) < new Date();
  const did = (t: string) => i.sent?.some((m: any) => m.type === t);
  const actions = (past ? [['thank_you', 'Thank-you note'], ['interview_follow_up', 'Ask for news']] : [['interview_confirm', 'Confirm'], ['interview_reschedule', 'Ask to move']]).filter(([t]) => !did(t));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {i.sent?.map((m: any, k: number) => <span key={k} className="text-muted">{SENT_LABEL[m.type] ?? 'Message'} sent {fmtDate(m.at)}</span>)}
      {actions.map(([t, label]) => <Link key={t} href={`/messages?type=${t}&interviewId=${i._id}`} className="text-brand-2">{label}</Link>)}
    </div>
  );
}
