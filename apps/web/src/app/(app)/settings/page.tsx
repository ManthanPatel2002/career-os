'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AlertChoices } from '@/components/alert-choices';
import { McpTokensTab } from '@/components/mcp-tokens';
import { BackupAndRestore } from '@/components/settings-backup';
import { History, MatchScore, TimeZone } from '@/components/settings-more';
import { AiPrivacy, DeleteEverything, ExportAndRetention, Security } from '@/components/settings-privacy';
import { ErrorBox, Loading, PageHeader, cn } from '@/components/ui';
import { useApi } from '@/lib/hooks';

/** The first four stand below each other on one page. The others open in their place. */
const MAIN = [['ai', 'AI & privacy'], ['security', 'Security'], ['data', 'Export & retention'], ['backup', 'Backup & restore']] as const;
const MORE = [['notifications', 'Notifications'], ['general', 'Time zone'], ['matching', 'Match score'], ['mcp', 'Access tokens'], ['history', 'Change history']] as const;
type Section = (typeof MAIN)[number][0] | (typeof MORE)[number][0];
const known = (t: string | null): t is Section => [...MAIN, ...MORE].some(([k]) => k === t);

function SettingsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const wanted = params.get('tab');
  const [at, setAt] = useState<Section>(known(wanted) ? wanted : 'ai');
  const s = useApi<any>(['settings'], '/settings');
  const main = MAIN.some(([k]) => k === at);
  useEffect(() => {
    if (wanted === 'services') return router.replace('/ai-models');
    if (wanted !== 'integrations') return;
    const g = params.get('gmail');
    if (g === 'connected') toast.success('Gmail connected');
    else if (g) toast.error(`Gmail connection failed: ${g}`);
    router.replace('/accounts?open=gmail');
  }, [params, router, wanted]);
  // A link such as "Backup & restore" from a notification.
  useEffect(() => {
    if (known(wanted)) setAt(wanted);
  }, [wanted]);
  const ready = !!s.data;
  useEffect(() => {
    if (!ready || !main || (at === 'ai' && window.scrollY === 0)) return;
    document.getElementById(`section-${at}`)?.scrollIntoView({ block: 'start' });
  }, [at, main, ready]);
  const go = (k: Section) => {
    // The same choice again: the page may have been scrolled since.
    if (k === at) document.getElementById(`section-${k}`)?.scrollIntoView({ block: 'start' });
    setAt(k);
    window.history.replaceState(null, '', `/settings?tab=${k}`);
  };
  const item = (k: Section, label: string) => (
    <li key={k}><button type="button" aria-current={at === k ? 'true' : undefined} onClick={() => go(k)} className={cn('min-h-9 w-full whitespace-nowrap rounded-lg px-3 text-left text-[13px] font-medium', at === k ? 'bg-brand-soft font-semibold text-brand-2' : 'hover:bg-panel-2')}>{label}</button></li>
  );
  const part = (k: Section, body: React.ReactNode) => <div id={`section-${k}`} className="scroll-mt-18 lg:scroll-mt-6">{body}</div>;
  return (
    <>
      <PageHeader title="Settings" subtitle="Your career data stays on this computer unless you choose otherwise." />
      <div className="grid items-start gap-5 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Settings" className="rounded-card border border-line bg-panel p-2 lg:sticky lg:top-6">
          <ul className="grid grid-cols-2 gap-0.5 sm:grid-cols-3 lg:grid-cols-1">
            {MAIN.map(([k, l]) => item(k, l))}
            <li><Link href="/ai-models" className="flex min-h-9 items-center rounded-lg px-3 text-[13px] font-medium hover:bg-panel-2">AI models</Link></li>
            <li><Link href="/automation" className="flex min-h-9 items-center rounded-lg px-3 text-[13px] font-medium hover:bg-panel-2">Automation</Link></li>
            {MORE.map(([k, l]) => item(k, l))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-5">
          {s.isError ? <ErrorBox error={s.error} retry={() => s.refetch()} /> : !s.data ? <Loading rows={8} /> : main ? (
            <>
              {part('ai', <AiPrivacy />)}
              {part('security', <Security />)}
              {part('data', <ExportAndRetention />)}
              {part('backup', <BackupAndRestore />)}
              <DeleteEverything />
            </>
          ) : at === 'notifications' ? <AlertChoices title="Notifications" /> : at === 'general' ? <TimeZone /> : at === 'matching' ? <MatchScore s={s.data} /> : at === 'mcp' ? <McpTokensTab /> : <History />}
        </div>
      </div>
    </>
  );
}

export default function Settings() {
  return <Suspense fallback={<Loading />}><SettingsInner /></Suspense>;
}
