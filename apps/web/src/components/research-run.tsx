'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Check, Circle, CircleSlash, Clock, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, qs } from '@/lib/api';
import { RISK_LABELS, ago, fmtDateTime, plural, type RiskLevel } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { RESEARCH_KEYS, RUN_STATUS, STEP_LABELS, modeText, type Run } from '@/lib/research';
import { JobCard } from './jobs';
import { useAgain } from './research-history';
import { PlanView } from './research-start';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, LinkButton, Loading, Modal, Notice, Pager, Tabs } from './ui';

const LIMIT = 20;
const VIEWS = [['all', 'All'], ['new', 'New'], ['high', 'Match from 70%'], ['remote', 'Remote'], ['listings', 'Formal'], ['posts', 'Hiring posts'], ['recruiters', 'Recruiters and HR'], ['freelance', 'Freelance'], ['contact', 'With contact'], ['risk', 'Warning signs']] as const;
type View = (typeof VIEWS)[number][0];

function StateIcon({ state }: { state: string }) {
  const c = 'mt-0.5 size-4 shrink-0';
  if (state === 'done') return <Check className={`${c} text-ok`} role="img" aria-label="Done" />;
  if (state === 'running') return <LoaderCircle className={`${c} animate-spin text-brand motion-reduce:animate-none`} role="img" aria-label="Working" />;
  if (state === 'failed') return <TriangleAlert className={`${c} text-accent`} role="img" aria-label="Failed" />;
  if (state === 'waiting') return <Clock className={`${c} text-warn`} role="img" aria-label="Waits" />;
  return state === 'skipped' ? <CircleSlash className={`${c} text-muted`} role="img" aria-label="Not done" /> : <Circle className={`${c} text-muted`} role="img" aria-label="Not started" />;
}

/** Live steps from the server. When the connection does not hold, the page asks every 3 seconds. */
function useLive(id: string, running: boolean) {
  const qc = useQueryClient();
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!running || typeof EventSource === 'undefined') return;
    let wait: ReturnType<typeof setTimeout> | null = null;
    const look = () => { wait ??= setTimeout(() => { wait = null; void qc.invalidateQueries({ queryKey: ['research', id] }); }, 700); };
    const es = new EventSource(`/api/v1/research/${id}/stream`);
    es.onopen = () => setLive(true);
    es.addEventListener('step', look);
    es.addEventListener('end', () => { es.close(); setLive(false); for (const k of RESEARCH_KEYS) void qc.invalidateQueries({ queryKey: k }); });
    es.onerror = () => { es.close(); setLive(false); };
    return () => { es.close(); if (wait) clearTimeout(wait); };
  }, [id, running, qc]);
  // Beside the live steps the page looks by itself: often without them, seldom with them.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ['research', id] }), live ? 10_000 : 3000);
    return () => clearInterval(t);
  }, [id, running, live, qc]);
}

function Facts({ x }: { x: any }) {
  const j = x.job;
  const from = j.trust?.own?.verdict === 'real' ? 'Checked by you' : j.origin === 'post' ? 'A post by a person, not checked' : j.sources?.length > 1 ? `Named by ${j.sources.length} sources` : x.foundBy === 'brave_search' ? 'Page of the employer' : 'One job site';
  const ready = j.application ? 'Already in your applications' : j.applyUrl || j.url ? 'Has an address to apply' : j.contactEmail || j.contactPhone ? 'Has a contact' : 'Names no way to apply';
  return (
    <div className="mt-2 space-y-1.5 rounded-lg bg-panel-2 px-3 py-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-1.5">
        {x.updated ? <Badge tone="blue">Changed</Badge> : x.isNew ? <Badge tone="green">New</Badge> : <Badge>Shown before</Badge>}
        <Badge tone={x.group === 'fits' ? 'green' : x.group === 'check' ? 'amber' : 'default'}>{x.group === 'fits' ? 'Fits your question' : x.group === 'check' ? 'To check' : 'Does not fit'}</Badge>
        {x.byAi?.length > 0 && <Badge tone="blue" title={`A model read: ${x.byAi.join(', ')}. Each detail has its quote on the page of the opening.`}>Read with AI</Badge>}
      </div>
      {x.words && <p className="break-words">{x.words} <span className="text-muted">(worded by AI)</span></p>}
      {!!x.why.length && <p className="break-words text-soft">{x.why.join('. ')}.</p>}
      <dl className="flex flex-wrap gap-x-4 gap-y-0.5">
        <div><dt className="inline text-muted">Age: </dt><dd className="inline">{x.freshness.label}</dd></div>
        <div><dt className="inline text-muted">Found: </dt><dd className="inline">{ago(j.firstSeenAt)}</dd></div>
        <div><dt className="inline text-muted">Source: </dt><dd className="inline">{from}</dd></div>
        <div><dt className="inline text-muted">Risk: </dt><dd className="inline">{RISK_LABELS[j.riskLevel as RiskLevel] ?? 'Not looked at'}</dd></div>
        <div><dt className="inline text-muted">Applying: </dt><dd className="inline">{ready}</dd></div>
      </dl>
    </div>
  );
}

function Results({ run }: { run: Run }) {
  const [group, setGroup] = useState<'main' | 'other'>('main');
  const [view, setView] = useState<View>('all');
  const [page, setPage] = useState(1);
  const q = useApi<any>(['research', run.id, 'results', group, view, page], `/research/${run.id}/results${qs({ group, view, page, limit: LIMIT })}`, { keep: true });
  const running = run.status === 'running';
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={5} />;
  const near = run.groups.other;
  return (
    <section aria-label="Results">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-bold">{group === 'main' ? 'Results' : 'Others, with the reason'}</h2>
        {(near > 0 || group === 'other') && <Button size="sm" variant="ghost" onClick={() => { setGroup(group === 'main' ? 'other' : 'main'); setView('all'); setPage(1); }}>{group === 'main' ? `Show ${near} that did not fit` : 'Back to the results'}</Button>}
      </div>
      <div className="mb-4"><Tabs label="Show" value={view} onChange={(v) => { setView(v); setPage(1); }} items={VIEWS.filter(([k]) => k === 'all' || k === view || q.data.counts[k] > 0).map(([value, label]) => ({ value, label, count: q.data.counts[value] }))} /></div>
      {!q.data.items.length ? (
        running ? <Card><p className="text-sm text-muted" role="status">Nothing yet. Results appear here as soon as a source answers.</p></Card>
          : <Empty title={run.plan.onlyNew ? 'Nothing new' : 'Nothing fits this question'} body={run.plan.onlyNew ? 'The sources showed nothing that you have not seen here before.' : near ? 'Openings that came near are listed with the reason why they do not fit.' : 'The sources had nothing for these words.'} action={<LinkButton href={`/researcher?from=${run.id}`}>Change the question</LinkButton>} />
      ) : (
        <>
          <ul className="space-y-3">{q.data.items.map((x: any) => <li key={x.job._id}><JobCard job={x.job} note={<Facts x={x} />} /></li>)}</ul>
          <p className="mt-3 text-[13px] text-muted">{q.data.total} shown{q.data.dismissed ? `, ${q.data.dismissed} hidden by you` : ''}. The match says how well a listing fits your profile, not your chance of being hired.</p>
          <Pager page={page} total={q.data.total} limit={LIMIT} onPage={(p) => { setPage(p); window.scrollTo({ top: 0 }); }} />
        </>
      )}
    </section>
  );
}

function Report({ run }: { run: Run }) {
  const r = run.report;
  if (!r) return null;
  return (
    <Card title="Report">
      <div className="space-y-3 text-sm">
        {r.words && <div className="space-y-1"><p className="whitespace-pre-line break-words">{r.words}</p><p className="text-xs text-muted">Worded by a model from the numbers below.</p></div>}
        <ul className="space-y-1">{r.lines.map((l) => <li key={l}>{l}</li>)}</ul>
        {!!r.next.length && <div><h3 className="mb-1 font-sans font-semibold">What to do next</h3><ul className="list-disc space-y-1 pl-5">{r.next.map((l) => <li key={l}>{l}</li>)}</ul></div>}
        <details>
          <summary className="cursor-pointer font-semibold">What was not covered ({r.limits.length})</summary>
          <ul className="mt-2 list-disc space-y-1 break-words pl-5 text-soft">{r.limits.map((l) => <li key={l}>{l}</li>)}</ul>
        </details>
      </div>
    </Card>
  );
}

function Log({ id }: { id: string }) {
  const q = useApi<any[]>(['research', id, 'events'], `/research/${id}/events`);
  const end = useRef<HTMLLIElement>(null);
  const n = q.data?.length;
  useEffect(() => { const li = end.current; if (li?.parentElement) li.parentElement.scrollTop = li.offsetTop; }, [n]);
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={2} />;
  return <ol tabIndex={0} aria-label="Log" className="relative max-h-72 space-y-1.5 overflow-y-auto text-[13px]">{q.data.map((e, i) => <li key={e.seq} ref={i === q.data!.length - 1 ? end : undefined} className="break-words"><span className="tabular-nums text-muted">{new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span> {e.text}</li>)}</ol>;
}

const WHY = { closed: 'does not allow automatic reading', no_details: 'gives no job details for machines', unreadable: 'could not be read or forbids it' } as Record<string, string>;
const http = (u: string) => /^https:\/\//i.test(u);

export function ResearchRun({ run }: { run: Run }) {
  const running = run.status === 'running';
  useLive(run.id, running);
  const again = useAgain();
  const inv = { invalidate: RESEARCH_KEYS };
  const cancel = useAction(() => api(`/research/${run.id}/cancel`, { method: 'POST' }), { ...inv, success: 'Cancelled. What was found stays.' });
  const goOn = useAction((what: 'rest' | 'failed') => api(`/research/${run.id}/continue`, { body: { what } }), inv);
  const [name, setName] = useState<string | null>(null);
  const save = useAction(() => api(`/research/${run.id}/save`, { body: { name } }), { ...inv, success: 'Saved', onSuccess: () => setName(null) });
  const n = (s: string) => run.sources.filter((x) => x.state === s).length;
  const over = n('done') + n('failed') + n('skipped');
  const step = run.steps.find((s) => s.state === 'running');
  const read = run.sources.reduce((t, s) => t + (s.found ?? 0), 0);
  const st = RUN_STATUS[run.status];
  const body = { ...(run.savedSearchId ? { savedSearchId: run.savedSearchId } : { sentence: run.sentence, ...run.input }) };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={st.tone}>{st.label}</Badge>
        <span className="text-[13px] text-muted">Started {fmtDateTime(run.startedAt)} · {modeText(run)} · No. {run.id.slice(-6)}</span>
      </div>
      <div className="mb-5 flex flex-wrap gap-2">
        {running ? <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(undefined)}>Cancel</Button> : (
          <>
            {['cancelled', 'interrupted', 'failed'].includes(run.status) && n('open') + n('running') + n('skipped') > 0 && <Button variant="primary" loading={goOn.isPending} onClick={() => goOn.mutate('rest')}>Go on</Button>}
            {n('failed') > 0 && <Button loading={goOn.isPending} onClick={() => goOn.mutate('failed')}>Ask failed sources again</Button>}
            <Button loading={again.isPending} onClick={() => again.mutate({ ...body, mode: 'new' })}>Show only new</Button>
            <LinkButton href={`/researcher?from=${run.id}`}>Change and run again</LinkButton>
            {!run.savedSearchId && <Button onClick={() => setName(run.sentence.slice(0, 60))}>Save</Button>}
          </>
        )}
      </div>
      {run.error && <div className="mb-4"><Notice tone="red">{run.error}</Notice></div>}
      {run.status === 'interrupted' && <div className="mb-4"><Notice tone="amber">CareerOS stopped while this research was running. What was found is kept. Press “Go on” for the open sources.</Notice></div>}
      <div className="grid items-start gap-x-5 gap-y-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-5 max-lg:order-2 lg:row-span-2">
          <Report run={run} />
          <Results run={run} />
        </div>
        <div className="min-w-0 max-lg:order-1">
          <Card title="Progress">
            <p className="mb-3 text-sm" role="status" aria-live="polite">{running ? <><b>{over} of {plural(run.sources.length, 'source')}</b> done{step ? `. Now: ${STEP_LABELS[step.key]?.toLowerCase()}` : ''}</> : <><b>{n('done')} of {plural(run.sources.length, 'source')}</b> answered</>}</p>
            <dl className="mb-4 grid grid-cols-3 gap-2 text-center text-[13px]">
              {([['Read', read], ['Fit', run.groups.fits], ['To check', run.groups.check]] as const).map(([l, v]) => <div key={l} className="rounded-lg bg-panel-2 px-1 py-2"><dd className="text-lg font-bold tabular-nums">{v}</dd><dt className="text-muted">{l}</dt></div>)}
            </dl>
            <details open={running}>
              <summary className="cursor-pointer text-sm font-semibold">Steps</summary>
              <ol className="mt-2 space-y-2 text-sm">
                {run.steps.map((s) => <li key={s.key} className="flex gap-2"><StateIcon state={s.state} /><span className="min-w-0"><span className="font-medium">{STEP_LABELS[s.key] ?? s.key}</span>{s.note && <span className="block break-words text-[13px] text-muted">{s.note}</span>}</span></li>)}
              </ol>
            </details>
          </Card>
        </div>
        <div className="min-w-0 space-y-4 max-lg:order-3">
          <Card title="Sources">
            <ul className="space-y-2.5 text-sm">
              {run.sources.map((s) => (
                <li key={s.key} className="flex gap-2">
                  <StateIcon state={s.state} />
                  <span className="min-w-0"><span className="font-medium">{s.label}</span>
                    <span className="block break-words text-[13px] text-muted">{s.state === 'done' ? `${s.found} read, ${s.created} new in your list${s.older ? `, ${s.older} outside your dates` : ''}${s.reachedBack ? `. Oldest: ${ago(s.reachedBack)}` : ''}` : s.state === 'failed' ? s.error : s.state === 'skipped' ? s.note : s.state === 'running' ? 'Asked, no answer yet' : 'Waits for its turn'}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Your question"><PlanView lines={run.lines} unread={run.plan.unread} /></Card>
          <Card title="AI">
            <p className="text-sm text-soft">{run.ai.requests ? `${plural(run.ai.requests, 'request')} with ${run.ai.models.join(', ')}.` : 'No AI request was needed or possible. Rules did the work.'}{run.ai.saved ? ` ${run.ai.saved} answered from memory.` : ''}</p>
            {run.ai.note && <p className="mt-1.5 text-[13px] text-muted">{run.ai.note}</p>}
            {run.ai.waiting && <p className="mt-1.5 text-[13px] text-warn">{plural(run.ai.waiting.left, 'opening')} still wait to be read. {run.ai.waiting.why}{run.ai.waiting.at ? ` It goes on by itself from ${fmtDateTime(run.ai.waiting.at)}.` : ''}</p>}
          </Card>
          {(run.links.length > 0 || run.webLinks.length > 0) && (
            <Card title="Search these yourself">
              <p className="mb-2 text-[13px] text-muted">These sites do not allow automatic reading. The link opens their own search.</p>
              <ul className="flex flex-wrap gap-2">{run.links.map((l) => <li key={l.key}><LinkButton size="sm" external href={l.url} rel="noopener noreferrer nofollow">{l.label}</LinkButton></li>)}</ul>
              {!!run.webLinks.length && <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">{plural(run.webLinks.length, 'page')} from web search</summary><ul className="mt-2 space-y-1.5 text-[13px]">{run.webLinks.filter((l) => http(l.url)).map((l) => <li key={l.url} className="break-all"><a className="text-brand-2 underline" href={l.url} target="_blank" rel="noopener noreferrer nofollow">{l.url.slice(8, 90)}</a> <span className="text-muted">{WHY[l.why]}</span></li>)}</ul><p className="mt-2 text-xs text-muted">Shown for one hour. Brave does not allow storing them.</p></details>}
            </Card>
          )}
          <Card title="Log"><Log id={run.id} /></Card>
        </div>
      </div>
      <Modal open={name !== null} onClose={() => setName(null)} title="Save this research">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
          <Field label="Name"><Input autoFocus maxLength={60} value={name ?? ''} onChange={(e) => setName(e.target.value)} /></Field>
          <p className="text-[13px] text-muted">The question and your choices are kept. Later you can ask for only what is new.</p>
          <div className="flex justify-end gap-2"><Button type="button" onClick={() => setName(null)}>Cancel</Button><Button type="submit" variant="primary" disabled={!name?.trim()} loading={save.isPending}>Save</Button></div>
        </form>
      </Modal>
    </>
  );
}
