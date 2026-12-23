'use client';

import { Pause, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Modal, Notice, Pager, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime, timeZone } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { RUN_STATUS, TASK_NAMES, TRIGGERS, duration, runSummary } from '@/lib/runs';

const TASKS: Record<string, string> = {
  full_scan: 'Full scan: every enabled source, then match and notify (default 08:00)',
  incremental_scan: 'Incremental scan: only sources due by their rate limit; only new or changed jobs (hourly 09:00-20:00)',
  email_digest: 'Email yourself the new matches and what is due (needs Gmail and your approval above)',
  daily_report: 'Daily report: every scan today, per-source successes and failures, top matches, next run (21:00)',
  daily_research: 'Job research (enabled sources) + match refresh + notifications',
  research_full: 'Run your saved researches (those set to every day)',
  research_new: 'Run your saved researches, only what is new',
  match_refresh: 'Recompute match scores for active jobs',
  expiry_check: 'Mark stale listings as possibly expired',
  follow_up_reminders: 'Create follow-up reminders (applications, contacts and interviews)',
  growth_reminders: 'Remind me of goals, learning and certificates',
  journal_weekly: 'Sum up the week in my work journal',
  weekly_report: 'Save the weekly report',
  monthly_report: 'Save the report for the last complete month, compared with the month before',
  portfolio_review: 'Check whether your resume and portfolio lag behind your confirmed facts',
};
const PRESETS = [
  { label: 'Every day at 08:00', cron: '0 8 * * *' },
  { label: 'Hourly 09:00-20:00', cron: '0 9-20 * * *' },
  { label: 'Every day at 21:00', cron: '0 21 * * *' },
  { label: 'Weekdays at 09:30', cron: '30 9 * * 1-5' },
  { label: 'Every 6 hours', cron: '0 */6 * * *' },
  { label: 'Mondays at 08:00', cron: '0 8 * * 1' },
  { label: 'Monthly on day 1', cron: '25 8 1 * *' },
];
const RUN_TONE: Record<string, any> = { succeeded: 'green', failed: 'red', dead_letter: 'red', missed: 'amber', running: 'brand', queued: 'default' };

function RuleModal({ rule, onClose }: { rule?: any; onClose: () => void }) {
  const [f, setF] = useState({ name: rule?.name ?? '', task: rule?.task ?? 'daily_research', cron: rule?.cron ?? '0 8 * * *', enabled: rule?.enabled ?? true, minMatchScore: rule?.params?.minMatchScore ?? 70, includeFreelance: rule?.params?.includeFreelance ?? true });
  const body = { name: f.name, task: f.task, cron: f.cron, timezone: rule?.timezone ?? timeZone(), enabled: f.enabled, params: f.task === 'daily_research' ? { minMatchScore: Number(f.minMatchScore), includeFreelance: f.includeFreelance } : f.task === rule?.task ? (rule.params ?? {}) : {} };
  const save = useAction(() => (rule ? api(`/automation/rules/${rule._id}`, { method: 'PATCH', body }) : api('/automation/rules', { body })), { success: 'Rule saved', invalidate: [['rules'], ['automation-scan']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={rule ? 'Edit rule' : 'New automation rule'}>
      <div className="space-y-3">
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Morning research" /></Field>
        <Field label="Task"><Select value={f.task} onChange={(e) => setF({ ...f, task: e.target.value })}>{Object.entries(TASKS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label={`Schedule (${(rule?.timezone ?? timeZone()).replace(/_/g, ' ')} time)`} hint="cron: minute hour day month weekday, at most once per hour" group>
          <Input aria-label="Cron expression" value={f.cron} onChange={(e) => setF({ ...f, cron: e.target.value })} className="font-mono" />
          <div className="mt-1 flex flex-wrap gap-1">{PRESETS.map((p) => <button key={p.cron} type="button" onClick={() => setF({ ...f, cron: p.cron })} className="rounded border border-line px-2 py-0.5 text-[11px] text-muted hover:text-text">{p.label}</button>)}</div>
        </Field>
        {f.task === 'daily_research' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Notify at match score ≥"><Input type="number" min={0} max={100} value={f.minMatchScore} onChange={(e) => setF({ ...f, minMatchScore: Number(e.target.value) })} /></Field>
            <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.includeFreelance} onChange={(e) => setF({ ...f, includeFreelance: e.target.checked })} /> Include freelance</label>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Enabled</label>
        <Notice>Automation only researches, scores, reminds and reports. It never applies to jobs, sends email or messages recruiters.</Notice>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.name.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

/** One run: what it did in words, and every recorded fact about it on request. */
function Run({ r }: { r: any }) {
  const name = r.ruleName ?? TASK_NAMES[r.task] ?? r.task;
  const facts: Array<[string, string]> = [
    ['Planned for', r.scheduledFor ? fmtDateTime(r.scheduledFor) : '—'], ['Started', fmtDateTime(r.startedAt)], ['Finished', r.finishedAt ? `${fmtDateTime(r.finishedAt)}${duration(r.startedAt, r.finishedAt) ? ` (${duration(r.startedAt, r.finishedAt)})` : ''}` : '—'],
    ['How', TRIGGERS[r.trigger] ?? r.trigger], ['Tries', String(r.attempts ?? 0)], ['Next run', r.nextRunAt ? fmtDateTime(r.nextRunAt) : 'none planned'], ['Execution ID', r._id],
  ];
  return (
    <li className="py-2">
      <details>
        <summary className="cursor-pointer"><Badge tone={RUN_TONE[r.status]}>{RUN_STATUS[r.status] ?? r.status}</Badge> <span className="ml-1">{name}</span> <span className="text-xs text-muted">{fmtDateTime(r.scheduledFor ?? r.createdAt)}{r.attempts > 1 ? `, ${r.attempts} tries` : ''}</span></summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pl-4 text-xs">{facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>
      </details>
      {r.error && <p className="mt-1 pl-4 text-xs text-accent">{r.error}</p>}
      {r.status === 'succeeded' && <p className="mt-1 pl-4 text-xs text-muted">{runSummary(r.result)}</p>}
    </li>
  );
}

/** Every rule and every run, for people who want the details. */
export function AllAutomations() {
  const rules = useApi<any[]>(['rules'], '/automation/rules');
  const status = useApi<any>(['automation-status'], '/automation/status', { refetchInterval: 15000 });
  const [page, setPage] = useState(1);
  const runs = useApi<any>(['runs', page], `/automation/runs?page=${page}&limit=15`, { refetchInterval: 15000 });
  const [edit, setEdit] = useState<any>(null);
  const toggle = useAction((r: any) => api(`/automation/rules/${r._id}`, { method: 'PATCH', body: { enabled: !r.enabled } }), { invalidate: [['rules'], ['automation-scan']] });
  const remove = useAction((id: string) => api(`/automation/rules/${id}`, { method: 'DELETE' }), { success: 'Rule deleted', invalidate: [['rules'], ['automation-scan']] });
  const run = useAction((id: string) => api<any>(`/automation/rules/${id}/run`, { method: 'POST' }), { success: (r) => (r.queued ? 'Queued for the worker' : 'Run finished'), invalidate: [['runs'], ['rules'], ['search-history'], ['jobs']] });
  const s = status.data;
  return (
    <>
      {s && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
          <Badge tone={s.state === 'ready' ? 'green' : s.enabled ? 'amber' : 'default'}>Scheduler: {s.enabled ? s.state : 'disabled'}</Badge>
          <Badge>{s.workerInProcess ? 'Worker in API process' : 'External worker'}</Badge>
          {s.counts && Object.entries(s.counts).map(([k, v]) => <Badge key={k}>{k}: {String(v)}</Badge>)}
          {s.deadLetter != null && <Badge tone={s.deadLetter ? 'red' : 'default'}>dead letter: {s.deadLetter}</Badge>}
          {s.lastError && <span className="text-accent">{s.lastError}</span>}
        </div>
      )}
      {s && s.state !== 'ready' && <div className="mb-4"><Notice tone="amber">The queue is not available (Redis down or disabled). “Run now” still works inline; scheduled runs resume, and missed ones are caught up, when Redis is back.</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Rules" className="min-w-0" actions={<Button size="sm" onClick={() => setEdit({})}><Plus className="size-3.5" /> New rule</Button>}>
          {rules.isLoading ? <Loading /> : !rules.data?.length ? <p className="text-sm text-muted">No rules yet. Try “Every day at 08:00 → Job research”.</p> : (
            <ul className="divide-y divide-line">
              {rules.data.map((r) => (
                <li key={r._id} className="flex items-start gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <button className="text-left text-sm font-medium hover:text-brand-2" onClick={() => setEdit(r)}>{r.name}</button> {!r.enabled && <Badge>paused</Badge>}
                    <div className="text-xs text-muted">{TASKS[r.task]}</div>
                    <div className="mt-0.5 break-words text-xs text-muted"><code className="text-text">{r.cron}</code> · next: {!r.enabled ? 'paused' : r.nextRunAt ? fmtDateTime(r.nextRunAt) : '—'} · last: {r.lastRunAt ? fmtDateTime(r.lastRunAt) : 'never'}</div>
                  </div>
                  <Button size="sm" variant="ghost" aria-label="Run now" title="Run now" onClick={() => run.mutate(r._id)} loading={run.isPending && run.variables === r._id}><Play className="size-3.5" /></Button>
                  <Button size="sm" variant="ghost" aria-label={r.enabled ? 'Pause' : 'Resume'} title={r.enabled ? 'Pause' : 'Resume'} onClick={() => toggle.mutate(r)}>{r.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5 text-ok" />}</Button>
                  <Button size="sm" variant="ghost" aria-label="Delete" onClick={() => confirm(`Delete “${r.name}”?`) && remove.mutate(r._id)}><Trash2 className="size-3.5" /></Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Everything that ran" className="min-w-0">
          {runs.isLoading ? <Loading /> : !runs.data?.items.length ? <p className="text-sm text-muted">No runs yet.</p> : (
            <>
              <ul className="divide-y divide-line text-sm">
                {runs.data.items.map((r: any) => (
                  <Run key={r._id} r={r} />
                ))}
              </ul>
              <Pager page={page} total={runs.data.total} limit={15} onPage={setPage} />
            </>
          )}
        </Card>
      </div>
      {edit && <RuleModal rule={edit._id ? edit : undefined} onClose={() => setEdit(null)} />}
    </>
  );
}
