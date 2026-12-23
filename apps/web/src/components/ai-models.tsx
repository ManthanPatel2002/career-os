'use client';

import { ArrowDown, ArrowUp, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AI_KEYS, TEXT_CLASS, WORK_LABELS, dollars, tokens, workLabel, type AiState } from '@/lib/ai';
import { api } from '@/lib/api';
import { ago, fmtDate, fmtDateTime, plural } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Row } from './settings-privacy';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, Pager, Progress, Select, Tick, cn, table } from './ui';

const NOT_A_TEST = /^Not tested/;

function KeyModal({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState('');
  const save = useAction(() => api<any>('/ai/key', { method: 'PUT', body: { key } }), {
    invalidate: AI_KEYS,
    onSuccess: (r) => { if (r.ok) toast.success(r.detail); else toast.error(`The key is stored, but: ${r.detail}`); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title="OpenRouter key">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <p className="text-sm text-soft">Make a free key on <a className="font-semibold text-brand-2 underline" href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">openrouter.ai/keys</a> and paste it here. No payment is needed for free models.</p>
        <Field label="Key" hint="It starts with sk-or-"><Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value.trim())} /></Field>
        <p className="text-xs text-muted">Stored encrypted on this computer. Afterwards only its last four characters are shown.</p>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!key.startsWith('sk-or-') || key.length < 20} loading={save.isPending}>Save and check</Button></div>
      </form>
    </Modal>
  );
}

/** Today's free requests, with the numbers of OpenRouter where it told them. */
export function QuotaBar({ q, budget }: { q: AiState['quota']; budget?: 'research' | 'other' }) {
  const pct = Math.min(100, Math.round((q.used / q.limit) * 100));
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{q.used} of {q.limit} free requests used today</span><span className="text-xs text-muted">New ones from {fmtDateTime(q.resetsAt)}</span></div>
      <Progress pct={pct} bare label="Free requests used today, in percent" />
      <p className="text-xs text-muted">{budget ? `${q.budgets[budget].left} left for ${budget === 'research' ? 'research' : 'other help'}. ` : ''}{q.from === 'openrouter' ? 'Counted by OpenRouter for your whole account.' : 'Counted by CareerOS. OpenRouter has not told its own number today.'}</p>
      {q.refusedUntil && <p className="text-xs font-medium text-warn">OpenRouter refuses more until {fmtDateTime(q.refusedUntil)}.</p>}
    </div>
  );
}

function BudgetForm({ s }: { s: AiState }) {
  const [b, setB] = useState(s.budget);
  const save = useAction((v: object) => api('/ai', { method: 'PUT', body: v }), { success: 'Saved', invalidate: AI_KEYS });
  const over = b.research + b.reserve > s.quota.limit || b.other + b.reserve > s.quota.limit;
  const field = (k: keyof typeof b, label: string) => <Field label={label}><Input type="number" min={0} max={s.quota.limit} value={b[k]} onChange={(e) => setB({ ...b, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></Field>;
  return (
    <form className="mt-4 border-t border-line-soft pt-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ budget: b }); }}>
      <div className="grid gap-3 sm:grid-cols-3">{field('research', `Research (${s.quota.budgets.research.used} used)`)}{field('other', `Other help (${s.quota.budgets.other.used} used)`)}{field('reserve', `Kept back (${s.quota.budgets.reserve.used} used)`)}</div>
      <p className="mt-2 text-xs text-muted">The part kept back is for model tests and the last step of a research.</p>
      {over && <p className="mt-1 text-xs text-accent">This is more than the {s.quota.limit} requests of a day.</p>}
      <div className="mt-3 flex flex-wrap gap-2"><Button type="submit" size="sm" disabled={over} loading={save.isPending}>Save parts</Button>{s.ownBudget && <Button type="button" size="sm" variant="ghost" onClick={() => save.mutate({ budget: null })}>Use the standard</Button>}</div>
    </form>
  );
}

export function AiConnection({ s }: { s: AiState }) {
  const [entering, setEntering] = useState(false);
  const [limit, setLimit] = useState<string | null>(null);
  const save = useAction((v: object) => api('/ai', { method: 'PUT', body: v }), { success: 'Saved', invalidate: AI_KEYS, wait: true });
  const remove = useAction(() => api('/ai/key', { method: 'DELETE' }), { success: 'Key removed', invalidate: AI_KEYS });
  const goOn = useAction(() => api('/ai/continue', { method: 'POST' }), { success: 'AI goes on', invalidate: AI_KEYS });
  const test = useAction(() => api<any>('/ai/test', { method: 'POST' }), { invalidate: AI_KEYS, onSuccess: (r) => (r.ok ? toast.success(r.detail) : toast.error(r.detail)) });
  const old = useAction((id: string) => api(`/settings/ai/providers/${id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: AI_KEYS });
  const allow = (v: boolean) => {
    if (v && !confirm('Your resume lines, letters and messages may then be sent to models at OpenRouter that keep nothing. Your name, email, phone and address are taken out first. Allow this?')) return false;
    save.mutate({ allowPrivate: v });
  };
  const label = s.aiOff || s.localOnly ? { t: 'Off', tone: 'default' as const } : !s.key.set ? { t: 'Not set up', tone: 'default' as const } : !s.test ? { t: 'Not tested yet', tone: 'amber' as const } : s.test.ok ? { t: 'Connected', tone: 'green' as const } : { t: 'Does not work', tone: 'red' as const };
  return (
    <div className="space-y-5">
      {s.paused && (
        <Notice tone="red">
          <b>AI is stopped.</b> On {fmtDateTime(s.paused.at)} OpenRouter reported {dollars(s.paused.costUsd)} for {s.paused.model}, although only free models are allowed. Look at your account on openrouter.ai first.
          <Button size="sm" className="mt-2 block" loading={goOn.isPending} onClick={() => goOn.mutate(undefined)}>Let AI go on</Button>
        </Notice>
      )}
      <Card title={<span className="flex flex-wrap items-center gap-2">Connection <Badge tone={label.tone}>{label.t}</Badge></span>} actions={s.key.set && <Button size="sm" loading={test.isPending} onClick={() => test.mutate(undefined)}>Test connection and models</Button>}>
        <Row label="OpenRouter key" hint={s.key.unreadable ? 'The stored key cannot be read any more, because the main key of CareerOS changed. Enter it again.' : s.key.from === 'env' ? 'From the settings file of the server (OPENROUTER_API_KEY).' : s.key.set ? 'Stored encrypted on this computer.' : 'Without a key, CareerOS works with rules and templates.'}>
          {s.key.masked && <code className="text-[13px]">{s.key.masked}</code>}
          <Button size="sm" variant={s.key.set ? 'secondary' : 'primary'} onClick={() => setEntering(true)}><KeyRound className="size-3.5" /> {s.key.set ? 'Change' : 'Add key'}</Button>
          {s.key.from === 'app' && <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => confirm('Remove the key? AI then stops until you add one again.') && remove.mutate(undefined)}>Remove</Button>}
        </Row>
        {s.test && <Row label="Last test" hint={fmtDateTime(s.test.at)}><span className={cn('max-w-md text-right text-[13px]', !s.test.ok && 'text-accent')}>{s.test.detail}</span></Row>}
        <Row label="Reading job texts" hint={s.public.text}><Badge tone={s.public.ready ? 'green' : 'amber'}>{s.public.ready ? 'Ready' : 'Rules only'}</Badge></Row>
        <Row label="Writing for you" hint={s.private.text}><Badge tone={s.private.ready ? 'green' : 'amber'}>{s.private.ready ? 'Ready' : 'Templates only'}</Badge></Row>
        <p className="mt-2 text-xs text-muted">The test asks one small question for each kind of work. It uses a few of today’s free requests.</p>
      </Card>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title="Free requests today"><QuotaBar q={s.quota} /><BudgetForm key={JSON.stringify([s.budget, s.quota.limit])} s={s} /></Card>
        <Card title="Rules for AI">
          <Row htmlFor="free-only" label="Free models only" hint={s.freeOnly ? 'On: the server refuses every model that costs money.' : `Off: paid models work where you put them, up to ${dollars(s.monthlyLimitUsd)} a month. Spent this month: ${dollars(s.spentUsd)}.`}>
            <Tick id="free-only" checked={s.freeOnly} busy={save.isPending} onChange={(v) => { if (v) return void save.mutate({ freeOnly: true }); setLimit(String(s.monthlyLimitUsd ?? '')); return false; }} />
          </Row>
          <Row htmlFor="allow-private" label="AI may read my private texts" hint={s.allowPrivate ? 'On: only models of services that keep nothing get them, without your name and contact details.' : 'Off: AI gets job texts only. Letters and messages come from templates.'}>
            <Tick id="allow-private" checked={s.allowPrivate} busy={save.isPending} onChange={allow} />
          </Row>
          <p className="mt-2 text-xs text-muted">Free services often keep what they get and learn from it. That is why your own texts go only to the few that keep nothing. When there is none, templates do the work.</p>
        </Card>
      </div>
      {!!s.oldServices.length && (
        <Card title="Services from before">
          <p className="mb-2 text-sm text-soft">CareerOS uses AI through OpenRouter only. These entries are switched off. You can delete them.</p>
          <ul className="divide-y divide-line-soft">{s.oldServices.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="min-w-0 truncate">{p.label}</span><Button size="sm" variant="ghost" aria-label={`Delete ${p.label}`} loading={old.isPending && old.variables === p.id} onClick={() => confirm(`Delete ${p.label} with its key?`) && old.mutate(p.id)}><Trash2 className="size-3.5" /></Button></li>)}</ul>
        </Card>
      )}
      {entering && <KeyModal onClose={() => setEntering(false)} />}
      {limit !== null && (
        <Modal open onClose={() => setLimit(null)} title="Allow paid models?">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate({ freeOnly: false, monthlyLimitUsd: Number(limit) }); setLimit(null); }}>
            <Notice tone="amber">Requests to paid models cost money from your OpenRouter credits. CareerOS buys nothing, and stops at your limit.</Notice>
            <Field label="Most per month, in dollars"><Input type="number" min={0.5} max={1000} step="0.5" value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Button type="button" onClick={() => setLimit(null)}>Keep free only</Button><Button type="submit" variant="primary" disabled={!(Number(limit) > 0)}>Allow paid models</Button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}

const STATES: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | 'default' }> = { ready: { label: 'Tested', tone: 'green' }, untested: { label: 'Not tested', tone: 'default' }, failed: { label: 'Test failed', tone: 'red' }, unfit: { label: 'Not usable', tone: 'amber' } };

function OrderModal({ task, names, onClose }: { task: any; names: Map<string, string>; onClose: () => void }) {
  const [ids, setIds] = useState<string[]>(task.models.filter((m: any) => m.state !== 'unfit').map((m: any) => m.id).slice(0, 8));
  const save = useAction((order: string[]) => api('/ai', { method: 'PUT', body: { order: { [task.work]: order } } }), { success: 'Saved', invalidate: AI_KEYS, onSuccess: onClose });
  const move = (i: number, by: number) => setIds((x) => { const y = [...x]; [y[i], y[i + by]] = [y[i + by]!, y[i]!]; return y; });
  const rest = task.fits.filter((id: string) => !ids.includes(id));
  return (
    <Modal open onClose={onClose} title={WORK_LABELS[task.work]!.label}>
      <p className="mb-3 text-sm text-soft">The first tested model is asked. If it fails, the next one is asked once. {TEXT_CLASS[task.data]}{task.data === 'public' ? '.' : ': only models that keep nothing can be chosen.'}</p>
      {!ids.length && <Notice>No model chosen. The standard order is used.</Notice>}
      <ol className="divide-y divide-line-soft">
        {ids.map((id, i) => (
          <li key={id} className="flex items-center gap-1 py-2 text-sm">
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{i + 1}. {names.get(id) ?? id}</span><span className="block truncate text-xs text-muted">{id}</span></span>
            <Button size="sm" variant="ghost" aria-label={`Move ${names.get(id) ?? id} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp className="size-3.5" /></Button>
            <Button size="sm" variant="ghost" aria-label={`Move ${names.get(id) ?? id} down`} disabled={i === ids.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-3.5" /></Button>
            <Button size="sm" variant="ghost" aria-label={`Take out ${names.get(id) ?? id}`} onClick={() => setIds(ids.filter((x) => x !== id))}><Trash2 className="size-3.5" /></Button>
          </li>
        ))}
      </ol>
      {!!rest.length && ids.length < 8 && <div className="mt-3"><Field label="Add a model"><Select value="" onChange={(e) => e.target.value && setIds([...ids, e.target.value])}><option value="">Choose…</option>{rest.map((id: string) => <option key={id} value={id}>{names.get(id) ?? id}</option>)}</Select></Field></div>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">{task.own && <Button variant="ghost" onClick={() => save.mutate([])}>Use the standard</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(ids)}>Save order</Button></div>
    </Modal>
  );
}

/** Which model does which work. */
export function AiTasks() {
  const q = useApi<any[]>(['ai-tasks'], '/ai/tasks');
  const list = useApi<any>(['ai-models'], '/ai/models');
  const [edit, setEdit] = useState<any>(null);
  const names = useMemo(() => new Map<string, string>((list.data?.items ?? []).map((m: any) => [m.id, m.name])), [list.data]);
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={6} />;
  return (
    <Card title="Which model does which work">
      <ul className="divide-y divide-line-soft">
        {q.data.map((t) => {
          const first = t.models.find((m: any) => m.state === 'ready');
          return (
            <li key={t.work} className="grid gap-x-4 gap-y-2 py-3.5 text-sm md:grid-cols-[230px_minmax(0,1fr)_auto]">
              <div><div className="font-medium">{WORK_LABELS[t.work]!.label}</div><div className="text-xs text-muted">{WORK_LABELS[t.work]!.hint}</div><Badge className="mt-1.5" tone={t.data === 'public' ? 'default' : 'blue'}>{TEXT_CLASS[t.data]}</Badge></div>
              <div className="min-w-0">
                <ol className="space-y-1">{t.models.map((m: any, i: number) => <li key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className={cn('min-w-0 break-words', m === first ? 'font-semibold' : 'text-soft')}>{i + 1}. {m.name}</span><Badge tone={STATES[m.state]!.tone} title={m.why ?? undefined}>{m === first ? 'In use' : STATES[m.state]!.label}</Badge>{m.why && m.state !== 'untested' && <span className="text-xs text-muted">{m.why}</span>}</li>)}</ol>
                <p className="mt-1.5 text-xs text-muted">Without AI: {t.without.charAt(0).toLowerCase() + t.without.slice(1)}.{t.own ? ' This is your own order.' : ''}</p>
              </div>
              <div><Button size="sm" aria-label={`Change the models for: ${WORK_LABELS[t.work]!.label}`} onClick={() => setEdit(t)}>Change</Button></div>
            </li>
          );
        })}
      </ul>
      {edit && <OrderModal task={edit} names={names} onClose={() => setEdit(null)} />}
    </Card>
  );
}

const PER_PAGE = 25;
export function AiModelList({ s }: { s: AiState }) {
  const q = useApi<any>(['ai-models'], '/ai/models');
  const [show, setShow] = useState('free');
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const refresh = useAction(() => api<any>('/ai/models/refresh', { method: 'POST' }), { invalidate: AI_KEYS, onSuccess: (r) => (r.ok ? toast.success(`${r.total} models, ${r.free} of them free`) : toast.error(r.detail)) });
  const test = useAction((model: string) => api<any>('/ai/models/test', { body: { model } }), { invalidate: AI_KEYS, onSuccess: (r) => (r.ok ? toast.success(`It passed in ${(r.ms / 1000).toFixed(1)} s`) : toast.error(NOT_A_TEST.test(r.detail) ? r.detail : `It did not pass: ${r.detail}`)) });
  const toggle = useAction((off: string[]) => api('/ai', { method: 'PUT', body: { off } }), { success: 'Saved', invalidate: AI_KEYS, wait: true });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={8} />;
  const all: any[] = q.data.items;
  const off = all.filter((m) => !m.on).map((m) => m.id);
  const rows = all.filter((m) => !m.alias && (show === 'all' || (show === 'free' && m.free) || (show === 'private' && m.free && m.keepsNothing) || (show === 'tested' && m.test)) && `${m.name} ${m.id}`.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <Card flush title="Models" actions={<><span className="text-xs text-muted">{q.data.readAt ? `List read ${ago(q.data.readAt)}` : 'The list was never read'}</span><Button size="sm" loading={refresh.isPending} onClick={() => refresh.mutate(undefined)}><RefreshCw className="size-3.5" /> Read again</Button></>}>
      <div className="flex flex-wrap items-end gap-3 px-5 pb-3">
        <Field label="Show"><Select className="w-52" value={show} onChange={(e) => { setShow(e.target.value); setPage(1); }}><option value="free">Free models</option><option value="private">Free, keep nothing</option><option value="tested">Tested here</option><option value="all">All models</option></Select></Field>
        <Field label="Search"><Input className="w-56" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} /></Field>
      </div>
      {!q.data.fresh && <div className="px-5 pb-3"><Notice tone="amber">This list is too old to trust its prices. AI waits until it was read again.</Notice></div>}
      {!rows.length ? <p className="px-5 pb-5 text-sm text-muted">{all.length ? 'No model fits this choice.' : 'No list yet. Press "Read again".'}</p> : (
        <table className={table.table}>
          <thead><tr>{['Model', 'Can do', 'Your texts', 'Test', 'Use'].map((h) => <th key={h} className={cn(table.th, ['Can do', 'Your texts'].includes(h) && 'max-md:hidden')}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((m) => (
              <tr key={m.id} className={table.row}>
                <td className={table.td}>
                  <div className="font-medium">{m.name}</div>{m.name !== m.id && <div className="break-all text-xs text-muted">{m.id}</div>}
                  <div className="mt-1 flex flex-wrap gap-1.5">{m.free ? <Badge tone="green">Free</Badge> : <Badge tone="amber">{m.prices.input == null ? 'Paid' : `${dollars(m.prices.input)} / ${dollars(m.prices.output)} per million`}</Badge>}<Badge className="md:hidden" tone={m.keepsNothing ? 'green' : 'default'}>{m.keepsNothing ? 'Kept nowhere' : 'May be kept'}</Badge>{m.endsAt && <Badge tone={m.endsSoon ? 'red' : 'default'}>Ends {fmtDate(m.endsAt)}</Badge>}</div>
                </td>
                <td className={cn(table.td, 'text-xs text-soft max-md:hidden')}>{m.kind === 'decision' ? 'Yes or no questions' : [m.fixedForm ? 'fixed form' : m.tools ? 'form through a tool call' : 'text', ...m.input.filter((x: string) => x !== 'text')].join(', ')}<span className="block text-muted">Reads {tokens(m.context)} tokens</span></td>
                <td className={cn(table.td, 'max-md:hidden')}><Badge tone={m.keepsNothing ? 'green' : 'default'}>{m.keepsNothing ? 'Kept nowhere' : 'May be kept'}</Badge></td>
                <td className={table.td}>
                  {m.test ? <><Badge tone={m.test.ok ? 'green' : 'red'}>{m.test.ok ? 'Passed' : 'Failed'}</Badge><span className="mt-1 block text-xs text-muted">{ago(m.test.at)}{m.test.detail ? `: ${m.test.detail}` : ''}</span></> : <span className="text-xs text-muted">Not yet</span>}
                  {m.lastError && <span className="block text-xs text-muted">Last fault {ago(m.lastErrorAt)}: {m.lastError}</span>}
                </td>
                <td className={table.td}><div className="flex flex-wrap items-center gap-3"><Tick aria-label={`Use ${m.name}`} checked={m.on} busy={toggle.isPending} onChange={(v) => toggle.mutate(v ? off.filter((x) => x !== m.id) : [...off, m.id])} />{(m.free || !s.freeOnly) && <Button size="sm" aria-label={`Test ${m.name}`} disabled={!s.key.set || test.isPending} loading={test.isPending && test.variables === m.id} onClick={() => test.mutate(m.id)}>Test</Button>}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="px-5 pb-4"><Pager page={page} total={rows.length} limit={PER_PAGE} onPage={setPage} /></div>
    </Card>
  );
}

export function AiUse() {
  const q = useApi<any>(['ai-use'], '/ai/use');
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={5} />;
  const d = q.data;
  const rows = (title: string, name: (r: any) => string, list: any[]) => (
    <Card flush title={title}>
      {!list.length ? <p className="px-5 pb-5 text-sm text-muted">No requests in 30 days.</p> : (
        <table className={table.table}>
          <thead><tr>{['Name', 'Requests', 'Failed', 'Tokens in / out', 'Cost'].map((h) => <th key={h} className={table.th}>{h}</th>)}</tr></thead>
          <tbody>{list.map((r) => <tr key={name(r)} className={table.row}><td className={cn(table.td, 'break-words')}>{name(r)}</td><td className={table.td}>{r.requests}</td><td className={table.td}>{r.failed}</td><td className={table.td}>{tokens(r.inputTokens)} / {tokens(r.outputTokens)}</td><td className={table.td}>{dollars(r.costUsd)}</td></tr>)}</tbody>
        </table>
      )}
    </Card>
  );
  return (
    <div className="space-y-5">
      <p className="text-sm text-soft">Today: {plural(d.today.requests, 'request')}, {d.today.failed} failed, {tokens(d.today.inputTokens)} tokens sent, {tokens(d.today.outputTokens)} received. Your questions and texts are not stored in this list.</p>
      {rows('By work, 30 days', (r) => workLabel(r.work), d.works)}
      {rows('By model, 30 days', (r) => r.model, d.models)}
      <Card title="Last faults">{!d.errors.length ? <p className="text-sm text-muted">None in 30 days.</p> : <ul className="divide-y divide-line-soft">{d.errors.map((e: any) => <li key={e.id} className="py-2 text-sm"><span className="text-xs text-muted">{fmtDateTime(e.at)} · {workLabel(e.work)} · {e.model}</span><span className="block break-words">{e.text ?? 'No details'}</span></li>)}</ul>}</Card>
    </div>
  );
}
