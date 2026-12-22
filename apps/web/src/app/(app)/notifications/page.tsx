'use client';

import { Award, BadgeCheck, Bell, Building2, CalendarDays, Flag, Handshake, MessageSquareReply, Search, TriangleAlert, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AlertChoices } from '@/components/alert-choices';
import { Button, Card, Empty, ErrorBox, Loading, PageHeader, Pager, Tabs, cn, tones, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import { calendarDay, fmtDate, fmtTime, localDay, timeZone } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LOOK: Record<string, { icon: LucideIcon; tone: Tone }> = {
  high_match: { icon: Search, tone: 'green' }, target_company: { icon: Building2, tone: 'green' }, freelance: { icon: Handshake, tone: 'green' }, follow_up: { icon: Bell, tone: 'amber' }, recruiter: { icon: MessageSquareReply, tone: 'blue' },
  interview: { icon: CalendarDays, tone: 'green' }, certification: { icon: Award, tone: 'amber' }, growth: { icon: Flag, tone: 'default' }, daily_report: { icon: BadgeCheck, tone: 'default' }, integration_failure: { icon: TriangleAlert, tone: 'amber' }, system: { icon: Bell, tone: 'default' },
};
const LIMIT = 30;

function Row({ n, onOpen }: { n: any; onOpen: () => void }) {
  const look = LOOK[n.type] ?? LOOK.system;
  const day = calendarDay(n.createdAt, timeZone());
  const body = (
    <>
      <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-btn', tones[look.tone])}><look.icon className="size-4" /></span>
      <span className="min-w-0 flex-1"><span className={cn('block break-words text-sm', n.readAt ? 'font-medium' : 'font-bold')}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>{n.body && <span className="mt-0.5 block break-words text-[13px] text-muted">{n.body}</span>}</span>
      <time dateTime={n.createdAt} className="shrink-0 text-xs text-muted">{day === localDay() ? fmtTime(n.createdAt) : fmtDate(n.createdAt)}</time>
    </>
  );
  const cls = 'flex w-full items-start gap-3.5 rounded-lg py-3.5 text-left';
  return <li className="border-t border-line-soft">{n.link ? <Link href={n.link} onClick={onOpen} className={cn(cls, 'hover:text-brand-2')}>{body}</Link> : <button type="button" onClick={onOpen} className={cls}>{body}</button>}</li>;
}

export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [show, setShow] = useState<'all' | 'unread'>('all');
  const list = useApi<any>(['notifications', show, page], `/notifications?limit=${LIMIT}&page=${page}${show === 'unread' ? '&unread=true' : ''}`, { keep: true });
  const refresh = { invalidate: [['notifications'], ['notif-poll']] };
  const read = useAction((id: string) => api(`/notifications/${id}/read`, { method: 'POST' }), refresh);
  const all = useAction(() => api('/notifications/read-all', { method: 'POST' }), { ...refresh, success: 'All marked as read' });
  const items: any[] = list.data?.items ?? [];
  const [today, week] = [localDay(), localDay(-6)];
  const when = (n: any) => { const d = calendarDay(n.createdAt, timeZone()); return d >= today ? 'Today' : d >= week ? 'Last 7 days' : 'Earlier'; };
  const groups = ['Today', 'Last 7 days', 'Earlier'].map((label) => ({ label, items: items.filter((n) => when(n) === label) })).filter((g) => g.items.length);
  return (
    <>
      <PageHeader title="Notifications" subtitle="One alert per change. A job that has not changed does not alert you twice." actions={<><Button disabled={!list.data?.unread} loading={all.isPending} onClick={() => all.mutate(undefined)}>Mark all read</Button></>} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0">
      <div className="mb-4"><Tabs label="Show" value={show} onChange={(v) => { setShow(v); setPage(1); }} items={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread', count: list.data?.unread }]} /></div>
      {list.isLoading ? <Loading rows={5} /> : list.isError ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !items.length ? <Empty title={show === 'unread' ? 'Nothing unread' : 'No notifications yet'} body="New strong matches, follow-ups, interviews and problems with a source show up here." /> : (
        <Card>
          {groups.map((g, k) => (
            <section key={g.label} className={k ? 'mt-4' : ''}>
              <h2 className="pb-2 font-sans text-xs font-semibold text-muted">{g.label}</h2>
              <ul>{g.items.map((n) => <Row key={n._id} n={n} onOpen={() => { if (!n.readAt) read.mutate(n._id); }} />)}</ul>
            </section>
          ))}
          <Pager page={page} total={list.data.total} limit={LIMIT} onPage={setPage} />
        </Card>
      )}
      </div>
      <AlertChoices />
      </div>
    </>
  );
}
