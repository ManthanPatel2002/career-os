'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  Building2,
  CalendarClock,
  ChevronDown,
  Cog,
  Contact,
  FileText,
  Flag,
  GraduationCap,
  FolderGit2,
  Network,
  Rocket,
  ShieldCheck,
  Globe2,
  Handshake,
  LayoutDashboard,
  Megaphone,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Mic,
  NotebookPen,
  Plug,
  Search,
  Sparkles,
  Target,
  ClipboardCheck,
  MessageSquareText,
  KanbanSquare,
  KeyRound,
  User,
  Users,
  Workflow,
  GitBranch,
  Radar,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { ago, setTimeZone } from '@/lib/constants';
import { useApi, useLocationLabels } from '@/lib/hooks';
import { Badge, cn, Input } from './ui';

/** Workspaces. Only built pages are listed; each keeps the address it had before. */
export const NAV = [
  { group: 'Home', items: [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  ] },
  { group: 'Career', items: [
    { href: '/profile', label: 'Career Profile', icon: User },
    { href: '/evidence', label: 'Evidence Vault', icon: BadgeCheck },
  ] },
  { group: 'Opportunities', items: [
    { href: '/jobs', label: 'Job Research', icon: Search },
    { href: '/matches', label: 'AI Job Matches', icon: Target },
    { href: '/companies', label: 'Target Companies', icon: Building2 },
    { href: '/hiring-posts', label: 'LinkedIn Hiring Posts', icon: Megaphone },
    // Location sections are named after the user's own priority areas and home country (Career Profile → Locations).
    { href: '/jobs/area-1', label: 'Priority area 1 Jobs', icon: MapPin, tier: 1 },
    { href: '/jobs/area-2', label: 'Priority area 2 Jobs', icon: MapPin, tier: 2 },
    { href: '/jobs/area-3', label: 'Priority area 3 Jobs', icon: MapPin, tier: 3 },
    { href: '/jobs/remote-home', label: 'Remote home-country Jobs', icon: Globe2, tier: 4 },
    { href: '/jobs/other-home', label: 'Other home-country Jobs', icon: Globe2, tier: 5 },
    { href: '/jobs/international', label: 'International Remote', icon: Globe2 },
    { href: '/jobs/contract', label: 'Contract Jobs', icon: Briefcase },
    { href: '/jobs/startup', label: 'Startup Opportunities', icon: Rocket },
  ] },
  { group: 'Applications', items: [
    { href: '/applications', label: 'Applications', icon: CalendarClock },
    { href: '/apply', label: 'Application Assistant', icon: ClipboardCheck },
    { href: '/resume-studio', label: 'Resume Studio', icon: FileText },
    { href: '/contacts', label: 'Contacts', icon: Contact },
    { href: '/recruiters', label: 'Recruiter CRM', icon: Users },
    { href: '/messages', label: 'Message Generator', icon: MessageSquareText },
    { href: '/email', label: 'Email Center', icon: Mail },
  ] },
  { group: 'Professional Presence', items: [
    { href: '/github', label: 'GitHub', icon: GitBranch },
    { href: '/portfolio', label: 'Portfolio', icon: FolderGit2 },
  ] },
  { group: 'Growth', items: [
    { href: '/goals', label: 'Goals', icon: Flag },
    { href: '/skills', label: 'Skill Gap Analysis', icon: Radar },
    { href: '/learning', label: 'Learning', icon: GraduationCap },
    { href: '/interviews', label: 'Interview Prep', icon: Mic },
    { href: '/journal', label: 'Work Journal', icon: NotebookPen },
  ] },
  { group: 'Business', items: [
    { href: '/jobs/freelance', label: 'Freelance Projects', icon: Handshake },
    { href: '/freelance', label: 'Freelance Work', icon: KanbanSquare },
  ] },
  { group: 'AI and Integrations', items: [
    { href: '/assistant', label: 'Career AI Assistant', icon: Bot },
    { href: '/approvals', label: 'Approvals', icon: ShieldCheck },
    { href: '/integrations', label: 'Job Sources', icon: Plug },
    { href: '/accounts', label: 'Accounts & Integrations', icon: KeyRound },
    { href: '/mcp', label: 'MCP Manager', icon: Network },
  ] },
  { group: 'Reports', items: [
    { href: '/analytics', label: 'Analytics & Reports', icon: BarChart3 },
  ] },
  { group: 'Settings', items: [
    { href: '/automation', label: 'Automation', icon: Workflow },
    { href: '/settings', label: 'Settings', icon: Cog },
  ] },
];
const ALL = NAV.flatMap((g) => g.items);

type NavItem = (typeof ALL)[number] & { tier?: number };
/** A nav label with the user's location names filled in. */
export function navLabel(i: NavItem, labels: Record<number, string>) {
  return i.tier && labels[i.tier] ? `${labels[i.tier]} Jobs` : i.label;
}

function isActive(path: string, href: string) {
  if (href === '/jobs') return path === '/jobs';
  return path === href || path.startsWith(`${href}/`);
}

function Notifications() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const since = useRef(new Date().toISOString());
  const poll = useApi<{ fresh: any[]; unread: number; now: string }>(['notif-poll'], '/notifications/poll', { refetchInterval: 60_000 });
  const list = useApi<any>(['notifications'], open ? '/notifications?limit=15' : null);
  useEffect(() => {
    const d = poll.data;
    if (!d) return;
    const fresh = d.fresh.filter((n) => n.createdAt > since.current);
    since.current = d.now;
    if (fresh.length && typeof Notification !== 'undefined' && Notification.permission === 'granted' && localStorage.getItem('cos_browser_notif') === '1') {
      for (const n of fresh.slice(0, 3)) new Notification(n.title, { body: n.body ?? '', tag: n._id });
    }
  }, [poll.data]);
  const markAll = async () => {
    await api('/notifications/read-all', { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['notif-poll'] });
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  return (
    <div className="relative">
      <button aria-label="Notifications" onClick={() => setOpen((o) => !o)} className="relative rounded-lg p-2 text-muted hover:bg-panel-2 hover:text-text">
        <Bell className="size-5" />
        {!!poll.data?.unread && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">{poll.data.unread > 99 ? '99+' : poll.data.unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-96 rounded-xl border border-line bg-panel shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-3 py-2 text-sm">
            <span className="font-semibold">Notifications</span>
            <button className="text-xs text-brand-2 hover:underline" onClick={markAll}>
              Mark all read
            </button>
          </div>
          <div className="max-h-96 overflow-y-auto">
            {list.data?.items?.length ? (
              list.data.items.map((n: any) => (
                <Link key={n._id} href={n.link ?? '#'} onClick={() => { setOpen(false); api(`/notifications/${n._id}/read`, { method: 'POST' }).then(() => qc.invalidateQueries({ queryKey: ['notif-poll'] })); }} className={cn('block border-b border-line/60 px-3 py-2 hover:bg-panel-2', !n.readAt && 'bg-brand/5')}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{n.title}</span>
                    <span className="shrink-0 text-[11px] text-muted">{ago(n.createdAt)}</span>
                  </div>
                  {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.body}</p>}
                </Link>
              ))
            ) : (
              <p className="p-4 text-center text-sm text-muted">{list.isLoading ? 'Loading…' : 'No notifications yet.'}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const router = useRouter();
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const labels = useLocationLabels();
  const results = useMemo(() => ALL.map((i) => ({ ...i, label: navLabel(i, labels) })).filter((i) => i.label.toLowerCase().includes(q.toLowerCase())), [q, labels]);
  return (
    <>
      <button onClick={() => setOpen(true)} className="hidden h-9 w-64 items-center gap-2 rounded-lg border border-line bg-panel-2 px-3 text-sm text-muted hover:border-brand/40 md:flex">
        <Search className="size-4" /> Jump to… <kbd className="ml-auto rounded border border-line px-1 text-[10px]">Ctrl K</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/60 p-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="mx-auto max-w-md rounded-xl border border-line bg-panel shadow-2xl">
            <div className="p-2">
              <Input
                autoFocus
                placeholder="Go to page…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results[0]) {
                    router.push(results[0].href);
                    setOpen(false);
                    setQ('');
                  }
                }}
              />
            </div>
            <div className="max-h-80 overflow-y-auto pb-2">
              {results.map((r) => (
                <button key={r.href} onClick={() => { router.push(r.href); setOpen(false); setQ(''); }} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-panel-2">
                  <r.icon className="size-4 text-muted" /> {r.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [mobile, setMobile] = useState(false);
  // Closed workspaces are remembered in this browser; everything is open to start with.
  const [closed, setClosed] = useState<string[]>([]);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem('cos_nav_closed') ?? '[]');
      if (Array.isArray(v)) setClosed(v);
    } catch {
      /* unreadable setting: keep all open */
    }
  }, []);
  const toggleGroup = (g: string) => {
    const next = closed.includes(g) ? closed.filter((x) => x !== g) : [...closed, g];
    setClosed(next);
    localStorage.setItem('cos_nav_closed', JSON.stringify(next));
  };
  const me = useApi<{ name: string; email: string; timeZone: string }>(['me'], '/auth/me');
  // Before any page renders, so every date on it is in the person's own time zone.
  setTimeZone(me.data?.timeZone);
  const health = useApi<any>(['health'], '/health', { refetchInterval: 120_000 });
  const labels = useLocationLabels();
  useEffect(() => {
    setMobile(false);
  }, [path]);
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.push('/login');
  };
  if (me.isLoading) return <div className="grid min-h-screen place-items-center text-sm text-muted">Loading CareerOS…</div>;
  if (me.isError) return <div className="grid min-h-screen place-items-center text-sm text-muted">Redirecting to sign in…</div>;
  return (
    <div className="flex min-h-screen">
      <aside className={cn('fixed inset-y-0 left-0 z-40 w-64 shrink-0 overflow-y-auto border-r border-line bg-panel px-3 pb-6 transition-transform lg:static lg:translate-x-0', mobile ? 'translate-x-0' : '-translate-x-full')}>
        <Link href="/dashboard" className="flex items-center gap-2 px-2 py-4">
          <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-brand to-accent">
            <Sparkles className="size-4 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight">CareerOS</div>
            <div className="text-[11px] text-muted">AI Job Researcher</div>
          </div>
        </Link>
        <nav aria-label="Main">
          {NAV.map((g) => {
            const open = !closed.includes(g.group);
            const id = `nav-${g.group.toLowerCase().replace(/\s+/g, '-')}`;
            return (
              <div key={g.group} className="mt-2">
                <button type="button" aria-expanded={open} aria-controls={id} onClick={() => toggleGroup(g.group)} className={cn('flex w-full items-center justify-between rounded px-2 py-1 text-[11px] font-semibold uppercase tracking-wider hover:text-text', !open && g.items.some((i) => isActive(path, i.href)) ? 'text-brand-2' : 'text-muted')}>
                  {g.group} <ChevronDown className={cn('size-3.5 transition-transform', !open && '-rotate-90')} aria-hidden />
                </button>
                <div id={id} hidden={!open}>
                  {g.items.map((i) => (
                    <Link key={i.href} href={i.href} aria-current={isActive(path, i.href) ? 'page' : undefined} className={cn('flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm', isActive(path, i.href) ? 'bg-brand/15 text-brand-2' : 'text-muted hover:bg-panel-2 hover:text-text')}>
                      <i.icon className="size-4" /> {navLabel(i, labels)}
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
      </aside>
      {mobile && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setMobile(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/80 px-4 backdrop-blur">
          <button aria-label="Open menu" className="rounded-lg p-2 text-muted hover:bg-panel-2 lg:hidden" onClick={() => setMobile(true)}>
            <Menu className="size-5" />
          </button>
          <CommandPalette />
          <div className="ml-auto flex items-center gap-2">
            {health.data && health.data.checks.ollama !== 'up' && (
              <Link href="/settings?tab=ai">
                <Badge tone="amber" title="No local model running: AI features use deterministic/template mode">
                  AI offline mode
                </Badge>
              </Link>
            )}
            <Notifications />
            <div className="hidden text-right text-xs sm:block">
              <div className="font-medium">{me.data?.name}</div>
              <div className="text-muted">{me.data?.email}</div>
            </div>
            <button aria-label="Sign out" title="Sign out" onClick={logout} className="rounded-lg p-2 text-muted hover:bg-panel-2 hover:text-accent">
              <LogOut className="size-4" />
            </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-6">{children}</main>
      </div>
    </div>
  );
}
