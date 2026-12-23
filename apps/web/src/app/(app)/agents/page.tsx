'use client';

import { Download } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, Empty, ErrorBox, Loading, Modal, Notice, PageHeader, Pager, Select, cn, table } from '@/components/ui';
import { api, download, qs } from '@/lib/api';
import { TOOL_LEVEL_LABELS, ago, fmtDate, plural, shortWhen } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';

const LEVELS = ['read', 'prepare', 'external'] as const;
const MAY = { read: { label: 'Read only', tone: 'default' }, prepare: { label: 'Prepares drafts', tone: 'blue' }, external: { label: 'Acts after approval', tone: 'amber' } } as const;
const took = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60_000)} min`);
const versions = (a: any) => (!a.prompts.length ? 'code only' : a.prompts.length === 1 ? `prompt v${a.prompts[0].version}` : `${a.prompts.length} prompts`);

function AgentCard({ a, onOpen }: { a: any; onOpen: () => void }) {
  const state = !a.runs ? 'idle' : a.failed ? 'failed' : 'ok';
  return (
    <button type="button" onClick={onOpen} className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-panel px-4 py-3.5 text-left hover:border-brand/50">
      <span className="flex w-full items-start gap-2">
        <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', state === 'ok' ? 'bg-brand' : state === 'failed' ? 'bg-warn' : 'bg-line-strong')} />
        <span className="min-w-0 flex-1 text-sm font-semibold">{a.name}</span>
        <span className="shrink-0 pt-0.5 text-[11px] text-muted">{versions(a)}</span>
      </span>
      <span className="flex flex-wrap gap-1.5">
        <Badge tone={MAY[a.may as 'read'].tone}>{MAY[a.may as 'read'].label}</Badge>
        <Badge>{a.lastRunAt ? shortWhen(a.lastRunAt) : 'Not used yet'}</Badge>
        {a.failed > 0 && <Badge tone="amber">{a.failed} failed</Badge>}
      </span>
    </button>
  );
}

function AgentModal({ a, onClose }: { a: any; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={a.name}>
      <div className="space-y-4 text-sm">
        <p className="text-soft">{a.role}</p>
        {LEVELS.map((l) => {
          const tools = a.tools.filter((t: any) => t.level === l);
          return tools.length ? <div key={l}><h3 className={cn('text-xs font-semibold', l === 'external' ? 'text-warn' : 'text-muted')}>{TOOL_LEVEL_LABELS[l]}</h3><ul className="mt-1 space-y-0.5">{tools.map((t: any) => <li key={t.name}>{t.label} <code className="text-xs text-muted">{t.name}</code></li>)}</ul></div> : null;
        })}
        {a.contract && (
          <div>
            <h3 className="text-xs font-semibold text-muted">In a research</h3>
            <dl className="mt-1 space-y-1">
              {([['Task', a.contract.task], ['Gets', a.contract.input], ['Gives', a.contract.output], ['Without AI', a.contract.without], ['When it fails', a.contract.onFailure], ['Limits', `${plural(a.contract.minutes, 'minute')}${a.contract.tries ? `, at most ${plural(a.contract.tries, 'request')} for one question` : ''}`]] as const).map(([k, v]) => <div key={k}><dt className="inline text-muted">{k}: </dt><dd className="inline">{v}</dd></div>)}
            </dl>
          </div>
        )}
        <div>
          <h3 className="text-xs font-semibold text-muted">Prompts</h3>
          {a.prompts.length ? <ul className="mt-1 space-y-0.5">{a.prompts.map((p: any) => <li key={p.name}>{p.name.replace(/_/g, ' ')} <span className="text-muted">version {p.version}</span></li>)}</ul> : <p className="mt-1">None. This agent works in regular code only.</p>}
        </div>
        <p className="text-xs text-muted">{a.runs ? `Used ${plural(a.runs, 'time')} in 30 days${a.failed ? `, ${a.failed} failed` : ''}, last ${ago(a.lastRunAt)}.` : 'Not used in the last 30 days.'} {a.ai === 'not used' ? 'Works without AI.' : a.ai === 'on' ? 'Uses your AI service for wording.' : 'Works without AI; a service improves the wording.'}</p>
        <Link href={a.page.href} className="inline-block text-[13px] font-semibold text-brand-2 hover:underline">{a.page.label} →</Link>
      </div>
    </Modal>
  );
}

const RESULTS = { ok: { label: 'Done', tone: 'green' }, partial: { label: 'Partly done', tone: 'amber' }, failed: { label: 'Failed', tone: 'red' } } as const;
const orders = (r: any) => r.warnings?.some((w: string) => w.includes('instruction-like text'));

function Runs({ agents }: { agents: any[] }) {
  const params = useSearchParams();
  const [f, setF] = useState({ page: 1, agent: agents.some((a) => a.key === params.get('agent')) ? params.get('agent')! : '', status: '' });
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useApi<any>(['agent-runs', f], `/agents/runs${qs({ ...f, limit: 20 })}`, { keep: true });
  const name = (k: string) => agents.find((a) => a.key === k)?.name ?? k;
  const save = async () => {
    setBusy(true);
    try {
      await download(`/agents/runs/export${qs({ agent: f.agent, status: f.status })}`, 'careeros-agent-log.csv');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      flush
      title="Recent runs"
      actions={
        <>
          <Select aria-label="Agent" className="w-48" value={f.agent} onChange={(e) => setF({ ...f, page: 1, agent: e.target.value })}><option value="">All agents</option>{agents.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</Select>
          <Select aria-label="Result" className="w-44" value={f.status} onChange={(e) => setF({ ...f, page: 1, status: e.target.value })}><option value="">Any result</option>{Object.entries(RESULTS).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}<option value="instructions">Instructions ignored</option></Select>
          <Button size="sm" className="h-10" loading={busy} onClick={save}><Download className="size-4" /> Export {f.agent || f.status ? 'these' : 'log'}</Button>
        </>
      }
    >
      {q.isLoading ? <div className="px-5 pb-5"><Loading rows={5} /></div> : q.isError ? <div className="px-5 pb-5"><ErrorBox error={q.error} retry={q.refetch} /></div> : !q.data.items.length ? (
        <div className="px-5 pb-5"><Empty title={f.agent || f.status ? 'Nothing with this filter' : 'Nothing here yet'} body="Ask a question, or use a draft button on any page." /></div>
      ) : (
        <table className={table.table}>
          <thead><tr>{['Time', 'Agent', 'Task', 'Tools called', 'Duration', 'Result'].map((h) => <th key={h} className={cn(table.th, ['Tools called', 'Duration'].includes(h) && 'max-md:hidden')}>{h}</th>)}</tr></thead>
          <tbody>
            {q.data.items.map((r: any) => {
              const state = RESULTS[r.status as 'ok'];
              return (
                <Fragment key={r._id}>
                  <tr className={table.row}>
                    <td className={cn(table.td, 'whitespace-nowrap')}>{shortWhen(r.createdAt)}</td>
                    <td className={table.td}>{r.agents.map(name).join(', ')}</td>
                    <td className={table.td}><button type="button" aria-expanded={open === r._id} className="text-left font-medium hover:text-brand-2 hover:underline" onClick={() => setOpen(open === r._id ? null : r._id)}>{r.task}</button></td>
                    <td className={cn(table.td, 'max-w-60 text-xs text-soft max-md:hidden')}>{r.steps.map((s: any) => s.tool).join(', ') || '—'}</td>
                    <td className={cn(table.td, 'whitespace-nowrap max-md:hidden')}>{took(r.ms)}</td>
                    <td className={table.td}>{orders(r) ? <Badge tone="red">Instructions ignored</Badge> : <Badge tone={state.tone}>{state.label}</Badge>}</td>
                  </tr>
                  {open === r._id && (
                    <tr>
                      <td colSpan={6} className="border-b border-line-soft bg-panel-2 px-5 py-3 text-xs">
                        <div className="space-y-2">
                          {r.steps.map((s: any, i: number) => <div key={i}><Badge tone={s.ok ? 'default' : 'red'}>{s.tool}</Badge> {TOOL_LEVEL_LABELS[s.level as 'read']} · {took(s.ms)}{s.attempts > 1 ? ` · ${s.attempts} attempts` : ''}{s.error ? ` · ${s.error}` : ''}</div>)}
                          {r.models.map((m: any, i: number) => <div key={i}><Badge tone={m.ok ? 'brand' : 'red'}>{m.providerId}</Badge> {m.model} · prompt {m.prompt ?? m.task} · {took(m.ms)}{m.tokens ? ` · ${m.tokens} tokens` : ''}{m.ok ? '' : ' · no usable answer'}</div>)}
                          {!r.models.length && <div className="text-muted">No AI model was used.</div>}
                          {r.trigger === 'chat' && <div className="text-muted">Agents chosen {r.routedBy === 'model' ? 'by your AI service' : 'from the words in the question'}.</div>}
                          {r.warnings.map((w: string) => <div key={w} className="text-warn">{w}</div>)}
                          {r.error && <div className="text-accent">{r.error}</div>}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="px-5 pb-4">
        {q.data && <Pager page={f.page} total={q.data.total} limit={20} onPage={(page) => setF({ ...f, page })} />}
        <p className="mt-3 text-xs text-muted">Questions, answers and documents are not written here. Entries go after 180 days, or sooner if you choose so in <Link href="/settings?tab=data" className="text-brand-2 underline">Settings</Link>. Scheduled scans are listed under <Link href="/automation" className="text-brand-2 underline">Automation</Link>.</p>
      </div>
    </Card>
  );
}

function Agents() {
  const q = useApi<any[]>(['agents'], '/agents');
  const [open, setOpen] = useState<string | null>(null);
  const [check, setCheck] = useState<any>(null);
  const run = useAction(() => api('/agents/check-routing', { method: 'POST' }), { onSuccess: setCheck });
  const chosen = q.data?.find((a) => a.key === open);
  return (
    <>
      <PageHeader title="Agent activity" subtitle="Each request goes to the fewest agents it needs. Scores and other calculations run in regular code; agents read, extract and draft." actions={<Button loading={run.isPending} onClick={() => run.mutate(undefined)}>Test the routing</Button>} />
      <div className="space-y-5">
        {check && (
          <Notice tone={check.rules.right === check.rules.asked ? 'brand' : 'amber'}>
            Tested {fmtDate(new Date())}. Plain questions: {check.rules.right} of {check.rules.asked} went to the right agent.{' '}
            {check.model ? `Unclear questions, with your AI service: ${check.model.right} of ${check.model.asked}.` : `The ${check.hard} unclear test questions need an AI service and were not tested.`}
            {[...check.rules.misses, ...(check.model?.misses ?? [])].map((m: any) => <div key={m.q} className="mt-1 text-xs text-muted">“{m.q}” went to {m.got ?? 'nobody'}</div>)}
          </Notice>
        )}
        {q.isLoading ? <Loading rows={6} /> : q.isError ? <ErrorBox error={q.error} retry={q.refetch} /> : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{q.data!.map((a) => <AgentCard key={a.key} a={a} onOpen={() => setOpen(a.key)} />)}</div>
            <Runs agents={q.data!} />
          </>
        )}
      </div>
      {chosen && <AgentModal a={chosen} onClose={() => setOpen(null)} />}
    </>
  );
}

export default function AgentsPage() {
  return <Suspense fallback={<Loading rows={6} />}><Agents /></Suspense>;
}
