'use client';

import { Bot, Plus, Send, Trash2, User } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, Notice, PageHeader, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { ago } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const SUGGESTIONS = ['What are my best job matches in my priority area?', 'Which skills should I learn next based on the jobs I match?', 'Which applications need a follow-up?', 'How should I prepare for a NestJS interview?', 'Summarise my last 30 days of job search.'];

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

export default function Assistant() {
  const convs = useApi<any[]>(['conversations'], '/agents/conversations');
  const agents = useApi<any[]>(['agents'], '/agents');
  const [cid, setCid] = useState<string | null>(null);
  const conv = useApi<any>(['conversation', cid], cid ? `/agents/conversations/${cid}` : null);
  const [msgs, setMsgs] = useState<any[]>([]);
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (conv.data) setMsgs(conv.data.messages);
  }, [conv.data]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs]);
  const send = useAction((message: string) => api('/agents/chat', { body: { conversationId: cid, message } }), {
    invalidate: [['conversations']],
    onSuccess: (r: any) => {
      setCid(r.conversationId);
      setMsgs((m) => [...m.filter((x) => !x.pending), { role: 'assistant', content: r.answer, sources: r.sources, agents: r.agents, providerId: r.providerId, actions: r.actions, warnings: r.warnings }]);
    },
  });
  const remove = useAction((id: string) => api(`/agents/conversations/${id}`, { method: 'DELETE' }), { invalidate: [['conversations']], onSuccess: () => { setCid(null); setMsgs([]); } });
  const submit = (text = input) => {
    if (!text.trim() || send.isPending) return;
    setMsgs((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: 'Thinking…', pending: true }]);
    setInput('');
    send.mutate(text, { onError: () => setMsgs((m) => m.filter((x) => !x.pending)) });
  };
  return (
    <>
      <PageHeader title="Career AI Assistant" subtitle="The orchestrator routes your question to specialist agents and answers from your own data, with sources." />
      <div className="grid gap-4 lg:grid-cols-4">
        <div className="space-y-4">
          <Card title="Conversations" actions={<Button size="sm" variant="ghost" aria-label="New conversation" onClick={() => { setCid(null); setMsgs([]); }}><Plus className="size-4" /></Button>}>
            <ul className="space-y-1 text-sm">
              {convs.data?.map((c) => (
                <li key={c._id} className="group flex items-center gap-1">
                  <button onClick={() => setCid(c._id)} className={`flex-1 truncate rounded-lg px-2 py-1.5 text-left ${cid === c._id ? 'bg-brand/15 text-brand-2' : 'hover:bg-panel-2'}`} title={c.title}>{c.title}<div className="text-[11px] text-muted">{ago(c.updatedAt)}</div></button>
                  <button aria-label="Delete conversation" className="hidden text-muted hover:text-accent group-hover:block" onClick={() => remove.mutate(c._id)}><Trash2 className="size-3.5" /></button>
                </li>
              ))}
              {!convs.data?.length && <li className="text-muted">No conversations yet.</li>}
            </ul>
          </Card>
          <Card title="Agents">
            <ul className="space-y-2 text-xs">{agents.data?.map((a) => <li key={a.key}><div className="font-medium text-text">{a.name}</div><div className="text-muted">{a.role}</div><div className="mt-0.5 text-[10px] text-brand-2">LLM: {a.usesLlm}</div></li>)}</ul>
          </Card>
        </div>
        <div className="flex min-h-[70vh] flex-col rounded-xl border border-line bg-panel lg:col-span-3">
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {!msgs.length && (
              <div className="mx-auto max-w-lg py-10 text-center">
                <Bot className="mx-auto mb-3 size-8 text-brand" />
                <p className="mb-4 text-sm text-muted">Ask about jobs, matches, applications, interviews or your profile.</p>
                <div className="flex flex-wrap justify-center gap-2">{SUGGESTIONS.map((s) => <button key={s} onClick={() => submit(s)} className="rounded-full border border-line px-3 py-1.5 text-xs text-muted hover:border-brand/50 hover:text-text">{s}</button>)}</div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
                <div className={`grid size-7 shrink-0 place-items-center rounded-full ${m.role === 'user' ? 'bg-panel-2' : 'bg-gradient-to-br from-brand to-accent'}`}>{m.role === 'user' ? <User className="size-3.5" /> : <Bot className="size-3.5 text-white" />}</div>
                <div className={`max-w-[85%] rounded-xl px-3 py-2 ${m.role === 'user' ? 'bg-brand/20' : 'border border-line bg-panel-2'} ${m.pending ? 'animate-pulse text-muted' : ''}`}>
                  {m.role === 'user' ? <p className="whitespace-pre-wrap text-sm">{m.content}</p> : <Md text={m.content} />}
                  {m.warnings?.length > 0 && <div className="mt-2"><Notice tone="red">{m.warnings.join(' ')}</Notice></div>}
                  {m.sources?.length > 0 && (
                    <details className="mt-2 text-xs text-muted">
                      <summary className="cursor-pointer">{m.sources.length} sources</summary>
                      <ul className="mt-1 space-y-1">{m.sources.map((s: any) => <li key={s.ref}><b>[{s.ref}]</b> {s.sourceType} · {s.title}<div className="line-clamp-2">{s.snippet}</div></li>)}</ul>
                    </details>
                  )}
                  {(m.agents?.length > 0 || m.providerId) && <div className="mt-2 flex flex-wrap gap-1">{m.agents?.map((a: string) => <Badge key={a}>{a}</Badge>)}{m.providerId && <Badge tone={m.providerId === 'offline' ? 'amber' : 'brand'}>{m.providerId}</Badge>}</div>}
                  {m.actions?.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{m.actions.map((a: any) => <Link key={a.href} href={a.href} className="text-xs text-brand-2 hover:underline">{a.label} →</Link>)}</div>}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <div className="border-t border-line p-3">
            <div className="flex gap-2">
              <Textarea rows={2} className="min-h-0" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} placeholder="Ask anything… (Enter to send, Shift+Enter for a new line)" />
              <Button variant="primary" aria-label="Send" onClick={() => submit()} loading={send.isPending}><Send className="size-4" /></Button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
