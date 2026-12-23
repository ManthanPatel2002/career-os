'use client';

import { useQueryClient } from '@tanstack/react-query';
import { BarChart3, Box, Briefcase, Globe2, House, KanbanSquare, LockKeyhole, LogOut, Menu, Search, Settings2, Sparkles, TrendingUp, User, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { fmtTime, localDay, setTimeZone, calendarDay, timeZone, fmtDate } from '@/lib/constants';
import { useApi, useLocationLabels } from '@/lib/hooks';
import { isLocked, setLocked, useLocked } from '@/lib/lock';
import { LoadTrouble } from './load-trouble';
import { IdleWatch, LockScreen, lockNow } from './lock';
import { cn } from './ui';

type Count = 'unread' | 'approvals' | 'newJobs' | 'newLeads' | 'replies' | 'posts';
export interface NavItem { href: string; label: string; count?: Count; /** Other addresses that belong to this item. */ also?: string[] }
interface NavGroup { group: string; icon: LucideIcon; items: NavItem[] }

/** The ten workspaces. Only built pages are listed. */
export const NAV: NavGroup[] = [
  { group: 'Home', icon: House, items: [
    { href: '/dashboard', label: 'Daily briefing' },
    { href: '/notifications', label: 'Notifications', count: 'unread' },
  ] },
  { group: 'Career', icon: User, items: [
    { href: '/profile', label: 'Career profile' },
    { href: '/timeline', label: 'Career timeline' },
    { href: '/skills', label: 'Skills & gaps' },
    { href: '/evidence', label: 'Evidence vault' },
    { href: '/goals', label: 'Goals & plans' },
    { href: '/journal', label: 'Work journal' },
  ] },
  { group: 'Opportunities', icon: Search, items: [
    { href: '/researcher', label: 'AI Job Researcher' },
    { href: '/jobs', label: 'Job research', count: 'newJobs', also: ['/job', '/matches'] },
    { href: '/hiring-feed', label: 'Hiring feed', count: 'posts', also: ['/hiring-posts'] },
    { href: '/companies', label: 'Target companies' },
    { href: '/jobs/freelance', label: 'Freelance leads', count: 'newLeads' },
  ] },
  { group: 'Applications', icon: KanbanSquare, items: [
    { href: '/applications', label: 'Pipeline', also: ['/apply'] },
    { href: '/resume-studio', label: 'Resume studio' },
    { href: '/contacts', label: 'Contacts CRM', also: ['/recruiters'] },
    { href: '/inbox', label: 'Email & messages', count: 'replies', also: ['/email', '/messages'] },
    { href: '/templates', label: 'Templates' },
  ] },
  { group: 'Growth', icon: TrendingUp, items: [
    { href: '/learning', label: 'Learning & certs' },
    { href: '/interviews', label: 'Interview coach' },
    { href: '/reviews', label: 'Review & promotion' },
  ] },
  { group: 'Presence', icon: Globe2, items: [
    { href: '/portfolio', label: 'Portfolio & GitHub', also: ['/github'] },
    { href: '/brand', label: 'Personal brand' },
    { href: '/documents', label: 'Documents' },
  ] },
  { group: 'Business', icon: Briefcase, items: [
    { href: '/freelance', label: 'Freelance CRM' },
  ] },
  { group: 'AI & integrations', icon: Sparkles, items: [
    { href: '/assistant', label: 'AI assistant' },
    { href: '/approvals', label: 'Approvals', count: 'approvals' },
    { href: '/agents', label: 'Agent activity' },
    { href: '/ai-models', label: 'AI models' },
    { href: '/mcp', label: 'MCP manager' },
    { href: '/accounts', label: 'Accounts & capabilities' },
    { href: '/automation', label: 'Automation', also: ['/integrations'] },
  ] },
  { group: 'Reports', icon: BarChart3, items: [
    { href: '/analytics', label: 'Job search analytics' },
    { href: '/reports', label: 'Career reports' },
  ] },
  { group: 'Settings', icon: Settings2, items: [
    { href: '/settings', label: 'Privacy, data & backup' },
  ] },
];

/** Pages that open from another page. Ctrl K finds them by name. */
export const MORE: Array<NavItem & { tier?: number }> = [
  { href: '/matches', label: 'AI job matches' },
  { href: '/hiring-feed?add=1', label: 'Add a hiring post' },
  // Named after the person's own priority areas and home country (Career profile, Locations).
  { href: '/jobs/area-1', label: 'Priority area 1', tier: 1 },
  { href: '/jobs/area-2', label: 'Priority area 2', tier: 2 },
  { href: '/jobs/area-3', label: 'Priority area 3', tier: 3 },
  { href: '/jobs/remote-home', label: 'Remote home-country', tier: 4 },
  { href: '/jobs/other-home', label: 'Other home-country', tier: 5 },
  { href: '/jobs/international', label: 'International remote jobs' },
  { href: '/jobs/contract', label: 'Contract jobs' },
  { href: '/jobs/startup', label: 'Startup opportunities' },
  { href: '/apply', label: 'Applications in progress' },
  { href: '/messages', label: 'Write a message' },
  { href: '/email', label: 'Write an email' },
  { href: '/recruiters', label: 'Recruiters' },
  { href: '/portfolio?settings=github', label: 'GitHub settings' },
  { href: '/integrations', label: 'Job sources' },
];

/** A page label with the user's location names filled in. */
export function navLabel(i: NavItem & { tier?: number }, labels: Record<number, string>) {
  return i.tier ? `${labels[i.tier] ?? i.label} jobs` : i.label;
}

const under = (path: string, href: string) => path === href || path.startsWith(`${href}/`);
/** The one menu item a page belongs to: the most exact address wins, so /jobs/freelance is not also Job research. */
export function activeHref(path: string): string | null {
  const hits = NAV.flatMap((g) => g.items).flatMap((i) => [i.href, ...(i.also ?? [])].filter((h) => under(path, h)).map((h) => ({ href: i.href, len: h.length })));
  return hits.sort((a, b) => b.len - a.len)[0]?.href ?? null;
}

interface NavData { unread: number; approvals: number; newJobs: number; newLeads: number; replies: number; posts: number; nextScan: string | null }

/** Shows new notifications on the desktop, for the alerts the person wants there. */
function DesktopAlerts() {
  const since = useRef(new Date().toISOString());
  const qc = useQueryClient();
  const poll = useApi<{ fresh: any[]; unread: number; now: string }>(['notif-poll'], '/notifications/poll', { refetchInterval: 60_000 });
  useEffect(() => {
    const d = poll.data;
    if (!d) return;
    const fresh = d.fresh.filter((n) => n.createdAt > since.current);
    since.current = d.now;
    if (!fresh.length) return;
    // Something happened without you, for example a scan: the open lists and every page opened next read their data again.
    for (const key of ['nav', 'notifications', 'dashboard', 'briefing', 'jobs', 'approvals', 'inbox']) void qc.invalidateQueries({ queryKey: [key] });
    void qc.invalidateQueries({ type: 'inactive', refetchType: 'none' });
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const n of fresh.filter((n) => n.desktop).slice(0, 3)) new Notification(n.title, { body: n.body ?? '', tag: n._id });
    }
  }, [poll.data, qc]);
  return null;
}

/** Ctrl K: go to a page, or hand the words to the assistant. */
function Ask() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const router = useRouter();
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !isLocked()) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const labels = useLocationLabels();
  const pages = useMemo(() => [...NAV.flatMap((g) => g.items.map((i) => ({ href: i.href, label: i.label, group: g.group }))), ...MORE.map((i) => ({ href: i.href, label: navLabel(i, labels), group: 'More' }))], [labels]);
  const text = q.trim();
  const found = pages.filter((i) => i.label.toLowerCase().includes(text.toLowerCase())).slice(0, 30);
  const ask = text.length > 2 ? [{ href: `/assistant?q=${encodeURIComponent(text)}`, label: `Ask the assistant: ${text}`, group: 'Assistant' }] : [];
  const results = [...found, ...ask];
  const close = () => { setOpen(false); setQ(''); setAt(0); opener.current?.focus(); };
  const go = (href: string) => { router.push(href); setOpen(false); setQ(''); setAt(0); };
  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)} className="flex min-h-10 w-full items-center gap-2.5 rounded-btn border border-ink-4 bg-ink-2 px-3 text-left text-[13px] text-ink-text hover:border-ink-muted">
        <Sparkles className="size-4" aria-hidden /> <span className="flex-1">Ask CareerOS…</span> <kbd className="font-sans text-[11px] text-ink-muted">Ctrl K</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-ink/45 p-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <div role="dialog" aria-modal="true" aria-label="Ask or go to a page" className="mx-auto max-w-lg overflow-hidden rounded-card border border-line bg-panel text-text shadow-2xl">
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls="ask-results"
              aria-activedescendant={results[at] ? `ask-${at}` : undefined}
              aria-label="Go to a page or ask a question"
              placeholder="Go to a page, or ask a question…"
              className="h-13 w-full border-b border-line px-4 text-[15px] placeholder:text-muted focus:outline-none"
              value={q}
              onChange={(e) => { setQ(e.target.value); setAt(0); }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') close();
                if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(n + 1, results.length - 1)); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(n - 1, 0)); }
                if (e.key === 'Enter' && results[at]) go(results[at].href);
              }}
            />
            <ul id="ask-results" role="listbox" aria-label="Results" className="max-h-80 overflow-y-auto py-2">
              {results.map((r, i) => (
                <li key={r.href + i} id={`ask-${i}`} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onClick={() => go(r.href)} className={cn('flex cursor-pointer items-center justify-between gap-3 px-4 py-2 text-sm', i === at && 'bg-brand-soft')}>
                  <span className="min-w-0 truncate font-medium">{r.label}</span><span className="shrink-0 text-xs text-muted">{r.group}</span>
                </li>
              ))}
              {!results.length && <li className="px-4 py-3 text-sm text-muted">No page with that name.</li>}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

function when(d: string) {
  const day = calendarDay(d, timeZone());
  const name = day === localDay() ? 'Today' : day === localDay(1) ? 'Tomorrow' : fmtDate(d);
  return `${name} · ${fmtTime(d)}`;
}

function Sidebar({ me, onClose }: { me: Me; onClose: () => void }) {
  const path = usePathname();
  const router = useRouter();
  const nav = useApi<NavData>(['nav'], '/home/nav', { refetchInterval: 60_000 });
  const ai = useApi<{ ready: boolean; code: string; text: string }>(['ai-health'], '/ai/health', { refetchInterval: 120_000 });
  const active = activeHref(path);
  const d = nav.data;
  const n = (k?: Count) => (k && d ? d[k] : 0);
  const show = (x: number) => (x > 99 ? '99+' : x);
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.push('/login');
  };
  return (
    <div className="on-ink flex min-h-full flex-col gap-4.5 px-3.5 py-5 text-ink-text">
      <div className="flex items-center justify-between">
        <Link href="/dashboard" className="flex items-center gap-2.5 px-2 py-1">
          <span className="grid size-8 place-items-center rounded-[9px] bg-brand"><Box className="size-4.5 text-white" strokeWidth={2.2} aria-hidden /></span>
          <span className="flex flex-col"><span className="font-head text-base font-bold leading-tight text-white">CareerOS</span><span className="text-[11px] text-ink-muted">Personal career workspace</span></span>
        </Link>
        <button type="button" aria-label="Close menu" className="rounded-lg p-2 hover:bg-ink-3 lg:hidden" onClick={onClose}><X className="size-5" /></button>
      </div>
      <Ask />
      <nav aria-label="Main" className="flex flex-col gap-0.5">
        {NAV.map((g) => {
          const open = g.items.some((i) => i.href === active);
          const total = g.items.reduce((s, i) => s + (i.count === 'unread' ? 0 : n(i.count)), 0);
          return (
            <div key={g.group} className="flex flex-col">
              <Link href={g.items[0].href} aria-expanded={open} className={cn('flex min-h-9.5 items-center gap-3 rounded-[9px] px-2.5 text-sm font-semibold hover:bg-ink-3 hover:text-white', open && 'bg-ink-3 text-white')}>
                <g.icon className="size-4.5" strokeWidth={1.8} aria-hidden /> <span className="flex-1">{g.group}</span>
                {!open && total > 0 && <span className="grid h-5 min-w-5.5 place-items-center rounded-full bg-brand px-1.5 text-[11px] font-bold text-white">{show(total)}</span>}
              </Link>
              {open && (
                <div className="flex flex-col gap-px pb-2 pt-1">
                  {g.items.map((i) => (
                    <Link key={i.href} href={i.href} aria-current={i.href === active ? 'page' : undefined} className={cn('flex min-h-8.5 items-center gap-2.5 rounded-lg pl-10 pr-2.5 text-[13px] font-medium hover:bg-ink-4 hover:text-white', i.href === active && 'bg-ink-4 text-white')}>
                      <span className="flex-1">{i.label}</span>
                      {n(i.count) > 0 && <span className="text-[11px] font-bold text-[#7FD3BF]">{show(n(i.count))}</span>}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col gap-3">
        {ai.data && !ai.data.ready && (
          <Link href="/ai-models" title={`${ai.data.text} Rules and templates do the work.`} className="px-2 text-xs text-ink-muted underline-offset-2 hover:text-white hover:underline">{ai.data.code === 'quota' || ai.data.code === 'budget' ? 'AI waits for new requests' : 'AI offline mode'}</Link>
        )}
        {!!d?.approvals && (
          <Link href="/approvals" className="flex items-center gap-2.5 rounded-xl border border-[#4A3B1C] bg-[#2A2418] px-3.5 py-3">
            <span className="flex-1"><span className="block text-[13px] font-semibold text-white">{d.approvals} {d.approvals === 1 ? 'action' : 'actions'} waiting for you</span><span className="mt-0.5 block text-xs text-[#D9C9A8]">Nothing is sent until you approve</span></span>
            <span aria-hidden className="text-[#F2C77B]">→</span>
          </Link>
        )}
        <Link href="/automation" className="block rounded-xl bg-ink-2 px-3.5 py-3 hover:bg-ink-3">
          <span className="block text-xs text-ink-muted">Next daily scan</span>
          <span className="mt-0.5 block text-sm font-semibold text-white">{!d ? '…' : d.nextScan ? when(d.nextScan) : 'Switched off'}</span>
        </Link>
        <div className="flex items-center gap-1">
          <Link href="/settings" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-ink-3">
            <span aria-hidden className="grid size-8.5 shrink-0 place-items-center rounded-full bg-brand-soft text-[13px] font-bold text-brand-2">{me.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
            <span className="flex min-w-0 flex-col"><span className="truncate text-sm font-semibold text-white">{me.name}</span><span className="truncate text-xs text-ink-muted" title={me.email}>Local workspace · private</span></span>
          </Link>
          {me.lockAfterMinutes && <button type="button" aria-label="Lock now" title="Lock now" onClick={lockNow} className="rounded-lg p-2 hover:bg-ink-3 hover:text-white"><LockKeyhole className="size-4" /></button>}
          <button type="button" aria-label="Sign out" title="Sign out" onClick={logout} className="rounded-lg p-2 hover:bg-ink-3 hover:text-white"><LogOut className="size-4" /></button>
        </div>
      </div>
    </div>
  );
}

interface Me { name: string; email: string; timeZone: string; lockAfterMinutes: number | null; locked: boolean }

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [mobile, setMobile] = useState(false);
  const me = useApi<Me>(['me'], '/auth/me');
  const locked = useLocked();
  /** A page that was open when the lock came stays below it. A browser that starts locked loads nothing. */
  const opened = useRef(false);
  const startsLocked = !!me.data?.locked;
  useEffect(() => {
    if (startsLocked) setLocked(true);
  }, [startsLocked]);
  // Opened from another tab: ask again who is signed in, so this one opens too.
  const wasLocked = useRef(false);
  const qc = useQueryClient();
  useEffect(() => {
    if (wasLocked.current && !locked) void qc.invalidateQueries({ queryKey: ['me'] });
    wasLocked.current = locked;
  }, [locked, qc]);
  // Before any page renders, so every date on it is in the person's own time zone.
  setTimeZone(me.data?.timeZone);
  useEffect(() => {
    setMobile(false);
  }, [path]);
  useEffect(() => {
    if (!mobile) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && setMobile(false);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [mobile]);
  if (me.isLoading) return <div className="grid min-h-screen place-items-center text-sm text-muted">Loading CareerOS…</div>;
  if (me.isError || !me.data) return <div className="grid min-h-screen place-items-center text-sm text-muted">Redirecting to sign in…</div>;
  const shut = locked || (startsLocked && !opened.current);
  if (shut && !opened.current) return <LockScreen name={me.data.name} />;
  opened.current = true;
  return (
    <>
    {shut && <LockScreen name={me.data.name} />}
    <div inert={shut} className="flex min-h-screen flex-col lg:flex-row">
      <IdleWatch minutes={me.data.lockAfterMinutes} />
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-btn focus:bg-panel focus:px-4 focus:py-2 focus:text-sm focus:font-semibold">Skip to content</a>
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 bg-ink px-4 text-white lg:hidden">
        <button type="button" aria-label="Open menu" aria-expanded={mobile} className="rounded-lg p-2 hover:bg-ink-3" onClick={() => setMobile(true)}><Menu className="size-5" /></button>
        <Link href="/dashboard" className="font-head text-base font-bold">CareerOS</Link>
      </header>
      <aside className={cn('fixed inset-y-0 left-0 z-40 w-62 shrink-0 overflow-y-auto bg-ink transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0', mobile ? 'translate-x-0' : 'invisible -translate-x-full lg:visible')}>
        <Sidebar me={me.data} onClose={() => setMobile(false)} />
      </aside>
      {mobile && <div className="fixed inset-0 z-30 bg-ink/50 lg:hidden" onClick={() => setMobile(false)} />}
      <DesktopAlerts />
      <main id="content" className="w-full min-w-0 max-w-[1240px] flex-1 px-4 pb-12 pt-6 md:px-9 md:pt-7"><LoadTrouble />{children}</main>
    </div>
    </>
  );
}
