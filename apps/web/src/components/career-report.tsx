'use client';

import { Download } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { download, qs } from '@/lib/api';
import { PACE_LABELS, formatAmount, plural } from '@/lib/constants';
import { useApi } from '@/lib/hooks';
import { ChartCard } from './charts';
import { Button, Card, ErrorBox, Kpi, Loading, Progress, Select } from './ui';

const LINKS: Record<string, string> = { applications: '/applications', response: '/analytics', interviews: '/interviews', offers: '/applications', follow_ups: '/approvals', contacts: '/contacts' };

function Line({ label, href, value, note, below }: { label: string; href: string; value: React.ReactNode; note?: React.ReactNode; below?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t border-line-soft py-2.5 text-sm first:border-t-0">
      <Link href={href} className="hover:text-brand-2">{label}</Link>
      <span className="min-w-0 text-right font-semibold">{value}{note && <span className="ml-2 text-xs font-normal text-muted">{note}</span>}</span>
      {below && <span className="w-full text-xs text-muted [overflow-wrap:anywhere]">{below}</span>}
    </div>
  );
}

/** One week or month across the whole career, from the person's own records. */
export function CareerReport() {
  const [at, setAt] = useState<{ type: 'monthly' | 'weekly'; period: string }>({ type: 'monthly', period: '' });
  const q = useApi<any>(['career-report', at], `/reports/career${qs(at)}`, { keep: true });
  // The list of the other kind, so both stand in one field.
  const other = at.type === 'monthly' ? 'weekly' : 'monthly';
  const more = useApi<any>(['career-report', { type: other, period: '' }], `/reports/career${qs({ type: other })}`);
  const [busy, setBusy] = useState(false);
  const r = q.data;
  const lists: Record<string, any[]> = { [at.type]: r?.periods ?? [], [other]: more.data?.periods ?? [] };
  const save = async () => {
    setBusy(true);
    try {
      await download(`/reports/career/export${qs(at)}`, 'career-report.pdf');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (q.isError && !r) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!r) return <Loading rows={8} />;
  const s = r.skills;
  const p = r.presence;
  return (
    <div className="space-y-5" aria-busy={q.isPlaceholderData}>
      <div className="flex flex-wrap items-center gap-2.5">
        <Select aria-label="Period" className="w-72" value={`${at.type}:${r.period.key}`} onChange={(e) => { const [type, period] = e.target.value.split(':'); setAt({ type: type as 'monthly', period }); }}>
          <optgroup label="Month">{lists.monthly.map((x) => <option key={x.key} value={`monthly:${x.key}`}>Monthly · {x.label}{x.current ? ' (now)' : ''}</option>)}</optgroup>
          <optgroup label="Week">{lists.weekly.map((x) => <option key={x.key} value={`weekly:${x.key}`}>Weekly · {x.label}{x.current ? ' (now)' : ''}</option>)}</optgroup>
        </Select>
        <Button loading={busy} onClick={save}><Download className="size-4" /> Export PDF</Button>
        <h2 className="ml-auto text-sm font-semibold text-soft">{r.period.label}</h2>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{r.tiles.map((t: any) => <Kpi key={t.key} label={t.label} value={t.value} hint={t.note} href={LINKS[t.key]} />)}</div>
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Applications by week" points={r.weeks} unit="applications" empty="No applications in these weeks." note={r.weeks.some((w: any) => !w.inside) ? 'Earlier weeks are shown for comparison.' : undefined} />
        <Card title="Goals" className="min-w-0" actions={<Link href="/goals" className="text-xs text-brand-2 hover:underline">Open goals</Link>}>
          {!r.goals.length ? <p className="py-8 text-center text-sm text-muted">No active goals.</p> : (
            <ul className="space-y-4">
              {r.goals.map((g: any) => (
                <li key={g.id} className="text-sm">
                  <div className="mb-1.5 flex items-baseline justify-between gap-3"><span className="min-w-0">{g.title}{['behind', 'overdue'].includes(g.pace) && g.status === 'active' && <span className="ml-2 text-xs text-warn">{PACE_LABELS[g.pace as 'behind']}</span>}</span><span className="shrink-0 font-semibold tabular-nums">{g.status === 'achieved' ? 'Achieved' : g.pct == null ? 'Not measured' : `${g.pct}%`}</span></div>
                  {g.pct != null && <Progress pct={g.pct} label={g.title} bare />}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Skills & learning" className="min-w-0">
          <Line href="/skills" label="Skills confirmed" value={s.confirmed} note={`${s.demonstrated} of ${s.total} shown in your work today`} />
          <Line href="/learning" label="Learning time" value={s.learning} note={s.finished ? `${s.finished} finished` : undefined} />
          <Line href="/interviews" label="Practice interviews" value={s.practice} />
          <Line href="/evidence" label="New achievements recorded" value={s.achievements} note={s.achievements ? `${s.proven} with evidence` : undefined} />
          <Line href="/skills" label="Skills not used for a year" value={s.refresh.count ? s.refresh.names.join(', ') : 'None'} note={s.refresh.count > s.refresh.names.length ? `and ${s.refresh.count - s.refresh.names.length} more` : undefined} />
        </Card>
        <Card title="Presence & freelance" className="min-w-0">
          <Line href="/portfolio" label="Portfolio health" value={p.portfolio.score == null ? 'No projects yet' : `${p.portfolio.score} / 100`} below={p.portfolio.score == null ? undefined : p.portfolio.note} />
          <Line href="/resume-studio" label="Resume freshness" value={p.resume.days == null ? 'No resume yet' : p.resume.days === 0 ? 'Updated today' : `Updated ${plural(p.resume.days, 'day')} ago`} note={p.resume.days == null ? undefined : p.resume.note} />
          <Line href="/freelance" label="Freelance pipeline" value={`${plural(p.freelance.leads, 'lead')} · ${plural(p.freelance.proposalsWaiting, 'proposal')} · ${p.freelance.projects} active`} />
          <Line href="/freelance" label="Freelance invoiced" value={p.money.length ? p.money.map((m: any) => formatAmount(m.invoiced, m.currency)).join(' + ') : 'Nothing'} note={p.money.some((m: any) => m.received) ? `received ${p.money.filter((m: any) => m.received).map((m: any) => formatAmount(m.received, m.currency)).join(' + ')}` : undefined} />
          <Line href="/journal" label="Work journal" value={plural(r.journal.entries, 'entry', 'entries')} note={r.journal.meetings ? plural(r.journal.meetings, 'meeting') : undefined} />
        </Card>
      </div>
      <Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <div><h2 className="text-[17px] font-bold">Data quality</h2>{r.quality.length ? <ul className="mt-2 space-y-1.5 text-sm text-soft">{r.quality.map((x: string) => <li key={x}>{x}</li>)}</ul> : <p className="mt-2 text-sm text-soft">Nothing in this period makes the numbers hard to read.</p>}<p className="mt-2 text-xs text-muted">Portfolio, resume, pipeline and goals are shown as they are today.</p></div>
          <div><h2 className="text-[17px] font-bold">What to do next</h2>{r.focus === null ? <p className="mt-2 text-sm text-soft">Suggestions are about today. Choose the current period to see them.</p> : r.focus.length ? <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">{r.focus.map((x: any) => <li key={x.text}><Link href={x.href} className="hover:text-brand-2 hover:underline">{x.text}</Link></li>)}</ul> : <p className="mt-2 text-sm text-soft">Nothing in your records asks for attention.</p>}</div>
        </div>
      </Card>
    </div>
  );
}
