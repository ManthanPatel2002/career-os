'use client';

import { Bot, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { KnowledgeTab } from '@/components/assistant-knowledge';
import { FollowUpCards } from '@/components/follow-up-cards';
import { Badge, Button, Card, ErrorBox, Loading, Notice, PageHeader, Textarea, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const SUGGESTIONS = ['Which applications need a follow-up? Draft them for me.', 'How should I prepare for my next interview?', 'Which skills should I learn next, based on the jobs I match?', 'What are my best job matches?', 'Summarise my achievements this quarter.', 'Which freelance leads are worth replying to?', 'How is my job search going this month?'];

/** Minimal, safe markdown: bold, bullets, line breaks. Text is never injected as HTML. */
function Inline({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((p, k) => (p.startsWith('**') && p.endsWith('**') && p.length > 4 ? <b key={k}>{p.slice(2, -2)}</b> : <span key={k}>{p}</span>))}</>;
}

/** Minimal, safe markdown (bold, bullets, headings). Text is rendered as React text, never as HTML. */
function Md({ text }: { text: string }) {
  return (
    <div className="space-y-1 text-sm leading-relaxed">
      {text.split('\n').map((line, i) => {
        const bullet = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
        if (bullet) return <div key={i} className="flex gap-2 pl-1"><span className="text-brand-2">•</span><span><Inline text={bullet[1]} /></span></div>;
        const h = line.match(/^#{1,4}\s+(.*)$/);
        if (h) return <p key={i} className="pt-1 font-semibold text-text"><Inline text={h[1]} /></p>;
        return line.trim() ? <p key={i}><Inline text={line} /></p> : <div key={i} className="h-1" />;
      })}
    </div>
  );
}

/** What a question sends, and to whom. */
function Sharing({ onKnowledge }: { onKnowledge: () => void }) {
  const q = useApi<any>(['sharing'], '/agents/sharing');
  const d = q.data;
  const why: Record<string, string> = { off: 'Switched off', no_consent: 'Not allowed to see your data', not_set_up: 'None set up' };
  const row = (label: string, value: React.ReactNode) => <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-t border-line-soft py-2.5 text-[13px]"><dt>{label}</dt><dd className="min-w-0 text-right font-medium">{value}</dd></div>;
  return (
    <Card title="What this conversation shares">
      {q.isError ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : !d ? <Loading rows={3} /> : (
        <>
          <dl>
            {row('AI model', d.model ? <>{d.model.label}<span className="block text-xs font-normal text-muted">{d.model.local ? 'On this computer' : 'Online service'}</span></> : <>{why[d.reason]}<span className="block text-xs font-normal text-muted">{d.why ?? ''} Answers come from rules.</span></>)}
            {row('Sent to it', d.model ? 'Your question, confirmed profile facts, counts and up to six short excerpts' : 'Nothing')}
            {row('Resume or documents', !d.model ? 'Not sent' : d.documents ? 'Short excerpts only, never a file' : 'Not sent')}
            {d.model && row('Name, email and phone', 'Hidden')}
            {d.model && row('Your pay', d.hidePrivate ? 'Hidden' : 'Sent when a text has it')}
          </dl>
          <div className="mt-1 flex flex-col items-start gap-1.5 border-t border-line-soft pt-3 text-[13px] font-semibold text-brand-2"><Link href="/settings?tab=ai" className="hover:underline">Change AI privacy settings</Link><button type="button" onClick={onKnowledge} className="hover:underline">Choose what it can look up</button></div>
        </>
      )}
    </Card>
  );
}

const seconds = (ms: number) => (ms < 950 ? 'under a second' : `${(ms / 1000).toFixed(1)} s`);

function Answer({ m, agent }: { m: any; agent: (k: string) => any }) {
  const cited = (m.sources ?? []).filter((s: any) => s.cited);
  return (
    <div className={cn('min-w-0', m.pending && 'animate-pulse text-muted')}>
      {m.agents?.length > 0 && (
        <p className="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          Used: {m.agents.map((a: string) => <Badge key={a}>{agent(a)?.name ?? a}</Badge>)}
          <span>· read-only tools{m.used?.ms != null ? ` · ${seconds(m.used.ms)}` : ''} · {m.providerId === 'offline' || !m.providerId ? 'without AI' : m.providerId}</span>
        </p>
      )}
      <Md text={m.content} />
      {m.warnings?.length > 0 && <div className="mt-2"><Notice tone="amber">{m.warnings.map((w: string) => <p key={w}>{w}</p>)}</Notice></div>}
      {m.followUps?.length > 0 && <FollowUpCards people={m.followUps} />}
      {m.sources?.length > 0 && (
        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer">Sources: {cited.length ? cited.map((s: any) => s.title).join(', ') : `${plural(m.sources.length, 'record')} looked at`}{cited.length > 0 && m.sources.length > cited.length ? `. ${m.sources.length} looked at` : ''}</summary>
          <ul className="mt-1.5 space-y-1.5">{[...m.sources].sort((a: any, b: any) => Number(!!b.cited) - Number(!!a.cited)).map((s: any) => <li key={s.ref}><b>[{s.ref}]</b> {s.href ? <Link href={s.href} className="text-brand-2 hover:underline">{s.title}</Link> : s.title}<div className="line-clamp-2">{s.snippet}</div></li>)}</ul>
        </details>
      )}
      {m.agents?.length > 0 && <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">{m.agents.map((k: string) => agent(k)?.page).filter(Boolean).map((a: any) => <Link key={a.href} href={a.href} className="text-xs font-semibold text-brand-2 hover:underline">{a.label} →</Link>)}</div>}
    </div>
  );
}

function Chat({ ask, fresh, onKnowledge }: { ask: string | null; fresh: number; onKnowledge: () => void }) {
  const convs = useApi<any[]>(['conversations'], '/agents/conversations');
  const agents = useApi<any[]>(['agents'], '/agents');
  const [cid, setCid] = useState<string | null>(null);
  const conv = useApi<any>(['conversation', cid], cid ? `/agents/conversations/${cid}` : null);
  const [msgs, setMsgs] = useState<any[]>([]);
  const [input, setInput] = useState('');
  const agent = (k: string) => agents.data?.find((a) => a.key === k);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The answer on the screen is the same as the stored one, and may hold drafts that are being written.
    if (conv.data && conv.data._id === cid) setMsgs((m) => (m.length === conv.data.messages.length || m.some((x) => x.pending) ? m : conv.data.messages));
  }, [conv.data, cid]);
  useEffect(() => {
    if (msgs.length) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [msgs]);
  /** Which conversation is on the screen: an answer that comes after another one was opened stays in its own. */
  const shown = useRef(0);
  const open = (id: string | null) => { shown.current++; setCid(id); setMsgs([]); };
  const send = useAction(({ message }: { message: string; at: number }) => api('/agents/chat', { body: { conversationId: cid, message } }), {
    invalidate: [['conversations'], ['conversation'], ['agent-runs'], ['agents'], ['kb']],
    onSuccess: (r: any, v) => {
      if (v.at !== shown.current) return;
      setCid(r.conversationId);
      setMsgs((m) => [...m.filter((x) => !x.pending), { role: 'assistant', content: r.answer, sources: r.sources, agents: r.agents, providerId: r.providerId, warnings: r.warnings, used: r.used, followUps: r.followUps }]);
    },
  });
  const remove = useAction((id: string) => api(`/agents/conversations/${id}`, { method: 'DELETE' }), { invalidate: [['conversations']], success: 'Conversation deleted', onSuccess: (_r, id) => { if (id === cid) open(null); } });
  const submit = (text = input) => {
    if (!text.trim() || send.isPending) return;
    setMsgs((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: 'Thinking…', pending: true }]);
    setInput('');
    // A question that could not be answered goes back into the field.
    const at = shown.current;
    send.mutate({ message: text, at }, { onError: () => { if (at === shown.current) setMsgs((m) => m.slice(0, -2)); setInput((x) => x || text); } });
  };
  // A question typed in Ctrl K is asked once, in a new conversation.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!ask || asked.current === ask) return;
    asked.current = ask;
    window.history.replaceState(null, '', '/assistant');
    submit(ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  useEffect(() => {
    if (fresh) open(null);
  }, [fresh]);
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
      <section aria-label="Conversation" className="flex min-h-[60vh] min-w-0 flex-col rounded-card border border-line bg-panel">
        <div className="flex-1 space-y-5 p-4 sm:p-5" aria-live="polite">
          {!msgs.length && (cid && !conv.data ? <Loading rows={4} /> : (
            <div className="mx-auto max-w-md py-12 text-center">
              <Bot className="mx-auto mb-3 size-8 text-brand" aria-hidden />
              <p className="font-semibold">What do you want to know?</p>
              <p className="mt-1 text-sm text-muted">Answers come from your own records, with their sources. Choose a question from “Try asking” or write your own.</p>
            </div>
          ))}
          {msgs.map((m, i) => (m.role === 'user' ? <p key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-ink px-4 py-2.5 text-sm text-white">{m.content}</p> : <Answer key={i} m={m} agent={agent} />))}
          <div ref={endRef} />
        </div>
        <form className="sticky bottom-0 rounded-b-card border-t border-line bg-panel p-3 sm:p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="flex items-end gap-2">
            <Textarea rows={1} aria-label="Ask CareerOS" className="max-h-40 min-h-10 flex-1" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} placeholder="Ask anything about your career…" />
            <Button type="submit" variant="primary" loading={send.isPending} disabled={!input.trim()}>Ask</Button>
          </div>
        </form>
      </section>
      <div className="space-y-5">
        <Card title="Try asking"><ul className="space-y-2">{SUGGESTIONS.map((s) => <li key={s}><button type="button" disabled={send.isPending} onClick={() => submit(s)} className="w-full rounded-btn border border-line px-3 py-2 text-left text-[13px] font-medium hover:border-brand/50 hover:bg-panel-2 disabled:opacity-50">{s}</button></li>)}</ul></Card>
        <Sharing onKnowledge={onKnowledge} />
        <Card title="Earlier conversations">
          {convs.isError ? <ErrorBox error={convs.error} retry={() => convs.refetch()} /> : !convs.data?.length ? <p className="text-sm text-muted">None yet.</p> : (
            <ul className="-mx-2 max-h-80 space-y-0.5 overflow-y-auto text-[13px]">
              {convs.data.map((c) => (
                <li key={c._id} className="flex items-center gap-1">
                  <button type="button" aria-current={cid === c._id ? 'true' : undefined} onClick={() => c._id !== cid && open(c._id)} className={cn('min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left', cid === c._id ? 'bg-brand-soft text-brand-2' : 'hover:bg-panel-2')} title={c.title}><span className="block truncate font-medium">{c.title}</span><span className="block text-[11px] text-muted">{ago(c.updatedAt)}</span></button>
                  <button type="button" aria-label={`Delete conversation: ${c.title}`} className="rounded-lg p-2 text-muted hover:text-accent" onClick={() => confirm('Delete this conversation?') && remove.mutate(c._id)}><Trash2 className="size-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Assistant() {
  const params = useSearchParams();
  const router = useRouter();
  const wanted = params.get('tab');
  const [knowledge, setKnowledge] = useState(wanted === 'knowledge');
  const [fresh, setFresh] = useState(0);
  // Both had their own tab here before they got a page.
  const moved = wanted === 'agents' || wanted === 'activity';
  useEffect(() => {
    if (moved) router.replace('/agents');
    else setKnowledge(wanted === 'knowledge');
  }, [moved, router, wanted]);
  const show = (k: boolean) => { setKnowledge(k); window.history.replaceState(null, '', k ? '/assistant?tab=knowledge' : '/assistant'); };
  return (
    <>
      {knowledge
        ? <PageHeader eyebrow={<button type="button" onClick={() => show(false)} className="text-[13px] font-semibold text-brand-2 hover:underline">← Back to the assistant</button>} title="What the assistant can look up" subtitle="Choose the records its answers may use, and try what it would find." />
        : <PageHeader title="AI assistant" subtitle="Ask about your career in plain words. It uses only the agents a request needs, and nothing is sent to anyone without your approval." actions={<Button onClick={() => setFresh((n) => n + 1)}>New conversation</Button>} />}
      <div className={knowledge ? 'hidden' : ''}><Chat ask={params.get('q')} fresh={fresh} onKnowledge={() => show(true)} /></div>
      {knowledge && <KnowledgeTab />}
    </>
  );
}

export default function AssistantPage() {
  return <Suspense fallback={<Loading rows={6} />}><Assistant /></Suspense>;
}
