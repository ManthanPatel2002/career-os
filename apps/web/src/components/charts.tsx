'use client';

import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, cn } from './ui';

const AXIS = { stroke: '#5b6169', fontSize: 11, tickLine: false, axisLine: false } as const;
const GRID = '#e4e6e1';
const HUE = '#0e7c66';

export interface Point { key: string; label: string; value: number }
type Format = (n: number) => string;
const plain: Format = (n) => n.toLocaleString('en-US');

/** A chart with its numbers one click away as a table, and what the reader should know about them below. */
export function ChartCard({ title, points, unit, first = 'Week', format = plain, empty, note, line, summary, max }: {
  title: string; points: Point[]; unit: string; first?: string; format?: Format; empty: string; note?: ReactNode; line?: boolean; summary?: ReactNode;
  /** The highest possible value, when the scale has an end. */
  max?: number;
}) {
  const [table, setTable] = useState(false);
  const any = points.some((p) => p.value);
  const tip = (
    <Tooltip
      cursor={line ? { stroke: '#5b6169', strokeWidth: 1 } : { fill: 'rgba(14,124,102,0.08)', stroke: 'none' }}
      content={({ active, payload }) => (active && payload?.[0] ? (
        <div className="rounded-lg border border-line bg-panel-2 px-2.5 py-1.5 text-xs shadow-xl"><div className="font-semibold text-text">{format(Number(payload[0].value))} {unit}</div><div className="text-muted">{first === 'Week' ? 'Week from ' : ''}{(payload[0].payload as Point).label}</div></div>
      ) : null)}
    />
  );
  return (
    <Card title={title} className="min-w-0" actions={any ? <button type="button" className="text-xs text-brand-2 hover:underline" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button> : null}>
      {!any ? <p className="py-8 text-center text-sm text-muted">{empty}</p> : (
        <>
          {summary && <p className="mb-3 text-sm">{summary}</p>}
          {table ? (
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted"><tr><th className="py-1 font-medium">{first}</th><th className="text-right font-medium capitalize">{unit}</th></tr></thead>
                <tbody className="divide-y divide-line">{points.map((p) => <tr key={p.key}><td className="py-1">{p.label}</td><td className="text-right tabular-nums">{format(p.value)}</td></tr>)}</tbody>
              </table>
            </div>
          ) : (
            <div className="h-52" role="img" aria-label={`${title}: ${points.map((p) => `${p.label} ${format(p.value)}`).join(', ')}`}>
              <ResponsiveContainer width="100%" height="100%">
                {line ? (
                  <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}><CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="label" {...AXIS} minTickGap={24} /><YAxis allowDecimals={false} {...AXIS} width={34} domain={[0, max ?? 'auto']} />{tip}<Line dataKey="value" stroke={HUE} strokeWidth={2} dot={points.length <= 14 ? { r: 4, fill: HUE, stroke: '#ffffff', strokeWidth: 2 } : false} activeDot={{ r: 5, stroke: '#ffffff', strokeWidth: 2 }} isAnimationActive={false} /></LineChart>
                ) : (
                  <BarChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}><CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="label" {...AXIS} minTickGap={24} /><YAxis allowDecimals={false} {...AXIS} width={34} />{tip}<Bar dataKey="value" fill={HUE} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} /></BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </>
      )}
      {any && (note || first === 'Week') && <p className="mt-3 text-xs text-muted">{note} {first === 'Week' && 'The last week is still running.'}</p>}
    </Card>
  );
}

export interface Row { label: string; value: number; text?: string; /** A larger amount that `value` is part of. */ of?: number; href?: string }

/** Ranked or ordered amounts. Every bar has its number beside it, so the list is also the table. */
export function BarList({ rows, legend }: { rows: Row[]; legend?: { value: string; of: string } }) {
  const max = Math.max(1, ...rows.map((r) => r.of ?? r.value));
  return (
    <div>
      {legend && <div className="mb-2 flex gap-4 text-xs text-muted"><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand" />{legend.value}</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand/25" />{legend.of}</span></div>}
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.label} className="text-sm">
            <div className="mb-1 flex items-baseline justify-between gap-3"><span className="min-w-0 truncate" title={r.label}>{r.label}</span><span className="shrink-0 text-xs tabular-nums text-muted">{r.text ?? plain(r.value)}</span></div>
            <div className="relative h-2 rounded bg-panel-2" aria-hidden>
              {r.of != null && <div className="absolute inset-y-0 left-0 rounded bg-brand/25" style={{ width: `${(r.of / max) * 100}%` }} />}
              <div className={cn('absolute inset-y-0 left-0 rounded', r.value > 0 && 'bg-brand')} style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value > 0 ? 3 : 0 }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
